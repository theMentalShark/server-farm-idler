# Decisions

Ambiguities resolved the simpler way during the overnight build. Newest at the bottom.

1. **@types/node added** as a dev dependency. Not named in PLAN.md section 3, but TypeScript needs it for `process` in `scripts/sim.ts` and the tests. Types only; no runtime effect.
2. **Start machine is the old desktop PC.** The Raspberry Pi row from the original table is dropped: the plan's starting point is one old PC, and the Pi has no cores grid, heat or memory slots. Tiers are: old PC, mini PC cluster, 1U rack server, GPU server, 42U rack.
3. **Tiers are scaled copies of one blueprint.** `incomeScale` multiplies request capacities, `powerScale` multiplies watts and cooling, `costScale` multiplies upgrade prices. Heat behaviour is identical in every tier. Per-tier variety is deferred to Phase 5 (parts).
4. **Tier prices re-derived.** The original table prices ($1.1k, $12k, ...) assume income that does not fit a single upgradable machine; the plan says Phase 0 fixes them. Prices live in `src/data/tiers.ts`.
5. **Demand is derived, not stored.** `market` holds only `billingPerReq`; demand comes from tier base demand times marketing levels. Phase 2 may add drift.
6. **Marketing resets on a new tier;** fast restart carries over. The new tier has its own base demand.
7. **Offline catch-up uses the player's clock setting** and can include shutdowns. They appear in the "while you were away" summary.
8. **Greedy strategy uses a soft minimum** (p-norm, p=6) of the four stage capacities to value upgrades. A hard minimum gives zero gain when two stages tie, which stalled the buyer. It only affects the balance runner and never the game rules.
9. **Greedy waits at most 40 s** for its best reachable purchase and saves for a much better deal (such as a new tier, valued at 40% of the current upgrade levels) only when that is within 40 s of income. Constants `maxWaitSec`, `maxSaveSec` and `TIER_PROJECTION` are in `src/sim/strategy.ts`.
10. **Slot unlocks are separate purchases** in the greedy run, so a locked upgrade does not become one long wait.
11. **Pacing numbers** (billing $0.01/req, start money $40, tier prices 85 / 1.8K / 9K / 60K, first tier cost scale 1.0, later tiers 1.1) were tuned with the runner until it passed. See `src/data`.
12. **Test hooks behind `?debug`**: `window.__sfi` lets Playwright advance time and fake an absence. It does nothing without the query flag.
13. **No service worker or install prompt yet**: that is Phase 7.
14. **Away summary for a hidden tab** shows when more than 30 s passed between frames, using the same chunked catch-up as offline progress.
