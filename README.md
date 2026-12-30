<div align="center">
  <img src="apps/mobile/assets/images/icon.png" alt="Raven Logo" width="88" height="88" />
  <h1>Raven</h1>
  <p><strong>Offline AI that picks the right model for your phone.</strong></p>
  <p>
    Android-first local LLM client powered by <code>llama.cpp</code> (<code>llama.rn</code>) with silent hardware profiling, persistent SQLite memory, document &amp; image chat, and optional BYOK cloud models.
  </p>
  <p>
    <a href="https://github.com/Pranay-icetruckdev/Raven/releases/tag/v3.0.0"><strong>Download v3.0.0 APK</strong></a>
    &nbsp;•&nbsp;
    <a href="#screenshots">Screenshots</a>
    &nbsp;•&nbsp;
    <a href="#features">Features</a>
    &nbsp;•&nbsp;
    <a href="#setup--local-development">Setup Guide</a>
    &nbsp;•&nbsp;
    <a href="#architecture">Architecture</a>
  </p>
</div>

---

## Overview

Phones kill heavy processes aggressively, and small 1B–3B quantized models decode at single-digit to low-teens tokens/sec on CPU. Instead of guessing hardware specs or hiding speed behind vague labels, Raven:

1. **Silently profiles your phone** (`RAM`, free storage, ABI, Android API, Vulkan support, and SoC model) and filters models against a conservative memory ceiling.
2. **Downloads verified GGUF weights in one tap** from pinned Hugging Face commits with Range-based resume and streamed SHA-256 verification.
3. **Benchmarks on your actual device** for 20 seconds right after install so recommendations reflect real measured speed and thermals.
4. **Keeps conversations useful** with persistent SQLite history, editable pinned memory, rolling summaries, and document retrieval.
5. **Stays offline by default** with no account required—and lets you opt into your own Gemini or Groq API keys per thread with explicit `On device` or `Cloud (provider)` badges.

---

## Screenshots

Captured from `raven_v3.apk` (`v0.3.0`) running on a physical Android phone:

<table>
  <tr>
    <td align="center" width="20%">
      <img src="docs/screenshots/screen-home.png" alt="Raven Chat Home" width="180" /><br />
      <sub><strong>Home &amp; Think Toggle</strong></sub>
    </td>
    <td align="center" width="20%">
      <img src="docs/screenshots/screen-chat.png" alt="On-Device Streaming Chat" width="180" /><br />
      <sub><strong>On-Device Chat</strong></sub>
    </td>
    <td align="center" width="20%">
      <img src="docs/screenshots/screen-models.png" alt="Models, Catalog and Benchmark" width="180" /><br />
      <sub><strong>Models &amp; 20s Bench</strong></sub>
    </td>
    <td align="center" width="20%">
      <img src="docs/screenshots/screen-context.png" alt="Context Budget and Pinned Memory" width="180" /><br />
      <sub><strong>Context &amp; Memory</strong></sub>
    </td>
    <td align="center" width="20%">
      <img src="docs/screenshots/screen-cloud.png" alt="Optional BYOK Cloud Settings" width="180" /><br />
      <sub><strong>Hybrid Cloud (BYOK)</strong></sub>
    </td>
  </tr>
</table>

---

## Features

### Device-Aware Local Inference
- **Silent Hardware Profiling**: Reads `ActivityManager.MemoryInfo`, free internal storage, CPU cores, ABI, Android API level, Vulkan availability, `Build.SOC_MODEL`, and thermal/battery saver state.
- **Conservative Memory Budget**: Computes `budget = min(0.45 × totalRAM, 0.80 × availRAM)` (scaled by `0.88` on Android low-RAM devices) and checks `fileSize + nCtx × kvBytesPerToken + 380 MB overhead + mmprojSize` before recommending or loading weights.
- **On-Device Engine (`llama.rn`)**: Token-by-token streaming, instant Stop Generation, optional `q8_0` KV-cache quantization, custom `.gguf` file import, and a built-in 20-second benchmark loop.
- **Think Mode**: Toggle `Think: On / Off` in the composer to separate `<think>` / `<thought>` reasoning into a collapsible panel with elapsed time (allocates up to 40% of `maxOutputTokens`).

### Curated Catalog & Resumable Downloads
- **14 Pinned GGUF Models**: Includes `Qwen3.5 0.8B Vision`, `Qwen 2.5` (0.5B / 1.5B / Coder 1.5B & 3B), `Llama 3.2` (1B / 3B), `SmolLM2 1.7B`, `Phi-4 Mini 3.8B`, `SmolVLM` (500M / 2.2B), `Qwen2-VL 2B`, `Qwen2.5-VL 3B`, and `Gemma 3 4B IT`. *(Note: `Qwen 2.5 Coder 3B` and `Qwen2.5-VL 3B` use the non-commercial Qwen Research License.)*
- **Resilient Pipeline**: Pre-flight checks (`1.2×` free storage headroom, `>200 MB` cellular warning, battery saver notice, license acceptance), Range-resumable `.gguf.part` downloads, streamed SHA-256 verification, and atomic install.

### Context & Memory
- **Persistent SQLite Storage**: Chats, messages, summaries, pinned facts, file chunks, and benchmarks stored locally in `raven.db` (WAL mode).
- **KV-Prefix Caching**: Keeps system prompt and pinned memory byte-identical at the start of the prompt and snapshots KV-prefix state to speed up reopening long local threads.
- **Rolling Summaries & Live Meter**: Compresses older turns as the window fills while keeping original turns viewable, paired with a per-layer token breakdown meter.

