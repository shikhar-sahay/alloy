# Roadmap

M0–M9 define the proposed delivery sequence. Advance by reviewed evidence and explicit assignment. Use the [feature catalogue](FEATURES.md) for capability-level scope and [current status](STATUS.md) for the active handoff.

## M0 — Repository Initialization

- **Objective** Establish a shared project record for two developers and their agents.
- **Scope** Establish and refine the product specification, repository presentation, design direction, and development protocol.
- **Dependencies** Access to the intended Alloy repository and the approved product brief.
- **Deliverables** A canonical product catalogue, polished repository entry point, preliminary brand assets, shared agent instructions, and actionable M1 handoff.
- **Acceptance** All capability groups have traceable criteria. Presentation matches the repository state, and architecture and feasibility candidates are labeled.
- **Exit** Validate documentation integrity, assets, repository scope, and handoff. Review incremental M0-02 commits and record local and remote status.
- **Exclusions** Application code, build tooling, experiments, publication, remote changes, collaborator invites, and license choice.
- **Outstanding risks** Remote access and review settings are unverified.

### M0-01 — Repository Initialization, Product Specification and Project Governance

**Complete.** Established the specification, catalogue, architecture proposals, roadmap, discovery plan, and shared project governance. The verified initialization commit is `97f49af`.

### M0-02 — Repository Presentation, Documentation Refinement and Brand Direction

