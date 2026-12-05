export type Track = {
  id: string;
  path: string;
  title: string;
  artists: string[];
  album: string;
  folder: string;
  duration: number;
  mtime: number;
  hasArt: boolean;
  artExt?: string;
};

export type MissingSong = {
  spotifyId: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number;
};

export type Playlist = {
  id: string;
  name: string;
  trackIds: string[];
  cover?: string;
  coverExt?: string;
  font?: string;
  missing?: MissingSong[];
  placeId?: string | null;
  edition?: 'jungle';
};

export type PlayEvent = {
  id: string;
  trackId: string;
  startedAt: number;
  msPlayed: number;
  scrobbled?: boolean;
};

export type PlaceStyle = 'drain' | 'trap' | 'glyph' | 'bunker' | 'garden';
export type PlaceIcon = 'rave' | 'house' | 'chamber' | 'bunker' | 'garden';

export type PlaceSong = { id: string; title: string; artists: string };

export type Place = {
  id: string;
  name: string;
  style: PlaceStyle;
  icon: PlaceIcon;
  x: number;
  y: number;
  pinned: boolean;
  songs?: PlaceSong[];
  mute?: string[];
  heat?: number;
};

export type MapNode = {
  key: string;
  name: string;
  x: number;
  y: number;
  placeId: string | null;
  pinned: boolean;
  custom: boolean;
  plays: number;
};

export type SavedNode = {
  key: string;
  name: string;
  x?: number;
  y?: number;
  pinned?: boolean;
  placeId?: string | null;
  custom?: boolean;
  hidden?: boolean;
};

export const SCHEMES = ['trinity', 'jungle', 'crimson', 'night', 'ivory', 'pink', 'blush'] as const;
export const EDITIONS = ['trinity', 'jungle'] as const;
export type SchemeId = (typeof SCHEMES)[number];
export type Settings = {
  volume: number;
  amp: number;
  bass: number;
  mid: number;
  treble: number;
  scheme: SchemeId;
  uiSounds: boolean;
  musicRoot: string;
  wave: boolean;
  logo: 'word' | 'mark';
};

export type LastfmState = {
  apiKey: string;
  secret: string;
  sessionKey?: string;
  username?: string;
  token?: string;
} | null;

export type Persisted = {
  settings: Settings;
  lastfm: LastfmState;
  favorites: string[];
  playlists: Playlist[];
  history: PlayEvent[];
  queue: string[];
  queueIndex: number;
  map: { places: Partial<Place>[]; nodes: SavedNode[]; camera?: { x: number; y: number; zoom?: number } };
  taste?: import('./taste-agent').TasteMemory;
};

export const PAGES = ['taste', 'albums', 'playlists', 'releases', 'downloads', 'settings'] as const;
export type PageId = (typeof PAGES)[number];

export const PLACE_SEED: Place[] = [
  { id: 'drain', name: 'DRAIN_RAVE', style: 'drain', icon: 'rave', x: 20, y: 24, pinned: false },
  { id: 'trap', name: 'HNDRXX TRAP HOUSE', style: 'trap', icon: 'house', x: 78, y: 22, pinned: false },
  { id: 'garden', name: '百合寿 GARDEN', style: 'garden', icon: 'garden', x: 26, y: 62, pinned: false },
  { id: 'chambre', name: 'CHAMBRE V', style: 'glyph', icon: 'chamber', x: 50, y: 78, pinned: false },
  { id: 'bunker', name: 'SOUNDTRACK BUNKER', style: 'bunker', icon: 'bunker', x: 82, y: 68, pinned: false },
];

const NAME_RULES: Record<string, RegExp[]> = {
  drain: [/bladee/i, /ecco/i, /thaiboy/i, /\bvarg\b/i, /mechatok/i, /yung lean/i, /whitearmor/i],
  trap: [/future/i, /young thug/i, /\bthug\b/i, /travis scott/i, /\bdrake\b/i, /gunna/i, /metro boomin/i],
  chambre: [/\bvald\b/i, /koba/i, /cauchemar/i],
};

