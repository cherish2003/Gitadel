# Visual language

How Gitadel turns a repository into an isometric village. Visual rules live as data in
[`src/engine/mapping/visual.ts`](../src/engine/mapping/visual.ts) and
[`src/engine/mapping/lenses.ts`](../src/engine/mapping/lenses.ts). To change the look, tune those files, not the renderer.

## The village

| Code concept | City element |
|---|---|
| Repository | The village, an island in the ocean |
| Main entry point (≤ 2 folders deep), or the repo itself | **Town Hall** in the central plaza. Its level (1–10) comes from project maturity and health. |
| Top-level folder | **District**: a walled compound with gates, a name plate, and a ground tint in its dominant language's colour |
| Folder that holds more than 22 % of the repo and has sub-folders (e.g. `packages/`) | Promoted: each sub-folder becomes its own district |
| Nested folders (depth 1–3) | Sub-plots inside the district, ringed by hedges. Deeper folders are packed together without hedges. |
| File | **Building** on the tile grid |
| Deleted file (known from history) | **Tombstone** on its old plot |
| Vendored or generated file | Grey warehouse, fenced off and excluded from debt visuals. A district that is ≥ 60 % vendored gets a gravel yard. |
| Root-level files (`README.md`, `package.json`, …) | Small buildings around the Town Hall plaza |

Districts are placed in rings around the Town Hall. The districts others depend on most sit closest to the centre.
The layout is computed from **every file that ever existed**, so buildings never move while you replay history.

## Building type by file role

The role comes from the analyzer, which classifies it from the path
([`file-role.ts`](../src/shared/file-role.ts)).

| Role | Building |
|---|---|
| entry | Keep (stone tower with turrets and a flag) |
| source | House (< 150 LOC) → Workshop (< 600) → Great Hall |
| test | Defense tower (stone tower with a ballista and a shield) |
| config | Utility (tank, pipes and gauges) |
| docs | Library (round wizard tower) |
| asset | Storage (gold-banded vault) |
| build / CI | Barracks (crenellated hall with banners) |
| manifest | Trading post (market stall with striped awning) |
| vendored / generated | Warehouse |

## How a building is built

| Metric | Visual |
|---|---|
| Lines of code (max over history) | Footprint: 2×2, 3×3 or 4×4 tiles |
| LOC + complexity | Storeys (1–9). Walls stretch, roofs stay proportional. |
| Maturity: commits, age and stability | **Level 1–10**, which sets the material band: |
| L1–2 | Wood and thatch |
| L3–4 | Stone with terracotta roof |
| L5–6 | Brick with blue tiles |
| L7–8 | Reinforced stone and gold trim; ornaments (spires, flags, domes) appear |
| L9–10 | Royal white marble, purple roof, gold |

## Technical debt = condition

Overall debt score (0–100) → condition tier:

| Tier | Score | Look |
|---|---|---|
| Pristine | 0–19 | Bright paint |
| Worn | 20–39 | Desaturated, grime and moss at the base |
| Cracked | 40–59 | More grime; symptoms appear |
| Failing | 60–79 | Scaffolding, blue tarp on the roof, smoke |
| Critical | 80–100 | On fire (embers, dark smoke), roof partially collapsed, rubble |

Each kind of debt has its own readable symptom (`SYMPTOMS` in `visual.ts`):

| Debt kind | Symptom |
|---|---|
| Complexity ≥ 50 (tier ≥ Cracked) | Structural crack decals |
| Complexity ≥ 65 (tier ≥ Failing) | The building leans |
| Duplication ≥ 50 | Identical clone shacks bolted on |
| TODO / FIXME ≥ 40 | Yellow warning boards |
| Outdated dependencies ≥ 55 | Rusted trim and pipes |
| Lint ≥ 50 | Weeds and litter around the base |
| Missing tests ≥ 60 | Unguarded: no shield emblem. Source files with ≥ 60 % coverage get a blue shield. |
| Smells ≥ 60 (tier ≥ Cracked) | Holes and patches in the roof |

## How debt spreads

- **Exposure:** the weighted debt of a file's dependencies, over 1–2 hops (70 % direct, 30 % second hop).
  Exposure above 25 shows as **soot streaks**, so inherited debt looks different from a building's own debt.
- **Supply roads:**
  - File imports are combined into district-to-district flows. Each flow is routed over the road grid, and every
    road tile counts the traffic and debt carried over it.
  - Roads carrying high debt get worn, cracked asphalt with potholes, and **smog** drifts along them.
  - Selecting a district animates its supply routes along the roads, coloured by the debt they carry.
- **Selected building:**
  - Animated arcs bring supplies in from its dependencies, coloured by their debt.
  - Blue arcs go out to its dependents.
  - Cyan arcs connect it to the test towers that defend it.
  - A selected test tower shows its **defense range ring**.

## Tests as defenses

A district's LOC-weighted source coverage sets how intact its walls are. At ≥ 80 % the walls are intact; lower
coverage knocks out up to 70 % of wall segments, leaving rubble gaps. When the model has no coverage data at all,
walls stay intact.

