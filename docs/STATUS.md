# Current status and handoff

## Repository state

| Milestone | Status | Delivered |
| --- | --- | --- |
| [M0-01](ROADMAP.md#m0-01--repository-initialization-product-specification-and-project-governance) | Complete | Canonical product and engineering documents, 171 feature IDs across 16 categories, M0–M9 roadmap, 11 planned investigations, and repository governance. Initialization commit `97f49afb5d37c80bfda20bbdd3f7b514806962a1` was pushed to `origin/main`. |
| [M0-02](ROADMAP.md#m0-02--repository-presentation-documentation-refinement-and-brand-direction) | Complete | Redesigned [README](../README.md), preliminary [banner](assets/branding/hero.svg) and [symbol](assets/branding/symbol.svg), documentation audit, approved [design direction](DESIGN.md), incremental development protocol, and refreshed M1 handoff. |

The repository contains documentation and static SVG assets. The [catalogue](FEATURES.md) retains all 171 features with Planned implementation status. Extension implementation and M1 experiments have yet to begin. There is no application dependency, command set, application test suite, or hosted CI workflow.

At M0-02 delivery, `origin/main` was verified at the M0-01 commit. M0-02 was prepared on the local branch `codex/m0-02-repository-presentation`. Remote publication requires explicit authorization. Collaborator access and hosted branch settings have yet to be verified.

## Decisions and open questions

- [ADR-008](DECISIONS.md#adr-008--compact-system-font-first-design-direction) records the Apple macOS Control Centre, IINA, and Raycast design direction and system-font-first typography. Production tokens, final navigation, and the permanent brand identity remain open.
- [ADR-009](DECISIONS.md#adr-009--incremental-validation-and-collaboration) records incremental commits, continuous validation, coordination of shared changes, and verified remote synchronization when authorized.
- The [architecture](ARCHITECTURE.md) remains provisional. M1 must evaluate permission scope and worker lifetime, audio capture activation, playback restoration and concurrent routing, media discovery and floating playback eligibility, and the boundaries of authorized downloads and text workflows.
- A software license and private security reporting channel remain maintainer decisions.

## Next engineering milestone

[M1 — Technical Discovery and Feasibility](ROADMAP.md#m1--technical-discovery-and-feasibility) is next. It requires a separate assignment to Claude Code. The handoff is ready locally once the developer has the M0-02 branch or an integrated copy, the required repository access, and a suitable Chrome test environment.

1. Open [CLAUDE.md](../CLAUDE.md) and load [AGENTS.md](../AGENTS.md). Read this status page, the M1 roadmap entry, [product specification](PRODUCT.md), related [features](FEATURES.md), [design direction](DESIGN.md), and [decisions](DECISIONS.md).
2. Verify the checkout, agree a task branch and owner, and use the [feasibility plan](FEASIBILITY.md#investigation-order) with the [testing](TESTING.md), [architecture](ARCHITECTURE.md), [security](../SECURITY.md), and [privacy](PRIVACY.md) requirements.
3. Start with permissions and lifecycle on a controlled Chrome profile. Compare native mute and element volume before one explicitly activated capture. Verify ordinary playback restoration before attempting concurrent capture. Establish discovery, playback, and PiP baselines using controlled fixtures. Review policy and authorization before downloads or text tracks.
4. Commit small, validated experiments and report environment, fixture provenance, observations, limitations, and decision implications. Leave production extension code, polished UI, tooling selection, and distribution for their assigned milestones.
