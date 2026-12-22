# Contributing to Alloy

Read [current status](docs/STATUS.md) and [agent instructions](AGENTS.md) before taking work. The two developers use the same decisions, acceptance criteria, and handoff record across Codex and Claude Code.

## Coordinate before editing

- Verify the root, branch, HEAD, working tree, remote and upstream. Read the applicable project documents and run baseline checks. Identify existing changes that belong to someone else.
- Agree the task, milestone, feature IDs, branch owner, and affected module owners. Use the PR or task discussion to record ownership. Assign one integrator for changes that span shared interfaces, permissions, or persistent schema.
- Agree data ownership, message shapes, compatibility expectations, and migration order before implementing a shared contract in parallel. Coordinate changes to dependencies, the manifest, or build tooling with affected owners. Record architectural decisions in [DECISIONS.md](docs/DECISIONS.md).
- If edits overlap, notify the other owner, pick an integration order, and review the combined changes. Resolve conflicts against accepted decisions and both authors' intent. Recheck affected behavior after resolution.

## Set up

Install Node 22.18 or newer, then run `npm ci`. The [README](README.md#getting-started) covers building and loading the extension, and [Testing](docs/TESTING.md#commands) covers every check. Dependencies are locked with npm. `@playwright/test` is pinned to an exact version on purpose.

`src/core/` and `src/manifest.ts` are shared contracts. Agree changes to them before parallel work.

## Branch and review

1. Keep `main` stable. Use short-lived branches such as `codex/m1-capture-lifecycle`, `docs/m1-findings`, or `feat/m3-media-state` from an agreed base. Authorized initial documentation work may take place on `main`.
2. Commit completed, independently reviewable checkpoints throughout the task. Run targeted checks first, investigate failures, and stage only the checkpoint's changes. Use conventional commit-style subjects such as `docs: record capture lifecycle evidence` and `fix: clear stale media sessions`.
3. When authorized to use the remote, open a draft PR early for coordination and fill in the [PR template](.github/pull_request_template.md). Include scope, decisions, exact evidence, regressions considered, and outstanding limitations.
4. Request review from the other developer for shared contracts, permissions, storage changes, security/privacy work, and milestone completion. For other changes agree review depth in the task. Resolve review findings and validate against current `main` before integrating.
5. Keep feature status, decisions, architecture, and known limitations current. Run the complete applicable validation suite at the milestone boundary. Record the checks under the [testing strategy](docs/TESTING.md), and update [status](docs/STATUS.md) with the acceptance evidence and next assignment.

These are team conventions. Repository branch protection, required checks, and collaborator access have not been verified.

## Synchronize an authorized branch

Verify the destination remote and branch, compare local commits with the target, and push without rewriting shared history. Verify the remote HEAD for the pushed branch and confirm that local upstream tracking agrees. Inspect applicable hosted checks and report their state. If Git reports divergence, coordinate how to integrate both sets of changes before retrying. Force-pushing and rewriting shared history are prohibited.

## Documentation ownership

- Keep the [README](README.md) as the public product overview. Maintain canonical product intent in [PRODUCT.md](docs/PRODUCT.md), capability status in [FEATURES.md](docs/FEATURES.md), and interaction direction in [DESIGN.md](docs/DESIGN.md).
- Maintain technical design in [ARCHITECTURE.md](docs/ARCHITECTURE.md), decision history in [DECISIONS.md](docs/DECISIONS.md), and investigations and findings in [FEASIBILITY.md](docs/FEASIBILITY.md).
- Keep milestone scope and acceptance criteria in [ROADMAP.md](docs/ROADMAP.md). Record the current state and next assignment in [STATUS.md](docs/STATUS.md).
- Maintain verification in [TESTING.md](docs/TESTING.md), engineering data requirements in [PRIVACY.md](docs/PRIVACY.md), and reporting and trust boundaries in [SECURITY.md](SECURITY.md).
- Maintain shared agent rules in [AGENTS.md](AGENTS.md), the Claude entry point in [CLAUDE.md](CLAUDE.md), and collaboration conventions here.

Link to the canonical source when a fact or requirement appears in another document. Keep feature, milestone, and decision IDs stable.
