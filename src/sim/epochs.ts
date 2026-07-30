import type { EpochId, MechanicId } from './types.ts';

export interface Palette {
  /** Page ground. */
  bg: string;
  /** Panel ground. */
  panel: string;
  /** Body text. */
  ink: string;
  /** Secondary text. */
  inkDim: string;
  /** Tertiary text, hairlines. */
  inkFaint: string;
  /** The single accent. */
  accent: string;
  /** Rules and gauge furniture. */
  rule: string;
  /** Warning. Desaturates along with everything else. */
  warn: string;
}

export interface Epoch {
  id: EpochId;
  name: string;
  /** Cosmic time this epoch begins at, years. */
  startYear: number;
  /** Cosmic time it ends at, years. Display only. */
  endYear: number;
  /** Years of cosmic time per 100 ms tick. */
  tickYears: number;
  /** Lifetime entropy required to enter. */
  gate: number;
  /** Mechanics this epoch deletes on entry. */
  removes: MechanicId[];
  palette: Palette;
  /** Shown on the ADVANCE confirmation. */
  epitaph: string;
}

/**
 * Design spec §5. The table is the game's spine: each row removes mechanics
 * and never adds any, the tick scale grows by twenty orders of magnitude, and
 * the palette loses saturation until it is grey on black.
 */
export const EPOCHS: Record<EpochId, Epoch> = {
  1: {
    id: 1,
    name: 'Stellar',
    startYear: 1e6,
    endYear: 1e14,
    tickYears: 1,
    gate: 0,
    removes: [],
    palette: {
      bg: '#efe9dd',
      panel: '#f7f3ea',
      ink: '#241f18',
      inkDim: '#6b6255',
      inkFaint: '#a49a89',
      accent: '#8a5a12',
      rule: '#c9bfab',
      warn: '#9c3316',
    },
    epitaph: 'Stars burn. Everything you will ever build, you build now.',
  },
  2: {
    id: 2,
    name: 'Degenerate',
    startYear: 1e14,
    endYear: 1e40,
    tickYears: 1e10,
    gate: 1e9,
    removes: ['fusion', 'starEngines', 'radiators'],
    palette: {
      bg: '#1b2027',
      panel: '#232a33',
      ink: '#cfd8e2',
      inkDim: '#8794a3',
      inkFaint: '#4f5b68',
      accent: '#9fc4e8',
      rule: '#37414d',
      warn: '#c96a52',
    },
    epitaph: 'The last star has gone out. Nothing is being made any more.',
  },
  3: {
    id: 3,
    name: 'Black Hole',
    startYear: 1e40,
    endYear: 1e100,
    tickYears: 1e30,
    gate: 1e24,
    removes: ['heatEngines', 'demon', 'collisions'],
    palette: {
      bg: '#0d0a12',
      panel: '#161020',
      ink: '#b6a8c9',
      inkDim: '#6f6382',
      inkFaint: '#3d3550',
      accent: '#9a72d4',
      rule: '#2a2338',
      warn: '#7d5a9c',
    },
    epitaph: 'There are no gradients left to run an engine on. Only the holes remain.',
  },
  4: {
    id: 4,
    name: 'Dark',
    startYear: 1e100,
    endYear: Infinity,
    tickYears: 1e90,
    gate: 1e60,
    removes: ['holes', 'hawking', 'production'],
    palette: {
      bg: '#000000',
      panel: '#0a0a0a',
      ink: '#8c8c8c',
      inkDim: '#565656',
      inkFaint: '#2e2e2e',
      accent: '#a8a8a8',
      rule: '#1c1c1c',
      warn: '#767676',
    },
    epitaph: 'Nothing is produced. What is left is what you remember, and a budget for it.',
  },
};

export const EPOCH_ORDER: EpochId[] = [1, 2, 3, 4];

/** Mechanics present at the start, before any epoch has deleted anything. */
export const ALL_MECHANICS: MechanicId[] = [
  'fusion',
  'starEngines',
  'radiators',
  'heatEngines',
  'demon',
  'holes',
  'collisions',
  'hawking',
  'production',
  'curation',
];

/**
 * What a given epoch still has. Cumulative: mechanics removed by any earlier
 * epoch stay removed, because there is no going back (§5.1).
 *
 * Two mechanics arrive rather than leave — `hawking` becomes the sole energy
 * source in Epoch 3 and `curation` is all that is left in Epoch 4 — but
 * neither is a new panel so much as the remains of an old one: Hawking
 * radiation is the black-hole panel with its deposit half deleted, and
 * curation is the save file with a budget attached.
 */
export function mechanicsAt(epoch: EpochId): Set<MechanicId> {
  const gone = new Set<MechanicId>();
  for (const id of EPOCH_ORDER) {
    if (id > epoch) break;
    for (const m of EPOCHS[id].removes) gone.add(m);
  }
  const live = new Set<MechanicId>();
  for (const m of ALL_MECHANICS) if (!gone.has(m)) live.add(m);
  // Epoch-scoped mechanics that are dormant until their epoch arrives.
  if (epoch < 2) live.delete('collisions');
  if (epoch < 3) live.delete('hawking');
  if (epoch < 4) live.delete('curation');
  return live;
}

export function removedBy(epoch: EpochId): MechanicId[] {
  return EPOCHS[epoch].removes;
}

/** Human labels for the ADVANCE confirmation, which must be specific (§5.1). */
export const MECHANIC_LABELS: Record<MechanicId, string> = {
  fusion: 'Fusion — the hot reservoir stops being replenished',
  starEngines: 'Star engines — no more stellar-scale throughput tiers',
  radiators: 'Radiators — the cold reservoir can no longer be grown',
  heatEngines: 'Heat engines — all of them, permanently',
  demon: "Maxwell's demon — buffer, sorting and erasure",
  holes: 'Black hole deposits — nothing more can be banked',
  collisions: 'Brown dwarf collisions',
  hawking: 'Hawking radiation as an energy source',
  production: 'Production. All of it.',
  curation: 'Curation',
};

/** The next epoch, or null at the end of time. */
export function nextEpoch(epoch: EpochId): EpochId | null {
  const i = EPOCH_ORDER.indexOf(epoch);
  return i >= 0 && i < EPOCH_ORDER.length - 1 ? EPOCH_ORDER[i + 1] : null;
}

export function canAdvance(epoch: EpochId, S: number): boolean {
  const next = nextEpoch(epoch);
  return next !== null && S >= EPOCHS[next].gate;
}
