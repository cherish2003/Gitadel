# What we are building

**Gitadel is a game engine for software judgment.** It turns any GitHub repository into a living
isometric city. Engineers use it to *see* how a system is built, to *play* it as a strategy game whose
rules are engineering tradeoffs (defend it in **Siege**, attack it in **Raid**), to *train* their judgment on
puzzles mined from that codebase's own history, and eventually to *build* features by making decisions while AI
writes the code.

The one-line pitch: **chess.com for software engineering, played on real codebases.** Or, for players: *Clash of
Clans where the village is your repository and the raiders are its bugs.*

This document explains the product: the problem, the idea, what exists today, how it works and where it goes next.
For the details, see [siege.md](siege.md) (the game), [visual-language.md](visual-language.md) (every mapping from
code to city) and [contract.md](contract.md) (the backend contracts).

## The problem

1. **The job is turning into judgment.** AI is getting good at writing code. It cannot own the decisions: where
   logic should live, what a change will break, which shortcut will hurt later, which failure the tests miss. Those
   decisions are becoming the job.
2. **Judgment is learned badly.** Feedback on a design decision arrives months later, mixed up with everything
   else, so most lessons are never learned. Research on expertise (Kahneman and Klein) found that reliable
   intuition only forms where feedback is fast and clear. Software design is the opposite.
3. **The apprenticeship is disappearing.** AI is starting to do the grunt work juniors used to learn on, and
   nothing replaces it.
4. **Systems are invisible.** Architecture lives in a few people's heads. Pull requests show lines of text, not
   structure. Tech debt cannot be seen, so it never gets prioritized.

## The idea

**Make systems visible, then fast-forward consequences.**

- **Visible:** a repository is a city. Folders are walled districts, files are buildings, dependencies are roads,
  tech debt is the condition of each building. You can zoom from the whole system down to a single line.
- **Fast-forward:** make a move and see in minutes what it would cost in months: the ripple through dependents, the
  bug the tests miss, the follow-up change that becomes painful. Fast, clear feedback is the biggest lever on how
  quickly people learn.

There are precedents:

- Pilots practise engine fires in simulators. Engineers meet most failures for the first time in production.
- Chess did not die when engines beat humans. Training changed (engine analysis with a live evaluation, daily
  puzzles, instant ratings), and players now become grandmasters at 12.

Gitadel aims to be that simulator and that chess board for codebases.

## Who it is for

| Who | What they get |
|---|---|
| Engineers, juniors especially | A place to practise judgment on real code, with fast feedback and a rating that shows growth |
| Teams | Onboarding onto a codebase in hours instead of months; architecture and debt that everyone can see |
| Tech leads | Evidence for design discussions ("look at the ripple"), and a way to make maintenance work visible |
| Later: hiring | A skill signal earned on realistic code, instead of puzzles nobody meets at work |

## The experience: see → play → train → build

### 1. See (built)

The city has three zoom levels, each driven by more detailed data:

| Level | You see | Data |
|---|---|---|
| City | One building per file. Size, height and material come from lines of code, complexity and maturity; the condition (from pristine to on fire) comes from tech debt. Debt spreads along dependency roads as smog. | CityModel |
| Facade | Zoom in close: each function is a band of windows on its building. Lit windows are covered by tests, dark ones are not; planks, stickers and cracks mark lint, TODOs and complexity. | CityModel `symbols` |
| Interior | Go inside a building: it is cut open, one floor per function, with badges for what needs attention (never ran, complex, deeply nested, long, TODO, lint). The riskiest floor opens first, its control flow drawn as railway tracks beside the code: junctions for ifs, sidings for nested code, loops that come back around, buffer stops for returns. Gold rails ran in the tests, dotted rust rails never did. | FileDetail |

A timeline replays the repository's history: buildings rise, decay and get repaired.

