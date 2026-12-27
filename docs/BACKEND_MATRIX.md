# Hardware & Inference Backend Compatibility Matrix

This matrix reflects **verified capabilities of `llama.rn@0.13.1`** (wrapping upstream `llama.cpp` via JSI). LocalMind AI does not advertise backends merely because upstream `llama.cpp` has source code for them.

| Platform | Hardware Class | Backend ID | Compiled in `llama.rn@0.13.1` | Auto-Selected | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| iOS / iPadOS | Apple Silicon (M1/M2/M3/M4, A14–A19) | `metal` | Yes (`rnllama.xcframework`) | Yes | Reference tested profile: iPad Air 5 (M1, 8 GB unified memory) with `increased-memory-limit` entitlement. |
| iOS Simulator | Apple Silicon / x86_64 Mac | `cpu_arm64_neon` / `cpu_generic` | Yes | Yes | Metal is unavailable in Simulator; CPU fallback used automatically. |
| Android | All ARM64 (`arm64-v8a`) | `cpu_arm64_neon` | Yes | Baseline Fallback | Runtime selects fastest NEON / `dotprod` / `i8mm` `.so` variant automatically. |
| Android | Qualcomm Adreno 700 / 800 Series | `opencl` | Yes | Conditional (Runtime Verified) | Enabled only when `getBackendDevicesInfo()` reports a working OpenCL device. |
| Android | Qualcomm Snapdragon Hexagon HTP | `hexagon_experimental` | Yes (Opt-in) | **No** (Manual Opt-in) | Requires explicit `devices: ['HTP0']` or `['HTP*']`; marked experimental. |
| Android | Mali / Immortalis / Xclipse / PowerVR | `cpu_arm64_neon` | CPU Only | Yes | OpenCL in `llama.rn` targets Adreno 700+; non-Adreno GPUs fall back cleanly to ARM64 NEON CPU. |
| Android | Vulkan GPU | — | **No** | **No** | `mybigday/llama.rn` explicitly filters out `ggml-vulkan` in its CMake build. Adding Vulkan would require a custom C++ fork implementing `IInferenceEngine`. |
