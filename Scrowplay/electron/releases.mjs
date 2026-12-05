const EXTRA_QUERIES = {
  bones: ['TeamSESH'],
  uicideboy: ['$uicideboy$'],
  uicideboys: ['$uicideboy$'],
};

function fold(value) {
  return String(value || '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
}

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) return null;
  return response.json();
}

function pickArtist(rows, name) {
  const want = fold(name);
  const exact = rows.filter((row) => fold(row.name) === want);
  const pool = exact.length ? exact : rows.filter((row) => {
    const found = fold(row.name);
    return found.includes(want) || want.includes(found);
  });
  pool.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0));
  return pool[0] || null;
}

async function resolveArtist(name) {
  const queries = [name, ...(EXTRA_QUERIES[fold(name)] || [])];
  let best = null;
  for (const query of queries) {
    const found = await getJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=8`);
    const pick = pickArtist(found?.data || [], name === 'BONES' ? 'Bones' : name);
    if (pick && (!best || (pick.nb_fan || 0) > (best.nb_fan || 0))) best = pick;
  }
  return best;
}

function shape(detail, fallback) {
  const artist = detail?.artist?.name || fallback?.artist || '';
  return {
    id: `dz-album:${detail?.id || fallback?.id}`,
    title: detail?.title || fallback?.title || '',
    artist,
    date: detail?.release_date || fallback?.release_date || '',
    art: detail?.cover_big || detail?.cover_medium || fallback?.cover_big || fallback?.cover_medium || '',
    url: detail?.link || fallback?.link || '',
    tracks: (detail?.tracks?.data || []).slice(0, 40).map((track) => ({
      id: `dz:${track.id}`,
      title: track.title,
      artists: track.artist?.name || artist,
      url: track.link || detail?.link || fallback?.link || '',
    })),
  };
}

async function detailOf(row) {
  const detail = await getJson(`https://api.deezer.com/album/${row.id}`);
  return shape(detail, row);
}

async function albumsInYear(name, year) {
  const artist = await resolveArtist(name);
  if (!artist?.id) return [];
  const listed = await getJson(`https://api.deezer.com/artist/${artist.id}/albums?limit=80`);
  const seen = new Set();
  const picks = [];
  for (const row of listed?.data || []) {
    if (row.record_type !== 'album') continue;
    if (!String(row.release_date || '').startsWith(String(year))) continue;
    const title = fold(row.title);
    if (seen.has(title)) continue;
    seen.add(title);
    picks.push(row);
    if (picks.length >= 6) break;
  }
  const albums = [];
  for (const row of picks) {
    try {
      const album = await detailOf(row);
      if (album.title) albums.push(album);
    } catch {
      /* skip a release that did not open */
    }
  }
  return albums;
}

async function echoAlbum() {
  const detail = await getJson('https://api.deezer.com/album/1139040131');
  if (detail?.title) return shape(detail, { artist: 'Ecco2k', title: 'Echo' });
  const found = await getJson(`https://api.deezer.com/search/album?q=${encodeURIComponent('Echo Ecco2k')}&limit=5`);
  const row = (found?.data || []).find((album) => fold(album.title) === 'echo' && fold(album.artist?.name) === 'ecco2k');
  return row ? detailOf(row) : null;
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

export async function latestAlbums(payload) {
  const year = Number(payload?.year) || new Date().getFullYear();
  const names = Array.isArray(payload) ? payload : payload?.names;
  const artists = [];
  const seen = new Set();
  for (const name of Array.isArray(names) ? names : []) {
    const clean = String(name || '').trim();
    const key = fold(clean);
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    artists.push(clean);
    if (artists.length >= 14) break;
  }
  const [echo, groups] = await Promise.all([
    echoAlbum().catch(() => null),
    pool(artists, 4, async (name) => {
      try {
        return await albumsInYear(name, year);
      } catch {
        return [];
      }
    }),
  ]);
  const rest = groups.flat().filter((album) => album && !(fold(album.title) === 'echo' && fold(album.artist).includes('ecco2k')));
  rest.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return echo ? [echo, ...rest] : rest;
}
