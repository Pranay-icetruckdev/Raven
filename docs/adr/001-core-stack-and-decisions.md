# ADR-001: Core Stack & Pre-M0 Decisions

- **Status:** Accepted
- **Date:** 2026-12-11
- **Owner:** Human Owner + Orchestrator (A0)

## Context
Before scaffolding the Raven monorepo (Milestone M0), Section 14 of the build documentation required resolving six foundational decisions.

## Decisions
1. **Auth & Backend:** **Supabase** (Auth, Postgres, Storage, Edge Functions). Offline core remains guest-first with zero login required.
2. **Navigation:** **Expo Router** inside `/apps/mobile` (Expo development builds via `expo prebuild`, not Expo Go).
3. **Starting GGUF Catalog:** **6–10 curated ungated entries** spanning 4 GB (`~1B` Q4, `nCtx: 2048`) to 8+ GB (`3B–4B` Q4, `nCtx: 4096–8192`) RAM tiers, pinned to Hugging Face commit hashes with `kvBytesPerToken` and SHA-256 checksums.
4. **Online Phase 1 Provider (BYOK):**
   - **Google Gemini API (Free Tier models):** `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`. UI must clearly disclose Google's free-tier data/product-improvement terms in the BYOK consent/badge UI.
   - **Groq API (Free Tier, OpenAI-compatible):** Default presets (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`, `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`) plus live refresh via `GET /openai/v1/models`, respecting free-tier 8,000 TPM limits.
5. **Android Package ID & License:** `com.pranay.raven` under the **MIT License**.
6. **Primary Test Device:** 4 GB RAM Android handset (`arm64-v8a` verification target), supplemented by unit/mock coverage for 6 GB, 8 GB, and 12 GB+ tiers during M0–M7 and multi-tier hardware verification in M8.

## Consequences
- All workspace packages target TypeScript strict mode (`tsconfig.base.json`).
- Remote inference (`@raven/engine-remote`) supports both Gemini's streaming API and Groq's OpenAI-compatible SSE streaming behind the unified `ChatEngine` contract.
- Memory budgeting starts conservatively (`min(0.45 * totalRam, 0.80 * availRamAtLaunch)`) and treats the 4 GB tier as a first-class baseline.
