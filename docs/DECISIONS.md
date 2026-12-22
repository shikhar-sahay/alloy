# Architectural decision records

Use a stable `ADR-NNN` ID and a short title. Include status, date, context, options considered, decision or proposal, rationale, consequences, evidence, and conditions for reconsideration. Link related features, investigations, and milestones. Record established product constraints separately from technical decisions.

Use **Proposed** for candidates, **Accepted** for reviewed choices, **Rejected** for options explicitly declined, **Superseded** for decisions replaced by a linked record, and **Deferred** for choices waiting on evidence or scope. Keep prior records and link replacements. Obtain human review and cite reproducible evidence before accepting technical choices that depend on browser behavior.

## Established product and governance decisions

### ADR-001 — Chrome-first unified workspace

- **Status** Accepted
- **Date** 2026-12-22
- **Context** The product brief defines a unified media toolkit for Google Chrome using Manifest V3 as the initial extension model.
- **Options considered** Chrome-first workspace, simultaneous browser releases, or single-purpose utilities.
- **Decision** Deliver toward one Chrome workspace with common controls in the popup, sustained work in the side panel, and supported floating playback.
- **Rationale** Users need coordinated controls for multiple media tasks and predictable access to advanced features.
- **Consequences** Research other browsers separately after the initial release. Feature availability is capability-based.
- **Evidence** M0-01 product requirements recorded in the [product specification](PRODUCT.md) and [design direction](DESIGN.md).
- **Reconsider when** The maintainers approve a new platform or surface strategy based on evidence and sustained ownership.

### ADR-002 — Local-first and authorized media workflows

- **Status** Accepted
- **Date** 2026-12-22
- **Context** Tab capture and media context expose private data. Some resources are protected or unavailable for export.
- **Options considered** Local-first processing, default cloud services, or routine capture/history collection.
- **Decision** Keep local-first defaults with no telemetry by default, explicit capture, opt-in historical collection, and authorization constraints for exports.
- **Rationale** Users should understand access and retain control of media data.
- **Consequences** Define permissions and retention by workflow. Independently evaluate any proposed external services, advanced export path, or sync.
- **Evidence** M0-01 privacy and product requirements in the [privacy specification](PRIVACY.md) and [security policy](../SECURITY.md).
- **Reconsider when** A concrete requirement for optional external processing, sync or retention has explicit approval and reviewed safeguards. Protection circumvention remains excluded.

### ADR-003 — Canonical repository governance

- **Status** Accepted
- **Date** 2026-12-22
- **Context** Two developers use different coding agents across phases.
- **Options considered** Shared repository instructions, independent agent-specific instruction sets, or chat-based handoffs.
- **Decision** Use shared [agent instructions](../AGENTS.md), a [Claude Code entry point](../CLAUDE.md), documented decisions, and evidence-based milestone handoffs.
- **Rationale** Both developers need the same scope, evidence and approvals in a new session.
- **Consequences** Stop at milestone boundaries and review shared contracts before parallel implementation.
- **Evidence** M0-01 governance requirements and the [contribution workflow](../CONTRIBUTING.md).
- **Reconsider when** Team workflow changes and maintainers agree on a revised canonical record.

### ADR-008 — Compact, system-font-first design direction

- **Status** Accepted
- **Date** 2026-12-22
- **Context** Alloy must offer substantial media controls in compact Chrome surfaces across desktop platforms.
- **Options considered** A browser utility informed by native controls, a full-width dashboard, and a tightly platform-specific interface.
- **Decision** Use macOS Control Centre as an interaction reference, IINA for media functionality, and Raycast for typography, density, and keyboard workflows. Use a system-font-first approach, charcoal surfaces, restrained cool accents, and progressive disclosure.
- **Rationale** This direction fits extension widths and keeps common actions close to the source while preserving access to advanced controls.
- **Consequences** Verify readable cross-platform typography, accessible interaction states and responsive layouts. Exact tokens, production assets, and final navigation remain design work.
- **Evidence** Human-approved M0-02 direction documented in [DESIGN.md](DESIGN.md).
- **Reconsider when** Accessibility, usability, or cross-platform review shows the direction creates practical barriers.

### ADR-009 — Incremental validation and collaboration

