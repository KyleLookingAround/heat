# THE LAST GRADIENT

An incremental game about the heat death of the universe.

Every incremental game is a machine for making a number go up. This one makes
two numbers move: **entropy rises forever, and available work falls forever.**
Both are satisfying. Only one is progress.

The design rule everything follows from: **each epoch has fewer mechanics than
the one before it.** Panels are deleted from the interface as you advance, the
palette desaturates from paper-white to grey on black, and the final loop has
exactly one verb — *forget*.

```
npm install
npm run dev        # play it
npm test           # 53 tests
npm run balance    # headless pacing harness against the real sim
npm run build      # production build (Vite base = /heat/)
```

`npx tsx tools/seed.ts 3 > save.json` produces a save at any epoch, for seeing
the later game without playing eight hours first. Paste it into
`localStorage['last-gradient.save']`.

---

## Mobile first

One column at every width; on desktop it centres rather than spreading, because
the instrument reads as a single tall panel and a phone is the intended shape.

- Every control is at least 48 px on its short axis. Sliders are pointer-driven
  rather than `input[type=range]`, so the whole strip is draggable instead of a
  20 px thumb, and they keep tracking when your finger slides outside them.
- The clock is sticky at the top and never scrolls away — §8 makes it the hero
  element, so it stays the hero element.
- Safe-area insets on both ends, `theme-color` follows the epoch palette so the
  status bar goes out with the universe, and no affordance depends on hover.
- Persists on `pagehide` as well as `visibilitychange`, because that is the only
  lifecycle event iOS Safari reliably fires before discarding a page.

Presentation follows §8 otherwise: scientific instrument, not sci-fi. Hairline
rules, engraved labels, monospace tabular numerals, no glow, no particles, no
rounded chrome. The only things that animate are the needle, the digits, and the
palette going out.

## The instruments

| | |
|---|---|
| **The clock** | Cosmic time, top centre, larger than any other number |
| **The gradient** | A vertical log-temperature column with `Th` above, `Tc` below, the band between them filled. That band *is* the game. Your own exhaust is hatched, eating upward into it |
| **Two numbers** | `S` and `W` on one pair of axes, one rising, one falling |
| **η gauge** | Moving-coil needle, second-order with real momentum, red band at the low end because this needle only ever falls |
| **The Landauer plot** | Erasure cost against λ, with the bound drawn as a red line the curve approaches and stops at |
| **The horizon** | A disc whose radius tracks mass, ringed by how full it is, genuinely black in every palette |

## The entropy ledger

Every contribution is signed and non-negative by construction, and the tests
assert it rather than trusting it:

| Source | Term | Zero when |
|---|---|---|
| Engines | `ΔQ(1−ε)(1/Tc − 1/Th)` | the engine is perfect |
| Fusion | `Q/Th` | nothing is burning |
| Sorting | `(1−φ)·bits·k·ln2` | never, while φ < 1 |
| Erasure | `λ·bits·k·ln2` | λ = 0 |
| Accretion | `ΔS_horizon` | nothing is falling in |
| Hawking | `⅓·|ΔS_horizon|` | the hole is not shrinking |
| Proton decay | `bits·k·ln2` | nothing left to lose |

**The demon is provably a net loss, not asserted to be one.** Heat moved per
sorted bit is derived from what a bit licenses — solve `δ·(1/Tc − 1/Th) = k·ln2`
— and the demon moves `φ < 1` of that. So per bit the ledger reads: transfer
`−φ·k·ln2`, erasure `+k·ln2`, net `+(1−φ)·k·ln2`. No upgrade touches φ. It also
means δ *grows* as the gradient closes, because sorting a nearly-equilibrated
system moves more heat per bit — which is why the demon stays useful to the end.

λ reaches exactly zero on the twelfth tier and there is no thirteenth, because
erasure at the Landauer bound still costs `k·T·ln2` per bit. Hitting it stops
the game for a full-screen beat, as §3.1 asks.

**Scaled units, declared.** `k = 1`, not `1.381e-23`. With the real value the
entire Landauer system rounds to nothing at game scale. It is a change of units,
not of law — every term uses the same constant — and the footer says so.

## Where this deviates from the spec

Six places. Each is somewhere building it showed the spec's version could not do
what the spec wanted.

**1. There is a draw throttle.** Not in the spec, and the game is unplayable
without one. Every purchase is permanent and engines cannot be sold, so a player
who over-buys throughput drains `Th` onto `Tc` in about five minutes and the run
is dead with no way back — I watched the harness do exactly that. The dial also
turns the core loop into the control problem the design wants: draw below what
the stars supply and the hot side builds, draw above it and you are spending the
gradient faster than anything replaces it.

**2. Epoch 1 has fusion, burning a finite hydrogen supply.** §5 lists fusion
among the mechanics Epoch 2 *removes*, so Epoch 1 must have had it. It also has
to: two finite reservoirs relaxing into each other can only ever produce about
4.6e7 of entropy, against a 1e9 gate. Fusion is what makes the Stellar era's
gate reachable, and running out of hydrogen is what ends it.

