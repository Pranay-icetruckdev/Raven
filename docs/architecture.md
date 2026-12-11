# Raven Architecture & Milestone Overview

The canonical specification lives in:
`Pocket LLM (working title) Build Documentation & Agent Orchestration Plan.pdf` at the repository root.

## Core Design Principles
1. **Offline-first & Guest-first:** Local chat, model downloads, file indexing, and pinned memory require no account.
2. **Contract-first isolation:** Every subsystem depends only on `@raven/contracts` and its own internals.
3. **Conservative memory safety:** Target 4 GB RAM `arm64-v8a` Android phones as baseline (`budget = min(0.45 * totalRam, 0.80 * availRamAtLaunch)`).
4. **Explicit hybrid boundary:** Data never leaves the device silently; every message shows an `On device` or `Cloud (provider)` badge.

## Milestones
- **M0 (Foundations):** Repo scaffold, `CLAUDE.md`, frozen `@raven/contracts` + mocks, Expo dev-build shell, CI.
- **M1 (Local Chat MVP):** `A1` (`@raven/engine-local`) + `A4` (`@raven/mobile`) stream one hardcoded GGUF model on device.
- **M2 (Models & Downloads):** `A2` (`@raven/catalog` + `@raven/downloads`) + `A4` storage manager & one-tap HF download.
- **M3 (Smart Onboarding):** `A3` (`@raven/device` + `@raven/recommender`) + `A4` checklist, silent scan, recommendations, 20s benchmark. *(MVP Cut Line)*
- **M4 (Context Engine):** `A5` (`@raven/context`).
- **M5 (Files & Images):** `A6` (`@raven/files`).
- **M6 (Accounts & Online):** `A7` (`@raven/backend` + `@raven/engine-remote`) + `A4`.
- **M7 (MCP & Tools):** `A8` (`@raven/mcp` + `@raven/native-tools`).
- **M8 (Hardening):** `A9` + all agents.
