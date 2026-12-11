# Brief: Agent A7 (Backend and Online)

- **ROLE:** You are Agent `A7: Backend and Online` on the Raven project.
- **READ FIRST:** `/CLAUDE.md`, `/docs/architecture.md`, `/docs/adr/001-core-stack-and-decisions.md`, `/packages/contracts`, and Sections 3, 9, 10.3 of the build documentation PDF.
- **GOAL:** Implement Supabase auth/sync schema and `RemoteEngine` (Phase 1 BYOK for Gemini Free Tier and Groq Free Tier).
- **SCOPE:** Edit only `/backend` and `/packages/engine-remote`. Do not change `/packages/contracts`; request changes from the orchestrator with a written proposal.
- **DELIVERABLES:**
  - Supabase SQL migrations for `profiles`, `chat_backups`, `settings_sync`, `mcp_servers` (with strict RLS policies per user)
  - `RemoteEngine` implementing `ChatEngine` with SSE streaming for:
    - **Google Gemini API** (`gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`)
    - **Groq OpenAI-compatible API** (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`, `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, plus `/openai/v1/models` live refresh and 429 `retry-after` handling)
  - Token-estimation / budget guard respecting Groq's free-tier 8,000 TPM cap and surfacing provider privacy metadata
- **ACCEPTANCE CRITERIA:**
  1. Streams responses over SSE (`expo/fetch` / `react-native-sse` compatible) and cancels cleanly via `stop()`.
  2. Never embeds or logs API keys; keys are supplied at runtime from `expo-secure-store`.
  3. RLS policies prevent cross-user reads/writes on all Supabase tables.
  4. Offline state triggers graceful fallback signal so UI switches back to local mode.
- **TESTS REQUIRED:** Jest unit tests with mocked SSE streams & 429 rate-limit responses + Supabase migration/RLS verification.
- **OUT OF SCOPE:** Managed credit proxy billing (Phase 2), UI screens, local inference, MCP execution.
- **REPORT BACK:** Summary, files changed, test results, open questions, known risks.
