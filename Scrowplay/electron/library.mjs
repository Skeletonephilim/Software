import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';

const AUDIO = new Set(['.m4a', '.mp3', '.flac', '.ogg', '.wav', '.opus', '.aac']);

const TAPE_PLACES = {
  DRAIN_DIGITAL_TAPE: 'drain',
  ALBUMS_TAPE: 'drain',
  FUTURE_VIRTUA_TAPE: 'trap',
  V_COLLECTOR_TAPE: 'chambre',
  SOUNDTRACK_TAPE: 'bunker',
  'GTB_V_百合寿_TAPE': 'garden',
};

function tapeName(folder) {
  return folder.replace(/_TAPE$/i, '').replace(/_/g, ' ').trim();
}

function hash(text) {
  return createHash('sha1').update(text).digest('hex').slice(0, 16);
}

function usable(name) {
  const core = name.replace(/[^\p{L}\p{N}]+/gu, '');
  return core.length >= 2 && !/^\d+$/.test(core);
}

export function splitCredits(raw) {
  return raw
    .split(/\s*(?:_|featuring|feat\.?|ft\.?|,|&|\bx\b)\s*/i)
    .map((part) => part.replace(/[()[\]]/g, '').replace(/\s+/g, ' ').trim())
    .filter(usable);
}

export function parseFilename(file) {
  const ext = path.extname(file);
  let base = path.basename(file, ext).replace(/^(?:\d+[_ .-]+)+/, '');
  const parts = base.split(' - ');
  if (parts.length < 2) {
    const title = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return { artists: [], title: title || 'Untitled' };
  }
  const titleRaw = parts.slice(1).join(' - ');
  const title = titleRaw.replace(/_/g, ' ').replace(/\s*(?:featuring|feat\.?|ft\.?).*/i, '').replace(/\s+/g, ' ').trim();
  const featured = titleRaw.match(/(?:featuring|feat\.?|ft\.?)\s+(.+)/i);
  const artists = [...splitCredits(parts[0]), ...(featured ? splitCredits(featured[1]) : [])];
  const unique = [];
  const seen = new Set();
  for (const artist of artists) {
    const key = artist.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(artist);
  }
  return { artists: unique, title: title || 'Untitled' };
}

async function walk(dir, out) {
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else if (AUDIO.has(path.extname(entry.name).toLowerCase())) out.push(full);
  }
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      out[current] = await fn(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

function signatureOf(files, metas) {
  return hash(files.map((file, i) => `${file}|${metas[i].size}|${metas[i].mtimeMs}`).join('\n'));
}

export async function relocateTapes(root) {
  const downloads = path.join(root, 'Downloads');
  await mkdir(downloads, { recursive: true });
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const groups = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'Downloads' || entry.name.startsWith('.')) continue;
    const dir = path.join(root, entry.name);
    const names = await readdir(dir).catch(() => []);
    const audio = names.filter((name) => AUDIO.has(path.extname(name).toLowerCase()));
    if (audio.length === 0) continue;
    const files = [];
    for (const name of audio) {
      let destName = name;
      let dest = path.join(downloads, destName);
      try {
        await stat(dest);
        destName = `${entry.name}__${name}`;
        dest = path.join(downloads, destName);
      } catch {
        /* free name */
      }
      await rename(path.join(dir, name), dest);
      files.push(destName);
    }
    groups.push({
      id: `tape:${entry.name}`,
      name: tapeName(entry.name),
      placeId: TAPE_PLACES[entry.name] || null,
      files,
    });
  }
  return groups;
}

function scoreHit(track, row) {
  const title = track.title.toLowerCase();
  const artist = (track.artists[0] || '').toLowerCase();
  const foundTitle = String(row.trackName || '').toLowerCase();
  const foundArtist = String(row.artistName || '').toLowerCase();
  let score = 0;
  const titleSlice = title.slice(0, Math.min(18, title.length));
  if (titleSlice.length >= 4 && (foundTitle.includes(titleSlice) || title.includes(foundTitle.slice(0, 18)))) score += 3;
  if (artist.length >= 3 && foundArtist.includes(artist.slice(0, 12))) score += 3;
  return score;
}

