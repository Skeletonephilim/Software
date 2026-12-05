import { app, BrowserWindow, protocol, ipcMain, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile, copyFile, unlink, access } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { relocateTapes, scanLibrary } from './library.mjs';
import { searchMusic } from './search.mjs';
import { latestAlbums } from './releases.mjs';
import { downloadSong, downloadFilm, saveClip, findLocal, chooseMusic } from './acquire.mjs';
import { lastfm } from './lastfm.mjs';
import { audioFor, forgetAudio, station } from './radio.mjs';
import { titlePlace } from './taste-name.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setName('Scrowplay');
app.setPath('userData', path.join(homedir(), '.local', 'share', 'scrowplay'));

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'scrowplay',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

const tracks = new Map();
let mainWindow = null;

function dataPath(...parts) {
  return path.join(app.getPath('userData'), ...parts);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(value));
  await rename(temp, file);
}

function defaultState() {
  return {
    settings: {
      volume: 0.85,
      amp: 1,
      bass: 0,
      mid: 0,
      treble: 0,
      scheme: 'crimson',
      uiSounds: true,
      wave: false,
      logo: 'mark',
      wallpaper: 'auto',
      musicRoot: path.join(homedir(), 'Music'),
    },
    lastfm: null,
    favorites: [],
    playlists: [],
    history: [],
    queue: [],
    queueIndex: 0,
    map: { places: [], nodes: [] },
  };
}

function remember(list) {
  tracks.clear();
  for (const track of list) tracks.set(track.id, track);
  return list;
}

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.flac') return 'audio/flac';
  if (ext === '.ogg' || ext === '.opus') return 'audio/ogg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.aac') return 'audio/aac';
  if (ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mkv') return 'video/x-matroska';
  return 'audio/mp4';
}

