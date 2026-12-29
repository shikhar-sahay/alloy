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

## Technical decisions

### ADR-004 — Coordinated MV3 contexts and local state

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment and implemented in M2
- **Date** 2026-12-22
- **Context** The runtime must handle discovery and commands across tabs and extension surfaces with a suspendable service worker.
- **Options considered** Worker coordination with scoped content scripts, extension-page-led coordination, and site-specific integrations.
- **Decision** Use a worker coordinator, isolated content scripts, validated messaging, capability-aware targets and versioned local storage.
- **Rationale** Clear boundaries and reconciliation can keep long-running behavior independent of the popup.
- **Consequences** Document target identity, startup state, grants, and retry/recovery behavior before building shared contracts.
- **Evidence** The [proposed architecture](ARCHITECTURE.md) and official references under F-MV3 and F-DISC. [ALLOY-M1-01](findings/ALLOY-M1-01.md#f--lifecycle-and-recovery) supports the coordinator, validated messages and reconciliation in Chrome 159 on Linux. Implemented in `src/background` and `src/core`, described in [Architecture](ARCHITECTURE.md#messaging).
- **Reconsider when** Discovery, frame, lifecycle, security or permission findings cannot support the candidate design.

### ADR-005 — Capture-backed processing for eligible audio

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment and implemented in M2
- **Date** 2026-12-22
- **Context** Native mute and element volume serve distinct cases. Independent mixing and EQ may require capturing and routing audio.
- **Options considered** Element volume and tab mute alone, eligible tab capture with an offscreen Web Audio context, and a user-visible processing page.
- **Decision** Use explicit tab capture with offscreen Web Audio for volume, and Chrome's own mute for tabs that are not captured.
- **Rationale** Managed audio needs stream and graph ownership outside the popup.
- **Consequences** Concurrency and routing limits may change the support envelope. Output safety, visible capture, and restoration are acceptance gates.
- **Evidence** Official references and experiment plan under F-AUD in [FEASIBILITY.md](FEASIBILITY.md). [ALLOY-M1-01](findings/ALLOY-M1-01.md#summary) demonstrated activation, routing, independent gain on three tabs and restoration in Chrome 159 on Linux, with 66 to 81 ms of added delay. The core behavior also passed for a human tester on Windows. Implemented in `src/background/capture.ts` and `src/offscreen/engine.ts`.
- **Reconsider when** Activation, simultaneous capture, output routing, resource budget or recovery makes the proposed path unsuitable.

### ADR-006 — Build, UI and testing candidates

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment and implemented in M2
- **Date** 2026-12-22
- **Context** M2 must establish strict TypeScript, installation and reproducible testing once scope is validated.
- **Options considered** Vite or another extension-aware build, React or a lighter UI, Vitest or another unit runner, and Playwright or another browser approach.
- **Decision** Strict TypeScript, React, Vite, Vitest, Playwright, ESLint and Prettier, with npm and Node 22. Icons come from Lucide (ISC license).
- **Rationale** The same build must package multiple extension contexts and support credible browser validation.
- **Consequences** TypeScript stays on 6.0 until typescript-eslint supports 7. Playwright is pinned exactly, because each version expects one Chromium build. Playwright cannot see the toolbar popup, so tests speak to it through DevTools.
- **Evidence** M0-01 proposed stack and [testing strategy](TESTING.md). The [M1 harness](../experiments/mv3-media-spike/README.md) used raw DevTools targets because Playwright attaches to service workers, and an attached debugger prevents idle termination. The M2 build, extension loading and audio tests pass locally and on GitHub's runners.
- **Reconsider when** A candidate fails reproducibility, packaging, performance, or coverage needs.

### ADR-007 — Native media controls and floating playback

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment and implemented in M2. Document PiP is still open
- **Date** 2026-12-22
- **Context** Site players and activation policies vary across sources and entry points.
- **Options considered** HTML media commands and native PiP, site adapters, and Document PiP for eligible custom controls.
- **Decision** Start from standards-based media and native browser affordances. Investigate Document PiP where native controls leave a demonstrated gap.
- **Rationale** Reuse browser support and keep site-specific maintenance bounded.
- **Consequences** Some controls will be unavailable on particular sites or extension surfaces. Document evidence and justify exceptions case by case.
- **Evidence** F-DISC, F-PLAY and F-PIP in the [feasibility plan](FEASIBILITY.md). [ALLOY-M1-01](findings/ALLOY-M1-01.md#media-discovery-and-playback) verified element control and native PiP on local fixtures. Real-site compatibility and Document PiP are pending.
- **Reconsider when** Test results reveal an important unsupported workflow and a reviewable alternative.

### ADR-010 — Mute captured tabs in the audio graph

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment
- **Date** 2026-12-22
- **Context** Native tab mute did not silence a captured tab, and capturing a muted tab made it audible. MED-009 and AUD-003 expect one mute state.
- **Options considered** Native mute only, graph mute only, or one mute action that picks the path by capture state.
- **Decision** Offer one mute action. It always sets Chrome's tab mute, and also mutes the graph while the tab is captured. On start, read Chrome's state and begin muted if the tab was muted. A mute made from Chrome's tab menu is applied to the graph.
- **Rationale** Users should not have to know which path is active, and starting capture must not unexpectedly produce sound.
- **Consequences** Chrome's muted icon stays correct, and the right state is left behind however capture ends, even after a crash.
- **Evidence** [ALLOY-M1-01, routing](findings/ALLOY-M1-01.md#b--audio-routing). Implemented in M2 and measured before, during and after capture in `tests/browser/capture.spec.ts`.
- **Reconsider when** Chrome changes the interaction, or other platforms behave differently.

### ADR-011 — Permission model and minimum Chrome version

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment. The minimum version is provisional
- **Date** 2026-12-22
- **Context** Capture and current-tab control worked with no host access. Other tabs and cross-origin frames were not reachable that way.
- **Options considered** Broad host access at install, `activeTab` only, or `activeTab` with optional host access.
- **Decision** Install with `activeTab`, `tabCapture`, `offscreen`, `scripting`, `sidePanel` and `storage`. Request host access and `downloads` only when a user turns on a feature that needs them, and say why at that moment. Use Chrome 116 as the provisional minimum.
- **Rationale** This is the narrowest set that supports the mixer, and store policy asks for the narrowest set.
- **Consequences** The Media Centre has a limited mode until host access is granted and must say so. Chrome 116 is the oldest version whose documentation lists every required API. [Side panels](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) date from 114 and `sidePanel.open` from 116. Only Chrome 159 has been run. The M2 environment could not download an older build, so run the suite on 116 before release or raise the minimum.
- **Evidence** [Activation](findings/ALLOY-M1-01.md#a--single-tab-capture), [discovery](findings/ALLOY-M1-01.md#media-discovery-and-playback) and [version references](findings/ALLOY-M1-01.md#secondary-investigations).
- **Reconsider when** Prompt testing shows optional access is confusing, or a newer API justifies a higher minimum.

### ADR-012 — Capture across navigation

- **Status** Accepted. Direction given by the maintainer in the ALLOY-M2 assignment
- **Date** 2026-12-22
- **Context** Chrome keeps a capture running when the tab moves to a different site. [PRIVACY.md](PRIVACY.md) requires explicit activation and a visible source.
- **Options considered** Keep capture until stopped, stop on every cross-origin navigation, or keep it and make the new site clearly visible.
- **Decision** Keep capture within the same origin. When the tab moves to a different origin, stop capture, release its resources and restore ordinary playback. There is no setting to continue. A future persistent-capture preference needs explicit consent, clear indicators and its own security review.
- **Rationale** Consent was given for what the user was hearing. Capture must not silently extend to an unrelated site.
- **Consequences** Restarting on the new site needs a gesture. The change is detected when the tab URL stops being readable or shows another origin, so the new page can be captured for a fraction of a second. Tell the user why control ended.
- **Evidence** [Restoration](findings/ALLOY-M1-01.md#d--audio-restoration) and [detection with `activeTab` only](findings/ALLOY-M1-01.md#review-before-m2). Implemented in M2 and measured in `tests/browser/capture.spec.ts`.
- **Reconsider when** User testing shows stopping is more surprising than continuing.

### ADR-013 — Shared state through session storage

- **Status** Accepted for M2. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-22
- **Context** The popup and side panel must agree, survive worker restarts, and not keep the worker awake.
- **Options considered** A state library in each view with messages from the worker, a long-lived port per view, or session storage written by the worker and read by views.
- **Decision** The worker is the only writer of one state object in `storage.session`. Views read it and subscribe to changes. No state library is used.
- **Rationale** It gives one source of truth, survives worker suspension, costs no messages while idle, and is cleared with the browser session.
- **Consequences** The whole object is written on each change. That suits a list of tabs. Fast data such as audio meters needs a direct channel.
- **Evidence** Views follow each other in `tests/browser/surfaces.spec.ts`. The worker slept after 29 s with a tab captured and the panel open.
- **Reconsider when** State grows large or updates become frequent.

### ADR-014 — No amplification without a limiter

- **Status** Accepted for M2. The exclusion of extreme levels comes from the assignment
- **Date** 2026-12-22
- **Context** The maintainer wants stronger than normal amplification eventually. The catalogue already covers it in AUD-017 (bounded gain), EQ-008 (gain stage) and EQ-011 (clipping protection).
- **Options considered** Allow up to 200% now, or stop at 100% until protection exists.
- **Decision** Volume and master stop at 100%, enforced by the message contract as well as the sliders.
- **Rationale** Above 100% loud material clips and can be uncomfortable or harmful.
- **Consequences** Quiet sources cannot be lifted yet.
- **Evidence** M1 measured a correct 200% level on a quiet tone only. Clipping was not tested.
- **Reconsider when** A limiter exists and synthetic tests show its output stays below full scale for worst-case input. The feature then needs a safe default, a clear label, a ramp and its own review. Test with numbers, not by ear at high volume.

### ADR-015 — Artwork is off until the user turns it on

- **Status** Superseded by [ADR-016](#adr-016--eligible-artwork-is-on-by-default).
- **Date** 2026-12-22
- **Context** Artwork is a web address supplied by the page. Showing it makes a request from the user's browser.
- **Options considered** Always show it, never show it, or let the user choose.
- **Proposal** Show an icon by default and offer a setting that loads artwork over HTTPS without a referrer.
- **Rationale** [PRIVACY.md](PRIVACY.md) asks to avoid unnecessary requests for artwork.
- **Consequences** The first impression is plainer.
- **Evidence** `tests/browser/media.spec.ts` checks that no image is created by default.
- **Reconsider when** The maintainers prefer the richer look, or artwork can be read without a new request.

### ADR-016 — Eligible artwork is on by default

- **Status** Accepted by the maintainer for M2-02.
- **Date** 2026-12-23
- **Context** Artwork helps users distinguish sources. Version 1 saved the default alongside preferences, so a stored false may be an explicit opt-out.
- **Decision** Enable artwork for a new or unset preference. Preserve either saved boolean. Restrict automatic requests to HTTPS artwork initially on the media site, omit the referrer, and provide a Settings switch and source-icon fallback.
- **Consequences** Missing, off-site, rejected and failed artwork fall back to the source icon. The image request is visible to the media site, and Chrome handles redirects. An existing saved false stays off until the user turns it on.
- **Evidence** Versioned settings tests and the artwork test in `tests/browser/portable.spec.ts`. [Engineering privacy specification](PRIVACY.md)
- **Reconsider when** A more complete image workflow, including site CDNs, can be supported with an explicit privacy model.

### ADR-017 — Group actions name their targets and report each outcome

- **Maintainer review in M3-02** Approved. Count real changes and attach Resume ownership only to a player Alloy stopped and verified as still paused. Recheck the exact document after settling. Serialize Alloy's individual mute writes with group operations, and drop ownership on an observed browser or user override.

- **Status** Accepted for M3 and approved by the maintainers in M3-02
- **Date** 2026-12-24
- **Context** MED-006, MED-007 and MED-008 act on several tabs at once. Any of them can fail, change or close meanwhile, and a tab may already be muted for its own reason.
- **Options considered** Let the worker choose what a group is, or let the view send the exact players and tabs it showed. For mute, undo by unmuting everything, by restoring a snapshot, or by remembering only what the group changed.
- **Decision** The view sends the targets it counted on the button. Pause means every playing player. Play means one main player in each silent tab, or, after a group pause, exactly the players it stopped. Each target gets its own outcome, and success requires the player to be in the wanted state 300 ms later. A group mute uses the same path as the tab's own button and records only tabs it changed. Unmuting reaches those alone. A tab leaves the record when someone unmutes it, by any route, or it closes.
- **Rationale** The user sees the scope before acting, a replaced player cannot be hit, and earlier mutes survive.
- **Consequences** Media that starts between the count and the click is not included. The record is cleared with the browser session or an extension update. M4-02 found that Chrome lifts the extension's own mutes at that moment, so there is nothing left to undo. [Ownership](findings/ALLOY-M4-02.md#group-mute-ownership) A tab whose player Alloy cannot see is named in the result instead of being counted.
- **M4 dependency** MED-008 depends on MED-009, which M2 delivered. Audio focus, ducking, saved mixes and group levels stay in M4.
- **Evidence** `tests/unit/groups.test.ts`, `tests/integration/groups.test.ts`, `tests/browser/groups.spec.ts`, which checks real players and recorded sound.
- **Reconsider when** M4 adds audio focus, which will also want to silence tabs for a reason of its own.

### ADR-018 — Track buttons use the site's own commands, and are opt-in

- **Maintainer review in M3-02** Approved, globally off by default. The worker checks the current preference on each track command, even from an older view. Unregistering prevents future injection. Reloading removes hooks from open documents. Per-site activation is deferred pending persistent origin-specific settings and registration.

- **Status** Accepted for M3 and approved by the maintainers in M3-02
- **Date** 2026-12-24
- **Context** MED-011 needs a site's own idea of previous and next. Sites register that with `navigator.mediaSession`. The interface can set handlers and cannot list them, and an extension has no API to press a media key.
- **Options considered** Click buttons in the page, write an adapter per site, note the handlers in the page's own world as they are registered, or leave the feature out.
- **Decision** Add one small script to the page's own world at document start, on sites the user allowed, and only while the setting is on. It is off by default. The script calls Chrome's function first and then keeps a reference to the two track handlers. The page agent talks to it through three DOM events with a fixed vocabulary.
- **Security review** The script holds no extension privileges and has no channel to the worker. Everything it says is validated by the agent as two booleans, with the same trust as a page title. A page can forge the events. The result is that the page runs its own handler, or shows a button that does nothing useful. It cannot reach another tab, start capture or a download, or send a command. A site can notice the script, which is why the setting says so and starts off.
- **Consequences** Works after a reload, on allowed sites that register track handlers. Tabs seen only through the toolbar click have no track buttons, because their handlers were registered earlier. A command that changes nothing within 3 s is reported as such. Previous may restart the current item, as the site decides.
- **Evidence** `tests/browser/tracks.spec.ts` covers a queue, a site that navigates, one that ignores the command, one without handlers, and a hostile page. No real site was tested. [MediaSession.setActionHandler](https://developer.mozilla.org/en-US/docs/Web/API/MediaSession/setActionHandler)
- **Reconsider when** Chrome lets extensions read or trigger media session actions, or the maintainers want the default changed.

### ADR-019 — Save direct files through Chrome, and check what arrives

- **Status** Provisionally approved by the maintainers for the restricted direct-file scope. The M3-02 decision below replaces the HTTP handoff used in M3.
- **Date** 2026-12-24
- **Context** The first download slice covers direct MP4 and WebM that the user may keep. Page data is untrusted, a file name proves nothing, and a request made by an extension carries the user's cookies, `SameSite=Strict` ones included.
- **Options considered** Trust the extension of the address, probe the address first, listen to network traffic, or judge what the player already loaded and verify Chrome's answer. For the permission, required or optional.
- **Decision** Offer only the file loaded by the selected video, on the same origin as the frame and top-level tab. On Save, revalidate the document, player and candidate. In the isolated agent, read the file using an uncached same-origin request with credentials and referrer omitted and redirects disabled. Require a full response, matching MIME and MP4 or WebM header. Cap the transient read at 64 MiB and pass a Blob URL to Chrome only after that read. Keep the optional `downloads` permission and sanitized filename. Preserve existing refusal of protected, signed, live, segmented, and Incognito sources.
- **Consequences** Alloy may contact the initial site. It never asks Chrome's downloader to request the site's HTTP URL, so post-handoff cancellation is a separate safeguard. Same-origin redirects and unplayed variants are excluded too. A site's own service worker can respond or make its own requests. A type and header check do not prove authorization or inspect the complete container. Alloy prompts users to save only what they own or are allowed to keep.
- **Evidence** `tests/unit/downloads.test.ts`, `tests/integration/downloads.test.ts`, `tests/browser/downloads.spec.ts`, which compares hashes of real files, and `tests/browser/lifecycle.spec.ts`, which answers Chrome's real prompt. [Permissions that cannot be optional](https://developer.chrome.com/docs/extensions/reference/api/permissions) · [Prohibited products](https://developer.chrome.com/docs/webstore/program-policies/malicious-and-prohibited)
- **Reconsider when** M6 widens eligibility. That needs its own authorization review.

### ADR-020 — The list of saved files is kept only on request

- **Maintainer review in M3-02** Approved. Apply 100 entries and 30 days to all durable records, including incomplete entries. Keep active session transfers separately. An unfinished entry without its own Chrome receipt remains unknown.

- **Status** Accepted for M3. Follows the opt-in rule in [PRIVACY.md](PRIVACY.md)
- **Date** 2026-12-24
- **Context** DLD-007 asks for a history of Alloy's downloads. Durable history needs an opt-in, disclosed retention and deletion.
- **Options considered** Keep it by default, never keep it, or let the user choose.
- **Decision** The list lives in session storage and goes when Chrome closes. A switch in Downloads keeps it in local storage: name, format, size, dates, result and Chrome's number for it. Never the address or the site. At most 100 entries for 30 days. Turning the switch off or resetting settings deletes the stored copy at once.
- **Consequences** Removing an entry never touches the file or Chrome's list, and the view says so. After a restart, Chrome's record decides how an unfinished download ended. If there is none, the entry says that it is not known.
- **Evidence** `tests/integration/downloads.test.ts` and `tests/browser/downloads.spec.ts`.
- **Reconsider when** M6 adds a queue, or users ask for a longer list.

### ADR-021 — Volume, mute, focus and capture have separate owners

- **Status** Accepted for M4. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-24
- **Context** Focus silences or lowers tabs, as do the user, a group action and Chrome. ADR-010 and ADR-017 cover mute. Nothing yet covered a reason that ends by itself.
- **Options considered** Focus as another mute, a list of mute reasons for each tab, or focus as its own level.
- **Decision** A managed tab has three levels that multiply: volume, mute, and duck. Chrome's tab mute stays the one mute, owned by the user unless a group action set it. Focus owns only the duck level. Duck levels follow from the state as a whole: which tab is in focus, whether it makes sound and is not muted, and the chosen strength. A single function works them out, after every relevant change and after a restart. They are never stored as a mute or a volume.
- **Consequences** Ending focus cannot unmute a tab, and unmuting one cannot end focus. When the tab in focus falls silent, is muted, or is at 0% volume, the others return until it can be heard again. A level that could not be set is worked out anew and tried three more times, then shown as failed (M4-02). Focus ends when its tab closes, leaves the site or stops volume control. It never captures a tab, and tabs outside volume control are not affected.
- **Evidence** `tests/integration/sound.test.ts` runs the overlaps in both orders. `tests/browser/sound.spec.ts` records them.
- **Reconsider when** M7 adds rules that start focus.

### ADR-022 — A limiter ends the graph, and boosts bring their own headroom

- **Status** Accepted for M4. Chosen by the implementing agent. The 100% ceiling was replaced by [ADR-040](#adr-040--one-slider-and-a-boost-that-stops-at-a-loudness)
- **Date** 2026-12-24
- **Context** Two full-scale tabs already sum to twice full scale. Equalizer boosts add to that. The M2-02 protection plan asks for a proven ceiling before any gain.
- **Options considered** Chrome's `DynamicsCompressorNode` as a limiter, a clipping curve, or a look-ahead limiter in an AudioWorklet.
- **Decision** A stereo-linked limiter with 1.5 ms of look-ahead and 80 ms of recovery sits after the master level, in the only path to the speakers. Its ceiling is −0.3 dBFS. No setting, bypass or failure leaves it out: if the worklet cannot load, volume control does not start and the tab is not touched. Each tone curve is turned down by its own highest boost, so no frequency leaves louder than it came in. The compressor has no make-up gain, and loudness correction only turns down. So M4 has no path that amplifies.
- **Rationale** Chrome's compressor adds make-up gain and promises no ceiling. A clipping curve does, and distorts everything above it.
- **Consequences** 1.5 ms more delay. Boosting the bass makes the rest quieter instead of the bass louder, which has to be said in the interface. AUD-017 stays Planned.
- **Limits** The ceiling holds for samples. The wave a converter draws between samples can exceed it. It says nothing about how loud a speaker or headphone is.
- **Evidence** `tests/unit/dsp.test.ts` checks every output sample for coherent sums, impulses, square waves, sweeps, noise and joins up to 24 dB over. `tests/browser/dsp.spec.ts` repeats the worst cases through Chrome's filters.
- **Reconsider when** The maintainers want gain above 100%. The limiter was tested with input up to 24 dB over full scale, and a bounded gain stage would go before it.

### ADR-023 — Chrome filters for tone, one worklet per tab for the rest

- **Status** Accepted for M4. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-24
- **Context** EQ, compression, loudness, balance, mono, fades and meters are needed for each tab, with little delay and testable arithmetic.
- **Options considered** Built-in nodes for everything, one large worklet, or a split.
- **Decision** Tone uses `BiquadFilterNode`: eight bands an octave apart from 63 Hz to 8 kHz, and shelves for bass at 120 Hz and treble at 6 kHz. The shelves are in series with the bands and add to them. The views draw the curve from the same formulas. Everything after tone is one worklet for each tab, whose arithmetic is plain TypeScript in `src/offscreen/dsp.ts`. The order is tone, compressor, loudness, mono, balance, volume, mute, focus, and then the shared tone, master level and limiter.
- **Consequences** Turning an effect on or off never rebuilds anything. Bypass sets every effect to neutral and keeps the levels and the limiter.
- **Changed in M4-02** The filters of a flat tone are disconnected, because they took half of the processor time. Sound goes around them through a second gain. The two gains always add up to 1 and are swapped over 30 ms while both ways carry the same signal. This is the only rewiring in the graph. The limiter is never part of it.
- **Loudness** Measured as in ITU-R BS.1770 over the last ten seconds, after compression and before volume, with a target of −23 LUFS from EBU R 128. It starts after about 1.3 s of sound, moves at most 8 dB/s down and 2 dB/s up, and cuts at most 18 dB. Sources quieter than the target are left alone.
- **Evidence** `tests/unit/dsp.test.ts`, `tests/browser/dsp.spec.ts`. [Web Audio filter formulas](https://webaudio.github.io/web-audio-api/#filters-characteristics) · [BS.1770](https://www.itu.int/rec/R-REC-BS.1770) · [EBU R 128](https://tech.ebu.ch/publications/r128)
- **Reconsider when** M8 profiles low-end hardware.

### ADR-024 — Meters go straight from the audio page to an open view

- **Status** Accepted for M4. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-24
- **Context** Levels change many times a second. Extension messages reach every context, which would keep the service worker awake, and storage is no place for them.
- **Options considered** Extension messages, shared state, or a `BroadcastChannel`.
- **Decision** An open, visible Mixer says once a second that it is watching, under a random name of its own, and says when it stops. The audio page then posts peaks and reductions of all tabs in one message, 15 times a second, over a `BroadcastChannel`. On request it adds 40 frequency levels, for the view that asked last, at half that rate. It stops when the last view leaves, or 2.5 s after a view that vanished was last heard. Peaks are not counted while nobody watches (M4-02).
- **Rationale** Only pages of the extension's own origin can join the channel. Web pages and page agents cannot. Nothing is stored, and no samples are sent.
- **Evidence** `tests/browser/sound.spec.ts`.

### ADR-025 — Profiles are tone curves, and sites are remembered on request

- **Status** Accepted for M4. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-24
- **Context** EQ-005, EQ-013, EQ-015 and AUD-005 store what the user chose, some of it by site.
- **Decision** A profile is a name and a tone curve. A tab keeps its own copy of the curve and the name it came from, so editing or deleting a profile never changes what is playing. A site is remembered only through a button: its origin, volume and sound. It applies when the user turns volume control on there, and never turns it on. Both live in local storage under their own version, written by `Preferences`, and are checked entry by entry when read. At most 50 profiles and 100 sites. Files are JSON of up to 64 KB with unknown fields and out-of-range values refused.
- **Consequences** A list of remembered sites is a record of places the user went. It is made one site at a time, shown in the Mixer, and deleted there or by resetting settings. Before writing, the worker asks Chrome for the tab and refuses unless it exists, says it is not Incognito, and shows the session's site (M4-02).
- **Evidence** `tests/unit/sound.test.ts`, `tests/integration/sound.test.ts`.

### ADR-026 — No output device selector for now

- **Status** Accepted for M4. AUD-015 stays Planned
- **Date** 2026-12-24
- **Context** `AudioContext.setSinkId` exists in Chrome 110 and later and needs a device id.
- **Observation** With a second output device present, `enumerateDevices` in Alloy's pages returned one entry without id or label, before and during capture. The microphone permission was at `prompt`, and `selectAudioOutput` does not exist in Chrome.
- **Decision** Do not ask for microphone access to list speakers. Sound follows the system's default output.
- **Reconsider when** Chrome ships `selectAudioOutput`, or a way to list outputs without the microphone.

### ADR-027 — A processor is proven before use, and given up when it fails

- **Status** Accepted for M4-02, which required it. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-25
- **Context** Chrome plays silence from an AudioWorklet node whose code threw, for as long as the node exists. The captured tab stays silent with it.
- **Options considered** Replace the node in place, route the tab around it, or give the tab back.
- **Decision** Give it back. A failed strip releases its own tab. A failed output releases every tab and is thrown away with its context. Nothing plays past the limiter, and nothing is captured again without the user. A processor has to deliver one block before a tab depends on it. The worker follows what the audio page still holds, not the wording or order of the reports.
- **Rationale** A node that failed once can fail again at once, and replacing it would loop. Chrome's own playback always works.
- **Consequences** The user has to turn volume control on again. The tab says that it was interrupted.
- **Evidence** `tests/browser/reliability.spec.ts` throws real exceptions on the audio thread. `tests/integration/reliability.test.ts` covers repeated, late and overlapping reports.
- **Reconsider when** Failures are seen in real use often enough to justify one automatic retry.

### ADR-028 — Repeats, frames and pictures live in the page agent

- **Status** Accepted for M5. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-26
- **Context** A repeat has to act within milliseconds of a mark. The worker sleeps, and every message wakes it.
- **Options considered** The worker watches the position, a view does while it is open, or the agent does next to the player.
- **Decision** The agent. One timer aims at the end mark and the player's own events correct it. Turns are not reported one by one.
- **Rationale** It works with every view closed and the worker asleep. In the test a part of 0.6 seconds caused one state change in ten seconds. Reporting each turn caused fifteen.
- **Consequences** Marks live as long as the media in that player. They are not kept across a reload.
- **Evidence** `playback.spec.ts` at six speeds, `cost.spec.ts`
- **Reconsider when** Marks should be saved with a bookmark

### ADR-029 — A frame step is proven, or called approximate

**M5.5 amendment.** See [ADR-033](#adr-033--verify-live-targets-before-timestamp-navigation) for the current contract. The original decision follows for context.

- **Status** Accepted for M5. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-26
- **Context** Chrome has no frame command and does not tell the frame rate. Adding 1/30 of a second skips or repeats frames in most files.
- **Options considered** A fixed step, a frame rate learned while playing, or the timestamp Chrome gives for each frame it shows.
- **Decision** The timestamp. Backward is the frame shown just before the present one begins. Forward searches outward, then walks back until the frame before the new one is the one it started from. If Chrome does not say what it shows, the step is a guess and is called one.
- **Rationale** It holds at any frame rate, also an uneven one, and needs no knowledge of the file.
- **Consequences** A step takes a few seeks. The video is paused.
- **Evidence** `playback.spec.ts` reads the frame number from the picture, for 24, 29.97 and uneven frame rates
- **Reconsider when** Chrome offers a frame command

### ADR-030 — The site owns its picture

**M5.5 amendment.** See [ADR-033](#adr-033--verify-live-targets-before-timestamp-navigation) for the current contract. The original decision follows for context.

- **Status** Accepted for M5. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-26
- **Options considered** A style sheet, a wrapper element, the separate `rotate` and `scale` properties, or inline `filter` and `transform`.
- **Decision** Inline `filter` and `transform` on the one video, composed after the site's own computed values. The earlier inline values are put back exactly. If the site writes either property while Alloy holds it, Alloy lets go of both.
- **Rationale** A wrapper breaks layouts and scripts. The separate properties apply before the site's `transform` and would move players that center themselves with it. Two parties rewriting one property would never end.
- **Consequences** A site that restyles its player often ends Alloy's picture often. Chrome's floating window and a bare video in full screen show the original.
- **Evidence** `playback.spec.ts` compares the page and a screenshot before and after
- **Reconsider when** Real sites show that letting go is too eager

### ADR-031 — A bookmark names a page and proves the player

**M5.5 amendment.** See [ADR-033](#adr-033--verify-live-targets-before-timestamp-navigation) for the current contract. The original decision follows for context.

- **Status** Accepted for M5. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-26
- **Context** Tab numbers and element ids do not outlast a session. Media addresses are often temporary and personal. A site alone is far too wide.
- **Decision** Keep the page address without fragment, sign-in, tracking parameters, long or unusual values, and parameters whose names suggest a secret or a person. Keep title, kind, time and length with it. Open only if exactly one player on that page has the same kind, a length within a second, and can reach the time. Refuse otherwise.
- **Rationale** What is dropped can never leak. What it might have told apart, the length check mostly does.
- **Consequences** Two videos of equal length on one page address cannot be told apart if only one is loaded, for example on sites that keep the page in the fragment. A secret inside the path would be kept, so the list shows the address.
- **Evidence** `library.spec.ts`, `tests/unit/playback.test.ts`, `tests/integration/playback.test.ts`
- **Reconsider when** M7 builds the library

### ADR-032 — Chrome floats the video, and a window of Alloy's own holds the controls

- **Status** Accepted for M5. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-26
- **Options considered**

| | Stays on top | Shows the video | Opens from popup and side panel | Can hold Alloy's controls |
| --- | --- | --- | --- | --- |
| Native Picture-in-Picture | Yes | Yes | Yes | No |
| Document Picture-in-Picture | Yes | Only by moving the site's element out of its page | **No.** It froze both pages in Chrome 159 and never opened | Yes |
| Extension window | No | No | Yes | Yes |

- **Decision** Native Picture-in-Picture for the video, an extension window for the controls.
- **Rationale** The video stays in its page with its own playback, protection and sound. Nothing is copied, captured or sent.
- **Consequences** The controls can end up behind other windows, and nothing Alloy can do prevents that. The window's title stays general, because Chrome writes window titles into its history.
- **Evidence** `floating.spec.ts`, and the experiment in [ALLOY-M5](findings/ALLOY-M5.md#floating-players)
- **Reconsider when** PIP-007 is approved, or Chrome lets a side panel open such a window
### ADR-033 — Verify live targets before timestamp navigation

M5.5 keeps Chrome document scoping and page-agent ownership. Exact timestamp navigation uses observed seekable ranges and a live media instance. A newer navigation cancels earlier work pending dispatch within the same tab. Exact navigation allows five seconds for Chrome to confirm a landing because the Wikimedia video took 3.1 to 4.3 seconds from seeking to seeked. The ordinary scrubber keeps its shorter deadline. A durable bookmark can discover candidates but cannot prove identity from a page address and duration. M5.5 retains an exact association only in the worker and otherwise asks for a selection. Bookmark storage version 2 strips credentials, queries and fragments. The review dialog discloses retained paths and titles. This amends ADR-031 without changing its historical record.

ADR-029 now requires the final observed presented frame to match the proven adjacent candidate. ADR-030 restoration also checks both the property's value and priority, and picture application compares the computed effect. ADR-032 remains in effect. Remembered playback applies only to eligible top-level documents on their current origin in ordinary windows. Subframe state cannot authorize automatic application.

### ADR-034 — Separate portable, native and recorded browser suites

Run a headed subset on Windows with an isolated profile and no system-audio capture. Keep the Linux native input and recorded-speaker suite intact. Use a focused WebM suite at the Chrome 116 floor, and run real-site fixtures explicitly outside hosted CI. Maintainer review remains open.

### ADR-035 — The queue lives in the worker's memory

- **Status** Accepted for M6. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-27
- **Context** Several files can be asked for at once. A read is held in memory, up to 64 MiB. Chrome can end the worker at any time.
- **Options considered** Several reads at once. One read at a time with the queue stored on disk or in the session and continued after a restart. One read at a time with the queue in memory.
- **Decision** One read at a time, first asked first read, in memory. Records in the session state describe the line and are never acted on. After a restart, what waited is listed as interrupted. Trying again is a new request by the user.
- **Rationale** A stored queue would start network requests nobody is asking for at that moment, from targets that may since hold something else. Two reads would share one connection and double the memory.
- **Consequences** All checks run when a file is asked for and again at its turn. A long queue needs its tabs open. [ADR-019](#adr-019--save-direct-files-through-chrome-and-check-what-arrives) is unchanged.
- **Evidence** `queue.test.ts`, `downloads.spec.ts`
- **Reconsider when** Files can be larger, or no longer have to be held whole

### ADR-036 — Text is read on demand and kept nowhere

- **Status** Accepted for M6. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-27
- **Context** Tracks can hold hours of text about what someone watches. Views share one state in session storage, and every change of it reaches every view.
- **Options considered** Cues in the shared state, a cache in the worker, or an answer to the view that asks.
- **Decision** Reports carry what a track is called and whether it can be read. Cues travel only as the answer to `text.open` or `text.import`. A file the user opens stays with the page agent while the player holds the same media. An export names the track and a revision of its text, is written in the worker from a new read, and is refused for protected media, players that turned off saving, and Incognito.
- **Rationale** Nothing has to be cleaned up that was never written. The worker decides about export, so no view can get around it.
- **Consequences** Reopening the panel reads again. A track that is off is switched on for a moment to be read, which the page can notice. Alloy never requests a caption file itself.
- **Evidence** `text.test.ts`, `subtitles.spec.ts`, the table in [ALLOY-M6](findings/ALLOY-M6.md#subtitle-feasibility)
- **Reconsider when** M7 links passages to bookmarks and has to keep a quotation

### ADR-037 — Alloy draws its own captions and leaves the site's alone

- **Status** Accepted for M6. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-27
- **Options considered** Write new times into the site's cues. Add a style sheet for `::cue`. Add a track of Alloy's to the player. Or draw captions in an element above the video.
- **Decision** One element of Alloy's own, shown as a popover, with a closed shadow root. The offset is one absolute number, applied when times are used. Native captions can be hidden meanwhile and are put back.
- **Rationale** Changed cues add up, race with the site and outlive Alloy. Styles and tracks added to the page change it for everyone, and a track cannot be shifted without changing its cues. An element can be removed without a trace.
- **Consequences** Captions a site draws itself cannot be hidden by Alloy. Picture-in-Picture shows no Alloy captions. The element has to be raised again after a change to full screen.
- **Evidence** `subtitles.spec.ts`, `lifecycle.spec.ts`
- **Reconsider when** SUB-009 or floating captions are taken up

### ADR-038 — A small parser of Alloy's own for WebVTT and SubRip

- **Status** Accepted for M6. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-27
- **Options considered** A library, Chrome's own parser through a hidden track, or a parser in `core/timedtext.ts`.
- **Decision** Our own, for files the user opens and for everything Alloy writes. Tracks of a page are parsed by Chrome.
- **Rationale** SubRip has no parser in Chrome. Limits, dropped entries and losses have to be known exactly to be told to the user. The formats are small, and one cue model serves all of it.
- **Consequences** Comments, `STYLE` and `REGION` are not kept. What SubRip cannot hold is said before saving. [Table](findings/ALLOY-M6.md#files)
- **Evidence** `timedtext.test.ts`, and Chrome's parser reading Alloy's files in `subtitles.spec.ts`
- **Reconsider when** Other formats are wanted

### ADR-039 — Five separate answers on advanced processing

- **Status** Superseded by [ADR-047](#adr-047--advanced-processing-revisited). DLD-011 was taken up by [ADR-046](#adr-046--the-sound-of-a-file-copied-and-not-converted)
- **Date** 2026-12-27
- **Context** F-SEG asked for a decision on each path, from policy, specifications and measurements.

| Path | Proposal |
| --- | --- |
| [DLD-009 HLS](findings/ALLOY-M6.md#dld-009--unprotected-hls) | Not now. A playlist does not say what the user may keep, and finding one needs access Alloy does not ask for |
| [DLD-010 DASH](findings/ALLOY-M6.md#dld-010--unprotected-dash) | Not now. After HLS, and only with remuxing |
| [DLD-011 Audio-only export](findings/ALLOY-M6.md#dld-011--audio-only-export) | Take up next, copied and not re-encoded, from files ADR-019 already allows |
| [DLD-012 Conversion](findings/ALLOY-M6.md#dld-012--format-conversion) | Not now. With the local player, for the user's own files |
| [DLD-014 Remuxing](findings/ALLOY-M6.md#dld-014--remuxing) | Only as part of DLD-011 |

- **Consequences** No code, dependency or permission was added. All five stay Planned. ADR-019 stays as it is.
- **Evidence** Measurements in [ALLOY-M6](findings/ALLOY-M6.md#advanced-processing)
- **Reconsider when** The maintainers answer the open questions in each decision

### ADR-040 — One slider, and a boost that stops at a loudness

- **Status** Accepted for M6.5 on the owner's request for one slider up to 600%. The limits were chosen by the implementing agent and **need maintainer approval**. Replaces the 100% ceiling of ADR-022
- **Date** 2026-12-27
- **Context** The owner found tab volume useful and missed an obvious way to make quiet videos louder. A plain gain of 6 is 15.6 dB. On a mastered record all of that goes into the limiter, which then works as a distortion effect.
- **Options considered** A plain gain up to 6 before the limiter. A second slider for a boost. A slider in LUFS. Or one slider whose upper part is a most, applied as far as the sound allows.
- **Decision** One number per tab from 0 to 6. Up to 1 it is an ordinary volume. Above 1 it is the most that quiet sound is multiplied by. The gain stops where the sound reaches −11 LUFS over three seconds, 4 dB more for 400 ms and 8 dB more for 100 ms. A compressor at −7 dBFS and 5:1 takes the peaks the gain raised, and the limiter of ADR-022 stays last. The boost never makes a sound quieter than it came in. The left half of the slider is 0 to 100% in single percent, the right half goes on in steps of 5%.
- **Rationale** Quiet material gets the full 15.6 dB. Loud material gets little or none, so nothing jumps out when a loud scene or an advertisement follows. The number stays honest because the view says how much is being added now.
- **Consequences** Two sounds at 300% can gain different amounts. The master level, focus and ducking stay at 100% at most. A new tab still starts at 100% or less. A tab at 100% without a preset runs the same code as before.
- **Limits** Alloy measures the digital signal. It does not know the system volume, the speaker or the ear, and promises no safe listening level.
- **Evidence** `dsp.test.ts`, recordings in `level.spec.ts`, and the [measurements](findings/ALLOY-M6.5.md#sound)
- **Reconsider when** The maintainers prefer another loudness limit, or a listening study is made

**M6.5-02 correction** The boost stage uses the louder channel to cap added gain immediately at −3 dBFS per strip. Input already above that level receives no extra lift. On the M6.5 baseline, a −5.2 dBFS transient following quiet input reached 3.3 times full scale before the final limiter. The limiter still protects the combined digital output. The proposed programme-loudness target remains open for owner review.

### ADR-041 — Presets give back the level they take

- **Status** Accepted for M6.5. Chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-27
- **Context** A tone curve needs headroom, so every profile of M4 made the sound quieter. By our estimate the old Vocal profile made quiet speech harder to understand, not easier.
- **Options considered** Keep curves alone. Add make-up gain without a limit. Or let a preset ask for a lift that goes through the same bounded gain as the slider.
- **Decision** A preset sets tone, compression and a `lift` of up to 18 dB. It leaves balance and mono alone, because those are about the listener. Default, Voice Boost and Bass Boost are in the popup. Balanced, Warm, Night listening and Quiet content are added in the Mixer. Tone profiles of M4 stay available.
- **Consequences** `Processing` gained a field. Remembered sites from earlier versions are read with a lift of 0. Presets are not saved as profiles, which still hold tone only.
- **Evidence** `sound.test.ts`, `level.spec.ts`, and the [comparison](findings/ALLOY-M6.5.md#presets)
- **Reconsider when** People have listened to them on real speakers and headphones

### ADR-042 — The speed control is an element of Alloy's above each video

- **Status** Accepted for M6.5 on the owner's request. Details chosen by the implementing agent, open to maintainer review
- **Date** 2026-12-27
- **Options considered** A control in the page's own player, an element per video in a popover, or a window of Alloy's.
- **Decision** One popover with a closed shadow root per video, from the same code as Alloy's captions. The page agent makes it, and its report cycle removes it when the video, the setting, the permission or the extension goes. It shows `playbackRate` as the player reports it and changes it only through the agent's one rate command. Small previews and silent loops without controls get none. On by default in tabs Alloy may already see. No permission was added.
- **Full screen** Chrome makes everything outside the element in full screen inert. So the control moves into that element for as long as it lasts. If the bare video is in full screen, nothing can be put inside. There, Alloy finds the button under the pointer itself, and typing a speed is not offered.
- **Consequences** A site can see that an element called `alloy-speed` exists, and so that Alloy is there. It cannot read or press it. The setting that turns it off is in Settings. Chrome's own floating window shows the picture alone, without the control.
- **Evidence** `speed.spec.ts`, `lifecycle.spec.ts`
- **Reconsider when** The maintainers want it off until asked for, or Chrome lets pages draw on its floating window

### ADR-043 — Page keys are taken only when they did something

- **Status** Accepted for M6.5 with the keys the owner named. **The default needs maintainer approval**, because it takes letters from pages
- **Date** 2026-12-27
- **Context** S, D, R and V are letters. Sites use them too, and people type them.
- **Options considered** Chrome's own shortcuts, which allow four and no single letters. Keys with a modifier. Or single letters handled in the page with rules.
- **Decision** Single letters on the page: S slower, D faster, R back to 1×, V shows or hides the control. Alloy acts only on an unmodified, trusted key outside text entry if a video is in view and the page has left the event uncancelled. Alloy cancels the browser default only if the speed or the control changed. Every key can be changed, removed or all of them turned off. Two actions cannot share one.
- **Consequences** M6.5-02 moves the page listener to the window's bubbling phase. A site can keep a key by cancelling it or stopping propagation before it reaches Alloy. A key inside a focused speed control stays with that control's video, including in fullscreen. Sites with shortcuts that neither stop propagation nor cancel the event can still share a binding with Alloy, so the keys remain configurable. The letters mean other things inside Alloy's own views, where R repeats and S sets a bookmark.
- **Evidence** `speed.spec.ts`, `speed.test.ts`
- **Reconsider when** Reports name a site whose own keys matter more. Per-site exceptions belong to CFG-002

### ADR-044 — Detected media is a list of what players report, with more formats and versions

- **Status** Accepted for M6.5 on the owner's request. The wider eligibility **needs maintainer approval**, because ADR-019 allowed MP4 and WebM of the loaded file only
- **Date** 2026-12-28
- **Context** The owner wants one place that shows video, audio, streams and subtitles, with formats and versions to choose from.
- **Options considered** Watch the network of every tab, as many download extensions do. Search the page for addresses. Or list what the players on the page tell of.
- **Decision** The third. A resource is there because a `<video>` or `<audio>` element or its text track reported it, or because the page lists a `<source>` in that same player. Categories are Video, Audio, Streaming media and Subtitles. What is not known is shown as not known. A page's own word for a version, such as 720p, is shown as the page's word. Being listed is not being allowed: each resource carries its own answer and reason.
- **Formats** MP4, WebM, QuickTime, Matroska, MP3, M4A, AAC, Ogg, FLAC, WAV and WebM audio. Each needs a declared or served type of its own, a fitting name if there is one, and fitting first bytes. `application/octet-stream` is refused, as before.
- **Versions** Other `<source>` files of the same player on the same origin, under every rule of ADR-019. ADR-019 had left them out.
- **Kept** Same origin as the page, no credentials, no redirects, no signed links, nothing protected, nothing where the site turned saving off, nothing from Incognito.
- **Rationale** Watching the network needs `webRequest` and access to all sites, sees what people do there, and finds addresses without telling whether they may be kept.
- **Consequences** Media from another host than the page is listed and refused. On most large sites that is all of it. See ADR-047 for what could change that.
- **Evidence** `resources.test.ts`, `downloads.test.ts`, `formats.spec.ts`. [Matrix](findings/ALLOY-M6.5.md#formats)
- **Reconsider when** The maintainers answer the open question in ADR-047

M6.5-02 implements the narrow direct-file policy in [ADR-048](#adr-048--cross-origin-direct-files-use-page-cors). Alternate sources remain limited to the page's origin.

### ADR-045 — A file waits on the extension's disk, not in the page's memory

- **Status** Accepted for M6.5. Replaces the 64 MiB Blob of ADR-019. The new limit of 2 GiB is open to maintainer review
- **Date** 2026-12-28
- **Context** The page held the whole file until Chrome had it. That is why the limit was 64 MiB.
- **Options considered** Raise the limit. Build a Blob from many small ones, which moves the memory to the browser process. Write to the page's own private file system, which the site can see. Or send the bytes to the extension and write them to its private file system.
- **Decision** The last. The page agent still reads, with the same request as before. It sends pieces of a megabyte over a port to the hidden page and waits for each to be written. The hidden page checks who is sending, the order, the length and the first bytes. Chrome gets a Blob address made from the file on disk. The file is deleted when the download ends, fails or is cancelled, when a new worker finds nobody waiting for it, and when Chrome starts.
- **Consequences** The hidden page now serves sound and files, so one class decides when it opens and closes. The disk needs room for the file twice for a moment. Chrome's own record shows an address of Alloy's instead of the site's. No new permission: the `offscreen` permission was there.
- **Evidence** [Measurements](findings/ALLOY-M6.5.md#large-files): 1 GB in 37 s with 112 MB more memory at most. `formats.spec.ts` compares hashes and looks for leftovers after cancel, a closed tab and a stopped worker
- **Reconsider when** Someone needs more than 2 GiB, or pausing and resuming

### ADR-046 — The sound of a file, copied and not converted

- **Status** Accepted for M6.5 within what ADR-039 proposed. **Needs maintainer approval** as the first advanced processing in the product
- **Date** 2026-12-28
- **Options considered** ffmpeg.wasm, 34.7 MB under the GPL. mediabunny, 0.77 MB under the MPL. Or a small writer of our own for the one case that needs no conversion.
- **Decision** Our own, `core/mp4.ts`. It reads the index of an MP4 or QuickTime file, writes a new one for the first sound track, and refers to the compressed sound by position. Nothing is decoded. It takes AAC, ALAC and MP3 inside such files. Fragmented files, uncompressed or protected sound and WebM are refused with a reason.
- **Where** A player's file that may be saved whole, and a file the user picks on their own computer. The second involves no site and no permission.
- **Consequences** No dependency. The index is untrusted, so every position is checked against the file.
- **Evidence** `mp4.test.ts` with lying and randomly damaged files. ffmpeg finds the same packets and the same samples on both sides. Chrome decodes both to the same samples in `formats.spec.ts`
- **Reconsider when** WebM or fragmented files are asked for often

### ADR-047 — Advanced processing, revisited

- **Status** Proposed. **Needs maintainer approval**
- **Date** 2026-12-28
- **Context** The owner calls downloading a core priority and asked for ADR-039 to be looked at again.

| Path | Proposal |
| --- | --- |
| DLD-011 Audio-only export | Done for MP4 and QuickTime, [ADR-046](#adr-046--the-sound-of-a-file-copied-and-not-converted) |
| DLD-014 Remuxing | Only what DLD-011 needs. A general remuxer has no use of its own while Chrome plays all formats Alloy saves |
| DLD-009 HLS | Not in the product. Technically possible for unprotected streams, as the lab showed. What is missing is a way to know that the user may keep one |
| DLD-010 DASH | The same, and it needs picture and sound joined |
| DLD-012 Conversion | Not in the product. 34.7 MB and the GPL, or WebCodecs with different results on each system |

- **An authorization model that could work** A stream may be saved if the user supplies the address of its playlist themselves, the playlist and all segments answer without credentials, on one origin, with a permissive CORS answer, without keys, and with an end. Alloy would never look for playlists on pages. This needs a policy review before any code.
- **Files from another host** The same question in its simplest form. Many sites play plain files from a media host of their own. If that host answers `Access-Control-Allow-Origin: *`, any page may read the file without credentials, and so could Alloy without new permissions. That would help more people than HLS. It widens ADR-019, so it is not in this build.
- **Reconsider when** The maintainers decide on either

### ADR-048 — Cross-origin direct files use page CORS

- **Status** Implemented within the authorized M6.5-02 assignment. Owner acceptance pending.
- **Context** A player can load a direct file from a separate media host, while a page script can only read it when the host permits CORS. Permission to read is distinct from permission to keep media.
- **Decision** Offer only the loaded, unprotected direct file when the player declares anonymous CORS and the URL has no credentials, query or fragment. The user initiates Save and must have permission to keep the file. Refuse a site download opt-out. The isolated agent fetches in page CORS mode with credentials and referrer omitted, declines redirects, and requires the existing content and staging checks. A failed read stays failed.
- **Alternatives** Privileged extension fetch would bypass page CORS and require new host access. Browser download handoff of the network URL could attach credentials or follow redirects. Keep the page-origin fetch and local Blob handoff.
- **Consequences** The media host sees the page origin needed for CORS. Cross-origin alternates stay excluded. Content-Encoding may be hidden, so progress shows bytes received with no asserted total for cross-origin files. No manifest permissions changed.
- **References** [Chrome extension network requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) · [MDN CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
