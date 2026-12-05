import { useEffect, useRef, useState, type ComponentType, type PointerEvent as ReactPointerEvent } from 'react';
import type { ScrowApi } from './vite-env';
import tekkenMix from './tekken-mix.json';
import ps1Mix from './ps1-mix.json';
import ps2Mix from './ps2-mix.json';

export type SetId = 'tekken' | 'ps1' | 'ps2';

type Cue = { at: number; title: string };
type WordProps = { text: string; className?: string };
type MarkProps = { huge?: boolean };

const ORDER: SetId[] = ['tekken', 'ps1', 'ps2'];

type SetDef = {
  id: SetId;
  url: string;
  cues: Cue[];
  numeral: string;
  rail: string;
  plate: string;
  album: string;
  artist: string;
  split: 'song' | 'game';
  fetching: string;
  Mark: ComponentType<MarkProps>;
  Word: ComponentType<WordProps>;
};

function SolidWord({ text, className = '' }: WordProps) {
  return (
    <span className={`solid-word ${className}`.trim()} aria-hidden="true">
      <i>{text}</i>
      <i>{text}</i>
      <i>{text}</i>
      <b>{text}</b>
    </span>
  );
}

function PixelWord({ text }: WordProps) {
  return <span className="pixel-word">{text}</span>;
}

function GlowWord({ text }: WordProps) {
  return <span className="glow-word">{text}</span>;
}

function TekkenMark({ huge = false }: MarkProps) {
  return (
    <span className={huge ? 'tekken-mark huge' : 'tekken-mark'}>
      <span className="tekken-kanji" aria-hidden="true">鉄拳</span>
      <SolidWord text="TEKKEN" className={huge ? 'huge' : ''} />
    </span>
  );
}

function Ps1Mark({ huge = false }: MarkProps) {
  return (
    <span className={huge ? 'ps1-mark huge' : 'ps1-mark'}>
      <span className="ps1-disc" aria-hidden="true" />
      <span className="ps1-word">PLAYSTATION</span>
    </span>
  );
}

function Ps2Mark({ huge = false }: MarkProps) {
  return (
    <span className={huge ? 'ps2-mark huge' : 'ps2-mark'}>
      <span className="ps2-word">PLAYSTATION</span>
    </span>
  );
}

const SETS: Record<SetId, SetDef> = {
  tekken: {
    id: 'tekken',
    url: 'https://www.youtube.com/watch?v=_x24TjkJIDE',
    cues: tekkenMix as Cue[],
    numeral: '4',
    rail: 'Tekken',
    plate: 'NAMCO',
    album: 'Tekken',
    artist: 'Tekken',
    split: 'song',
    fetching: 'Fetching the Tekken mix…',
    Mark: TekkenMark,
    Word: SolidWord,
  },
  ps1: {
    id: 'ps1',
    url: 'https://www.youtube.com/watch?v=2DOFYQlkFzE',
    cues: ps1Mix as Cue[],
    numeral: '1',
    rail: 'PS1',
    plate: 'DISC',
    album: 'PlayStation',
    artist: 'PlayStation',
    split: 'game',
    fetching: 'Fetching the PlayStation 1 mix…',
    Mark: Ps1Mark,
    Word: PixelWord,
  },
  ps2: {
    id: 'ps2',
    url: 'https://www.youtube.com/watch?v=Fp07SxPU6q8',
    cues: ps2Mix as Cue[],
    numeral: '2',
    rail: 'PS2',
    plate: 'DVD',
    album: 'PlayStation 2',
    artist: 'PlayStation 2',
    split: 'game',
    fetching: 'Fetching the PlayStation 2 mix…',
    Mark: Ps2Mark,
    Word: GlowWord,
  },
};