All of it works on **real repositories**: paste `owner/name` and the analysis server (or, without a server, the
browser) clones or downloads it and measures it with tree-sitter: functions, complexity, imports, copy-paste,
TODOs, test reach and git history. See [server.md](server.md#what-the-analyzer-measures).

### 2. Play: Siege and Raid (first version built)

**This is the product's center.** Puzzles ask one question with one right answer; a game makes you take many small
decisions under scarcity and watch their consequences unfold. Siege does that on your own codebase, with the
tradeoffs of the job as its rules. The full design is in [siege.md](siege.md).

- **Siege (defend).** A season of five sprints on one district. Each sprint: spend 6 dev-days on unit and
  integration tests, end-to-end sentinels, type walls, refactors and code reviews, and ship the roadmap Clean, Quick
  or Hack. Then release: at night, bugs hatch in the riskiest files and walk through their importers to the Town Hall
  (production) while the towers fire. What gets through costs uptime and heats the code up for next sprint.
- **The bugs are real bug classes**, with their real counters: off-by-one Imps (boundary tests), Logic Flippers
  (branch tests), Null Wraiths (types), Ripple Golems that break every caller of a shared module (integration
  tests), Regression Zombies that come back (pinned regression tests). A first season introduces one per sprint.
- **Glass box.** Where bugs hatch comes from measured risk (complexity, churn, debt, size, test reach); the roads are
  the real imports; the repository's own test files are towers. Every escaped bug names the real file and function,
  why it got through and what would have stopped it, with a button to read the code.
- **Fast feedback.** A forecast re-simulates the release after every move. The release takes about half a minute.
- **Raid (attack).** The same battle from the other side: send troops into a city defended by its real tests and
  an AI team, and find where the tests are thin. The weak spots it reports are a code review.
- **What you take away:** stars and a record per repository, and a **test plan** (Markdown) that lists every defense
  you built as the real task it stands for.

### 3. Train (first version built)

The **Training grounds** (the **⚔ training** button, or `?train`) offer puzzles made from the city itself. Each
puzzle has a true answer, taken from what actually happened, so grading is fair and needs no opinions.

#### Bug Hunt: find the station where the bug lives

- **The setup:** a bug report, the way a user or CI would write it: a title, a symptom, an error message, a stack
  trace and the failing test.
- **The play:** follow the clues through the city (stack frames, the failing test's tower, what it depends on), walk
  into buildings, and read the code. Magenta marks show which lines the failing run reached. Browse those clues
  in source order, compare them with passing test coverage, and jump to the symptom when a stack frame provides
  its line. Select a station and **accuse** it. Three guesses.
- **Difficulty:** *easy* gives a stack trace with the line where the failure surfaced (practice reading traces and
  working backwards); *medium* gives only the function, with several dark stations on the failing route; *hard*
  gives only the failing test. Reports describe the symptom by feature, never the function or variable at fault.
- **Hints** (they cost points): show the building, narrow to the function, and the **suspicion lens**, which makes
  stations on the failing route glow by how rarely passing tests reach them.
- **The reveal:** the guilty station pulses red and the fix is shown as a diff.
- **What it teaches:** reading stack traces, following dependencies from a test to the code under test,
  *spectrum-based fault localization* (code that only failing runs reach is where bugs hide), and the common bug
  patterns: flipped condition, off-by-one boundary, skipped item, wrong operator, missing await, wrong return
  value.

#### Blast Radius: predict everything a change will shake

- **The setup:** one file, the epicenter, is about to change, for example "the exported function `registerMessage`
  gets a new required parameter".
- **The question:** *edit*: which buildings must be edited (every file that imports it, tests included)?
  Or *tests* (hard): which tests must run (tests that use it directly, or through up to two other modules)?
- **The play:** a fog of war hides every dependency. Select a building and **probe** it (limited probes) to see
  what it depends on; **mark** the buildings you believe are affected. Probed buildings whose dependencies reach the
  epicenter are tagged as evidence, so transitive chains can be deduced. Neighbours in the same folder are the
  usual suspects; district supply roads hint at which districts depend on each other.
- **Hints:** list the districts the radius reaches, or reveal one missed building.
- **The reveal:** the camera frames the whole ripple. Arcs run from the epicenter to every affected building:
  green flags for the ones you found, red for the ones you missed, grey crosses for wrong marks.
- **What it teaches:** coupling and fan-in, transitive impact, and test-impact analysis. The lesson card tells you
  how this file's fan-in compares with the rest of the city.

#### Scoring and ratings

- **Bug Hunt:** 100 / 80 / 60 points for finding the station on guess 1 / 2 / 3; partial credit for the right function
  (30) or building (15); hints cost 15–20.
- **Blast Radius:** up to 90 points for precision and recall (F1) of your marks, up to 10 for unused probes, hints
  cost 10–15.
- **Ratings:** one Elo-style rating per puzzle kind. Only the first attempt at a puzzle counts. Ratings are
  **private**: they live only in this browser.
- **Daily puzzle and sharing:** every city has a puzzle of the day (the same for everyone), and a spoiler-free,
  Wordle-style result card to share.

#### Where puzzles come from

| Source | Bug Hunt | Blast Radius |
|---|---|---|
| A backend PuzzleSet at `repo.puzzlesUrl` | Mined from bug-fix commits: the report from the issue, the answer from the fix | Mined from pull requests: the answer from the files the PR changed |
| Generated in the browser | Mock cities only: realistic bugs are injected into stations the passing tests never reach | Any city: the answer comes from the dependency graph |

#### Defend: catch the goblins (built)

The **🛡 defend** button (or `?defend`) opens a campaign of eight small shop functions, chapter by chapter:
boundaries, conditions, loops, money, and real bugs.

- **The setup:** a function, its spec in plain words, and goblins hiding in the code: each one changes a single line
  (`>=` becomes `>`, 50 becomes 60, `continue` becomes `break`…). They are real mutants of the real code.
- **The play:** build tests without typing code. Pick an **input card** for every parameter, say what must come
  out (**it returns** a value you work out from the spec, or **it throws**), and add the train. Run the trains: each
  one runs on the code, on the correct version and against every goblin. The tracks light up where trains went.
- **Grading:** a goblin is caught when a train with a correct expectation fails because of it. A train whose
  expectation contradicts the spec is a **false alarm** and catches nothing. *Copy what the code returns* is
  allowed, but it is a snapshot, and in the two levels that ship a **real bug** it approves the bug: only a test
  written from the spec catches it.
- **Stars:** 🛡 every goblin caught · 🚂 every station visited · 🎯 within par with no false alarms (or the real bug
  found). The trains turn into a real test file.
- **What it teaches:** boundary values, one test per branch, testing errors, testing each half of an `and`,
  rounding, loops with zero / one / many items, and why coverage is not enough: a goblin can sit on a line a train
  ran and still escape when the check cannot tell the difference.

### 4. Build (planned)

- **The living map for teams:** a company's own repositories as cities; onboarding quests through the critical
  paths; an *eval bar* on every pull request (a mini-city of its ripple and its debt change); visible debt repair;
  incident drills replayed from past postmortems.
- **Play = work:** tickets become missions on the map. The engineer makes structural moves (split this, move that,
  put an interface here). AI writes the code inside that plan, deterministic checks verify it, and the move log
  becomes the PR description and a design record. Git records *what* changed; the move log records *why*.

## Ground rules

1. **Real repositories only.** Credibility comes from playing on code people actually work on.
2. **Score decisions and system health, never activity.** Points for commits or lines get gamed (Goodhart's law).
   Reward what is hard to fake: bugs found, ripples predicted, mutants killed, follow-up changes that stay cheap.
3. **No surveillance.** Personal ratings are private by default. Teams see system health, not individual
   leaderboards.
4. **Mastery over badges.** The fun has to come from getting better and seeing consequences, as in chess.
5. **Glass box.** Every visual traces back to code you can open. If the city ever misrepresents the code, trust is
   gone.
6. **Rules judge, AI coaches.** Scores come from fixed, checkable rules. AI may explain, and later write code, but
   never grades.

## How it works

```text
GitHub ──► analyzer (server worker, or the browser) ──► CityModel ─┐            (per snapshot)
                                                      FileDetail ─┤ on demand   (per file, when entering a building)
                                                      PuzzleSet ──┘ optional    (training puzzles mined from history)
                                                         │
                                                         ▼
   browser:  worker (validate → prepare → layout) ──► engine (Three.js, WebGL)  ◄──►  app state  ◄──►  HUD (React)
                                                                                         ▲
                                                                     game rules (puzzles, scoring, ratings)
```

| Folder | What lives there |
|---|---|
| `src/contract/` | The backend contracts (zod): CityModel, FileDetail, PuzzleSet, and their validation |
| `src/analyzer/` | Repository analysis with tree-sitter: symbols, complexity, control flow, imports, debt, history |
| `server/` | The analysis server: HTTP API, SQLite job queue, git clone, workers |
| `src/mock/` | A seeded generator of realistic repositories (500 to 60,000 files), symbols and line-level detail |
| `src/engine/` | The rendering engine: layout, buildings, facades, effects, puzzle markers. Framework-agnostic. |
| `src/interior/` | Building interiors as data: floors of the cutaway, the railway layout of a function |
| `src/defend/` | Defend: levels, instrumentation, mutants, grading |
| `src/siege/` | Siege and Raid rules, with no rendering: bugs and cards, the board (risk, routes), seasons, the deterministic battle, the raid defender, the reference planner |
| `src/game/` | Game rules, with no rendering: puzzle generators, bug mutations, scoring, ratings, share text |
| `src/app/` | App state and actions that connect the engine, the game rules and the HUD |
| `src/ui/` | The HUD: panels, inspector, open-repo window, interior (cutaway + tracks), training, Defend, the Siege/Raid game screen |

Scale: the engine renders a 60,000-file repository at around 100+ fps in a browser. Puzzle generation takes
tens of milliseconds.

## Status and roadmap

| Stage | Item | Status |
|---|---|---|
| See | City engine, lenses, timeline replay, search, minimap (50k+ files) | Done |
| See | Function facades; building interiors as a cutaway with control flow drawn as tracks beside the code | Done |
| See | Real GitHub repositories: analysis server (git, history, queue, Docker) and in-browser analysis | Done |
| Play | **Siege**: sprints of tests, types, refactors and shipping; night releases where bugs walk the import roads; debriefs that point at real code; seasons with stars and a test plan | Done (v1) |
| Play | **Raid**: attack a city defended by its real tests and an AI team; weak-spot report | Done (v1) |
| Play | Real coverage as pre-built towers; bug kinds and spawn sites mined from the repository's bug-fix history | Next |
| Play | Asynchronous raids between players; replays | Later |
| Train | Bug Hunt and Blast Radius, ratings, daily puzzle, share card | Done (v1) |
| Train | Contracts for backend-provided puzzles (PuzzleSet) | Done |
| Train | Mining puzzles from history (bug-fix commits, pull requests) | Next |
| Train | **Defend**: build tests from cards and catch mutants (mutation testing), 8 levels | Done (v1) |
| See | Real coverage (import lcov / CI artifacts) so rails and windows light up on real repositories | Next |
| Train | Defend levels generated from real repositories (mutants of their own functions) | Next |
| Train | Calibrate every score against real history (did flagged ripples cause more follow-up work?) | Next |
| Train | **Design call**: decide where a feature should live; compare with the maintainers and how the area aged | Later |
| Build | Team product: PR eval bar, onboarding quests, incident drills | Later |
| Build | Play = work: decisions → AI-written code → deterministic checks → pull request | Later |

## How we will know it works

- New hires reach their first meaningful pull request faster.
- Fewer escaped bugs and reverts in areas a team has trained on.
- Ratings track experience (seniors should beat juniors; if not, the puzzles measure the wrong thing), and rating
  gains show up as better real pull requests.
- People open the city without being told to.

## Risks

| Risk | Mitigation |
|---|---|
| It becomes a management surveillance tool | Private ratings, system-level team views only (rule 3) |
| The scores disagree with what good engineers know | Calibrate every score on real history before trusting it |
| Forcing everything into the game | Own structure, risk and testing; leave algorithms, UI polish and performance tuning to the editor |
| Running out of fresh challenges | Real history is an endless supply; multiplayer modes add depth |
| AI-written code in *play = work* is unreliable | Structural moves via deterministic refactoring tools; AI only fills bodies inside the plan; every change is checked by build and tests |

## Try it

```bash
npm install
npm run dev
```

| URL | What it opens |
|---|---|
| `/?repo=expressjs/express` | A real repository (the server when it runs, otherwise in the browser) |
| `/?preset=small&siege` | Siege on a demo city (`&raid` for Raid; `siege=<seed>` replays a game) |
| `/?preset=small` | A mock repository with about 500 files |
| `/?preset=small&train` | The training grounds |
| `/?preset=small&puzzle=daily` | Today's puzzle |
| `/?preset=small&puzzle=bug-hunt-01` | A specific puzzle (ids are listed in the training grounds) |
| `/?defend` | The Defend campaign |

## Next version: tactical coding through play

The player directs software development through tactical decisions. The system implements those decisions as code; the player reads the resulting behavior and chooses the next move. The goal is an engaging strategy game with meaningful wins, setbacks, and mastery, like chess. The removed shipping repair prototype did not meet this goal: choosing operators and return values reduced play to a fixed exercise.

The intended loop is **inspect the position → choose a move → generate and verify the change → see consequences → respond**. The repository city is the board. Moves might isolate a fragile dependency, introduce a cache, strengthen a boundary, or invest in tests. Each move should have a visible purpose, cost, and tradeoff. For example, caching could improve response time but introduce stale data; the next decision concerns freshness and invalidation. Code is a visible result of the move, while the player acts through the board.

A match needs a concrete objective, limited resources, changing conditions, and several viable strategies. Winning should reward achieving the objective while preserving correctness within declared constraints. Achievements should reflect demonstrated decisions and outcomes, with a replay explaining why a strategy worked. Any simulated outcomes must be distinguished from results measured by running tests or benchmarks.

The first [tactical coding match](tactical-coding.md) now demonstrates this loop on an authored product service: competing read strategies, write freshness, tenant isolation, generated code, executed verification, and win/loss outcomes. Applying moves to arbitrary repository code remains future work. Existing Siege and Raid offer foundations to evaluate; their current simulated moves must not be presented as already generating real code.
