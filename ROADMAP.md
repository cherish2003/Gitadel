# Gitadel — Master Engineering Roadmap

**Current workspace milestone:** v1.3 Cartographer · implemented and verified locally, pending release review. See [v1.2 results](docs/releases/v1.2.md) and the canonical [evidence ledger](evidence/README.md). Later versions remain planned.
**Target vision:** Software as a playable, executable and continuously evolving world.

---

# 1. Product vision

Gitadel is an engineering strategy engine that transforms real software systems into interactive worlds where humans and AI agents collaboratively understand, build, defend, optimize and evolve software.

Gitadel must not become merely a gamified dashboard, a repository visualizer or a decorative interface for coding agents.

The software is the world.

Engineering decisions are moves.

Tests, benchmarks and actual execution determine their consequences.

Gitadel should progressively evolve into an alternative interaction paradigm for software engineering.

## Foundational principles

- Source code remains the ultimate implementation source of truth.
- Every meaningful world entity maps to a real software artifact or an explicitly identified simulation entity.
- Every engineering operation must be scoped, attributable and verifiable.
- Game mechanics must represent genuine engineering trade-offs.
- Observed, inferred, predicted and simulated information must remain distinguishable.
- AI agents assist with implementation; humans retain strategic control.
- No fabricated execution results, test results, metrics or agent activity.
- Preserve existing functionality unless explicitly approved otherwise.
- Prefer small, composable abstractions over speculative frameworks.
- Existing architectural decisions must be respected unless evidence justifies changing them.

---

# 2. Mandatory instructions for all coding agents

Before implementing any release:

1. Read the repository's existing agent instructions and architecture documentation.
2. Inspect the current implementation and repository state.
3. Read the roadmap and all relevant architectural decisions.
4. Read the evidence index and the relevant milestone records in `evidence/`.
5. Identify the last completed milestone and any unresolved issues.
6. Run relevant baseline tests and builds.
7. Identify reusable components.
8. Prepare an implementation plan for the requested version.
9. Identify compatibility, security and performance risks.
10. Implement a complete, minimal vertical slice.

## Agent restrictions

- Never rewrite the entire application without explicit authorization.
- Never introduce a new framework simply because it is preferred by the agent.
- Never silently remove existing functionality.
- Never modify unrelated components without justification.
- Never skip tests to make a release appear complete.
- Never weaken existing assertions to accommodate incorrect implementations.
- Never claim tests were executed when they were not.
- Never claim simulated behavior is measured runtime behavior.
- Never automatically push, publish, tag or merge a release without authorization.
- Never proceed to the next release automatically.
- Never expose credentials, authentication tokens, secrets or private prompts in documentation.

Each version must be independently reviewable.

---

# 3. Repository documentation structure

Inspect existing documentation before introducing new files. Reuse existing equivalent documents whenever possible.

Proposed documentation structure:

```
Gitadel/
├── README.md
├── AGENTS.md
├── ROADMAP.md
├── CHANGELOG.md
├── evidence/
├── docs/
│   ├── architecture/
│   ├── adr/
│   ├── contracts/
│   ├── game-design/
│   ├── security/
│   ├── research/
│   └── releases/
│       ├── v1.2.md
│       ├── v1.3.md
│       └── ...
└── existing-source-directories/
```

This structure is a proposal, not a requirement to reorganize existing source code.

## Documentation responsibilities

**ROADMAP.md**

Tracks release milestones, dependencies, scope and completion status.

**CHANGELOG.md**

Records user-facing features, fixes, compatibility changes and known limitations.

**AGENTS.md**

Contains persistent instructions that every coding agent must follow.