async function enrichArt(tracks, artDir) {
  const missing = tracks.filter((track) => !track.hasArt && track.title);
  await pool(missing, 4, async (track) => {
    const query = [track.artists[0], track.title].filter(Boolean).join(' ');
    if (query.length < 3) return;
    try {
      const response = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&media=music&limit=6`, {
        signal: AbortSignal.timeout(8000),
      });
      const json = response.ok ? await response.json() : { results: [] };
      const rows = Array.isArray(json.results) ? json.results : [];
      let best = null;
      let bestScore = 0;
      for (const row of rows) {
        const score = scoreHit(track, row);
        if (score > bestScore) {
          best = row;
          bestScore = score;
        }
      }
      if (best?.artworkUrl100 && bestScore >= 3) {
        const artUrl = best.artworkUrl100.replace(/\d+x\d+bb/, '600x600bb');
        const image = await fetch(artUrl, { signal: AbortSignal.timeout(8000) });
        if (image.ok) {
          await writeFile(path.join(artDir, `${track.id}.jpg`), Buffer.from(await image.arrayBuffer()));
          track.hasArt = true;
          track.artExt = 'jpg';
          return;
        }
      }
      const deezer = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=5`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!deezer.ok) return;
      const found = await deezer.json();
      const title = track.title.toLowerCase();
      const artist = (track.artists[0] || '').toLowerCase();
      const row = (found.data || []).find((item) => {
        const name = String(item.title || '').toLowerCase();
        const who = String(item.artist?.name || '').toLowerCase();
        const slice = title.slice(0, 10);
        const titleOk = slice.length >= 4 && (name.includes(slice) || title.includes(name.slice(0, 10)));
        const artistOk = artist.length < 3 || who.includes(artist.slice(0, 8));
        return titleOk && artistOk;
      });
      const cover = row?.album?.cover_xl || row?.album?.cover_big;
      if (!cover) return;
      const image = await fetch(cover, { signal: AbortSignal.timeout(8000) });
      if (!image.ok) return;
      await writeFile(path.join(artDir, `${track.id}.jpg`), Buffer.from(await image.arrayBuffer()));
      track.hasArt = true;
      track.artExt = 'jpg';
    } catch {
      /* artwork stays empty */
    }
  });
}

export async function scanLibrary(root, artDir) {
  await mkdir(artDir, { recursive: true });
  const files = [];
  await walk(root, files);
  files.sort();
  const metas = await Promise.all(files.map(async (file) => {
    try {
      const info = await stat(file);
      return { size: info.size, mtimeMs: info.mtimeMs };
    } catch {
      return { size: 0, mtimeMs: 0 };
    }
  }));
  const signature = signatureOf(files, metas);
  const cachePath = path.join(artDir, '..', 'library-cache.json');
  try {
    const cached = JSON.parse(await readFile(cachePath, 'utf8'));
    if (cached.signature === signature && Array.isArray(cached.tracks)) {
      const pending = cached.tracks.some((track) => !track.hasArt);
      if (pending) {
        await enrichArt(cached.tracks, artDir);
        await writeFile(cachePath, JSON.stringify({ signature, tracks: cached.tracks }));
      }
      return cached.tracks;
    }
  } catch {
    /* fresh scan */
  }

  const tracks = (await pool(files, 4, async (file) => {
    const id = hash(file);
    const info = await stat(file).catch(() => null);
    const parsed = parseFilename(file);
    let artists = parsed.artists;
    let title = parsed.title;
    let album = '';
    let duration = 0;
    let hasArt = false;
    let artExt = '';
    try {
      const metadata = await parseFile(file, { duration: true, skipCovers: false });
      duration = metadata.format.duration ?? 0;
      const tagArtist = metadata.common.artist?.trim();
      const tagTitle = metadata.common.title?.trim();
      if (tagArtist && tagTitle && tagTitle.length < 180 && artists.length === 0) {
        artists = splitCredits(tagArtist);
        title = tagTitle;
      } else if (tagTitle && (!parsed.title || parsed.title.length > tagTitle.length + 24)) {
        title = tagTitle.replace(/\s*(feat\.?|ft\.?).*/i, '').trim() || title;
      }
      album = metadata.common.album?.trim() || '';
      const picture = metadata.common.picture?.[0];
      if (picture?.data?.length) {
        artExt = picture.format?.includes('png') ? 'png' : 'jpg';
        await writeFile(path.join(artDir, `${id}.${artExt}`), picture.data);
        hasArt = true;
      }
    } catch {
      /* filename facts still stand */
    }
    return {
      id,
      path: file,
      title,
      artists,
      album,
      folder: path.basename(path.dirname(file)),
      duration,
      mtime: info?.mtimeMs ?? 0,
      hasArt,
      artExt,
    };
  })).filter(Boolean);

  await enrichArt(tracks, artDir);
  await writeFile(cachePath, JSON.stringify({ signature, tracks }));
  return tracks;
}
