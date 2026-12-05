import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Engine } from './engine';
import { ICONS, Glyph, Building } from './icons';
import mark from './assets/scrow-mark.png';
import markIvory from './assets/scrow-mark-ivory.png';
import markPink from './assets/scrow-mark-pink.png';
import markTrinity from './assets/scrow-mark-trinity.png';
import type { AirSong, MusicHit, ReleaseAlbum } from './vite-env';
import { claim, decide, dismiss, emptyTaste, observe, type PlaceOffer, type TasteMemory } from './taste-agent';
import { JungleDeck } from './Jungle';
import { Games, SET_FILMS, type SetId } from './Games';
import { CITY_BLOCKS, JUNGLE_PLACES, LOOKS, PLACE_COLOR, driftPlaces, isJungleStation, isMadePlace, nearSimilar, slate } from './city';
import {
  type Cursor,
  type LastfmState,
  type Lens,
  type MapNode,
  type Persisted,
  type Place,
  type PlaceIcon,
  type PlaceSong,
  type PlaceStyle,
  type PlayEvent,
  type Playlist,
  type SavedNode,
  type SchemeId,
  type Settings,
  type Track,
  PAGES,
  EDITIONS,
  SCHEMES,
  clock,
  folderDistrict,
  guessDistrict,
  initialCursor,
  layoutMap,
  monthFacts,
  moveCursor,
  normKey,
  pageOf,
  topTracks,
} from './model';

const SCHEME_LOOK: Record<SchemeId, { name: string; detail: string; bg: string; accent: string; text: string }> = {
  crimson: { name: 'crimson', detail: 'BLACK / RED', bg: '#070707', accent: '#e10600', text: '#f4f4f4' },
  night: { name: 'night', detail: 'BLACK / BLUE', bg: '#070707', accent: '#3d7eff', text: '#f4f4f4' },
  ivory: { name: 'ivory', detail: 'IVORY / RED', bg: '#e7e1d6', accent: '#b10f12', text: '#141414' },
  pink: { name: 'pink', detail: 'WHITE / PINK', bg: '#fffafc', accent: '#ff7ab6', text: '#2a0f1c' },
  blush: { name: 'blush', detail: 'BLACK / PALE PINK', bg: '#080607', accent: '#ffb6d3', text: '#fbeff4' },
  trinity: { name: 'trinity', detail: 'BLACK / GREEN', bg: '#050705', accent: '#0a6e24', text: '#00ff41' },
  jungle: { name: 'jungle', detail: 'BLACK / Y2K', bg: '#050505', accent: '#39f3ff', text: '#d7ff3c' },
};
const SCHEME_MARK: Partial<Record<SchemeId, string>> = { ivory: markIvory, pink: markPink, trinity: markTrinity };
const WORLD_X = 240;
const WORLD_Y = 170;
const EQ_KEYS = ['volume', 'amp', 'bass', 'mid', 'treble'] as const;
const PLAYLIST_FONTS = [
  { id: 'saira', label: 'SAIRA', family: '"Saira Extra Condensed", sans-serif' },
  { id: 'grenze', label: 'GRENZE', family: '"Grenze Gotisch", serif' },
  { id: 'archivo', label: 'ARCHIVO', family: '"Archivo Black", sans-serif' },
  { id: 'chakra', label: 'CHAKRA', family: '"Chakra Petch", sans-serif' },
  { id: 'cinzel', label: 'CINZEL', family: '"Cinzel", serif' },
  { id: 'noto', label: 'NOTO', family: '"Noto Sans JP", sans-serif' },
] as const;

const JUNGLE_FONTS = [
  { id: 'station', label: 'PLAYSTATION', family: '"Audiowide", sans-serif' },
  { id: 'saturn', label: 'SEGA SATURN', family: '"Orbitron", sans-serif' },
  { id: 'tekken', label: 'TEKKEN', family: '"Teko", sans-serif' },
  { id: 'breakcore', label: 'BREAKCORE', family: '"Press Start 2P", monospace' },
  { id: 'mac', label: 'MACINTOSH', family: '"VT323", monospace' },
] as const;

function fontChoices(jungle: boolean) {
  return jungle ? JUNGLE_FONTS : PLAYLIST_FONTS;
}

function playlistFont(id?: string) {
  return [...PLAYLIST_FONTS, ...JUNGLE_FONTS].find((font) => font.id === id)?.family || 'var(--font)';
}

type FmTrack = { title: string; artists: string; playcount: string; url: string; art: string };
type FmAlbum = { name: string; artist: string; playcount: string; art: string; url: string; tracks: FmTrack[] };
type FmChart = {
  artists: { name: string; playcount: string; art: string; url: string }[];
  albums: FmAlbum[];
  tracks: FmTrack[];
  catalog: { artist: string; playcount: string; art: string; tracks: FmTrack[]; albums: FmAlbum[] }[];
};

function albumKey(album: { artist: string; name: string }) {
  return `${album.artist}|${album.name}`;
}

function shuffle<T>(list: T[]) {
  const next = list.slice();
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}

const RELEASE_CORE = ['Vald', 'Ecco2k', 'Future', 'BONES', '$uicideboy$'];
const RELEASE_WINDOW: Record<string, string> = { '7day': 'this week', '1month': 'this month', '12month': 'this year' };

