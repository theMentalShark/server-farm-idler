# Decisions

Ambiguities resolved the simpler way during the overnight build. Newest at the bottom.

1. **@types/node added** as a dev dependency. Not named in PLAN.md section 3, but TypeScript needs it for `process` in `scripts/sim.ts` and the tests. Types only; no runtime effect.
2. **Start machine is the old desktop PC.** The Raspberry Pi row from the original table is dropped: the plan's starting point is one old PC, and the Pi has no cores grid, heat or memory slots. Tiers are: old PC, mini PC cluster, 1U rack server, GPU server, 42U rack.
3. **Tiers are scaled copies of one blueprint.** `incomeScale` multiplies request capacities, `powerScale` multiplies watts and cooling, `costScale` multiplies upgrade prices. Heat behaviour is identical in every tier. Per-tier variety is deferred to Phase 5 (parts).
4. **Tier prices re-derived.** The original table prices ($1.1k, $12k, ...) assume income that does not fit a single upgradable machine; the plan says Phase 0 fixes them. Prices live in `src/data/tiers.ts`.
5. **Demand is derived, not stored.** `market` holds only `billingPerReq`; demand comes from tier base demand times marketing levels. Phase 2 may add drift.
6. **Marketing resets on a new tier;** fast restart carries over. The new tier has its own base demand.
7. **Offline catch-up uses the player's clock setting** and can include shutdowns. They appear in the "while you were away" summary.