**Complete.** Refined the public README, added preliminary repository branding, documented the approved design references, and established incremental commits, continuous testing, and branch coordination. Preserved catalogue coverage and the evidence-led [M1 handoff](STATUS.md#next-step).

## M1 — Technical Discovery and Feasibility

- **Objective** Validate the high-risk assumptions that underpin the extension.
- **Scope** MV3 permissions and lifecycle, cross-tab audio and simultaneous capture, offscreen processing, media controls, PiP, and store policy. Run bounded, reproducible experiments.
- **Dependencies** M0 handoff and explicit assignment, test Chrome profiles, controlled media, and official references.
- **Deliverables** Reproduction artifacts, evidence, compatibility limits, and implications for decisions.
- **Acceptance** Critical hypotheses have observed success, failure, or clear blocker records. Audio activation and recovery and worker lifecycle are evaluated before proposing the foundation.
- **Exit** Review feasibility evidence and its gaps. Agree which foundation choices are ready for M2.
- **Exclusions** Production extension, polished UI, production providers or adapters, and release commitments.
- **Outstanding risks** Activation restrictions, concurrency, audio recovery, performance, and policy gates.

### ALLOY-M1-01 — Manifest V3 Technical Feasibility and Audio Architecture Spikes

**Complete.** Built a [reproducible experiment](../experiments/mv3-media-spike/README.md) and recorded [findings](findings/ALLOY-M1-01.md). Capture, independent gain on three tabs, restoration and worker lifecycle were verified in Chrome 159 on Linux, and the core audio checks passed for a [human tester on Windows](findings/ALLOY-M1-01.md#human-validation-on-windows). The M2 assignment settled ADR-010 to ADR-012, which closes M1. [Remaining checks](findings/ALLOY-M1-01.md#pending-human-verification) carry into M2.

## M2 — Engineering Foundation

- **Objective** Establish a reproducible, minimally installable extension.
- **Scope** Validated build and test tooling, strict TypeScript, frontend config, manifest, lifecycle, typed/validated messaging, popup and side-panel entry points, linting and formatting.
- **Dependencies** Reviewed M1 evidence and approved foundation decisions.
- **Deliverables** Minimal extension, build and test instructions, contract definitions, and repeatable validation.
- **Acceptance** A clean checkout builds and loads in the agreed Chrome environment. Surfaces open and message validation and lifecycle are exercised.
- **Exit** Foundation review covers packaging, permissions, code quality, and known limitations.
- **Exclusions** Finished media application and unvalidated platform abstractions.
- **Outstanding risks** Harness reliability and target-version choices.

### ALLOY-M2 — Production Engineering Foundation, Design System and Initial Functional Extension

**Complete, with human checks pending.** The assignment widened M2 beyond the scope above. Besides the foundation, it delivered a working slice of M3 (discovery, playback, tab mute), M4 (per-tab and master volume, capture lifecycle) and M5 (speed, skipping, native Picture-in-Picture). Those milestones keep everything else in their scope. See [status](STATUS.md) and the [implementation record](FEATURES.md#implementation-record).

### ALLOY-M2-02 — Independent audit and production hardening

Playback targeting, seeking, speed, artwork, interface refinement, and regression coverage. Maintain the production volume ceiling while documenting requirements for M4. Prepare authorized direct downloads for M3.

## M3 — Core Media Centre

- **Objective** Complete the core Media Centre and deliver the initial authorized direct-media download workflow.
- **Scope** Group playback and mute, eligible track navigation, active-source indicators, update handling, and authorized direct MP4 and WebM download management.
- **Dependencies** M2 messaging, targeting, capabilities and settings. Confirm F-DLD eligibility and review Chrome Web Store policy before enabling download initiation.
- **Deliverables** Complete the supported Media Centre workflows and add direct-file initiation, progress, cancellation, history, safe filename handling, and eligibility explanations.
- **Acceptance** Multiple fixture tabs and elements report accurate identity, state and outcomes across navigation. Owned or explicitly authorized direct files download intact after user action, with confirmed progress, cancellation, error and retention behavior. Denied permission and ineligible resources receive actionable feedback.
- **Exit** Evidence covers frame, update, lifecycle, permission and error cases, authorization scope, and build and browser regressions.
- **Exclusions** Advanced audio, segmented streams, remuxing, transcoding, audio export, queueing and any protection circumvention.
- **Outstanding risks** Restricted frames, inaccessible player types, stale state, download permission UX, redirect handling, and policy review.

#### M3 direct-media contract

- Start with user-selected, accessible, unprotected direct MP4 and WebM files and clear authorization. M3-02 covered the loaded same-origin file. M6.5 widened formats, versions and size under [ADR-044](DECISIONS.md#adr-044--detected-media-is-a-list-of-what-players-report-with-more-formats-and-versions) and [ADR-045](DECISIONS.md#adr-045--a-file-waits-on-the-extensions-disk-not-in-the-pages-memory). M6.5-02 adds the loaded anonymous CORS file under [ADR-048](DECISIONS.md#adr-048--cross-origin-direct-files-use-page-cors). Reads omit credentials and decline redirects. Keep ambiguous links, player blobs, manifests, protected streams, and media that depends on credentials or access controls out of the eligibility set.
- In M3, add narrow contracts in `src/core/messaging.ts` and capability checks in `src/core/capabilities.ts`. Keep validated download intents and their Chrome IDs in a dedicated worker module. Request optional `downloads` permission after an explanation and a user action. Keep Chrome’s record authoritative for progress, termination and cancellation. [Chrome Downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads)
- Sanitize suggested basenames, keep paths user-controlled, and distinguish Alloy’s local activity records from Chrome history and saved files. Define retention and deletion before enabling history. Validate immediate failures, invalid formats, unavailable resources, redirects leaving the approved scope, denied access, cancellation and interrupted sessions with controlled fixtures.
- Design state transitions and the representation model so M6 can add queues and separately gated processing without changing the direct-file authorization boundary.

### ALLOY-M3 — Unified Media Centre and direct downloads

**Complete within verified scope.** Delivered MED-006, MED-007, MED-008, MED-017, INT-008 and DLD-001 to 005, 007, 008 and 013. MED-011 works for sites that register Media Session track handlers and awaits checks on real sites. MED-008 was brought forward from M4, which keeps audio focus, ducking and group levels. [Findings](findings/ALLOY-M3.md)

### ALLOY-M3-02 — Independent audit and hardening

Verify group and track commands, restrict file saving to a credentialless direct read, and reconcile downloads and history by verified identity. Leave audio processing and focus to M4. [Findings](findings/ALLOY-M3-02.md)

## M4 — Audio Infrastructure

- **Objective** Deliver verified managed audio for supported sources.
- **Scope** Per-tab volume and master controls, capture lifecycle, processing engine, EQ and profiles, normalization, and audio-focus primitives.
- **Dependencies** M3 targeting and M1 capture, restoration, routing and performance evidence.
- **Deliverables** Managed audio runtime, mixer controls, capture feedback and bounded processing.
- **Acceptance** Targeted and group controls behave within measured limits. Stop, errors and context teardown restore ordinary audio.
- **Exit** Review latency, resource usage, peak limits, permission behavior and recovery for scoped configurations.
- **Exclusions** Autonomous capture, universal mixer claims, and general automation rule UX.
- **Outstanding risks** Simultaneous sessions, device routing and low-resource environments.

### ALLOY-M4 — Advanced audio engine, equalizer and mixer

**Complete within verified scope.** Delivered AUD-004 to 009, AUD-011 to 014, EQ-001 to 015 and CFG-003. AUD-007 awaits a comparison on real programmes. AUD-015 is held back by a Chrome limit and AUD-017 by a maintainer decision. The delay and start-gap objectives are still missed. [Findings](findings/ALLOY-M4.md)

### ALLOY-M4-02 — Audio reliability, lifecycle correctness and performance

**Complete within verified scope, with owner acceptance pending.** Corrected the findings of the independent audit: processor failure, focus at 0%, mutes during startup, remembered-site privacy, and avoidable processor time. No feature was added. [Findings](findings/ALLOY-M4-02.md)

## M5 — Advanced Playback

- **Objective** Provide practical supported playback and floating workflows.
- **Scope** Speed, looping, A–B repeat, seeking enhancements, timestamps, site preferences, PiP, and validated visual controls.
- **Dependencies** M3 media contracts and M1 playback/PiP findings.
- **Deliverables** Advanced playback controls and a first timestamp bookmark path.
- **Acceptance** Supported actions respect target constraints and are keyboard accessible. PiP and bookmarks recover from source loss with clear feedback.
- **Exit** Verify media compatibility and document any custom or automatic PiP follow-ups.
- **Exclusions** Universal frame-accurate seeking and unvalidated floating render paths.
- **Outstanding risks** Activation, live seekable ranges, timing precision and site layout conflicts.

### ALLOY-M5 — Advanced playback and floating players

**Complete within verified scope, with owner acceptance pending.** Delivered VID-002, 003 and 006 to 016, PIP-003 and 006, LIB-001 and 007, and completed PIP-002 and 010. INT-005 awaits hardware media keys. PIP-005, 007 and 008 stay follow-ups, with the reasons recorded. No real site has been tried. [Findings](findings/ALLOY-M5.md)

### M5.5 — Platform hardening

Corrective playback and bookmark work, shared timestamp navigation, and native compatibility testing. See [M5.5 findings](findings/ALLOY-M5.5.md) and the [M6 integration contract](M6-INTEGRATION.md).

## M6 — Downloads, Subtitles and Transcripts

- **Objective** Support authorized resource and text-track workflows.
- **Scope** Extend the M3 manager with queues and separately validated advanced processing. Add subtitle discovery/export/conversion, searchable accessible transcripts, and evaluation of floating captions.
- **Dependencies** M3 direct-download and capability contracts, M5 seeking for transcript links, and review of policy and resource boundaries for each advanced workflow.
- **Deliverables** Queue, subtitle tools, transcript workspace, and separate decisions and findings for unprotected segmented streams, remuxing, conversion and authorized audio export.
- **Acceptance** Authorized fixtures complete supported workflows. Excluded inputs and inaccessible tracks are clearly handled.
- **Exit** Review permissions, authorization messaging, local data handling and separate advanced-path evidence.
- **Exclusions** Circumvention, universal downloads, or mandatory transcription and external AI.
- **Outstanding risks** Resource visibility, format support, packaged processing cost and policy review.

### ALLOY-M6 — Download queue, subtitles and transcripts

**Complete within verified scope, with owner acceptance pending.** Delivered DLD-006, SUB-001 to 008, SUB-010 and TRN-001 to 005. DLD-009 to 012 and DLD-014 were reviewed and stay Planned until a maintainer approves one. SUB-009 stays a follow-up. Floating captions were evaluated only so far that Chrome's Picture-in-Picture cannot show them. No real site has been tried. [Findings](findings/ALLOY-M6.md)

### ALLOY-M6.5 — Core experience upgrade

**Complete within verified scope, with owner acceptance pending.** Asked for by the owner after trying the build. Delivered AUD-017 and DLD-011, completed DLD-003, and widened AUD-002, EQ-003, DLD-001, DLD-002, VID-001 and VID-015. Three defects of M6 are fixed. DLD-009, 010, 012 and 014 stay Planned. No real site has been tried. [Findings](findings/ALLOY-M6.5.md)

M6.5-02 hardens the existing features and records the compatibility evidence, owner decisions and remaining gaps before M7. [Independent findings](findings/ALLOY-M6.5-02.md)

## M7 — Intelligent Utilities and Personalization

- **Objective** Combine validated primitives into configurable user workflows.
- **Scope** Rules, scenes, sleep timer, site profiles, command palette, media library, session management and validated utilities.
- **Dependencies** M3–M6 actions and persistence, reviewed automation and retention rules.
- **Deliverables** Configurable workflows, settings, data controls, and scoped utilities or follow-up decisions.
- **Acceptance** Rules are inspectable and reversible. Users can manage permissions and data. Keyboard workflows span supported modules.
- **Exit** Resolve or document persistence, precedence, privacy and compatibility gaps.
- **Exclusions** Hidden activity tracking, mandatory sync and premature browser expansion.
- **Outstanding risks** Conflicting rules, stale sessions and unexpected restoration.

## M8 — Product Refinement

- **Objective** Prepare an accessible, reliable release candidate.
- **Scope** Interface and onboarding polish, performance, compatibility, security/privacy review, error handling, integration and beta testing.
- **Dependencies** Reviewed implementation milestones and agreed support matrix/quality budgets.
- **Deliverables** Release candidate, review findings, regression evidence and beta results.
- **Acceptance** Core flows meet documented accessibility, performance and reliability targets and high-impact defects are resolved.
- **Exit** Maintainers review release candidate evidence and explicitly disposition remaining gaps.
- **Exclusions** New unrelated features and public distribution.
- **Outstanding risks** Platform variability and coverage of real user environments.

## M9 — Distribution

- **Objective** Prepare and distribute an approved Chrome release.
- **Scope** Release artifacts, user documentation, store listing, privacy disclosures, permission justifications, final validation and distribution.
- **Dependencies** M8 approval, store account access, current policies, and human release authorization.
- **Deliverables** Reviewed package, listing, disclosure and release records.
- **Acceptance** Package, behavior, documentation and disclosures agree. Install and update work in the release configuration.
- **Exit** Record store submission and distribution outcome with approval and evidence.
- **Exclusions** Cross-browser launches and unreconciled optional features.
- **Outstanding risks** Store review, account access and platform-policy changes.