function plays(value: string) {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k plays`;
  return `${count} plays`;
}

function songKey(title: string, artists: string) {
  return `${title}\n${artists}`.trim().toLowerCase();
}

type Talk =
  | { step: 'delete'; playlistId: string; name: string }
  | { step: 'create-ask' }
  | { step: 'create-font'; font: string }
  | { step: 'font'; playlistId: string; font: string }
  | { step: 'create-name'; font: string; value: string }
  | { step: 'add'; playlistId: string; picked: string[]; pane: 'menu' | 'downloads' | 'artists' | 'albums' | 'artist' | 'album'; key?: string }
  | { step: 'place-offer'; name: string; style: Place['style']; icon: Place['icon']; artists: string[]; reason: string };

type Air = { placeId: string; placeName: string; songs: AirSong[]; index: number; continuation: string };

type Forge = {
  mode: 'create' | 'edit';
  placeId?: string;
  name: string;
  style: PlaceStyle;
  icon: PlaceIcon;
  x: number;
  y: number;
  songs?: PlaceSong[];
  mute?: string[];
  query?: string;
  hits?: { title: string; artists: string }[];
  artists?: string[];
  busy?: boolean;
};

type Seed = { key: string; title: string; artists: string; trackId?: string };

function placeSeeds(place: Pick<Place, 'id' | 'songs' | 'mute'> | undefined, library: Track[], lists: Playlist[]) {
  const seen = new Set<string>();
  const out: Seed[] = [];
  if (!place) return out;
  const push = (seed: Seed) => {
    const key = `${seed.title} ${seed.artists}`.toLowerCase();
    if ((!seed.title && !seed.artists) || seen.has(key)) return;
    seen.add(key);
    out.push(seed);
  };
  for (const song of place.songs || []) push({ key: song.id, title: song.title, artists: song.artists });
  if (isMadePlace(place.id) && out.length) return out;
  const muted = new Set(place.mute || []);
  const ids = new Set(lists.filter((item) => item.placeId === place.id).flatMap((item) => item.trackIds));
  for (const track of library) {
    if (muted.has(track.id) || !(ids.has(track.id) || folderDistrict(track.folder) === place.id)) continue;
    push({ key: track.id, title: track.title, artists: track.artists.join(', '), trackId: track.id });
  }
  return out;
}

function seedId(title: string, artists: string) {
  return title ? `${normKey(title)}|${normKey(artists)}` : `artist|${normKey(artists)}`;
}

function placeAvoid(place: Pick<Place, 'mute'> | undefined, library: Track[], avoid: { videos: string[]; artists: string[] }) {
  const muted = new Set(place?.mute || []);
  return muted.size ? { ...avoid, titles: library.filter((track) => muted.has(track.id)).map((track) => track.title) } : avoid;
}

const SCORE_PLACE = /soundtrack|\bost\b|\bscore\b|anime/i;

function placeMode(placeId: string, places: Place[], lists: Playlist[]): '' | 'place' | 'score' | 'jungle' {
  if (placeId.startsWith('jg-')) return 'jungle';
  const place = places.find((item) => item.id === placeId);
  if (!placeId || !place) return '';
  return SCORE_PLACE.test(place.name) || lists.some((list) => list.placeId === placeId && SCORE_PLACE.test(list.name)) ? 'score' : 'place';
}

function sameArtist(left: string, right: string) {
  const a = left.split(/,|&/)[0]?.trim().toLowerCase() || '';
  const b = right.split(/,|&/)[0]?.trim().toLowerCase() || '';
  return Boolean(a) && a === b;
}

function defaults(musicRoot = ''): Persisted {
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
      musicRoot,
    },
    lastfm: null,
    favorites: [],
    playlists: [],
    history: [],
    queue: [],
    queueIndex: 0,
    map: { places: [], nodes: [] },
    taste: emptyTaste(),
  };
}

function upsertNode(nodes: SavedNode[], node: SavedNode) {
  const index = nodes.findIndex((item) => item.key === node.key);
  if (index < 0) return [...nodes, node];
  const next = nodes.slice();
  next[index] = { ...next[index], ...node };
  return next;
}

function Art({ track, className }: { track?: Track | null; className: string }) {
  const [failed, setFailed] = useState(false);
  if (!track?.hasArt || failed || !window.scrowplay) return <div className={className} />;
  return <img className={className} alt="" src={window.scrowplay.artUrl(track.id, track.artExt)} onError={() => setFailed(true)} />;
}

export function App() {
  const api = window.scrowplay;
  const engine = useRef(new Engine());
  const [ready, setReady] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [settings, setSettings] = useState<Settings>(defaults().settings);
  const [lastfm, setLastfm] = useState<LastfmState>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<PlayEvent[]>([]);
  const [queue, setQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [mapSave, setMapSave] = useState<Persisted['map']>({ places: [], nodes: [] });
  const [taste, setTaste] = useState<TasteMemory>(emptyTaste());
  const [air, setAir] = useState<Air | null>(null);
  const [airNote, setAirNote] = useState('');
  const [cam, setCam] = useState({ x: 0, y: 0, zoom: 1 });
  const [forge, setForge] = useState<Forge | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastOut, setToastOut] = useState(false);
  const [traveling, setTraveling] = useState(false);
  const [cursor, setCursor] = useState<Cursor>(initialCursor());
  const [editor, setEditor] = useState<{ kind: 'name' | 'place' | 'rename' | 'playlist' | 'rename-playlist'; value: string; playlistId?: string } | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState<string[]>([]);
  const [wipe, setWipe] = useState(0);
  const [bump, setBump] = useState(0);
  const [now, setNow] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [linkDraft, setLinkDraft] = useState({ apiKey: '', secret: '' });
  const playId = useRef('');
  const scrobbleId = useRef('');
  const heardMark = useRef(-1);
  const mapRef = useRef<HTMLDivElement>(null);
  const airRef = useRef<Air | null>(null);
  const camRef = useRef({ x: 0, y: 0, zoom: 1 });
  const toastTimer = useRef(0);
  const jungleNext = useRef<(() => void) | null>(null);
  const bindJungle = useCallback((fn: (() => void) | null) => { jungleNext.current = fn; }, []);
  const [jungleNow, setJungleNow] = useState<{ title: string; artists: string; art: string } | null>(null);
  const [jungleLive, setJungleLive] = useState(false);
  const [game, setGame] = useState<null | 'list' | SetId>(null);
  const [setLevels, setSetLevels] = useState<Record<SetId, number>>({ tekken: 1, ps1: 1, ps2: 1 });
  const acquiring = useRef(new Map<string, Promise<Track>>());
  const tasteRef = useRef<TasteMemory>(emptyTaste());
  const offered = useRef('');
  const tuneGen = useRef(0);
  const suppressClick = useRef(false);
  const streamFails = useRef(0);
  const tuneRef = useRef<(index: number) => void>(() => {});
  const stepRef = useRef<(dir: number) => void>(() => {});
  const rateRef = useRef<(kind: 'like' | 'dislike') => void>(() => {});
  const acceptRef = useRef<() => void>(() => {});
  const rejectRef = useRef<() => void>(() => {});
  const bagRef = useRef({ tracks: [] as Track[], playlists: [] as Playlist[], places: [] as Place[], taste: emptyTaste(), settings: defaults().settings, lastfm: null as Persisted['lastfm'], talk: null as Talk | null });
  const live = useRef<null | Record<string, unknown>>(null);

  const laid = useMemo(() => layoutMap(tracks, history, mapSave.places, mapSave.nodes), [tracks, history, mapSave]);
  const places = laid.places;
  const board = settings.scheme === 'jungle' ? JUNGLE_PLACES : places;
  const nodes = laid.nodes;
  const place = board[cursor.place] ?? board[0];
  const placeArtists = useMemo(
    () => nodes.filter((node) => node.placeId === place?.id).sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name)),
    [nodes, place?.id],
  );
  const artist = placeArtists[cursor.artist];
  const folderTracks = useMemo(() => {
    const ids = new Set(playlists.filter((item) => item.placeId === place?.id).flatMap((item) => item.trackIds));
    const muted = new Set(place?.mute || []);
    const picked = tracks.filter((track) => !muted.has(track.id) && (ids.has(track.id) || folderDistrict(track.folder) === place?.id));
    const seen = new Set<string>();
    return picked.filter((track) => (seen.has(track.id) ? false : (seen.add(track.id), true)));
  }, [tracks, playlists, place?.id, place?.mute]);
  const artistTracks = useMemo(
    () => (artist ? tracks.filter((track) => track.artists.some((name) => normKey(name) === artist.key)) : []),
    [tracks, artist],
  );
  const detailTracks = cursor.trackMode === 'artist' ? artistTracks : folderTracks;
  const forgeOwn = forge ? forge.songs ?? (forge.mode === 'create' ? slate([], forge.style, tracks, taste) : []) : [];
  const forgeSeeds = forge ? placeSeeds({ id: forge.placeId || 'new', songs: forgeOwn, mute: forge.mute }, tracks, playlists) : [];
  const [albumQuery, setAlbumQuery] = useState('');
  const [albumHits, setAlbumHits] = useState<Array<MusicHit & { local?: Track }>>([]);
  const [tasteQuery, setTasteQuery] = useState('');
  const [tasteHits, setTasteHits] = useState<Array<MusicHit & { local?: Track }>>([]);
  const [searchNote, setSearchNote] = useState('');
  const shelf = playlists.filter((item) => (settings.scheme === 'jungle') === (item.edition === 'jungle'));
  const playlist = shelf[cursor.pl] ?? null;
  const playlistTracks = (playlist?.trackIds ?? []).map((id) => tracks.find((track) => track.id === id)).filter((track): track is Track => Boolean(track));
  const face = useMemo(() => {
    if (!playlist) return null;
    const ids = new Set(playlist.trackIds);
    const counts = new Map<string, number>();
    for (const event of history) {
      if (ids.has(event.trackId)) counts.set(event.trackId, (counts.get(event.trackId) || 0) + 1);
    }
    let chosen: Track | null = null;
    let best = -1;
    for (const id of playlist.trackIds) {
      const track = tracks.find((item) => item.id === id);
      if (!track) continue;
      const count = counts.get(id) || 0;
      if (!chosen || count > best) {
        chosen = track;
        best = count;
      }
    }
    return chosen;
  }, [playlist, tracks, history]);
  const [menu, setMenu] = useState<null | (
    | { kind: 'song'; x: number; y: number; title: string; artists: string; url?: string; track?: Track; fromPlaylist?: string; sub: boolean }
    | { kind: 'playlist'; x: number; y: number; title: string; playlistId: string }
  )>(null);
  const [talk, setTalk] = useState<Talk | null>(null);
  const [coverTick, setCoverTick] = useState(0);
  const [coverBroken, setCoverBroken] = useState(false);
  const [releaseFeed, setReleaseFeed] = useState<ReleaseAlbum[]>([]);
  const [releaseNote, setReleaseNote] = useState('');
  const [releaseWindow, setReleaseWindow] = useState('');
  const [roll, setRoll] = useState(0);
  const [played, setPlayed] = useState<FmAlbum[]>([]);
  const [playedNote, setPlayedNote] = useState('');
  const [localAlbums, setLocalAlbums] = useState<{ key: string; name: string; artist: string; tracks: Track[] }[]>([]);
  const [fm, setFm] = useState<FmChart | null>(null);
  const [fmNote, setFmNote] = useState('');
  const [fmArtist, setFmArtist] = useState('');
  const [sidePicks, setSidePicks] = useState<string[]>([]);
  const [sideOpen, setSideOpen] = useState<string[]>([]);
  const fmPool = useMemo(() => {
    if (!fm) return [] as FmAlbum[];
    const pool = new Map<string, FmAlbum>();
    for (const album of [...fm.albums, ...fm.catalog.flatMap((entry) => entry.albums)]) {
      const known = pool.get(albumKey(album));
      if (!known || (!known.tracks.length && album.tracks.length)) pool.set(albumKey(album), album);
    }
    return [...pool.values()];
  }, [fm]);
  const sideAlbums = sidePicks.map((key) => fmPool.find((album) => albumKey(album) === key)).filter((album): album is FmAlbum => Boolean(album));

  useEffect(() => {
    if (!fmPool.length) return;
    setSidePicks((current) => (current.length && current.every((key) => fmPool.some((album) => albumKey(album) === key)) ? current : shuffle(fmPool).slice(0, 8).map(albumKey)));
  }, [fmPool]);
  const sessionTried = useRef(false);
  const rowDrag = useRef<{ id: string; from: number; pointer: number; origin: number; over: number; moved: boolean } | null>(null);
  const slideDrag = useRef<{ from: number; pointer: number; origin: number; over: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  const releaseSongs = useMemo(() => releaseFeed.flatMap((album) => album.tracks), [releaseFeed]);
  const downloads = useMemo(() => tracks.filter((track) => track.folder === 'Downloads'), [tracks]);
  const artistGroups = useMemo(() => {
    const groups = new Map<string, Track[]>();
    for (const track of tracks) {
      const names = track.artists.length ? track.artists : ['Unknown'];
      for (const name of names) {
        const rows = groups.get(name) || [];
        if (!rows.some((item) => item.id === track.id)) rows.push(track);
        groups.set(name, rows);
      }
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [tracks]);
  const albumGroups = useMemo(() => {
    const groups = new Map<string, Track[]>();
    for (const track of tracks) {
      const name = track.album.trim();
      if (!name) continue;
      const rows = groups.get(name) || [];
      rows.push(track);
      groups.set(name, rows);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [tracks]);
  const current = tracks.find((track) => track.id === queue[queueIndex]) ?? null;
  const airSong = air?.songs[air.index] ?? null;
  const loved = airSong ? Boolean(taste.songs[airSong.videoId]?.likes) : current ? favorites.includes(current.id) : false;

  const calendar = useMemo(() => {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    const facts = monthFacts(year, month);
    const selected = new Date(year, month, cursor.day);
    const list = topTracks(history, tracks, (started) => {
      const date = new Date(started);
      if (cursor.scope === 2) return date.getFullYear() === year;
      if (cursor.scope === 1) return date.getFullYear() === year && date.getMonth() === month;
      return date.toDateString() === selected.toDateString();
    });
    const playedDays = new Set(history.map((event) => new Date(event.startedAt).getDate()).filter((day) => {
      const date = new Date();
      return history.some((event) => {
        const when = new Date(event.startedAt);
        return when.getFullYear() === year && when.getMonth() === month && when.getDate() === day;
      });
    }));
    const days = new Set<number>();
    for (const event of history) {
      const when = new Date(event.startedAt);
      if (when.getFullYear() === year && when.getMonth() === month) days.add(when.getDate());
    }
    return { year, month, ...facts, list, days };
  }, [history, tracks, cursor.day, cursor.scope]);

  function listFor(zone = cursor.zone): Track[] {
    if (zone === 'tracks') return detailTracks;
    if (zone === 'album-tracks') return [];
    if (zone === 'pl-tracks' || zone === 'queue') {
      if (zone === 'queue') return queue.map((id) => tracks.find((track) => track.id === id)).filter((track): track is Track => Boolean(track));
      return playlistTracks;
    }
    if (zone === 'rel') return [];
    if (zone === 'dl') return downloads;
    if (zone === 'rank') return calendar.list.map((row) => row.track);
    return [];
  }

  const lens: Lens = {
    places: places.map((item) => ({ x: item.x, y: item.y })),
    artists: placeArtists.map((item) => ({ x: item.x, y: item.y })),
    tracks: detailTracks.length,
    days: calendar.count,
    rank: calendar.list.length,
    roster: albumHits.length,
    playlists: shelf.length,
    plTracks: playlistTracks.length,
    releases: releaseSongs.length,
    downloads: downloads.length,
    queue: queue.length,
  };

  live.current = { cursor, settings, lastfm, favorites, playlists, history, queue, queueIndex, mapSave, tracks, linkDraft, albumHits, releaseSongs };
  tasteRef.current = taste;
  bagRef.current = { tracks, playlists, places: board, taste, settings, lastfm, talk };

  useEffect(() => {
    if (!api) return;
    let cancel = false;
    (async () => {
      try {
        const library = await api.scan();
        const loaded = await api.loadState();
        if (cancel) return;
        const { wallpaper: _wallpaper, ...saved } = (loaded.settings || {}) as Partial<Settings> & { wallpaper?: string };
        const state = { ...defaults(loaded.settings?.musicRoot), ...loaded, settings: { ...defaults().settings, ...saved } };
        setSettings(state.settings);
        setLastfm(state.lastfm);
        setLinkDraft({ apiKey: state.lastfm?.apiKey || '', secret: state.lastfm?.secret || '' });
        setFavorites(state.favorites || []);
        setPlaylists(state.playlists || []);
        setHistory(state.history || []);
        setQueue(state.queue || []);
        setQueueIndex(state.queueIndex || 0);
        setMapSave(state.map || { places: [], nodes: [] });
        if (state.map?.camera && Number.isFinite(state.map.camera.x) && Number.isFinite(state.map.camera.y)) {
          const nextCam = { x: state.map.camera.x, y: state.map.camera.y, zoom: state.map.camera.zoom || 1 };
          camRef.current = nextCam;
          setCam(nextCam);
        }
        const loadedTaste = { ...emptyTaste(), ...(state.taste || {}) };
        tasteRef.current = loadedTaste;
        setTaste(loadedTaste);
        setTracks(library);
        setReady(true);
      } catch (error) {
        setNote(error instanceof Error ? error.message : 'Scrowplay could not read the library.');
        setReady(true);
      }
    })();
    return () => { cancel = true; };
  }, [api]);

  const look: SchemeId = cursor.zone === 'scheme' ? SCHEMES[cursor.scheme] : settings.scheme;

  useEffect(() => {
    document.documentElement.dataset.scheme = look;
  }, [look]);

  function applyScheme(scheme: SchemeId) {
    setSettings((current) => ({ ...current, scheme }));
  }

  useEffect(() => {
    engine.current.apply(settings);
  }, [settings.volume, settings.amp, settings.bass, settings.mid, settings.treble]);

  useEffect(() => {
    if (!api || !ready) return;
    const payload: Persisted = { settings, lastfm, favorites, playlists, history, queue, queueIndex, map: mapSave, taste };
    const timer = window.setTimeout(() => { void api.saveState(payload); }, 350);
    const flush = () => api.saveStateSync(payload);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', flush);
    };
  }, [api, ready, settings, lastfm, favorites, playlists, history, queue, queueIndex, mapSave, taste]);

  useEffect(() => {
    if (!api || !ready || sessionTried.current) return;
    if (!lastfm?.apiKey || !lastfm.token || lastfm.username) return;
    sessionTried.current = true;
    void api.lastfm('session', { apiKey: lastfm.apiKey, secret: lastfm.secret, token: lastfm.token }).then((session) => {
      const linked = session as { sessionKey: string; username: string };
      setLastfm({ apiKey: lastfm.apiKey, secret: lastfm.secret, sessionKey: linked.sessionKey, username: linked.username });
    }).catch(() => setFmNote('Confirm Last.fm in Settings to load your charts.'));
  }, [api, ready, lastfm]);

  useEffect(() => {
    if (!api || !ready || !lastfm?.username || !lastfm.apiKey) return;
    let cancel = false;
    setFmNote('Reading Last.fm…');
    void api.lastfm('chart', { apiKey: lastfm.apiKey, secret: lastfm.secret, username: lastfm.username }).then((chart) => {
      if (cancel) return;
      const next = chart as FmChart;
      setFm(next);
      setFmArtist((current) => current || next.artists[0]?.name || '');
      setFmNote('');
    }).catch((error: Error) => {
      if (!cancel) setFmNote(error.message);
    });
    return () => { cancel = true; };
  }, [api, ready, lastfm?.username, lastfm?.apiKey, lastfm?.secret]);

  useEffect(() => {
    const onTime = (event: Event) => {
      const audio = event.currentTarget as HTMLAudioElement;
      if (audio !== engine.current.active) return;
      setNow(audio.currentTime);
      const account = lastfm;
      const airSong = airRef.current?.songs[airRef.current.index];
      if (airSong) {
        if (!account?.sessionKey || scrobbleId.current === airSong.videoId) return;
        const gate = Math.min(Math.max((audio.duration || 0) * 0.5, 30), 240);
        if (audio.currentTime < gate) return;
        scrobbleId.current = airSong.videoId;
        void api?.lastfm('scrobble', {
          apiKey: account.apiKey,
          secret: account.secret,
          sessionKey: account.sessionKey || '',
          artist: airSong.artists.split(/,|&/)[0]?.trim() || 'Unknown',
          track: airSong.title,
          timestamp: Math.floor(Date.now() / 1000),
        }).catch(() => undefined);
        return;
      }
      const id = playId.current;
      if (!id) return;
      const whole = Math.floor(audio.currentTime);
      if (whole > 0 && whole % 5 === 0 && heardMark.current !== whole) {
        heardMark.current = whole;
        setHistory((rows) => rows.map((row) => (row.id === id ? { ...row, msPlayed: audio.currentTime * 1000 } : row)));
      }
      const song = tracks.find((track) => track.id === queue[queueIndex]);
      if (!account?.sessionKey || !song || scrobbleId.current === id) return;
      const gate = Math.min(Math.max((audio.duration || 0) * 0.5, 30), 240);
      if (audio.currentTime < gate) return;
      scrobbleId.current = id;
      void api?.lastfm('scrobble', {
        apiKey: account.apiKey,
        secret: account.secret,
        sessionKey: account.sessionKey || '',
        artist: song.artists[0] || 'Unknown',
        track: song.title,
        timestamp: Math.floor(Date.now() / 1000),
      }).catch(() => undefined);
      setHistory((rows) => rows.map((row) => (row.id === id ? { ...row, scrobbled: true, msPlayed: audio.currentTime * 1000 } : row)));
    };
    const onMeta = (event: Event) => {
      const audio = event.currentTarget as HTMLAudioElement;
      if (audio !== engine.current.active) return;
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    };
    const onPlay = (event: Event) => {
      if (event.currentTarget === engine.current.active) setPlaying(true);
    };
    const onPause = (event: Event) => {
      if (event.currentTarget === engine.current.active) setPlaying(false);
    };
    const onEnd = (event: Event) => {
      if (event.currentTarget !== engine.current.active) return;
      if (jungleNext.current) {
        jungleNext.current();
        return;
      }
      skip(1);
    };
    const onError = (event: Event) => {
      const audio = event.currentTarget as HTMLAudioElement;
      if (audio !== engine.current.active || !airRef.current) return;
      if (!audio.getAttribute('src') || audio.error?.code === MediaError.MEDIA_ERR_ABORTED) return;
      streamFails.current += 1;
      if (streamFails.current > 3) {
        setAirNote('The stream failed.');
        return;
      }
      skip(1);
    };
    for (const audio of engine.current.elements) {
      audio.addEventListener('timeupdate', onTime);
      audio.addEventListener('durationchange', onMeta);
      audio.addEventListener('play', onPlay);
      audio.addEventListener('pause', onPause);
      audio.addEventListener('ended', onEnd);
      audio.addEventListener('error', onError);
    }
    return () => {
      for (const audio of engine.current.elements) {
        audio.removeEventListener('timeupdate', onTime);
        audio.removeEventListener('durationchange', onMeta);
        audio.removeEventListener('play', onPlay);
        audio.removeEventListener('pause', onPause);
        audio.removeEventListener('ended', onEnd);
        audio.removeEventListener('error', onError);
      }
    };
  }, [lastfm, queue, queueIndex, tracks, api]);

  function sound(kind: 'move' | 'confirm' | 'bump' | 'cancel') {
    if (settings.uiSounds) engine.current.tick(kind);
  }

  async function playTrack(track: Track, list: Track[], index: number) {
    if (!api) return;
    jungleNext.current = null;
    setJungleNow(null);
    airRef.current = null;
    setAir(null);
    const ids = list.map((item) => item.id);
    setQueue(ids);
    setQueueIndex(index);
    const event: PlayEvent = { id: `${track.id}:${Date.now()}`, trackId: track.id, startedAt: Date.now(), msPlayed: 0 };
    playId.current = event.id;
    setHistory((rows) => [...rows, event]);
    engine.current.apply(settings);
    await engine.current.play(api.trackUrl(track.id));
    if (lastfm?.sessionKey) {
      void api.lastfm('now', {
        apiKey: lastfm.apiKey,
        secret: lastfm.secret,
        sessionKey: lastfm.sessionKey,
        artist: track.artists[0] || 'Unknown',
        track: track.title,
      }).catch(() => undefined);
    }
  }

  function skip(dir: number) {
    if (airRef.current) {
      stepRef.current(dir);
      return;
    }
    const next = queueIndex + dir;
    const track = tracks.find((item) => item.id === queue[next]);
    if (!track || !api) return;
    setQueueIndex(next);
    const event: PlayEvent = { id: `${track.id}:${Date.now()}`, trackId: track.id, startedAt: Date.now(), msPlayed: 0 };
    playId.current = event.id;
    setHistory((rows) => [...rows, event]);
    void engine.current.play(api.trackUrl(track.id));
  }

  function playCurrentList() {
    const list = listFor();
    const index = cursor.zone === 'rank' ? cursor.rank : cursor.zone === 'dl' ? cursor.track - 1 : cursor.zone === 'queue' ? cursor.queue : cursor.track;
    const track = list[index];
    if (!track) {
      setBump((value) => value + 1);
      return;
    }
    void playTrack(track, list, index);
  }

  function pinPlace(target: Place, x: number, y: number) {
    if (isJungleStation(target.id)) return;
    setMapSave((save) => {
      const places = save.places.filter((item) => item.id !== target.id);
      places.push({ ...target, x, y, pinned: true });
      return { ...save, places };
    });
  }

  function pinNode(target: MapNode, x: number, y: number) {
    setMapSave((save) => ({
      ...save,
      nodes: upsertNode(save.nodes, { key: target.key, name: target.name, x, y, pinned: true, placeId: target.placeId, custom: target.custom }),
    }));
  }

  function drag(event: ReactPointerEvent, apply: (x: number, y: number) => void, onTap?: () => void) {
    const map = mapRef.current;
    if (!map) return;
    const origin = { x: event.clientX, y: event.clientY };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) < 8) return;
      moved = true;
      const rect = map.getBoundingClientRect();
      const worldW = rect.width * (WORLD_X / 100) * (camRef.current.zoom || 1);
      const worldH = rect.height * (WORLD_Y / 100) * (camRef.current.zoom || 1);
      const x = ((ev.clientX - rect.left - camRef.current.x) / worldW) * WORLD_X;
      const y = ((ev.clientY - rect.top - camRef.current.y) / worldH) * WORLD_Y;
      apply(
        Math.min(WORLD_X - 8, Math.max(6, x)),
        Math.min(WORLD_Y - 8, Math.max(6, y)),
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) {
        sound('confirm');
        onTap?.();
      } else suppressClick.current = true;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function rememberCamera(next: { x: number; y: number; zoom?: number }) {
    const full = { x: next.x, y: next.y, zoom: next.zoom || camRef.current.zoom || 1 };
    camRef.current = full;
    setCam(full);
    setMapSave((save) => ({ ...save, camera: full }));
  }

  function pointFromClient(clientX: number, clientY: number) {
    const map = mapRef.current;
    if (!map) return { x: 80, y: 70 };
    const rect = map.getBoundingClientRect();
    const zoom = camRef.current.zoom || 1;
    const worldW = rect.width * (WORLD_X / 100) * zoom;
    const worldH = rect.height * (WORLD_Y / 100) * zoom;
    return {
      x: Math.min(WORLD_X - 12, Math.max(10, ((clientX - rect.left - camRef.current.x) / worldW) * WORLD_X)),
      y: Math.min(WORLD_Y - 12, Math.max(10, ((clientY - rect.top - camRef.current.y) / worldH) * WORLD_Y)),
    };
  }

  function travelTo(x: number, y: number) {
    const map = mapRef.current;
    if (!map) return;
    const rect = map.getBoundingClientRect();
    const zoom = camRef.current.zoom || 1;
    const worldW = rect.width * (WORLD_X / 100) * zoom;
    const worldH = rect.height * (WORLD_Y / 100) * zoom;
    setTraveling(true);
    rememberCamera({
      x: Math.min(0, Math.max(rect.width - worldW, rect.width / 2 - (x / WORLD_X) * worldW)),
      y: Math.min(0, Math.max(rect.height - worldH, rect.height / 2 - (y / WORLD_Y) * worldH)),
      zoom,
    });
  }

  function placeVisible(x: number, y: number) {
    const map = mapRef.current;
    if (!map) return true;
    const rect = map.getBoundingClientRect();
    const worldW = rect.width * (WORLD_X / 100) * (camRef.current.zoom || 1);
    const worldH = rect.height * (WORLD_Y / 100) * (camRef.current.zoom || 1);
    const px = (x / WORLD_X) * worldW + camRef.current.x;
    const py = (y / WORLD_Y) * worldH + camRef.current.y;
    return px > 48 && px < rect.width - 48 && py > 36 && py < rect.height - 36;
  }

  function startPan(event: ReactPointerEvent) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('.district, .panel, .map-search, button, input, a')) return;
    event.preventDefault();
    const map = mapRef.current;
    if (!map) return;
    const origin = { x: event.clientX, y: event.clientY, camX: camRef.current.x, camY: camRef.current.y };
    const rect = map.getBoundingClientRect();
    const zoom = camRef.current.zoom || 1;
    const maxX = rect.width - rect.width * (WORLD_X / 100) * zoom;
    const maxY = rect.height - rect.height * (WORLD_Y / 100) * zoom;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - origin.x;
      const dy = ev.clientY - origin.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const next = {
        x: Math.min(0, Math.max(maxX, origin.camX + dx)),
        y: Math.min(0, Math.max(maxY, origin.camY + dy)),
        zoom,
      };
      camRef.current = next;
      setCam(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) setMapSave((save) => ({ ...save, camera: camRef.current }));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function setBand(key: (typeof EQ_KEYS)[number], ratio: number) {
    const clamped = Math.min(1, Math.max(0, ratio));
    const value = key === 'volume' ? clamped : key === 'amp' ? 0.4 + clamped * 1.4 : -12 + clamped * 24;
    setSettings((current) => ({ ...current, [key]: value }));
    setCursor((current) => ({ ...current, zone: 'eq', eq: EQ_KEYS.indexOf(key) }));
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        if (event.key === 'Escape') target.blur();
        return;
      }
      if (talk) {
        if (talk.step === 'place-offer' && (event.key === 'Enter' || event.key === 'Escape')) {
          event.preventDefault();
          if (event.key === 'Enter') acceptRef.current();
          else rejectRef.current();
          return;
        }
        if ((talk.step === 'create-font' || talk.step === 'font') && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          const choices = fontChoices(settings.scheme === 'jungle');
          const index = choices.findIndex((font) => font.id === talk.font);
          const next = choices[(index + (event.key === 'ArrowRight' ? 1 : -1) + choices.length) % choices.length];
          setTalk({ ...talk, font: next.id });
          sound('move');
          return;
        }
        if (event.key === 'Escape') {
          setTalk((current) => {
            if (!current) return null;
            if (current.step === 'add' && (current.pane === 'artist' || current.pane === 'album')) {
              return { ...current, pane: current.pane === 'artist' ? 'artists' : 'albums', key: undefined };
            }
            if (current.step === 'add' && current.pane !== 'menu') return { ...current, pane: 'menu', key: undefined };
            if (current.step === 'create-name') return { step: 'create-font', font: current.font };
            if (current.step === 'create-font') return { step: 'create-ask' };
            return null;
          });
          sound('cancel');
          return;
        }
        if (event.key === 'Enter' && (talk.step === 'delete' || talk.step === 'create-ask' || talk.step === 'create-font' || talk.step === 'font')) {
          event.preventDefault();
          if (talk.step === 'delete') confirmDelete();
          if (talk.step === 'create-ask') setTalk({ step: 'create-font', font: settings.scheme === 'jungle' ? 'station' : 'saira' });
          if (talk.step === 'create-font') setTalk({ step: 'create-name', font: talk.font, value: '' });
          if (talk.step === 'font') {
            const chosen = talk;
            setPlaylists((lists) => lists.map((list) => (list.id === chosen.playlistId ? { ...list, font: chosen.font } : list)));
            setTalk(null);
          }
        }
        return;
      }
      if (forge && event.key === 'Escape') {
        event.preventDefault();
        setForge(null);
        return;
      }
      if (editor) return;
      const bag = live.current as {
        cursor: Cursor;
        settings: Settings;
      } | null;
      if (!bag) return;
      const result = moveCursor(bag.cursor, event.key, event.shiftKey, lens);
      if (result.cursor === bag.cursor && !result.action && !result.bump) return;
      event.preventDefault();
      if (result.bump) {
        setBump((value) => value + 1);
        sound('bump');
      } else if (result.cursor.nav !== bag.cursor.nav) {
        setWipe((value) => value + 1);
        sound('move');
      } else if (result.action?.type === 'toggle' || result.action?.type === 'play') sound('confirm');
      else sound(event.key === 'Escape' ? 'cancel' : 'move');
      setCursor(result.cursor);
      if (bag.cursor.zone === 'map' && result.cursor.zone === 'map' && result.cursor.place !== bag.cursor.place) {
        const nextPlace = places[result.cursor.place];
        if (nextPlace && !placeVisible(nextPlace.x, nextPlace.y)) travelTo(nextPlace.x, nextPlace.y);
      }
      const action = result.action;
      if (!action) return;
      if (action.type === 'toggle') void engine.current.toggle();
      if (action.type === 'play' && bag.cursor.zone !== 'rel') playCurrentList();
      if (action.type === 'search-open') {
        const hit = (bag as { albumHits?: Array<MusicHit & { local?: Track }> }).albumHits?.[bag.cursor.roster];
        if (hit) void openHit(hit);
      }
      if (action.type === 'play' && bag.cursor.zone === 'rel') {
        const song = (bag as { releaseSongs?: { title: string; artists: string; url?: string }[] }).releaseSongs?.[bag.cursor.track];
        if (song) void openHit(song);
      }
      if (action.type === 'next') skip(1);
      if (action.type === 'prev') skip(-1);
      if (action.type === 'tune') tuneRef.current(result.cursor.place);
      if (action.type === 'heart' && airRef.current) rateRef.current('like');
      else if (action.type === 'heart' && current) setFavorites((ids) => ids.includes(current.id) ? ids.filter((id) => id !== current.id) : [...ids, current.id]);
      if (action.type === 'seek') engine.current.seekBy(action.delta);
      if (action.type === 'adjust') {
        const key = EQ_KEYS[bag.cursor.eq];
        const amount = key === 'volume' ? 0.02 : key === 'amp' ? 0.05 : 0.5;
        setSettings((currentSettings) => {
          const value = currentSettings[key] + amount * action.delta;
          const clamped = key === 'volume' ? Math.min(1, Math.max(0, value)) : key === 'amp' ? Math.min(1.8, Math.max(0.4, value)) : Math.min(12, Math.max(-12, value));
          return { ...currentSettings, [key]: clamped };
        });
      }
      if (action.type === 'apply-scheme') applyScheme(SCHEMES[result.cursor.scheme]);
      if (action.type === 'import') void api?.importFiles().then(setTracks).catch((error: Error) => setNote(error.message));
      if (action.type === 'link') void runLink(bag.cursor.link);
      if (action.type === 'add-name') setEditor({ kind: 'name', value: '' });
      if (action.type === 'add-place') setForge({ mode: 'create', name: '', style: 'drain', icon: 'rave', x: 90, y: 70 });
      if (action.type === 'edit') setEditor({ kind: 'rename', value: bag.cursor.zone === 'artists' ? (artist?.name || '') : (place?.name || '') });
      if (action.type === 'cycle-place' && artist) {
        const order = places.map((item) => item.id);
        const next = order[(Math.max(0, order.indexOf(artist.placeId || '')) + 1) % order.length];
        setMapSave((save) => ({ ...save, nodes: upsertNode(save.nodes, { key: artist.key, name: artist.name, placeId: next, pinned: false, custom: artist.custom }) }));
      }
      if (action.type === 'new-playlist') setTalk({ step: 'create-ask' });
      if (action.type === 'delete-playlist' && playlist) setTalk({ step: 'delete', playlistId: playlist.id, name: playlist.name });
      if (action.type === 'reorder') {
        const dir = action.dir;
        if (bag.cursor.zone === 'queue') {
          setQueue((ids) => {
            const next = ids.slice();
            const index = bag.cursor.queue;
            const swap = index + dir;
            if (swap < 0 || swap >= next.length) return ids;
            [next[index], next[swap]] = [next[swap], next[index]];
            return next;
          });
          setCursor((currentCursor) => ({ ...currentCursor, queue: currentCursor.queue + dir }));
        } else if (bag.cursor.zone === 'pl') {
          orderPlaylists(bag.cursor.pl, bag.cursor.pl + dir);
        } else if (playlist) {
          setPlaylists((lists) => lists.map((item) => {
            if (item.id !== playlist.id) return item;
            const trackIds = item.trackIds.slice();
            const index = bag.cursor.track;
            const swap = index + dir;
            if (swap < 0 || swap >= trackIds.length) return item;
            [trackIds[index], trackIds[swap]] = [trackIds[swap], trackIds[index]];
            return { ...item, trackIds };
          }));
          setCursor((currentCursor) => ({ ...currentCursor, track: currentCursor.track + dir }));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function runLink(index: number) {
    if (!api) return;
    if (index < 2) return;
    try {
      if (index === 2) {
        const token = await api.lastfm('token', { apiKey: linkDraft.apiKey, secret: linkDraft.secret }) as { token: string };
        setLastfm({ apiKey: linkDraft.apiKey, secret: linkDraft.secret, token: token.token });
        await api.openExternal(`https://www.last.fm/api/auth/?api_key=${encodeURIComponent(linkDraft.apiKey)}&token=${token.token}`);
        setNote('Approve Scrowplay on last.fm, then confirm.');
      } else if (lastfm?.token) {
        const session = await api.lastfm('session', { apiKey: linkDraft.apiKey, secret: linkDraft.secret, token: lastfm.token }) as { sessionKey: string; username: string };
        setLastfm({ apiKey: linkDraft.apiKey, secret: linkDraft.secret, sessionKey: session.sessionKey, username: session.username });
        setNote(`last.fm linked as ${session.username}.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'last.fm failed.';
      setNote(message);
      setFmNote(message);
    }
  }

  useEffect(() => {
    setCoverBroken(false);
  }, [playlist?.id, playlist?.cover]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.menu-cluster')) return;
      setMenu(null);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menu]);

  useEffect(() => {
    if (!api || !ready) return;
    let cancel = false;
    if (!lastfm?.username || !lastfm.apiKey) {
      const playsById = new Map<string, number>();
      for (const event of history) playsById.set(event.trackId, (playsById.get(event.trackId) || 0) + 1);
      const groups = new Map<string, { key: string; name: string; artist: string; score: number; tracks: Track[] }>();
      for (const track of tracks) {
        if (!track.album) continue;
        const key = `${track.album}|${track.artists[0] || ''}`;
        const group = groups.get(key) || { key, name: track.album, artist: track.artists[0] || '', score: 0, tracks: [] };
        group.score += (playsById.get(track.id) || 0) + 1;
        group.tracks.push(track);
        groups.set(key, group);
      }
      const ranked = [...groups.values()].sort((a, b) => b.score - a.score).slice(0, 24);
      if (!cancel) {
        setPlayed([]);
        setLocalAlbums(shuffle(ranked).slice(0, 8));
        setPlayedNote(ranked.length ? 'Connect Last.fm for your played albums. This draw is from the library.' : '');
      }
      return () => { cancel = true; };
    }
    setPlayedNote('Shuffling your most played albums…');
    void api.lastfm('played', { apiKey: lastfm.apiKey, secret: lastfm.secret, username: lastfm.username }).then((albums) => {
      if (cancel) return;
      setPlayed(albums as FmAlbum[]);
      setLocalAlbums([]);
      setPlayedNote('');
    }).catch((error: Error) => {
      if (!cancel) setPlayedNote(error.message);
    });
    return () => { cancel = true; };
  }, [api, ready, roll, lastfm?.username, lastfm?.apiKey, lastfm?.secret]);

  useEffect(() => {
    if (!api || !ready) return;
    let cancel = false;
    setReleaseNote('Looking up this year’s albums…');
    void (async () => {
      try {
        let extra: string[] = [];
        let period = '';
        if (lastfm?.username && lastfm.apiKey) {
          const heard = await api.lastfm('listeners', { apiKey: lastfm.apiKey, secret: lastfm.secret, username: lastfm.username }) as { period: string; artists: string[] };
          period = heard.period || '';
          const core = new Set(RELEASE_CORE.map((name) => name.toLowerCase()));
          extra = (heard.artists || []).filter((name) => name && !core.has(name.toLowerCase()));
        }
        const albums = await api.latestAlbums({ names: [...RELEASE_CORE, ...extra], year: new Date().getFullYear() });
        if (cancel) return;
        setReleaseWindow(period);
        setReleaseFeed(albums);
        setReleaseNote(albums.length ? '' : 'No albums from this year came back.');
      } catch (error) {
        if (!cancel) setReleaseNote(error instanceof Error ? error.message : 'Could not load new releases.');
      }
    })();
    return () => { cancel = true; };
  }, [api, ready, roll, lastfm?.username, lastfm?.apiKey, lastfm?.secret]);

  useEffect(() => {
    if (!ready) return;
    setMapSave((save) => {
      let changed = false;
      const places = save.places.map((place) => {
        if (!place.id || !isMadePlace(place.id) || (place.songs && place.songs.length)) return place;
        const artists = Object.values(taste.artists || {}).filter((row) => row.home === place.id).map((row) => row.name);
        const songs = slate(artists, place.style || 'bunker', tracks, taste);
        if (!songs.length) return place;
        changed = true;
        return { ...place, songs };
      });
      return changed ? { ...save, places } : save;
    });
  }, [ready, tracks, taste]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || pageOf(cursor) !== 'taste' || cursor.sub !== 0) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = map.getBoundingClientRect();
      const oldZ = camRef.current.zoom || 1;
      const nextZ = Math.min(2.8, Math.max(0.55, oldZ * (event.deltaY < 0 ? 1.08 : 0.92)));
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const oldW = rect.width * (WORLD_X / 100) * oldZ;
      const oldH = rect.height * (WORLD_Y / 100) * oldZ;
      const wx = (px - camRef.current.x) / oldW;
      const wy = (py - camRef.current.y) / oldH;
      const newW = rect.width * (WORLD_X / 100) * nextZ;
      const newH = rect.height * (WORLD_Y / 100) * nextZ;
      rememberCamera({ x: px - wx * newW, y: py - wy * newH, zoom: nextZ });
    };
    map.addEventListener('wheel', onWheel, { passive: false });
    return () => map.removeEventListener('wheel', onWheel);
  });

  function submitEditor(event: FormEvent) {
    event.preventDefault();
    const value = editor?.value.trim() || '';
    if (!editor || !value) return;
    if (editor.kind === 'name') {
      const key = normKey(value);
      setMapSave((save) => ({ ...save, nodes: upsertNode(save.nodes, { key, name: value, custom: true, placeId: place?.id || guessDistrict(value), pinned: false }) }));
    } else if (editor.kind === 'place') {
      const id = `place-${Date.now()}`;
      setMapSave((save) => ({ ...save, places: [...save.places, { id, name: value, style: 'bunker', icon: 'bunker', x: 64, y: 48, pinned: true }] }));
      setCursor((currentCursor) => ({ ...currentCursor, place: places.length }));
    } else if (editor.kind === 'rename') {
      if (cursor.zone === 'artists' && artist) {
        setMapSave((save) => ({ ...save, nodes: upsertNode(save.nodes, { key: artist.key, name: value, custom: artist.custom, placeId: artist.placeId, pinned: artist.pinned, x: artist.x, y: artist.y }) }));
      } else if (place) {
        setMapSave((save) => ({ ...save, places: [...save.places.filter((item) => item.id !== place.id), { ...place, name: value }] }));
      }
    } else if (editor.kind === 'playlist') {
      setPlaylists((lists) => [...lists, { id: `pl-${Date.now()}`, name: value, trackIds: [] }]);
    } else if (editor.kind === 'rename-playlist' && editor.playlistId) {
      const id = editor.playlistId;
      setPlaylists((lists) => lists.map((list) => (list.id === id ? { ...list, name: value } : list)));
    }
    setEditor(null);
    sound('confirm');
  }

  async function runSearch(query: string, setHits: (hits: Array<MusicHit & { local?: Track }>) => void) {
    const needle = query.trim().toLowerCase();
    const local: Array<MusicHit & { local?: Track }> = needle.length < 2 ? [] : tracks
      .filter((track) => `${track.title} ${track.artists.join(' ')} ${track.album}`.toLowerCase().includes(needle))
      .slice(0, 6)
      .map((track) => ({
        id: track.id,
        title: track.title,
        artists: track.artists.join(', '),
        album: track.album,
        art: track.hasArt && api ? api.artUrl(track.id, track.artExt) : '',
        source: 'Library',
        url: '',
        music: true,
        rank: 5,
        local: track,
      }));
    setHits(local);
    if (!api || needle.length < 2) return;
    setSearchNote('Searching music first…');
    try {
      const remote = await api.searchMusic(query.trim());
      setHits([...local, ...remote]);
      setSearchNote('');
    } catch (error) {
      setSearchNote(error instanceof Error ? error.message : 'Search failed');
    }
  }

  function fileState(title: string, artists: string, local = false) {
    return { busy: saving.includes(songKey(title, artists)), saved: local || Boolean(savedId(title, artists)) };
  }

  async function ensureLocal(song: { title: string; artists: string; url?: string; track?: Track }) {
    if (song.track) return song.track;
    if (!api) throw new Error('Scrowplay is still starting.');
    const key = songKey(song.title, song.artists);
    const running = acquiring.current.get(key);
    if (running) return running;
    const job = (async () => {
      setSaving((keys) => (keys.includes(key) ? keys : [...keys, key]));
      setNote(`Downloading ${song.title}…`);
      try {
        const result = await api.acquire({ title: song.title, artists: song.artists, url: song.url });
        setTracks(result.tracks);
        const saved = result.tracks.find((track) => track.id === result.trackId);
        if (!saved) throw new Error('Downloaded, but it did not land in the library.');
        return saved;
      } finally {
        acquiring.current.delete(key);
        setSaving((keys) => keys.filter((item) => item !== key));
        setNote((current) => (current.startsWith('Downloading ') ? '' : current));
      }
    })();
    acquiring.current.set(key, job);
    return job;
  }

  function savedId(title: string, artists: string) {
    const want = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const by = artists.toLowerCase().split(/,|&/)[0].replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const slice = want.slice(0, 16);
    if (slice.length < 2) return '';
    const hit = tracks.find((track) => {
      const name = track.title.toLowerCase();
      const who = track.artists.join(' ').toLowerCase();
      const titleOk = name.includes(slice) || want.includes(name.slice(0, 16));
      const artistOk = by.length < 3 || who.includes(by.slice(0, 12));
      return titleOk && artistOk;
    });
    return hit?.id || '';
  }

  function albumLoved(songs: { title: string; artists: string }[]) {
    return songs.length > 0 && songs.every((song) => {
      const id = savedId(song.title, song.artists);
      return Boolean(id) && favorites.includes(id);
    });
  }

  async function heartAlbum(album: { name: string; artist: string; tracks: { title: string; artists: string }[] }) {
    if (!api) return;
    try {
      let songs = album.tracks;
      if (!songs.length) {
        if (!lastfm) throw new Error('Confirm Last.fm in Settings to load that album.');
        songs = await api.lastfm('album', {
          apiKey: lastfm.apiKey,
          secret: lastfm.secret,
          artist: album.artist,
          album: album.name,
        }) as FmTrack[];
        setFm((current) => {
          if (!current) return current;
          const fill = (row: FmAlbum) => (row.name === album.name && row.artist === album.artist ? { ...row, tracks: songs as FmTrack[] } : row);
          return {
            ...current,
            albums: current.albums.map(fill),
            catalog: current.catalog.map((entry) => ({ ...entry, albums: entry.albums.map(fill) })),
          };
        });
      }
      if (!songs.length) throw new Error('That album has no songs to save.');
      if (albumLoved(songs)) {
        const drop = new Set(songs.map((song) => savedId(song.title, song.artists)).filter(Boolean));
        setFavorites((ids) => ids.filter((id) => !drop.has(id)));
        setNote(`Removed ${album.name} from favorites.`);
        sound('cancel');
        return;
      }
      const saved: string[] = [];
      for (const song of songs) {
        const track = await ensureLocal({ title: song.title, artists: song.artists });
        saved.push(track.id);
      }
      setFavorites((ids) => [...new Set([...ids, ...saved])]);
      setNote(`Favorited ${album.name}.`);
      sound('confirm');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not favorite that album.');
    }
  }

  async function openFmAlbum(album: FmAlbum) {
    if (!api || !lastfm || album.tracks.length) return;
    try {
      const tracks = await api.lastfm('album', {
        apiKey: lastfm.apiKey,
        secret: lastfm.secret,
        artist: album.artist,
        album: album.name,
      }) as FmTrack[];
      setFm((current) => {
        if (!current) return current;
        const fill = (row: FmAlbum) => (row.name === album.name && row.artist === album.artist ? { ...row, tracks } : row);
        return {
          ...current,
          albums: current.albums.map(fill),
          catalog: current.catalog.map((entry) => ({ ...entry, albums: entry.albums.map(fill) })),
        };
      });
    } catch (error) {
      setFmNote(error instanceof Error ? error.message : 'Last.fm could not open that album.');
    }
  }

  function playFm(song: FmTrack) {
    void openHit({ title: song.title, artists: song.artists, url: song.url });
  }

  function toggleSideAlbum(album: FmAlbum) {
    const key = albumKey(album);
    setSideOpen((open) => (open.includes(key) ? open.filter((item) => item !== key) : [...open, key]));
    if (!album.tracks.length) void openFmAlbum(album);
  }

  function rerollSide() {
    setSidePicks(shuffle(fmPool).slice(0, 8).map(albumKey));
    setSideOpen([]);
    sound('move');
  }

  function openSidePlaylist(index: number) {
    setGame(null);
    setTalk((current) => (current?.step === 'add' ? null : current));
    setCursor((current) => ({ ...current, nav: PAGES.indexOf('playlists'), zone: 'pl-tracks', pl: index, track: 0 }));
    setWipe((value) => value + 1);
  }

  function menuFm(event: MouseEvent, song: FmTrack) {
    openMenu(event, { title: song.title, artists: song.artists, url: song.url });
  }

  function maybeSuggest(suggestion: PlaceOffer | null) {
    if (!suggestion || bagRef.current.talk) return;
    const stamp = suggestion.artists.join('|');
    if (offered.current === stamp) return;
    offered.current = stamp;
    setTalk({ step: 'place-offer', name: suggestion.name, style: suggestion.style, icon: suggestion.icon, artists: suggestion.artists, reason: suggestion.reason });
    void api?.titlePlace(suggestion.artists, bagRef.current.places.map((item) => item.name)).then((name) => {
      if (!name) return;
      setTalk((current) => (current?.step === 'place-offer' && current.artists.join('|') === stamp ? { ...current, name } : current));
    });
  }

  async function extendAir(currentAir: Air) {
    if (!currentAir.continuation || !api) return;
    try {
      const place = bagRef.current.places.find((item) => item.id === currentAir.placeId);
      const seeds = placeSeeds(place, bagRef.current.tracks, bagRef.current.playlists);
      const page = await api.radio({ continuation: currentAir.continuation, seeds, avoid: placeAvoid(place, bagRef.current.tracks, decide(tasteRef.current, seeds, []).avoid), mode: placeMode(currentAir.placeId, bagRef.current.places, bagRef.current.playlists) });
      const current = airRef.current;
      if (!current || current.continuation !== currentAir.continuation) return;
      const seen = new Set(current.songs.map((song) => song.videoId));
      const songs = [...current.songs, ...page.songs.filter((song) => !seen.has(song.videoId))];
      const next = { ...current, songs, continuation: page.continuation || '' };
      airRef.current = next;
      setAir(next);
      const upcoming = songs[current.index + 1];
      if (upcoming) engine.current.prime(api.streamUrl(upcoming.videoId));
    } catch {
      /* keep the songs already queued */
    }
  }

  async function playAir(next: Air) {
    const song = next.songs[next.index];
    if (!song || !api) return;
    jungleNext.current = null;
    setJungleNow(null);
    airRef.current = next;
    setAir(next);
    const url = api.streamUrl(song.videoId);
    try {
      const handed = await engine.current.take(url);
      const started = handed === null ? await engine.current.play(url) : handed;
      if (!started || airRef.current?.songs[airRef.current.index]?.videoId !== song.videoId) {
        if (!started && airRef.current?.songs[airRef.current.index]?.videoId === song.videoId) setAirNote('The stream did not start.');
        return;
      }
    } catch (error) {
      if (airRef.current?.songs[airRef.current.index]?.videoId !== song.videoId) return;
      const message = error instanceof Error ? error.message : 'Could not start the stream.';
      if (/interrupted by a call to pause/i.test(message)) return;
      setAirNote(message);
      return;
    }
    streamFails.current = 0;
    setAirNote('');
    const upcoming = next.songs[next.index + 1];
    if (upcoming) engine.current.prime(api.streamUrl(upcoming.videoId));
    if (next.songs.length - next.index < 4 && next.continuation) void extendAir(next);
    const company = next.songs.slice(0, next.index + 1).map((item) => item.artists);
    const memory = observe(tasteRef.current, { kind: 'play', song, home: '', company });
    tasteRef.current = memory;
    setTaste(memory);
    const seeds = placeSeeds(bagRef.current.places.find((item) => item.id === next.placeId), bagRef.current.tracks, bagRef.current.playlists);
    if (next.placeId) evolveCity(next.placeId);
    maybeSuggest(decide(memory, seeds, bagRef.current.places.map((item) => item.name)).suggestion);
    const account = bagRef.current.lastfm;
    if (account?.sessionKey) {
      void api.lastfm('now', {
        apiKey: account.apiKey,
        secret: account.secret,
        sessionKey: account.sessionKey,
        artist: song.artists.split(/,|&/)[0]?.trim() || 'Unknown',
        track: song.title,
      }).catch(() => undefined);
    }
  }

  async function stepAir(dir: number) {
    const current = airRef.current;
    if (!current) return;
    const index = current.index + dir;
    if (index < 0) return;
    if (index >= current.songs.length) {
      if (current.continuation) await extendAir(current);
      const again = airRef.current;
      if (again && index < again.songs.length) {
        await playAir({ ...again, index });
        return;
      }
      const placeIndex = bagRef.current.places.findIndex((item) => item.id === current.placeId);
      if (placeIndex >= 0) void tunePlace(placeIndex);
      return;
    }
    await playAir({ ...current, index });
  }

  async function tunePlace(index: number) {
    const gen = ++tuneGen.current;
    const item = bagRef.current.places[index];
    if (!item || !api) return;
    setCursor((current) => ({ ...current, zone: 'tracks', place: index, sub: 0, nav: 0, track: 0, trackMode: 'folder' }));
    if (!placeVisible(item.x, item.y)) travelTo(item.x, item.y);
    const seeds = placeSeeds(item, bagRef.current.tracks, bagRef.current.playlists);
    if (!seeds.length) {
      setAirNote('This place has no songs to tune from.');
      return;
    }
    const claimed = claim(tasteRef.current, seeds.map((song) => song.artists), item.id);
    tasteRef.current = claimed;
    setTaste(claimed);
    const decision = decide(claimed, seeds, bagRef.current.places.map((place) => place.name));
    setAirNote('Tuning…');
    try {
      const page = await api.radio({ seeds, avoid: placeAvoid(item, bagRef.current.tracks, decision.avoid), videoId: decision.videoId, seedIndex: decision.seedIndex, mode: placeMode(item.id, bagRef.current.places, bagRef.current.playlists) });
      if (tuneGen.current !== gen) return;
      if (!page.songs.length) throw new Error('The station came back empty.');
      await playAir({ placeId: item.id, placeName: item.name, songs: page.songs, index: 0, continuation: page.continuation || '' });
      maybeSuggest(decision.suggestion);
    } catch (error) {
      if (tuneGen.current === gen) setAirNote(error instanceof Error ? error.message : 'Could not tune this place.');
    }
  }

  async function rateAir(kind: 'like' | 'dislike') {
    const current = airRef.current;
    const song = current?.songs[current.index];
    if (!current || !song || !api) return;
    const memory = observe(tasteRef.current, {
      kind,
      song,
      home: '',
      company: current.songs.slice(0, current.index + 1).map((item) => item.artists),
    });
    tasteRef.current = memory;
    setTaste(memory);
    sound(kind === 'like' ? 'confirm' : 'cancel');
    const place = bagRef.current.places.find((item) => item.id === current.placeId);
    const seeds = placeSeeds(place, bagRef.current.tracks, bagRef.current.playlists);
    const decision = decide(memory, seeds, bagRef.current.places.map((item) => item.name));
    const avoid = placeAvoid(place, bagRef.current.tracks, decision.avoid);
    maybeSuggest(decision.suggestion);
    if (kind === 'like') {
      try {
        const page = await api.radio({ seeds, avoid, videoId: song.videoId, mode: placeMode(current.placeId, bagRef.current.places, bagRef.current.playlists) });
        const latest = airRef.current;
        if (!latest || latest.songs[latest.index]?.videoId !== song.videoId) return;
        const songs = [...latest.songs.slice(0, latest.index + 1), ...page.songs.filter((item) => item.videoId !== song.videoId)];
        const next = { ...latest, songs, continuation: page.continuation || '' };
        airRef.current = next;
        setAir(next);
        const upcoming = songs[latest.index + 1];
        if (upcoming) engine.current.prime(api.streamUrl(upcoming.videoId));
      } catch (error) {
        setAirNote(error instanceof Error ? error.message : 'Could not follow that song.');
      }
      return;
    }
    const past = current.songs.slice(0, current.index);
    let future = current.songs.slice(current.index + 1).filter((item) => item.videoId !== song.videoId && !sameArtist(item.artists, song.artists));
    let continuation = current.continuation;
    if (future.length < 2) {
      try {
        const page = await api.radio({ seeds, avoid, videoId: decision.videoId === song.videoId ? '' : decision.videoId, seedIndex: decision.seedIndex, mode: placeMode(current.placeId, bagRef.current.places, bagRef.current.playlists) });
        future = page.songs.filter((item) => !sameArtist(item.artists, song.artists));
        continuation = page.continuation || '';
      } catch {
        /* skip within the songs that are left */
      }
    }
    const songs = [...past, ...future];
    if (current.index >= songs.length) {
      setAirNote('Nothing left in this direction.');
      return;
    }
    await playAir({ ...current, songs, index: current.index, continuation });
  }

  function acceptPlace() {
    const current = bagRef.current.talk;
    if (current?.step !== 'place-offer') return;
    const id = `room-${Date.now().toString(36)}`;
    const spots = bagRef.current.places;
    const far = Math.max(100, ...spots.map((item) => item.x));
    const made = spots.filter((item) => item.x > 100).length;
    const x = Math.min(WORLD_X - 18, far + 36);
    const y = [24, 62, 96][made % 3];
    const songs = slate(current.artists, current.style, bagRef.current.tracks, tasteRef.current);
    const spot = nearSimilar(spots, current.style, { x, y });
    setMapSave((save) => ({ ...save, places: [...save.places, { id, name: current.name, style: current.style, icon: current.icon, x: spot.x, y: spot.y, pinned: false, songs, heat: 0.45 }] }));
    const memory = claim(tasteRef.current, current.artists, id, current.name);
    tasteRef.current = memory;
    setTaste(memory);
    setTalk(null);
    bagRef.current = { ...bagRef.current, talk: null };
    travelTo(spot.x, spot.y);
    sound('confirm');
  }

  function evolveCity(placeId: string) {
    const moved = driftPlaces(bagRef.current.places, placeId);
    const byId = new Map(moved.map((place) => [place.id, place]));
    setMapSave((save) => {
      const known = new Set(save.places.map((place) => place.id));
      const kept = save.places.map((place) => {
        const next = place.id ? byId.get(place.id) : undefined;
        return next ? { ...place, x: next.x, y: next.y, heat: next.heat } : place;
      });
      const extra = moved.filter((place) => !known.has(place.id)).map((place) => ({
        id: place.id,
        name: place.name,
        style: place.style,
        icon: place.icon,
        x: place.x,
        y: place.y,
        pinned: place.pinned,
        songs: place.songs,
        mute: place.mute,
        heat: place.heat,
      }));
      return { ...save, places: [...kept, ...extra] };
    });
  }

  function showToast(text: string) {
    window.clearTimeout(toastTimer.current);
    setToastOut(false);
    setToast(text);
    setNote('');
  }

  function dismissToast() {
    setToastOut(true);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      setToastOut(false);
    }, 280);
  }

  function editPlace(item: Place) {
    setForge({ mode: 'edit', placeId: item.id, name: item.name, style: item.style, icon: item.icon, x: item.x, y: item.y, songs: item.songs || [], mute: item.mute || [] });
  }

  function dropSeed(seed: Seed) {
    setForge((current) => {
      if (!current) return current;
      const own = current.songs ?? forgeOwn;
      if (seed.trackId) return { ...current, songs: own, mute: [...(current.mute || []), seed.trackId] };
      return { ...current, songs: own.filter((song) => song.id !== seed.key) };
    });
    sound('cancel');
  }

  function addSeed(title: string, artists: string) {
    const id = seedId(title, artists);
    setForge((current) => {
      if (!current) return current;
      const own = current.songs ?? forgeOwn;
      return own.some((song) => song.id === id) ? current : { ...current, songs: [...own, { id, title, artists }] };
    });
    sound('confirm');
  }

  async function findSeeds() {
    const query = forge?.query?.trim() || '';
    if (!api || query.length < 2) return;
    setForge((current) => current && { ...current, busy: true });
    try {
      const found = await api.searchMusic(query);
      const clean = found.filter((hit) => hit.source !== 'YouTube');
      const pool = clean.length ? clean : found.filter((hit) => hit.music);
      const tally = new Map<string, { name: string; count: number }>();
      for (const hit of pool) {
        const name = hit.artists.split(/,|&|\bfeat\.?|\bft\.?/i)[0].trim();
        if (!name) continue;
        const row = tally.get(normKey(name)) || { name, count: 0 };
        row.count += 1;
        tally.set(normKey(name), row);
      }
      const artists = [...tally.values()].sort((a, b) => b.count - a.count).slice(0, 3).map((row) => row.name);
      setForge((current) => current && { ...current, busy: false, artists, hits: pool.slice(0, 8).map((hit) => ({ title: hit.title, artists: hit.artists })) });
    } catch {
      setForge((current) => current && { ...current, busy: false, artists: [], hits: [] });
    }
  }

  async function followSeeds(item: Place) {
    const current = airRef.current;
    if (!api || !current || current.placeId !== item.id) return;
    const seeds = placeSeeds(item, bagRef.current.tracks, bagRef.current.playlists);
    if (!seeds.length) return;
    const decision = decide(tasteRef.current, seeds, []);
    const spots = bagRef.current.places.map((other) => (other.id === item.id ? item : other));
    setAirNote('Retuning to the new songs…');
    try {
      const page = await api.radio({ seeds, avoid: placeAvoid(item, bagRef.current.tracks, decision.avoid), videoId: decision.videoId, seedIndex: decision.seedIndex, mode: placeMode(item.id, spots, bagRef.current.playlists) });
      const latest = airRef.current;
      if (!latest || latest.placeId !== item.id) return;
      const playing = latest.songs[latest.index];
      const songs = [...latest.songs.slice(0, latest.index + 1), ...page.songs.filter((song) => song.videoId !== playing?.videoId)];
      const next = { ...latest, songs, continuation: page.continuation || '' };
      airRef.current = next;
      setAir(next);
      const upcoming = songs[latest.index + 1];
      if (upcoming) engine.current.prime(api.streamUrl(upcoming.videoId));
      setAirNote('');
    } catch (error) {
      setAirNote(error instanceof Error ? error.message : 'Could not follow the new songs.');
    }
  }

  function commitForge() {
    if (!forge || !forge.name.trim()) return;
    const name = forge.name.trim();
    const songs = forgeOwn;
    const mute = forge.mute || [];
    if (forge.mode === 'edit' && forge.placeId) {
      const placeId = forge.placeId;
      const current = places.find((item) => item.id === placeId);
      setMapSave((save) => {
        const row = { id: placeId, name, style: forge.style, icon: forge.icon, x: current?.x ?? forge.x, y: current?.y ?? forge.y, pinned: current?.pinned ?? true, songs, mute, heat: current?.heat || 0 };
        const exists = save.places.some((item) => item.id === placeId);
        return { ...save, places: exists ? save.places.map((item) => (item.id === placeId ? { ...item, ...row } : item)) : [...save.places, row] };
      });
      if (current) void followSeeds({ ...current, name, songs, mute });
    } else {
      const id = `place-${Date.now().toString(36)}`;
      const spot = nearSimilar(places, forge.style, { x: forge.x, y: forge.y });
      setMapSave((save) => ({ ...save, places: [...save.places, { id, name, style: forge.style, icon: forge.icon, x: spot.x, y: spot.y, pinned: false, songs, mute, heat: 0.25 }] }));
      setCursor((current) => ({ ...current, place: places.length, zone: 'map', sub: 0, nav: 0 }));
    }
    setForge(null);
    sound('confirm');
  }

  function rejectPlace() {
    const current = bagRef.current.talk;
    if (current?.step !== 'place-offer') return;
    const memory = dismiss(tasteRef.current, current.artists, current.name);
    tasteRef.current = memory;
    setTaste(memory);
    setTalk(null);
    bagRef.current = { ...bagRef.current, talk: null };
    sound('cancel');
  }

  tuneRef.current = (index) => { void tunePlace(index); };
  stepRef.current = (dir) => { void stepAir(dir); };
  rateRef.current = (kind) => { void rateAir(kind); };
  acceptRef.current = acceptPlace;
  rejectRef.current = rejectPlace;

  async function openHit(hit: { title: string; artists: string; url?: string; local?: Track; track?: Track }) {
    const local = hit.local || hit.track;
    if (local) {
      airRef.current = null;
      setAir(null);
      await playTrack(local, [local], 0);
      return;
    }
    if (!api) return;
    try {
      setAirNote('Finding a stream…');
      const song = await api.resolve({ title: hit.title, artists: hit.artists });
      const page = await api.radio({
        videoId: song.videoId,
        seeds: [{ title: hit.title, artists: hit.artists }],
        avoid: decide(tasteRef.current, [], []).avoid,
      }).catch(() => ({ songs: [] as AirSong[], continuation: '' }));
      const songs = [song, ...page.songs.filter((item) => item.videoId !== song.videoId)];
      await playAir({ placeId: '', placeName: hit.artists, songs, index: 0, continuation: page.continuation || '' });
    } catch (error) {
      setAirNote(error instanceof Error ? error.message : 'Could not stream that song.');
    }
  }

  function placeMenu(clientX: number, clientY: number, wide: boolean) {
    const width = wide ? 480 : 240;
    return {
      x: Math.max(8, Math.min(clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(clientY, window.innerHeight - 300)),
    };
  }

  function openMenu(event: { preventDefault: () => void; clientX: number; clientY: number }, song: { title: string; artists: string; url?: string; track?: Track; fromPlaylist?: string }) {
    event.preventDefault();
    setMenu({
      kind: 'song',
      ...placeMenu(event.clientX, event.clientY, true),
      title: song.title,
      artists: song.artists,
      url: song.url,
      track: song.track || tracks.find((track) => track.id === savedId(song.title, song.artists)),
      fromPlaylist: song.fromPlaylist,
      sub: false,
    });
  }

  function openPlaylistMenu(event: { preventDefault: () => void; clientX: number; clientY: number }, item: Playlist) {
    event.preventDefault();
    setMenu({
      kind: 'playlist',
      ...placeMenu(event.clientX, event.clientY, false),
      title: item.name,
      playlistId: item.id,
    });
  }

  async function favoriteMenu() {
    if (!menu || menu.kind !== 'song') return;
    const chosen = menu;
    setMenu(null);
    try {
      const track = await ensureLocal(chosen);
      setFavorites((ids) => (ids.includes(track.id) ? ids.filter((id) => id !== track.id) : [...ids, track.id]));
      setNote(favorites.includes(track.id) ? `Removed ${track.title} from favorites.` : `Favorited ${track.title}.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not update favorites.');
    }
  }

  async function playlistMenu(playlistId: string) {
    if (!menu || menu.kind !== 'song') return;
    const chosen = menu;
    const name = playlists.find((item) => item.id === playlistId)?.name || 'playlist';
    const local = chosen.track;
    setMenu(null);
    if (local && playlists.some((item) => item.id === playlistId && item.trackIds.includes(local.id))) {
      setPlaylists((lists) => lists.map((list) => (list.id === playlistId ? { ...list, trackIds: list.trackIds.filter((id) => id !== local.id) } : list)));
      showToast(`Removed ${local.title} from ${name}.`);
      return;
    }
    if (!local) showToast(`Downloading ${chosen.title} for ${name}…`);
    try {
      const track = await ensureLocal(chosen);
      setPlaylists((lists) => lists.map((list) => (list.id === playlistId && !list.trackIds.includes(track.id) ? { ...list, trackIds: [...list.trackIds, track.id] } : list)));
      showToast(local ? `Added ${track.title} to ${name}.` : `${track.title} was downloaded to ${name}.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not add that song.');
    }
  }

  function removeMenu() {
    if (!menu || menu.kind !== 'song' || !menu.fromPlaylist || !menu.track) return;
    const playlistId = menu.fromPlaylist;
    const trackId = menu.track.id;
    setMenu(null);
    setPlaylists((lists) => lists.map((list) => (
      list.id === playlistId ? { ...list, trackIds: list.trackIds.filter((id) => id !== trackId) } : list
    )));
    showToast(`Removed ${menu.title} from this playlist.`);
    sound('cancel');
  }

  function orderTracks(from: number, to: number) {
    if (!playlist || from === to || from < 0 || to < 0) return;
    const visible = playlist.trackIds.filter((id) => tracks.some((track) => track.id === id));
    if (to >= visible.length) return;
    const order = visible.slice();
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    const present = new Set(visible);
    setPlaylists((lists) => lists.map((item) => {
      if (item.id !== playlist.id) return item;
      let seen = 0;
      return {
        ...item,
        trackIds: item.trackIds.map((id) => (present.has(id) ? order[seen++] : id)),
      };
    }));
    setCursor((current) => ({ ...current, zone: 'pl-tracks', track: to }));
    sound('move');
  }

  function moveTrack(trackId: string, dir: -1 | 1) {
    if (!playlist) return;
    const visible = playlist.trackIds.filter((id) => tracks.some((track) => track.id === id));
    const index = visible.indexOf(trackId);
    orderTracks(index, index + dir);
  }

  function rowPointerDown(event: ReactPointerEvent<HTMLButtonElement>, track: Track, index: number) {
    if (event.button !== 0) return;
    skipClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    rowDrag.current = { id: track.id, from: index, pointer: event.pointerId, origin: event.clientY, over: index, moved: false };
  }

  function rowPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = rowDrag.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    const dy = event.clientY - drag.origin;
    if (!drag.moved && Math.abs(dy) < 8) return;
    drag.moved = true;
    const row = event.currentTarget.parentElement;
    const list = row?.parentElement;
    if (!row || !list) return;
    row.classList.add('dragging');
    row.style.transform = `translateY(${dy}px)`;
    const slot = Math.max(0, Math.min(list.querySelectorAll('.pl-line').length - 1, Math.floor((event.clientY - list.getBoundingClientRect().top) / 56)));
    drag.over = slot;
    list.querySelectorAll('.pl-line').forEach((item, itemIndex) => item.classList.toggle('drop-before', itemIndex === slot && itemIndex !== drag.from));
  }

  function rowPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = rowDrag.current;
    rowDrag.current = null;
    const row = event.currentTarget.parentElement;
    const list = row?.parentElement;
    row?.classList.remove('dragging');
    if (row) row.style.transform = '';
    list?.querySelectorAll('.drop-before').forEach((item) => item.classList.remove('drop-before'));
    if (!drag?.moved) return;
    skipClick.current = true;
    orderTracks(drag.from, drag.over);
  }

  function orderPlaylists(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= shelf.length || to >= shelf.length) return;
    const nextShelf = shelf.slice();
    const [moved] = nextShelf.splice(from, 1);
    nextShelf.splice(to, 0, moved);
    const jungle = settings.scheme === 'jungle';
    const queue = nextShelf.slice();
    const order = playlists.map((item) => ((item.edition === 'jungle') === jungle ? queue.shift() || item : item));
    setPlaylists(order);
    setCursor((current) => ({ ...current, pl: to }));
    sound('move');
  }

  function slideDown(event: ReactPointerEvent<HTMLElement>, index: number) {
    if (event.button !== 0) return;
    skipClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    slideDrag.current = { from: index, pointer: event.pointerId, origin: event.clientY, over: index, moved: false };
  }

  function slideMove(event: ReactPointerEvent<HTMLElement>) {
    const drag = slideDrag.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    const dy = event.clientY - drag.origin;
    if (!drag.moved && Math.abs(dy) < 8) return;
    drag.moved = true;
    const item = event.currentTarget;
    item.classList.add('dragging');
    item.style.transform = `translateY(${dy}px)`;
    const others = [...(item.parentElement?.querySelectorAll<HTMLElement>('[data-slide]') ?? [])];
    drag.over = others.filter((other, index) => {
      if (index === drag.from) return false;
      const box = other.getBoundingClientRect();
      return event.clientY > box.top + box.height / 2;
    }).length;
    others.forEach((other, index) => {
      other.classList.toggle('drop-before', drag.over < drag.from && index === drag.over);
      other.classList.toggle('drop-after', drag.over > drag.from && index === drag.over);
    });
  }

  function slideUp(event: ReactPointerEvent<HTMLElement>, commit = true) {
    const drag = slideDrag.current;
    slideDrag.current = null;
    const item = event.currentTarget;
    item.classList.remove('dragging');
    item.style.transform = '';
    item.parentElement?.querySelectorAll('.drop-before, .drop-after').forEach((other) => other.classList.remove('drop-before', 'drop-after'));
    if (!drag?.moved || !commit) return;
    skipClick.current = true;
    orderPlaylists(drag.from, drag.over);
  }

  async function uploadCover(item: Playlist) {
    if (!api) return;
    try {
      const picked = await api.pickCover(item.id);
      if (!picked) return;
      setPlaylists((lists) => lists.map((list) => (list.id === item.id ? { ...list, cover: picked.cover, coverExt: picked.ext } : list)));
      setCoverTick(Date.now());
      setCoverBroken(false);
      setNote('Playlist icon set.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not set that icon.');
    }
  }

  function playRandomPlaylist(list: Playlist, startId?: string) {
    const rows = list.trackIds.map((id) => tracks.find((track) => track.id === id)).filter((track): track is Track => Boolean(track));
    if (!rows.length) {
      setNote('That playlist has no songs yet.');
      return;
    }
    setGame(null);
    const start = startId ? rows.find((track) => track.id === startId) : undefined;
    const pool = shuffle(start ? rows.filter((track) => track.id !== start.id) : rows.slice());
    const order = start ? [start, ...pool] : pool;
    const index = shelf.findIndex((item) => item.id === list.id);
    if (index >= 0) setCursor((current) => ({ ...current, nav: PAGES.indexOf('playlists'), zone: 'pl-tracks', pl: index, track: 0 }));
    void playTrack(order[0], order, 0);
    sound('confirm');
  }

  function shufflePlaylist() {
    if (playlist) playRandomPlaylist(playlist);
  }

  function confirmDelete() {
    if (talk?.step !== 'delete') return;
    const id = talk.playlistId;
    const index = shelf.findIndex((item) => item.id === id);
    const nextCount = Math.max(0, shelf.length - 1);
    setPlaylists((lists) => lists.filter((item) => item.id !== id));
    setCursor((current) => {
      let pl = current.pl;
      if (index >= 0 && index < pl) pl -= 1;
      if (index >= 0 && current.pl === index) pl = Math.max(0, Math.min(index, nextCount));
      return { ...current, pl: Math.max(0, Math.min(pl, Math.max(0, nextCount))), zone: 'pl' };
    });
    setTalk(null);
    sound('confirm');
  }

  function finishName() {
    if (talk?.step !== 'create-name') return;
    const name = talk.value.trim();
    if (!name) return;
    const id = `pl-${Date.now()}`;
    const font = talk.font;
    const edition = settings.scheme === 'jungle' ? 'jungle' as const : undefined;
    setPlaylists((lists) => [...lists, { id, name, trackIds: [], font, ...(edition ? { edition } : {}) }]);
    setCursor((current) => ({ ...current, nav: PAGES.indexOf('playlists'), zone: 'pl-tracks', pl: shelf.length, track: 0 }));
    setTalk({ step: 'add', playlistId: id, picked: [], pane: 'menu' });
    sound('confirm');
  }

  function togglePick(id: string) {
    setTalk((current) => {
      if (!current || current.step !== 'add') return current;
      const picked = current.picked.includes(id) ? current.picked.filter((item) => item !== id) : [...current.picked, id];
      return { ...current, picked };
    });
  }

  function validateAdd() {
    if (talk?.step !== 'add') return;
    const chosen = talk.picked;
    const id = talk.playlistId;
    setPlaylists((lists) => lists.map((list) => {
      if (list.id !== id) return list;
      const kept = list.trackIds.filter((trackId) => chosen.includes(trackId));
      const extra = chosen.filter((trackId) => !kept.includes(trackId));
      return { ...list, trackIds: [...kept, ...extra] };
    }));
    setTalk(null);
    setNote('Playlist updated.');
    sound('confirm');
  }

  function openAdd(list: Playlist) {
    setTalk({ step: 'add', playlistId: list.id, picked: [...list.trackIds], pane: 'menu' });
  }

  function rateJungle(kind: 'like' | 'dislike', song: { videoId: string; title: string; artists: string }) {
    const memory = observe(tasteRef.current, { kind, song, home: '', company: [] });
    tasteRef.current = memory;
    setTaste(memory);
    sound(kind === 'like' ? 'confirm' : 'cancel');
  }

  useEffect(() => {
    if (!api || settings.scheme !== 'jungle') return;
    for (const url of SET_FILMS) void api.jungleFilm(url).catch(() => undefined);
  }, [api, settings.scheme]);

  useEffect(() => {
    if (cursor.pl <= shelf.length) return;
    setCursor((current) => (current.pl <= shelf.length ? current : { ...current, pl: 0, track: 0 }));
  }, [cursor.pl, shelf.length]);

  useEffect(() => {
    if (settings.scheme !== 'jungle') {
      setJungleLive(false);
      setGame(null);
    } else if (pageOf(cursor) === 'releases') setJungleLive(true);
  }, [settings.scheme, cursor]);

  if (!api) return <main className="stage-scroll"><h1 className="page-title">SCROWPLAY</h1><p>Open it from the terminal with scrowplay.</p></main>;

  const page = pageOf(cursor);
  const adding = talk?.step === 'add' && playlist && talk.playlistId === playlist.id ? talk : null;
  const addTracks = adding?.pane === 'downloads'
    ? downloads
    : adding?.pane === 'artist'
      ? artistGroups.find(([name]) => name === adding.key)?.[1] || []
      : adding?.pane === 'album'
        ? albumGroups.find(([name]) => name === adding.key)?.[1] || []
        : [];
  const pin = cursor.zone === 'artists' && artist
    ? { x: artist.x, y: artist.y }
    : { x: place?.x ?? 50, y: place?.y ?? 50 };
  const street = (a: string, b: string, strong = false) => {
    const from = board.find((item) => item.id === a);
    const to = board.find((item) => item.id === b);
    if (!from || !to) return null;
    const mx = (from.x + to.x) / 2;
    const d = `M ${from.x} ${from.y} L ${mx} ${from.y} L ${mx} ${to.y} L ${to.x} ${to.y}`;
    return (
      <g key={`${a}-${b}`} className={strong ? 'route main' : 'route'}>
        <path className="hit" d={d} />
        <path className="edge" d={d} />
        <path className="core" d={d} />
      </g>
    );
  };

  return (
    <div className={`${bump % 2 ? 'shell bump' : 'shell'}${settings.wave ? ' wave' : ''}${look === 'trinity' || settings.scheme === 'jungle' ? ' sided' : ''}`}>
      <aside className="nav">
        <button type="button" className={settings.logo === 'word' ? 'brand' : 'brand logo'} aria-label="Scrowplay" onClick={() => setSettings((current) => ({ ...current, logo: current.logo === 'mark' ? 'word' : 'mark' }))}>
          {settings.logo === 'word' ? <>SCROW<span>PLAY</span></> : look === 'jungle' ? <JungleMark /> : <img className={look === 'trinity' ? 'edition' : undefined} src={SCHEME_MARK[look] || mark} alt="" />}
        </button>
        <div className="nav-list">
          <i className="nav-mark" style={{ ['--i' as string]: game ? 4 : (settings.scheme === 'jungle' && cursor.nav >= 4 ? cursor.nav + 1 : cursor.nav) }} />
          {PAGES.map((item, index) => (
            <span key={item} className="nav-slot">
              <button className={!game && index === cursor.nav ? 'nav-btn on' : 'nav-btn'} onClick={() => { setGame(null); setCursor({ ...cursor, nav: index, zone: 'nav' }); setWipe((value) => value + 1); }}>
                {item === 'taste' ? 'TASTE' : item === 'albums' ? 'ALBUMS' : item === 'playlists' ? 'PLAYLISTS' : item === 'releases' ? (settings.scheme === 'jungle' ? 'JUNGLE' : 'NEW RELEASES') : item === 'downloads' ? 'DOWNLOADS' : 'SETTINGS'}
              </button>
              {settings.scheme === 'jungle' && item === 'releases' && (
                <button className={game ? 'nav-btn on' : 'nav-btn'} onClick={() => { setGame('list'); setWipe((value) => value + 1); }}>SETS</button>
              )}
            </span>
          ))}
        </div>
      </aside>
      <main className="stage">
        {wipe > 0 && <i className="wipe" key={wipe} onAnimationEnd={() => setWipe(0)} />}
        {page === 'taste' && cursor.sub === 0 && (
          <div className={settings.scheme === 'jungle' ? 'map jungle' : 'map'} ref={mapRef} onPointerDown={startPan} onContextMenu={(event) => {
            if (settings.scheme === 'jungle') {
              event.preventDefault();
              return;
            }
            const target = event.target as HTMLElement;
            if (target.closest('.panel, .map-search, .forge, input, a')) return;
            event.preventDefault();
            const hit = target.closest('.district') as HTMLElement | null;
            if (hit?.dataset.id) {
              const item = places.find((place) => place.id === hit.dataset.id);
              if (!item) return;
              editPlace(item);
              return;
            }
            const spot = pointFromClient(event.clientX, event.clientY);
            setForge({ mode: 'create', name: '', style: 'drain', icon: 'rave', x: spot.x, y: spot.y });
          }}>
            <div className={traveling ? 'map-world travel' : 'map-world'} style={{ width: `${240 * (cam.zoom || 1)}%`, height: `${170 * (cam.zoom || 1)}%`, transform: `translate(${cam.x}px, ${cam.y}px)` }} onTransitionEnd={() => setTraveling(false)}>
            <svg className="city" viewBox={`0 0 ${WORLD_X} ${WORLD_Y}`} preserveAspectRatio="none">
              {CITY_BLOCKS.map((block) => {
                const nearest = board.reduce<{ distance: number; item: Place | undefined }>((best, item) => {
                  const distance = Math.hypot(item.x - block.x, item.y - block.y);
                  return distance < best.distance ? { distance, item } : best;
                }, { distance: 999, item: board[0] });
                const color = nearest.item ? PLACE_COLOR[nearest.item.style] : '#222';
                return <rect key={block.id} x={block.x} y={block.y} width={block.w} height={block.h} fill={color} opacity={0.08 + (nearest.item?.heat || 0) * 0.28} />;
              })}
              {board.map((item) => (
                <g key={`${item.id}-halo`} transform={`translate(${item.x} ${item.y})`} opacity={0.35 + (item.heat || 0) * 0.5}>
                  <circle r={12 + (item.heat || 0) * 10} fill={PLACE_COLOR[item.style]} opacity={0.18} />
                  {item.style === 'drain' && <path d="M-10 4h20M-8 8h14" stroke={PLACE_COLOR.drain} strokeWidth="0.8" />}
                  {item.style === 'trap' && <path d="M0 -8 7 0 0 8 -7 0Z" fill="none" stroke={PLACE_COLOR.trap} strokeWidth="0.8" />}
                  {item.style === 'glyph' && <path d="M0 -9 8 7H-8Z" fill="none" stroke={PLACE_COLOR.glyph} strokeWidth="0.8" />}
                  {item.style === 'bunker' && <path d="M-8 2h16M-6 6h12" stroke={PLACE_COLOR.bunker} strokeWidth="1" />}
                  {item.style === 'garden' && <circle r="6" fill="none" stroke={PLACE_COLOR.garden} strokeWidth="0.8" />}
                </g>
              ))}
            </svg>
            <svg className="streets" viewBox={`0 0 ${WORLD_X} ${WORLD_Y}`} preserveAspectRatio="none">
              {street('drain', 'garden', true)}
              {street('garden', 'chambre', true)}
              {street('drain', 'trap')}
              {street('trap', 'bunker')}
              {street('chambre', 'bunker')}
              {board.filter((item) => !['drain', 'trap', 'garden', 'chambre', 'bunker'].includes(item.id)).map((item) => {
                const near = board.filter((other) => other.id !== item.id).sort((a, b) => Math.hypot(a.x - item.x, a.y - item.y) - Math.hypot(b.x - item.x, b.y - item.y))[0];
                return near ? street(near.id, item.id) : null;
              })}
            </svg>
            <i className="map-pin" style={{ left: `${(pin.x / WORLD_X) * 100}%`, top: `${(pin.y / WORLD_Y) * 100}%` }} />
            {board.map((item, index) => (
              <button
                key={item.id}
                data-id={item.id}
                className={`district ${item.style} ${cursor.zone !== 'artists' && index === cursor.place ? 'on' : ''}`}
                style={{ left: `${(item.x / WORLD_X) * 100}%`, top: `${(item.y / WORLD_Y) * 100}%`, ['--heat' as string]: String(item.heat || 0) }}
                onClick={() => { suppressClick.current = false; }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  engine.current.unlock();
                  drag(event, (x, y) => pinPlace(item, x, y), () => { void tunePlace(index); });
                }}
              >
                <Building name={item.icon} />
                {item.name.includes('百合寿') ? (
                  <div className="sign"><div className="jp">百合寿</div><div className="en">GARDEN</div></div>
                ) : item.name === 'HNDRXX TRAP HOUSE' ? (
                  <div className="sign">HNDRXX<br />TRAP HOUSE</div>
                ) : item.name === 'SOUNDTRACK BUNKER' ? (
                  <div className="sign">SOUNDTRACK<br />BUNKER</div>
                ) : (
                  <div className="sign">{item.name}</div>
                )}
              </button>
            ))}
            </div>
            <form className="map-search" onSubmit={(event) => { event.preventDefault(); void runSearch(tasteQuery, setTasteHits); }}>
              <input value={tasteQuery} placeholder="Search music" onChange={(event) => setTasteQuery(event.target.value)} />
            </form>
            {tasteHits.length > 0 && cursor.zone !== 'tracks' && (
              <aside className="panel">
                <p className="kicker">Music first</p>
                <HitRows hits={tasteHits} mark={(hit) => fileState(hit.title, hit.artists, Boolean(hit.local))} onOpen={(hit) => void openHit(hit)} onMenu={(event, hit) => openMenu(event, { title: hit.title, artists: hit.artists, url: hit.url, track: hit.local })} />
              </aside>
            )}
            {cursor.zone === 'tracks' && (
              <aside className="panel">
                {air && air.placeId === place?.id && airSong && (
                  <>
                    <p className="kicker">On air</p>
                    <div className="air-title"><h2>{airSong.title}</h2><FileMark {...fileState(airSong.title, airSong.artists)} /></div>
                    <p className="hint">{airSong.artists}</p>
                    <div className="air-actions">
                      <button className={loved ? 'heart on' : 'heart'} onClick={() => void rateAir('like')} aria-label="Like"><Glyph d={ICONS.heart} /></button>
                      <button className="heart" onClick={() => void rateAir('dislike')} aria-label="Dislike"><Glyph d={ICONS.cross} /></button>
                    </div>
                    {air.songs.slice(air.index + 1, air.index + 4).map((song) => (
                      <p className="hint air-next" key={song.videoId}>{song.title}<FileMark {...fileState(song.title, song.artists)} /> — {song.artists}</p>
                    ))}
                  </>
                )}
                {airNote && <p className="hint">{airNote}</p>}
                <p className="kicker">{air?.placeId === place?.id ? 'Base' : cursor.trackMode === 'artist' ? artist?.name : place?.name}</p>
                {place && (
                  <div className="staples">
                    {place.songs?.length ? (
                      <>
                        <p className="kicker">Staples</p>
                        {place.songs.map((song) => <p className="hint" key={song.id}>{song.title ? `${song.title} — ${song.artists}` : `${song.artists} · artist`}</p>)}
                      </>
                    ) : isMadePlace(place.id) && !folderTracks.length ? <p className="hint">This place still needs its songs.</p> : null}
                    <button type="button" className="recharge" onClick={() => editPlace(place)} hidden={isJungleStation(place.id)}>Edit songs</button>
                  </div>
                )}
                <TrackRows tracks={detailTracks} index={cursor.track} mark={(track) => fileState(track.title, track.artists.join(', '), true)} onPick={(track, index) => { setCursor({ ...cursor, track: index }); void playTrack(track, detailTracks, index); }} onMenu={(event, track) => openMenu(event, { title: track.title, artists: track.artists.join(', '), track })} />
              </aside>
            )}
            {tasteHits.length === 0 && cursor.zone !== 'tracks' && (
              <aside className="panel">
                <p className="kicker">{lastfm?.username ? `${lastfm.username} · Last.fm` : 'Last.fm'}</p>
                <h2>MOST PLAYED</h2>
                {fmNote && <p className="hint">{fmNote}</p>}
                {!fm && lastfm?.apiKey && (
                  <div className="fm-picks">
                    <button className="on" onClick={() => { void runLink(2); setFmNote('Approve Scrowplay in the browser, then confirm.'); }}>Connect</button>
                    {lastfm.token && <button onClick={() => void runLink(3)}>Confirm</button>}
                  </div>
                )}
                {fm && (
                  <>
                    <FmSongs tracks={fm.tracks} onOpen={playFm} onMenu={menuFm} mark={(song) => fileState(song.title, song.artists)} />
                    <p className="kicker">Top artists</p>
                    <div className="fm-picks">
                      {fm.artists.map((item) => (
                        <button key={item.name} className={item.name === (fmArtist || fm.artists[0]?.name) ? 'on' : ''} onClick={() => setFmArtist(item.name)}>{item.name}</button>
                      ))}
                    </div>
                    {fm.catalog.filter((entry) => entry.artist === (fmArtist || fm.artists[0]?.name)).map((entry) => (
                      <div key={entry.artist}>
                        <p className="hint">{plays(entry.playcount)}</p>
                        <FmSongs tracks={entry.tracks} onOpen={playFm} onMenu={menuFm} mark={(song) => fileState(song.title, song.artists)} />
                        {entry.albums.map((album) => (
                          <FmAlbumBlock key={`${album.artist}-${album.name}`} album={album} loved={albumLoved(album.tracks)} onHeart={() => void heartAlbum(album)} onOpen={playFm} onMenu={menuFm} onExpand={() => void openFmAlbum(album)} mark={(song) => fileState(song.title, song.artists)} />
                        ))}
                      </div>
                    ))}
                  </>
                )}
              </aside>
            )}
            {forge && (
              <form className="forge" onSubmit={(event) => { event.preventDefault(); commitForge(); }} onClick={(event) => event.stopPropagation()} onContextMenu={(event) => event.stopPropagation()}>
                <p className="kicker">{forge.mode === 'edit' ? 'Edit place' : 'Found a place'}</p>
                <input autoFocus value={forge.name} placeholder="Name" onChange={(event) => setForge({ ...forge, name: event.target.value })} />
                <div className="looks">
                  {LOOKS.map((look) => (
                    <button type="button" key={look.style} className={forge.style === look.style ? 'on' : ''} onClick={() => setForge({ ...forge, style: look.style, icon: look.icon })}>
                      <Building name={look.icon} />
                      <span>{look.label}</span>
                    </button>
                  ))}
                </div>
                <p className="kicker">Songs & artists · {forgeSeeds.length}</p>
                <div className="seed-list">
                  {forgeSeeds.map((seed) => (
                    <div className="seed" key={seed.key}>
                      <span>{seed.title || seed.artists}<small>{seed.title ? seed.artists : 'Artist · their songs and similar artists'}</small></span>
                      <button type="button" aria-label={`Remove ${seed.title || seed.artists}`} onClick={() => dropSeed(seed)}><Glyph d={ICONS.cross} /></button>
                    </div>
                  ))}
                  {forgeSeeds.length === 0 && <p className="hint">Add a song or an artist to give this place its sound.</p>}
                </div>
                <div className="seed-add">
                  <input
                    value={forge.query || ''}
                    placeholder="Add a song or an artist"
                    onChange={(event) => setForge({ ...forge, query: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      event.preventDefault();
                      void findSeeds();
                    }}
                  />
                  <button type="button" onClick={() => void findSeeds()}>Search</button>
                </div>
                {forge.busy && <p className="hint">Searching…</p>}
                {(forge.artists?.length || forge.hits?.length) ? (
                  <div className="seed-hits">
                    {(forge.artists || []).map((name) => (
                      <button type="button" key={`artist-${name}`} className="seed-hit artist" disabled={forgeOwn.some((song) => song.id === seedId('', name))} onClick={() => addSeed('', name)}>
                        + {name}<small>Artist · their songs and similar artists</small>
                      </button>
                    ))}
                    {(forge.hits || []).map((hit) => (
                      <button type="button" key={`${hit.title}|${hit.artists}`} className="seed-hit" disabled={forgeOwn.some((song) => song.id === seedId(hit.title, hit.artists))} onClick={() => addSeed(hit.title, hit.artists)}>
                        + {hit.title}<small>{hit.artists}</small>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="forge-actions">
                  <button type="submit">{forge.mode === 'edit' ? 'Save' : 'Create'}</button>
                  <button type="button" onClick={() => setForge(null)}>Cancel</button>
                </div>
              </form>
            )}
          </div>
        )}
        {page === 'taste' && cursor.sub !== 0 && (
          <div className="stage-scroll">
            <div className="subnav">
              {['MAP', 'CALENDAR'].map((label, index) => (
                <button key={label} className={cursor.sub === index ? 'on' : ''} onClick={() => setCursor({ ...cursor, sub: index, zone: index === 0 ? 'map' : 'grid' })}><span>{label}</span></button>
              ))}
            </div>
            {cursor.sub === 1 && (
              <div className="calendar">
                <div>
                  <p className="kicker">{calendar.year}</p>
                  <h1 className="page-title">{new Date(calendar.year, calendar.month, 1).toLocaleString(undefined, { month: 'long' }).toUpperCase()}</h1>
                  <div className="scope">
                    {['DAY', 'MONTH', 'YEAR'].map((label, index) => <button key={label} className={cursor.scope === index ? 'on' : ''} onClick={() => setCursor({ ...cursor, scope: index, zone: 'scope' })}><span>{label}</span></button>)}
                  </div>
                  <div className="grid">
                    {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((label, index) => <div key={`${label}${index}`} className="dow">{label}</div>)}
                    <i className="cal-cursor" style={{ transform: `translate(${(calendar.first + cursor.day - 1) % 7 * 100}%, ${Math.floor((calendar.first + cursor.day - 1) / 7) * 64 + 64}px)` }} />
                    {Array.from({ length: calendar.first }, (_, index) => <div key={`e${index}`} className="cell" />)}
                    {Array.from({ length: calendar.count }, (_, index) => {
                      const day = index + 1;
                      return <button key={day} className={`cell ${day === cursor.day ? 'on' : ''} ${calendar.days.has(day) ? 'played' : ''}`} onClick={() => setCursor({ ...cursor, zone: 'grid', day })}>{day}</button>;
                    })}
                  </div>
                </div>
                <div className="rank">
                  <h3>{cursor.scope === 2 ? calendar.year : cursor.scope === 1 ? 'THIS MONTH' : cursor.day}</h3>
                  <p className="kicker">Top played</p>
                  <TrackRows tracks={calendar.list.map((row) => row.track)} index={cursor.rank} counts={calendar.list.map((row) => row.count)} mark={(track) => fileState(track.title, track.artists.join(', '), true)} onPick={(track, index) => { setCursor({ ...cursor, zone: 'rank', rank: index }); void playTrack(track, calendar.list.map((row) => row.track), index); }} />
                </div>
              </div>
            )}
          </div>
        )}
        {page === 'taste' && cursor.sub === 0 && (
          <div className="subnav" style={{ position: 'absolute', left: 18, top: 8, zIndex: 3 }}>
            {['MAP', 'CALENDAR'].map((label, index) => (
              <button key={label} className={index === 0 ? 'on' : ''} onClick={() => setCursor({ ...cursor, sub: index, zone: index === 0 ? 'map' : 'grid' })}><span>{label}</span></button>
            ))}
          </div>
        )}
        {jungleLive && api && (
          <JungleDeck
            api={api}
            engine={engine}
            playlists={shelf}
            setPlaylists={setPlaylists}
            setTracks={setTracks}
            setNote={setNote}
            bindNext={bindJungle}
            onNow={setJungleNow}
            tasteRef={tasteRef}
            onRate={rateJungle}
            hidden={page !== 'releases' || game !== null}
          />
        )}
        {game && settings.scheme === 'jungle' && page !== 'playlists' && (
          <Games
            screen={game}
            api={api}
            playlists={shelf.map((item) => ({ id: item.id, name: item.name }))}
            level={game && game !== 'list' ? setLevels[game] : 1}
            onLevel={(value) => {
              if (!game || game === 'list') return;
              const id = game;
              setSetLevels((current) => ({ ...current, [id]: value }));
            }}
            onOpen={(id) => { engine.current.active.pause(); setGame(id); }}
            onAdd={async (song, playlistId) => {
              const name = shelf.find((item) => item.id === playlistId)?.name || 'playlist';
              showToast(`Cutting ${song.title} for ${name}…`);
              const saved = await api.jungleClip(song);
              setTracks(saved.tracks);
              setPlaylists((lists) => lists.map((list) => (list.id === playlistId && !list.trackIds.includes(saved.trackId) ? { ...list, trackIds: [...list.trackIds, saved.trackId] } : list)));
              showToast(`${song.title} was added to ${name}.`);
            }}
          />
        )}
        {!game && page !== 'taste' && !(page === 'releases' && settings.scheme === 'jungle') && (
          <div className={talk ? 'stage-scroll room' : 'stage-scroll'}>
            {page === 'albums' && (
              <div>
                <div className="page-head">
                  <h1 className="page-title">ALBUMS</h1>
                  <button type="button" className="recharge" onClick={() => setRoll((value) => value + 1)}>Recharge</button>
                </div>
                <p className="hint">A new draw of your most played albums each time you recharge or reopen the app. Search stays underneath.</p>
                {playedNote && <p className="note">{playedNote}</p>}
                {played.map((album) => (
                  <FmAlbumBlock key={`${album.artist}-${album.name}`} album={album} loved={albumLoved(album.tracks)} onHeart={() => void heartAlbum(album)} onOpen={playFm} onMenu={menuFm} onExpand={() => void openFmAlbum(album)} mark={(song) => fileState(song.title, song.artists)} />
                ))}
                {localAlbums.map((album) => (
                  <section key={album.key} className="release">
                    <Art track={album.tracks[0]} className="thumb" />
                    <div>
                      <div className="release-head"><strong>{album.name}</strong></div>
                      <p className="hint">{album.artist}</p>
                      <div className="rows">
                        {album.tracks.map((track) => (
                          <button key={track.id} className="row" onClick={() => void playTrack(track, album.tracks, album.tracks.indexOf(track))} onContextMenu={(event) => openMenu(event, { title: track.title, artists: track.artists.join(', '), track })}>
                            <Art track={track} className="thumb" />
                            <TrackTitle title={track.title} detail={track.artists.join(', ')} mark={fileState(track.title, track.artists.join(', '), true)} />
                            <em>{clock(track.duration)}</em>
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                ))}
                <form className="search-bar" onSubmit={(event) => { event.preventDefault(); void runSearch(albumQuery, setAlbumHits); }}>
                  <input value={albumQuery} placeholder="Artist, song, album" onChange={(event) => setAlbumQuery(event.target.value)} onFocus={() => setCursor({ ...cursor, zone: 'roster' })} />
                  <button type="submit">Search</button>
                </form>
                {searchNote && <p className="note">{searchNote}</p>}
                <div className="rows">
                  <i className="row-mark" style={{ ['--i' as string]: cursor.roster }} />
                  {albumHits.map((hit, index) => (
                    <button key={`${hit.source}-${hit.id}`} className={cursor.zone === 'roster' && index === cursor.roster ? 'row on' : 'row'} onClick={() => { setCursor({ ...cursor, zone: 'roster', roster: index }); void openHit(hit); }} onContextMenu={(event) => openMenu(event, { title: hit.title, artists: hit.artists, url: hit.url, track: hit.local })}>
                      {hit.art ? <img className="thumb" alt="" src={hit.art} /> : <span className="thumb" />}
                      <TrackTitle title={hit.title} detail={`${hit.artists}${hit.album ? ` · ${hit.album}` : ''} · ${hit.source}`} mark={fileState(hit.title, hit.artists, Boolean(hit.local))} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {page === 'playlists' && (
              <div className="split">
                <div className="pl-index">
                  <p className="kicker">Playlists · drag to reorder</p>
                  <div className="rows">
                    <i className="row-mark" style={{ ['--i' as string]: cursor.pl }} />
                    {shelf.map((item, index) => (
                      <button
                        key={item.id}
                        data-slide
                        className={`row${cursor.pl === index ? ' on' : ''}${cursor.pl === index && cursor.zone === 'pl' && cursor.lifting ? ' lifting' : ''}`}
                        onPointerDown={(event) => slideDown(event, index)}
                        onPointerMove={slideMove}
                        onPointerUp={slideUp}
                        onPointerCancel={(event) => slideUp(event, false)}
                        onClick={() => {
                          if (skipClick.current) { skipClick.current = false; return; }
                          setTalk((current) => (current?.step === 'add' ? null : current));
                          setCursor({ ...cursor, zone: 'pl-tracks', pl: index, track: 0 });
                        }}
                        onContextMenu={(event) => openPlaylistMenu(event, item)}
                      >
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        <span className={item.name.toUpperCase().includes('DRAIN') ? 'drain-type' : ''} style={{ fontFamily: playlistFont(item.font) }}>{item.name}<small>{item.trackIds.length} files{(item.missing?.length || 0) > 0 ? ` · ${item.missing?.length} missing` : ''}</small></span>
                      </button>
                    ))}
                    <button className={cursor.pl === shelf.length ? 'row on' : 'row'} onClick={() => { setCursor({ ...cursor, zone: 'pl', pl: shelf.length }); setTalk({ step: 'create-ask' }); }}><span /><span>New playlist</span></button>
                  </div>
                </div>
                <div>
                  {playlist ? (
                    <>
                      <div className="pl-head">
                        <button className="pl-icon" onClick={() => void uploadCover(playlist)} aria-label="Upload a 700 by 700 playlist icon">
                          {playlist.cover && !coverBroken ? <img alt="" src={`${api.artUrl(playlist.cover, playlist.coverExt)}?v=${coverTick}`} onError={() => setCoverBroken(true)} /> : <Art track={face} className="face" />}
                        </button>
                        <button className="pl-shuffle" onClick={shufflePlaylist} aria-label="Play this playlist at random"><span>R<br />N<br />D</span></button>
                        <div className="pl-meta">
                          <p className="kicker">{playlistTracks.length} songs · right-click the title to rename or remove</p>
                          <h2 className="pl-name" style={{ fontFamily: playlistFont(playlist.font) }} onContextMenu={(event) => openPlaylistMenu(event, playlist)}>{playlist.name}</h2>
                          {settings.scheme === 'jungle' && <button type="button" className="jungle-play" onClick={() => playRandomPlaylist(playlist)}>PLAY</button>}
                          <button className="add-link" onClick={() => openAdd(playlist)}>Add songs</button>
                          <button className="add-link" onClick={() => setTalk({ step: 'font', playlistId: playlist.id, font: playlist.font || (settings.scheme === 'jungle' ? 'station' : 'saira') })}>Change font</button>
                        </div>
                      </div>
                      {adding && adding.pane !== 'menu' ? (
                        <div className="picker">
                          <p className="kicker">{adding.pane === 'downloads' ? 'Downloaded songs' : adding.pane === 'artists' ? 'Artists' : adding.pane === 'albums' ? 'Albums' : adding.key}</p>
                          {adding.pane === 'artists' && artistGroups.map(([name, rows]) => (
                            <button key={name} className="pick catalog" onClick={() => setTalk({ ...adding, pane: 'artist', key: name })}>
                              <span>{name}<small>{rows.length} songs · {rows.filter((track) => adding.picked.includes(track.id)).length} ticked</small></span>
                            </button>
                          ))}
                          {adding.pane === 'albums' && albumGroups.map(([name, rows]) => (
                            <button key={name} className="pick catalog" onClick={() => setTalk({ ...adding, pane: 'album', key: name })}>
                              <span>{name}<small>{rows.length} songs · {rows.filter((track) => adding.picked.includes(track.id)).length} ticked</small></span>
                            </button>
                          ))}
                          {adding.pane === 'artists' && artistGroups.length === 0 && <p className="hint">No artists in the library yet.</p>}
                          {adding.pane === 'albums' && albumGroups.length === 0 && <p className="hint">No albums in the library yet.</p>}
                          {(adding.pane === 'downloads' || adding.pane === 'artist' || adding.pane === 'album') && addTracks.length === 0 && <p className="hint">Nothing to tick here.</p>}
                          {(adding.pane === 'downloads' || adding.pane === 'artist' || adding.pane === 'album') && addTracks.map((track) => {
                            const on = adding.picked.includes(track.id);
                            return (
                              <button key={track.id} className="pick" onClick={() => togglePick(track.id)}>
                                <span className={on ? 'mark on' : 'mark'}><i /></span>
                                <Art track={track} className="thumb" />
                                <span>{track.title}<small>{track.artists.join(', ') || track.album}</small></span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="rows">
                          <i className="row-mark" style={{ ['--i' as string]: cursor.track }} />
                          {playlistTracks.map((track, index) => (
                            <div key={track.id} className={cursor.zone === 'pl-tracks' && cursor.track === index ? 'pl-line on' : 'pl-line'} onContextMenu={(event) => openMenu(event, { title: track.title, artists: track.artists.join(', '), track, fromPlaylist: playlist.id })}>
                              <button
                                className="pl-main"
                                onPointerDown={(event) => rowPointerDown(event, track, index)}
                                onPointerMove={rowPointerMove}
                                onPointerUp={rowPointerUp}
                                onClick={() => {
                                  if (skipClick.current) { skipClick.current = false; return; }
                                  setCursor({ ...cursor, zone: 'pl-tracks', track: index });
                                  void (settings.scheme === 'jungle' ? playRandomPlaylist(playlist, track.id) : playTrack(track, playlistTracks, index));
                                }}
                              >
                                <Art track={track} className="thumb" />
                                <TrackTitle title={track.title} detail={track.artists.join(', ')} mark={fileState(track.title, track.artists.join(', '), true)} />
                                <em>{clock(track.duration)}</em>
                              </button>
                              <div className="nudge">
                                <button type="button" aria-label={`Move ${track.title} up`} disabled={index === 0} onClick={() => moveTrack(track.id, -1)}><Glyph d={ICONS.up} /></button>
                                <button type="button" aria-label={`Move ${track.title} down`} disabled={index === playlistTracks.length - 1} onClick={() => moveTrack(track.id, 1)}><Glyph d={ICONS.down} /></button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {(playlist.missing?.length || 0) > 0 && <p className="missing">No local file: {playlist.missing?.map((song) => song.title).join(' · ')}</p>}
                    </>
                  ) : <p className="hint">Create a playlist, then right-click its name to retitle it.</p>}
                </div>
              </div>
            )}
            {page === 'releases' && (
              <div>
                <div className="page-head">
                  <h1 className="page-title">NEW RELEASES</h1>
                  <button type="button" className="recharge" onClick={() => setRoll((value) => value + 1)}>Recharge</button>
                </div>
                <p className="hint">Albums released in {new Date().getFullYear()} by Vald, Ecco2k, Future, BONES, and $uicideboy${releaseWindow ? `, plus artists from what you played ${RELEASE_WINDOW[releaseWindow] || 'recently'} on Last.fm` : ''}. Echo stays at the top. Recharge or reopen the app for a new set.</p>
                {releaseNote && <p className="note">{releaseNote}</p>}
                {releaseFeed.map((album) => (
                  <section key={album.id} className="release">
                    {album.art ? <img alt="" src={album.art} /> : <span className="thumb" />}
                    <div>
                      <div className="release-head">
                        <strong>{album.title}</strong>
                        <button className={albumLoved(album.tracks) ? 'heart on' : 'heart'} aria-label={`Favorite ${album.title}`} onClick={() => void heartAlbum({ name: album.title, artist: album.artist, tracks: album.tracks })}><Glyph d={ICONS.heart} /></button>
                      </div>
                      <p className="hint">{album.artist}{album.date ? ` · ${album.date}` : ''}</p>
                      <div className="rows">
                        {album.tracks.map((song, index) => (
                          <button key={song.id} className="row" onClick={() => void openHit(song)} onContextMenu={(event) => openMenu(event, song)}>
                            <span>{String(index + 1).padStart(2, '0')}</span>
                            <TrackTitle title={song.title} detail={song.artists} mark={fileState(song.title, song.artists)} />
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                ))}
              </div>
            )}
            {page === 'downloads' && (
              <div>
                <h1 className="page-title">DOWNLOADS</h1>
                <div className="rows">
                  <i className="row-mark" style={{ ['--i' as string]: cursor.track }} />
                  <button className={cursor.track === 0 ? 'row on' : 'row'} onClick={() => void api.importFiles().then(setTracks)}><span /><span>Import files into ~/Music/Downloads</span></button>
                  {downloads.map((track, index) => (
                    <button key={track.id} className={cursor.track === index + 1 ? 'row on' : 'row'} onClick={() => { setCursor({ ...cursor, zone: 'dl', track: index + 1 }); void playTrack(track, downloads, index); }} onContextMenu={(event) => openMenu(event, { title: track.title, artists: track.artists.join(', '), track })}>
                      <Art track={track} className="thumb" />
                      <TrackTitle title={track.title} detail={track.artists.join(', ')} mark={fileState(track.title, track.artists.join(', '), true)} />
                      <em>{clock(track.duration)}</em>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {page === 'settings' && (
              <div>
                <h1 className="page-title">SETTINGS</h1>
                <div className="slots">
                  {EQ_KEYS.map((key, index) => {
                    const value = settings[key];
                    const label = key === 'volume' ? 'VOLUME' : key === 'amp' ? 'AMP' : key === 'bass' ? 'LOW' : key === 'mid' ? 'MID' : 'HIGH';
                    const shown = key === 'volume' || key === 'amp' ? `${Math.round(value * 100)}` : `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
                    const ratio = key === 'volume' ? value : key === 'amp' ? (value - 0.4) / 1.4 : (value + 12) / 24;
                    return (
                      <div key={key} className={cursor.zone === 'eq' && cursor.eq === index ? 'slot on' : 'slot'}>
                        <b>{label}</b>
                        <button
                          type="button"
                          className="meter"
                          style={{ ['--n' as string]: Math.min(1, Math.max(0, ratio)) }}
                          aria-label={label}
                          onPointerDown={(event) => {
                            const node = event.currentTarget;
                            const read = (clientX: number) => {
                              const rect = node.getBoundingClientRect();
                              setBand(key, (clientX - rect.left) / rect.width);
                            };
                            node.setPointerCapture(event.pointerId);
                            read(event.clientX);
                            const move = (ev: PointerEvent) => {
                              if (node.hasPointerCapture(ev.pointerId)) read(ev.clientX);
                            };
                            const up = (ev: PointerEvent) => {
                              node.releasePointerCapture(ev.pointerId);
                              node.removeEventListener('pointermove', move);
                              node.removeEventListener('pointerup', up);
                            };
                            node.addEventListener('pointermove', move);
                            node.addEventListener('pointerup', up);
                          }}
                        >
                          <i className="fill" />
                          <i className="blade" />
                        </button>
                        <em>{shown}</em>
                      </div>
                    );
                  })}
                </div>
                <p className="kicker settings-kicker">Editions</p>
                <div className="schemes">
                  {EDITIONS.map((scheme) => {
                    const index = SCHEMES.indexOf(scheme);
                    const info = SCHEME_LOOK[scheme];
                    return (
                      <button key={scheme} className={(cursor.zone === 'scheme' ? cursor.scheme === index : settings.scheme === scheme) ? 'scheme on' : 'scheme'} onClick={() => applyScheme(scheme)}>
                        {info.name}<small>{info.detail}</small>
                        <span className="swatch" style={{ background: info.bg }}><i style={{ background: info.accent }} /><i style={{ background: info.text }} /></span>
                      </button>
                    );
                  })}
                </div>
                <p className="kicker settings-kicker">Scheme</p>
                <div className="schemes">
                  {SCHEMES.filter((scheme) => !(EDITIONS as readonly SchemeId[]).includes(scheme)).map((scheme) => {
                    const index = SCHEMES.indexOf(scheme);
                    const info = SCHEME_LOOK[scheme];
                    return (
                      <button key={scheme} className={(cursor.zone === 'scheme' ? cursor.scheme === index : settings.scheme === scheme) ? 'scheme on' : 'scheme'} onClick={() => applyScheme(scheme)}>
                        {info.name}<small>{info.detail}</small>
                        <span className="swatch" style={{ background: info.bg }}><i style={{ background: info.accent }} /><i style={{ background: info.text }} /></span>
                      </button>
                    );
                  })}
                  <div className="scheme locked">SLASH<small>Menu style · more later</small></div>
                </div>
                <div className="field">
                  <span className="kicker">Last.fm</span>
                  <p className="hint">{lastfm?.username ? `Linked as ${lastfm.username}. Taste, Albums, and New Releases use your most played artists, albums, and songs.` : 'Sign in so Taste, Albums, and New Releases can show your Last.fm charts, and so listens can scrobble.'}</p>
                  <label className="field">API KEY<input value={linkDraft.apiKey} onChange={(event) => setLinkDraft({ ...linkDraft, apiKey: event.target.value })} /></label>
                  <label className="field">SHARED SECRET<input type="password" value={linkDraft.secret} onChange={(event) => setLinkDraft({ ...linkDraft, secret: event.target.value })} /></label>
                  <button className="row" onClick={() => void runLink(2)}><span /><span>Connect Last.fm</span></button>
                  <button className="row" onClick={() => void runLink(3)}><span /><span>Confirm authorization</span></button>
                </div>
                <p className="hint">Drag a sound bar, or use the arrows. Enter opens. Esc backs out. Space plays. F hearts. Q is the queue. G picks up a row to reorder. [ ] seek.</p>
              </div>
            )}
            <p className="note">{note}</p>
          </div>
        )}
        {page === 'taste' && !game && <p className="note" style={{ position: 'absolute', left: 22, bottom: 8 }}>{note || (settings.scheme === 'jungle' ? 'Jungle stations. Click one for drum & bass, jungle, and the late-night mixes.' : 'Right-click the ground to found a place. Right-click a building to edit it. Scroll to zoom.')}</p>}
        {talk && (
          <div className="talk">
            <div className="bubble">
              {talk.step === 'delete' && <p>ARE YOU SURE YOU WANT TO DELETE {talk.name} ?</p>}
              {talk.step === 'place-offer' && <p>A NEW PLACE WANTS TO FORM : {talk.name}. {talk.reason}</p>}
              {talk.step === 'create-ask' && <p>DO YOU WANT TO CREATE A NEW PLAYLIST ?</p>}
              {(talk.step === 'create-font' || talk.step === 'font') && (
                <>
                  <p>{talk.step === 'font' ? 'CHANGE FONT :' : 'CHOOSE FONT :'}</p>
                  <div className="font-stage">
                    <button type="button" className="font-arrow" aria-label="Previous font" onClick={() => {
                      const choices = fontChoices(settings.scheme === 'jungle');
                      const index = choices.findIndex((font) => font.id === talk.font);
                      const next = choices[(index - 1 + choices.length) % choices.length];
                      setTalk({ ...talk, font: next.id });
                    }}><Glyph d={ICONS.prev} /></button>
                    <div key={talk.font} className="font-card" style={{ fontFamily: playlistFont(talk.font) }}>{fontChoices(settings.scheme === 'jungle').find((font) => font.id === talk.font)?.label}</div>
                    <button type="button" className="font-arrow" aria-label="Next font" onClick={() => {
                      const choices = fontChoices(settings.scheme === 'jungle');
                      const index = choices.findIndex((font) => font.id === talk.font);
                      const next = choices[(index + 1) % choices.length];
                      setTalk({ ...talk, font: next.id });
                    }}><Glyph d={ICONS.next} /></button>
                  </div>
                </>
              )}
              {talk.step === 'create-name' && (
                <form onSubmit={(event) => { event.preventDefault(); finishName(); }}>
                  <p>CHOOSE A NAME</p>
                  <input autoFocus value={talk.value} onChange={(event) => setTalk({ ...talk, value: event.target.value })} />
                </form>
              )}
              {talk.step === 'add' && talk.pane === 'menu' && <p>ADD SONGS</p>}
              {talk.step === 'add' && talk.pane === 'downloads' && <p>DOWNLOADED SONGS</p>}
              {talk.step === 'add' && talk.pane === 'artists' && <p>ARTISTS</p>}
              {talk.step === 'add' && talk.pane === 'albums' && <p>ALBUMS</p>}
              {talk.step === 'add' && (talk.pane === 'artist' || talk.pane === 'album') && <p>{talk.key}</p>}
            </div>
            <div className="replies">
              {(talk.step === 'delete' || talk.step === 'create-ask' || talk.step === 'place-offer') && (
                <>
                  <button className="reply yes" onClick={() => talk.step === 'delete' ? confirmDelete() : talk.step === 'place-offer' ? acceptPlace() : setTalk({ step: 'create-font', font: settings.scheme === 'jungle' ? 'station' : 'saira' })}>YES</button>
                  <button className="reply no" onClick={() => talk.step === 'place-offer' ? rejectPlace() : setTalk(null)}>NO</button>
                </>
              )}
              {talk.step === 'create-font' && <button className="reply yes" onClick={() => setTalk({ step: 'create-name', font: talk.font, value: '' })}>NEXT</button>}
              {talk.step === 'font' && <button className="reply yes" onClick={() => { const chosen = talk; setPlaylists((lists) => lists.map((list) => (list.id === chosen.playlistId ? { ...list, font: chosen.font } : list))); setTalk(null); sound('confirm'); }}>USE</button>}
              {talk.step === 'create-name' && <button className="reply yes" onClick={finishName}>NEXT</button>}
              {talk.step === 'add' && talk.pane === 'menu' && (
                <>
                  <button className="reply" onClick={() => setTalk({ ...talk, pane: 'downloads' })}>DOWNLOADED SONGS</button>
                  <button className="reply" onClick={() => setTalk({ ...talk, pane: 'artists' })}>ARTISTS</button>
                  <button className="reply" onClick={() => setTalk({ ...talk, pane: 'albums' })}>ALBUMS</button>
                  <button className="reply yes" onClick={validateAdd}>VALIDATE</button>
                </>
              )}
              {talk.step === 'add' && talk.pane !== 'menu' && (
                <>
                  <button className="reply no" onClick={() => setTalk({ ...talk, pane: talk.pane === 'artist' ? 'artists' : talk.pane === 'album' ? 'albums' : 'menu', key: undefined })}>BACK</button>
                  <button className="reply yes" onClick={validateAdd}>VALIDATE</button>
                </>
              )}
            </div>
          </div>
        )}
        {editor && (
          <form className="editor" onSubmit={submitEditor}>
            <p className="kicker">{editor.kind === 'place' ? 'Name a place' : editor.kind === 'playlist' || editor.kind === 'rename-playlist' ? 'Playlist title' : 'Name'}</p>
            <input autoFocus value={editor.value} onChange={(event) => setEditor({ ...editor, value: event.target.value })} placeholder={editor.kind === 'place' ? 'A room, block, bunker, club…' : ''} />
          </form>
        )}
      </main>
      {(look === 'trinity' || settings.scheme === 'jungle') && (
        <aside className="side">
          <p className="kicker">{settings.scheme === 'jungle' ? 'Jungle playlists' : 'Playlists'}</p>
          <div className="side-lists">
            {shelf.map((item, index) => (
              settings.scheme === 'jungle' ? (
                <div
                  key={item.id}
                  data-slide
                  className={`side-list jungle${page === 'playlists' && cursor.pl === index ? ' on' : ''}${cursor.pl === index && cursor.zone === 'pl' && cursor.lifting ? ' lifting' : ''}`}
                  onPointerDown={(event) => slideDown(event, index)}
                  onPointerMove={slideMove}
                  onPointerUp={slideUp}
                  onPointerCancel={(event) => slideUp(event, false)}
                  onContextMenu={(event) => openPlaylistMenu(event, item)}
                >
                  <button type="button" className="side-list-open" onClick={() => {
                    if (skipClick.current) { skipClick.current = false; return; }
                    openSidePlaylist(index);
                  }}>
                    <b className={item.name.toUpperCase().includes('DRAIN') ? 'drain-type' : ''} style={{ fontFamily: playlistFont(item.font) }}>{item.name}</b>
                    <small>{item.trackIds.length}</small>
                  </button>
                  <button type="button" className="jungle-play" onClick={() => playRandomPlaylist(item)}>PLAY</button>
                </div>
              ) : (
              <button
                key={item.id}
                data-slide
                className={`side-list${page === 'playlists' && cursor.pl === index ? ' on' : ''}${cursor.pl === index && cursor.zone === 'pl' && cursor.lifting ? ' lifting' : ''}`}
                onPointerDown={(event) => slideDown(event, index)}
                onPointerMove={slideMove}
                onPointerUp={slideUp}
                onPointerCancel={(event) => slideUp(event, false)}
                onClick={() => {
                  if (skipClick.current) { skipClick.current = false; return; }
                  openSidePlaylist(index);
                }}
                onContextMenu={(event) => openPlaylistMenu(event, item)}
              >
                <b className={item.name.toUpperCase().includes('DRAIN') ? 'drain-type' : ''} style={{ fontFamily: playlistFont(item.font) }}>{item.name}</b>
                <small>{item.trackIds.length}</small>
              </button>
              )
            ))}
            <button className="side-list make" onClick={() => { setCursor((current) => ({ ...current, nav: PAGES.indexOf('playlists'), zone: 'pl', pl: shelf.length })); setTalk({ step: 'create-ask' }); }}>New playlist</button>
          </div>
          {settings.scheme !== 'jungle' && (
          <>
          <div className="side-head">
            <p className="kicker">Random albums · Last.fm</p>
            {fmPool.length > 1 && <button type="button" className="side-roll" onClick={rerollSide}>RND</button>}
          </div>
          {!fm && <p className="hint">{fmNote || (lastfm?.username ? 'Reading Last.fm…' : 'Link Last.fm in Settings to pull albums.')}</p>}
          {sideAlbums.map((album) => {
            const key = albumKey(album);
            const open = sideOpen.includes(key);
            return (
              <section key={key} className={open ? 'side-album open' : 'side-album'}>
                <div className="side-album-head">
                  {album.art ? <img alt="" src={album.art} /> : <span className="thumb" />}
                  <div>
                    <strong>{album.name}</strong>
                    <small>{album.artist}</small>
                  </div>
                </div>
                <button type="button" className="side-fold" aria-expanded={open} onClick={() => toggleSideAlbum(album)}>{open ? 'HIDE SONGS' : `SHOW SONGS${album.tracks.length ? ` · ${album.tracks.length}` : ''}`}</button>
                {open && (album.tracks.length
                  ? <FmSongs tracks={album.tracks} onOpen={playFm} onMenu={menuFm} mark={(song) => fileState(song.title, song.artists)} />
                  : <p className="hint">Loading songs…</p>)}
              </section>
            );
          })}
          </>
          )}
        </aside>
      )}
      <footer className="transport">
        {menu && (
          <div className="menu-cluster" style={{ left: menu.x, top: menu.y }}>
            <div className="menu">
              <p className="kicker">{menu.title}</p>
              {menu.kind === 'playlist' ? (
                <>
                  <button onClick={() => { const id = menu.playlistId; const name = menu.title; setMenu(null); setEditor({ kind: 'rename-playlist', value: name, playlistId: id }); }}>Rename</button>
                  <button onClick={() => { const id = menu.playlistId; const font = playlists.find((item) => item.id === id)?.font || 'saira'; setMenu(null); setTalk({ step: 'font', playlistId: id, font }); }}>Change font</button>
                  <button onClick={() => { const id = menu.playlistId; const name = menu.title; setMenu(null); setTalk({ step: 'delete', playlistId: id, name }); }}>Remove</button>
                </>
              ) : (
                <>
                  <button onClick={() => void favoriteMenu()}>{menu.track && favorites.includes(menu.track.id) ? 'Remove from favorites' : 'Add to favorites'}</button>
                  <button className={menu.sub ? 'has-sub on' : 'has-sub'} onMouseEnter={() => setMenu((current) => (current && current.kind === 'song' ? { ...current, sub: true } : current))} onClick={() => setMenu((current) => (current && current.kind === 'song' ? { ...current, sub: true } : current))}>Add to playlist<span>▸</span></button>
                  {menu.fromPlaylist && menu.track && <button onClick={removeMenu}>Delete from playlist</button>}
                </>
              )}
            </div>
            {menu.kind === 'song' && (
              <div className={menu.sub ? 'menu menu-sub open' : 'menu menu-sub'}>
                <p className="kicker">Playlists</p>
                {playlists.map((item) => {
                  const included = menu.track ? item.trackIds.includes(menu.track.id) : false;
                  return <button key={item.id} onClick={() => void playlistMenu(item.id)}>{item.name}{included ? <span>✓</span> : <span />}</button>;
                })}
                {playlists.length === 0 && <p className="hint">Create a playlist first.</p>}
              </div>
            )}
          </div>
        )}
        <div
          className="now"
          onContextMenu={(event) => {
            if (airSong) {
              const local = tracks.find((track) => track.id === savedId(airSong.title, airSong.artists));
              openMenu(event, { title: airSong.title, artists: airSong.artists, url: `https://music.youtube.com/watch?v=${airSong.videoId}`, track: local });
            } else if (current) {
              openMenu(event, { title: current.title, artists: current.artists.join(', '), track: current });
            }
          }}
        >
          {jungleNow ? (jungleNow.art ? <img className="cover" alt="" src={jungleNow.art} /> : <span className="cover" />) : airSong?.art ? <img className="cover" alt="" src={airSong.art} /> : <Art track={current} className="cover" />}
          <div className="now-copy">
            <div className="now-line">
              <strong>{jungleNow?.title || airSong?.title || current?.title || (ready ? 'Nothing queued' : 'Reading library')}</strong>
              {!jungleNow && (airSong || current) && <FileMark {...fileState(airSong?.title || current?.title || '', airSong?.artists || current?.artists.join(', ') || '', Boolean(current) && !airSong)} />}
            </div>
            <span>{jungleNow?.artists || airSong?.artists || current?.artists.join(', ') || ''}</span>
          </div>
        </div>
        <div>
          <div className="seek">
            <button type="button" className={settings.wave ? 'wave-toggle on' : 'wave-toggle'} aria-pressed={settings.wave} aria-label={settings.wave ? 'Hide the sound wave' : 'Show the sound wave'} onClick={() => { engine.current.unlock(); setSettings((currentSettings) => ({ ...currentSettings, wave: !currentSettings.wave })); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13v-2M7 16V8M12 19V5M17 16V8M21 13v-2" /></svg>
            </button>
            <span>{clock(now)}</span>
            <input type="range" min={0} max={duration || 0} step={0.1} value={Math.min(now, duration || 0)} onChange={(event) => { engine.current.active.currentTime = Number(event.target.value); }} />
            <span>{clock(duration)}</span>
          </div>
        </div>
        <div className="controls">
          <button onClick={() => skip(-1)} aria-label="Previous"><Glyph d={ICONS.prev} /></button>
          <button className="play" onClick={() => void engine.current.toggle()} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" /><rect x="14" y="4" width="5" height="16" /></svg> : <Glyph d={ICONS.play} />}</button>
          <button onClick={() => skip(1)} aria-label="Next"><Glyph d={ICONS.next} /></button>
          <button className={loved ? 'heart on' : 'heart'} onClick={() => airSong ? void rateAir('like') : current && setFavorites((ids) => ids.includes(current.id) ? ids.filter((id) => id !== current.id) : [...ids, current.id])} aria-label={airSong ? 'Like' : 'Favorite'}><Glyph d={ICONS.heart} /></button>
          {airSong && <button className="heart" onClick={() => void rateAir('dislike')} aria-label="Dislike"><Glyph d={ICONS.cross} /></button>}
        </div>
      </footer>
      {settings.wave && <WaveBar engine={engine} />}
      {toast && (
        <button type="button" className={toastOut ? 'drain-toast out' : 'drain-toast'} onClick={dismissToast}>
          <i /><i /><i />
          <span>{toast}</span>
        </button>
      )}
    </div>
  );
}

