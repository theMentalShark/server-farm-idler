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
15. **Phase 2 save version is 2.** `MIGRATIONS[1]` fills calendar, reputation, job mix, market prices and events for a v1 save (tested in `tests/phase2.test.ts`).
16. **Calendar runs only while the game is open** (9 real minutes per game year, starting 2000). Offline catch-up earns money and reputation at the current prices and bills, but the calendar, market drift and events stand still.
17. **Bills accrue every second, shown per month** (a game month is 45 s). This keeps offline progress simple. Money never drops below zero; unpaid bills are not carried as debt until Phase 3 adds loans and credit.
18. **Job mix is a share of the whole machine.** Each job gets its share of network, memory and CPU, with no redistribution of unused share (a job limited by demand wastes its slice). This is simple, readable and gives the player something to tune. An empty mix falls back to web hosting.
19. **Bottleneck = the fullest stage** (changed after a bug report: the uplink limit sometimes did not show). Each stage's use is throughput / capacity, averaged over the running jobs and weighted by income; the same numbers are shown in the schematic ("73% used"), so the highlight and the boxes always agree. With one job it is the smallest capacity, as before. The earlier "stage whose removal raises income most" rule picked compute over uplink in about 8% of job-mix builds. Ties go demand, network, memory, compute.
20. **Prices drift around a fixed average of 100%** (clamped 60% to 160%) rather than a per-era average. Era effects come from unlock years and events. Rendering demand swings on a deterministic 90 s cycle.
21. **One event at a time.** Major events (with a 20 s warning) and quick ones are picked at random from those whose start year has passed, never the same one twice in a row, with 90 to 240 s between them.
22. **New tiers arrive with some parts fitted** (`HEAD_START` in `src/sim/state.ts`: 2 cores, 3 memory modules, 1 uplink step) so a tier-up is never a step backwards.
23. **Tier unlock years are 2000 / 2001 / 2003 / 2005 / 2007**, earlier than the first draft, so the era gate does not itself create dead time. The era gate still stops buying a tier early.
24. **Runner checks changed for Phase 2:** the runaway check compares 150 s averages of net income (a brief outage no longer looks like growth); the "gap over 10 minutes" check stops counting 20 minutes after the last tier is reached, because the content is used up until Phase 3; three seeds are run by default. Everything else is unchanged.
25. **Job prices were tuned down** (rendering 5, security 2.5, storage 2, AI 6) until no job unlock made income jump more than 10x in five minutes.
26. **Offline time ignores the active event and averages demand swings** (`derive(state, true)`). The calendar stands still offline, so otherwise an event active at departure would last the whole absence (an exploit: wait for a crypto boom, close the app). The event is stored and resumes online.
27. **Chip shortage multiplies hardware costs only** (flag `hardware` on each upgrade in `src/data/upgrades.ts`); otherwise a uniform multiplier could not change any purchase ranking.
28. **Save validation checks event ids and times**, so a tampered or damaged import cannot break rendering.
