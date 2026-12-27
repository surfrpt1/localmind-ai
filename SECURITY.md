# Security & Privacy Policy

## Offline-First Privacy Guarantees

- All LLM inference executes 100% locally via `llama.cpp` (`llama.rn`).
- Prompts, chat histories, personas, and benchmarks are stored solely on-device.
- Network access is disabled for inference and restricted to user-initiated Hugging Face model discovery and downloads (which can be toggled off in Settings).
- Hugging Face tokens for gated models are stored in OS Keychain (iOS/iPadOS) or Android Keystore and are never logged or transmitted anywhere except `huggingface.co` Authorization headers.
- Cleartext HTTP traffic is disabled (`android:usesCleartextTraffic="false"` and iOS App Transport Security).

## Reporting a Vulnerability

Please report security issues privately by opening a GitHub Security Advisory on the repository rather than a public issue. Include reproduction steps, affected platform/version, and impact.
