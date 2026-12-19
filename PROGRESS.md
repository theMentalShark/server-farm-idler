# Progress

Resume: `cd "E:\Server Farm Idler\game"; git checkout parts-build; npm install; npm run typecheck; npm test; npm run e2e`, then read DECISIONS.md 29 to 38.

## State
Branch `parts-build` (from `main`, not merged, not pushed). It holds:
- Bug fix: the limit shown (uplink and the others) is now the fullest stage, matching the "X% used" in the boxes (DECISIONS 19).
- Build sheets (Plan tab), load-based electricity, traffic-based bandwidth, brands (CPU, graphics, drives, water cooling), disk stage, save v4: DECISIONS 39 to 50 (47 to 50: several machines per room).
- Parts redesign: start with $900 and no computer; buy case, board, CPU, RAM, network cards, PSU, cooler and fans; sell parts back at a loss; rent a bigger room for a bigger case; five generations (save v3).

## Checks
- Typecheck, 99 unit tests and 17 browser tests (375x812) pass.
- **`npm run sim` fails** (so `npm run check` fails). Seeds 1 to 3, 2 h: no shutdowns, generation 5 at about 1 h 3 m, at least 3 jobs and 3 events used, no runaway growth, bottleneck share under 70%. Still failing: dead zones of 60 to 260 s in the first 15 minutes, and gaps of 11 to 17 minutes before generations 3, 4 and 5. Cause and options: DECISIONS 36. Not loosened.

## Next
1. Decide whether a room holds several machines (DECISIONS 30). It is the fix for the failing pacing checks.
2. Play it: is choosing form factor and parts interesting? Are $900 and the early income right?
3. Phase 3 (buildings, loans) waits for that.
