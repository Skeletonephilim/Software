import { useEffect, useRef, useState } from 'react';
import type { Engine } from './engine';
import { JUNGLE_PLACES } from './city';
import type { AirSong, ScrowApi } from './vite-env';
import type { Playlist, Track } from './model';
import gif02 from './assets/jungle/02.gif';
import gif03 from './assets/jungle/03.gif';
import gif05 from './assets/jungle/05.gif';
import gif08 from './assets/jungle/08.gif';
import gif11 from './assets/jungle/11.gif';
import gif16 from './assets/jungle/16.gif';
import gif21 from './assets/jungle/21.gif';
import gif33 from './assets/jungle/33.gif';
import gif44 from './assets/jungle/44.gif';
import gif55 from './assets/jungle/55.gif';
import gif72 from './assets/jungle/72.gif';

const GIFS = [gif02, gif72, gif03, gif05, gif08, gif11, gif16, gif21, gif33, gif44, gif55];

type Slot = { file: string; title: string; artists: string; art: string; videoId: string };

export function JungleDeck({
  api,
  engine,
  playlists,
  setPlaylists,
  setTracks,
  setNote,
  bindNext,
  onNow,
  tasteRef,
  onRate,
  hidden = false,
}: {
  api: ScrowApi;
  engine: { current: Engine };
  playlists: Playlist[];
  setPlaylists: (update: (lists: Playlist[]) => Playlist[]) => void;
  setTracks: (tracks: Track[]) => void;
  setNote: (note: string) => void;
  bindNext: (fn: (() => void) | null) => void;
  onNow: (slot: Slot | null) => void;
  tasteRef: { current: { artists: Record<string, { name: string; likes: number; dislikes: number }>; songs: Record<string, { videoId: string; title: string; artists: string; likes: number; dislikes: number }> } };
  onRate: (kind: 'like' | 'dislike', song: { videoId: string; title: string; artists: string }) => void;
  hidden?: boolean;
}) {
  const [current, setCurrent] = useState<Slot | null>(null);
  const [ahead, setAhead] = useState(0);
  const [status, setStatus] = useState('Tuning the station…');
  const [gif, setGif] = useState(0);
  const [menu, setMenu] = useState<'playlist' | 'visual' | null>(null);
  const [frozen, setFrozen] = useState(false);
  const frame = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const skipRef = useRef<() => void>(() => {});
  const retuneRef = useRef<(kind: 'like' | 'dislike') => void>(() => {});
  const veto = useRef({ artists: new Set<string>(), videos: new Set<string>() });

  useEffect(() => {
    let stop = false;
    const seeds = JUNGLE_PLACES.flatMap((place) => (place.songs || []).map((song) => ({ title: song.title, artists: song.artists })));
    const waiting: AirSong[] = [];
    const queue: Slot[] = [];
    let continuation = '';
    let playing = false;
    let chain = Promise.resolve();
    const run = (job: () => Promise<void>) => {
      chain = chain.then(job, job);
      return chain;
    };

    async function more() {
      const memory = tasteRef.current;
      const artists = Object.values(memory?.artists || {});
      const songs = Object.values(memory?.songs || {});
      const liked = artists.filter((row) => row.likes > 0 && row.likes > row.dislikes).sort((a, b) => b.likes - a.likes).slice(0, 3);
      const page = await api.radio({
        seeds: [...liked.map((row) => ({ title: 'liked', artists: row.name })), ...seeds],
        continuation,
        mode: 'jungle',
        avoid: {
          videos: [...veto.current.videos, ...songs.filter((row) => row.dislikes > 0).map((row) => row.videoId)],
          artists: [...veto.current.artists, ...artists.filter((row) => row.dislikes > 0 && row.dislikes >= row.likes).map((row) => row.name)],
        },
        videoId: songs.filter((row) => row.likes > 0 && row.dislikes === 0).sort((a, b) => b.likes - a.likes)[0]?.videoId || '',
      });
      continuation = page.continuation || '';
      waiting.push(...page.songs);
    }

    function blocked(song: { videoId?: string; artists?: string }) {
      const artist = String(song.artists || '').split(/,|&/)[0].trim().toLowerCase();
      return Boolean((song.videoId && veto.current.videos.has(song.videoId)) || (artist && veto.current.artists.has(artist)));
    }

    async function fill() {
      if (stop || queue.length >= 4) return;
      if (!waiting.length) {
        await more();
        if (!waiting.length) {
          if (!queue.length) setStatus('The station did not answer.');
          return;
        }
      }
      const song = waiting.shift();
      if (!song) return;
      if (blocked(song)) {
        if (!stop && queue.length < 4) void run(fill);
        return;
      }
      setStatus(playing ? '' : `Downloading ${song.title}…`);
      try {
        const saved = await api.jungleStore({
          title: song.title,
          artists: song.artists,
          url: song.videoId ? `https://music.youtube.com/watch?v=${song.videoId}` : undefined,
        });
        if (stop) {
          void api.jungleDrop(saved.file);
          return;
        }
        queue.push({ file: saved.file, title: song.title, artists: song.artists, art: song.art || '', videoId: song.videoId });
        setAhead(Math.max(0, queue.length - (playing ? 1 : 0)));
        if (!playing && queue[0]) {
          playing = true;
          setCurrent(queue[0]);
          onNow(queue[0]);
          setStatus('');
          await engine.current.play(api.cacheUrl(queue[0].file));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (/yt-dlp is not installed/i.test(message)) {
          setStatus('yt-dlp is not installed.');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      if (!stop && queue.length < 4) void run(fill);
    }

    async function skip() {
      const done = queue.shift();
      if (done) void api.jungleDrop(done.file);
      while (queue[0] && blocked(queue[0])) {
        const dropped = queue.shift();
        if (dropped) void api.jungleDrop(dropped.file);
      }
      const next = queue[0] || null;
      setCurrent(next);
      onNow(next);
      setAhead(Math.max(0, queue.length - 1));
      if (next) {
        playing = true;
        await engine.current.play(api.cacheUrl(next.file));
      } else {
        playing = false;
        setStatus('Tuning the station…');
      }
      await fill();
    }

    const go = () => { void run(skip); };
    skipRef.current = go;
    retuneRef.current = (kind) => {
      if (kind === 'dislike') {
        void run(skip);
        return;
      }
      const rest = queue.splice(1);
      for (const slot of rest) void api.jungleDrop(slot.file);
      waiting.length = 0;
      continuation = '';
      setAhead(0);
      void run(fill);
    };
    bindNext(go);
    void run(fill);
    return () => {
      stop = true;
      bindNext(null);
      onNow(null);
      for (const slot of queue) void api.jungleDrop(slot.file);
    };
  }, [api, bindNext, engine, onNow, tasteRef]);

  function rate(kind: 'like' | 'dislike') {
    if (!current?.videoId) return;
    if (kind === 'dislike') {
      veto.current.videos.add(current.videoId);
      const artist = current.artists.split(/,|&/)[0].trim().toLowerCase();
      if (artist) veto.current.artists.add(artist);
    }
    onRate(kind, { videoId: current.videoId, title: current.title, artists: current.artists });
    retuneRef.current(kind);
  }

  async function keep(playlistId?: string) {
    if (!current) return;
    setMenu(null);
    setStatus('Saving into the Jungle library…');
    try {
      const saved = await api.jungleKeep(current.file, { title: current.title, artists: current.artists });
      setTracks(saved.tracks);
      if (playlistId) {
        setPlaylists((lists) => lists.map((list) => (
          list.id === playlistId && !list.trackIds.includes(saved.trackId)
            ? { ...list, trackIds: [...list.trackIds, saved.trackId] }
            : list
        )));
        setNote(`Added ${current.title} to the playlist.`);
      } else {
        const id = `pl-${Date.now()}`;
        setPlaylists((lists) => [...lists, {
          id,
          name: current.title,
          trackIds: [saved.trackId],
          font: 'station',
          edition: 'jungle',
        }]);
        setNote(`Created a Jungle playlist for ${current.title}.`);
      }
      setStatus('');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save that track.');
    }
  }

  function holdGif() {
    const img = image.current;
    const canvas = frame.current;
    if (!img || !canvas) return;
    canvas.width = img.naturalWidth || 500;
    canvas.height = img.naturalHeight || 375;
    canvas.getContext('2d')?.drawImage(img, 0, 0);
    setFrozen(true);
    setMenu(null);
  }

  return (
    <div className={hidden ? 'jungle-deck parked' : 'jungle-deck'} hidden={hidden}>
      <div className="jungle-square">
        <div className="jungle-rail top" aria-hidden="true"><i /><i /><i /></div>
        <div className="jungle-rail left" aria-hidden="true">
          <span><i /><i /><i /></span>
          <b>JungleInterface</b>
        </div>
        <div className="jungle-rail right" aria-hidden="true"><span><i /><i /><i /></span></div>
        <div className="jungle-stage">
          <img ref={image} className={frozen ? 'jungle-gif held' : 'jungle-gif'} src={GIFS[gif % GIFS.length]} alt="" />
          <canvas ref={frame} className={frozen ? 'jungle-gif' : 'jungle-gif held'} />
          <div className="jungle-card">
            <p className="kicker">One station</p>
            <h1>{current?.title || 'JUNGLE'}</h1>
            <p>{current?.artists || 'Drum & bass, jungle, atmospheric'}</p>
            <p className="hint">{status || `${ahead} ready ahead`}</p>
          </div>
          <div className="mac-bar">
            <button type="button" onClick={() => skipRef.current()}>Next</button>
            <button type="button" onClick={() => setMenu(menu === 'playlist' ? null : 'playlist')}>Playlist</button>
            <button type="button" onClick={() => setMenu(menu === 'visual' ? null : 'visual')}>Visual</button>
            <button type="button" className={current?.videoId && tasteRef.current.songs?.[current.videoId]?.likes && !tasteRef.current.songs?.[current.videoId]?.dislikes ? 'vote on' : 'vote'} onClick={() => rate('like')}>Like</button>
            <button type="button" className={current?.videoId && tasteRef.current.songs?.[current.videoId]?.dislikes ? 'vote no on' : 'vote no'} onClick={() => rate('dislike')}>Dislike</button>
          </div>
          {menu && (
            <div className={`mac-menu ${menu}`}>
              {menu === 'playlist' ? (
                <>
                  <button type="button" onClick={() => void keep()}>New playlist</button>
                  {playlists.map((list) => (
                    <button type="button" key={list.id} onClick={() => void keep(list.id)}>{list.name}</button>
                  ))}
                  {playlists.length === 0 && <p>No Jungle playlists yet.</p>}
                </>
              ) : (
                <>
                  <button type="button" onClick={() => { setFrozen(false); setGif((value) => (value + 1) % GIFS.length); setMenu(null); }}>Next gif</button>
                  <button type="button" onClick={holdGif}>Pause gif</button>
                  {frozen && <button type="button" onClick={() => { setFrozen(false); setMenu(null); }}>Play gif</button>}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
