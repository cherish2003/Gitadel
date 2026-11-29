# The analysis server

The server turns a GitHub repository into a city. It is optional: without it the app analyzes repositories in the
browser, with tighter limits (see [local setup](../README.md#run-locally)). Both paths run the same
analyzer (`src/analyzer`), so a city looks the same wherever it was built.

```text
 browser ──POST /api/analyses──▶ API (Hono) ──insert job──▶ SQLite (jobs, results, sources, details)
    ▲                              │   ▲                         ▲            │
    │  server-sent events          │   └── poll job ─────────────┘            │ claim job (atomic)
    └──────────────────────────────┘                                          ▼
    GET /model, /files/{id}  ◀── results ── worker: git clone → history → files → analyze → save
```

- **API** (`server/api.ts`): stateless HTTP. Queues jobs, streams their progress, serves finished cities and builds
  each file's detail on demand (then caches it).
- **Workers** (`server/worker.ts`): claim queued jobs one at a time and run the pipeline. Run as many as you like;
  they share the database.
- **SQLite** (`node:sqlite`, WAL mode): the job queue and every result, in one file under `DATA_DIR`. No database
  server to install.

## Running it

| Command | What runs |
|---|---|
| `npm run server` | API + `WORKERS` worker processes (restarted if they crash). Serves the built app from `dist/` too. |
| `npm run server:api` + `npm run server:worker` | The two processes separately |
| `docker compose up --build` | `api` and `worker` services sharing a volume; `--scale worker=3` for more workers |

Run `npm ci` and `npm run build` first if the API should also serve the built app. Use Node.js 24 or 26 and Git on the PATH. The Docker image includes both.

During development run `npm run dev` and `npm run server` side by side: Vite proxies `/api` to the server
(`CODE_CITY_API` overrides the target).

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | `8787`, `0.0.0.0` | Where the API listens |
| `DATA_DIR` | `./.data` | SQLite database and clone work directories |
| `GITHUB_TOKEN` | — | Private repositories, open pull requests (scaffolding in the city), higher API limits. Never logged. |
| `HISTORY_DEPTH` | `500` | Commits cloned and replayed |
| `MAX_FILES` | `30000` | Files read per repository |
| `MAX_FILE_BYTES` | `1000000` | Larger files become buildings sized from their bytes, without being read |
| `MAX_PARSE_BYTES` | `512000` | Larger files are measured but not parsed |
| `MAX_REPO_MB` | `600` | Repositories larger than this (GitHub's own size figure) are refused |
| `CLONE_TIMEOUT_S`, `JOB_TIMEOUT_S` | `300`, `900` | Limits per clone and per job |
| `WORKERS` | `1` | Worker processes started by `npm run server` |
| `STATIC_DIR` | `./dist` | The built app to serve (ignored when missing) |
| `CORS_ORIGIN` | `*` | Allowed origin for `/api` |
| `PUBLIC_URL` | — | Prefix for URLs written into city models (when the API sits behind a proxy) |

## API

All responses are JSON. City documents are content-addressed by commit, so they are served pre-compressed with
`Cache-Control: immutable`.

### `GET /api/health`

```json
{ "ok": true, "service": "gitadel", "queue": { "queued": 0, "running": 1 }, "github": { "token": false }, "limits": { "historyDepth": 500, "maxFiles": 30000, "maxRepoMb": 600 } }
```

The app calls this to decide between the server and in-browser analysis.

### `POST /api/analyses`

```json
{ "repo": "https://github.com/pallets/flask", "ref": "main", "force": false }
```

`repo` accepts `owner/name`, GitHub URLs (including `/tree/<branch>`) and `git@github.com:` addresses. The branch
(or the default branch) is resolved to a commit with `git ls-remote`, which has no API rate limit.

- **200** `{ "status": "done", "cached": true, "modelUrl": "…" }`: this commit was analyzed before.
- **202** the job (new, or the one already running for this commit, so two clicks never clone twice):
  `{ "id", "status": "queued" | "running", "stage", "fraction", "repo": { owner, name, ref, sha } }`.
- **400** not a GitHub repository · **404** repository or branch not found (private ones need `GITHUB_TOKEN`) ·
  **502** GitHub unreachable.

### `GET /api/analyses/{id}` and `GET /api/analyses/{id}/events`

The job, and the same as **server-sent events**: `progress` while it runs (stage label and overall fraction), then
`done` (with `modelUrl`) or `failed` (with `error`), after which the stream closes. The app falls back to polling
when SSE is unavailable.

### `GET /api/cities`

The most recent cities on this server: `[{ owner, name, sha, ref, files, analyzedAt, modelUrl }]`.

### `GET /api/cities/{owner}/{name}/{sha}/model`

The [CityModel](contract.md). Its `repo.detailUrl` points at the next endpoint.

### `GET /api/cities/{owner}/{name}/{sha}/files/{fileId}`

The [FileDetail](contract.md#filedetail-line-level-fetched-on-demand) of one file (URL-encode the id: file ids are `f:<path>`). Built on first
request from the stored source, then cached.

## Jobs and the queue

- A job is `queued` → `running` → `done` or `failed`. Workers claim the oldest queued job with one atomic
  `UPDATE … RETURNING`, so two workers never take the same job.
- Progress writes double as heartbeats (and a 10 s timer covers long silent steps). A running job without a
  heartbeat for 2 minutes goes back to the queue; after two lost workers it fails.
- Results are keyed by `owner/name@sha`: asking for the same commit again is instant.
- The clone lives in `DATA_DIR/work/<job>` and is deleted when the job ends, whatever happens.

## What the analyzer measures

Everything comes from the source and the git history; nothing is executed.

| Measure | How |
|---|---|
| Files, languages | Every tracked file. Extensions map to languages; binary and minified files are detected and only sized. |
| Lines of code | Lines that are not blank and not only a comment, with a scanner that understands strings (`"/src/*"` does not open a comment) and multi-line template strings. |
| Functions, classes, tests | tree-sitter (TypeScript, TSX, JavaScript, Python, Go, Java): functions, methods, constructors, classes, Go structs and their methods, test cases (`describe`/`it`, `test_*`, `TestXxx`, `@Test`). Large anonymous callbacks count as functions. |
| Complexity | Cyclomatic complexity per function: 1 + decisions (if, loops, cases, catch, ternaries, `&&` / `\|\|` / `??`, Python `and`/`or` and comprehension filters). Other languages get a keyword estimate. |
| Control flow | Per function, on demand: blocks, branches, loops, switches, try/catch/finally, returns and throws, with `break`/`continue` routed correctly and unreachable code marked. |
| Imports | Resolved to repository files: relative paths (with `.js`→`.ts`), workspace packages (`package.json` names), `tsconfig` path aliases, Python packages (relative and absolute), Go modules (`go.mod`), Java packages. Test files point at what they import or are named after (`foo.test.ts`, `foo_test.go`, `test_foo.py`, `FooTest.java`). |
| Duplication | Copy-paste windows: every run of 6 meaningful lines is hashed; a window seen twice marks its lines as duplicated. |
| TODOs, lint | TODO / FIXME / HACK / XXX comments; a small, honest set of heuristic rules (prefixed `cc/`): suppressions, `any`, leftover console output, empty catch blocks, bare `except:`, very long lines. Not a real linter. |
| Tests | How close each file is to a test: imported by one (fully covered), two or three imports away (partly), or not at all. Line coverage itself is unknown without running tests, so `coverage` stays `null`. |
| History | `git log --numstat --summary` over the last `HISTORY_DEPTH` commits: commits, churn in 30 / 90 days, authors (GitHub logins from no-reply addresses), first and last change. Line counts are replayed backwards from HEAD, so the timeline is exact even for files older than the window. |
| Debt | Per kind 0–100 (complexity, duplication, todos, lint, missing tests, smells), combined like the mock generator. `outdatedDeps` is always 0: it would need a package registry. |

Limits worth knowing: history is a window (files older than it show the window's first commit as their age); C, C++,
C#, Rust, Kotlin and friends get line metrics but no functions; dependency edges are static imports only.

## Security notes

- Only `github.com` repositories are accepted; names are validated before they reach git.
- git never prompts (`GIT_TERMINAL_PROMPT=0`), clones are shallow and time-boxed, and repository size is checked
  before cloning when GitHub reports it.
- The token is only used in clone URLs and API headers; error messages are redacted.
- Analysis reads files; it never runs code from the repository.

## Tests

`tests/server/server.test.ts` builds a three-commit repository on disk and runs the whole loop against it: input
parsing, `git ls-remote`, a shallow clone, history parsing, the queue (claim, failure, requeue of silent jobs) and
the API (job, progress stream, model with and without gzip, FileDetail, cache, health).