export function normKey(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function folderDistrict(folder: string) {
  if (folder.includes('DRAIN_DIGITAL') || folder.includes('ALBUMS_TAPE')) return 'drain';
  if (folder.includes('FUTURE_VIRTUA')) return 'trap';
  if (folder.includes('V_COLLECTOR')) return 'chambre';
  if (folder.includes('SOUNDTRACK')) return 'bunker';
  if (folder.includes('百合寿') || folder.includes('GTB')) return 'garden';
  return null;
}

export function guessDistrict(name: string) {
  let best: { id: string; score: number } | null = null;
  for (const [id, tests] of Object.entries(NAME_RULES)) {
    if (!tests.some((test) => test.test(name))) continue;
    const score = 4;
    if (!best || score > best.score) best = { id, score };
  }
  return best?.id ?? null;
}

function hash(text: string) {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

export function mergePlaces(saved: Partial<Place>[] = []) {
  const known = new Set(PLACE_SEED.map((place) => place.id));
  const seeded = PLACE_SEED.map((place) => {
    const override = saved.find((item) => item.id === place.id);
    return {
      ...place,
      name: override?.name || place.name,
      style: override?.style || place.style,
      icon: override?.icon || place.icon,
      x: override?.x ?? place.x,
      y: override?.y ?? place.y,
      pinned: Boolean(override?.pinned),
      songs: override?.songs || [],
      mute: override?.mute || [],
      heat: override?.heat || 0,
    };
  });
  const custom = saved
    .filter((place) => place.id && !known.has(place.id) && place.name)
    .map((place) => ({
      id: place.id as string,
      name: place.name as string,
      style: place.style || 'bunker',
      icon: place.icon || 'bunker',
      x: place.x ?? 50,
      y: place.y ?? 50,
      pinned: place.pinned !== false,
      songs: place.songs || [],
      mute: place.mute || [],
      heat: place.heat || 0,
    }));
  return [...seeded, ...custom];
}

export function layoutMap(tracks: Track[], history: PlayEvent[], savedPlaces: Partial<Place>[], savedNodes: SavedNode[]) {
  const places = mergePlaces(savedPlaces);
  const byPlace = new Map(places.map((place) => [place.id, place]));
  const plays = new Map<string, number>();
  const days = new Map<string, Set<string>>();
  const trackById = new Map(tracks.map((track) => [track.id, track]));
  for (const event of history) {
    const track = trackById.get(event.trackId);
    if (!track) continue;
    const day = new Date(event.startedAt).toDateString();
    if (!days.has(day)) days.set(day, new Set());
    for (const artist of track.artists) {
      const key = normKey(artist);
      plays.set(key, (plays.get(key) || 0) + 1);
      days.get(day)?.add(key);
    }
  }

  const folders = new Map<string, Map<string, number>>();
  const display = new Map<string, string>();
  for (const track of tracks) {
    for (const artist of track.artists) {
      const key = normKey(artist);
      if (!display.has(key)) display.set(key, artist);
      const district = folderDistrict(track.folder);
      if (!district) continue;
      if (!folders.has(key)) folders.set(key, new Map());
      const bag = folders.get(key)!;
      bag.set(district, (bag.get(district) || 0) + 1);
    }
  }
  for (const node of savedNodes) {
    if (node.hidden || !node.custom) continue;
    if (!display.has(node.key)) display.set(node.key, node.name);
  }

  const savedByKey = new Map(savedNodes.map((node) => [node.key, node]));
  const drafted: MapNode[] = [];
  for (const [key, name] of display) {
    const saved = savedByKey.get(key);
    if (saved?.hidden) continue;
    const scores = new Map<string, number>();
    if (saved?.placeId) scores.set(saved.placeId, 12);
    else {
      for (const [district, count] of folders.get(key) || []) scores.set(district, count);
      for (const [district, tests] of Object.entries(NAME_RULES)) {
        if (tests.some((test) => test.test(name))) scores.set(district, (scores.get(district) || 0) + 4);
      }
    }
    let placeId: string | null = null;
    let best = 0;
    let total = 0;
    let x = 0;
    let y = 0;
    for (const [district, score] of scores) {
      const place = byPlace.get(district);
      if (!place || score <= 0) continue;
      total += score;
      x += place.x * score;
      y += place.y * score;
      if (score > best) {
        best = score;
        placeId = district;
      }
    }
    if (total > 0) {
      x /= total;
      y /= total;
    } else {
      const angle = (hash(key) % 360) * (Math.PI / 180);
      x = 50 + Math.cos(angle) * 42;
      y = 50 + Math.sin(angle) * 34;
    }
    drafted.push({
      key,
      name,
      x,
      y,
      placeId,
      pinned: Boolean(saved?.pinned),
      custom: Boolean(saved?.custom),
      plays: plays.get(key) || 0,
      targetX: saved?.pinned ? saved.x ?? x : x,
      targetY: saved?.pinned ? saved.y ?? y : y,
      concentration: total > 0 ? best / total : 0,
    } as MapNode & { targetX: number; targetY: number; concentration: number });
  }

  const grouped = new Map<string, typeof drafted>();
  for (const node of drafted) {
    if (!node.placeId || node.pinned || (node as MapNode & { concentration: number }).concentration < 0.72) continue;
    const list = grouped.get(node.placeId) || [];
    list.push(node);
    grouped.set(node.placeId, list);
  }
  for (const [placeId, list] of grouped) {
    const place = byPlace.get(placeId);
    if (!place) continue;
    list.sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
    list.forEach((node, index) => {
      const angle = index * 2.399963;
      const radius = 11 + Math.sqrt(index) * 3.3;
      node.x = place.x + Math.cos(angle) * radius * 0.82;
      node.y = place.y + 8 + Math.sin(angle) * radius * 0.62;
      (node as MapNode & { targetX: number }).targetX = node.x;
      (node as MapNode & { targetY: number }).targetY = node.y;
    });
  }

  const co = new Map<string, string[]>();
  for (const group of days.values()) {
    const names = [...group];
    for (const name of names) co.set(name, [...(co.get(name) || []), ...names.filter((other) => other !== name)]);
  }
  const byKey = new Map(drafted.map((node) => [node.key, node]));
  for (const node of drafted) {
    if (node.pinned) continue;
    const others = co.get(node.key) || [];
    if (others.length === 0) continue;
    let sx = 0;
    let sy = 0;
    let count = 0;
    for (const other of others) {
      const found = byKey.get(other);
      if (!found) continue;
      sx += found.x;
      sy += found.y;
      count += 1;
    }
    if (!count) continue;
    node.x += (sx / count - node.x) * 0.22;
    node.y += (sy / count - node.y) * 0.22;
    const extra = node as MapNode & { targetX: number; targetY: number };
    extra.targetX = node.x;
    extra.targetY = node.y;
  }

  for (let pass = 0; pass < 10; pass += 1) {
    for (let i = 0; i < drafted.length; i += 1) {
      for (let j = i + 1; j < drafted.length; j += 1) {
        const a = drafted[i];
        const b = drafted[j];
        if (a.pinned && b.pinned) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy) || 0.01;
        if (dist > 7.2) continue;
        const push = (7.2 - dist) / 2;
        dx /= dist;
        dy /= dist;
        if (!a.pinned) {
          a.x -= dx * push;
          a.y -= dy * push;
        }
        if (!b.pinned) {
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
    for (const node of drafted) {
      if (node.pinned) continue;
      for (const place of places) {
        const dx = node.x - place.x;
        const dy = node.y - place.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        if (dist > 9) continue;
        node.x += (dx / dist) * (9 - dist);
        node.y += (dy / dist) * (9 - dist);
      }
      const extra = node as MapNode & { targetX: number; targetY: number };
      node.x += (extra.targetX - node.x) * 0.25;
      node.y += (extra.targetY - node.y) * 0.25;
      node.x = Math.min(96, Math.max(4, node.x));
      node.y = Math.min(96, Math.max(6, node.y));
    }
  }
  for (const node of drafted) {
    const saved = savedByKey.get(node.key);
    if (saved?.pinned && saved.x != null && saved.y != null) {
      node.x = saved.x;
      node.y = saved.y;
    }
  }
  return { places, nodes: drafted.map(({ key, name, x, y, placeId, pinned, custom, plays }) => ({ key, name, x, y, placeId, pinned, custom, plays })) };
}

export function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function monthFacts(year: number, month: number) {
  return { first: new Date(year, month, 1).getDay(), count: new Date(year, month + 1, 0).getDate() };
}

export function topTracks(history: PlayEvent[], tracks: Track[], accept: (startedAt: number) => boolean) {
  const stats = new Map<string, { count: number; ms: number }>();
  for (const event of history) {
    if (!accept(event.startedAt)) continue;
    const row = stats.get(event.trackId) || { count: 0, ms: 0 };
    row.count += 1;
    row.ms += event.msPlayed || 0;
    stats.set(event.trackId, row);
  }
  const byId = new Map(tracks.map((track) => [track.id, track]));
  return [...stats.entries()]
    .map(([id, stat]) => ({ track: byId.get(id), ...stat }))
    .filter((row): row is { track: Track; count: number; ms: number } => Boolean(row.track))
    .sort((a, b) => b.count - a.count || b.ms - a.ms);
}

export type Zone =
  | 'nav' | 'sub' | 'map' | 'artists' | 'tracks'
  | 'scope' | 'grid' | 'rank' | 'link'
  | 'roster' | 'album-tracks'
  | 'pl' | 'pl-tracks'
  | 'rel' | 'dl' | 'eq' | 'scheme' | 'queue';

export type Cursor = {
  zone: Zone;
  nav: number;
  sub: number;
  place: number;
  artist: number;
  track: number;
  scope: number;
  day: number;
  rank: number;
  link: number;
  roster: number;
  pl: number;
  eq: number;
  scheme: number;
  queue: number;
  lifting: boolean;
  queueOpen: boolean;
  returnZone: Zone;
  trackMode: 'folder' | 'artist';
};

export type Action =
  | { type: 'play' }
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'heart' }
  | { type: 'seek'; delta: number }
  | { type: 'adjust'; delta: number }
  | { type: 'apply-scheme' }
  | { type: 'import' }
  | { type: 'link' }
  | { type: 'reorder'; dir: -1 | 1 }
  | { type: 'add-name' }
  | { type: 'add-place' }
  | { type: 'edit' }
  | { type: 'cycle-place' }
  | { type: 'new-playlist' }
  | { type: 'delete-playlist' }
  | { type: 'remove-track' }
  | { type: 'queue' }
  | { type: 'search-open' }
  | { type: 'tune' };

export type Lens = {
  places: { x: number; y: number }[];
  artists: { x: number; y: number }[];
  tracks: number;
  days: number;
  rank: number;
  roster: number;
  playlists: number;
  plTracks: number;
  releases: number;
  downloads: number;
  queue: number;
};

export function initialCursor(): Cursor {
  return {
    zone: 'map',
    nav: 0,
    sub: 0,
    place: 0,
    artist: 0,
    track: 0,
    scope: 0,
    day: new Date().getDate(),
    rank: 0,
    link: 0,
    roster: 0,
    pl: 0,
    eq: 0,
    scheme: 0,
    queue: 0,
    lifting: false,
    queueOpen: false,
    returnZone: 'map',
    trackMode: 'folder',
  };
}

export function pageOf(cursor: Cursor): PageId {
  return PAGES[cursor.nav] ?? 'taste';
}

function nearest(origin: { x: number; y: number }, points: { x: number; y: number }[], key: string) {
  const dir = key === 'ArrowUp' ? [0, -1] : key === 'ArrowDown' ? [0, 1] : key === 'ArrowLeft' ? [-1, 0] : [1, 0];
  let best = -1;
  let score = -1;
  points.forEach((point, index) => {
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.35) return;
    const dot = (dx / dist) * dir[0] + (dy / dist) * dir[1];
    if (dot < 0.34) return;
    const next = (dot * dot) / dist;
    if (next > score) {
      score = next;
      best = index;
    }
  });
  return best;
}

function step(index: number, delta: number, length: number) {
  const next = index + delta;
  if (length <= 0 || next < 0 || next >= length) return null;
  return next;
}

export function moveCursor(cursor: Cursor, key: string, shift: boolean, lens: Lens): { cursor: Cursor; action?: Action; bump?: boolean } {
  const same = (patch: Partial<Cursor>, action?: Action, bump = false) => ({ cursor: { ...cursor, ...patch }, action, bump });
  if (key === ' ') return same({}, { type: 'toggle' });
  if (key === 'f' || key === 'F') return same({}, { type: 'heart' });
  if (key === 'q' || key === 'Q') {
    if (cursor.queueOpen) return same({ queueOpen: false, zone: cursor.returnZone, lifting: false });
    return same({ queueOpen: true, zone: 'queue', returnZone: cursor.zone === 'queue' ? cursor.returnZone : cursor.zone, queue: 0, lifting: false });
  }
  if (key === '[') return same({}, { type: 'seek', delta: -5 });
  if (key === ']') return same({}, { type: 'seek', delta: 5 });
  if (shift && key === 'ArrowLeft') return same({}, { type: 'prev' });
  if (shift && key === 'ArrowRight') return same({}, { type: 'next' });
  if ((key === 'a' || key === 'A') && (cursor.zone === 'map' || cursor.zone === 'artists')) return same({}, { type: 'add-name' });
  if ((key === 'd' || key === 'D') && cursor.zone === 'map') return same({}, { type: 'add-place' });
  if ((key === 'e' || key === 'E') && (cursor.zone === 'map' || cursor.zone === 'artists')) return same({}, { type: 'edit' });
  if ((key === 'r' || key === 'R') && cursor.zone === 'artists') return same({}, { type: 'cycle-place' });
  if ((key === 'g' || key === 'G') && (cursor.zone === 'pl-tracks' || cursor.zone === 'queue' || (cursor.zone === 'pl' && cursor.pl < lens.playlists))) return same({ lifting: !cursor.lifting });

  if (cursor.zone === 'queue') {
    if (key === 'Escape') return same({ queueOpen: false, zone: cursor.returnZone, lifting: false });
    if (key === 'Enter') return cursor.lifting ? same({ lifting: false }) : same({}, { type: 'play' });
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const dir = key === 'ArrowUp' ? -1 : 1;
      if (cursor.lifting) return same({}, { type: 'reorder', dir });
      const next = step(cursor.queue, dir, lens.queue);
      return next == null ? same({}, undefined, true) : same({ queue: next });
    }
    return { cursor };
  }

  if (key === 'Escape') {
    const back: Partial<Record<Zone, Zone>> = {
      sub: 'nav', map: 'sub', artists: 'map', tracks: 'map',
      scope: 'sub', grid: 'scope', rank: 'grid', link: 'sub',
      roster: 'nav', 'album-tracks': 'roster', pl: 'nav', 'pl-tracks': 'pl',
      rel: 'nav', dl: 'nav', eq: 'nav', scheme: 'eq',
    };
    const zone = back[cursor.zone];
    if (!zone) return same({}, undefined, true);
    return same({ zone, lifting: false });
  }

  if (cursor.zone === 'nav') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.nav, key === 'ArrowUp' ? -1 : 1, PAGES.length);
      return next == null ? same({}, undefined, true) : same({ nav: next });
    }
    if (key === 'ArrowRight' || key === 'Enter') {
      const page = PAGES[cursor.nav];
      const zone: Zone = page === 'taste' ? 'sub' : page === 'albums' ? 'roster' : page === 'playlists' ? 'pl' : page === 'releases' ? 'rel' : page === 'downloads' ? 'dl' : 'eq';
      return same({ zone });
    }
    return { cursor };
  }

  if (cursor.zone === 'sub') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.sub, key === 'ArrowUp' ? -1 : 1, 2);
      return next == null ? same({}, undefined, true) : same({ sub: next });
    }
    if (key === 'ArrowLeft') return same({ zone: 'nav' });
    if (key === 'ArrowRight' || key === 'Enter') {
      const zone: Zone = cursor.sub === 0 ? 'map' : 'grid';
      return same({ zone });
    }
  }

  if (cursor.zone === 'map' && (key.startsWith('Arrow'))) {
    const origin = lens.places[cursor.place] || { x: 50, y: 50 };
    const hit = nearest(origin, lens.places, key);
    return hit < 0 ? same({}, undefined, true) : same({ place: hit });
  }
  if (cursor.zone === 'map' && (key === 'Enter' || key === 'ArrowRight')) {
    return same({ zone: 'tracks', artist: 0, track: 0, trackMode: 'folder' }, { type: 'tune' });
  }

  if (cursor.zone === 'artists' && key.startsWith('Arrow')) {
    const origin = lens.artists[cursor.artist] || lens.places[cursor.place] || { x: 50, y: 50 };
    const hit = nearest(origin, lens.artists, key);
    return hit < 0 ? same({}, undefined, true) : same({ artist: hit });
  }
  if (cursor.zone === 'artists' && key === 'Enter') return same({ zone: 'tracks', track: 0, trackMode: 'artist' });

  if (cursor.zone === 'tracks' || cursor.zone === 'album-tracks' || cursor.zone === 'pl-tracks' || cursor.zone === 'rel') {
    const field = cursor.zone === 'album-tracks' ? 'roster' : cursor.zone === 'pl-tracks' ? 'pl' : cursor.zone === 'rel' ? 'rel' : 'track';
    const length = cursor.zone === 'rel' ? lens.releases : cursor.zone === 'pl-tracks' ? lens.plTracks : cursor.zone === 'album-tracks' ? lens.tracks : lens.tracks;
    const index = cursor.zone === 'rel' ? cursor.track : cursor.zone === 'pl-tracks' ? cursor.track : cursor.track;
    if ((key === 'ArrowUp' || key === 'ArrowDown') && cursor.zone === 'pl-tracks' && cursor.lifting) {
      return same({}, { type: 'reorder', dir: key === 'ArrowUp' ? -1 : 1 });
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(index, key === 'ArrowUp' ? -1 : 1, length);
      return next == null ? same({}, undefined, true) : same({ track: next });
    }
    if (key === 'ArrowLeft') return same({ zone: field === 'rel' ? 'nav' : field === 'pl' ? 'pl' : field === 'roster' ? 'roster' : 'map', lifting: false });
    if (key === 'Enter') {
      if (cursor.lifting) return same({ lifting: false });
      return same({}, { type: 'play' });
    }
  }

  if (cursor.zone === 'scope') {
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const next = step(cursor.scope, key === 'ArrowLeft' ? -1 : 1, 3);
      return next == null ? same({}, undefined, true) : same({ scope: next });
    }
    if (key === 'ArrowDown' || key === 'Enter') return same({ zone: 'grid' });
  }

  if (cursor.zone === 'grid') {
    const day = cursor.day;
    if (key === 'ArrowLeft') return day <= 1 ? same({}, undefined, true) : same({ day: day - 1 });
    if (key === 'ArrowRight') return day >= lens.days ? same({}, undefined, true) : same({ day: day + 1 });
    if (key === 'ArrowDown') return day + 7 > lens.days ? same({}, undefined, true) : same({ day: day + 7 });
    if (key === 'ArrowUp') return day - 7 < 1 ? same({ zone: 'scope' }) : same({ day: day - 7 });
    if (key === 'Enter') return same({ zone: 'rank', rank: 0 });
  }

  if (cursor.zone === 'rank') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.rank, key === 'ArrowUp' ? -1 : 1, lens.rank);
      return next == null ? same({}, undefined, true) : same({ rank: next });
    }
    if (key === 'ArrowLeft') return same({ zone: 'grid' });
    if (key === 'Enter') return same({}, { type: 'play' });
  }

  if (cursor.zone === 'link') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.link, key === 'ArrowUp' ? -1 : 1, 4);
      return next == null ? same({}, undefined, true) : same({ link: next });
    }
    if (key === 'Enter') return same({}, { type: 'link' });
  }

  if (cursor.zone === 'roster') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.roster, key === 'ArrowUp' ? -1 : 1, lens.roster);
      return next == null ? same({}, undefined, true) : same({ roster: next });
    }
    if (key === 'ArrowLeft') return same({ zone: 'nav' });
    if (key === 'Enter') return same({}, { type: 'search-open' });
  }

  if (cursor.zone === 'pl') {
    const length = lens.playlists + 1;
    if ((key === 'ArrowUp' || key === 'ArrowDown') && cursor.lifting) {
      const next = step(cursor.pl, key === 'ArrowUp' ? -1 : 1, lens.playlists);
      return next == null ? same({}, undefined, true) : same({}, { type: 'reorder', dir: key === 'ArrowUp' ? -1 : 1 });
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.pl, key === 'ArrowUp' ? -1 : 1, length);
      return next == null ? same({}, undefined, true) : same({ pl: next });
    }
    if (key === 'ArrowLeft') return same({ zone: 'nav', lifting: false });
    if (key === 'Delete' || key === 'Backspace') {
      if (cursor.pl >= lens.playlists) return same({}, undefined, true);
      return same({}, { type: 'delete-playlist' });
    }
    if (key === 'Enter' || key === 'ArrowRight') {
      if (cursor.lifting) return same({ lifting: false });
      if (cursor.pl >= lens.playlists) return same({}, { type: 'new-playlist' });
      return same({ zone: 'pl-tracks', track: 0, lifting: false });
    }
  }

  if (cursor.zone === 'pl-tracks' && (key === 'Delete' || key === 'Backspace')) {
    return same({}, { type: 'remove-track' });
  }

  if (cursor.zone === 'dl') {
    const length = lens.downloads + 1;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.track, key === 'ArrowUp' ? -1 : 1, length);
      return next == null ? same({}, undefined, true) : same({ track: next });
    }
    if (key === 'ArrowLeft') return same({ zone: 'nav' });
    if (key === 'Enter') return same({}, cursor.track === 0 ? { type: 'import' } : { type: 'play' });
  }

  if (cursor.zone === 'eq') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.eq, key === 'ArrowUp' ? -1 : 1, 5);
      return next == null ? same({}, undefined, true) : same({ eq: next });
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') return same({}, { type: 'adjust', delta: key === 'ArrowLeft' ? -1 : 1 });
    if (key === 'Enter' || key === 'ArrowRight') return same({ zone: 'scheme' });
  }

  if (cursor.zone === 'scheme') {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const next = step(cursor.scheme, key === 'ArrowUp' ? -1 : 1, SCHEMES.length);
      return next == null ? same({}, undefined, true) : same({ scheme: next });
    }
    if (key === 'Enter') return same({}, { type: 'apply-scheme' });
    if (key === 'ArrowLeft') return same({ zone: 'eq' });
  }

  return { cursor };
}
