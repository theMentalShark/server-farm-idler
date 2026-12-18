# Progress

Resume command for a fresh session: `cd "E:\Server Farm Idler\game"; git checkout overnight; npm install; npm run check; npm run e2e`, then read this file and continue at "Next".

## Done
- Phase 0: headless economy (`src/sim`, `src/data`, `scripts/sim.ts`).
- Phase 1: playable server view (`src/ui`), save/load/export/import (`src/save`), offline catch-up (8 h cap), Playwright tests at 375x812 (`npm run e2e`).
- Fixed after review: time in a hidden tab is now credited in full. Saves stamp the moment the state was last current (`lastWall`), and a long gap between frames runs the same `catchUp` path as a reload. Covered by an e2e test with a fake clock.

## Checks
- `npm run check` (typecheck, unit tests, sim, build) and `npm run e2e` pass.

## Pacing notes after Phase 1 (what felt good or bad, from the runner and the screenshots in `docs/screenshots/`)
Good:
- The schematic reads at a glance: one glowing box says what to fix, and a plain sentence says why.
- Each tier-up replaces a developed machine with a bare, bigger one, so there is a fresh upgrade run (about 6 to 15 minutes per tier).
- Overclocking has a visible price: the clock slider predicts temperature and income before you commit.

Bad or unproven:
- The runner PASS is knife-edge: the early median gap is right at 15 s, and it depends on the bot's timing constants (`maxWaitSec` 40, `maxSaveSec` 40, `TIER_PROJECTION` 0.4 in `src/sim/strategy.ts`) more than on how a person plays. A human will play differently; judge by feel, not only by the runner.
- The first 5 minutes earn only $0.20 to $0.70/s, which may feel slow. Start money is $40.
- Once the last tier is developed (about 1h40m of play) the machine is maxed and there is nothing to buy until Phase 2 adds jobs, bills and eras.
- The compute stage is the bottleneck about half the time; demand only about 5%. Marketing may feel unimportant.
- `--seed` has no effect yet: nothing in the sim draws from the RNG until Phase 2 events.
- No sound, no animation beyond flow dashes and fans.

Numbers to tune first (all in `src/data`):
1. `BASE_BILLING_PER_REQ` and `START_MONEY` (constants.ts): early speed.
2. Tier `price` values (tiers.ts): how long each tier lasts.
3. Per-tier `costScale` multiplier (0.9 to 1.1 factor in `tier()`): gap length after a tier-up.
4. Upgrade `growth` values (upgrades.ts): how fast costs climb within a tier.
5. `reqPerCoreSec`, `maxModules`, `uplinkMbps` (tiers.ts): which stage binds late.

## Next
- Phase 2: jobs, eras, events, bills (PLAN.md section 5). Land it in slices, each keeping `npm run check` green, with a new save version and a v1 migration test.

## Known problems
- None known.