function FmSongs({ tracks, onOpen, onMenu, mark }: { tracks: FmTrack[]; onOpen: (song: FmTrack) => void; onMenu: (event: MouseEvent, song: FmTrack) => void; mark?: (song: FmTrack) => { busy: boolean; saved: boolean } }) {
  if (tracks.length === 0) return null;
  return (
    <div className="rows">
      {tracks.map((song) => (
        <button key={`${song.artists}-${song.title}`} className="row" onClick={() => onOpen(song)} onContextMenu={(event) => onMenu(event, song)}>
          {song.art ? <img className="thumb" alt="" src={song.art} /> : <span className="thumb" />}
          <TrackTitle title={song.title} detail={`${song.artists}${plays(song.playcount) ? ` · ${plays(song.playcount)}` : ''}`} mark={mark?.(song) || { busy: false, saved: false }} />
        </button>
      ))}
    </div>
  );
}

function FmAlbumBlock({ album, loved, onHeart, onOpen, onMenu, onExpand, mark }: { album: FmAlbum; loved: boolean; onHeart: () => void; onOpen: (song: FmTrack) => void; onMenu: (event: MouseEvent, song: FmTrack) => void; onExpand: () => void; mark?: (song: FmTrack) => { busy: boolean; saved: boolean } }) {
  return (
    <section className="release">
      {album.art ? <img alt="" src={album.art} /> : <span className="thumb" />}
      <div>
        <div className="release-head">
          <strong>{album.name}</strong>
          <button className={loved ? 'heart on' : 'heart'} aria-label={`Favorite ${album.name}`} onClick={onHeart}><Glyph d={ICONS.heart} /></button>
        </div>
        <p className="hint">{album.artist}{plays(album.playcount) ? ` · ${plays(album.playcount)}` : ''}</p>
        {album.tracks.length === 0 && <button className="row" onClick={onExpand}><span /><span>Songs</span></button>}
        <FmSongs tracks={album.tracks} onOpen={onOpen} onMenu={onMenu} mark={mark} />
      </div>
    </section>
  );
}

