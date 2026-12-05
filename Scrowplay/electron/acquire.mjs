import { spawn } from 'node:child_process';
import { accessSync, constants as fsConstants } from 'node:fs';
import { access, readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

function ytDlpBin() {
  const candidates = [process.env.YT_DLP, path.join(homedir(), '.local/bin/yt-dlp'), '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp'];
  for (const file of candidates) {
    if (!file) continue;
    try {
      accessSync(file, fsConstants.X_OK);
      return file;
    } catch {
      /* try the next location */
    }
  }
  return 'yt-dlp';
}

const SIDE = ['fortnite', 'parodie', 'parody', 'remix', 'cover', 'slowed', 'reverb', 'sped', 'speed', 'nightcore', 'karaoke', 'mashup', 'bootleg', 'live', 'concert', 'acoustic', 'instrumental', 'reaction', 'gameplay', 'amv', 'podcast', 'interview', 'freestyle', 'skyrock', 'planete', 'reloaded', 'repost', 'loop', 'chipmunk', 'chipmunks', 'hour', 'hours', 'extended'];
const LYRIC = ['lyric', 'lyrics', 'paroles', 'parole'];

function fold(text) {
  return String(text || '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').toLowerCase().trim();
}

function words(text) {
  return new Set(fold(text).split(' ').filter(Boolean));
}

function primaryArtist(artists) {
  const first = String(artists || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
  if (/^(na|unknown|youtube)$/i.test(first)) return '';
  return first;
}

function unwanted(text, request, extra = []) {
  const allowed = words(request);
  const raw = fold(text);
  const tokens = raw.split(' ').filter(Boolean);
  for (const word of [...SIDE, ...extra]) {
    if (allowed.has(word)) continue;
    const hit = tokens.some((token) => (word.length < 5 ? token === word : token === word || token.startsWith(word)));
    if (hit) return true;
  }
  return /\b8 bit\b/.test(raw) && !allowed.has('8') && !allowed.has('bit');
}

export function findLocal(library, song) {
  const title = fold(song.title);
  const artist = fold(primaryArtist(song.artists));
  const request = `${song.title || ''} ${song.artists || ''}`;
  let best = null;
  let score = 0;
  for (const track of library) {
    const foundTitle = fold(track.title);
    if (unwanted(foundTitle, request)) continue;
    const foundArtist = fold(track.artists.join(' '));
    let next = 0;
    const slice = title.slice(0, 16);
    if (slice.length >= 4 && (foundTitle.includes(slice) || title.includes(foundTitle.slice(0, 16)))) next += 3;
    if (artist.length >= 3 && foundArtist.includes(artist.slice(0, 12))) next += 2;
    if (next > score) {
      score = next;
      best = track;
    }
  }
  return score >= 3 ? best : null;
}

function nodeForYtDlp() {
  const candidates = [
    process.env.YT_DLP_NODE,
    path.join(homedir(), '.nvm/versions/node/v24.22.1/bin/node'),
    '/usr/bin/node',
  ];
  for (const file of candidates) {
    if (!file) continue;
    try {
      accessSync(file, fsConstants.X_OK);
      return file;
    } catch {
      /* try the next runtime */
    }
  }
  return '';
}

function runYtDlp(args, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const bin = ytDlpBin();
    const localBin = path.join(homedir(), '.local/bin');
    const node = nodeForYtDlp();
    const runtime = node && !args.includes('--js-runtimes') ? ['--js-runtimes', `node:${node}`] : [];
    const child = spawn(bin, [...runtime, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH: `${localBin}${path.delimiter}${process.env.PATH || ''}` },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Download took too long.'));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new Error('yt-dlp is not installed.') : error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim().split('\n').filter(Boolean).pop() || '');
      else {
        const lines = err.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('WARNING:'));
        reject(new Error(lines.slice(-2).join(' ') || `yt-dlp exited ${code}`));
      }
    });
  });
}