function ranged(file, total, range, mime) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  if (!match) return null;
  let start = match[1] === '' ? null : Number(match[1]);
  let end = match[2] === '' ? null : Number(match[2]);
  if (start === null && end !== null) {
    start = Math.max(total - end, 0);
    end = total - 1;
  } else {
    start = start ?? 0;
    end = Math.min(end ?? total - 1, total - 1);
  }
  if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || end < start) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  }
  return new Response(Readable.toWeb(createReadStream(file, { start, end })), {
    status: 206,
    headers: {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${total}`,
    },
  });
}

function cropSquare(input, output) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', input,
      '-vf', 'scale=700:700:force_original_aspect_ratio=increase,crop=700:700',
      '-frames:v', '1',
      '-q:v', '2',
      output,
    ], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Could not crop that image.'))));
  });
}

function imageType(file) {
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.webp')) return 'image/webp';
  if (file.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#070707',
    title: 'Scrowplay',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  const dev = process.env.ELECTRON_RENDERER_URL;
  if (dev) mainWindow.loadURL(dev);
  else mainWindow.loadFile(path.join(root, 'dist', 'index.html'));
}

if (gotLock) {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    await mkdir(dataPath('art'), { recursive: true });
    await unlink(dataPath('spotify.json')).catch(() => undefined);
    protocol.handle('scrowplay', async (request) => {
      const url = new URL(request.url);
      if (url.hostname === 'art') {
        const file = dataPath('art', path.basename(url.pathname));
        try {
          const data = await readFile(file);
          const type = imageType(file);
          return new Response(data, { headers: { 'Content-Type': type, 'Cache-Control': 'no-cache' } });
        } catch {
          return new Response(null, { status: 404 });
        }
      }
      if (url.hostname === 'stream') {
        const id = decodeURIComponent(url.pathname.replace(/^\//, '')).replace(/[^A-Za-z0-9_-]/g, '');
        if (!id) return new Response(null, { status: 404 });
        try {
          const { url: target, availableAt } = await audioFor(id);
          const headers = new Headers({
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          });
          const range = request.headers.get('range');
          if (range) headers.set('Range', range);
          if (availableAt > Date.now()) await delay(Math.min(availableAt - Date.now(), 15000));
          let upstream = await fetch(target, { headers });
          for (let retry = 0; upstream.status === 403 && retry < 6; retry += 1) {
            await upstream.body?.cancel().catch(() => undefined);
            await delay(1000);
            upstream = await fetch(target, { headers });
          }
          if (upstream.status === 403) forgetAudio(id);
          const out = new Headers();
          for (const key of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
            const value = upstream.headers.get(key);
            if (value) out.set(key, value);
          }
          if (!out.has('content-type')) out.set('content-type', 'audio/mp4');
          out.set('access-control-allow-origin', '*');
          return new Response(upstream.body, { status: upstream.status, headers: out });
        } catch (error) {
          return new Response(error instanceof Error ? error.message : 'Stream failed', { status: 502 });
        }
      }
      if (url.hostname === 'cache') {
        const name = path.basename(decodeURIComponent(url.pathname));
        const file = path.join(dataPath('jungle-cache'), name);
        try {
          const info = await stat(file);
          const mime = mimeFor(file);
          const range = request.headers.get('range');
          if (range) return ranged(file, info.size, range, mime);
          return new Response(Readable.toWeb(createReadStream(file)), {
            headers: { 'Content-Type': mime, 'Content-Length': String(info.size), 'Accept-Ranges': 'bytes' },
          });
        } catch {
          return new Response(null, { status: 404 });
        }
      }
      if (url.hostname === 'track') {
        const id = decodeURIComponent(url.pathname.replace(/^\//, ''));
        const track = tracks.get(id);
        if (!track) return new Response(null, { status: 404 });
        const info = await stat(track.path);
        const mime = mimeFor(track.path);
        const range = request.headers.get('range');
        if (range) return ranged(track.path, info.size, range, mime);
        return new Response(Readable.toWeb(createReadStream(track.path)), {
          headers: {
            'Content-Type': mime,
            'Content-Length': String(info.size),
            'Accept-Ranges': 'bytes',
          },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    ipcMain.handle('library:scan', async () => {
      const state = await readJson(dataPath('state.json'), defaultState());
      const rootDir = state.settings?.musicRoot || path.join(homedir(), 'Music');
      const moved = await relocateTapes(rootDir);
      const library = remember(await scanLibrary(rootDir, dataPath('art')));
      if (moved.length) {
        const byBase = new Map(library.map((track) => [path.basename(track.path), track.id]));
        const playlists = Array.isArray(state.playlists) ? state.playlists : [];
        for (const group of moved) {
          const trackIds = group.files.map((name) => byBase.get(name)).filter(Boolean);
          if (!trackIds.length) continue;
          const existing = playlists.find((item) => item.id === group.id);
          if (existing) existing.trackIds = [...existing.trackIds, ...trackIds.filter((id) => !existing.trackIds.includes(id))];
          else playlists.push({ id: group.id, name: group.name, trackIds, placeId: group.placeId });
        }
        state.playlists = playlists;
        await writeJson(dataPath('state.json'), state);
      }
      return library;
    });

    ipcMain.handle('music:search', async (_event, query) => searchMusic(query));

    ipcMain.handle('music:releases', async (_event, artists) => latestAlbums(artists));

    ipcMain.handle('radio:station', async (_event, body) => station(body || {}));

    ipcMain.handle('radio:resolve', async (_event, song) => {
      const chosen = await chooseMusic(song || {});
      return { videoId: chosen.id, title: String(song?.title || chosen.title || ''), artists: String(song?.artists || ''), art: '' };
    });

    ipcMain.handle('taste:title', async (_event, artists, taken) => titlePlace(artists, taken));

    ipcMain.handle('jungle:clip', async (_event, body) => {
      const film = path.join(dataPath('jungle-cache'), path.basename(String(body?.file || '')));
      await access(film);
      const state = await readJson(dataPath('state.json'), defaultState());
      const rootDir = state.settings?.musicRoot || path.join(homedir(), 'Music');
      const destDir = path.join(rootDir, 'Downloads');
      await mkdir(destDir, { recursive: true });
      const dest = await saveClip(destDir, film, body || {});
      const library = remember(await scanLibrary(rootDir, dataPath('art')));
      const saved = library.find((track) => track.path === dest) || findLocal(library, body || {});
      if (!saved) throw new Error('Cut the file, but it did not match the song.');
      return { tracks: library, trackId: saved.id };
    });

    ipcMain.handle('jungle:film', async (_event, url) => {
      const dir = dataPath('jungle-cache');
      await mkdir(dir, { recursive: true });
      const file = await downloadFilm(dir, String(url || ''));
      return { file: path.basename(file) };
    });

    ipcMain.handle('jungle:store', async (_event, song) => {
      const dir = dataPath('jungle-cache');
      await mkdir(dir, { recursive: true });
      const file = await downloadSong(dir, song || {});
      return { file: path.basename(file) };
    });

    ipcMain.handle('jungle:drop', async (_event, name) => {
      const file = path.join(dataPath('jungle-cache'), path.basename(String(name || '')));
      await unlink(file).catch(() => undefined);
      return true;
    });

    ipcMain.handle('jungle:keep', async (_event, name, song) => {
      const cached = path.join(dataPath('jungle-cache'), path.basename(String(name || '')));
      const state = await readJson(dataPath('state.json'), defaultState());
      const rootDir = state.settings?.musicRoot || path.join(homedir(), 'Music');
      const destDir = path.join(rootDir, 'Downloads');
      await mkdir(destDir, { recursive: true });
      const dest = path.join(destDir, path.basename(cached));
      await copyFile(cached, dest);
      const library = remember(await scanLibrary(rootDir, dataPath('art')));
      const saved = findLocal(library, song || {});
      if (!saved) throw new Error('Saved the file, but it did not match the song.');
      return { tracks: library, trackId: saved.id };
    });

    ipcMain.handle('library:acquire', async (_event, song) => {
      const state = await readJson(dataPath('state.json'), defaultState());
      const rootDir = state.settings?.musicRoot || path.join(homedir(), 'Music');
      const destDir = path.join(rootDir, 'Downloads');
      await mkdir(destDir, { recursive: true });
      let library = tracks.size
        ? [...tracks.values()]
        : remember(await scanLibrary(rootDir, dataPath('art')));
      const existing = findLocal(library, song || {});
      if (existing) return { tracks: library, trackId: existing.id };
      await downloadSong(destDir, song || {});
      library = remember(await scanLibrary(rootDir, dataPath('art')));
      const saved = findLocal(library, song || {});
      if (!saved) throw new Error('The file downloaded, but it did not match the song.');
      return { tracks: library, trackId: saved.id };
    });

    ipcMain.handle('state:load', async () => readJson(dataPath('state.json'), defaultState()));
    ipcMain.handle('state:save', async (_event, value) => {
      await writeJson(dataPath('state.json'), value);
      return true;
    });
    ipcMain.on('state:save-sync', (event, value) => {
      try {
        const file = dataPath('state.json');
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, JSON.stringify(value));
        renameSync(`${file}.tmp`, file);
        event.returnValue = true;
      } catch (error) {
        event.returnValue = String(error);
      }
    });

    ipcMain.handle('library:import', async () => {
      const chosen = await dialog.showOpenDialog(mainWindow, {
        title: 'Add songs to Scrowplay',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Audio', extensions: ['m4a', 'mp3', 'flac', 'ogg', 'wav', 'opus', 'aac'] }],
      });
      if (chosen.canceled || chosen.filePaths.length === 0) return [];
      const state = await readJson(dataPath('state.json'), defaultState());
      const destDir = path.join(state.settings?.musicRoot || path.join(homedir(), 'Music'), 'Downloads');
      await mkdir(destDir, { recursive: true });
      for (const file of chosen.filePaths) {
        const dest = path.join(destDir, path.basename(file));
        if (path.resolve(file) !== path.resolve(dest)) await copyFile(file, dest);
      }
      return remember(await scanLibrary(state.settings?.musicRoot || path.join(homedir(), 'Music'), dataPath('art')));
    });

    ipcMain.handle('shell:open', async (_event, url) => {
      if (typeof url !== 'string' || !/^https:\/\//.test(url)) throw new Error('Only https links can be opened.');
      await shell.openExternal(url);
    });

    ipcMain.handle('lastfm', async (_event, op, payload) => lastfm(op, payload));

    ipcMain.handle('playlist:cover', async (_event, playlistId) => {
      const id = String(playlistId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      if (!id) throw new Error('Open a playlist first.');
      const chosen = await dialog.showOpenDialog(mainWindow, {
        title: 'Playlist icon, cropped to 700×700',
        properties: ['openFile'],
        filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      });
      if (chosen.canceled || chosen.filePaths.length === 0) return null;
      const file = chosen.filePaths[0];
      const dest = dataPath('art', `playlist-${id}.jpg`);
      const temp = `${dest}.part`;
      try {
        await cropSquare(file, temp);
        await rename(temp, dest);
      } catch {
        await unlink(temp).catch(() => undefined);
        const raw = path.extname(file).toLowerCase();
        const ext = raw === '.png' ? 'png' : raw === '.webp' ? 'webp' : 'jpg';
        await copyFile(file, dataPath('art', `playlist-${id}.${ext}`));
        return { cover: `playlist-${id}`, ext };
      }
      await unlink(dataPath('art', `playlist-${id}.png`)).catch(() => undefined);
      await unlink(dataPath('art', `playlist-${id}.webp`)).catch(() => undefined);
      return { cover: `playlist-${id}`, ext: 'jpg' };
    });

    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
