# Alloy agent instructions

Alloy is a Chrome media toolkit. Its product goal is a unified media workspace with simple defaults, accessible controls, and advanced capabilities disclosed as needed. Codex, Claude Code, and future agents follow this file.

## Before editing

1. Inspect the repository root, current branch and HEAD, recent history, working tree, configured remotes, and upstream. Identify unrelated changes and keep them out of the assignment. Preserve changes already present and surface conflicts before touching the same area.
2. Read [current status](docs/STATUS.md) and the assigned milestone in the [roadmap](docs/ROADMAP.md). Verify the human assignment, expected evidence, and exclusions.
3. Read the [product specification](docs/PRODUCT.md), relevant [feature entries](docs/FEATURES.md), and applicable [decisions](docs/DECISIONS.md).
4. Read the applicable [architecture](docs/ARCHITECTURE.md), [feasibility plan](docs/FEASIBILITY.md), [design](docs/DESIGN.md), [testing strategy](docs/TESTING.md), [privacy specification](docs/PRIVACY.md), and [security policy](SECURITY.md). Use [Contributing](CONTRIBUTING.md) for Git and review.
5. Read the code, contracts, and tests affected by the task. Run applicable baseline validation and record pre-existing failures, skips, and limitations.

The repository is the project record. Human-approved assignments and product decisions govern scope. Record new approvals in the relevant canonical document. The roadmap owns milestone boundaries, the catalogue owns feature intent, and the decision log owns accepted technical decisions. Status records evidence and progress. Proposals and private agent memory carry no authority to change shared scope. Flag conflicts and request human resolution when they affect the assignment.

## Working rules

- Work on a bounded assignment. Confirm branch and module ownership before parallel edits. Coordinate shared interfaces, dependencies, manifests, and build tooling with the affected owners before changing them. Obtain review for significant changes before integration.
- Preserve unrelated human and agent work. Keep refactoring and dependencies limited to the assigned task. Keep planned features in the catalogue even when blocked. Record the limitation, evidence, and proposed follow-up for review.
- Record architecture proposals in the [decision log](docs/DECISIONS.md). Link official references and reproducible observations. Treat uncertain API behavior as a hypothesis until demonstrated on a recorded environment.
- Product code is strict TypeScript in `src/`. Follow the ownership rules in [Architecture](docs/ARCHITECTURE.md#state-ownership): one writer per kind of state, requests added to the contracts in `src/core/messaging.ts`, support decided only in `src/core/capabilities.ts`, and colors only in `src/ui/styles/tokens.css`. `experiments/` is research and is never imported. Validate messages at runtime, verify senders and target scopes, and gate actions on explicit capabilities. Use least privilege, local-first storage, explicit audio capture, and safe recovery. Protect media metadata and credentials. Keep secrets, remote executable code, hidden collection, unwarranted external services, and protection circumvention out of the project.
- Keep errors actionable. Avoid simulated production behavior, hardcoded success, silent suppression of meaningful failures, and universal compatibility claims. Justify adapters with evidence.
- Validate throughout the task. Run the relevant type, lint, unit, integration, browser, build, manual acceptance, regression, or documentation checks at meaningful checkpoints. Investigate failures and run the complete applicable suite before closing a milestone. Record exact commands, environment, outcomes, and gaps. Never fabricate evidence.
- Run `npm run check` before each commit, and `npm run test:browser` when a change touches capture, discovery, permissions or the interface. Look at the screenshots it saves. Record implemented features in the [implementation record](docs/FEATURES.md#implementation-record) in the same change.
- Commit each validated, independently reviewable checkpoint as it is completed. Use descriptive conventional commit-style messages such as `docs: refine Alloy product presentation` or `fix(capture): restore playback after capture termination`. Exclude unrelated changes and avoid empty checkpoints.
- Use a short-lived branch for independent work and keep `main` stable. Direct work on `main` during initial documentation setup requires authorization. Preserve shared history. Force-pushing and rewriting shared history are prohibited. Obtain explicit authorization before destructive Git operations, remote changes, repository settings changes, or pushing.
- For an authorized push, verify the destination branch, remote, and local commits. Confirm the resulting remote commit and upstream synchronization after the push. Check applicable hosted CI and report pending, failing, unavailable, or inapplicable checks.
- Update the documents affected by a change. Keep feature statuses, architecture, decision records, testing expectations, and known limitations aligned with evidence. Update [STATUS.md](docs/STATUS.md) with the milestone result and next-agent handoff.
- Stop at the assigned milestone boundary. The next milestone requires explicit authorization.

## Evidence and completion

| State | Evidence |
| --- | --- |
| Planned | Catalogue entry and proposed scope |
| Under investigation | Assigned question, experiment, and environment |
| Feasibility validated | Reproducible result within stated conditions |
| Implemented | Working change through its normal entry point |
| Tested | Relevant tests and acceptance outcomes recorded |
| Release-ready | Required quality, privacy, policy, and compatibility gates reviewed |
| Blocked | Specific obstacle, effect, and condition for resuming |

Report the milestone and result, initial and final branch and HEAD, incremental commits, files and modules changed, and functionality delivered. Include actual validation commands and results, security and privacy considerations, known limitations, deviations, decisions made without explicit human guidance, and blockers. Confirm final working-tree status, remote synchronization and applicable CI. Identify the next authorized milestone and what its owner needs. Check every acceptance and exit criterion before marking the milestone complete.
