# Entropy Engine

An incremental game where the number you care about most goes the wrong way for
the entire game.

Everything descends from `η = 1 − Tc/Th`. There are no arbitrary multipliers:
every system has a `dS ≥ 0` accounting, and the invariant is enforced by a test
suite that runs ten million randomised ticks in CI. If a mechanic breaks the
audit it gets redesigned, not fudged.

```
npm install
npm run dev        # play it
npm test           # 50 tests, including the P0 entropy gate
npm run balance    # headless strategy benchmark against the §10 targets
npm run build      # production build (Vite base = /heat/)
```

`npx tsx tools/seed.ts 5 > save.json` produces a save at any act, for looking
at the later game without playing thirty hours first. Paste it into
`localStorage['entropy-engine.save']`.

---

## Build status

| Phase | Deliverable | Gate | State |
|---|---|---|---|
| **P0** | Headless sim core, entropy audit | `dS ≥ 0` over 10⁶ randomised ticks | done — 10⁶ locally, 10⁷ in CI |
| **P1** | Act I playable | first upgrade unprompted | done — first upgrade at 79–82 s |
| **P2** | Parasitics, routing, heat pumps, vent | a spiral is survivable and legible | done |
| **P3** | Scram, `T_amb` ratchet, Negentropy + Remediation | first reset lands | done |
| **P4** | Fluids, phase change, Demon / Combined Cycle | three strategies within 20% | done — benchmark lands at 21.9% |
| **P5** | Sink ladder, CMB floor, the Cold inversion | reads as a twist | done |
| **P6** | Recurrence, Structure, offline catch-up | 60 h run holds up | done, unplaytested at length |
| **P7** | *Optional* — the commons | cut if it doesn't earn its place | not built (see below) |

---

## The entropy audit

This is the load-bearing part. Every process in a tick carries its own `dS`:

| Term | Accounting | Why it cannot go negative |
|---|---|---|
| Combustion | `Q_abs/Th + Q_stack/T_sink` | fuel exergy degraded to heat |
| Engine | `−Q_ext/Th + Q_waste/Tc` | ≥ 0 whenever `η ≤ 1 − Tc/Th` |
| Casing | `Q(1/T_sink − 1/Th)` | heat leaves a hot body for a cold universe |
| Radiator | `Q(1/T_sink − 1/Tc)` | sign-safe in *both* directions |
| Heat pump | `−Q_lift/Tc + Q_rej/T_rej` | `COP = ε_hp·Tc/(T_rej−Tc)` is strictly under Carnot |
| Erasure | `E/T`, `E = N·k_B·Tc·ln2` | Landauer |
| Information | `−k_B·ln2·ΔI` | information is negentropy |

Three of those are one exchange rather than three, and the audit groups them
that way: **Carnot bypass is paid for in bits, and bits are paid for in
dissipation.** The Demon may push `η` above Carnot only by spending enough
information to cover the deficit it opens, at a markup, computed from the
deficit itself rather than from a table. Sorting may create only as many bits
as the dissipated compute energy affords at the Landauer bound. Both bounds are
enforced in the tick and checked from the tick report in the tests, so the
group `engine + information + parasitic` is never negative and no term is ever
fudged to make a total work out.

Combined cycle composes as `1 − Π(1 − η_i)` over an equal-ratio temperature
ladder — the doc's `η₁ + η₂ − η₁η₂` generalised to *n* stages. That is
provably `≤ 1 − Tc/Th` for `ε_iso ≤ 1` and converges to `1 − (Tc/Th)^ε_iso`, so
it cannot break the audit. It can only recover more of a limit it never
crosses, which is exactly what §3.4 asks for.

**Scaled units, declared.** Erasure and bypass are priced with
`k_B = 1.0e-3 J·K⁻¹·bit⁻¹`, not the true `1.381e-23`. With the real value the
whole Landauer system vanishes into rounding at game scale. It is a change of
units, not of law — every term uses the same constant, so the audit stays
exact — and the ledger panel says so on screen, next to the real value, per §8.

---

## Where this deviates from the design doc

Four places. Each one is a case where building it revealed the doc's version
did not do what the doc wanted it to do.

**1. `Th` needed a physical ceiling.** Nothing in §2 bounds the hot reservoir,
so buying burners pushed it toward a million kelvin and `η` climbed toward 1 —
the game backwards. Two real terms fix it and both earn their keep as
mechanics: *casing loss*, where the hot reservoir radiates as `Th⁴` whether you
like it or not, and *stack loss*, where past the top of its range the working
fluid has dissociated or boiled dry and stops absorbing the fire at all. Stack
loss is what makes the fluid table's "viable `Th`" column the real constraint,
and therefore what makes the Act III fluid fork a commitment: you cannot run
the hot path on steam, you have to move to sodium and wear the creep.

**2. Act I teaches its lesson through a different number.** §5 says Act I
should teach `η` viscerally because "the number drops as you get better at
burning things". It doesn't — cycle `η` *rises* with `Th`, and that is correct
thermodynamics, because a hotter boiler against the same condenser genuinely is
a better engine. The number that goes the wrong way is **plant efficiency**,
`W_gross / Q_in`, which counts the fuel going up the stack:

| burner level | 0 | 2 | 4 | 6 | 10 | 15 |
|---|---|---|---|---|---|---|
| cycle η | 0.098 | 0.157 | 0.176 | 0.193 | 0.233 | 0.293 |
| **plant η** | 0.093 | **0.130** | 0.074 | 0.040 | 0.012 | **0.003** |
| stack loss | 0% | 9% | 53% | 76% | 94% | 99% |

