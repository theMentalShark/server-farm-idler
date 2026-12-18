# Server Farm Idler

Idle management sim: a PWA about running a server operation. Read `PLAN.md` first; it is the spec. Section 7 (overnight run protocol) governs unattended work.

## Stack
TypeScript (strict), Vite, Preact + signals, Vitest, tsx, idb-keyval, Playwright. Install nothing else without logging it in `DECISIONS.md`.

## Rules
- `src/sim` is pure: no DOM, `Date`, `Math.random`, timers, or imports from `src/ui`. Randomness comes only from the seeded RNG passed in.
- Player actions go only through `apply`. The UI displays `derive` output and never recomputes balance.
- Balance numbers live in `src/data`, never in UI code.
- Saves are versioned, with a migration per version.
- Never weaken a test or balance limit to make it pass. If a limit looks wrong, log why in `DECISIONS.md` and leave it failing.
- Ambiguity: take the simpler option, log it in `DECISIONS.md`, continue.
- Never push, publish or deploy. Work on branch `overnight`; do not touch files outside this folder.

## Commands (create these in Phase 0)
- `npm run check`: typecheck, unit tests, `sim`, build. Must pass before every commit.
- `npm test`: Vitest. `npm run sim -- --hours 2 --strategy greedy-roi --seed 1`: balance runner, exits nonzero on failure.
- `npm run e2e`: Playwright at 375x812.

## Handoff
After each commit update `PROGRESS.md`: done, next step, known problems, exact resume command. A fresh session must be able to continue from it alone.
