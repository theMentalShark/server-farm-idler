# Progress

Resume command for a fresh session: `cd "E:\Server Farm Idler\game"; git checkout overnight; npm install; npm run check`, then read this file and continue at "Next".

## Done
- Phase 0: headless economy (`src/sim`, `src/data`, `scripts/sim.ts`). `npm run sim` passes: tier 5 at about 1h31m, median early gap 15 s, no dead zones.
- Phase 1: playable server view (`src/ui`), save/load/export/import (`src/save`), offline catch-up (8 h cap), Playwright test at 375x812 (`npm run e2e`).

## Checks
- `npm run check` (typecheck, unit tests, sim, build) and `npm run e2e` both pass.

## Next
- Phase 2: jobs, eras, events, bills (see PLAN.md section 5).

## Known problems
- None known.
