# Technical discovery plan

This plan defines the 11 investigations. The [M2 build](ARCHITECTURE.md) now uses the paths verified here and repeats the audio measurements on the product itself. [ALLOY-M1-01](findings/ALLOY-M1-01.md) ran the first pass on 2026-12-22. Statuses below use the terms defined there and apply only to its recorded environment.

| Investigation | Status | Evidence and what remains |
| --- | --- | --- |
| [F-MV3](#f-mv3--lifecycle-permissions-and-isolation) | Partially Verified | [Worker idle, wake and reconciliation](findings/ALLOY-M1-01.md#f--lifecycle-and-recovery) verified. [M3](findings/ALLOY-M3.md) verified the downloads prompt, its revocation and an extension update. The site-access prompt remains. |
| [F-AUD](#f-aud--cross-tab-control-capture-and-routing) | Partially Verified | [Activation, routing, gain, restoration and three concurrent tabs](findings/ALLOY-M1-01.md#summary) verified. M4 added [output limits, processing and output selection](findings/ALLOY-M4.md): selection needs microphone permission. Real devices and agreed budgets remain. |
| [F-DISC](#f-disc--media-discovery-and-identity) | Partially Verified | [Fixture matrix](findings/ALLOY-M1-01.md#media-discovery-and-playback) verified. Continuous observation and real sites remain. |
| [F-PLAY](#f-play--playback-capabilities) | Partially Verified | Play, pause, seek, rate, looping, A–B timing, frame stepping and visual effects [verified on owned fixtures](findings/ALLOY-M5.md). Real sites remain. |
| [F-PIP](#f-pip--native-and-document-picture-in-picture) | Partially Verified | [Native PiP](findings/ALLOY-M1-01.md#secondary-investigations) verified from shortcut, popup, docked side panel and an extension window. [Document PiP](findings/ALLOY-M5.md#floating-players) opens from an extension window only. Automatic PiP remains. |
| [F-DLD](#f-dld--direct-resource-downloads) | Partially Verified | [M3-02](findings/ALLOY-M3-02.md#download-boundary-and-lifecycle) verifies the credentialless boundary with owned fixtures and file integrity on Windows Chromium 153. Broader sites, native macOS and wider platform verification remain. |
| [F-SUB](#f-sub--accessible-text-tracks) | Partially Verified | [M6](findings/ALLOY-M6.md#subtitle-feasibility) records what exists, what can be read and what Chrome refuses, on owned fixtures. Tracks inside media files are not exposed. Real sites remain. |
| [F-SEG](#f-seg--segmented-streams-remuxing-and-conversion) | Partially implemented, awaiting approval | [Five separate decisions](findings/ALLOY-M6.md#advanced-processing) with policy, limits and lab measurements, [revisited in M6.5](findings/ALLOY-M6.5.md#advanced-processing). Compatible MP4 and QuickTime files support audio-track export. HLS, DASH and conversion remain proposals. |
| [F-AUTO](#f-auto--rule-precedence-and-restoration) · [F-LOCAL](#f-local--user-selected-media) · [F-PORT](#f-port--platform-expansion) | Planned | Not needed for an M1 decision. |

## Investigation order

1. Establish the smallest unpacked experiment and clean Chrome profile for [F-MV3](#f-mv3--lifecycle-permissions-and-isolation). Use separate local origins and known audio/video fixtures as needed.
2. Run [F-AUD](#f-aud--cross-tab-control-capture-and-routing), beginning with native mute, element volume, and one explicitly activated capture. Test restoration before adding a second capture. Evaluate worker and offscreen lifecycle alongside F-MV3.
3. Run [F-DISC](#f-disc--media-discovery-and-identity), [F-PLAY](#f-play--playback-capabilities), and [F-PIP](#f-pip--native-and-document-picture-in-picture) on the same fixtures. Record normal-entry-point behavior and restricted cases.
4. Review [F-DLD](#f-dld--direct-resource-downloads) and [F-SUB](#f-sub--accessible-text-tracks) contracts and policies before running eligible fixtures. Triage [F-SEG](#f-seg--segmented-streams-remuxing-and-conversion) separately. Scope [F-AUTO](#f-auto--rule-precedence-and-restoration), [F-LOCAL](#f-local--user-selected-media), and [F-PORT](#f-port--platform-expansion) as follow-ups unless needed for an M1 decision.

## Evidence for each run

| Record | Include |
| --- | --- |
| Question and reference | Investigation and feature IDs, expected behavior, authoritative references, and applicable browser version range. |
| Environment and inputs | Date, exact Chrome version and channel, OS, hardware, experiment commit, fixture provenance, profile, flags, and permissions. |
| Reproduction and results | Exact setup and steps, actual observations, sanitized logs and measurements, and pass, fail, blocked, or unrun status. Repeat lifecycle and performance measurements. |
| Decision impact | Known limitations, evidence still needed, and affected feature statuses or proposed ADR changes. |

Use owned or explicitly authorized fixtures. Use normal browser permission and activation flows. Test idle behavior without an attached worker debugger. Agree measurable audio limits for the candidate target environments before interpreting latency, CPU, memory, peak, and recovery measurements. Report baselines and measurement methods with the results. Put findings in reviewable notes linked from [decisions](DECISIONS.md) and [status](STATUS.md).

## F-MV3 — Lifecycle, permissions and isolation

- **Question and value** What minimum permissions and execution contexts let Alloy coordinate reliably across suspension, navigation and extension updates?
- **Assumptions** Event-driven work and reconciliation may suffice. Content scripts can observe eligible DOM in isolated worlds, but privileged actions need a validated message boundary. Temporary and optional grants may cover different discovery needs.
- **Experiment** Compare ephemeral active-tab access and narrowly scoped optional host grants on two local origins and frames. Exercise allow, deny, dismiss and revoke. Open and close extension surfaces, observe worker idle and wake, reconnect a content context, and simulate an update with seeded preference data. Verify schema and sender checks on local messages and review CSP, packaged code, offscreen reasons and storage access against the docs.
- **Observe** Effective grants, prompt path, sender context, subscriptions after wake, stale-state behavior, migration outcome, data exposed across contexts, and offscreen create/reuse/loss behavior.
- **Success / failure** Scoped access and denied states are reproducible and documented. Resumption rebuilds state and rejects stale or invalid input. Block a path if it needs excess permission, persistent worker uptime, remote code, or unsafe data sharing.
- **Consequences and evidence** Select permissions and a lifecycle/storage contract or narrow coverage. Retain a grant matrix, event trace, test manifest, storage inspection, rejection results, and policy references.
- **References** [Worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) · [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions) · [Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) · [Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/messaging) · [CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) · [Worker code requirements](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/basics)

## F-AUD — Cross-tab control, capture and routing

- **Question and value** Which supported paths provide independent volume, safe processing, and reliable audible recovery across tabs?
- **Assumptions** Element volume affects an accessible element. Native mute is a separate tab operation. Managed audio may need tab capture, explicit per-source activation, and a Web Audio graph outside the popup. Validate stream handoff and offscreen reason constraints on the target version. Concurrent sessions and output selection remain open.
- **Experiment** Use two tabs playing distinguishable known tones and one tab with two elements. Compare element-volume adjustment and native mute separately. For capture, start with one normally invoked tab. Record accepted and denied initiation from eligible extension surfaces. Establish audible routing and stop/recovery, then attempt separately authorized captures for two tabs with independent processing. Try eligible output-device selection where supported. Run rapid start/stop, cancellation and forced stream end, tab close, intra-/cross-origin navigation, popup closure, worker suspension/wake, idle audio and offscreen closure. Verify duplicate requests and recovery after context loss.
- **Observe** Activation and API grants, route/device, whether capture changes ordinary output, independent test-tone levels, capture indicators and transitions, startup delay, round-trip latency or defined proxy, CPU, memory, peak level, artifacts and baseline restoration. Record whether each stream and graph is released.
- **Success / failure** Document the eligible capture path, supported concurrency bound and safe independent gain, with no stranded or doubled audio after monitored lifecycle cases. Recovery and performance must meet the agreed fixture budgets. Record denied or interrupted paths. Block affected managed controls if isolation, restoration, explicit activation, visibility, or quality cannot be demonstrated.
- **Consequences and evidence** Choose element, native mute, or captured processing per action and support envelope. Consider a single managed source if concurrency fails. Retain permission/activation matrices, tone measurements, graphs/context timelines, and before/after output evidence. Review safe listening limits before approving gain.
- **References** [Tab Capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture/) · [Chrome capture guide](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) · [Tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs) · [Offscreen API](https://developer.chrome.com/docs/extensions/reference/api/offscreen) · [HTML media standard](https://html.spec.whatwg.org/multipage/media.html)

## F-DISC — Media discovery and identity

- **Question and value** Which accessible media can Alloy identify and target as pages and tabs change?
- **Assumptions** HTML audio and video are the baseline. Frames, closed shadow roots, browser-restricted pages, synthetic players, and page Media Session metadata may have different accessibility.
- **Experiment** Serve static and dynamically inserted players, multiple elements in one tab, SPA route/element replacements, same- and cross-origin iframes, and open/closed shadow roots. Compare allowed and denied hosts. Include minimal metadata, a site-controlled Media Session fixture, and a non-HTML or unsupported representation. Test source identity after player removal, reload and tab closure.
- **Observe** Coverage per frame/root, state transitions, old and new identifiers, metadata provenance and fallback, accessible actions, and whether any adapter need can be reproduced.
- **Success / failure** Eligible fixture sources appear once, stale entries disappear, and commands are scoped accurately. Unsupported classes have explicit limits. Mark any path that cannot produce stable, authorized targets ineligible for controls.
- **Consequences and evidence** Shape injection scope, identity keys, registry events, and capability classes. Record a discovery matrix, event traces, and demonstrated gaps before proposing site-specific adapters.
- **References** [HTML media standard](https://html.spec.whatwg.org/multipage/media.html) · [Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) · [Media Session actions](https://developer.mozilla.org/en-US/docs/Web/API/MediaSession/setActionHandler)

## F-PLAY — Playback capabilities

- **Question and value** Which commands work through normal entry points, and how do failure or timing limits appear?
- **Assumptions** HTMLMediaElement is a candidate baseline. Seekable ranges, valid speeds, activation, and precision may vary by media and context.
- **Experiment** Compare play, pause, seek, skip, and rate changes for finite and restricted-seek fixtures. Initiate commands while active, in background, following explicit interaction, and after activation expires. Evaluate looping and A–B timing. Use known frame timestamps to bracket step precision where feasible. Probe reversible filter/transform effects on eligible fixtures.
- **Observe** Promise outcomes, seekable ranges, requested and confirmed times/rates, response to source changes, measured loop/frame tolerance and layout side effects.
- **Success / failure** Each advertised command can be confirmed and reversible actions restore the original state. Unsupported or denied commands have visible reasons. Unreliable timing or target behavior limits the supported set.
- **Consequences and evidence** Choose capability flags, control ranges, partial-outcome behavior and feature follow-ups. Keep a command/activation matrix and fixture timings.
- **Reference** [HTML media standard](https://html.spec.whatwg.org/multipage/media.html)

M5.5 verified exact navigation on owned WebM fixtures and observed a delayed landing on the Wikimedia Apollo 15 video. The reported clock position was already correct while Chrome still marked the player as seeking. The exact path uses a bounded observation window and still requires a settled position. See the [M5.5 seek investigation](findings/ALLOY-M5.5.md#wikimedia-seek-investigation).

## F-PIP — Native and Document Picture-in-Picture

- **Question and value** Which activation paths and floating controls work without introducing a custom player unnecessarily?
- **Assumptions** Native video PiP is the first candidate. Document PiP is a separate path. User activation, source-document ownership and policy can restrict either.
- **Experiment** Use a local video to compare page click, popup, side panel, shortcut, and tab-switch paths. Test with disabled or policy-limited PiP and with source navigation or closure. Evaluate native controls, caption visibility, return-to-tab, and Document PiP with an accessible audio-control fixture.
- **Observe** Activation context, eligibility, rejection, focus and tab targeting, control or caption rendering, and cleanup.
- **Success / failure** At least one eligible native path opens and closes predictably with useful feedback. Document PiP and automatic/floating improvements each require their own reproducible positive result. Block any unsupported entry point or floating claim.
- **Consequences and evidence** Prefer a native supported path and gate richer options. Record an activation/control matrix and failure/cleanup trace.
- **References** [Video PiP](https://developer.mozilla.org/en-US/docs/Web/API/Picture-in-Picture_API) · [Document PiP](https://developer.chrome.com/docs/web-platform/document-picture-in-picture)

## F-DLD — Direct resource downloads

The initial authorized direct-file slice is scheduled for [M3](ROADMAP.md#m3-direct-media-contract). Review browser permission, redirect and cancellation behavior with owned direct fixtures before committing to wider eligibility. F-SEG remains a separate gate.

- **Question and value** Which authorized direct resources can Alloy identify and hand off to Chrome within platform and policy constraints?
- **Assumptions** An accessible media element does not establish download authorization or a direct resource. Treat ambiguous, inaccessible, and protected inputs as ineligible.
- **Experiment** Review Chrome Web Store policy for the proposed workflows. Use owned direct MP4 and WebM fixtures, known variant metadata, explicit user initiation and Chrome download status. Include missing resources, unknown formats and fixtures designated as excluded. Exercise denial, failure, interruption, and naming.
- **Observe** Source classification, authorized request scope, permissions, file integrity, Chrome state signals, and fallback explanations.
- **Success / failure** Authorized direct fixtures save intact, report actual status, and excluded inputs have no download action. Block any path requiring circumvention, excess permissions, or unresolved policy issues.
- **Consequences and evidence** Scope direct downloads independently of segmented processing. Retain fixture provenance, permission/result matrix, integrity comparison, and reviewed policy notes.
- **References** [Chrome Downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads) · [Chrome Web Store Program Policies](https://developer.chrome.com/docs/webstore/program-policies/policies)

## F-SUB — Accessible text tracks

- **Question and value** What track data can Alloy display, synchronize, and export with authorization?
- **Assumptions** Accessible HTML text tracks and authorized sidecar files are candidates. Metadata visibility need not imply cue access.
- **Experiment** Use owned in-band and sidecar tracks with multiple languages, missing labels, overlaps, malformed cues and inaccessible variants. Compare detection and loading, VTT and SRT conversion, timing offsets, plain-text rendering, and seek by transcript timestamp.
- **Observe** Cue availability, language metadata, timing and parsing, conversion losses, rendering restrictions, and user-visible denial.
- **Success / failure** Authorized fixtures preserve expected metadata, text and supported timing. Restricted tracks and unsupported conversions have explicit behavior with no unauthorized export.
- **Consequences and evidence** Define track representation, parser scope and transcript fallback. Retain fixture provenance, expected cue tables, export comparisons, and limits.
- **References** [HTML timed text tracks](https://html.spec.whatwg.org/multipage/media.html#timed-text-tracks) · [WebVTT](https://www.w3.org/TR/webvtt1/) · [Chrome Web Store Program Policies](https://developer.chrome.com/docs/webstore/program-policies/policies)

## F-SEG — Segmented streams, remuxing and conversion

- **Question and value** Are any explicitly authorized, unprotected HLS or DASH workflows and local conversions supportable within policy and resource constraints?
- **Assumptions** Direct-file success says little about segmented media. Evaluate each manifest type, remuxing, transcode and audio export independently. Keep protected and unauthorized inputs excluded.
- **Experiment** Review policy, codec and dependency constraints first. If approved for discovery, use small owned unprotected fixtures and evaluate format recognition, selecting a representation, offline reconstruction, and separately remuxing or conversion with packaged processing. Use deliberately labeled unsupported inputs to check the rejection path.
- **Observe** Authorization and access boundaries, supported formats, synchronization, playback integrity, peak memory, CPU, time, package size, cancellation and cleanup.
- **Success / failure** Require a reviewed policy disposition and reproducible, bounded results for each proposed path. Block routes with unclear authorization, protected input, unacceptable resources, or unresolved policy.
- **Consequences and evidence** Keep independent go/no-go decisions and schedule follow-ups only for approved cases. Record provenance, package/codec requirements, measurements, and relevant authoritative format specifications for each tested path.
- **Reference** [Chrome Web Store Program Policies](https://developer.chrome.com/docs/webstore/program-policies/policies)

## F-AUTO — Rule precedence and restoration

- **Question and value** Can rules remain predictable when users, multiple rules and lifecycle events affect the same media?
- **Assumptions** Explicit user changes take precedence and automation uses eligible primitives without starting capture.
- **Experiment** Model two competing rules, a sleep timer, a user override, and disappearance of a target across worker restarts using controlled fixtures.
- **Observe** Action reason, precedence, restore ownership, duplicates and stale-target handling.
- **Success / failure** Restore only eligible state still owned by the rule. Block rules with ambiguous or irreversible outcomes.
- **Consequences and evidence** Choose precedence and reconciliation state. Retain a transition table, runner steps and lifecycle evidence linked to F-MV3.

## F-LOCAL — User-selected media

- **Question and value** Can explicit local selection support playback and text tracks with bounded file lifetime?
- **Assumptions** Browser-supported codecs and explicit selection can cover an initial scope.
- **Experiment** Select owned supported/unsupported media and caption fixtures, then close and reopen the player. Evaluate processing and file resource cleanup within the extension context.
- **Observe** Approved file access, type errors, lifetime, cleanup and supported control capabilities.
- **Success / failure** Supported media plays after selection without wider file grants and releases resources when closed. Unknown formats fail clearly.
- **Consequences and evidence** Bound file access and format claims. Keep a file/codec matrix and relevant browser references. [HTML media standard](https://html.spec.whatwg.org/multipage/media.html)

## F-PORT — Platform expansion

- **Question and value** Which additional browsers justify a separate compatibility and distribution investment?
- **Assumptions** Chrome capability coverage is the baseline. Other browser APIs, permission models and stores may differ.
- **Experiment** After Chrome release and explicit assignment, compare representative baseline flows and distribution prerequisites on the proposed browser.
- **Observe** API and policy differences, effort, support gaps and user value.
- **Success / failure** Produce a bounded, reproducible support matrix and a viable maintenance/distribution path. Defer expansion if core workflows or ownership are unresolved.
- **Consequences and evidence** Decide whether to schedule a port and which shared abstractions would pay for themselves. Record vendor references and reproduction results.