**3. Mass allowances and accretion.** The spec's gates are 1e9 → 1e24 → 1e60,
and no arrangement of heat reservoirs spans that. You would need `Cc` to jump
fifteen and then thirty-six orders of magnitude between epochs for no stated
reason. Bekenstein–Hawking entropy is the answer the physics already gives:
`S ∝ M²` makes a horizon the highest-entropy thing matter can become, which is
exactly why the real universe's entropy budget is black-hole dominated. So each
epoch has a mass allowance, and dropping it past a horizon is what carries the
score across the magnitudes §5.1 asks for. Epoch 1's allowance is deliberately
only a fraction of its gate, so the Stellar era is still won on the engines.

**4. Epoch 3's energy comes from accretion, not evaporation.** §4.3 wants
Hawking radiation as the sole energy source. It cannot be: evaporation goes as
`1/M²`, so a horizon built from the epoch's allowance radiates something like
1e-28 of a unit per tick — the harness measured Epoch 3 income as *exactly zero*
before this change. Accretion is the mechanism that actually makes black holes
the brightest objects in the universe, at tens of percent of `mc²` against
fusion's 0.7%. The horizon still becomes the thing you farm, as §4.3 intends; it
is the infall that pays rather than the evaporation. Evaporation keeps its other
job — making a small hole a liability that hands your banked entropy back.

**5. Accretion entropy does not count as local entropy.** Both go into lifetime
`S`, but only local entropy warms the sink via `Tc_eff`. Entropy behind a horizon
is not in the room with you. Before I separated them the pollution term reached
4e8 and killed the gradient outright in Epoch 2.

**6. The clock advances two ways.** The tick scale and the epoch spans cannot
both be literal: at 1e30 years per tick you need 1e70 ticks to cross Epoch 3, so
the clock would sit frozen at 10⁴⁰ for the whole era — and §8 says watching it
cross 10⁴⁰ *is* the game. So it advances additively by the tick scale, which is
what makes the low digits move in the early eras, and also sweeps
logarithmically from the epoch's start year toward its end as you approach the
gate. Whichever is further along wins, so it never runs backwards. The sweep
uses a power of the linear entropy ratio rather than log-of-log, which otherwise
reads 34% when you hold a millionth of the gate and flings the clock a third of
the way across the era in the first few seconds.

## Pacing

`npm run balance` runs a plausible player against the real sim — the same code
path the game runs, not a model of it.

```
first purchase inside 10 s     PASS   under a second
Epoch 1 exhausts in 25–35 m    PASS   30.9 min
Epoch 2                               ~32 min
Epoch 3                               ~7 h, which §5.5 wants to be waiting
Epoch 4                               the curation endgame
```

The harness is also where the design's own tensions showed up. Two obvious
greedy policies both fail, and they fail for the right reasons: cheapest-first
pours everything into engines and never reaches a multiplier, and
most-expensive-first over-buys ε — which *suppresses the score*, because entropy
generation carries a factor of `(1−ε)` and a better engine wastes less. Work and
Entropy want opposite things from the same dial. That is the game.

One more finding worth recording: an epoch's total entropy is bounded by roughly
`Cc·ln(T_f/T_c)`, the cold reservoir's capacity to swallow waste heat before it
warms up to meet the hot one. §1.1 calls radiators "a meaningful mid-game
purchase rather than a required one". With fusion holding the hot side up they
are closer to required, because `Cc` *is* the ceiling on the score.

## What is not built

- **Sound.** §8 asks for one sustained tone whose pitch tracks `Th − Tc`, falling
  through the entire game and passing below hearing in Epoch 4. It is a lovely
  idea and it is not in here. Mobile browsers will not start audio without a
  user gesture, so it needs an explicit opt-in affordance to be built around
  rather than bolted on.
- **Long-run playtesting.** The epochs all function and `tools/seed.ts` exists so
  the later ones can be inspected, but nobody has played the whole arc.

## Architecture

```
src/sim/     headless, deterministic, zero render dependencies
  engine.ts    the tick — no wall-clock reads
  demon.ts     sorting, erasure, the Landauer floor
  holes.ts     Bekenstein–Hawking scaling, accretion, evaporation
  epochs.ts    the epoch table and what each one deletes
  curation.ts  Epoch 4's bit budget, artifacts and endings
  offline.ts   inverted offline decay
src/ui/      canvas instruments and DOM, decoupled from the sim
test/        53 tests
tools/       balance harness, save seeder
```

The sim runs on a fixed 100 ms timestep and never reads the clock, so runs are
reproducible, offline catch-up is exact and rendering can drop frames without
touching the physics. Saves are plain indented JSON, clamped on load so a
hand-edited one produces a strange game rather than a broken one; `window.game`
is exposed for the same reason.

## Deploying

GitHub Actions typechecks, tests and publishes to Pages on push to `main`.
Vite's `base` is `/heat/` to match the repository name; override with
`BASE_PATH=/` for a custom domain. Settings → Pages → Source must be set to
**GitHub Actions**.
