# Culvert

An incremental game about burying a river to build a town on top of it.

Stockport is where the Tame and the Goyt meet and become the Mersey, and where
the town then paved the river over to build Merseyway on top of it. That is the
whole game. You cover spans of river to win buildable land, and every span you
cover is a span you can no longer see.

```
npm install
npm run dev
```

## The idea

Covering a span does three things at once:

1. **Gives you land.** A covered span carries two building plots; an open bank
   carries one.
2. **Takes away sight.** An open span shows you its actual water depth. A
   covered span shows you a gauge reading, or nothing at all.
3. **Makes the channel worse.** A culvert's roof sits lower than the natural
   banks, and its bore is narrower, so it holds less water and passes less.

So the town gets richer and blinder together, and the flooding you eventually
suffer is a consequence of having optimised away your own instrumentation.

The win condition makes this explicit: **the viaduct will not be signed off
until eight of the twelve spans are covered.** To finish the game you must bury
two thirds of the river.

### Gauges are the sharp bit

A neglected gauge does not fail loudly. It reports a plausible number that is
smoothly, quietly wrong, and the error grows with the *square* of neglect — so
gauges feel fine, feel fine, then are suddenly worthless.

This is deliberate. A jittering readout reads as "broken instrument" and the
player discounts it; that is not interesting. A reading that wanders slowly away
from the truth keeps being believed right up until the water is in the cellar.
The drift is two octaves of smooth value noise, seeded per gauge, so each
instrument lies in its own characteristic way. See `core/rng.ts`.

You can always see a gauge's calibration. The trap is that watching twelve of
them costs money, so you stop looking.

## The load-bearing invariant

In `core/config.ts`:

```ts
export const CULVERT_CAPACITY_FACTOR = 0.62;
export const SCOUR_THRESHOLD = 0.68;
```

`SCOUR_THRESHOLD` sits deliberately just *above* `CULVERT_CAPACITY_FACTOR`.

Siltation is driven by flow measured against a fixed reference, not against each
segment's own capacity. An open channel in storm reaches ~0.9 and flushes itself
clean. A culvert's outflow is capped at 0.62 of base capacity by its own
constriction, so it can never reach 0.68 however hard it runs — it is physically
incapable of self-cleaning. It silts up forever, and the only cure is paying a
gang to go in and dig blind.

This is not a hardcoded penalty on culverts. It falls out of the geometry.
**Change either number and the central mechanic breaks.**

(The first version of this measured flow relative to each segment's own capacity,
which meant a backed-up culvert read as "fast" and scoured itself clean. Open
channels silted more than covered ones — exactly backwards. The test that caught
it is still in the suite.)

## Architecture

Functional core, imperative shell.

```
src/
  core/            pure, no DOM, no time, no randomness that isn't seeded
    types.ts       domain types, including the observation types
    config.ts      every tunable number in the game
    rng.ts         seeded PRNG + smooth value noise for gauge drift
    hydrology.ts   routing, siltation, overtopping, weather
    economy.ts     plots, production, labour, cost curves, unlocks
    actions.ts     player actions as (state, action) -> state
    sim.ts         the single tick reducer
    observe.ts     the seam: GameState -> ObservedState
  shell/           everything impure
    canvas.ts      the cross-section renderer
    panels.ts      DOM panels
    format.ts      number formatting
  main.ts          game loop, input, canvas sizing, persistence
  test/
    sim.test.ts    39 assertions on the core
    render.test.ts 28 assertions on the render layer
    harness.ts     minimal DOM + strict canvas stub
    pacing.ts      difficulty-curve instrument (not a test)
```

### The observation seam

`observe.ts` is the only bridge between what is true and what the player knows.
The shell renders `ObservedState` and has no access to `GameState`'s true
depths — not by convention, but because the types don't carry them:

```ts
type Reading =
  | { kind: 'seen';    depth: number }                       // open channel
  | { kind: 'gauged';  reading: number; condition: number }  // covered + gauge
  | { kind: 'unknown' }                                      // covered, blind
```

If you add a feature, resist the urge to reach past this. The moment the
renderer can see true depth, the game stops being about anything.

## Testing

```
npm test        # core simulation
npm run pacing  # difficulty curve readout
```

Both run under Node's type stripping, so they need no build step and no test
framework — the core is pure, so assertions are enough.

`npm run pacing` plays the game two ways (careless and diligent) across three
seeds and prints when each unlock lands, how much water got into the streets,
and whether an untouched river reaches silt equilibrium. Use it after any balance
change. Current numbers:

| | Underbanks | Hatting | Upperbanks | Viaduct | Water into streets |
|---|---|---|---|---|---|
| careless | ~1:45 | ~3:00 | ~6:00 | ~12:00 | ~4,600m |
| diligent | ~2:25 | ~4:30 | ~9:20 | ~14:00 | ~1,300m |

Maintenance cuts flooding by about 70% and the diligent player exports *more*
despite reaching every unlock later. An untouched open river settles at ~0.16m
of silt and essentially never floods.

Note that flood **severity** (cumulative metres of overtopping) is the honest
measure, not the episode count. A town that never dries out logs very few
distinct episodes while drowning continuously.

## Deploying

`vite.config.ts` sets `base: './'` so the build works from a subpath. Push to
`main` and the included workflow publishes to GitHub Pages; enable Pages with
"GitHub Actions" as the source in repository settings.

## Controls

- **Click** a span to select it, **Escape** to deselect
- **← →** move between spans
- **Space** pause and resume

Progress saves to `localStorage` every ten seconds and catches up on time away,
capped at four hours. `__culvert.reset()` in the console wipes the save.

## Known rough edges

- The cross-section's building silhouettes are functional but plain; they were
  built to be legible at twelve columns rather than pretty.
- Coin becomes abundant in the late game before the prestige reset absorbs it.
  There's room for a real late-game coin sink.
- Prestige ("lodge the surveyors' records") currently only slows gauge decay.
  It wants a second axis.