export const SET_FILMS = ORDER.map((id) => SETS[id].url);

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const remain = whole % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(remain)}` : `${minutes}:${pad(remain)}`;
}

function cueIndex(cues: Cue[], seconds: number) {
  let index = 0;
  for (let i = 0; i < cues.length; i += 1) {
    if (cues[i].at <= seconds) index = i;
    else break;
  }
  return index;
}

function cueEnd(cues: Cue[], index: number, duration: number) {
  const next = cues[index + 1]?.at;
  if (next) return next;
  return Number.isFinite(duration) && duration > cues[index].at ? duration : cues[index].at + 120;
}

function songOf(title: string, def: SetDef) {
  if (def.split === 'game') {
    const match = title.match(/^(.*?)\s+-\s+([\s\S]+)$/);
    if (!match) return { title, album: def.album, artists: def.artist };
    return { title: match[2].trim(), album: def.album, artists: match[1].trim() };
  }
  const parts = title.split(' - ').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 3) return { title: parts[0], album: parts.slice(1, -1).join(' - '), artists: parts[parts.length - 1] };
  if (parts.length === 2) return { title: parts[0], album: def.album, artists: parts[1] };
  return { title, album: def.album, artists: def.artist };
}

function SetsMenu({ onOpen }: { onOpen: (id: SetId) => void }) {
  const [index, setIndex] = useState(0);
  const rowRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') {
        onOpen(ORDER[index]);
        return;
      }
      setIndex((current) => {
        const next = current + (event.key === 'ArrowDown' ? 1 : -1);
        if (next < 0 || next >= ORDER.length) return current;
        return next;
      });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [index, onOpen]);

  return (
    <div className="ps-games sets-menu">
      <p className="kicker">SETS</p>
      {ORDER.map((id, item) => {
        const def = SETS[id];
        const Mark = def.Mark;
        return (
          <button
            key={id}
            type="button"
            ref={item === index ? rowRef : undefined}
            className={`ps-card skin-${id}${item === index ? ' on' : ''}`}
            onClick={() => onOpen(id)}
            onPointerEnter={() => setIndex(item)}
          >
            <Mark huge />
            <span className="ps-num">{def.numeral}</span>
            <small>SELECT</small>
          </button>
        );
      })}
    </div>
  );
}

function dragLevel(event: ReactPointerEvent<HTMLButtonElement>, onLevel: (value: number) => void) {
  event.stopPropagation();
  const node = event.currentTarget;
  const read = (clientX: number) => {
    const rect = node.getBoundingClientRect();
    onLevel(Math.min(1, Math.max(0, rect.width ? (clientX - rect.left) / rect.width : 0)));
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
}

function SetStage({
  def,
  api,
  playlists,
  level,
  onLevel,
  onAdd,
}: {
  def: SetDef;
  api: ScrowApi;
  playlists: { id: string; name: string }[];
  level: number;
  onLevel: (value: number) => void;
  onAdd: (song: { file: string; start: number; end: number; title: string; artists: string; album: string }, playlistId: string) => Promise<void>;
}) {
  const [src, setSrc] = useState('');
  const [film, setFilm] = useState('');
  const [note, setNote] = useState(def.fetching);
  const [played, setPlayed] = useState(0);
  const [listOn, setListOn] = useState(true);
  const [paused, setPaused] = useState(false);
  const [pick, setPick] = useState<null | { index: number; x: number; y: number }>(null);
  const [busy, setBusy] = useState('');
  const [volOpen, setVolOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const levelRef = useRef(level);
  levelRef.current = level;
  const rowRef = useRef<HTMLButtonElement>(null);
  const current = cueIndex(def.cues, played);
  const Mark = def.Mark;
  const Word = def.Word;

  useEffect(() => {
    let stop = false;
    setSrc('');
    setFilm('');
    setNote(def.fetching);
    setPlayed(0);
    setPaused(false);
    setPick(null);
    api.jungleFilm(def.url).then((saved) => {
      if (stop) return;
      setFilm(saved.file);
      setSrc(api.cacheUrl(saved.file));
      setNote('');
    }).catch((error) => {
      if (!stop) setNote(error instanceof Error ? error.message : 'The tape did not start.');
    });
    return () => { stop = true; };
  }, [def, api]);

  useEffect(() => {
    rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [current, src]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = level;
  }, [level, src]);

  return (
    <div className={`jungle-deck ${def.id}-deck`}>
      <div className="jungle-square">
        <div className="jungle-rail top" aria-hidden="true"><i /><i /><i /></div>
        <div className="jungle-rail left" aria-hidden="true">
          <span><i /><i /><i /></span>
          <b>{def.rail}</b>
        </div>
        <div className="jungle-rail right" aria-hidden="true"><span><i /><i /><i /></span></div>
        <div className="jungle-stage" onPointerDown={() => setPick(null)}>
          {src ? (
            <video
              ref={videoRef}
              className="tekken-film"
              src={src}
              autoPlay
              loop
              onLoadedMetadata={() => {
                if (videoRef.current) videoRef.current.volume = levelRef.current;
              }}
              onTimeUpdate={() => setPlayed(videoRef.current?.currentTime || 0)}
              onPlay={() => setPaused(false)}
              onPause={() => setPaused(true)}
            />
          ) : <p className="tekken-wait">{note}</p>}
          {listOn && (
            <div className="tekken-cues">
              {def.cues.map((cue, index) => (
                <button
                  key={`${cue.at}-${index}`}
                  ref={index === current ? rowRef : undefined}
                  className={index === current ? 'on' : ''}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    const video = videoRef.current;
                    if (!video) return;
                    video.currentTime = cue.at;
                    setPlayed(cue.at);
                    void video.play();
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const box = event.currentTarget.closest('.jungle-stage')?.getBoundingClientRect();
                    setPick({
                      index,
                      x: box ? event.clientX - box.left : 24,
                      y: box ? event.clientY - box.top : 24,
                    });
                  }}
                >
                  <b>{clock(cue.at)}</b>
                  <span>{cue.title}</span>
                </button>
              ))}
            </div>
          )}
          {pick && (
            <div className="tekken-menu" style={{ left: pick.x, top: pick.y }} onPointerDown={(event) => event.stopPropagation()}>
              <p>ADD TO PLAYLIST</p>
              {playlists.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="tekken-hit"
                  onClick={() => {
                    const cue = def.cues[pick.index];
                    const song = songOf(cue.title, def);
                    const end = cueEnd(def.cues, pick.index, videoRef.current?.duration || 0);
                    setPick(null);
                    if (!film) {
                      setNote('The mix is still downloading.');
                      return;
                    }
                    setBusy(song.title);
                    onAdd({ file: film, start: cue.at, end, ...song }, item.id)
                      .then(() => setBusy(''))
                      .catch((error) => {
                        setBusy('');
                        setNote(error instanceof Error ? error.message : 'Could not cut that song.');
                      });
                  }}
                >
                  {item.name}
                </button>
              ))}
              {playlists.length === 0 && <p>No Jungle playlist yet.</p>}
            </div>
          )}
          {busy && <p className="tekken-wait">Cutting {busy}…</p>}
          <div className="tekken-bar">
            <Mark />
            <button type="button" className="tekken-hit" aria-label={listOn ? 'Hide songs' : 'Show songs'} onClick={(event) => { event.stopPropagation(); setListOn((open) => !open); }}>
              <Word text={listOn ? 'HIDE' : 'LIST'} className="small" />
            </button>
            <span className="tekken-plate"><Word text={def.plate} className="small" /></span>
            <div className="set-vol">
              <button
                type="button"
                className="tekken-hit"
                aria-expanded={volOpen}
                aria-label={volOpen ? 'Hide volume' : 'Show volume'}
                onClick={(event) => { event.stopPropagation(); setVolOpen((open) => !open); }}
              >
                <Word text="VOL" className="small" />
              </button>
              {volOpen && (
                <>
                  <button
                    type="button"
                    className="set-meter"
                    role="slider"
                    aria-label="Volume"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(level * 100)}
                    style={{ ['--n' as string]: level }}
                    onPointerDown={(event) => dragLevel(event, onLevel)}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                      event.preventDefault();
                      event.stopPropagation();
                      onLevel(Math.min(1, Math.max(0, level + (event.key === 'ArrowRight' ? 0.05 : -0.05))));
                    }}
                  >
                    <i />
                  </button>
                  <em>{Math.round(level * 100)}</em>
                </>
              )}
            </div>
            <button
              type="button"
              className="tekken-hit"
              aria-label={paused ? 'Play' : 'Pause'}
              onClick={(event) => {
                event.stopPropagation();
                const video = videoRef.current;
                if (!video) return;
                if (video.paused) void video.play();
                else video.pause();
              }}
            >
              <Word text={paused ? 'PLAY' : 'PAUSE'} className="small" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Games({
  screen,
  api,
  playlists,
  level,
  onLevel,
  onOpen,
  onAdd,
}: {
  screen: 'list' | SetId;
  api: ScrowApi;
  playlists: { id: string; name: string }[];
  level: number;
  onLevel: (value: number) => void;
  onOpen: (id: SetId) => void;
  onAdd: (song: { file: string; start: number; end: number; title: string; artists: string; album: string }, playlistId: string) => Promise<void>;
}) {
  if (screen === 'list') return <SetsMenu onOpen={onOpen} />;
  return <SetStage def={SETS[screen]} api={api} playlists={playlists} level={level} onLevel={onLevel} onAdd={onAdd} />;
}