function TrackRows({ tracks, index, counts, onPick, onMenu, mark }: { tracks: Track[]; index: number; counts?: number[]; onPick: (track: Track, index: number) => void; onMenu?: (event: MouseEvent, track: Track) => void; mark?: (track: Track) => { busy: boolean; saved: boolean } }) {
  return (
    <div className="rows">
      {tracks.length > 0 && <i className="row-mark" style={{ ['--i' as string]: index }} />}
      {tracks.map((track, row) => (
        <button key={track.id} className={row === index ? 'row on' : 'row'} onClick={() => onPick(track, row)} onContextMenu={(event) => onMenu?.(event, track)}>
          <Art track={track} className="thumb" />
          <TrackTitle title={track.title} detail={track.artists.join(', ') || track.folder} mark={mark?.(track) || { busy: false, saved: true }} />
          <em>{counts ? `${counts[row]}×` : clock(track.duration)}</em>
        </button>
      ))}
    </div>
  );
}

function HitRows({ hits, onOpen, onMenu, mark }: { hits: Array<MusicHit & { local?: Track }>; onOpen: (hit: MusicHit & { local?: Track }) => void; onMenu: (event: MouseEvent, hit: MusicHit & { local?: Track }) => void; mark?: (hit: MusicHit & { local?: Track }) => { busy: boolean; saved: boolean } }) {
  return (
    <div className="rows">
      {hits.map((hit) => (
        <button key={`${hit.source}-${hit.id}`} className="row" onClick={() => onOpen(hit)} onContextMenu={(event) => onMenu(event, hit)}>
          {hit.art ? <img className="thumb" alt="" src={hit.art} /> : <span className="thumb" />}
          <TrackTitle title={hit.title} detail={`${hit.artists} · ${hit.source}`} mark={mark?.(hit) || { busy: false, saved: Boolean(hit.local) }} />
        </button>
      ))}
    </div>
  );
}

