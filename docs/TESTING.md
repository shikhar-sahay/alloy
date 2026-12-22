# Testing strategy

The repository contains documentation and one bounded experiment. M2 will establish the product's build and test commands.

## Experiment commands

Run these in `experiments/mv3-media-spike`. The [README](../experiments/mv3-media-spike/README.md) lists requirements and manual steps.

| Command | Covers | Does not show |
| --- | --- | --- |
| `npm run check` | Strict types, state machine, message validation, classification, manifest | Any browser behavior |
| `npm run browser` | Real Chrome on Linux with measured audio output | Real speakers, Windows, macOS, real sites |

Lessons for later harnesses:

- Measure what the output device receives. A `processing` state does not prove that anything is audible.
- Never attach a debugger to the service worker during idle tests. Playwright does so automatically.
- Do not start Chrome with autoplay or capture bypass flags. Send real input for anything that needs activation.
- Test restoration with several sessions. With one, closing the audio document hides a missing track stop.
- Break the behavior on purpose once and confirm the check fails.

## Validation throughout development

| When | What to run |
| --- | --- |
| Before editing | Select the applicable checks from the assigned milestone and record the baseline, including any existing failures. For docs, check scope, links and references, and Git whitespace. |
| Before each checkpoint commit | Run targeted checks for the changed workflow and its contracts. Use applicable type checking, linting, unit, integration, browser, build, manual acceptance, regression, and documentation checks. Investigate failures before committing. |
| Before milestone completion | Run the full applicable set, including relevant regressions and acceptance scenarios. For documentation milestones, verify inventory, links, references, assets, agreement with project state, and the final diff. |

For regressions, record the reproduction and expected behavior, then add the smallest durable check at the layer that could catch the defect. Re-run affected flows after integration or conflict resolution.

## Test layers

| Layer | Intended coverage |
| --- | --- |
| Unit | Capability decisions, message validation, profile migration, subtitle parsing, audio parameter limits, and automation transitions. Vitest is a candidate. |
| Integration | Message contracts, storage, partial command failures, lifecycle events, serialized capture start/stop, and reconciliation. Use deterministic browser API substitutes for boundary tests and actual Chrome for behavior claims. |
| Browser | Explore Playwright or a suitable alternative. Use clean extension profiles and local HTML5 media fixtures with known durations, tones, levels, seekable and live-like inputs, text tracks, multiple players, and multiple frame origins. Exercise normal popup, side-panel, shortcut, and content-script entry points. |
| Manual acceptance | Confirm actual user activation, browser permission prompts, native tab mute, audio routing, native and floating windows, keyboard and screen-reader experience, and restoration using normal Chrome UI. |
| Compatibility | Use local fixtures for deterministic regression coverage. Evaluate representative real sites only for authorized actions. Record browser/site conditions, supported actions, expectations, exclusions, and the date of observation. |

## Required scenarios

- Permission grants, denied or dismissed requests, revocations, restricted pages, and the resulting UI.
- Multiple tabs, frames, media elements, and captures. Test tab closure, source replacement, navigation, and partial group-command success.
- Service-worker idle termination and wake, popup dismissal, offscreen document startup and shutdown, capture interruption, recovery, and ordinary audio restoration. Avoid an attached worker debugger during idle observations.
- Invalid state, unavailable APIs, input errors, stale targets, and retries. Confirm rejected or duplicate commands cannot leave incorrect controls or persistent resources.
- Defensive checks for malformed messages, mismatched sender/target, untrusted metadata and parser inputs, unsafe URL schemes, permission scope, credential leakage, packaged code, and deletion.
- Keyboard order, focus recovery, shortcut conflicts, screen-reader labels and state announcements, contrast, zoom, and reduced motion.
- Measure CPU, memory, audio latency, discontinuities, and clipping under single/multiple source load and after teardown. Record hardware, baseline, measurement method, and the agreed budget before making performance claims.
- Add targeted regression coverage for reproducible defects and previously demonstrated critical flows.

## Completion evidence

For a feature, cite the feature ID, commit, exact commands or manual steps, Chrome version, OS, permissions, inputs, expected and observed results, and limitations. Demonstrate the user-facing acceptance criteria through normal entry points, plus relevant errors and lifecycle transitions. Record compatibility only within the configurations observed. Document failures and skips. A passing unit test, documentation claim, or API reference alone cannot establish a browser behavior.

For a milestone, link the deliverables and check each acceptance and exit criterion in the [roadmap](ROADMAP.md). Identify blocked claims, deferred scope and related decision records. Use sanitized logs or measurements where helpful and update [status](STATUS.md) after validation.
