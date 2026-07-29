import { AUDIT_EPSILON } from './constants.ts';
import type { EntropyLedger } from './types.ts';

export interface AuditGroup {
  id: string;
  label: string;
  value: number;
  /** Why this group is required to be non-negative. */
  law: string;
}

/**
 * The entropy audit, grouped the way the physics actually couples.
 *
 * Most terms stand alone and must each be ≥ 0. The exceptions are the engine,
 * the information store and the parasitic dissipation, which are three views
 * of one exchange: sorting drives S_info negative and is paid for by the
 * compute heat, and Carnot bypass drives the engine term negative and is paid
 * for by the bits it burns. Audited together, they are never negative either.
 */
export function auditGroups(l: EntropyLedger): AuditGroup[] {
  return [
    { id: 'combustion', label: 'Combustion', value: l.combustion, law: 'Q_in / Th, fuel exergy degraded to heat' },
    {
      id: 'coupled',
      label: 'Engine + Information',
      value: l.engine + l.information + l.parasitic,
      law: 'Carnot bypass is paid for in bits; bits are paid for in dissipation',
    },
    { id: 'casing', label: 'Casing Loss', value: l.casing, law: 'Q·(1/T_sink − 1/Th), the ceiling on Th' },
    { id: 'radiator', label: 'Radiator', value: l.radiator, law: 'Q·(1/T_sink − 1/Tc), non-negative in both directions' },
    { id: 'heatPump', label: 'Heat Pump', value: l.heatPump, law: 'COP ≤ ε_hp · Tc/(T_rej − Tc) < Carnot COP' },
    { id: 'erasure', label: 'Landauer Erasure', value: l.erasure, law: 'E = N·k_B·Tc·ln2, dumped as heat' },
    { id: 'leak', label: 'Integrity Leak', value: l.leak, law: 'Th → Tc conduction through a compromised boundary' },
  ];
}

export interface Violation {
  group: string;
  value: number;
}

/** Returns every group that went negative beyond floating-point tolerance. */
export function audit(l: EntropyLedger, eps = AUDIT_EPSILON): Violation[] {
  const out: Violation[] = [];
  for (const g of auditGroups(l)) {
    if (g.value < -eps) out.push({ group: g.id, value: g.value });
  }
  if (l.total < -eps) out.push({ group: 'total', value: l.total });
  return out;
}

export function addLedger(acc: EntropyLedger, l: EntropyLedger): void {
  acc.combustion += l.combustion;
  acc.engine += l.engine;
  acc.casing += l.casing;
  acc.radiator += l.radiator;
  acc.heatPump += l.heatPump;
  acc.parasitic += l.parasitic;
  acc.erasure += l.erasure;
  acc.information += l.information;
  acc.leak += l.leak;
  acc.total += l.total;
}

export function emptyLedger(): EntropyLedger {
  return {
    combustion: 0,
    engine: 0,
    casing: 0,
    radiator: 0,
    heatPump: 0,
    parasitic: 0,
    erasure: 0,
    information: 0,
    leak: 0,
    total: 0,
  };
}
