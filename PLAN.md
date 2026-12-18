# Server Farm Idler: Expanded Plan

Expands `server-farm-idle-game-plan.md`. Where the two differ, this file wins; section 2 lists every deliberate change. All balance numbers are starting values unless marked **fixed**.

## 1. The game in short

An idle management sim, from one old PC in a garage to an AI data center campus. Income comes only from work the system processes; there is no click-to-earn. The skill is spotting the slowest stage (demand, network, memory, compute) and fixing it while managing heat, power and cash. Flat, dark, schematic look. Installable web app, offline, no backend.

**Core loop:** see the highlighted bottleneck, save for the fix, buy it, watch the bottleneck move.

**What the player does at each time scale**

| Time | Activity |
|---|---|
| Seconds | Move the clock slider, watch heat, recover from a shutdown |
| A minute | Buy the next upgrade, choose between two affordable fixes |
| Ten minutes | Switch job mix, react to an event, move to a new hardware tier |
| An hour | Change space, take a loan, plan a rack |
| A day | Collect offline earnings, head for prestige |

## 2. Problems found in the original plan, and the fixes

The first four were checked with a small numeric model.

| # | Problem | Fix |
|---|---|---|
| 1 | **Shutdown was almost unreachable.** Throttling from 80 °C cools the machine so well that it settles below 90 °C. Of 24 tested setups, one shut down. | Throttle gently, to no less than 85% of the set clock. Start with weak cooling (0.45 K/W). A stock machine at clock 1.5 then shuts down in about 34 s, and at 1.2 it settles near 82 °C. A test locks this in. |
| 2 | **Offline time would skip whole eras.** At 9 minutes per game year, 8 hours offline is about 53 game years. | The calendar runs only while the game is open. Offline time earns money at the current era and prices, with no new events or era changes. |
| 3 | **Top tiers lose money on power.** At $0.10/kWh, assumed draws of 50 MW (hyperscale) and 150 MW (AI cluster) cost 184% and 94% of their income. | Do not patch the table now. Phase 2 sets tier wattage and income together; the balance runner fails any tier whose power bill exceeds 40% of income. |
| 4 | **Late tiers pay back very slowly.** Payback rises from about 100 s (tier 2) to over 5 hours (tier 9). | Acceptable only with global multipliers from reputation, contracts and prestige. Target payback: under 3 min for tiers 1 to 3, under 15 min for 4 to 6, under 60 min for 7 to 9. |
| 5 | **Overclocking could be blocked by the power supply** before heat mattered. | The stock supply is 250 W; the stock machine draws about 205 W at clock 1.5. |
| 6 | **Throttling could flicker** around 80 °C. | Use a smooth ramp, not an on/off switch. Restart only after the delay has passed **and** temperature is below 60 °C. |
| 7 | **"Offline equals stepping" is not exactly true** once throttling is involved. | Required tolerance: money within 1% over 8 hours. |

## 3. Stack (decided)

- TypeScript (strict), Vite, **Preact** with signals, Vitest. SVG for schematics, plain CSS.
- `tsx` to run the headless balance script, `idb-keyval` for IndexedDB, `vite-plugin-pwa` in Phase 7, `@playwright/test` for browser checks.
- Nothing else without an entry in `DECISIONS.md`.

```
/src/sim     pure simulation          /scripts  balance runner
/src/data    tables                   /tests    sim, save and data tests
/src/ui      components, screens      /e2e      browser tests
/src/save    save, migrate, export    /public   icons, manifest
/src/util    formatting, rng          PLAN.md DECISIONS.md PROGRESS.md CLAUDE.md
```

## 4. Simulation contract

```ts
step(state: GameState, dt: number, rng: Rng): GameState          // time passes
apply(state: GameState, action: Action): Result<GameState>       // player acts
derive(state: GameState): Derived                                // caps, bottleneck, reasons
```

1. `/src/sim` imports nothing from `/src/ui`, and never touches the DOM, `Date`, `Math.random` or timers. A test enforces this.
2. Player actions go only through `apply`: `buyUpgrade`, `unlockSlot`, `setClock`, `buyTier`. Illegal actions return a reason and leave state unchanged.
3. The UI shows `derive` output and never recomputes balance.
4. RNG state is stored in the save, so a reload cannot reroll events.
5. The sim steps at 100 ms. After a hidden tab or long pause, the same catch-up code as offline progress runs.
6. Numbers are ordinary doubles, formatted with suffixes (1.2K, 3.4M).

