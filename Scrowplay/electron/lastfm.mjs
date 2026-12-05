import { createHash } from 'node:crypto';

function sign(params, secret) {
  const raw = Object.keys(params).sort().map((key) => key + params[key]).join('') + secret;
  return createHash('md5').update(raw, 'utf8').digest('hex');
}

async function call(params, secret) {
  const body = new URLSearchParams({ ...params, api_sig: sign(params, secret), format: 'json' });
  const response = await fetch('https://ws.audioscrobbler.com/2.0/', { method: 'POST', body });
  const json = await response.json();
  if (json.error) {
    const error = new Error(json.message || `last.fm ${json.error}`);
    error.code = json.error;
    throw error;
  }
  return json;
}

export async function lastfm(op, payload) {
  const apiKey = payload?.apiKey?.trim();
  const secret = payload?.secret?.trim();
  if (!apiKey || !secret) throw new Error('Add a last.fm API key and shared secret first.');
  if (op === 'token') {
    const json = await call({ method: 'auth.getToken', api_key: apiKey }, secret);
    return { token: json.token };
  }
  if (op === 'session') {
    const json = await call({ method: 'auth.getSession', api_key: apiKey, token: payload.token }, secret);
    return { sessionKey: json.session.key, username: json.session.name };
  }
  if (op === 'now') {
    await call({
      method: 'track.updateNowPlaying',
      artist: payload.artist,
      track: payload.track,
      api_key: apiKey,
      sk: payload.sessionKey,
    }, secret);
    return { ok: true };
  }
  if (op === 'scrobble') {
    await call({
      method: 'track.scrobble',
      artist: payload.artist,
      track: payload.track,
      timestamp: String(payload.timestamp),
      api_key: apiKey,
      sk: payload.sessionKey,
    }, secret);
    return { ok: true };
  }
  if (op === 'similar') {
    const params = new URLSearchParams({
      method: 'artist.getsimilar',
      artist: payload.artist,
      api_key: apiKey,
      limit: '6',
      format: 'json',
    });
    const response = await fetch(`https://ws.audioscrobbler.com/2.0/?${params}`);
    const json = await response.json();
    const list = json?.similarartists?.artist ?? [];
    return list.map((artist) => artist.name).filter(Boolean);
  }
  if (op === 'loved') {
    const params = new URLSearchParams({
      method: 'user.getLovedTracks',
      user: payload.username,
      api_key: apiKey,
      limit: '40',
      format: 'json',
    });
    const response = await fetch(`https://ws.audioscrobbler.com/2.0/?${params}`);
    const json = await response.json();
    const list = json?.lovedtracks?.track ?? [];
    return list.map((track) => track?.artist?.name).filter(Boolean);
  }
  if (op === 'top') {
    const json = await read({ method: 'user.gettopartists', user: payload.username, api_key: apiKey, period: 'overall', limit: '8' });
    return asList(json?.topartists?.artist).map((artist) => artist.name).filter(Boolean);
  }
  if (op === 'album') {
    const json = await read({ method: 'album.getInfo', artist: payload.artist, album: payload.album, api_key: apiKey });
    return mapTracks(json?.album?.tracks?.track, payload.artist, art(json?.album?.image));
  }
  if (op === 'chart') {
    if (!payload.username) throw new Error('Confirm Last.fm in Settings to load your charts.');
    return chart(apiKey, payload.username);
  }
  if (op === 'played') {
    if (!payload.username) throw new Error('Confirm Last.fm in Settings to load your albums.');
    return played(apiKey, payload.username);
  }
  if (op === 'listeners') {
    if (!payload.username) throw new Error('Confirm Last.fm in Settings to load your listening.');
    return listeners(apiKey, payload.username);
  }
  throw new Error(`Unknown last.fm operation ${op}`);
}

