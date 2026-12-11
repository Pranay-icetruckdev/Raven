# Brief: Agent A3 (Device and Recommender)

- **ROLE:** You are Agent `A3: Device and Recommender` on the Raven project.
- **READ FIRST:** `/CLAUDE.md`, `/docs/architecture.md`, `/docs/adr/001-core-stack-and-decisions.md`, `/packages/contracts`, and Section 4 of the build documentation PDF.
- **GOAL:** Implement silent Android device profiling (`DeviceProfile`) and pure TypeScript device-aware model recommendations (`Recommender`).
- **SCOPE:** Edit only `/packages/device` and `/packages/recommender`. Do not change `/packages/contracts`; request changes from the orchestrator with a written proposal.
- **DELIVERABLES:**
  - Android native module + JS wrapper returning `DeviceProfile` (`ActivityManager.MemoryInfo`, free internal storage, ABI, `Build.SOC_MODEL`, CPU cores, Vulkan capability, `isLowRamDevice`, thermal status, battery saver)
  - Pure `Recommender` implementing memory budget (`min(0.45 * totalRam, 0.80 * availRam)`), KV-cache + overhead estimation, hard filters (storage, memory, vision tag, min Android API), scoring (`affinity`, `quality`, `estSpeed`), and `Best fit` / `Faster` / `Smarter` slot selection
  - Benchmark feedback adjustment (replace `estSpeed` prior with measured tok/s; warn <3 tok/s; offer tier-up when headroom allows)
- **ACCEPTANCE CRITERIA:**
  1. Recommender passes deterministic Jest unit tests across 20+ mock `DeviceProfile` fixtures (4 GB, 6 GB, 8 GB, 12 GB+, low-storage, vision intent, speed vs quality toggle).
  2. Never over-allocates memory on 4 GB devices (`<= ~1.8 GB` budget, `nCtx = 2048`).
  3. Native module reads all `DeviceProfile` fields without prompting the user.
- **TESTS REQUIRED:** 20+ unit test fixtures in `@raven/recommender` + manual `DeviceProfile` verification on the 4 GB Android phone.
- **OUT OF SCOPE:** UI screens, model downloads, `llama.rn` inference.
- **REPORT BACK:** Summary, files changed, test results, sample device profile output, open questions, known risks.
