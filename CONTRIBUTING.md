# Contributing to LocalMind AI

Thank you for contributing to LocalMind AI.

## Principles

1. **Honest Hardware Support**: Never claim support for an acceleration backend (such as Vulkan or NPU) unless the pinned React Native native binding compiles and exposes it at runtime.
2. **Measured vs. Theoretical Separation**: Never fabricate tokens-per-second estimates. Tag all theoretical memory calculations with `metricSource: 'theoretical'` and all runtime telemetry/benchmarks with `metricSource: 'measured'`.
3. **Offline-First Privacy**: Do not add analytics, crash telemetry that captures prompts, or cloud inference fallbacks.
4. **No Silent Quality Downgrades**: Always notify the user before lowering context length or switching quantization.

## Development Workflow

1. Fork the repository and create a feature branch from `main`.
2. Ensure `npm run typecheck` and `npm test` pass with zero errors.
3. Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`).
4. Open a pull request describing what was tested on simulators vs. physical devices.