**evidence/**

Contains the append-only engineering evidence ledger for AI-assisted development.

**docs/releases/**

Contains version-specific implementation plans, acceptance criteria, verification results and release summaries.

**docs/adr/**

Contains architectural decision records for consequential technical decisions.

---

# 4. Mandatory Codex Evidence Ledger

Every AI-assisted engineering session that inspects, plans, modifies or verifies the repository must create or append an entry in `evidence/`.

This file is a permanent engineering audit trail.

Do not overwrite previous sessions. Correct inaccurate historical entries by appending a correction.

If the repository already contains an equivalent Codex evidence file, preserve its history and establish one canonical evidence ledger rather than maintaining conflicting copies.

## Required session metadata

- Session ID
- UTC start and end timestamps, when available
- Target Gitadel version
- Milestone
- Task description
- Agent name
- Model identifier
- Reasoning effort
- Agent runtime or CLI version
- Execution environment
- Sandbox configuration
- Starting branch
- Starting commit
- Ending commit, if a commit was created
- Worktree or workspace identity
- Session status

Model identifiers, reasoning effort and other runtime metadata must reflect actual available information.

If the agent cannot inspect a value, record `unknown` or `not exposed by runtime`.

Never infer the model or reasoning effort from response quality.

## Required engineering evidence

Every entry must include:

- User-requested objective
- Initial repository state
- Relevant files inspected
- Implementation approach
- Architectural decisions and rationale
- Alternatives considered
- Assumptions
- Files created, modified or deleted
- API and data contract changes
- Tests added or updated
- Commands executed
- Actual command results
- Verification results
- Security considerations
- Performance considerations
- Known limitations
- Unresolved issues
- Acceptance criteria status
- Recommended next action

Document concise engineering rationale, not private chain-of-thought or hidden reasoning traces.

## Evidence entry template

```markdown
## Session: <unique-session-id>

### Agent metadata

| Field | Value |
|---|---|
| Date (UTC) | |
| Target version | |
| Milestone | |
| Agent | |
| Model | |
| Reasoning effort | |
| Agent runtime version | |
| Environment | |
| Sandbox configuration | |
| Starting branch | |
| Starting commit | |
| Ending commit | |
| Status | |

### Objective

Describe the requested work.

### Initial repository state

Describe existing implementation, baseline
test results and pre-existing failures.

### Implementation summary

Describe what was actually implemented.

### Engineering decisions

| Decision | Rationale | Alternative |
|---|---|---|

### Files changed

| File | Change | Purpose |
|---|---|---|

### Commands and verification

| Command | Exit code | Observed result |
|---|---|---|

### Tests

| Test or suite | Status | Evidence |
|---|---|---|

### Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

### Security and performance

Record relevant findings.

### Known limitations

Record incomplete or unsupported behavior.

### Next action

Describe the next recommended engineering step.
```

## Evidence integrity

- Sanitize command output before recording it.
- Do not expose secret values or sensitive environment variables.
- Distinguish newly introduced failures from pre-existing failures.
- Record skipped tests and their reasons.
- Distinguish verified claims from unverified assumptions.
- Link large logs or benchmark artifacts instead of duplicating them.
- Record user-aborted and failed sessions as incomplete when possible.
- Do not fabricate missing metadata.
- Preserve evidence from earlier releases.

---

# GENERATION I — SOFTWARE AS A WORLD

# v1.1 — Foundation

**Status:** Existing MVP.

Preserve and verify existing functionality, including documented city generation, repository analysis, historical exploration, control-flow visualization and game modes.

## Baseline milestone

Before beginning v1.2:

- Inventory existing features.
- Record current architecture.
- Run baseline build, lint and tests.
- Identify implemented, partial and planned capabilities.
- Document existing technical debt.
- Establish ROADMAP.md.
- Establish the canonical evidence ledger.
- Record a baseline evidence entry.

Do not fabricate retrospective model information or historical session metadata.

---

# v1.2 — Genesis

## Milestone: Software World Engine

### Objective

Create a semantic software representation independent of the existing city renderer.

The city becomes a projection of the software world rather than the authoritative world model.

### Features

- Versioned software entity schema.
- Stable entity identities where supported.
- Repository, directory, file, class, function and test entities.
- Extensible support for APIs, services, databases and infrastructure.
- Typed entity relationships.
- Source-location references.
- Revision-aware world snapshots.
- Evidence and uncertainty metadata.
- Typed world events.
- World-model validation.
- Adapter for existing CityModel consumers.

### Core proposed primitives

- WorldEntity
- WorldRelationship
- WorldSnapshot
- WorldEvent
- Evidence
- SourceReference

Use names consistent with the existing codebase.

### Acceptance criteria

- Existing repository analysis can produce a world snapshot.
- Existing city rendering remains functional.
- World entities reference real source locations.
- Inferred and observed relationships are distinguishable.
- Schema compatibility is tested.
- At least one repository can be represented at file and symbol levels.

### Out of scope

Agents, executable moves, multiplayer and runtime simulation.

---

# v1.3 — Cartographer

## Milestone: Semantic Navigation

### Objective

Make Gitadel an effective environment for understanding unfamiliar software.

### Features

- Progressive navigation from repository to symbol.
- Semantic level-of-detail rendering.
- Entity search.
- Dependency navigation.
- Architecture and complexity overlays.
- Evidence inspector.
- Source citation navigation.
- Improved execution railway.
- Incoming and outgoing relationship inspection.
- Graph filtering.
- Entity bookmarks.
- Clear confidence and uncertainty indicators.

### Acceptance criteria

- Users can navigate from architecture to exact source lines.
- Large repositories remain navigable within measured performance limits.
- Every displayed metric has an explanation.
- Unsupported analysis is represented as unknown.
- Existing navigation and game modes remain functional.

---

# v1.4 — Timekeeper

## Milestone: Temporal Software Worlds

### Objective

Represent how software evolves rather than only its current structure.

### Features

- Revision-addressed world snapshots.
- Semantic comparison between commits.
- Entity additions, modifications and removals.
- Relationship changes.
- Historical complexity changes.
- Rename-aware identity tracking where reliable.
- Historical change-coupling analysis.
- World timeline improvements.
- Commit and pull request comparison.
- Source-linked evolution replay.

### Acceptance criteria

- Users can compare two available revisions.
- Changed entities map to actual Git differences.
- Renames are preserved where reliably identifiable.
- Historical metrics can be inspected and reproduced.
- The system distinguishes semantic changes from uncertain analysis.

---

# v1.5 — Citadel

## Milestone: Engineering Intelligence

### Objective

Turn repository understanding into actionable engineering insight.

### Features

- Architectural boundary analysis.
- Dependency cycle detection.
- Change hotspot analysis.
- Historical coupling.
- Potential blast-radius exploration.
- Actual coverage report ingestion.
- Test-to-code relationships.
- Architecture drift detection.
- Semantic code review.
- Evidence-backed engineering recommendations.
- Exportable review reports.

### Acceptance criteria

- Analysis results link to supporting evidence.
- Coverage is not inferred solely from imports.
- Change impact is described as potential impact, not guaranteed failure.
- Recommendations identify uncertainty.
- Users can inspect the semantic impact of an actual code change.

## Generation I completion gate

Gitadel must provide meaningful standalone repository-understanding capabilities before executable development is introduced.

---

# GENERATION II — SOFTWARE AS A PLAYABLE SYSTEM

# v2.0 — Awakening

## Milestone: Isolated Execution Runtime

### Objective

Allow Gitadel to execute real software safely in controlled environments.

### Features

- Git worktree management.
- Containerized execution.
- Workspace lifecycle management.
- Repository checkout and revision pinning.
- Dependency installation.
- Build and test adapters.
- Coverage collection.
- Benchmark execution.
- Structured command logs.
- Cancellation and timeout handling.
- Patch generation.
- Resource limits.
- Workspace cleanup and recovery.

### Security requirements

- Treat repository content as untrusted.
- Do not inherit host credentials.
- Restrict network and filesystem access.
- Apply CPU, memory, disk and execution limits.
- Prevent access to unrelated host files.
- Never treat Git worktrees alone as security isolation.
- Do not expose arbitrary repository execution publicly until appropriate isolation is validated.

Start with curated TypeScript repositories.

### Acceptance criteria

- A supported repository can be installed, built and tested.
- The original checkout remains unchanged.
- Execution results reference the correct revision.
- Failed and cancelled executions are cleaned up.
- Security boundaries are tested.

---

# v2.1 — Commander

## Milestone: Engineering Move Engine

### Objective

Introduce structured engineering moves as the primary means of transforming a software world.

### Initial moves

- Scout: investigate code.
- Fortify: improve test effectiveness.
- Repair: fix a reproducible defect.

### Extensible move registry

Future moves include:

- Rebuild
- Isolate
- Divide
- Connect
- Accelerate
- Reinforce
- Migrate
- Expand
- Upgrade

### Move specification

Each move declares:

- Target entities
- Intent
- Preconditions
- Allowed modification scope
- Constraints
- Execution budget
- Verification requirements
- Expected effects
- Rollback strategy

### Lifecycle

Proposed → Validated → Planned → Executing → Verifying → Awaiting approval → Applied

Support failed, rejected, cancelled and rolled-back states.

### Features

- Move registry.
- Validation engine.
- Execution lifecycle.
- Move history.
- Execution receipts.
- Semantic world diffs.
- Git diff inspection.
- Approval and rejection interface.

### Acceptance criteria

- Three initial moves execute end-to-end.
- Moves can use deterministic tools or human-authored patches before AI integration.
- Every move produces verifiable evidence.
- Failed moves cannot corrupt the baseline.
- Users explicitly approve accepted changes.

---

# v2.2 — Workforce

## Milestone: AI Agent Integration

### Objective

Allow users to assign real coding agents to engineering moves.

### Features

- Provider-independent agent adapter.
- Codex integration as the initial implementation.
- Extensible support for other coding agents.
- Agent capability definitions.
- Scoped task instructions.
- Context assembly from target entities.
- Structured execution events.
- Agent cancellation.
- Resource budgets.
- Agent execution receipts.
- Live activity visualization.
- Human review and approval.

### Agent roles

- Scout
- Builder
- Defender
- Architect
- Reviewer
- Optimizer

Roles are capability configurations, not necessarily separate models.

### Acceptance criteria

- At least one real coding agent is integrated.
- Agents execute supported engineering moves.
- Agent changes are isolated and attributable.
- Activity visualization corresponds to actual observable events.
- Model and reasoning-effort metadata are recorded when exposed by the runtime.
- Unknown metadata remains explicitly unknown.

---

# v2.3 — Odyssey

## Milestone: Executable Quest Engine

### Objective

Represent engineering tasks as playable, measurable missions.

### Features

- Versioned quest specification.
- Initial revision and environment.
- Primary and optional objectives.
- Constraints.
- Available engineering moves.
- Resource budgets.
- Completion conditions.
- Verification adapters.
- Quest progress tracking.
- Quest replay.
- Importable and exportable quests.

### Quest sources

- Reproducible bugs.
- Failing tests.
- Surviving mutants.
- Verified coverage gaps.
- Architectural violations.
- Performance regressions.
- Manually authored objectives.

### Acceptance criteria

- At least three executable quest types exist.
- Quest success requires actual verification.
- Multiple valid implementations can satisfy a quest.
- Players receive actionable failure feedback.
- AI-generated quests are validated before being labeled confirmed problems.

---

# v2.4 — Stronghold

## Milestone: Siege V2

### Objective

Convert existing defense mechanics into real software protection.

### Defensive structures

- Archer tower: unit tests.
- Cannon: integration tests.
- Sentinel: end-to-end tests.
- Type wall: type checking and validation.
- Fortress: architectural constraints.
- Watchtower: observability.

### Features

- Real mutation-testing integration.
- Surviving mutant visualization.
- Test-generation moves.
- Controlled fault scenarios.
- Defense effectiveness calculation.
- Actual coverage ingestion.
- Regression verification.
- Defense replay.
- Reviewable test patches.

### Acceptance criteria

- Controlled mutants can be executed.
- Players can create real tests to eliminate surviving mutants.
- Defensive improvements correspond to measured test effectiveness.
- Existing heuristic Siege remains available and clearly labeled.
- Accepted defenses produce actual source changes.

---

# v2.5 — War Room

## Milestone: Parallel Agent Coordination

### Objective

Allow users to strategically coordinate multiple agents across a software world.

### Features

- Agent task dependencies.
- Independent execution workspaces.
- Parallel task scheduling.
- Conflict detection.
- Shared quest objectives.
- Resource allocation.
- Execution queues.
- Structured task handoffs.
- Agent activity timeline.
- Change integration and review.
- Failed-task recovery.

### Acceptance criteria

- Multiple agents can execute independent tasks.
- Concurrent agents cannot silently overwrite one another.
- Conflicts require explicit resolution.
- All accepted changes retain execution provenance.
- Resource usage is visible where measurable.

## Generation II completion gate

Demonstrate the following complete workflow:

Import a repository, identify a verified defect, select an engineering move, assign an agent, execute the change in isolation, verify it, inspect the diff and explicitly approve the result.

---

# GENERATION III — SOFTWARE AS A STRATEGIC UNIVERSE

# v3.0 — Multiverse

## Milestone: Branchable Software Worlds

### Objective

Enable parallel experimentation with alternative engineering strategies.

### Features

- Create multiple worlds from one baseline revision.
- Independent Git workspaces and environments.
- World-specific agents and moves.
- Shared evaluation workloads.
- Comparative test results.
- Comparative benchmarks.
- Resource consumption comparison.
- Semantic architecture comparison.
- Alternative world replay.
- Preferred implementation export.

### Acceptance criteria

- Multiple isolated software worlds coexist.
- Equivalent verification conditions are used for comparisons.
- Users can select a preferred world.
- Rejected worlds do not affect the primary repository.
- Results identify environmental differences that affect comparability.

---

# v3.1 — Physics

## Milestone: Software Physics Engine

### Objective

Create an experimental model of software behavior and engineering consequences.

### Structural physics

- Dependency propagation.
- Architectural constraints.
- Change coupling.
- Shared component exposure.
- Dependency cycles.

### Runtime physics

- Request flow.
- Latency.
- Throughput.
- Queue depth.
- CPU and memory usage.
- Database activity.
- Error propagation.

### Simulation scenarios

- Traffic growth.
- Dependency failures.
- Database contention.
- Queue saturation.
- Resource limits.
- Service outages.

### Features

- Configurable behavior models.
- Runtime telemetry ingestion.
- Simulation assumptions.
- Measured versus predicted outcomes.
- Calibration.
- Prediction error reporting.

### Acceptance criteria

- At least one modeled behavior can be validated against actual execution.
- Simulation assumptions are inspectable.
- Predictions include uncertainty and limitations.
- Simulated outcomes never silently replace measured results.

This is a research milestone. Avoid claims of universal or exact software prediction.

---

# v3.2 — Evolution

## Milestone: Persistent Engineering Campaigns

### Objective

Create campaigns where previous engineering decisions affect future challenges.

### First campaign

Mission 1: The First Breach — repair a reproducible bug.

Mission 2: Strengthen the Walls — improve mutation-testing effectiveness.

Mission 3: The Tangled District — reduce architectural coupling.

Mission 4: The Scaling Crisis — satisfy measured performance objectives.

Mission 5: The Final Release — implement a new feature while preserving existing guarantees.

### Features

- Persistent campaign state.
- Mission prerequisites.
- Sequential software evolution.
- Multiple engineering strategies.
- Optional objectives.
- Long-term architectural consequences.
- Campaign replay.
- Final engineering assessment.

### Acceptance criteria

- A complete five-mission campaign is playable.
- Each mission inherits accepted changes from the previous mission.
- Earlier decisions influence later tasks through actual codebase state.
- Campaign outcomes link to execution evidence.
- Multiple valid solution paths exist.

---

# v3.3 — Laboratory

## Milestone: Engineering Experimentation Engine

### Objective

Enable systematic exploration of alternative implementations.

### Features

- Engineering experiment specifications.
- Baseline and candidate implementations.
- Alternative strategy generation.
- Multi-objective evaluation.
- Correctness gates.
- Performance benchmarking.
- Budget-constrained experimentation.
- Pareto-frontier comparison.
- Experiment provenance.
- Reproducibility reports.
- Human selection of preferred candidates.

### Acceptance criteria

- Multiple candidate implementations can be evaluated.
- Existing correctness requirements remain mandatory.
- Measurement conditions are recorded.
- Agents cannot modify evaluation criteria to manufacture success.
- No candidate is automatically merged.

---

# v3.4 — Crisis

## Milestone: Incident Response Simulation

### Objective

Make real software failures playable engineering scenarios.

### Features

- Controlled fault injection.
- Reproducible incident scenarios.
- Service health visualization.
- Request-flow replay.
- Incident timelines.
- Investigation moves.
- Mitigation and repair moves.
- Recovery verification.
- Post-incident reports.
- Optional collaborative incident scenarios.

### Initial scenarios

- Database timeout.
- Dependency outage.
- Queue saturation.
- Invalid configuration.
- Application regression.

### Acceptance criteria

- Incidents occur only in authorized, isolated environments.
- Players investigate actual logs and execution evidence.
- Recovery requires measurable restoration of service objectives.
- Incident scenarios are reproducible.
- Production systems are not modified by simulation gameplay.

## Generation III completion gate

Demonstrate that engineers can explore alternative software implementations, measure their consequences and evolve a system through persistent, executable campaigns.

---

# GENERATION IV — SOFTWARE AS A COLLABORATIVE ECOSYSTEM

# v4.0 — Alliance

## Milestone: Multiplayer Engineering

### Objective

Enable multiple humans and AI agents to collaborate or compete within software worlds.

### Cooperative gameplay

- Shared objectives.
- Component ownership.
- Role-based permissions.
- Task assignment.
- Agent coordination.
- Shared event timelines.
- Collaborative review.

### Competitive gameplay

- Equivalent engineering challenges.
- Verified correctness scoring.
- Resource efficiency comparisons.
- Reproducible outcomes.

### Defender versus challenger

- Controlled mutation challenges.
- Defensive test development.
- Fault-injection challenges.
- Actual verification-based scoring.

### Platform requirements

- Authentication.
- Authorization.
- Tenant isolation.
- Workspace isolation.
- Concurrency controls.
- Abuse prevention.
- Execution quotas.

### Acceptance criteria

- Multiple users can collaborate on a shared quest.
- Concurrent changes are isolated and attributable.
- Unauthorized workspace access is prevented.
- Competitive outcomes are reproducible.
- Public execution is not enabled before security validation.

---

# v4.1 — Living World

## Milestone: Continuous Engineering Integration

### Objective

Keep Gitadel synchronized with continuously evolving software systems.

### Features

- GitHub webhook integration.
- Incremental repository analysis.
- Pull request world updates.
- CI test evidence ingestion.
- Coverage ingestion.
- Runtime telemetry integration.
- Architectural drift detection.
- Continuous hotspot analysis.
- Incident reconstruction.
- Evidence-backed quest recommendations.
- Repository health history.
- Semantic pull request review.

### Acceptance criteria

- World state updates when repository revisions change.
- CI and telemetry evidence references the correct revision and environment.
- Recommendations link to supporting evidence.
- Users retain access to conventional Git diffs.
- Production integrations are read-only by default.

---

# v4.2 — Frontier

## Milestone: Extensible Gitadel Platform

### Objective

Allow external developers to build new capabilities on top of Gitadel's core engineering primitives.

### Features

- World analyzer SDK.
- Language adapter interface.
- Engineering move SDK.
- Quest authoring SDK.
- Game-mode extension interface.
- Verification adapter SDK.
- Agent provider adapters.
- Event subscription API.
- Versioned extension contracts.
- Example extensions.
- Developer documentation.
- Compatibility testing.

### Acceptance criteria

- A third-party developer can create a supported extension without modifying Gitadel core.
- Extension capabilities and permissions are explicit.
- Untrusted extensions are appropriately isolated.
- Extension compatibility is documented and tested.
- At least three reference extensions exist.

---

# 5. Architecture constraints

Maintain clear separation between:

1. Software analysis.
2. World state.
3. Rendering.
4. Game rules.
5. Engineering moves.
6. Execution environments.
7. Agent orchestration.
8. Verification.
9. Simulation.
10. Persistence and events.

The renderer must not become the source of truth for engineering state.

The game engine must not fabricate verification outcomes.

The agent engine must not have unrestricted access to repository or host resources.

Simulation and actual execution must use distinguishable data contracts.

Prefer extending the existing stack. Introduce infrastructure only when justified by measured requirements.

---

# 6. Non-functional requirements

## Performance

- Incremental analysis.
- Commit-addressed caching.
- Bounded concurrency.
- Progressive rendering.
- Semantic level of detail.
- Efficient graph traversal.
- Measured rendering and analysis budgets.

## Reliability

- Versioned contracts.
- Explicit state transitions.
- Recoverable failures.
- Idempotency where applicable.
- Workspace cleanup.
- Structured errors.
- Migration tests.
- Execution provenance.

## Security

- Least privilege.
- Untrusted repository handling.
- Prompt-injection-aware agent execution.
- Explicit permissions.
- Restricted secrets.
- Sandboxed execution.
- Auditable changes.
- Dependency security.
- Tenant isolation before public multiplayer.

## Testing

Maintain relevant:

- Unit tests.
- Integration tests.
- Contract tests.
- End-to-end tests.
- Game-rule tests.
- Security isolation tests.
- Replay tests.
- Performance tests.
- Regression tests.

## User experience

- Preserve Gitadel's visual identity.
- Avoid unnecessary interface complexity.
- Maintain accessibility.
- Use progressive disclosure.
- Explain engineering metrics.
- Distinguish verified evidence from simulations.
- Provide clear loading, error and empty states.

---

# 7. Versioning policy

Gitadel follows semantic versioning.

- Major releases introduce major platform generations or incompatible public contract changes.
- Minor releases introduce backward-compatible milestones.
- Patch releases contain compatible bug fixes and improvements.

The named release roadmap is provisional. If a planned minor release requires an incompatible public API or contract change, document the issue and revise the versioning plan rather than silently violating compatibility.

Use patch versions for stabilization, such as v1.2.1 and v1.2.2.

Pre-release versions may include:

- v2.0.0-alpha.1
- v2.0.0-beta.1
- v2.0.0-rc.1

Do not create release tags, publish packages or push changes without authorization.

---

# 8. Release workflow

For every target version:

## Stage A — Discovery

- Inspect existing implementation.
- Review prior evidence.
- Verify prerequisites.
- Identify architectural risks.

## Stage B — Design

- Define version-specific scope.
- Establish acceptance criteria.
- Record architecture decisions.
- Identify affected contracts.
- Define test strategy.

## Stage C — Implementation

- Implement small vertical slices.
- Preserve existing functionality.
- Add tests.
- Document consequential changes.

## Stage D — Verification

- Run relevant unit and integration tests.
- Run end-to-end tests where applicable.
- Run build and lint checks.
- Evaluate security implications.
- Evaluate performance impact.
- Record actual results.

## Stage E — Documentation

- Update ROADMAP.md.
- Update CHANGELOG.md.
- Update release documentation.
- Update affected architecture documentation.
- Append to evidence/.
- Record outstanding issues.

## Stage F — Release review

Provide the user with:

- Version targeted.
- Features implemented.
- Files changed.
- Architectural decisions.
- Verification results.
- Known limitations.
- Acceptance criteria status.
- Release readiness assessment.

Stop after completing the requested version.

Do not start the next milestone until explicitly instructed.

---

# 9. Definition of done

A release is complete only when:

- Its required features are implemented.
- Acceptance criteria are satisfied.
- Relevant tests have actually run and passed.
- Pre-existing failures are documented separately.
- Backward compatibility has been evaluated.
- Security requirements are satisfied.
- Documentation is updated.
- The evidence ledger contains the engineering session.
- Known limitations are disclosed.
- No required feature relies on undisclosed mock behavior.

If any condition is unmet, classify the release as incomplete or blocked.

Do not mark a version released solely because implementation is finished.

---

# 10. Immediate assignment — v1.2 Genesis

Begin with the current v1.1 repository.

First complete the v1.1 baseline assessment.

Then:

1. Establish the versioned roadmap.
2. Establish the canonical Codex evidence ledger.
3. Inspect the current CityModel and related contracts.
4. Identify reusable analyzer functionality.
5. Design a renderer-independent Software World Engine.
6. Define entity, relationship, snapshot and evidence contracts.
7. Implement a minimal world-generation pipeline.
8. Add compatibility adapters for existing city functionality.
9. Add contract and integration tests.
10. Run regression verification.
11. Document the release and evidence.
12. Provide a reviewable v1.2 completion summary.

Do not implement v1.3 or subsequent features.

Do not prematurely introduce coding-agent execution, distributed services, multiplayer infrastructure or an entirely new rendering engine.

The objective of v1.2 is to establish the foundational representation upon which every subsequent Gitadel generation can be built.
