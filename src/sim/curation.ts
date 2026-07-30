import type { GameState } from './types.ts';

/**
 * Design spec §7. Epoch 4 has no gradients, no structure and no production.
 * What remains is a bit budget, and proton decay shrinks it forever.
 *
 * Everything the game has accumulated now has a storage cost, and to keep the
 * clock running you must delete. The loop's only verb is *forget*.
 */
export interface Artifact {
  id: string;
  name: string;
  bits: number;
  /** What deleting it actually takes away, said plainly. */
  cost: string;
  /** The ending it produces if it is the last thing left. */
  ending: string;
  endingText: string;
}

export const ARTIFACTS: Artifact[] = [
  {
    id: 'demonMemory',
    name: "The demon's accumulated memory",
    bits: 32768,
    cost: 'Every measurement it ever made.',
    ending: 'The Demon',
    endingText:
      'You kept the memory. It is full, and there is no energy left to erase it. The last bit of the universe is a measurement of something that no longer exists.',
  },
  {
    id: 'eventLog',
    name: "One epoch's event log",
    bits: 16384,
    cost: 'The record of what happened, in order.',
    ending: 'The Log',
    endingText: 'You kept the log. Nobody will read it. It is, however, accurate.',
  },
  {
    id: 'upgradeTree',
    name: 'An upgrade tree',
    bits: 4096,
    cost: 'The design of everything you built.',
    ending: 'The Schematic',
    endingText:
      'You kept the engine design. There is nothing to build it from, and nothing to build it for, and it would work.',
  },
  {
    id: 'starNames',
    name: 'The names you gave the stars',
    bits: 2048,
    cost: 'What you called them.',
    ending: 'The Names',
    endingText: 'You kept the names. Nothing else. But they were called something.',
  },
  {
    id: 'runStats',
    name: 'Your own run statistics',
    bits: 1024,
    cost: 'How much work was done, and how much was lost.',
    ending: 'The Ledger',
    endingText:
      'You kept the statistics. The universe ends knowing exactly how much work was done, and exactly how much of it was wasted.',
  },
];

export const NOTHING_ENDING = {
  ending: 'Nothing',
  endingText:
    'You deleted everything, including the prompt that asked whether you were sure. There is nothing left to run the question on.',
};

export function artifactById(id: string): Artifact | undefined {
  return ARTIFACTS.find((a) => a.id === id);
}

/** Bits currently committed to storage. */
export function stored(s: GameState): number {
  return s.curation.kept.reduce((t, id) => t + (artifactById(id)?.bits ?? 0), 0);
}

/** Negative means the budget can no longer hold what you are keeping. */
export function headroom(s: GameState): number {
  return s.curation.budget - stored(s);
}

export function isOverCommitted(s: GameState): boolean {
  return headroom(s) < 0;
}

/**
 * Forget something. Permanent, and the content is genuinely gone from the
 * interface afterwards — the menu greys out, the log scrolls to blank.
 */
export function forget(s: GameState, id: string): boolean {
  const i = s.curation.kept.indexOf(id);
  if (i < 0) return false;
  s.curation.kept.splice(i, 1);
  if (s.curation.kept.length === 0) {
    s.curation.ending = NOTHING_ENDING.ending;
  }
  return true;
}

/**
 * §7.1. The ending is whatever occupies the last of the budget. Resolvable
 * once exactly one artifact remains and it fits, or once none do.
 */
export function resolveEnding(s: GameState): string | null {
  if (s.curation.kept.length === 0) return NOTHING_ENDING.ending;
  if (s.curation.kept.length === 1) {
    const a = artifactById(s.curation.kept[0]);
    if (a && s.curation.budget >= a.bits) return a.ending;
  }
  return null;
}

export function endingText(ending: string): string {
  if (ending === NOTHING_ENDING.ending) return NOTHING_ENDING.endingText;
  return ARTIFACTS.find((a) => a.ending === ending)?.endingText ?? '';
}

/**
 * §7.2. The kept artifact becomes a seed constant in the next universe.
 * Mechanically small. Narratively the entire game.
 */
export interface Seed {
  ending: string;
  effect: string;
}

export const SEED_EFFECTS: Record<string, string> = {
  'The Names': 'Cold reservoir begins 3× larger. Something in the sink remembers being named.',
  'The Schematic': 'ε begins at 0.35 instead of near nothing.',
  'The Demon': 'The demon begins with a full buffer you cannot yet afford to wipe.',
  'The Ledger': 'You keep a quarter of your Negentropy. The accounts carried over.',
  'The Log': 'Brown dwarf collisions arrive twice as heavy. You know where to look.',
  Nothing: 'Nothing carried over. This universe begins exactly as the first one did.',
};

/** Apply a seed to a freshly created state. */
export function applySeed(s: GameState, ending: string | null, omegaKept: number): void {
  if (!ending) return;
  s.progress.seed = ending;
  switch (ending) {
    case 'The Names':
      s.reservoirs.Cc *= 3;
      break;
    case 'The Schematic':
      s.plant.epsilon = Math.max(s.plant.epsilon, 0.35);
      break;
    case 'The Demon':
      s.demon.enabled = true;
      s.demon.bits = s.demon.capacity;
      s.demon.phase = 'erasing';
      s.demon.erasingLeft = s.demon.capacity;
      break;
    case 'The Ledger':
      s.currencies.omega += Math.floor(omegaKept * 0.25);
      break;
    case 'The Log':
      s.progress.spends['collisionRate'] = (s.progress.spends['collisionRate'] ?? 0) + 1;
      break;
    default:
      break;
  }
}