async function referenceDuration(artist, title) {
  const query = new URLSearchParams({ q: `${artist} ${title}`.trim(), limit: '8' });
  try {
    const response = await fetch(`https://api.deezer.com/search?${query}`, {
      headers: { 'User-Agent': 'Scrowplay', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return 0;
    const json = await response.json();
    const wantTitle = fold(title);
    const wantArtist = fold(artist);
    for (const row of json.data || []) {
      const name = fold(row.title_short || row.title);
      const by = fold(row.artist?.name || '');
      const sameTitle = name === wantTitle;
      const sameArtist = !wantArtist || by.includes(wantArtist) || wantArtist.includes(by);
      if (sameTitle && sameArtist) return Number(row.duration) || 0;
    }
  } catch {
    return 0;
  }
  return 0;
}

function usable(video, song, artist, duration) {
  const request = `${song.title || ''} ${song.artists || ''}`;
  if (!video?.id || !video.title) return false;
  if (!fold(video.title).includes(fold(song.title))) return false;
  if (unwanted(video.title, request) || unwanted(video.channel || '', request)) return false;
  const seconds = Number(video.duration) || 0;
  if (seconds < 75 || seconds > 600) return false;
  if (duration && Math.abs(seconds - duration) > 15) return false;
  const blob = fold(`${video.channel || ''} ${video.title}`);
  const want = fold(artist);
  if (!want) return true;
  if (blob.includes(want)) return true;
  return fold(video.channel).endsWith('topic') && fold(video.title) === fold(song.title);
}

export async function chooseMusic(song) {
  const title = String(song.title || '').trim();
  const artist = primaryArtist(song.artists);
  if (!title) throw new Error('That result has no title.');
  const query = [artist, title].filter(Boolean).join(' ');
  const [raw, duration] = await Promise.all([
    runYtDlp(['--flat-playlist', '--no-warnings', '-J', `ytsearch25:${query}`], 45000),
    referenceDuration(artist, title),
  ]);
  const data = JSON.parse(raw.slice(raw.indexOf('{')));
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const request = `${title} ${song.artists || ''}`;
  const ranked = entries.filter((video) => usable(video, song, artist, duration));
  const clean = ranked.filter((video) => !unwanted(video.title, request, LYRIC));
  const pool = clean.length ? clean : ranked;
  const best = pool.reduce((pick, video) => {
    const views = Number(video.view_count) || 0;
    if (!pick || views > pick.views) return { id: video.id, views, title: video.title, channel: video.channel };
    return pick;
  }, null);
  if (!best) throw new Error(`No music video matched ${artist ? `${artist} — ` : ''}${title}.`);
  return best;
}

function safeName(value) {
  return String(value || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export async function directAudio(videoId) {
  const raw = await runYtDlp([
    '--impersonate', 'Chrome-136',
    '--js-runtimes', 'deno',
    '-f', 'ba[acodec^=mp4a]/ba/b',
    '--no-playlist',
    '--no-warnings',
    '--print', '%(available_at)s %(url)s',
    `https://www.youtube.com/watch?v=${videoId}`,
  ]);
  const [at, url] = raw.trim().split(/\s+/);
  if (!url?.startsWith('http')) throw new Error('No audio stream for that song.');
  return { url, availableAt: (Number(at) || 0) * 1000 };
}

const pendingFilms = new Map();

async function filmRunning(id) {
  let pids = [];
  try {
    pids = await readdir('/proc');
  } catch {
    return false;
  }
  for (const pid of pids) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const cmd = await readFile(`/proc/${pid}/cmdline`, 'utf8');
      if (cmd.includes('yt-dlp') && cmd.includes(id)) return true;
    } catch {
      /* process ended */
    }
  }
  return false;
}

async function waitFilm(ready, id) {
  const deadline = Date.now() + 45 * 60 * 1000;
  while (Date.now() < deadline) {
    try {
      await access(ready);
      return ready;
    } catch {
      /* still fetching */
    }
    if (!(await filmRunning(id))) return '';
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return '';
}

async function fetchFilm(destDir, id) {
  const ready = path.join(destDir, `film-${id}.mp4`);
  try {
    await access(ready);
    return ready;
  } catch {
    /* fetch it */
  }
  if (await filmRunning(id)) {
    const found = await waitFilm(ready, id);
    if (found) return found;
  }
  const output = path.join(destDir, `film-${id}.%(ext)s`);
  const printed = await runYtDlp([
    '-f', 'bv*[height<=720]+ba/b[height<=720]',
    '--merge-output-format', 'mp4',
    '--no-playlist',
    '--continue',
    '--no-warnings',
    '--print', 'after_move:filepath',
    '-o', output,
    `https://www.youtube.com/watch?v=${id}`,
  ], 45 * 60 * 1000);
  try {
    await access(ready);
    return ready;
  } catch {
    /* use the path yt-dlp printed */
  }
  return printed.split('\n').map((line) => line.trim()).filter(Boolean).at(-1) || ready;
}

export function downloadFilm(destDir, url) {
  const id = String(url || '').match(/[?&]v=([\w-]{11})/)?.[1] || 'film';
  const key = `${destDir}:${id}`;
  if (!pendingFilms.has(key)) {
    const job = fetchFilm(destDir, id).finally(() => pendingFilms.delete(key));
    pendingFilms.set(key, job);
  }
  return pendingFilms.get(key);
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (chunk) => { err += chunk; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Cutting that song took too long.'));
    }, 180000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new Error('ffmpeg is not installed.') : error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(err.trim().split('\n').filter(Boolean).slice(-2).join(' ') || `ffmpeg exited ${code}`));
    });
  });
}

function tag(value) {
  return String(value || '').replace(/[\r\n]/g, ' ').trim();
}

export async function saveClip(destDir, filmPath, song) {
  const title = tag(song.title) || 'Tekken';
  const artist = tag(song.artists) || 'Tekken';
  const dest = path.join(destDir, `${safeName(artist)} - ${safeName(title)}.m4a`);
  try {
    await access(dest);
    return dest;
  } catch {
    /* cut it */
  }
  const start = Math.max(0, Number(song.start) || 0);
  const end = Math.max(start + 1, Number(song.end) || start + 1);
  await runFfmpeg([
    '-y',
    '-ss', start.toFixed(3),
    '-t', Math.max(1, end - start).toFixed(3),
    '-i', filmPath,
    '-vn',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-metadata', `title=${title}`,
    '-metadata', `artist=${artist}`,
    '-metadata', `album=${tag(song.album) || 'Tekken'}`,
    dest,
  ]);
  return dest;
}

export async function downloadSong(destDir, song) {
  const title = String(song.title || '').trim();
  const artist = primaryArtist(song.artists) || 'NA';
  const direct = String(song.url || '').match(/^https:\/\/music\.youtube\.com\/watch\?v=([\w-]{11})/)?.[1];
  const chosen = direct ? { id: direct } : await chooseMusic(song);
  const output = path.join(destDir, `${safeName(artist)} - ${safeName(title)}.%(ext)s`);
  return runYtDlp([
    '-x',
    '--audio-format', 'm4a',
    '--no-playlist',
    '--no-overwrites',
    '--print', 'after_move:filepath',
    '-o', output,
    `https://www.youtube.com/watch?v=${chosen.id}`,
  ]);
}
