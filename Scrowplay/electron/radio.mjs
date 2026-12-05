import { chooseMusic, directAudio } from './acquire.mjs';

const HEADERS = {
  'Content-Type': 'application/json',
  Origin: 'https://music.youtube.com',
  Referer: 'https://music.youtube.com/',
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const SONGS_ONLY = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';
const SCORE = /\b(soundtracks?|sound tracks?|ost\d*|o s t|score|bgm|theme|opening|ending|tv size|sound collection|sound team|sound test|game music|music from|motion picture|anime)\b/;
const SCORE_JA = /サウンドトラック|サントラ|オリジナル|アニメ|劇伴/;
const STUDIOS = /\b(atlus|capcom|konami|square enix|nintendo|sega|bandai namco|koei tecmo|hoyo ?mix|fromsoftware|falcom|cygames|game freak)\b|コーエーテクモ/;
const scoreArtists = new Set();

function client() {
  return { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'en', gl: 'US' };
}

async function post(endpoint, body) {
  const response = await fetch(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ context: { client: client() }, ...body }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('YouTube Music did not answer.');
  return response.json();
}

function pageType(run) {
  return run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
}

function credits(runs) {
  const linked = runs.filter((run) => run.navigationEndpoint?.browseEndpoint && run.text);
  const people = linked.filter((run) => pageType(run) !== 'MUSIC_PAGE_TYPE_ALBUM').map((run) => run.text);
  const album = linked.find((run) => pageType(run) === 'MUSIC_PAGE_TYPE_ALBUM')?.text || '';
  if (people.length) return { artists: people.join(', '), album };
  const parts = runs.map((run) => run.text || '').join('').split('•').map((part) => part.trim())
    .filter((part) => part && !/^\d{4}$/.test(part) && !/^\d+(:\d{2})+$/.test(part) && !/views?$/i.test(part));
  return { artists: parts[0] || '', album: album || parts[1] || '' };
}

function parseQueue(json) {
  const songs = [];
  const seen = new Set();
  let continuation = '';
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.playlistPanelRenderer?.continuations?.[0]) {
      const next = node.playlistPanelRenderer.continuations[0];
      continuation = next.nextRadioContinuationData?.continuation || next.nextContinuationData?.continuation || continuation;
    }
    const row = node.playlistPanelVideoRenderer;
    if (row?.videoId && !seen.has(row.videoId)) {
      const title = row.title?.runs?.[0]?.text || row.title?.simpleText || '';
      if (title) {
        seen.add(row.videoId);
        const thumbs = row.thumbnail?.thumbnails || [];
        songs.push({
          videoId: row.videoId,
          title: title.replace(/\s+/g, ' ').trim(),
          ...credits(row.longBylineText?.runs || row.shortBylineText?.runs || []),
          art: thumbs[thumbs.length - 1]?.url || '',
          duration: 0,
        });
      }
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') visit(value);
    }
  };
  visit(json);
  return { songs, continuation };
}

function parseSearch(json) {
  const rows = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    const row = node.musicResponsiveListItemRenderer;
    if (row) {
      const videoId = row.playlistItemData?.videoId || row.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
      const columns = (row.flexColumns || []).map((column) => column.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []);
      const title = (columns[0] || []).map((run) => run.text || '').join('');
      if (videoId && title) rows.push({ videoId, title, ...credits(columns[1] || []) });
      return;
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') visit(value);
    }
  };
  visit(json);
  return rows;
}

function fold(text) {
  return String(text || '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').toLowerCase().trim();
}