function asList(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function who(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.name || '';
}

function art(images) {
  const list = asList(images);
  const pick = [...list].reverse().find((image) => image?.['#text']);
  return String(pick?.['#text'] || '').replace(/^http:\/\//, 'https://');
}

function mapTracks(list, artist, albumArt) {
  return asList(list).map((track) => ({
    title: String(track.name || '').replace(/\s+/g, ' ').trim(),
    artists: who(track.artist) || artist || '',
    playcount: String(track.playcount || ''),
    url: track.url || '',
    art: art(track.image) || albumArt || '',
  })).filter((track) => track.title);
}

function mapAlbum(row, tracks = []) {
  return {
    name: String(row.name || '').replace(/\s+/g, ' ').trim(),
    artist: who(row.artist),
    playcount: String(row.playcount || ''),
    art: art(row.image),
    url: row.url || '',
    tracks,
  };
}

async function read(params) {
  const query = new URLSearchParams({ ...params, format: 'json' });
  const response = await fetch(`https://ws.audioscrobbler.com/2.0/?${query}`, { signal: AbortSignal.timeout(12000) });
  const json = await response.json();
  if (json.error) throw new Error(json.message || `last.fm ${json.error}`);
  return json;
}

async function albumTracks(apiKey, artist, name, albumArt) {
  try {
    const json = await read({ method: 'album.getInfo', api_key: apiKey, artist, album: name });
    return mapTracks(json?.album?.tracks?.track, artist, art(json?.album?.image) || albumArt);
  } catch {
    return [];
  }
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      out[current] = await fn(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => worker()));
  return out;
}

async function chart(apiKey, username) {
  const [artistsJson, albumsJson, tracksJson] = await Promise.all([
    read({ method: 'user.gettopartists', user: username, api_key: apiKey, period: 'overall', limit: '6' }),
    read({ method: 'user.gettopalbums', user: username, api_key: apiKey, period: 'overall', limit: '6' }),
    read({ method: 'user.gettoptracks', user: username, api_key: apiKey, period: 'overall', limit: '8' }),
  ]);
  const artists = asList(artistsJson?.topartists?.artist).map((artist) => ({
    name: artist.name,
    playcount: String(artist.playcount || ''),
    art: art(artist.image),
    url: artist.url || '',
  })).filter((artist) => artist.name);
  const albumRows = asList(albumsJson?.topalbums?.album).map((row) => mapAlbum(row)).filter((album) => album.name);
  const albums = await pool(albumRows, 3, async (album) => ({
    ...album,
    tracks: await albumTracks(apiKey, album.artist, album.name, album.art),
  }));
  const tracks = mapTracks(tracksJson?.toptracks?.track);
  const catalog = await pool(artists, 3, async (artist) => {
    const [albumJson, trackJson] = await Promise.all([
      read({ method: 'artist.gettopalbums', artist: artist.name, api_key: apiKey, limit: '3' }).catch(() => null),
      read({ method: 'artist.gettoptracks', artist: artist.name, api_key: apiKey, limit: '5' }).catch(() => null),
    ]);
    const rows = asList(albumJson?.topalbums?.album).map((row) => mapAlbum(row, [])).filter((album) => album.name);
    const withTracks = await pool(rows, 2, async (album, index) => (
      index === 0 ? { ...album, tracks: await albumTracks(apiKey, artist.name, album.name, album.art) } : album
    ));
    return {
      artist: artist.name,
      playcount: artist.playcount,
      art: artist.art,
      tracks: mapTracks(trackJson?.toptracks?.track, artist.name, artist.art),
      albums: withTracks,
    };
  });
  return { artists, albums, tracks, catalog };
}

function shuffle(list) {
  const next = list.slice();
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}

async function played(apiKey, username) {
  const pages = await Promise.all(['7day', '1month', '12month', 'overall'].map((period) => (
    read({ method: 'user.gettopalbums', user: username, api_key: apiKey, period, limit: '24' }).catch(() => null)
  )));
  const seen = new Set();
  const rows = [];
  for (const json of pages) {
    for (const row of asList(json?.topalbums?.album)) {
      const album = mapAlbum(row);
      const key = `${album.artist}|${album.name}`.toLowerCase();
      if (!album.name || seen.has(key)) continue;
      seen.add(key);
      rows.push(album);
    }
  }
  const draw = shuffle(rows).slice(0, 8);
  return pool(draw, 3, async (album) => ({
    ...album,
    tracks: await albumTracks(apiKey, album.artist, album.name, album.art),
  }));
}

let lastHeard = '';

async function listeners(apiKey, username) {
  const choices = ['7day', '1month', '12month'].filter((period) => period !== lastHeard);
  const period = choices[Math.floor(Math.random() * choices.length)];
  lastHeard = period;
  const json = await read({ method: 'user.gettoptracks', user: username, api_key: apiKey, period, limit: '50' });
  const counts = new Map();
  for (const track of asList(json?.toptracks?.track)) {
    const name = who(track.artist);
    if (!name) continue;
    const key = name.toLowerCase();
    const row = counts.get(key) || { name, score: 0 };
    row.score += Number(track.playcount) || 1;
    counts.set(key, row);
  }
  const artists = [...counts.values()].sort((a, b) => b.score - a.score).slice(0, 8).map((row) => row.name);
  return { period, artists };
}
