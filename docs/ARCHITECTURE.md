# LocalMind AI — System Architecture

## Layered Architecture

LocalMind AI enforces a strict top-down dependency graph so the UI, optimization logic, and persistence never couple directly to a single native C++ binding:

```mermaid
flowchart TD
    UI["Responsive UI (Home, Chat, Models, Performance, Settings)"] --> Store["Zustand App Store"]
    Store --> Opt["Balanced Model Optimizer & GQA Memory Estimator"]
    Store --> Prof["Dynamic Device Profiler & Capability DB"]
    Store --> Lib["GGUF Model Library, HF Client & Download Manager"]
    Store --> Bench["Repeatable Benchmark Runner"]
    Store --> DB["Offline LocalDatabase & Keychain Token Store"]
    Store --> Iface["IInferenceEngine (Backend-Agnostic Contract)"]
    Bench --> Iface
    Iface --> Adapter["LlamaRnEngine (llama.rn@0.13.1 JSI)"]
    Adapter --> Native["llama.cpp (Metal / ARM64 NEON / OpenCL / Exp. Hexagon)"]
```

## GQA-Aware Theoretical Memory Estimation

Before loading any model, `MemoryEstimator` computes a strictly labeled `theoretical` memory budget:

$$\text{KV}_{\text{bytes}} = n_{\text{layers}} \times n_{\text{ctx}} \times n_{\text{kv\_heads}} \times \left\lfloor \frac{d_{\text{model}}}{n_{\text{heads}}} \right\rfloor \times \left(\text{bpe}(K) + \text{bpe}(V)\right)$$

Total model footprint adds:
1. Weight memory (`fileSizeBytes * 1.03` with `mmap`, `1.10` without `mmap`).
2. KV cache memory (accounting for `q4_0`, `q8_0`, `f16`, or `f32` cache types).
3. Activation & compute graph scratch buffers (scaled by `n_batch` and `embedding_length`).
4. GPU command buffer overhead when `n_gpu_layers > 0`.
5. Reserved OS headroom (25% on iOS/iPadOS, 22% on Android, min 1.25 GiB) + 320 MiB app UI/JS heap reserve.

## Extensibility Boundaries

`src/extensibility/ExtensionContracts.ts` defines clean plug-in interfaces for future local-only modules without delaying core inference:
- `ILocalRagEngine` & `IDocumentParser` (local PDF/document RAG)
- `IMultimodalProjectorAdapter` (GGUF `mmproj` vision — Stage 8B-1 implemented via `src/models/VisionSupport.ts` and `LlamaRnEngine` multimodal methods)
- `ISpeechToTextEngine` (Whisper ASR) & `ITextToSpeechEngine` (local TTS)
- `IToolRegistry` (function calling) & `ILocalApiServer` (`127.0.0.1` OpenAI-compatible server)
