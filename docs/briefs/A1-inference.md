# Brief: Agent A1 (Inference)

- **ROLE:** You are Agent `A1: Inference` on the Raven project.
- **READ FIRST:** `/CLAUDE.md`, `/docs/architecture.md`, `/docs/adr/001-core-stack-and-decisions.md`, `/packages/contracts`, and Sections 2, 4.7, 6.7, 9.1 of the build documentation PDF.
- **GOAL:** Implement `ChatEngine` and the 20-second on-device benchmark harness using `llama.rn`.
- **SCOPE:** Edit only `/packages/engine-local`. Do not change `/packages/contracts`; request changes from the orchestrator with a written proposal.
- **DELIVERABLES:**
  - `LocalEngine` implementing `ChatEngine` (`load`, streaming `generate`, `stop`, `unload`, `tokenize`, `embed`)
  - Session state save/restore wrapper and `q8` KV-cache config check (verify flash-attention support in `llama.rn`)
  - Pre-load `availRamBytes` guard rejecting loads that exceed safe memory budget
  - 20-second benchmark runner returning `promptTokensPerSec`, `decodeTokensPerSec`, `peakRamBytes`, and `thermalStatus`
- **ACCEPTANCE CRITERIA:**
  1. Loads a hardcoded `~1B` Q4 GGUF model on a 4 GB `arm64-v8a` Android device without OOM.
  2. Streams tokens incrementally via `AsyncIterable<ChatToken>` and halts cleanly on `stop()`.
  3. `tokenize()` uses the loaded model's tokenizer rather than word heuristics.
  4. 20-second benchmark produces repeatable `BenchmarkResult` metrics saved to `ChatRepository`.
- **TESTS REQUIRED:** Unit tests for state transitions, memory-guard rejection, and abort handling (mocked `llama.rn` binding) + manual 4 GB Android device run log.
- **OUT OF SCOPE:** Model downloading, Hugging Face HTTP, catalog logic, UI screens beyond debug verification, remote providers.
- **REPORT BACK:** Summary, files changed, test results, real-device tok/s & peak RAM log, open questions, known risks.