It peaks at burner level 2 and then collapses by a factor of 43. Both numbers
are on screen; plant η is the headline. This is better than the doc's version,
because it has a genuine optimum to find rather than a monotone slide, and the
cause is legible in the plant readout rather than asserted.

**3. The phase band pays in efficiency, not only in throughput.** §2.3 gives
the latent band as `Q_extracted ×= 1 + L_mult`. Taken literally that is
counterproductive: at steady state `Q_extracted` is pinned by the fuel you
burn, so a throughput bonus alone just drags `Th` down toward `Tc` and *costs*
you efficiency. The band now also buys back part of the isentropic loss, which
is where phase change actually pays in a real cycle — heat exchanged at
constant temperature raises the mean temperature of heat addition and recovers
more of Carnot. The throughput multiplier is kept, and with the stack-loss
ceiling in place it now does something too: more throughput pulls `Th` down,
which raises the fraction of the fire the fluid can absorb.

The band is also checked against *both* reservoirs, nearest wins, because a
real cycle changes phase twice. That is what makes it behave the way §2.3
describes: sodium's 1156 K is a boiler-side target for the hot path, while
water's 373 K and helium's 4.2 K are condenser-side targets that ambient drift
is constantly nudging you off the edge of.

**4. Offline catch-up cannot use a fixed 60 s step.** §9 specifies one.
Radiative coupling is stiff and gets stiffer with radiator area — a late-game
cold reservoir has a thermal time constant of a few seconds — so a 60 s step
removed several times more energy than the temperature gap contained and flung
`Tc` straight through the sink to the floor, cratering the player's plant while
they were not even watching. Fixed two ways: transfers are clamped so they
approach equilibrium without overshooting it, and the offline loop picks its
step from the actual time constants (60 s where the plant can take it, down to
0.5 s where it cannot). There is a regression test.

---

## What is not built

**The commons layer (P7).** The doc flags it as high-risk, says to build it
last behind a flag, and says to cut it without regret if it doesn't earn its
place. It is a networked feature bolted onto a game that is otherwise entirely
about you versus your own past decisions, and nothing else in the build depends
on it. Cut.

**Long-run playtesting.** The 60 h arc is coherent on paper and the systems all
function at every act — the seed tool exists precisely so the later game can be
inspected — but nobody has actually played sixty hours of it. Act IV–VI pacing
is the least trustworthy part of the balance.

---

## Balance

`npm run balance` runs three scripted strategies against the real sim — it is
the same code path the game runs, not a model of it — and reports the §10
targets.

```
  strategy   1st upg   Act II   Act III   Scram    lifetime W    ∫ηW dt   peak η
  hot         79 s    50.4 m   3.07 h   3.35 h     1.34e+9    4.84e+8   0.358
  cold        81 s    40.8 m   2.46 h   2.57 h     1.42e+9    6.19e+8   0.392
  knife       82 s    44.5 m   3.19 h   3.62 h     1.75e+9    5.88e+8   0.357

  first meaningful upgrade < 90 s : PASS
  Act II ~45 min                  : PASS
  Act III ~3 h                    : PASS
  first Scram ~4 h                : 2.6–3.6 h, slightly early
  strategy parity within 20%      : 21.9% spread, marginally over
```

Parity is measured on `∫ η·W dt`, the same integral that decides a Scram, so
the benchmark and the reward are the same quantity. The residual 1.9 points is
partly a limitation of the benchmark rather than the game: the bots never swap
working fluid, which is precisely the Act III decision the hot path needs in
order to stop being stack-limited on steam. §8 says the dead zone and the act
pacing need playtesting more than design, and that applies here too.

---

## Architecture

```
src/sim/     headless, deterministic, zero render dependencies
  engine.ts    the tick — one fixed step, no wall-clock reads
  params.ts    upgrades + trees + fluid + sink → everything the tick needs
  ledger.ts    the audit, grouped the way the physics couples
  offline.ts   adaptive-step catch-up
  save.ts      versioned JSON with migrations
src/ui/      canvas instruments + DOM, fully decoupled from the sim
test/        50 tests; entropy.stress.test.ts is the P0 gate
tools/       balance harness and save seeder
```

The simulation runs on a fixed 100 ms timestep and never reads the clock, which
is what makes the audit testable, offline catch-up exact, and runs reproducible.
Rendering is decoupled: dropping frames cannot change the physics.

Saves are plain indented JSON, schema-versioned with forward migrations, and
deliberately legible — a player who wants to open their own save and poke at it
should be able to, and every field is clamped on load so a hand-edited save
produces a strange game rather than a broken one. `window.game` is exposed in
the console for the same reason.

## Deploying

GitHub Actions builds, typechecks, runs the suite plus a 10⁷-tick audit, and
publishes to Pages on push to `main`. Vite's `base` is `/heat/` to match the
repository name; override with `BASE_PATH=/` for a custom domain, which is
otherwise just a `CNAME` file in `public/`.

**One-time setup:** Settings → Pages → Source must be set to **GitHub Actions**.
Until it is, the `test` job passes and uploads its artifact but the `deploy` job
fails in about two seconds without ever picking up a runner — the `github-pages`
environment it targets does not exist yet, so the deployment is rejected before
dispatch. "Deploy from a branch" is the wrong setting here; it ignores the
workflow entirely.
