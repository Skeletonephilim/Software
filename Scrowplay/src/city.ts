import type { Place, PlaceIcon, PlaceSong, PlaceStyle, Track } from './model';
import type { TasteMemory } from './taste-agent';

export const LOOKS: { style: PlaceStyle; icon: PlaceIcon; label: string }[] = [
  { style: 'drain', icon: 'rave', label: 'RAVE' },
  { style: 'trap', icon: 'house', label: 'TRAP' },
  { style: 'glyph', icon: 'chamber', label: 'CHAMBER' },
  { style: 'bunker', icon: 'bunker', label: 'BUNKER' },
  { style: 'garden', icon: 'garden', label: 'GARDEN' },
];

export const PLACE_COLOR: Record<PlaceStyle, string> = {
  drain: '#ff2a4a',
  trap: '#ffb000',
  glyph: '#c4b2ff',
  bunker: '#3ad7ff',
  garden: '#3dff9a',
};

const MADE = new Set(['drain', 'trap', 'garden', 'chambre', 'bunker']);

function stationArtists(names: string[]): PlaceSong[] {
  return names.map((name) => ({ id: `artist|${name.toLowerCase()}`, title: '', artists: name }));
}

/** Jungle edition stations. Seeds stay on instrumental jungle, drum and bass, breakcore, and the soundtrack lane. */
export const JUNGLE_PLACES: Place[] = [
  { id: 'jg-liquid', name: 'LIQUID TERMINAL', style: 'garden', icon: 'garden', x: 18, y: 26, pinned: true, songs: stationArtists(['Calibre', 'Logistics', 'Lenzman', 'Zero T', 'Visages']) },
  { id: 'jg-wire', name: 'JUNGLE WIRE', style: 'drain', icon: 'rave', x: 78, y: 22, pinned: true, songs: stationArtists(['LTJ Bukem', 'Omni Trio', '4hero', 'Peshay', 'Blu Mar Ten']) },
  { id: 'jg-amen', name: 'AMEN PIT', style: 'trap', icon: 'house', x: 46, y: 48, pinned: true, songs: stationArtists(['Remarc', 'Ray Keith', 'Venetian Snares', 'Enduser', 'The Flashbulb']) },
  { id: 'jg-night', name: 'NIGHT BUS', style: 'bunker', icon: 'bunker', x: 22, y: 74, pinned: true, songs: stationArtists(['Photek', 'Source Direct', 'Shoji Meguro', 'Seba', 'Hidden Agenda']) },
  { id: 'jg-roller', name: 'ROLLER LINK', style: 'glyph', icon: 'chamber', x: 80, y: 70, pinned: true, songs: stationArtists(['Ed Rush & Optical', 'Dillinja', 'Dom & Roland', 'Noisia', 'Keiichi Okabe']) },
];

export function isJungleStation(id: string) {
  return id.startsWith('jg-');
}

export function isMadePlace(id: string) {
  return !MADE.has(id);
}

export const CITY_BLOCKS = Array.from({ length: 42 }, (_, index) => {
  const col = index % 7;
  const row = Math.floor(index / 7);
  return {
    id: index,
    x: 6 + col * 34 + (row % 2) * 8,
    y: 8 + row * 26,
    w: 18 + (index % 3) * 5,
    h: 10 + (index % 2) * 5,
  };
});