- **Status** Accepted
- **Date** 2026-12-22
- **Context** Two developers and their coding agents need visible progress, manageable review, and safe synchronization.
- **Options considered** A milestone-wide commit, frequent independently reviewable checkpoints, and parallel changes without explicit ownership.
- **Decision** Verify the baseline and ownership. Run targeted checks and commit coherent checkpoints throughout the task. Use stable `main` and task branches, coordinate shared changes, review significant work, and verify remote results after an authorized push.
- **Rationale** Smaller validated changes make progress inspectable and reduce the cost of review and integration.
- **Consequences** Record checkpoint evidence and run the complete applicable validation suite before closing a milestone. Preserve shared history and scope each push explicitly.
- **Evidence** Human-approved M0-02 protocol in [AGENTS.md](../AGENTS.md) and [CONTRIBUTING.md](../CONTRIBUTING.md). This updates ADR-003’s workflow without replacing shared governance.
- **Reconsider when** Both maintainers approve a revised workflow that retains reviewable changes and reproducible evidence.

## Provisional technical preferences

### ADR-004 — Coordinated MV3 contexts and local state

- **Status** Proposed
- **Date** 2026-12-22
- **Context** The runtime must handle discovery and commands across tabs and extension surfaces with a suspendable service worker.
- **Options considered** Worker coordination with scoped content scripts, extension-page-led coordination, and site-specific integrations.
- **Proposal** Use a worker coordinator, isolated content scripts, validated messaging, capability-aware targets and versioned local storage.
- **Rationale** Clear boundaries and reconciliation can keep long-running behavior independent of the popup.
- **Consequences** Document target identity, startup state, grants, and retry/recovery behavior before building shared contracts.
- **Evidence** The [proposed architecture](ARCHITECTURE.md) and official references under F-MV3 and F-DISC. Alloy runtime evidence is pending.
- **Reconsider when** Discovery, frame, lifecycle, security or permission findings cannot support the candidate design.

### ADR-005 — Capture-backed processing for eligible audio

- **Status** Proposed
- **Date** 2026-12-22
- **Context** Native mute and element volume serve distinct cases. Independent mixing and EQ may require capturing and routing audio.
- **Options considered** Element volume and tab mute alone, eligible tab capture with an offscreen Web Audio context, and a user-visible processing page.
- **Proposal** Evaluate explicit tab capture and offscreen Web Audio for managed sources alongside native mute and element-volume paths.
- **Rationale** Managed audio needs stream and graph ownership outside the popup.
- **Consequences** Concurrency and routing limits may change the support envelope. Output safety, visible capture, and restoration are acceptance gates.
- **Evidence** Official references and experiment plan under F-AUD in [FEASIBILITY.md](FEASIBILITY.md). Alloy audio evidence is pending.
- **Reconsider when** Activation, simultaneous capture, output routing, resource budget or recovery makes the proposed path unsuitable.

### ADR-006 — Build, UI and testing candidates

- **Status** Proposed
- **Date** 2026-12-22
- **Context** M2 must establish strict TypeScript, installation and reproducible testing once scope is validated.
- **Options considered** Vite or another extension-aware build, React or a lighter UI, Vitest or another unit runner, and Playwright or another browser approach.
- **Proposal** Evaluate TypeScript with strict settings, React, Vite, Vitest, and a Chrome-capable browser harness. Select build dependencies in M2.
- **Rationale** The same build must package multiple extension contexts and support credible browser validation.
- **Consequences** Maintain the required quality standard and leave tooling selection open pending packaging, extension loading and lifecycle results.
- **Evidence** M0-01 proposed stack and [testing strategy](TESTING.md). Tooling evaluation is pending.
- **Reconsider when** A candidate fails reproducibility, packaging, performance, or coverage needs.

### ADR-007 — Native media controls and floating playback

- **Status** Proposed
- **Date** 2026-12-22
- **Context** Site players and activation policies vary across sources and entry points.
- **Options considered** HTML media commands and native PiP, site adapters, and Document PiP for eligible custom controls.
- **Proposal** Start from standards-based media and native browser affordances. Investigate Document PiP where native controls leave a demonstrated gap.
- **Rationale** Reuse browser support and keep site-specific maintenance bounded.
- **Consequences** Some controls will be unavailable on particular sites or extension surfaces. Document evidence and justify exceptions case by case.
- **Evidence** F-DISC, F-PLAY and F-PIP in the [feasibility plan](FEASIBILITY.md). Compatibility is pending.
- **Reconsider when** Test results reveal an important unsupported workflow and a reviewable alternative.
