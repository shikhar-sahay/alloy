# Alloy

**Media, unified.**

Alloy is a planned all-in-one media toolkit for Google Chrome. It brings cross-tab playback, audio mixing and equalization, video controls, Picture-in-Picture, authorized downloads, subtitles, and media automation into one workspace.

The toolbar popup is for everyday controls. The side panel is for longer tasks such as mixing tabs, working with transcripts, and managing playback profiles. Advanced controls appear as needed, and each surface shows which actions are available for the current source.

## Development status

[M0-01](docs/STATUS.md) established the product specification and project governance. Extension implementation has not begun. There is no installable extension, build setup, or application test suite.

Google Chrome and Manifest V3 are the initial platform and extension model. The provisional stack is strict TypeScript, React, Vite, Chrome Extension and web-platform APIs, Vitest, and Playwright or another browser-testing approach. The audio runtime and other browser-dependent choices will be evaluated in technical discovery.

The [roadmap](docs/ROADMAP.md) proceeds from discovery and engineering foundation to core media controls, advanced audio and playback, downloads and text tracks, personalization, refinement, and distribution.

## Project documentation

| Topic | Reference |
| --- | --- |
| Product, feature catalogue, and interface | [Product specification](docs/PRODUCT.md) · [Features](docs/FEATURES.md) · [Design](docs/DESIGN.md) |
| Engineering and technical discovery | [Architecture](docs/ARCHITECTURE.md) · [Decision records](docs/DECISIONS.md) · [Feasibility](docs/FEASIBILITY.md) · [Testing](docs/TESTING.md) |
| Milestones and handoff | [Roadmap](docs/ROADMAP.md) · [Current status](docs/STATUS.md) |
| Contributing | [Collaboration workflow](CONTRIBUTING.md) · [Agent instructions](AGENTS.md) · [Claude Code entry point](CLAUDE.md) |
| Privacy and security | [Privacy specification](docs/PRIVACY.md) · [Security and reporting](SECURITY.md) |

Alloy is local-first, with no telemetry by default. Sensitive actions such as audio capture require explicit user intent. Download and export workflows cover authorized, accessible media and tracks.