function fold(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const PACKS: Record<string, { title: string; artists: string }[]> = {
  bladee: [
    { title: 'Be Nice 2 Me', artists: 'Bladee' },
    { title: 'Who Goes There', artists: 'Bladee' },
    { title: 'Sesame Syrup', artists: 'Bladee' },
  ],
  ecco2k: [
    { title: 'Peroxide', artists: 'Ecco2k' },
    { title: 'AAA Powerline', artists: 'Ecco2k' },
    { title: 'Fruit Bleed Juice', artists: 'Ecco2k' },
  ],
  'drain gang': [
    { title: 'Be Nice 2 Me', artists: 'Bladee' },
    { title: 'Peroxide', artists: 'Ecco2k' },
    { title: 'Lip Service', artists: 'Thaiboy Digital' },
  ],
  'thaiboy digital': [{ title: 'Lip Service', artists: 'Thaiboy Digital' }],
  'yung lean': [
    { title: 'Ginseng Strip 2002', artists: 'Yung Lean' },
    { title: 'Kyoto', artists: 'Yung Lean' },
  ],
  salem: [
    { title: 'King Night', artists: 'SALEM' },
    { title: 'Redlights', artists: 'SALEM' },
    { title: 'Sick', artists: 'SALEM' },
    { title: 'Starfall', artists: 'SALEM' },
  ],
  'varg²™': [{ title: 'Star', artists: 'Varg²™' }],
  varg: [{ title: 'Stockholm White', artists: 'Varg' }],
  '$uicideboy$': [
    { title: 'Paris', artists: '$uicideboy$' },
    { title: 'Kill Yourself (Part III)', artists: '$uicideboy$' },
    { title: '...And to Those I Love, Thanks for Sticking Around', artists: '$uicideboy$' },
    { title: 'O Pana!', artists: '$uicideboy$' },
  ],
  'lil peep': [
    { title: 'Star Shopping', artists: 'Lil Peep' },
    { title: 'Save That Shit', artists: 'Lil Peep' },
    { title: 'Benz Truck', artists: 'Lil Peep' },
    { title: 'Cobain', artists: 'Lil Peep' },
  ],
  'onda andar': [{ title: 'one way ticket', artists: 'ONDA ANDAR' }],
  earfzilla: [{ title: 'vintage vuitton', artists: 'earfzilla' }],
  future: [
    { title: 'Mask Off', artists: 'Future' },
    { title: 'Codeine Crazy', artists: 'Future' },
    { title: 'Wait for U', artists: 'Future' },
  ],
  'travis scott': [
    { title: 'SICKO MODE', artists: 'Travis Scott' },
    { title: 'FE!N', artists: 'Travis Scott' },
  ],
  drake: [{ title: "God's Plan", artists: 'Drake' }],
  vald: [
    { title: 'Désaccordé', artists: 'Vald' },
    { title: 'Poule', artists: 'Vald' },
  ],
  'koba lad': [
    { title: 'Train de vie', artists: 'Koba LaD' },
    { title: 'RR 9.1', artists: 'Koba LaD' },
  ],
};

const STYLE_PACK: Record<PlaceStyle, { title: string; artists: string }[]> = {
  drain: PACKS['drain gang'],
  trap: [
    { title: 'Mask Off', artists: 'Future' },
    { title: 'SICKO MODE', artists: 'Travis Scott' },
    { title: "God's Plan", artists: 'Drake' },
    { title: 'Lifestyle', artists: 'Young Thug' },
    { title: 'Drip Too Hard', artists: 'Gunna, Lil Baby' },
    { title: 'FE!N', artists: 'Travis Scott' },
  ],
  glyph: [
    { title: 'Désaccordé', artists: 'Vald' },
    { title: 'Poule', artists: 'Vald' },
    { title: 'Train de vie', artists: 'Koba LaD' },
    { title: 'RR 9.1', artists: 'Koba LaD' },
  ],
  bunker: [
    { title: 'Light of the Seven', artists: 'Ramin Djawadi' },
    { title: 'Megalovania', artists: 'Toby Fox' },
    { title: "A Cruel Angel's Thesis", artists: 'Yoko Takahashi' },
  ],
  garden: [
    { title: 'Plastic Love', artists: 'Mariya Takeuchi' },
    { title: 'Sparkle', artists: 'RADWIMPS' },
    { title: 'Night Owl', artists: 'GALTURE' },
  ],
};

export function slate(artists: string[], style: PlaceStyle, library: Track[], memory?: TasteMemory): PlaceSong[] {
  const seen = new Set<string>();
  const out: PlaceSong[] = [];
  const push = (title: string, who: string) => {
    const id = `${fold(title)}|${fold(who)}`;
    if (!title || seen.has(id) || out.length >= 8) return;
    seen.add(id);
    out.push({ id, title, artists: who });
  };
  const wanted = new Set(artists.map(fold).filter(Boolean));
  for (const song of Object.values(memory?.songs || {})) {
    const who = fold((song.artists || '').split(',')[0] || '');
    if (wanted.has(who) || wanted.has(fold(song.artists || ''))) push(song.title, song.artists);
  }
  for (const track of library) {
    if (out.length >= 8) break;
    if (track.artists.some((name) => wanted.has(fold(name)))) push(track.title, track.artists.join(', '));
  }
  for (const artist of artists) {
    for (const song of PACKS[fold(artist)] || []) push(song.title, song.artists);
  }
  if (out.length < 4) {
    for (const song of STYLE_PACK[style] || []) push(song.title, song.artists);
  }
  return out;
}

const AFFINITY: Record<PlaceStyle, Record<PlaceStyle, number>> = {
  drain: { drain: 1, garden: 0.55, glyph: 0.15, bunker: -0.2, trap: -0.55 },
  trap: { trap: 1, bunker: 0.2, glyph: -0.2, garden: -0.35, drain: -0.55 },
  glyph: { glyph: 1, garden: 0.6, bunker: 0.15, drain: 0.1, trap: -0.25 },
  bunker: { bunker: 1, glyph: 0.2, trap: 0.2, garden: -0.1, drain: -0.25 },
  garden: { garden: 1, glyph: 0.6, drain: 0.5, bunker: -0.05, trap: -0.4 },
};

export function nearSimilar(places: Pick<Place, 'x' | 'y' | 'style'>[], style: PlaceStyle, fallback: { x: number; y: number }) {
  const kin = places.filter((place) => AFFINITY[style][place.style] > 0.4);
  const anchor = kin[0] || places.find((place) => place.style === style);
  if (!anchor) return fallback;
  return {
    x: Math.min(226, Math.max(12, fallback.x * 0.55 + (anchor.x + 24) * 0.45)),
    y: Math.min(156, Math.max(12, fallback.y * 0.55 + anchor.y * 0.45)),
  };
}

export function driftPlaces<T extends Pick<Place, 'id' | 'style' | 'x' | 'y' | 'pinned' | 'heat'>>(places: T[], activeId: string): T[] {
  return places.map((place) => {
    const heat = Math.max(0, Math.min(1, (place.heat || 0) * 0.96 + (place.id === activeId ? 0.16 : 0)));
    if (place.pinned) return { ...place, heat };
    let x = place.x;
    let y = place.y;
    for (const other of places) {
      if (other.id === place.id) continue;
      const pull = AFFINITY[place.style][other.style];
      const dx = other.x - place.x;
      const dy = other.y - place.y;
      const dist = Math.hypot(dx, dy) || 1;
      const step = (pull > 0 ? 0.05 * pull : 0.035 * pull) * 16;
      x += (dx / dist) * step;
      y += (dy / dist) * step;
    }
    return {
      ...place,
      heat,
      x: Math.min(226, Math.max(10, x)),
      y: Math.min(156, Math.max(10, y)),
    };
  });
}