function key(text) {
  return String(text || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function names(artists) {
  return String(artists || '').split(/,|&|\bfeat\.?|\bft\.?/i).map(key).filter((name) => name.length > 1);
}

function tidy(title) {
  return String(title || '')
    .replace(/[([【][^)\]】]*[)\]】]/g, ' ')
    .replace(/\b(official (music )?(video|audio)|lyric video|lyrics?|full|long version|hq|hd)\b/gi, ' ')
    .replace(/(\s+[-–—|~]+)+\s+/g, ' - ')
    .replace(/^[\s\-–—:|.~]+|[\s\-–—:|.~]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function overlap(want, have) {
  const words = key(want).split(' ').filter((word) => word.length > 1);
  if (!words.length) return 0;
  const found = new Set(key(have).split(' '));
  return words.filter((word) => found.has(word)).length / words.length;
}

function scoreMarked(song) {
  const raw = `${song.title} ${song.artists} ${song.album || ''}`.normalize('NFKC');
  return SCORE.test(fold(raw)) || SCORE_JA.test(raw) || STUDIOS.test(fold(raw));
}

function scoreLike(song, known) {
  return scoreMarked(song) || names(song.artists).some((name) => known.has(name) || scoreArtists.has(name));
}

function mentions(song, known) {
  const title = ` ${key(song.title)} `;
  return names(song.artists).some((name) => known.has(name)) || [...known].some((name) => name.length > 2 && title.includes(` ${name} `));
}

function fit(songs, mode, known) {
  if (mode !== 'score') return songs;
  for (const song of songs) {
    if (scoreMarked(song)) for (const name of names(song.artists)) scoreArtists.add(name);
  }
  return songs.filter((song) => scoreLike(song, known));
}

function junk(title) {
  const text = fold(title);
  const words = new Set(text.split(' ').filter(Boolean));
  if (text.includes('sped up') || text.includes('8d audio')) return true;
  return ['remix', 'parodie', 'parody', 'fortnite', 'slowed', 'reverb', 'cover', 'karaoke', 'nightcore', 'live'].some((word) => words.has(word));
}

function keepNew(songs, sourceId, seeds, avoid) {
  const base = new Set([...(seeds || []).map((song) => fold(song.title)), ...(avoid?.titles || []).map(fold)]);
  const videos = new Set(avoid?.videos || []);
  const artists = new Set((avoid?.artists || []).map(fold));
  return songs.filter((song) => {
    if (song.videoId === sourceId || videos.has(song.videoId)) return false;
    if (base.has(fold(song.title)) || junk(song.title)) return false;
    const artist = fold(String(song.artists || '').split(',')[0]);
    return !artist || !artists.has(artist);
  });
}

async function radioFrom(source) {
  return parseQueue(await post('next', {
    videoId: source,
    playlistId: `RDAMVM${source}`,
    isAudioOnly: true,
    tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
    enablePersistentPlaylistPanel: true,
  }));
}

async function sourceFor(seed, mode) {
  const title = tidy(seed.title);
  const lead = String(seed.artists || '').split(/,|&/)[0].trim();
  const want = new Set(names(seed.artists));
  const rows = parseSearch(await post('search', { query: `${lead} ${title}`.trim(), params: SONGS_ONLY }).catch(() => ({})));
  if (!title) {
    const theirs = rows.filter((row) => !junk(row.title) && names(row.artists).some((name) => want.has(name))).slice(0, 6);
    if (!theirs.length) throw new Error(`No songs found for ${lead}.`);
    return theirs[Math.floor(Math.random() * theirs.length)].videoId;
  }
  let best = null;
  for (const row of rows.slice(0, 8)) {
    const near = overlap(title, `${row.title} ${row.album}`);
    const same = names(row.artists).some((name) => want.has(name));
    const score = mode === 'score' && scoreLike(row, want);
    if (!(near >= 0.5 || (same && near >= 0.25) || (score && near >= 0.3))) continue;
    const value = near + (same ? 0.5 : 0) + (score ? 0.3 : 0);
    if (!best || value > best.value) best = { id: row.videoId, value };
  }
  if (best) return best.id;
  return (await chooseMusic(seed)).id;
}

function shuffled(count) {
  const out = Array.from({ length: count }, (_, index) => index);
  for (let index = out.length - 1; index > 0; index -= 1) {
    const pick = Math.floor(Math.random() * (index + 1));
    [out[index], out[pick]] = [out[pick], out[index]];
  }
  return out;
}

const SUNG = /\b(feat|ft|featuring|vocals?|lyrics?|sung|singer|acapella|a cappella|\bmc\b)\b/i;
const MIX_IDS = new Set(['HIr8vgRllxc', 'H1d_aEantvc', 'S5Xuu5FEVlM']);
const JUNGLE_ARTISTS = /\b(photek|source direct|hidden agenda|omni trio|foul play|dillinja|ed rush|optical|bad company|concord dawn|trace|dom (&|and) roland|dom roland|noisia|black sun empire|spor|current value|mefjus|audio|teebee|calyx|ltj bukem|peshay|wax doctor|alex reece|remarc|ray keith|origin unknown|4hero|pfm|ez rollers|calibre|logistics|lenzman|zero t|spectrasoul|seba|blu mar ten|nuphory|black balloons|venetian snares|squarepusher|enduser|bong-ra|the flashbulb|dev null|drumcorps|cardopusher|keiichi okabe|nobuyoshi sano|ayako saso|yoshie arakawa|yu miyake|akitaka tohyama)\b/;
const SCORE_OK = /\b(tekken|ridge racer|ace combat|wipeout|virtua fighter|daytona|soulcalibur|soul calibur|einhander|street fighter iii|marvel vs capcom)\b/;
const ATLUS = /\b(atlus|persona|meguro|megaten|nocturne|shin megami)\b/;
const LANES = {
  jungle: ['Photek', 'Source Direct', 'Omni Trio', 'Hidden Agenda', 'LTJ Bukem', 'Peshay', 'Wax Doctor', '4hero', 'Foul Play', 'Origin Unknown', 'Remarc jungle', 'Ray Keith jungle'],
  bass: ['Calibre drum and bass', 'Logistics drum and bass', 'Seba drum and bass', 'Blu Mar Ten', 'Zero T', 'Lenzman', 'nuphory', 'black balloons drum and bass', 'Noisia', 'Black Sun Empire', 'Spor', 'Dom & Roland', 'Ed Rush Optical', 'Dillinja', 'Bad Company drum and bass', 'Teebee', 'Current Value'],
  breakcore: ['Venetian Snares', 'Squarepusher', 'Enduser breakcore', 'Bong-Ra', 'The Flashbulb', 'Dev/Null breakcore', 'Drumcorps', 'Cardopusher'],
  tekken: ['Tekken 3 soundtrack', 'Tekken 2 soundtrack', 'Tekken Tag Tournament soundtrack', 'Tekken 1 soundtrack', 'Ridge Racer Type 4 soundtrack', 'Ace Combat 3 soundtrack', 'Wipeout 2097 soundtrack'],
};

function sung(song) {
  return SUNG.test(`${song?.title || ''} ${song?.artists || ''}`);
}

function castOk(song) {
  if (JUNGLE_ARTISTS.test(fold(song.artists))) return true;
  const people = names(song.artists);
  if (people.length <= 1) return true;
  return people.every((name) => JUNGLE_ARTISTS.test(name));
}

function trackFit(song, liked = new Set()) {
  if (!song?.videoId || !song.title || MIX_IDS.has(song.videoId) || sung(song)) return false;
  const text = fold(`${song.title} ${song.artists} ${song.album || ''}`);
  if (/\b(mix|mixes|megamix|continuous|dj set|session)\b/.test(text) || /\b\d+\s*hours?\b/.test(text)) return false;
  if (/\b(workout|karaoke|nightcore|sped up|8d audio|podcast|reaction|lyrics)\b/.test(text)) return false;
  if (junk(song.title)) return false;
  const artist = fold(String(song.artists || '').split(/,|&/)[0]);
  if (liked.has(artist)) return true;
  if (ATLUS.test(text)) return true;
  if (SCORE_OK.test(text)) return true;
  if (!castOk(song)) return false;
  return JUNGLE_ARTISTS.test(text) || /\b(jungle|drum and bass|drum bass|dnb|breakcore|neurofunk|amen|liquid)\b/.test(text);
}

function laneOf(song) {
  const text = fold(`${song.title} ${song.artists} ${song.album || ''}`);
  if (ATLUS.test(text)) return 'atlus';
  if (SCORE_OK.test(text)) return 'tekken';
  if (/\b(breakcore|venetian|squarepusher|enduser|bong ra|flashbulb|drumcorps)\b/.test(text)) return 'break';
  return 'jungle';
}

async function searchRows(query, songsOnly = false) {
  const body = { query };
  if (songsOnly) body.params = SONGS_ONLY;
  return parseSearch(await post('search', body).catch(() => ({})));
}

async function jungleStation({ seeds, continuation, avoid = {}, videoId = '' }) {
  const liked = new Set((seeds || []).filter((seed) => seed.title === 'liked').map((seed) => fold(String(seed.artists || '').split(/,|&/)[0])));
  const blockedArtists = new Set((avoid.artists || []).map((name) => fold(String(name).split(/,|&/)[0])));
  const blockedVideos = new Set(avoid.videos || []);
  const lanes = ['jungle', 'bass', 'breakcore', 'tekken'];
  const start = String(continuation || '').startsWith('jungle:')
    ? Number(continuation.slice(7)) || 0
    : Math.floor(Math.random() * 8);
  const songs = [];
  const seen = new Set();
  const perArtist = new Map();
  const perLane = { atlus: 0, tekken: 0, break: 0, jungle: 0 };
  const push = (song) => {
    if (!trackFit(song, liked) || seen.has(song.videoId) || blockedVideos.has(song.videoId)) return;
    const artist = fold(String(song.artists || '').split(/,|&/)[0]);
    if (artist && blockedArtists.has(artist)) return;
    const lane = laneOf(song);
    const laneCap = lane === 'atlus' ? 1 : lane === 'tekken' ? 3 : 6;
    if (perLane[lane] >= laneCap) return;
    const cap = liked.has(artist) ? 4 : 2;
    if (artist && (perArtist.get(artist) || 0) >= cap) return;
    seen.add(song.videoId);
    if (artist) perArtist.set(artist, (perArtist.get(artist) || 0) + 1);
    perLane[lane] += 1;
    songs.push({
      videoId: song.videoId,
      title: tidy(song.title),
      artists: song.artists || '',
      art: song.art || '',
      duration: 0,
    });
  };
  for (let step = 0; step < lanes.length; step += 1) {
    const lane = lanes[step];
    const list = LANES[lane];
    const rows = await searchRows(list[(start + step) % list.length], true);
    let took = 0;
    for (const row of rows) {
      const before = songs.length;
      push(row);
      if (songs.length > before) took += 1;
      if (took >= 3) break;
    }
  }
  if (start % 4 === 0) {
    const rows = await searchRows('Shin Megami Tensei Nocturne soundtrack', true);
    for (const row of rows) push(row);
  }
  if (videoId && !blockedVideos.has(videoId)) {
    const page = await radioFrom(videoId).catch(() => null);
    if (page) for (const row of page.songs) push(row);
  }
  for (let index = songs.length - 1; index > 0; index -= 1) {
    const pick = Math.floor(Math.random() * (index + 1));
    [songs[index], songs[pick]] = [songs[pick], songs[index]];
  }
  if (!songs.length) throw new Error('Could not find an instrumental station right now.');
  return { songs: songs.slice(0, 12), continuation: `jungle:${start + 1}` };
}

async function placeStation({ seeds, avoid, videoId, seedIndex, mode }) {
  const known = new Set(seeds.flatMap((seed) => names(seed.artists)));
  const first = Math.min(Math.max(0, Number(seedIndex) || 0), Math.max(0, seeds.length - 1));
  const order = [...new Set([first, ...shuffled(seeds.length)])].filter((index) => seeds[index]).slice(0, 4);
  const tries = [...(videoId ? [{ videoId }] : []), ...order.map((index) => ({ seed: seeds[index] }))];
  if (!tries.length) throw new Error('This place has no songs to tune from.');
  let best = null;
  for (const attempt of tries) {
    const source = attempt.videoId || await sourceFor(attempt.seed, mode).catch(() => '');
    if (!source) continue;
    const page = await radioFrom(source).catch(() => null);
    if (!page) continue;
    const fresh = keepNew(page.songs, attempt.seed && !attempt.seed.title ? '' : source, seeds, avoid);
    const songs = fit(fresh, mode, known);
    const theme = mode === 'score'
      ? (fresh.length ? songs.length / fresh.length : 0)
      : (songs.some((song) => mentions(song, known)) ? 1 : 0);
    const result = { songs: songs.slice(0, 12), continuation: page.continuation, seed: source };
    if (theme >= 0.5 && songs.length >= 4) return result;
    if (songs.length >= 3 && (!best || theme > best.theme)) best = { theme, result };
  }
  if (best) return best.result;
  throw new Error('Could not find a station for this place right now.');
}

async function morePlace(continuation, seeds, avoid, mode) {
  const known = new Set(seeds.flatMap((seed) => names(seed.artists)));
  const songs = [];
  let next = continuation;
  for (let round = 0; next && round < (mode === 'score' ? 3 : 1); round += 1) {
    const page = parseQueue(await post('next', { continuation: next }));
    next = page.continuation;
    songs.push(...fit(keepNew(page.songs, '', seeds, avoid), mode, known));
    if (songs.length >= 6) break;
  }
  return { songs: songs.slice(0, 12), continuation: next };
}

export async function station({ seeds = [], avoid = {}, videoId = '', continuation = '', seedIndex = 0, mode = '' }) {
  if (mode === 'jungle') return jungleStation({ seeds, continuation, avoid, videoId });
  if (mode) {
    return continuation ? morePlace(continuation, seeds, avoid, mode) : placeStation({ seeds, avoid, videoId, seedIndex, mode });
  }
  if (continuation) {
    const page = parseQueue(await post('next', { continuation }));
    const songs = keepNew(page.songs, '', seeds, avoid);
    return { songs: songs.slice(0, 12), continuation: page.continuation };
  }
  let source = videoId;
  if (!source) {
    if (!seeds.length) throw new Error('This place has no songs to tune from.');
    const seed = seeds[Math.min(Math.max(0, Number(seedIndex) || 0), seeds.length - 1)];
    const chosen = await chooseMusic(seed);
    source = chosen.id;
  }
  const page = await radioFrom(source);
  const songs = keepNew(page.songs, source, seeds, avoid);
  return { songs: (songs.length ? songs : page.songs.filter((song) => song.videoId !== source)).slice(0, 12), continuation: page.continuation, seed: source };
}

const audioCache = new Map();
const audioPending = new Map();

export function forgetAudio(videoId) {
  audioCache.delete(videoId);
}

export function audioFor(videoId) {
  const cached = audioCache.get(videoId);
  if (cached && Date.now() - cached.at < 90 * 60 * 1000) return Promise.resolve(cached.stream);
  const pending = audioPending.get(videoId);
  if (pending) return pending;
  const job = directAudio(videoId).then((stream) => {
    audioCache.set(videoId, { stream, at: Date.now() });
    audioPending.delete(videoId);
    return stream;
  }).catch((error) => {
    audioPending.delete(videoId);
    throw error;
  });
  audioPending.set(videoId, job);
  return job;
}