## Activity and people

| Signal | Visual |
|---|---|
| Contributors active in the last 14 days (30 days during replay) | Builders walk around the building they touched last and stop to hammer |
| High churn (churn30 > max(60, 35 % of LOC)), or files edited recently during replay | Construction crane with a rotating jib |
| Open pull requests | Floating green diamond marker (grey when the PR is a draft) |
| Top owner | Banner in the contributor's colour |
| Bus factor 1 (one person owns > 50 %, source ≥ 80 LOC) | Red warning pennant on the roof |
| Timeline replay | New files rise from the ground in a dust cloud; edits flash blue; level-ups sparkle; deletions leave tombstones |

## Lenses

A lens recolours every building, but keeps its shape and condition visible. Lenses: debt, exposure, churn
(log-scaled), coverage (grey when unknown), ownership, bus factor, age and language (GitHub linguist colours).
The ground desaturates while a lens is active.

## Zoom levels: from files down to lines

The city works at three levels. Each is driven by more detailed data (see [contract.md](contract.md)).

| Level | You see | Data |
|---|---|---|
| 1 · City | One building per file | CityModel file metrics |
| 2 · Facade | One band of storeys per function on the building wall, one window per slice of lines | CityModel `files[].symbols` |
| 3 · Interior | Inside a building: one hall per function, one room per control-flow node, one brick per line | FileDetail, fetched when you go inside |

### Level 2: facades

Facades appear on every building when you zoom in close (≥ 18 px per tile), and always on the selected building.
The wall reads like a book **from the ground floor up**: line 1 is at street level and the last line is under the
roof. Each function is a band of windows. A darker trim slab marks where one function ends and the next begins, and
alternate bands are tinted so neighbours are easy to tell apart.

| Window | Meaning |
|---|---|
| Lit (warm yellow) | Covered by tests. The share of lit windows in a band is the function's coverage. |
| Dark | Not covered |
| Steel blue | Coverage unknown |
| Brown planks | The function has lint issues |
| Yellow sticker | TODO / FIXME inside |
| Diagonal crack | Complex (complexity ≥ 10 or nesting ≥ 4) |
| White frame | Changed in the last 30 days |
| Boarded-up grey with cobweb | Unused (no known callers) |
| Amber band | The function you hover in the inspector's function list |

At most 64 functions per building are drawn (the largest ones win). Facades are hidden during timeline replay,
because the function list describes HEAD.

### Level 3: inside a building

Enter with the inspector's **enter building** button, the **Enter** key, a double-click on an already-selected
building, or by clicking a function in the inspector's list. The city stays dimmed behind; Esc goes back.

**The cutaway** (left) is the building cut open: one **floor per function** (methods, constructors and tests too),
the ground floor being the first function in the file, as on the facade.

| Floor | Meaning |
|---|---|
| Window strip | One window per slice of lines: lit = ran in the tests, dark with a rust rim = never ran, slate = unknown |
| Name colour | Coverage of the function (red → amber → green), plain when unknown |
| Blue bracket | A wing: the class or test suite the floors belong to |
| Badges (at most 3, most important first) | ◌ never ran · 🔥 complex (10+ paths) · ⤓ deeply nested · ↕ long (60+ lines) · ✎ TODO · ⚠ lint · 🕸 nobody calls it |
| Amber outline | The floor shown on the right. The riskiest floor (complexity × untested, nesting, issues, length) opens first. |

**The tracks** (right) draw the selected function's control flow as a railway beside its code. Every line of code
sits on the same row as the track that runs it.

| Code | Tracks |
|---|---|
| Straight-line statements | A **stop** (rounded platform) on their lines |
| `if` / `else` | A **junction** (diamond). The line splits: the code inside the `if` is on a **siding** to the right (nested code moves further right, like indentation); the path that skips it stays on the trunk. Both rejoin where the code continues. |
| `switch` | A fan junction: one siding per case |
| Loop | A junction with ↻; the body is a siding, and a dashed **arc** brings trains back up to the loop header (`continue` too) |
| `return` | A green **buffer stop**: the line ends here |
| `throw` leaving the function | A red **derailment** cross |
| `try` / `catch` / `finally` | Safety net, recovery siding (dashed orange exception track), always-stop |
| Rail colour | Gold solid = ran in the tests · rust dotted = never ran · slate = no coverage data |
| `↷ 42` | A jump: more than six tracks would run side by side, so this one is shown as "continues at line 42" |
| Unreachable code | A faded station |

Click a station (or a line) to see what it is, how often it ran and its source; the card also lists the calls the
function makes: calls into the same file open that floor, calls into other files open that building. Per-line hit
counts (red `0` = never ran) and issue dots sit in the code gutter.

## Training mode

Puzzle visuals (see [vision.md](vision.md) for how the puzzles play):

