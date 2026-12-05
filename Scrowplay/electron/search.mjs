function decode(text) {
  return text
    .replaceAll('\\u0026', '&')
    .replaceAll('\\"', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"');
}

function musicLike(title, owner) {
  const blob = `${title} ${owner}`.toLowerCase();
  if (/fortnite|parodie|parody|remix|cover|slowed|reverb|sped|speed up|nightcore|karaoke|8-bit|chipmunk|reaction|gameplay|podcast|interview|freestyle|skyrock|planète|planete|reloaded/.test(blob)) return 0;
  if (/ - topic$|vevo|official audio|official video|officiel|records|music/.test(blob)) return 2;
  return 1;
}

function youtubeHits(html) {
  const out = [];
  const seen = new Set();
  const parts = html.split('"videoRenderer"').slice(1, 16);
  for (const part of parts) {
    const id = part.match(/"videoId":"([\w-]{11})"/)?.[1];
    const title = part.match(/"title":\{"runs":\[\{"text":"((?:\\.|[^"\\]){1,180})"/)?.[1];
    const owner = part.match(/"ownerText":\{"runs":\[\{"text":"((?:\\.|[^"\\]){1,120})"/)?.[1] || '';
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const cleanTitle = decode(title);
    const cleanOwner = decode(owner);
    out.push({
      id: `yt:${id}`,
      title: cleanTitle,
      artists: cleanOwner || 'YouTube',
      album: '',
      art: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      source: 'YouTube',
      url: `https://www.youtube.com/watch?v=${id}`,
      music: musicLike(cleanTitle, cleanOwner) >= 2,
      rank: musicLike(cleanTitle, cleanOwner),
    });
  }
  return out;
}

async function getJson(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Scrowplay', 'Accept': 'application/json' },
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) return null;
  return response.json();
}

export async function searchMusic(raw) {
  const query = String(raw || '').trim();
  if (query.length < 2) return [];
  const encoded = encodeURIComponent(query);
  const [deezer, itunes, youtube] = await Promise.all([
    getJson(`https://api.deezer.com/search?q=${encoded}&limit=8`).catch(() => null),
    getJson(`https://itunes.apple.com/search?term=${encoded}&entity=song&media=music&limit=8`).catch(() => null),
    fetch(`https://www.youtube.com/results?search_query=${encoded}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(9000),
    }).then((response) => (response.ok ? response.text() : '')).catch(() => ''),
  ]);

  const music = [];
  for (const row of deezer?.data || []) {
    if (!row?.title) continue;
    music.push({
      id: `dz:${row.id}`,
      title: row.title,
      artists: row.artist?.name || '',
      album: row.album?.title || '',
      art: row.album?.cover_medium || row.artist?.picture_medium || '',
      source: 'Deezer',
      url: row.link,
      music: true,
      rank: 4,
    });
  }
  for (const row of itunes?.results || []) {
    if (row.wrapperType && row.wrapperType !== 'track') continue;
    music.push({
      id: `am:${row.trackId}`,
      title: row.trackName,
      artists: row.artistName || '',
      album: row.collectionName || '',
      art: String(row.artworkUrl100 || '').replace(/\d+x\d+bb/, '300x300bb'),
      source: 'Apple Music',
      url: row.trackViewUrl,
      music: true,
      rank: 3,
    });
  }
  const videos = youtube ? youtubeHits(youtube) : [];
  const ordered = [...music, ...videos.filter((hit) => hit.rank > 0)].sort((a, b) => b.rank - a.rank);
  const seen = new Set();
  return ordered.filter((hit) => {
    const key = `${hit.title}|${hit.artists}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 18);
}
