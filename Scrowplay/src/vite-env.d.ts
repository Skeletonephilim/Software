import type { Track } from './model';

export type MusicHit = {
  id: string;
  title: string;
  artists: string;
  album: string;
  art: string;
  source: string;
  url: string;
  music: boolean;
  rank: number;
};

export type ReleaseAlbum = {
  id: string;
  title: string;
  artist: string;
  date: string;
  art: string;
  url: string;
  tracks: { id: string; title: string; artists: string; url: string }[];
};

export type AirSong = {
  videoId: string;
  title: string;
  artists: string;
  art: string;
};

export type ScrowApi = {
  scan: () => Promise<Track[]>;
  loadState: () => Promise<import('./model').Persisted>;
  saveState: (state: import('./model').Persisted) => Promise<void>;
  saveStateSync: (state: import('./model').Persisted) => void;
  importFiles: () => Promise<Track[]>;
  openExternal: (url: string) => Promise<void>;
  lastfm: (op: string, payload?: Record<string, string | number>) => Promise<unknown>;
  pickCover: (playlistId: string) => Promise<{ cover: string; ext: string } | null>;
  searchMusic: (query: string) => Promise<MusicHit[]>;
  latestAlbums: (payload: { names: string[]; year: number }) => Promise<ReleaseAlbum[]>;
  acquire: (song: { title: string; artists: string; url?: string }) => Promise<{ tracks: Track[]; trackId: string }>;
  jungleStore: (song: { title: string; artists: string; url?: string }) => Promise<{ file: string }>;
  jungleFilm: (url: string) => Promise<{ file: string }>;
  jungleClip: (song: { file: string; start: number; end: number; title: string; artists: string; album: string }) => Promise<{ tracks: Track[]; trackId: string }>;
  jungleDrop: (name: string) => Promise<boolean>;
  jungleKeep: (name: string, song: { title: string; artists: string }) => Promise<{ tracks: Track[]; trackId: string }>;
  cacheUrl: (name: string) => string;
  radio: (body: { seeds?: { title: string; artists: string }[]; avoid?: { videos: string[]; artists: string[]; titles?: string[] }; videoId?: string; continuation?: string; seedIndex?: number; mode?: '' | 'place' | 'score' | 'jungle' }) => Promise<{ songs: AirSong[]; continuation: string }>;
  resolve: (song: { title: string; artists: string }) => Promise<AirSong>;
  titlePlace: (artists: string[], taken: string[]) => Promise<string>;
  trackUrl: (id: string) => string;
  streamUrl: (id: string) => string;
  artUrl: (id: string, ext?: string) => string;
};

declare global {
  interface Window {
    scrowplay?: ScrowApi;
  }
}
