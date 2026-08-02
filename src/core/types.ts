// Domain types for Culvert.
//
// The whole game hangs off one idea: there is a TRUE river state, and there is
// what the player is able to OBSERVE of it. Covering the channel buys land and
// destroys observation. These types keep that split explicit — nothing in the
// shell is allowed to read a `true*` field directly.

export type Cover = 'open' | 'culverted';

export type BuildingKind = 'market' | 'hatworks' | 'dwelling';

export type Building = {
  readonly kind: BuildingKind;
  /** 0 = street level (Underbanks), 1 = Upperbanks storey. */
  readonly storey: number;
};

export type Gauge = {
  /** 1 = freshly calibrated, 0 = wholly untrustworthy. Never fails outright. */
  readonly condition: number;
  /** Fixed per gauge, so a given gauge always lies in its own characteristic way. */
  readonly seed: number;
};

export type Cellar = {
  /** Sandstone cellars add storage but drown when the column above overtops. */
  readonly capacity: number;
};

export type Segment = {
  readonly index: number;
  readonly cover: Cover;
  /** TRUE water depth in metres. Never render this directly. */
  readonly depth: number;
  /** Deposited silt in metres, stealing conveyance from the bottom up. */
  readonly silt: number;
  readonly gauge: Gauge | null;
  readonly buildings: readonly Building[];
  readonly cellar: Cellar | null;
  /** 0..1 structural damage from flooding. Suppresses output until repaired. */
  readonly damage: number;
  /** Ticks since this segment last overtopped, for render + scoring. */
  readonly ticksSinceFlood: number;
};

export type Weather = {
  /** Rain in transit through the catchment. Index 0 is furthest from town. */
  readonly catchment: readonly number[];
  /** Current storm intensity driving new rainfall. */
  readonly intensity: number;
  /** Ticks left in the current weather regime. */
  readonly regimeTicks: number;
  readonly seed: number;
};

export type Resources = {
  readonly coin: number;
  readonly hats: number;
  readonly stone: number;
};

export type Unlock = 'underbanks' | 'hatting' | 'upperbanks' | 'viaduct';

export type Progress = {
  readonly unlocked: readonly Unlock[];
  /** Persistent across resets: what the town learned from drowning. */
  readonly records: number;
  readonly hatsExportedTotal: number;
  /** Distinct flood episodes — what the player sees. */
  readonly floodsSurvived: number;
  /** Cumulative metres of overtopping. The honest severity measure: a town
   *  that never dries out logs few episodes but drowns continuously. */
  readonly floodExcessTotal: number;
};

export type GameState = {
  readonly tick: number;
  readonly segments: readonly Segment[];
  readonly weather: Weather;
  readonly resources: Resources;
  readonly progress: Progress;
  /** Rolling log of things the player should know happened. */
  readonly events: readonly GameEvent[];
};

export type GameEvent = {
  readonly tick: number;
  readonly kind: 'flood' | 'build' | 'cover' | 'gauge' | 'unlock' | 'sale' | 'note';
  readonly text: string;
};

// ---------------------------------------------------------------------------
// Observation — the only shape the shell is permitted to render.
// ---------------------------------------------------------------------------

export type Reading =
  | { readonly kind: 'seen'; readonly depth: number }
  | { readonly kind: 'gauged'; readonly reading: number; readonly condition: number }
  | { readonly kind: 'unknown' };

export type ObservedSegment = {
  readonly index: number;
  readonly cover: Cover;
  readonly reading: Reading;
  /** Freeboard is known from the survey even when depth is not. */
  readonly freeboard: number;
  readonly capacity: number;
  readonly buildings: readonly Building[];
  readonly cellar: Cellar | null;
  readonly damage: number;
  readonly ticksSinceFlood: number;
  readonly hasGauge: boolean;
  readonly siltVisible: number | null;
};

export type ObservedState = {
  readonly tick: number;
  readonly segments: readonly ObservedSegment[];
  /** Rain is visible over the hills — the one thing you can always see coming. */
  readonly catchment: readonly number[];
  readonly resources: Resources;
  readonly progress: Progress;
  readonly events: readonly GameEvent[];
  readonly labour: { readonly used: number; readonly total: number };
  readonly hatRate: number;
  readonly coinRate: number;
  readonly storage: number;
};
