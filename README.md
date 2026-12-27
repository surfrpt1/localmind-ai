# LocalMind AI

**Privacy-first, cross-platform local GGUF LLM application for iOS, iPadOS, and Android.**

LocalMind AI runs quantized GGUF language models directly on mobile and tablet hardware using `llama.cpp` via `llama.rn` (`0.13.1`, JSI) on React Native New Architecture (`0.89.1`). Instead of optimizing blindly for the largest or fastest model, LocalMind AI profiles the host device at runtime and synthesizes **Safe**, **Balanced**, and **Performance** configurations tailored to actual memory ceilings and verified acceleration backends.

## Key Capabilities

- **Balanced Model Optimization Engine**: Computes GQA-aware KV cache, compute buffer, GPU overhead, and OS/app memory reserves to generate `SAFE`, `BALANCED`, and `PERFORMANCE` profiles. Never fabricates tokens-per-second estimates and never silently downgrades context or quality without notifying the user.
- **Dynamic Hardware Profiling**: Probes RAM, CPU architecture, storage, OS memory pressure, and verified `llama.rn` runtime backends (`getBackendDevicesInfo()`). Uses an updatable capability rule database rather than hardcoded vendor recommendations.
- **Verified Local Inference (`llama.rn@0.13.1`)**: Real binary GGUF v2/v3 header parsing, streaming token generation, cancellation, model unloading/switching, KV cache clearing, and structured OOM error recovery.
- **GGUF Model Library**: Local `.gguf` importing, Hugging Face Hub GGUF discovery, per-quantization single-file downloads with HTTP `Range` pause/resume and SHA-256 verification, and OS Keychain/Keystore token storage for gated repos.
- **Repeatable On-Device Benchmarking**: Measures actual load time, `llama.cpp` prompt prefill (`pp`) and token generation (`tg`) speeds, peak RAM (where measurable), context stability, and optional standardized quality prompts.
- **Offline-First Privacy**: No account, no cloud inference, no telemetry (`telemetryEnabled: false` invariant), local storage, and JSON conversation backup export/import.
- **Responsive Phone & Tablet UI**: Adaptive 5-section layout (`Home`, `Chat`, `Models`, `Performance`, `Settings`) with split-pane tablet chat and left navigation rail for iPad and Android tablets.

## Verified Acceleration Backends (`llama.rn@0.13.1`)

| Platform | Backend | Status in `llama.rn@0.13.1` | Selection Policy |
| :--- | :--- | :--- | :--- |
| iOS / iPadOS (Physical) | Apple Metal GPU | Supported & Default | Auto-selected when runtime confirms Metal |
| iOS Simulator | CPU Fallback | Supported | Automatic CPU fallback |
| Android (ARM64) | ARM64 NEON (`dotprod`/`i8mm`) | Supported & Default | Always available baseline fallback |
| Android (Adreno 700+) | OpenCL GPU | Supported (Conditional) | Enabled only when runtime probe confirms OpenCL |
| Android (Snapdragon HTP) | Qualcomm Hexagon NPU | Experimental (Opt-in) | Never auto-selected; opt-in via `devices: ['HTP0']` |
| Android (Vulkan) | Vulkan GPU | **Not compiled in `llama.rn@0.13.1`** | Explicitly not advertised |

See [docs/BACKEND_MATRIX.md](docs/BACKEND_MATRIX.md) for details.

## Quick Start (Windows / Android Development)

1. Install **Node.js 22.13+**, **JDK 17 (Temurin)**, and **Android Studio** (SDK 36, NDK `27.1.12297006`).
2. Clone and install dependencies:
   ```bash
   git clone https://github.com/localmind-ai/localmind-ai.git
   cd localmind-ai
   npm install
   npm run verify:env
   ```
3. Run typecheck and automated tests:
   ```bash
   npm run typecheck
   npm test
   ```
4. Build a Debug APK on Windows PowerShell:
   ```powershell
   .\scripts\build-android-debug.ps1
   ```

Full Windows/Android instructions: [docs/WINDOWS_DEVELOPMENT.md](docs/WINDOWS_DEVELOPMENT.md)  
iOS macOS runner, entitlements, signing & TestFlight: [docs/IOS_BUILD_AND_SIGNING.md](docs/IOS_BUILD_AND_SIGNING.md)  
System architecture & diagrams: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)  
Honest build & test status: [docs/DEVELOPMENT_REPORT.md](docs/DEVELOPMENT_REPORT.md)

## License

LocalMind AI original source code is licensed under the [MIT License](LICENSE). Third-party dependencies (`llama.cpp`, `llama.rn`, React Native, Zustand, etc.) retain their respective open-source licenses.
