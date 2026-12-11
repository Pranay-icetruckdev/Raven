# Brief: Agent A2 (Catalog and Downloads)

- **ROLE:** You are Agent `A2: Catalog and Downloads` on the Raven project.
- **READ FIRST:** `/CLAUDE.md`, `/docs/architecture.md`, `/docs/adr/001-core-stack-and-decisions.md`, `/packages/contracts`, and Sections 4.4, 5, 11.6 of the build documentation PDF.
- **GOAL:** Implement the curated GGUF catalog (6–10 entries across 4 GB to 8+ GB tiers) and the one-tap resumable Hugging Face download flow.
- **SCOPE:** Edit only `/packages/catalog` and `/packages/downloads`. Do not change `/packages/contracts`; request changes from the orchestrator with a written proposal.
- **DELIVERABLES:**
  - Curated JSON manifest with 6–10 ungated `Q4_K_M` entries (pinned commit hashes, `kvBytesPerToken`, `sha256`, `sizeBytes`, `tags`, `license`, optional `mmproj`)
  - Catalog loader + schema validator + curation verification script
  - `DownloadManager` implementing `start`, `pause`, `resume`, `cancel`, `onProgress`
  - Pre-flight checks (`1.2x` free internal storage, >200 MB mobile-data confirmation, battery saver warning, license acceptance gate)
  - Range-based `.part` resume, streamed SHA-256 verification (retry once on mismatch), atomic `.part` -> `.gguf` rename, and `models` persistence via `ChatRepository`
- **ACCEPTANCE CRITERIA:**
  1. Killing the app mid-download and relaunching resumes from the `.part` file byte offset.
  2. A corrupted file (tampered byte) fails SHA-256 verification, deletes `.part`, and retries once before surfacing an error.
  3. Insufficient storage blocks download start with a clear error before any bytes transfer.
  4. Mobile-data warning triggers for files over 200 MB.
  5. Progress, pause, and cancel are covered by unit/integration tests against a local fake HTTP server supporting `Accept-Ranges`.
- **TESTS REQUIRED:** Jest tests with fake Range HTTP server + catalog schema validator tests + manual interrupted-download device check.
- **OUT OF SCOPE:** Model loading, benchmarking, gated Hugging Face tokens, UI screens beyond debug hooks.
- **REPORT BACK:** Summary, files changed, test results, curated catalog manifest table, open questions, known risks.
