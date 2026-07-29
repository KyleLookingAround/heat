import { T_AMB_BASE } from './constants.ts';
import type { GameState } from './types.ts';

export type Branch = 'efficiency' | 'throughput' | 'information' | 'remediation';

export interface TreeNode {
  id: string;
  name: string;
  branch: Branch;
  base: number;
  growth: number;
  max: number;
  blurb: string;
}

/**
 * The Negentropy tree. Bought with what a Scram grants, kept across Scrams,
 * wiped by a Recurrence.
 *
 * Remediation is not optional content. Without a way to buy T_amb back down,
 * the ratchet is a one-way trip to a save that cannot be finished (§6, §8).
 */
export const NEGENTROPY_TREE: TreeNode[] = [
  {
    id: 'polish',
    name: 'Blade Polish',
    branch: 'efficiency',
    base: 2,
    growth: 1.8,
    max: 8,
    blurb: 'Raises the ceiling ε_iso may approach. The cap stays below 1 forever.',
  },
  {
    id: 'surface',
    name: 'Surface Treatment',
    branch: 'efficiency',
    base: 3,
    growth: 1.9,
    max: 12,
    blurb: '+15% radiator area per level, without the mass penalty.',
  },
  {
    id: 'lean',
    name: 'Lean Plant',
    branch: 'efficiency',
    base: 4,
    growth: 2.0,
    max: 12,
    blurb: '−5% standing parasitic load. Directly widens the spiral’s margin.',
  },
  {
    id: 'calorific',
    name: 'Fuel Refinement',
    branch: 'throughput',
    base: 2,
    growth: 1.75,
    max: 15,
    blurb: '+20% joules per fuel unit.',
  },
  {
    id: 'flow',
    name: 'Flow Geometry',
    branch: 'throughput',
    base: 3,
    growth: 1.85,
    max: 15,
    blurb: '+12% boiler coupling. Pulls Th down, holds throughput up.',
  },
  {
    id: 'sorting',
    name: 'Sorting Discipline',
    branch: 'information',
    base: 4,
    growth: 1.9,
    max: 12,
    blurb: 'Better bits per joule, and a smaller markup when you spend them.',
  },
  {
    id: 'capacity',
    name: 'Buffer Depth',
    branch: 'information',
    base: 3,
    growth: 1.85,
    max: 12,
    blurb: '+25% sorted-state capacity. Longer bursts before saturation.',
  },
  {
    id: 'quiet',
    name: 'Quiet Running',
    branch: 'information',
    base: 5,
    growth: 2.0,
    max: 10,
    blurb: '−6% thermal noise decay. The buffer survives a hotter Tc.',
  },
  {
    id: 'remediation',
    name: 'Remediation',
    branch: 'remediation',
    base: 6,
    growth: 1.6,
    max: 200,
    blurb: 'Draws T_amb back down by 0.35 K. The only thing that unwinds the ratchet.',
  },
  {
    id: 'scrubbers',
    name: 'Scrubber Array',
    branch: 'remediation',
    base: 12,
    growth: 2.2,
    max: 10,
    blurb: '−12% of the T_amb rise a Scram inflicts. Cheaper than cleaning up after.',
  },
];

export interface StructureNode {
  id: string;
  name: string;
  cost: number;
  blurb: string;
  max: number;
}

/**
 * Structure unlocks whole systems, not multipliers (§6). One Recurrence
 * should change what the game *is*, not how fast the same game goes.
 */
export const STRUCTURE_TREE: StructureNode[] = [
  {
    id: 'headStart',
    name: 'Retained Sink Tier',
    cost: 1,
    max: 3,
    blurb: 'Begin each Recurrence one rung further up the sink ladder.',
  },
  {
    id: 'secondDemon',
    name: 'Second Demon',
    cost: 2,
    max: 3,
    blurb: 'A parallel sorter: deeper buffer, cheaper bypass markup.',
  },
  {
    id: 'foundry',
    name: 'Standing Foundry',
    cost: 2,
    max: 4,
    blurb: '+25% burn ceiling and boiler coupling, from tick zero.',
  },
  {
    id: 'reserve',
    name: 'Strategic Reserve',
    cost: 1,
    max: 4,
    blurb: '+30% fuel buffer. Offline runs stretch further.',
  },
  {
    id: 'negativeTemp',
    name: 'Population Inversion',
    cost: 5,
    max: 1,
    blurb: 'Negative-temperature states: the hot reservoir may exceed its own fluid ceiling without penalty.',
  },
];

export function treeCost(node: TreeNode, level: number): number {
  return Math.ceil(node.base * Math.pow(node.growth, level));
}

export function buyNegentropy(s: GameState, id: string): boolean {
  const node = NEGENTROPY_TREE.find((n) => n.id === id);
  if (!node) return false;
  const level = s.negentropyTree[id] ?? 0;
  if (level >= node.max) return false;
  const cost = treeCost(node, level);
  if (s.progress.negentropy < cost) return false;
  s.progress.negentropy -= cost;
  s.negentropyTree[id] = level + 1;
  if (id === 'remediation') {
    // Remediation moves the ratchet the other way — the only thing that does.
    const before = s.reservoirs.Tamb;
    s.reservoirs.Tamb = Math.max(T_AMB_BASE, s.reservoirs.Tamb - 0.35);
    s.progress.ambRise = Math.max(0, s.progress.ambRise - (before - s.reservoirs.Tamb));
  }
  return true;
}

export function buyStructure(s: GameState, id: string): boolean {
  const node = STRUCTURE_TREE.find((n) => n.id === id);
  if (!node) return false;
  const level = s.structureTree[id] ?? 0;
  if (level >= node.max) return false;
  if (s.progress.structure < node.cost) return false;
  s.progress.structure -= node.cost;
  s.structureTree[id] = level + 1;
  return true;
}
