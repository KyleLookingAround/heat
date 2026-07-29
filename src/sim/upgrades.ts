import type { GameState } from './types.ts';

export type Panel = 'plant' | 'thermal' | 'information' | 'material';

export interface Upgrade {
  id: string;
  name: string;
  panel: Panel;
  /** Act at which this becomes visible. One system at a time (§8). */
  act: number;
  base: number;
  growth: number;
  max: number;
  blurb: string;
  /** Optional extra gate beyond the act. */
  gate?: (s: GameState) => boolean;
}

/**
 * The Work economy. Costs are geometric; the interesting balance is not the
 * curve but which upgrade makes things *worse* somewhere else, which most of
 * these do.
 */
export const UPGRADES: Upgrade[] = [
  // ---- Act I: the plant ------------------------------------------------
  {
    id: 'burner',
    name: 'Burner Grade',
    panel: 'plant',
    act: 1,
    base: 220e3,
    growth: 2.4,
    max: 40,
    blurb: 'Joules per unit of fuel. Raises Th, which lowers η. That is the game.',
  },
  {
    id: 'feed',
    name: 'Feed Rate',
    panel: 'plant',
    act: 1,
    base: 400e3,
    growth: 2.2,
    max: 40,
    blurb: 'Maximum sustainable burn. More heat in per second.',
  },
  {
    id: 'boiler',
    name: 'Boiler Coupling',
    panel: 'plant',
    act: 1,
    base: 600e3,
    growth: 2.5,
    max: 30,
    blurb: 'W·K⁻¹ from the hot reservoir into the engine. Pulls Th down toward Tc.',
  },
  {
    id: 'turbine',
    name: 'Turbine Finish',
    panel: 'plant',
    act: 1,
    base: 1.2e6,
    growth: 3.0,
    max: 25,
    blurb: 'Isentropic efficiency ε_iso. Approaches its cap and never reaches it.',
  },
  {
    id: 'harvester',
    name: 'Fuel Harvester',
    panel: 'plant',
    act: 1,
    base: 300e3,
    growth: 2.3,
    max: 30,
    blurb: 'Fuel units per second while the panel is open.',
  },
  {
    id: 'tank',
    name: 'Fuel Buffer',
    panel: 'plant',
    act: 1,
    base: 900e3,
    growth: 2.8,
    max: 25,
    blurb: 'Tank capacity. Offline you burn what you buffered — this is how long you last.',
  },
  {
    id: 'hotMass',
    name: 'Hot Reservoir Mass',
    panel: 'plant',
    act: 1,
    base: 1.5e6,
    growth: 2.6,
    max: 25,
    blurb: 'C_h. Slower to heat, slower to crash. Thermal inertia cuts both ways.',
  },

  // ---- Act II: thermal management --------------------------------------
  {
    id: 'radiator',
    name: 'Radiator Area',
    panel: 'thermal',
    act: 2,
    base: 2.0e6,
    growth: 2.35,
    max: 60,
    blurb: 'A_rad, in m². Also mass: every panel costs you joules per kelvin of Th.',
  },
  {
    id: 'coating',
    name: 'Emissive Coating',
    panel: 'thermal',
    act: 2,
    base: 4.0e6,
    growth: 3.2,
    max: 6,
    blurb: 'Radiator emissivity ε. Small numbers, fourth-power leverage.',
  },
  {
    id: 'coldMass',
    name: 'Cold Reservoir Mass',
    panel: 'thermal',
    act: 2,
    base: 3.0e6,
    growth: 2.6,
    max: 25,
    blurb: 'C_c. Damps Tc excursions. Makes the dead zone slower in both directions.',
  },
  {
    id: 'heatPump',
    name: 'Heat Pump Quality',
    panel: 'thermal',
    act: 2,
    base: 6.0e6,
    growth: 3.1,
    max: 20,
    blurb: 'Fraction of Carnot COP. Below ambient the cost still goes superlinear.',
  },

  // ---- Act III: divergence ---------------------------------------------
  {
    id: 'bandwidth',
    name: 'Phase Band Control',
    panel: 'plant',
    act: 3,
    base: 8.0e7,
    growth: 3.4,
    max: 10,
    blurb: 'Widens the latent-heat band. Holding it is still on you.',
  },
  {
    id: 'stages',
    name: 'Bottoming Stage',
    panel: 'plant',
    act: 3,
    base: 4.0e8,
    growth: 8.0,
    max: 6,
    blurb: 'A second engine on the first one’s exhaust. Costs radiator area and cracks faster.',
  },
  {
    id: 'sorter',
    name: 'Demon Sorter',
    panel: 'information',
    act: 3,
    base: 2.0e8,
    growth: 3.2,
    max: 20,
    blurb: 'Bits per joule, as a fraction of the Landauer bound.',
  },
  {
    id: 'buffer',
    name: 'Sorted-State Buffer',
    panel: 'information',
    act: 3,
    base: 3.0e8,
    growth: 3.0,
    max: 20,
    blurb: 'How many bits you can hold before the sorter stalls.',
  },
  {
    id: 'shield',
    name: 'Noise Shielding',
    panel: 'information',
    act: 3,
    base: 5.0e8,
    growth: 3.4,
    max: 15,
    blurb: 'Slows dI/dt = −k·Tc·I. Never stops it.',
  },
  {
    id: 'alloy',
    name: 'Creep-Resistant Alloy',
    panel: 'material',
    act: 3,
    base: 1.5e8,
    growth: 3.0,
    max: 20,
    blurb: 'Raises the activation temperature and blunts fatigue.',
  },
  {
    id: 'repairRig',
    name: 'Repair Rig',
    panel: 'material',
    act: 3,
    base: 1.0e8,
    growth: 2.8,
    max: 20,
    blurb: 'Integrity restored per joule routed to Repair.',
  },

  // ---- Act V: manufacturing cold ---------------------------------------
  {
    id: 'cryo',
    name: 'Cryogenic Stack',
    panel: 'thermal',
    act: 5,
    base: 5.0e11,
    growth: 4.0,
    max: 25,
    blurb: 'Dilution, laser cooling, adiabatic demagnetisation. Captures cold-exergy below sink.',
  },
];

export function upgradeCost(u: Upgrade, level: number): number {
  return u.base * Math.pow(u.growth, level);
}

export function canSee(u: Upgrade, s: GameState): boolean {
  if (s.progress.act < u.act) return false;
  return u.gate ? u.gate(s) : true;
}

export function buyUpgrade(s: GameState, id: string): boolean {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u || !canSee(u, s)) return false;
  const level = s.upgrades[id] ?? 0;
  if (level >= u.max) return false;
  const cost = upgradeCost(u, level);
  if (s.buffers.work < cost) return false;
  s.buffers.work -= cost;
  s.upgrades[id] = level + 1;
  return true;
}
