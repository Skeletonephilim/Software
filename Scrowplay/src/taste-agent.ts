import type { PlaceIcon, PlaceStyle } from './model';

export type TasteSong = { videoId: string; title: string; artists: string };
export type TasteMemory = {
  artists: Record<string, { name: string; plays: number; likes: number; dislikes: number; home: string }>;
  songs: Record<string, TasteSong & { plays: number; likes: number; dislikes: number }>;
  together: Record<string, Record<string, number>>;
  suggested: string[];
  declined: string[];
};

export type PlaceOffer = {
  name: string;
  style: PlaceStyle;
  icon: PlaceIcon;
  artists: string[];
  reason: string;
};

const ROOMS: { name: string; style: PlaceStyle; icon: PlaceIcon }[] = [
  { name: 'NIGHT ROOM', style: 'bunker', icon: 'bunker' },
  { name: 'SOUTH BLOCK', style: 'trap', icon: 'house' },
  { name: 'LOW CLUB', style: 'drain', icon: 'rave' },
  { name: 'FAR BUNKER', style: 'bunker', icon: 'bunker' },
  { name: 'SIDE YARD', style: 'garden', icon: 'garden' },
  { name: 'UPPER FLOOR', style: 'glyph', icon: 'chamber' },
  { name: 'WEST ROOM', style: 'glyph', icon: 'chamber' },
  { name: 'DOCK CLUB', style: 'drain', icon: 'rave' },
];

export function emptyTaste(): TasteMemory {
  return { artists: {}, songs: {}, together: {}, suggested: [], declined: [] };
}

function keyOf(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function primary(artists: string) {
  return artists.split(/,|&/)[0]?.trim() || artists;
}

export function observe(memory: TasteMemory, event: { kind: 'play' | 'like' | 'dislike'; song: TasteSong; home: string; company: string[] }): TasteMemory {
  const next: TasteMemory = {
    artists: { ...memory.artists },
    songs: { ...memory.songs },
    together: { ...memory.together },
    suggested: memory.suggested || [],
    declined: memory.declined || [],
  };
  const artist = primary(event.song.artists);
  const key = keyOf(artist);
  if (key) {
    const prev = next.artists[key];
    const row = prev ? { ...prev } : { name: artist, plays: 0, likes: 0, dislikes: 0, home: '' };
    row.plays += event.kind === 'play' ? 1 : 0;
    row.likes += event.kind === 'like' ? 1 : 0;
    row.dislikes += event.kind === 'dislike' ? 1 : 0;
    if (event.home) row.home = event.home;
    next.artists[key] = row;
  }
  if (event.song.videoId) {
    const prev = next.songs[event.song.videoId];
    const song = prev ? { ...prev } : { ...event.song, plays: 0, likes: 0, dislikes: 0 };
    song.plays += event.kind === 'play' ? 1 : 0;
    song.likes += event.kind === 'like' ? 1 : 0;
    song.dislikes += event.kind === 'dislike' ? 1 : 0;
    if (event.kind === 'like') song.dislikes = 0;
    if (event.kind === 'dislike') song.likes = 0;
    next.songs[event.song.videoId] = song;
  }
  const names = [artist, ...event.company.map(primary)].map(keyOf).filter(Boolean);
  for (const left of names) {
    const bag = { ...(next.together[left] || {}) };
    for (const right of names) if (right !== left) bag[right] = (bag[right] || 0) + 1;
    next.together[left] = bag;
  }
  return next;
}

export function claim(memory: TasteMemory, artists: string[], home: string, suggestedName = ''): TasteMemory {
  const next: TasteMemory = {
    ...memory,
    artists: { ...memory.artists },
    suggested: suggestedName ? [...(memory.suggested || []), suggestedName] : (memory.suggested || []),
    declined: memory.declined || [],
  };
  for (const name of artists.flatMap((value) => value.split(/,|&/).map((part) => part.trim()).filter(Boolean))) {
    const key = keyOf(name);
    if (!key) continue;
    const prev = next.artists[key];
    next.artists[key] = prev ? { ...prev, home } : { name, plays: 0, likes: 0, dislikes: 0, home };
  }
  return next;
}

export function dismiss(memory: TasteMemory, artists: string[], suggestedName: string): TasteMemory {
  const declined = new Set(memory.declined || []);
  for (const name of artists) declined.add(keyOf(name));
  return {
    ...memory,
    declined: [...declined],
    suggested: [...(memory.suggested || []), suggestedName],
  };
}

export function decide(memory: TasteMemory, seeds: { title: string; artists: string }[], taken: string[]) {
  const liked = Object.values(memory.songs).filter((song) => song.likes > 0 && song.dislikes === 0);
  const dislikedArtists = Object.values(memory.artists).filter((row) => row.dislikes > row.likes && row.dislikes > 0).map((row) => row.name);
  const dislikedVideos = Object.values(memory.songs).filter((song) => song.dislikes > 0).map((song) => song.videoId);
  const blocked = new Set(dislikedArtists.map(keyOf));
  const ranked = seeds.map((song, index) => ({ index, blocked: blocked.has(keyOf(primary(song.artists))) }));
  const open = ranked.filter((item) => !item.blocked);
  const bag = open.length ? open : ranked;
  const seedIndex = bag.length ? bag[Math.floor(Math.random() * bag.length)].index : 0;
  const lead = keyOf(primary(seeds[seedIndex]?.artists || ''));
  const pool = lead && !blocked.has(lead) ? liked.filter((song) => keyOf(primary(song.artists)) === lead) : [];
  let videoId = '';
  if (pool.length && Math.random() < 0.5) {
    const weight = pool.reduce((sum, song) => sum + song.likes, 0);
    let roll = Math.random() * weight;
    videoId = pool[pool.length - 1].videoId;
    for (const song of pool) {
      roll -= song.likes;
      if (roll <= 0) {
        videoId = song.videoId;
        break;
      }
    }
  }
  return {
    videoId,
    seedIndex,
    avoid: { videos: dislikedVideos, artists: dislikedArtists },
    suggestion: offer(memory, taken),
  };
}

function offer(memory: TasteMemory, taken: string[]): PlaceOffer | null {
  const used = new Set([...taken, ...(memory.suggested || [])].map((name) => name.toUpperCase()));
  const declined = new Set(memory.declined || []);
  const loose = Object.values(memory.artists)
    .filter((row) => !row.home && !declined.has(keyOf(row.name)) && row.dislikes <= row.likes && row.plays + row.likes >= 1)
    .sort((a, b) => (b.likes * 2 + b.plays) - (a.likes * 2 + a.plays));
  const weight = loose.reduce((sum, row) => sum + row.plays + row.likes, 0);
  if (loose.length < 3 || weight < 4) return null;
  const lead = loose[0];
  const friends = Object.entries(memory.together[keyOf(lead.name)] || {})
    .filter(([, count]) => count >= 1)
    .map(([key]) => memory.artists[key])
    .filter((row) => row && !row.home && !declined.has(keyOf(row.name)));
  const group = [lead, ...friends].slice(0, 3);
  if (group.length < 2) return null;
  const room = ROOMS.find((item) => !used.has(item.name));
  if (!room) return null;
  const names = group.map((row) => row.name);
  return {
    ...room,
    artists: names,
    reason: `${names.join(', ')} keep showing up outside the places you already have.`,
  };
}
