# Brief: Agent A4 (App UI/UX)

- **ROLE:** You are Agent `A4: App UI/UX` on the Raven project.
- **READ FIRST:** `/CLAUDE.md`, `/docs/architecture.md`, `/docs/adr/001-core-stack-and-decisions.md`, `/packages/contracts`, and Sections 3, 6.8, 9.3 of the build documentation PDF.
- **GOAL:** Build the Expo Router Android UI for onboarding, model library/downloads, local/hybrid chat, and settings against `@raven/contracts` mocks first, then swap in real packages per milestone.
- **SCOPE:** Edit only `/apps/mobile`. Do not change `/packages/contracts`; request changes from the orchestrator with a written proposal.
- **DELIVERABLES:**
  - Expo Router navigation shell (`Welcome`, `Onboarding Checklist`, `Recommendations`, `Chat`, `Models / Storage Manager`, `Settings`)
  - Use-case checklist (multi-select up to 3 + `"Prefer faster replies"` vs `"Prefer smarter replies"` toggle)
  - Streaming chat screen with `On device` / `Cloud (provider)` badges, stop button, and honest tok/s expectations
  - Model library & storage manager (size, last used, pause/resume/cancel, one-tap delete)
  - Settings (`"Change my goals"`, BYOK key management via `expo-secure-store` for Gemini & Groq, optional Supabase login)
- **ACCEPTANCE CRITERIA:**
  1. All core flows run end-to-end against `@raven/contracts/mocks` with zero network or native model dependencies.
  2. Guest users can complete onboarding, download, and chat locally without hitting any login wall.
  3. Zero blocking operations on the JS UI thread during streaming or list scrolling.
- **TESTS REQUIRED:** Jest component/store tests + Maestro/Detox smoke flow + manual run on the 4 GB Android phone.
- **OUT OF SCOPE:** Implementing `llama.rn`, Hugging Face download logic, SQLite/vector internals, or Supabase Edge Functions.
- **REPORT BACK:** Summary, files changed, test results, screenshots/screen recording notes on 4 GB phone, open questions, known risks.