### Files & Images
- **Document Chat**: Attach **PDF** (text-layer, up to **80 pages**), **DOCX**, **Markdown (`.md`)**, **TXT / LOG / JSON**, and **CSV** files up to **10 MB**; parsed, chunked, and indexed locally.
- **Images & On-Device OCR**: Attach or capture photos (auto-resized to max `1024px` JPEG, `<= 512 KB`). Vision models (`mmproj` or cloud multimodal) inspect images directly; text-only models automatically extract text via the native **Google ML Kit OCR** module (`RavenOcrModule`).

### Optional Hybrid Cloud (BYOK)
- **Offline by Default**: Guest mode requires no account and keeps everything on-device.
- **Bring Your Own Key**: Switch any chat to **Google Gemini** (Free Tier models) or **Groq** (`Llama`, `GPT-OSS`, `Qwen`) using keys stored encrypted in Android Keystore (`expo-secure-store`).
- **Clear Provenance**: Every message displays an `On device` or `Cloud (provider)` badge.

---

## Measured Real-Device Speed

Measured using Raven's built-in 20-second on-device CPU benchmark:

| Phone Class | RAM | Model | Speed |
| :--- | :--- | :--- | :--- |
| Entry-level Android | 4 GB | Qwen 2.5 1.5B (`Q4_K_M`) | **6–7 tok/s** |
| Mid-range Android | 8 GB | Qwen 2.5 Coder 1.5B (`Q4_K_M`) | **8–9 tok/s** |

---

## Download Prebuilt APK

Grab the latest signed release APK from **[GitHub Releases](https://github.com/Pranay-icetruckdev/Raven/releases/tag/v3.0.0)**:

| Version | File | Size | Min Android | SHA-256 |
| :--- | :--- | :--- | :--- | :--- |
| **v3.0.0** | `raven_v3.apk` | 184.7 MB | Android 7.0+ (API 24+) | `0F59337C92580B32D50550EA41999445DE8B172D6A46D237305DCA017291FA2B` |
| **v1.0.0** | `raven_v1.apk` | 146.8 MB | Android 7.0+ (API 24+) | `1DBC918B55793061473C3A3A87F45E2300DE3CD19ADB34ED36DD753B31442DDA` |

Verify checksum locally:
```bash
sha256sum raven_v3.apk
# Windows PowerShell / CMD:
certutil -hashfile raven_v3.apk SHA256
```

---

## Architecture

```text
Raven/
├── apps/mobile              # Expo Router + React Native app (com.pranay.raven)
├── packages/
│   ├── contracts            # Shared strict TypeScript interfaces & mocks
│   ├── engine-local         # llama.rn wrapper, ThinkStreamParser & 20s benchmark
│   ├── engine-remote        # Gemini & Groq HTTP streaming BYOK engines
│   ├── catalog              # Curated 14-model GGUF manifest & schema validator
│   ├── downloads            # Range-resumable download manager + SHA-256 verify
│   ├── device               # DeviceProfile + custom Android native module
│   ├── recommender          # Memory budget math & Best Fit / Faster / Smarter ranking
│   ├── context              # Prompt assembler, rolling summariser & KV session cache
│   ├── files                # PDF / DOCX / MD / TXT / CSV parser & chunker
│   ├── mcp                  # Remote Streamable HTTP MCP client (upcoming)
│   └── native-tools         # Offline on-device ToolProviders (upcoming)
├── backend                  # Planned Supabase migrations & edge functions
├── docs                     # Architecture docs, ADRs, briefs & screenshots
└── releases                 # Local release APK staging (gitignored)
```

---

## Setup & Local Development

> **Important:** Raven requires **Expo Development Builds** (`expo prebuild`) and will **not** run inside Expo Go because `llama.rn`, `RavenOcrModule`, and the custom device telemetry module compile native C++/Kotlin Android code.

### Prerequisites

- **Node.js** `22+`
- **pnpm** `12.29.0` (`corepack enable` or `npm i -g pnpm@12.29.0`)
- **JDK 17** (Temurin / OpenJDK 17)
- **Android Studio / Android SDK** (with Android SDK Platform, Build-Tools, NDK, and CMake installed, plus `ANDROID_HOME` set)
- A physical Android device (`arm64-v8a` recommended) with USB Debugging enabled, or an Android Emulator

### 1. Clone & Install

```bash
git clone https://github.com/Pranay-icetruckdev/Raven.git
cd Raven
pnpm install
```

*(On Windows, `withShortCxxPath` and `nodeLinker=hoisted` are preconfigured so CMake/Ninja paths stay under the 260-character limit.)*

### 2. Generate Native Android Project & Run

```bash
pnpm prebuild:android
pnpm android
```

Or build a standalone Android APK directly with Gradle:

```bash
# Debug APK
cd apps/mobile/android
./gradlew assembleDebug --no-daemon

# Release APK
./gradlew assembleRelease --no-daemon
```

The release APK is output to `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`.

### 3. Start Metro Dev Server Only

```bash
pnpm mobile
```

### 4. Lint, Typecheck & Tests

Run all workspace checks from the repository root:

```bash
pnpm lint
pnpm typecheck
pnpm test
```

---

## Roadmap (Next)

- **MCP Connectors & On-Device Tools**: Remote Streamable HTTP MCP servers with OAuth, write-action confirmation sheets, and offline native tools (notes, file search, calculator, clipboard, calendar read).
- **Hardening & Google Play Release**: Multi-device thermal and battery matrix verification across 4 GB to 12 GB+ phones and Play Store launch preparation.

---

## License & Author

Created by **Pranay** • Licensed under the [MIT License](LICENSE).
