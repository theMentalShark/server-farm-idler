# Progress

Resume command for a fresh session: `cd "E:\Server Farm Idler\game"; git checkout overnight; npm install; npm run check; npm run e2e`, then read this file and continue at "Next".

## Done
- Phase 0: headless economy (`src/sim`, `src/data`, `scripts/sim.ts`).
- Phase 1: playable server view (`src/ui`), save/load/export/import (`src/save`), offline catch-up (8 h cap), Playwright tests at 375x812.
- Fix after review: hidden-tab time is credited in full (`lastWall` in `src/ui/store.ts`), covered by an e2e test with a fake clock.
- Phase 2: six job types with a share-of-machine mix, an era calendar (2000 start, 9 min per game year, online only), eight random events with warnings, drifting market prices, bills (electricity, rent, bandwidth, staff) and net income, hardware gated by era, reputation from volunteer work, save version 2 with a v1 migration. New tabs: Jobs, Finance, Events. Screenshots in `docs/screenshots/`.

## Checks (all pass)
- `npm run check`: typecheck, 45 unit tests, balance runner on seeds 1 to 3, build.
- `npm run e2e`: 9 browser tests at 375x812.
- Balance runner, seeds 1 to 3: tier 5 reached at 1h37m to 1h45m, median purchase gap 18 to 21 s (early median inside 15 to 60 s), no dead zones, no runaway growth, at least 3 jobs and 3 events used on every seed.

## Morning report

How to run: `npm install`, then `npm run dev` (or `npm run build` and `npm run preview`) and open the address it prints on a phone-sized window. `npm run sim` prints a bot's playthrough. `?debug=1` on the address adds test hooks.

What works: everything in PLAN.md Phase 0, 1 and 2 "Done when" lists. Different jobs favour different hardware (storage on CPU-starved builds, rendering on memory-starved ones, AI on memory-rich ones; see `tests/phase2.test.ts`) and events change the best choice (a crypto boom doubles rendering income, a heatwave pushes temperatures up, an energy spike doubles power bills).

What I would check first by hand:
1. The first ten minutes. Electricity and rent eat about 40% of the stock machine's income, so net income starts near $0.07/s. The runner passes, but a person may find the start slow. Raise `BASE_BILLING_PER_REQ` or `START_MONEY` in `src/data/constants.ts` if so.
2. The Jobs tab: whether the share sliders feel meaningful, and whether "unused share is wasted" is clear enough.
3. Whether event frequency (every 90 to 240 s) is too busy for idle play.

Pacing notes (Phase 2): bills make early game tighter and reward lowering the clock when the heat or power price is high. Job unlocks are the biggest income jumps (storage at 2002, rendering 2004, security 2005, AI 2009), so each feels like a milestone. The final tier is reached around 1h40m and is used up about 20 minutes later: there is nothing to spend on until Phase 3 (space, credit, loans).

Numbers to tune first (all in `src/data`):
1. `BASE_BILLING_PER_REQ`, `START_MONEY`, `POWER_BILL_SCALE` (constants.ts): early speed and bill weight.
2. Tier `price`, `costFactor`, `unlockYear` (tiers.ts): tier timing and how long each lasts.
3. Job `price` and `demandMul` (jobs.ts): income jumps at unlocks.
4. `EVENT_GAP_MIN/MAX` and event `duration` (constants.ts, events.ts): how busy events are.
5. `HEAD_START` (src/sim/state.ts): how soft a tier-up lands.

## Known problems
- Bot bias: the runner's pass depends on the greedy bot's constants (`maxWaitSec`, `maxSaveSec`, `TIER_PROJECTION` in `src/sim/strategy.ts`), not on how a person plays.
- Unused share in the job mix is wasted instead of flowing to other jobs (decision 18).
- Money floors at zero; there is no debt or bankruptcy yet (Phase 3).
- Offline play never shows events or era changes, by design (decision 16).
- No service worker, install prompt or sound yet (Phase 7).
- The e2e test for hidden tabs relies on Playwright's fake clock.

## Next
- Phase 3 (space, credit, loans) when asked. Play Phase 1 and 2 first and tune pacing.