### State

```ts
interface GameState {
  version: number; seed: number; rngState: number;
  money: number; totalEarned: number; playTime: number;
  machine: {
    tierId: string;
    owned: Record<UpgradeId, number>;
    unlocked: Record<SlotId, boolean>;
    clock: number;                       // 0.5 to 1.5
    temp: number;
    status: 'running' | 'throttled' | 'shutdown';
    shutdownTimer: number;
  };
  market: { demandReqPerSec: number; billingPerReq: number };
  stats: { shutdowns: number; purchases: number };
  lastSavedAt: number;                   // written by the save layer
}
```

### Order of work in one step

1. If shut down: cool, count down, restart when the delay is over and temperature is below 60 °C, stop here.
2. Start from the set clock. Reduce it until power fits the supply.
3. Apply the heat throttle: 100% at 80 °C, falling evenly to 85% at 90 °C.
4. Compute the network, memory and compute caps. Throughput is the smallest of those and demand.
5. Add income.
6. Move temperature toward equilibrium: `T += (Teq - T) * (1 - exp(-dt / tau))`.
7. At 90 °C or more, shut down.

Power counts all installed cores at the running clock, busy or not. So when compute is not the bottleneck, lowering the clock saves heat at no cost: a real choice for the player.

**Tie rule for the bottleneck:** demand, then network, memory, compute. During a shutdown the UI names heat as the cause.

### Stock machine

| Value | Start | Value | Start |
|---|---|---|---|
| Cores | 2 | Ambient | 25 °C |
| Core power | 30 W each | Thermal resistance | 0.45 K/W |
| Idle power | 40 W | Time constant | 20 s |
| Power supply | 250 W | Restart delay | 15 s |
| Throttle / shutdown | 80 / 90 °C | Steady temperature at clock 1.0 | 70 °C |

