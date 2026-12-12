# Changelog

All notable changes to Raven will be documented in this file.

## [Unreleased] - M1 Local Chat MVP
- Implemented `@raven/engine-local` (`LocalEngine`, `createLlamaRnAdapter`) wrapping `llama.rn@0.13.0` (`initLlama`, streaming `completion()`, `stopCompletion()`, `tokenize()`, `embed()`, `saveSession`/`loadSession`, `bench()`, pre-load RAM guard, and `q8_0` KV-cache options) with Jest unit tests.
- Added M1 starter GGUF flow (`Qwen2.5-0.5B-Instruct-Q4_K_M.gguf`) and local `.gguf` file picker in `@raven/mobile`, wired to `LocalEngine` with live tokens/sec readout and graceful mock fallback.
- Added `withShortCxxPath` Expo config plugin and hoisted `pnpm` layout (`nodeLinker: hoisted`) to resolve Windows 260-char CMake/Ninja path limits during Gradle builds and Android Studio sync.

## [0.1.0] - M0 Foundation
- Initialized `pnpm` monorepo workspace (`apps/mobile`, `packages/*`, `backend`, `docs`).
- Added `CLAUDE.md` conventions, ADRs, and initial agent briefs (`A1`, `A2`, `A3`, `A4`, `A7`).
- Defined and froze `/packages/contracts` interfaces, types, and deterministic in-memory mocks with Jest tests.
- Scaffolded `/apps/mobile` with Expo Router and Android package ID `com.pranay.raven`.
- Added GitHub Actions CI workflow (`.github/workflows/ci.yml`).