| Visual | Meaning |
|---|---|
| Pink flag and pulsing ring | Blast Radius epicenter: the file that changes |
| Amber flag | A building you marked as affected |
| Small cyan flag | A building you probed (its dependencies are revealed in the inspector) |
| Cyan flag | A building revealed by a hint |
| Fog of war | During Blast Radius, selecting a building shows no dependency arcs and the inspector hides *used by* and *defended by* until you probe |
| Green flag + arc from the epicenter | Reveal: affected building you found |
| Red flag + arc | Reveal: affected building you missed |
| Grey cross | Reveal: building you marked that was not affected, or a wrongly accused station on the tracks |
| Magenta station rings and line marks | Bug Hunt: stations that overlap failing-run coverage and the exact lines reached. Previous and Next clue browse the current floor in source order. The coverage records reached lines without an execution sequence. |
| Amber exclamation mark and “Error surfaced here” button | Bug Hunt: the line named by the top stack frame, when that frame belongs to the file and the line is visible on the current floor. The bug reveal uses a separate red marker. |
| Magenta glow (suspicion lens hint) | Stations on the failing route, brighter when passing tests rarely or never reach them |
| ✕ on a floor | A floor where you accused a station |
| Pulsing red ring, red line, 🐞 floor | Bug Hunt reveal: the station the fix changed, with the fix diff in the station card |

## Defend

| Visual | Meaning |
|---|---|
| Card chips | Inputs: one card per parameter makes a train (a test) |
| "it returns ___" / "it throws" | The check at the end of the line (an assertion). "Copy what the code returns" fills it from the code: a snapshot, marked as such. |
| Gold rails after a run | Tracks at least one train went down; dotted rust = no train went there |
| Cyan rings | The route of the selected train |
| 💥 at the end of a line | A goblin (mutant) on that line that a train caught |
| 👺 at the end of a line | A goblin that escaped: either no train reached its line, or one did but its check could not tell the difference |
| ⚠ false alarm | A train whose check disagrees with the spec: it fails on correct code, so it catches nothing |
| 🐛 bug! | A train, written from the spec, that fails on the shipped code: it caught the real bug (levels 7 and 8) |
| 🛡 🚂 🎯 | The three stars: every goblin caught · every station visited · within par with no false alarms (or the real bug found) |

## Siege and Raid

The games draw on top of the city (rules and the real lesson behind each one: [siege.md](siege.md)).

| Visual | Meaning |
|---|---|
| Red route on the roads | Where a bug born in that file will walk: out of its door, through the files that import it, to the Town Hall |
| Badge over a roof: 🐜 🦂 👻 🗿 🧟 ×n | Bugs that will hatch in that file at the next release; ❔ = unknown until reviewed |
| Badge colour | Per the live forecast: red = nothing stops them, amber = some, green = all; grey = unknown |
| Blue badge: 🏹 💣 🛡️ + perk glyphs | Defenses on a file with no threats (in planning and while scouting a raid) |
| Blue-roofed tower on a roof | Unit test; orbiting gems are its perks (orange Boundary, purple Branches, green Regression) |
| Cannon on a roof | Integration test; when selected, red arcs show the imported files it also covers |
| Spinning crystal on the Town Hall | End-to-end sentinel |
| Teal fence around a building | Type wall |
| Dashed ring around the selected file | The engagement zone of its towers |
| Night | A release (or a raid) is on: windows light up |
| Bugs with a coloured ring and a health bar | Ring colour = kind; bigger = tougher (Golems are huge) |
| Arrows, cannonballs, bolts | Unit, integration, end-to-end shots; "flaky miss" = an e2e shot that missed |
| ✓ caught · 🛡️ blocked by types · ⚡ hotfixed · 📌 pinned | How a bug was stopped |
| 💀 …it twitches / REGRESSION! | A zombie that will rise again / has risen |
| RIPPLE! | A Golem broke a module: an Imp hatches in the importer it walked through |
| Screen shake, red edge flash, fire on the Town Hall | A bug reached production (Raid: a gold flash, it's good for you) |
| Building on fire after a release | Its bugs got through: the code there heats up and breeds more next sprint |
| Building cleaned up | Refactored |

## HUD resources

| Resource | Meaning |
|---|---|
| Gold | Total lines of code |
| Elixir | LOC-weighted test coverage |
| Dark elixir | Debt points: Σ debt/100 × LOC (non-vendored) |
| Builders | Contributors active in the last 30 days / all contributors |
| Trophies | Health score: 100 − 1.1 × average debt − critical share penalty |
| Town Hall level | Maturity (age, size) blended with health |

In Siege the top bar shows the game's own resources instead: ⏱ dev-days (planning) or ⚡ on-call points (release),
❤ uptime and 👥 users. In Raid: production damage with the three star marks, the clock and 🪖 army points.

## Tactical coding board

The v1.1 preview uses three labeled service pieces: Gateway, Cache, and Catalog. A selected move outlines its target in gold and previews the changed behavior. The event timeline shows upcoming pressures and labels each resolved turn as held or damaged. Effort and trust show resource consequences. Generated code is an optional inspection panel, with additions highlighted; move history preserves the full source at each turn. This board represents the authored practice service, not measured properties of the loaded city.
