# Alloy agent instructions

Alloy is a Chrome media toolkit. Its product goal is a unified media workspace with simple defaults, accessible controls, and advanced capabilities disclosed as needed. Codex, Claude Code, and future agents follow this file.

## Before editing

1. Inspect the repository root, branch, working tree, relevant history and remotes. Read the files, contracts, and tests affected by the task. Preserve changes already present and surface conflicts before touching the same area.
2. Read [current status](docs/STATUS.md) and the assigned milestone in the [roadmap](docs/ROADMAP.md). Verify the human assignment, expected evidence, and exclusions.
3. Read the [product specification](docs/PRODUCT.md), relevant [feature entries](docs/FEATURES.md), and applicable [decisions](docs/DECISIONS.md).
4. Read the applicable [architecture](docs/ARCHITECTURE.md), [feasibility plan](docs/FEASIBILITY.md), [design](docs/DESIGN.md), [testing strategy](docs/TESTING.md), [privacy specification](docs/PRIVACY.md), and [security policy](SECURITY.md). Use [Contributing](CONTRIBUTING.md) for Git and review.

The repository is the project record. Human-approved assignments and product decisions govern scope. Record new approvals in the relevant canonical document. The roadmap owns milestone boundaries, the catalogue owns feature intent, and the decision log owns accepted technical decisions. Status records evidence and progress. Proposals and private agent memory carry no authority to change shared scope. Flag conflicts and request human resolution when they affect the assignment.

## Working rules

- Work on a bounded assignment. Agree shared contracts and owners before parallel edits. Use the documented module boundaries and obtain review for shared architecture changes.
- Preserve unrelated human and agent work. Keep refactoring and dependencies limited to the assigned task. Keep planned features in the catalogue even when blocked. Record the limitation, evidence, and proposed follow-up for review.
- Record architecture proposals in the [decision log](docs/DECISIONS.md). Link official references and reproducible observations. Treat uncertain API behavior as a hypothesis until demonstrated on a recorded environment.
- Use strict TypeScript once implementation begins. Validate messages at runtime, verify senders and target scopes, and gate actions on explicit capabilities. Use least privilege, local-first storage, explicit audio capture, and safe recovery. Protect media metadata and credentials. Keep secrets, remote executable code, hidden collection, unwarranted external services, and protection circumvention out of the project.
- Keep errors actionable. Avoid simulated production behavior, hardcoded success, silent suppression of meaningful failures, and universal compatibility claims. Justify adapters with evidence.
- Reproduce relevant checks and record exact commands, fixture/environment, outcomes, and gaps. Never fabricate a result, measurement, screenshot, or implementation claim. Update affected specs and decision records with the work. Update [STATUS.md](docs/STATUS.md) when completing an assigned milestone.
- Use a short-lived task branch for normal development and review changes before integration into stable `main`. Avoid force-pushes, resets of shared work, history rewrites, branch deletion, remote changes, and repository settings changes without explicit authorization. Push only when authorized.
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

Report the milestone and result, files and scope changed, evidence and its limits, Git state, deviations, blockers, decisions made without explicit human guidance, and the next scoped handoff. Check the milestone's acceptance and exit criteria before marking it complete.
