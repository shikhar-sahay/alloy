# Contributing to Alloy

Read [current status](docs/STATUS.md) and [agent instructions](AGENTS.md) before taking work. The two developers use the same decisions, acceptance criteria, and handoff record across Codex and Claude Code.

## Coordinate before editing

- Agree the task, milestone, feature IDs, owner, and affected modules. Use the PR or task discussion for current ownership. Assign one integrator for changes that span shared interfaces, permissions, or persistent schema.
- Agree data ownership, message shapes, compatibility expectations, and migration order before implementing a shared contract in parallel. Record architectural decisions in [DECISIONS.md](docs/DECISIONS.md).
- If edits overlap, notify the other owner, pick an integration order, and review the combined changes. Resolve conflicts against accepted decisions and both authors' intent. Recheck affected behavior after resolution.

## Branch and review

1. Keep `main` stable. Use short-lived branches such as `codex/m1-capture-lifecycle`, `docs/m1-findings`, or `feat/m3-media-state` from an agreed base.
2. Use small, coherent commits. Suggested subjects include `docs: record capture lifecycle evidence` and `fix: clear stale media sessions`.
3. When authorized to use the remote, open a draft PR early for coordination and fill in the [PR template](.github/pull_request_template.md). Include scope, decisions, exact evidence, regressions considered, and outstanding limitations.
4. Request review from the other developer for shared contracts, permissions, storage changes, security/privacy work, and milestone completion. For other changes agree review depth in the task. Resolve review findings and validate against current `main` before integrating.
5. Update docs affected by the change, record checks under the [testing strategy](docs/TESTING.md), and update [status](docs/STATUS.md) when a milestone closes. Close a milestone only when its acceptance and exit criteria have evidence and remaining items have an agreed disposition.

These are team conventions. Repository branch protection, required checks, and collaborator access have not been verified.
