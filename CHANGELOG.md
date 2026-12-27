# Changelog

All notable changes to LocalMind AI are documented in this file.

## [1.0.0] - 2026-12-27

### Added
- **Foundation**: React Native `0.89.1` New Architecture project, pinned `llama.rn@0.13.1`, Android Gradle/ProGuard/ARM64 config, iOS Podfile/Info.plist/entitlements (`increased-memory-limit`, `extended-virtual-addressing`), Windows build scripts, and GitHub Actions CI/CD workflows.
- **Inference Engine**: Binary GGUF v2/v3 header parser, backend-agnostic `IInferenceEngine` interface, and `LlamaRnEngine` adapter with streaming, cancellation, KV cache clearing, native benchmarking, and OOM error recovery.
- **Model Library**: Quantization catalog (`Q2_K` through `Q8_0`), Hugging Face Hub GGUF discovery and per-file quantization selector, resumable HTTP `Range` download manager with SHA-256 verification, local GGUF import, and Keychain/Keystore token storage.
- **Hardware Intelligence**: Dynamic `DeviceProfiler`, updatable `DeviceCapabilityDb`, GQA-aware `MemoryEstimator`, and `ModelOptimizer` synthesizing `SAFE`, `BALANCED`, and `PERFORMANCE` profiles with adaptive context suggestions.
- **Complete Application**: Repeatable `BenchmarkRunner` with quantization comparison, offline-first `LocalDatabase` with JSON backup export/import, modular extensibility contracts, Zustand store, and responsive 5-tab Phone/Tablet UI (`Home`, `Chat`, `Models`, `Performance`, `Settings`).