function TrackTitle({ title, detail, mark }: { title: string; detail?: string; mark?: { busy: boolean; saved: boolean } }) {
  return (
    <span className="track-name">
      <b><i>{title}</i>{mark ? <FileMark {...mark} /> : null}</b>
      {detail ? <small>{detail}</small> : null}
    </span>
  );
}

function FileMark({ busy, saved }: { busy: boolean; saved: boolean }) {
  if (busy) return <span className="drain-mark" role="status" aria-label="Downloading"><i /><i /><i /></span>;
  if (saved) return <span className="star-mark" aria-label="Downloaded"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.6 2.7 6.2 6.7.6-5.1 4.3 1.6 6.5L12 16.8 6.1 20.2 7.7 13.7 2.6 9.4l6.7-.6z" /></svg></span>;
  return <span className="file-slot" />;
}

// Masters differ so much in level that "very loud" is ranked against the last minute of the song itself.
function loudMeter() {
  const bins = new Float64Array(70);
  const fade = 1 - 1 / 3600;
  let total = 0;
  let body = 0;
  let heard = 0;
  let hot = false;
  let held = 0;
  let heat = 0;
  const rank = (share: number) => {
    let need = total * share;
    for (let index = 0; index < bins.length; index += 1) {
      need -= bins[index];
      if (need <= 0) return (index + 0.5) / 100;
    }
    return bins.length / 100;
  };
  return (source: Uint8Array) => {
    let power = 0;
    let counted = 0;
    for (let index = 0; index < source.length; index += 8) {
      const value = (source[index] - 128) / 128;
      power += value * value;
      counted += 1;
    }
    const level = Math.sqrt(power / Math.max(1, counted));
    body += (level - body) * (level > body ? 0.012 : 0.005);
    if (body < 0.05) {
      hot = false;
    } else {
      for (let index = 0; index < bins.length; index += 1) bins[index] *= fade;
      total = total * fade + 1;
      bins[Math.min(bins.length - 1, Math.floor(body * 100))] += 1;
      heard += 1;
      if (!hot && heard > 300 && body > 0.18 && body > rank(0.9) && body > rank(0.5) * 1.12) {
        hot = true;
        held = 0;
      } else if (hot && held >= 60 && body < rank(0.72)) {
        hot = false;
      }
      if (hot) held += 1;
    }
    heat += ((hot ? 1 : 0) - heat) * 0.08;
    return heat;
  };
}

