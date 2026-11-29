# Siege and Raid: the game

Gitadel's games turn a repository into a strategy game whose rules are engineering tradeoffs. The city is the
board: the files are the buildings you defend, the imports are the roads bugs walk, the Town Hall is production.
Every rule mirrors something real, and every bug points at real code.

- **Siege**: you defend. Each sprint you spend limited dev-days on tests, types and refactors, and ship the
  roadmap; each release, bugs hatch in your riskiest code and march on production.
- **Raid**: you attack. The city is defended by its real test files and a careful AI team; you send bug troops in
  and find where the tests are thin.

The rules are in [`src/siege/`](../src/siege) (pure TypeScript, no rendering, fully tested). The engine draws the
battle ([`src/engine/render/battle/`](../src/engine/render/battle)), [`src/app/siege.ts`](../src/app/siege.ts) runs it
and [`src/ui/siege/`](../src/ui/siege) is the game screen.

## Why it is built this way

The earlier training modes (Bug Hunt, Blast Radius, Defend) are good exercises, but they are quizzes: one question,
one right answer, played in a side panel while the city sits idle. A game needs:

| A game needs | What Siege does |
|---|---|
| Choices with tradeoffs | Dev-days are scarce: tests now, a refactor that pays later, or shipping the roadmap |
| Consequences over time | Debt compounds: files that let bugs through heat up and breed more; hacks heat them too |
| The board is the world | You play on the city: tap files to build, watch bugs walk real dependency roads |
| Tension and spectacle | Night release, bugs on the streets, towers firing, breaches shaking the screen |
| A loop and a meta loop | Sprint → release → debrief, five times; stars, records, Veteran mode, Raid on the other side |
| Fast, clear feedback | A live forecast while you plan; every escaped bug explains the defense that was missing |

## Siege

### The loop

1. **Plan** (turn-based, no clock). The threat intel lists what will hatch where; red badges on the roofs and red
   routes on the roads show it on the map. Pick a card, tap a file. The **forecast** re-simulates the release after
   every move: ✓ stopped, ✗ escaping, ? unknown, uptime lost.
2. **Release** (real time, at night). Bugs hatch in their file, walk out of its door and through the files that
   import it to the Town Hall. Towers fire; bugs that arrive cost uptime. You have **on-call points** (1 + unspent
   dev-days) for live moves: ⚡ hotfix a bug you can see, or build in an emergency. Speed 1×/2×/4×, pause, skip. The
   camera follows the bugs until you pan or zoom yourself.
3. **Debrief.** For every escaped bug: its kind, the real file and the function it most likely lives in, *why* it got
   through and what would have stopped it, and a button to go inside the code.
4. Five sprints make a **season**, scored with three stars and a Markdown **test plan**: every defense you built,
   written as the real task it stands for.

### Bugs

| Bug | Real bug class | Hatches in | Counter | Special |
|---|---|---|---|---|
| 🐜 Off-by-one Imp | boundary errors | big files with loops and indexes | unit test + 📏 Boundary (2×) | fast, fragile |
| 🦂 Logic Flipper | wrong or inverted conditions | complex code | unit test + 🔀 Branches (2×) | plain unit tests deal only 0.6× |
| 👻 Null Wraith | null / undefined | dynamically typed languages | 🛡️ type wall | never leaves a walled file |
| 🗿 Ripple Golem | breaking change in a shared module | files with many importers | 💣 integration test (2×) | unit tests deal 0.25×; drops an Imp in every importer it walks through (callers of a broken API break too) |
| 🧟 Regression Zombie | a fixed bug coming back | high-churn files | unit test + 📌 Regression (1.5×) | rises once after a kill; on its second life only pinned, integration or e2e tests can see it |

A first season is a **curriculum**: sprint *n* introduces bug *n* (with a banner explaining it), so the five
lessons arrive one at a time. **Veteran** seasons have every bug and card from day one (and a seventh dev-day).

### Defenses

| Card | Cost | Rule | Real lesson |
|---|---|---|---|
| 🏹 Unit test | 1 | Archer tower: shoots bugs **born in its file** while they are near it | cheap and fast, but it only sees one file |
| 📏 🔀 📌 Perks | 1 | Upgrade a unit tower: Boundary, Branches, Regression | how you test matters, not only that you do |
| 💣 Integration test | 2 | Cannon: shoots bugs born in its file **or any file it imports** | modules tested together catch what's between them |
| 🔮 End-to-end test | 3 | Sentinel at the Town Hall: hits anything that arrives, but every second shot misses | catches anything, late and flaky |
| 🛡️ Type wall | 2 | Wraiths born in the file never get out | types remove whole classes of bugs |
| 🔧 Refactor | 2 | Removes one bug now; future bugs there are 50% rarer and 30% weaker (twice max) | simpler code breeds fewer bugs |
| 🔍 Code review | 1 | Reveals the hidden (?) threats of a file | review turns unknown risk into known risk |
| ⚡ Hotfix | 1 on-call | Zap one bug during a release | works, but each one is a test you didn't write |

