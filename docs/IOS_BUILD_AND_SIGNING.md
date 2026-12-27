# iOS / iPadOS Build, Entitlements, Signing & Distribution

Because iOS compilation requires Xcode on macOS, Windows developers validate and build LocalMind AI for iOS/iPadOS via the included macOS GitHub Actions workflow (`.github/workflows/ios-validate.yml`).

## 1. Memory Entitlements (Critical for 4B–8B GGUF Models)

`ios/LocalMindAI/LocalMindAI.entitlements` declares:
- `com.apple.developer.kernel.increased-memory-limit` (`true`) — raises the iOS/iPadOS Jetsam memory ceiling on devices such as the **iPad Air 5 (M1, 8 GB unified memory)**.
- `com.apple.developer.kernel.extended-virtual-addressing` (`true`) — required for large `mmap` GGUF virtual address spaces on Apple Silicon.

> **Signing note**: Both entitlements require a paid Apple Developer Program provisioning profile for App Store / TestFlight distribution. Free personal Apple IDs may reject `increased-memory-limit` during ad-hoc signing; if sideloading with a free team, remove that key locally and use the `SAFE` optimization tier.

## 2. CI Validation on GitHub Actions (`macos-15`)

`.github/workflows/ios-validate.yml` runs automatically on pushes affecting `ios/`, `src/`, or `package.json`:
1. Installs Node dependencies (`npm ci`).
2. Installs CocoaPods (`cd ios && pod install --repo-update`), which links `llama.rn`'s prebuilt `rnllama.xcframework` with Metal enabled.
3. Compiles an unsigned `iphonesimulator` build via `xcodebuild`.

## 3. Physical Device Installation & TestFlight

1. Open `ios/LocalMindAI.xcworkspace` in Xcode (16+) on macOS.
2. Select the `LocalMindAI` target → **Signing & Capabilities**:
   - Assign your Apple Developer Team and unique Bundle Identifier.
   - Verify **Increased Memory Limit** and **Extended Virtual Addressing** capabilities are enabled.
3. For direct device testing (e.g., iPad Air 5 via USB): select the connected device and press **Run (⌘R)** in Release mode for accurate Metal benchmark speeds.
4. For TestFlight: **Product → Archive → Distribute App → App Store Connect → Upload**.