function WaveBar({ engine }: { engine: { current: Engine } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    engine.current.unlock();
    let frame = 0;
    let shownLoud = 0;
    let shownBars: number[] = [];
    const loud = loudMeter();
    const paint = () => {
      frame = requestAnimationFrame(paint);
      const sample = engine.current.levels();
      const box = canvas.getBoundingClientRect();
      const width = Math.max(1, box.width);
      const height = Math.max(1, box.height);
      const ratio = window.devicePixelRatio || 1;
      const pixelsW = Math.floor(width * ratio);
      const pixelsH = Math.floor(height * ratio);
      if (canvas.width !== pixelsW || canvas.height !== pixelsH) {
        canvas.width = pixelsW;
        canvas.height = pixelsH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx || !sample) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const style = getComputedStyle(canvas);
      const low = style.getPropertyValue('--wave-low').trim() || '#e10600';
      const ink = style.getPropertyValue('--text').trim() || '#f4f4f4';
      const solid = style.getPropertyValue('--wave-bar').trim();
      const peak = style.getPropertyValue('--wave-loud').trim();
      const { freq, wave, source, rate } = sample;
      const heat = loud(source);
      let power = 0;
      let counted = 0;
      for (let index = 0; index < wave.length; index += 8) {
        const sampleValue = (wave[index] - 128) / 128;
        power += sampleValue * sampleValue;
        counted += 1;
      }
      const targetLoud = Math.min(1, Math.sqrt(power / Math.max(1, counted)) * 1.45);
      shownLoud += (targetLoud - shownLoud) * (targetLoud > shownLoud ? 0.14 : 0.06);
      const quiet = shownLoud < 0.06;
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(0, height / 2 - 0.5, width, 1);
      const bars = Math.max(32, Math.floor(width / 14));
      if (shownBars.length !== bars) shownBars = Array.from({ length: bars }, () => 0);
      const gap = 4;
      const barWidth = Math.max(3, (width - gap * (bars - 1)) / bars);
      const binHz = rate / 2 / freq.length;
      for (let index = 0; index < bars; index += 1) {
        const hz = 40 * (8000 / 40) ** (index / (bars - 1));
        const bin = Math.min(freq.length - 1, Math.max(1, Math.round(hz / binHz)));
        const mag = Math.max(freq[bin], freq[Math.max(0, bin - 1)], freq[Math.min(freq.length - 1, bin + 1)]) / 255;
        const lifted = Math.max(0, mag - 0.08) / 0.92;
        const body = hz < 180 ? 0.72 : hz < 2500 ? 0.5 : 0.28;
        const target = quiet ? 0 : (lifted ** 1.8) * (height - 16) * body * (0.4 + shownLoud);
        shownBars[index] += (target - shownBars[index]) * (target > shownBars[index] ? 0.16 : 0.07);
        const span = shownBars[index] < 1.5 ? 0 : shownBars[index];
        if (span <= 0) continue;
        const x = index * (barWidth + gap);
        const y = (height - span) / 2;
        if (solid) {
          ctx.fillStyle = solid;
          ctx.globalAlpha = 1;
          ctx.fillRect(x, y, barWidth, span);
          if (peak && heat > 0.02) {
            ctx.fillStyle = peak;
            ctx.globalAlpha = heat;
            ctx.fillRect(x, y, barWidth, span);
          }
        } else {
          ctx.fillStyle = hz < 180 ? low : ink;
          ctx.globalAlpha = hz < 2500 ? 1 : 0.45;
          ctx.fillRect(x, y, barWidth, span);
        }
      }
      ctx.beginPath();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = ink;
      ctx.globalAlpha = quiet ? 0.45 : 0.9;
      const swing = quiet ? 0.02 : 0.08 + shownLoud * 0.2;
      for (let index = 0; index < wave.length; index += 4) {
        const x = (index / (wave.length - 1)) * width;
        const y = height / 2 + ((wave[index] - 128) / 128) * height * swing;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [engine]);
  return <div className="wavebar"><canvas ref={ref} /></div>;
}

function JungleMark() {
  return (
    <svg className="jungle-mark" viewBox="0 0 280 78" aria-hidden="true">
      <rect width="280" height="78" fill="#050505" />
      <rect x="3" y="3" width="274" height="72" fill="none" stroke="#f4f1e8" strokeWidth="2" />
      <rect x="12" y="10" width="14" height="4" fill="#39f3ff" />
      <rect x="30" y="10" width="14" height="4" fill="#d7ff3c" />
      <rect x="48" y="10" width="14" height="4" fill="#ff4fa3" />
      <text x="12" y="46" fill="#f7f4ee" fontFamily="Audiowide, sans-serif" fontSize="28">ScrowPlay</text>
      <text x="12" y="64" fill="#39f3ff" fontFamily="Orbitron, sans-serif" fontSize="11" letterSpacing="2.4">JUNGLE EDITION</text>
    </svg>
  );
}

function Pips({ count }: { count: number }) {
  return <span className="pips">{Array.from({ length: 10 }, (_, index) => <i key={index} className={index < count ? 'on' : ''} />)}</span>;
}