The core rule, mirroring mutation testing: **a tower only shoots a bug if its test executes the bug's code** (the bug
was born in a file it covers) **and the bug is within its zone.** A test that doesn't run the code can't catch the
bug, however close it walks.

The repository's **own test files** are towers too (🗼 suites): each one defends the files it imports.

### The roadmap

Each sprint brings a feature ticket, titled after a real commit to the files it touches when the history has one.
Ship it **Clean** (3 days, comes with a free unit tower), **Quick** (2 days, +1 fresh bug per touched file in this
release) or **Hack** (1 day, +2 fresh bugs and the code there heats up). Shipping wins users; users × uptime is the
score. This is the central tradeoff of the job, as a mechanic.

### Where bugs come from (the board)

[`board.ts`](../src/siege/board.ts) turns the city into a board:

- **Risk** per source file: percentile blend of complexity (0.32), churn (0.24), debt (0.24) and size (0.20), lowered
  for files an existing test covers (×0.65) and by measured coverage. Bugs are drawn from the 14 riskiest files of the
  front with weight risk³ × heat × refactor factor, so hot spots keep breeding sprint after sprint.
- **Bug kind** per file from its traits: Imps where code is big, Flippers where it's complex, Wraiths where there are
  no static types, Golems where many files import it, Zombies where it changes a lot.
- **Front**: the district with the riskiest files (you can pick another in the intro).
- **Routes**: from the file, through up to two importers (closest to the Town Hall in the import graph), to the
  Town Hall. Walked over the real road grid with Dijkstra (roads are cheaper than lawns), door to door, so bugs are
  always on the streets. Bugs walk at their own pace near buildings, where the fighting happens, and rush the open
  road in between.

### Determinism, forecast and balance

The release is a fixed-step (20 Hz) deterministic simulation ([`battle.ts`](../src/siege/battle.ts)). The same
season seed and the same moves give the same battle, which makes three things possible:

- the **forecast** in planning (the release simulated with the known threats);
- **tests** of every rule ([`tests/siege.test.ts`](../tests/siege.test.ts));
- **auto-play balance**: a reference planner ([`ai.ts`](../src/siege/ai.ts)) that scouts, counters each known bug
  and ships the roadmap. Over 16 seeded seasons on the two demo cities it survives 15, with about two stars on
  average. A team that builds nothing loses production in 14 and scrapes through the other two at 1% uptime.
  Veteran is meant to be hard: the same planner survives 6 of 16. Tests check the first two on fixed seeds.

`?siege=<seed>` and `?raid=<seed>` replay a given game.

### Stars and records

★ production survived the season · ★ every roadmap ticket shipped · ★ uptime ≥ 75%. Best stars, score and the number
of seasons are kept per repository in this browser (`gitadel.games.v1`).

## Raid

The same battle, from the other side. The defenders: the repository's own test files plus an AI team with a budget
that puts a sentinel at the Town Hall, defends the three riskiest files in depth (a unit tower with the right perk,
plus a type wall or a cannon where the likely bug calls for one) and covers the rest with one tower each, skipping a
few as real teams do.

You have **15 army points** and **75 seconds**. Pick a troop (Imp 1, Flipper 2, Wraith 2, Zombie 3, Golem 4), tap a
file of the district. Production damage: ★ 30% · ★★ 60% · ★★★ outage. The debrief lists the **weak spots** you found:
the files your troops walked out of, then risky files nothing tests. That list is a real review of the codebase.

The skill is the mirror image of defending: read what defends a file (tap it), then send what it can't counter.
Golems into files without integration tests, Wraiths where there is no type wall, anything where no test runs.

## The glass box

Siege is a model, not a run of your test suite. Arcade numbers sit on top, but everything underneath is real:
files, imports, risk metrics, test files, commit history, and every bug traced to a real function. The game says so
in the debrief ("Real bug: …"), and every bug, file and defense links back to the code. The test plan at the end is
honest about it: it lists the work the season suggests, not tests that exist.

What is simulated: which bug appears where (sampled from risk), how many hit points things have, how fast they walk.
What is not: where the risk is, what imports what, which tests exist, which function a bug would live in.

## Controls

| Input | Action |
|---|---|
| Click a card (or `1`–`9`), then click a file | Play it there |
| Click a file | Its card: risk, threats, every defense on it, **Inspect the code** |
| `Space` | Release (planning) · pause (battle) |
| `Esc` | Put the card down, close the field guide |
| ⚡ Hotfix, then click a bug | Zap it (release) |
| `1×` `2×` `4×` `⏸` `⏭` | Battle speed, pause, skip to the end |
| 🔊 📖 ✕ | Sound, field guide (every bug and defense), leave |

Going inside a building to read code pauses the battle.

## What's next

- **Real coverage** (lcov from CI) as pre-built towers, so the starting city is what your tests really cover.
- **Bugs from history**: spawn the bug kinds the repository's own bug-fix commits show, in the files they touched.
- **Asynchronous raids**: defend your city once, let others raid it, keep the replays.
- **Play = work**: export the season's test plan as issues, and score a season against what the team then ships.