Cooling is stored as W/K (the original's `coolingWPerK`), so stock is 1 / 0.45 = 2.22 W/K, and upgrades add to it.

### Upgrades in Phase 1

| Upgrade | Effect | Cost growth |
|---|---|---|
| Core | +1 core, up to the tier's grid | 1.15 |
| Memory | + one module | 1.13 |
| Uplink | next speed step | 1.15 |
| Power supply | + watts | 1.12 |
| Heatsink | +15% cooling | 1.12 |
| Fan | + fixed cooling | 1.10 |
| Marketing | + demand | 1.12 |
| Fast restart | shorter restart delay, 3 levels | 1.5 |

Phase 0 sets base costs. A new tier replaces the machine and carries over marketing and restart upgrades.

## 5. Phases

Each phase ends with every check passing, a commit, a git tag (`phase-0`, `phase-1`, ...) and an updated `PROGRESS.md`.

### Phase 0: headless economy

Tasks: scaffold; RNG and formatter; tables for tiers 1 to 5; `step`, `apply`, `derive`; a greedy "best payback" buyer; the balance report.

`npm run sim -- --hours 2 --strategy greedy-roi --seed 1` prints purchases with time, cost, income and bottleneck, then pass or fail. It exits with an error when:

- any of the first 15 minutes has a gap between purchases over 60 s, or the median gap is outside 15 to 60 s;
- any later gap is over 10 minutes;
- income grows more than 10x within 5 minutes;
- any one stage is the bottleneck for over 70% of the run, or any of the four never is;
- tier 5 is not reached, or is reached in under 30 minutes.

### Phase 1: one machine, playable

1. Schematic in one portrait SVG: demand, uplink, memory, core grid, billing, with power and cooling beneath.
2. The bottleneck glows and a sentence explains it: "Memory is the limit: it can serve 12 req/s, demand is 20."
3. Clock slider showing predicted power and steady temperature **before** the player commits.
4. Heat gauge with 80 and 90 marks; shutdown overlay with countdown and cause.
5. Upgrade list with cost, effect and the resulting income change. "No gain right now" where that is true.
6. Locked slots with prices; next goal and progress bar always visible.
7. Save every 10 s and on hide, keeping the previous save as a backup. Export and import as text, with validation before replacing anything.
8. Offline earnings up to 8 hours, with a summary.

**Checks:** bottleneck matches a brute-force minimum over 1,000 random states; stock machine shuts down at clock 1.5 and recovers; stays up at clock 1.2; save round trip is identical; corrupt import leaves the current save intact; offline within 1% of stepping; the browser test buys, overclocks, shuts down, recovers, reloads and keeps its money at 375 x 812; no console errors.

### Phase 2: jobs, eras, events, bills

- **Jobs.** The player splits capacity between job types with sliders. Each job has needs per unit of work, a price and a demand level.

| Job | Leans on | Character |
|---|---|---|
| Web hosting | network | steady, low pay |
| Storage | disk, network | steady, sticky customers |
| Rendering | GPU | spiky |
| AI inference | GPU, memory | late era, high pay |
| Volunteer research | CPU | little cash, earns reputation |
| Security work | CPU | needs reputation, pays well |

- **Calendar:** starts in 2000, 9 minutes per game year, so a month is 45 s. Online only.
- **Prices** drift around an era average and always return toward it.
- **Events:** at most one major event at a time, 20 s warning where realistic, 1 to 4 minutes long, never a game over. Each lists its effects as data.
- **Bills:** monthly power, rent, bandwidth and staff. Show net income, not gross.

**Checks:** no job is best on all hardware; every event changes the ranking of at least two choices; every tier's power bill is at most 40% of income; a two-hour greedy run never goes bankrupt.

### Phase 3: space, credit, loans

- Garage, rented unit, colo cage, warehouse, own data center: each with capacity, rent, power limit and credit requirement.
- Credit score 300 to 850, starting at 600. On time +5, missed -40.
- Loans show total cost before signing. Two missed payments bring a warning, three bring repossession of the financed item only.

**Checks:** a loan run beats a no-loan run when used well, a reckless run loses equipment, and no run becomes unrecoverable.

### Phase 4: racks, power, network

- Rack of 42U with a switch, power strip and circuit. Aggregates: bandwidth, power, heat.
- A breaker trips after 5 s over its limit; the player resets it.
- Per-server bandwidth is the smaller of its link and its share of the uplink.

**Checks:** four fixed scenarios, limited by power, ports, uplink and cooling, each name the right cause. A one-server rack matches the single-server result.

### Phase 5: parts market

- Parts with socket, memory type, wattage, lanes and era. Build, buy prebuilt, or buy used.
- Used parts have a visible failure chance. Resale value falls with age.

**Checks:** every incompatible pair gives a specific sentence, and every era has at least one valid build.

### Phase 6: floor editor

- Grid placement, pinch zoom, tap-to-place, undo. Cable length is grid distance x 1.3, rounded up to a standard length.
- Only outputs the Phase 4 numbers.

**Checks:** moving a switch changes length and cost; an over-length link names the cable needed; 40 racks stay smooth on a mid-range phone.

### Phase 7: prestige and release

- Prestige from `floor(sqrt(totalEarned / 1e9))`, checked so the first lands at 6 to 10 hours of play.
- Stats, settings, reduced motion, colour-blind-safe states, install and offline test.

**Checks:** offline launch works, and a simulated run reaches prestige in the target range.

## 5b. Redesign: build it from parts (pulls Phase 5 forward, replaces the Phase 1 upgrade ladder)

Why: buying "+1 core" and "+1 memory" in a fixed order felt brainless. The player should choose a kind of machine and live with the trade-offs.

**Start.** The player begins with cash and **no computer**. Nothing earns until a bootable build exists. The screen says exactly what is missing ("Needs a CPU", "The board does not fit this case").

**Parts** (eight kinds, about 4 to 6 models each, unlocked by game year like the old tiers):

| Part | What it sets |
|---|---|
| Case | Form factor and size (1, 2, 3 or 8 units). Size must fit the room you rent; the room sets the rent. Fan mounts, base cooling, the largest board and power supply it takes, the tallest cooler it clears. |
| Motherboard | Form factor (ITX, ATX, server), CPU socket type and count, RAM type and slots, card slots, idle watts, price. |
| CPU | Socket, cores, requests per core, watts, price. |
| RAM stick | Type, size, watts, price. |
| Network card | Mbps (also drives the bandwidth bill), needs a card slot. The board has a slow built-in port. |
| Power supply | Watts, price. Limited by the case. |
| Cooler | Cooling in W/K and height. |
| Fan | Cooling in W/K, one per fan mount. |

**Trade-offs by form factor.** ITX: cheap, tiny rent, but 1 socket, 2 RAM slots, 1 card slot, little airflow, low-profile coolers only, small power supply. ATX: the middle. Server: 2 sockets, many RAM slots and card slots, big airflow, high idle watts, high rent, high price. A small build is not worse, it suits different jobs and eras.

**The stage chain does not change** (demand, network, memory, compute, heat). Parts only feed it: cores and requests per core give compute, RAM total gives memory, card Mbps gives network, watts and cooling give heat and the power limit. Jobs, events, bills, bottleneck display and the calendar all stay.

**Selling.** Any part can be sold, mounted or not. Resale is a fraction of the price paid, falling with game-years of age down to a floor, and always below the price paid, so buying and selling in a loop always loses money. Full slots are what force a swap: the net cost of an upgrade is the new price minus the resale of what leaves.

**Rules that keep it fair (each has a test).**
1. Size is room capacity: a closet holds 2 units, a spare room 3, a garage 8. The room sets the rent, a case that does not fit cannot be bought, and for now a room holds one machine (several machines per room is open, see DECISIONS.md).
2. Resale comes from the price paid, not the current market, so shortages and Black Friday cannot be exploited.
3. No softlock: in every era, starting cash (or cash plus resale of what you own) buys a working build.
4. Every incompatible pair gives a specific sentence.
5. In every era no single build is best for every job mix.
6. Bills and rent are 0 with no machine; offline catch-up earns 0.
7. Save version 3: an old save's machine is sold at resale into cash and the player starts with no computer (logged in DECISIONS.md).
8. Bot: candidates are every slot swap and each case or board change, ranked by payback on the net cost.

**Slices, each keeping npm run check green:** (1) parts data and `machineStats(build)` behind the same interface; (2) shop, build and sell screen; (3) the bot rewrite; (4) rebalance.

## 6. Interface rules

- Portrait first. Bottom tabs appear only once their feature exists.
- Touch targets at least 44 px, nothing hover-only, text contrast at least 4.5:1.
- Blue for data, orange to red for heat, green for money. State is never shown by colour alone.
- Every slowdown has a plain-language reason and a suggested fix.

## 7. Overnight run protocol

**Scope:** Phases 0 and 1, then Phase 2 only if every Phase 0 and 1 check passes. Then stop. Phases 3 to 7 wait, because they build on pacing that a person should play first.

1. Work on branch `overnight`. Never push, publish, deploy or touch files outside the project.
2. Stay inside this folder. `camviewer/` and `homeguide/` sit in the parent folder and are unrelated; never touch them.
3. Commit after each task that passes `npm run check` (types, unit tests, sim, build). Never commit a failing state as done.
4. After each commit update `PROGRESS.md`: done, next step, known problems, exact resume command. A fresh session must be able to continue from it alone.
5. Ambiguous point: take the simpler option, log it in `DECISIONS.md`, continue.
6. Same failure three times: log it, take the simplest workaround that breaks no check, or move to another task in the phase.
7. Never weaken a test or a balance limit to make it pass. If a limit looks wrong, log why and leave it failing.
8. Only install the packages named in section 3.
9. Finish with a morning report in `PROGRESS.md`: what works, how to run it, what failed, pacing notes, the five numbers to tune first, screenshots.

## 8. Risks

| Risk | Response |
|---|---|
| Usage limit stops the run | Small commits and `PROGRESS.md`; resume from there |
| Passes tests but is not fun | Person plays Phase 1 before Phase 3 begins |
| Balance drifts | `npm run sim` is part of every check |
| Phone clears browser storage | Request persistent storage; export from Phase 1 |
| Scope creep | Floor editor and parts market stay last |
