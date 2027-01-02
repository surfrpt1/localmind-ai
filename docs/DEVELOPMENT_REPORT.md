# LocalMind AI — Honest Development & Verification Report (Milestone 7)

Generated: 2026-12-27

## Completed (Code & Integration)

- **Milestones 1–6**: Full React Native `0.89.1` New Architecture app, `llama.rn@0.13.1` JSI adapter, binary GGUF v2/v3 parser, Hugging Face Hub v2 client, dynamic hardware profiling, balanced optimizer, benchmarking, 5-tab Phone/Tablet UI, and CI/CD workflows.
- **Milestone 7 — Production Integration & Device Readiness**:
  - **SQLite Persistence (`src/storage/OpSqlitePersistence.ts`)**: Production `@op-engineering/op-sqlite` adapter with versioned schema migrations (`v1` normalized relational + KV tables, `v2` `download_tasks` table), replacing default in-memory persistence in `useAppStore.ts`.
  - **Native GGUF Import & Resumable Downloads (`src/models/NativeModelTransfer.ts`, `src/screens/ModelsScreen.tsx`)**: Wired `@react-native-documents/picker` (`pick` + `keepLocalCopy` into `documentDirectory`), `react-native-fs` header reader & download transport (`downloadFile`, `stopDownload`, HTTP `Range`, `RNFS.hash(..., 'sha256')`), plus UI buttons for local import, HF quantization download, pause, resume, and cancel.
  - **Strict Hardware Profiling (`src/hardware/DeviceProfiler.ts`, `src/App.tsx`)**: Removed hardcoded `cpuCoreCount: 8` and fabricated `cpuCapabilities`; added explicit `verificationStatus` (`runtime_verified`, `theoretical_only`, `experimental_unverified`, `unavailable`). Metal and OpenCL are never marked verified without runtime probe confirmation.
  - **Memory Optimization Audit (`src/optimization/MemoryEstimator.ts`, `src/optimization/ModelOptimizer.ts`)**: Exact GGML block-quantized KV cache byte math (`q4_0`, `q4_1`, `q5_0`, `q5_1`, `q8_0`, `f16`, `f32`) validated for both MHA and GQA, added iOS Jetsam (384 MiB) and Android LMK (320 MiB) burst margins, and enforced `canAutoLoad` pre-load safety guards with transparent footprint vs. ceiling explanations.

## Automated Test Results (Verified in Sandbox)

- `npx tsc --noEmit`: **PASS** (0 errors under `strict: true`).
- `npx jest --verbose`: **PASS** — **9/9 test suites, 25/25 tests passing**:
  - `sqlitePersistence.test.ts`: versioned migrations & restart survival for conversations, messages, models, and settings.
  - `milestone7Integration.test.ts`: strict unverified-Metal guard, exact MHA/GQA KV block math, native document picker GGUF import, interrupted HTTP Range resume + SHA-256 verification, and full end-to-end profile → import → optimize → load → stream → save → unload → restart restore flow.
  - Plus all 7 prior test suites (`ggufParser`, `inferenceEngine`, `modelLibrary`, `deviceProfiler`, `modelOptimizer`, `benchmarkRunner`, `localDatabase`).

## Build & CI Status

- **GitHub CI (`CI — Typecheck & Tests`)**: Verified **PASS** on `surfrpt1/localmind-ai` (Ubuntu, Node 22.13).
- **Android Debug APK**: Blocked locally in this Linux sandbox (Android SDK 36 / NDK `27.1.12297006` not installed); automated via `.github/workflows/android-release.yml` (`workflow_dispatch` → `debug`) and Windows `scripts/build-android-debug.ps1`.
- **iOS Unsigned IPA & Simulator Validation**: Automated via `.github/workflows/ios-ipa-build.yml` (`macos-15` + XcodeGen) and `.github/workflows/ios-validate.yml`.

## Remaining Physical-Device Validation Requirements (Not Yet Tested)

- Physical iPad Air 5 (Apple M1, 8 GB RAM, iPadOS) Metal inference, live GGUF file picker import, and Jetsam memory-pressure stress tests.
- Physical ARM64 Android smartphone/tablet CPU NEON and Adreno 700+ OpenCL runtime verification.
- On-device measured `llama.cpp` prompt-prefill and token-generation benchmarks.
- Live SQLite persistence across real iOS/Android cold app kills and restarts.

---

# Milestone 8 — Stage 8A: Mobile-First UI Redesign

Completed: 2026-12-28

## Stage 8A Completed Features

- **Mobile-First Navigation (`src/navigation/RootNavigator.tsx`)**:
  - Default entry screen is now **Chat** rather than a desktop-style overview dashboard.
  - **Phones**: Uncluttered 4-tab bottom navigation (`Chat`, `Models`, `Bench`, `Settings`) with active pill indicators; Device & Hardware Overview (`HomeScreen`) remains one tap away inside the slide-out Conversation Drawer.
  - **Tablets (iPad Air 5 & larger)**: Compact left navigation rail with all 5 destinations (`Chat`, `Models`, `Device`, `Bench`, `Settings`) across portrait and landscape orientations.
- **Slide-Out & Docked Conversation History Drawer (`src/components/ConversationDrawer.tsx`)**:
  - Phones and portrait tablets open a slide-out modal drawer with backdrop dismiss, safe-area handling, `+ New Conversation`, conversation history filtering (when 3+ chats exist), delete actions, loaded-model status card, and Device Overview link.
  - Landscape tablets dock the sidebar inline with a header collapse/expand toggle.
- **Redesigned Chat Interface (`src/screens/ChatScreen.tsx`, `src/components/MarkdownRenderer.tsx`, `src/components/markdownParser.ts`)**:
  - Distinct user vs. assistant chat bubbles with comfortable reading width, live streaming indicator with measured `tok/s`, auto-scroll, `keyboardDismissMode="on-drag"`, and keyboard-avoidance offsets.
  - Rich Markdown renderer supporting `#`–`###` headings, bullet & numbered lists, blockquotes, **bold**, *italic*, `` `inline code` ``, streaming-safe fenced code blocks, horizontal scroll for wide code lines, and `Copy` / `Copy Code` confirmation feedback.
  - Working Stop Generation, Edit & Regenerate (user messages), Regenerate (assistant messages), Copy message, dismissible error bar, model loading progress strip, and welcoming Empty Conversation state with starter prompts / Load Model CTA.
- **Flexible Mobile-First Composer (`src/components/ChatComposer.tsx`)**:
  - Multiline auto-growing input, clear Send/Update/Stop controls, editing banner with Cancel, and attachment preview/remove scaffolding (`ComposerAttachmentDraft`) ready for Stage 8B.
  - Attachment `+` tray honestly labels upcoming modalities (`Photo / Camera — Stage 8B`, `Document — Stage 8B`, `Audio / Mic — Stage 8C`, `Video — Stage 8D`) as planned without pretending multimodal processing exists yet.
- **Upgraded Model Selection & In-Chat Quick Switcher (`src/screens/ModelsScreen.tsx`, `src/components/ModelSwitcherModal.tsx`, `src/models/ModelCapabilities.ts`)**:
  - Displays installed models with size, quantization, format (`GGUF v3`), honest capabilities (`Text`), theoretical estimated RAM, compatibility badge (`Compatible`, `Tight Headroom`, `Exceeds Safe RAM`), loaded-model status banner, and direct `Unload` and 1-tap `SAFE` / `BALANCED` / `PERF` switching directly from Chat or Models.
- **Responsive Breakpoints (`src/theme/responsiveMetrics.ts`, `src/theme/useResponsiveLayout.ts`, `src/theme/tokens.ts`)**:
  - Pure `computeResponsiveMetrics(width, height)` supporting `compact_phone` (<380px), `phone`, `tablet_portrait` (iPad Air 5 portrait), and `tablet_landscape` (iPad Air 5 landscape & larger tablets).

## Files Changed in Stage 8A

- Added: `src/components/ConversationDrawer.tsx`, `src/components/ChatComposer.tsx`, `src/components/ModelSwitcherModal.tsx`, `src/components/markdownParser.ts`, `src/models/ModelCapabilities.ts`, `src/theme/responsiveMetrics.ts`, `__tests__/stage8aUi.test.ts`
- Modified: `src/navigation/RootNavigator.tsx`, `src/screens/ChatScreen.tsx`, `src/screens/ModelsScreen.tsx`, `src/components/MarkdownRenderer.tsx`, `src/theme/tokens.ts`, `src/theme/useResponsiveLayout.ts`, `src/types/ambient.d.ts`, `docs/DEVELOPMENT_REPORT.md`

## New Dependencies

- **None** (0 new npm or native dependencies added — preserves verified React Native `0.89.1` iOS and Android native build stability).

## Verification Results (Stage 8A + Stabilization)

- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors under `strict: true`).
- `npm test -- --ci --verbose`: **PASS** — **11/11 test suites, 35/35 tests passing**:
  - Milestone 7 baseline (**9 suites, 25 tests**): `ggufParser` (4), `inferenceEngine` (2), `modelLibrary` (4), `deviceProfiler` (3), `modelOptimizer` (4), `benchmarkRunner` (1), `localDatabase` (1), `sqlitePersistence` (1), `milestone7Integration` (5).
  - Stage 8A UI suite (**+1 suite, +4 tests**): `stage8aUi.test.ts` (responsive breakpoints, Markdown block/inline parsing + unclosed streaming fences, and honest model capability/compatibility metadata) — this brought the pre-stabilization report to 10/10 suites, 29/29 tests.
  - Stage 8A stabilization regression suite (**+1 suite, +6 tests**): `messageRegeneration.test.ts` (latest response regeneration, older turn regeneration, edit-and-regenerate without duplication, repeated regeneration duplicate prevention, partial/empty cancellation, and failure recovery).
- **GitHub Actions CI (`db16c052ad9e53c5d5db8470e7b63ed50cbbb704` on PR #1)**:
  - `CI — Typecheck & Tests` (`on: push`, run #50): **PASS**.
  - `CI — Typecheck & Tests` (`on: pull_request`, run #51): **PASS**.
  - Prior `fccd2b4` runs: `on: push` (run `52500542789`, 34s) **PASS**, `on: pull_request` (run `52500551301`) **PASS**.
- **iOS Build Validation (PR #1)**:
  - `iOS Build Validation (macOS Runner)` run #21 (`db16c052ad9e53c5d5db8470e7b63ed50cbbb704`): **PASS**.
  - Prior run #20 (`fccd2b40d1e40e9fe4652b2fc643c536fda7980e`, run `52500551266`): **PASS** (`ios-simulator-build` 5m 55s, total 12m 1s; includes XcodeGen, JS bundling, CocoaPods, and unsigned Simulator build).
- **Android Debug APK (`android-release.yml`, `build_type=debug`)**:
  - Run #10 (`adbd3f046c04051ffafdbb1ab769aca6d3ed0dfb`, prior to app icon commit): **PASS** (28m 14s, Gradle 9.4.1 `assembleDebug`); artifact `localmind-ai-android-apk` uploaded (`https://github.com/surfrpt1/localmind-ai/actions/runs/52493712208/artifacts/18135880336`).
  - Run #11 (`fccd2b40d1e40e9fe4652b2fc643c536fda7980e`, includes app icon): **PASS** (`https://github.com/surfrpt1/localmind-ai/actions/runs/52703045322`); artifact `localmind-ai-android-apk` uploaded successfully.

## Known Limitations & Physical-Device Testing Status (Stage 8A)

- **Physical-Device Status**: Milestone 7 + native GGUF import (`loadLlamaModelInfo`) + FP16 KV cache loading were verified by the user on a physical **iPad Air 5 (Apple M1, 8 GB RAM)**; the **Stage 8A UI redesign itself has not yet been visually tested on physical iPadOS or Android hardware**.
- **Multimodal Attachments**: Intentionally **not active** in Stage 8A (drawer/composer tray explicitly marks Images & Documents as Stage 8B, Audio as Stage 8C, Video as Stage 8D).
- **Remaining Work**: Stages **8B** (Images + Vision `mmproj` + Local Document/RAG), **8C** (Reasoning Controls + Local ASR/TTS), **8D** (Local Video Frame Understanding), **8E** (Local Image/Audio/Video Generation Research & Engines), and **8F** (Integration, Optimization & Physical Device Testing).

---

# Stage 8A — Physical iPad Air 5 Chat Rendering & Thinking Separation Fixes

Completed: 2026-12-30

## Root Causes Identified
- **Thinking/reply concatenation**: `llama.rn@0.13.1` exposes structured `TokenData.content` alongside `TokenData.reasoning_content` and raw `TokenData.accumulated_text`. Previously `LlamaRnEngine.ts` ignored `tokenData.content` and forwarded raw `tokenData.accumulated_text` into `useAppStore.streamingText`, causing `<think>...</think>` blocks and final answers to render together. `ChatScreen.tsx` also lacked a separate collapsible reasoning section.
- **Message action overlap & dense spacing**: `msgActions` (`Copy`, `Edit`, `Regenerate`) sat directly beneath selectable Markdown text with only `marginTop: 8` and no divider/minimum height. `parseInlineSegments` did not parse nested bold/italic/inline-code tokens, and fenced code `ScrollView` lacked `nestedScrollEnabled` / visible horizontal indicator.

## Changes Implemented
- Added `src/inference/reasoningParser.ts` (handles structured `llama.rn` `content`/`reasoning_content`, literal `<think>...</think>` blocks, multiple blocks, unclosed streaming blocks, and partial tags split across token boundaries).
- Added `src/components/ThinkingSection.tsx` (collapsible, default-collapsed `Thinking` card rendered strictly when the model provides reasoning content).
- Updated `src/inference/InferenceEngine.ts` (optional `isThinking?: boolean` on `StreamTokenEvent`), `src/inference/LlamaRnEngine.ts` (structured channel separation + fallback stripping), and `src/state/useAppStore.ts` (`streamingReasoning`, `isStreamingThinking`, clean interruption/persistence without leaking `<think>` tags).
- Upgraded `src/components/markdownParser.ts` and `src/components/MarkdownRenderer.tsx` (nested inline bold/italic/code, `***` delimiter handling, improved block spacing, smooth horizontal code scrolling on iPad).
- Updated `src/screens/ChatScreen.tsx` (collapsible `ThinkingSection`, separated generating indicator from answer body, dedicated `msgActions` bar with top divider and touch targets, `onContentSizeChange` scroll anchoring) and `src/components/ChatComposer.tsx` (refined multiline height & touch targets).
- Added `__tests__/thinkingAndStreaming.test.ts` (10 regression tests).

## Verification Results
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors under `strict: true`).
- `npm test -- --ci --verbose`: **PASS** — **12/12 test suites, 45/45 tests passing** (10 new tests in `thinkingAndStreaming.test.ts` + all 11 prior suites / 35 tests).
- **Physical-Device Re-test Status**: Not yet re-tested on physical iPad Air 5 with a newly built IPA containing these fixes.

---

# Stage 8A — Physical iPad Air 5 Layout Unification & Reasoning Privacy Refinement

Completed: 2026-12-31

## Root Causes Identified
- **Uncontained long assistant response & centered short bubbles**: `FlatList`'s `contentContainerStyle` set `alignItems: 'center'`, causing short `FlatList` cells to shrink-wrap and float in the center of the viewport while the long streaming response in `ListFooterComponent` expanded edge-to-edge past the horizontal padding without matching the completed card framing.
- **Oversized landscape conversation drawer**: On an `1180x820` iPad Air 5 landscape screen, the docked `290px` sidebar plus the `82px` navigation rail consumed `372px` (~32% of screen width), unnecessarily narrowing the chat pane. The docked drawer also lacked its own collapse button.
- **Hidden reasoning visibility**: `ThinkingSection.tsx` previously allowed expanding and reading hidden model reasoning text in the transcript.
- **Unconditional streaming auto-scroll**: `onContentSizeChange` scrolled to the bottom on every token even when the user scrolled up to read earlier messages.

## Changes Implemented
- **`src/screens/ChatScreen.tsx`**:
  - Unified completed and streaming assistant messages into a single shared `renderAssistantCard` helper with identical rounded card container, borders, padding, typography, metadata header, and full-width alignment inside centered `messageSlot` wrappers.
  - Removed `alignItems: 'center'` from `FlatList` `contentContainerStyle`, added `paddingTop: 16`, `paddingBottom: 24`, and `minWidth: 0` on `chatPane`.
  - Kept `Copy` and `Regenerate` controls strictly on completed assistant messages (hidden while streaming).
  - Added `SCROLL_NEAR_BOTTOM_THRESHOLD` (`120px`) + `onScroll` tracking (`isNearBottomRef`) so streaming auto-scroll only engages when near the bottom.
  - Removed rendering of private `reasoningContent` / `streamingReasoning` text; streaming header shows only generic status (`Thinking…` or `Generating…`) plus optional live `tok/s`.
- **`src/components/ThinkingSection.tsx`**: Converted to a privacy-safe, non-expandable `Thinking…` status pill rendered strictly while active reasoning is streaming (`null` once completed).
- **`src/theme/responsiveMetrics.ts` & `src/components/ConversationDrawer.tsx`**:
  - Reduced docked landscape drawer width (`244px` on `1180px` iPad Air 5 landscape, `260px` on `>=1280px`, `224px` on `<1024px`) and tightened overlay modal width (`min(280px, 78%)`).
  - Added `flexShrink: 0` to the docked drawer container and a direct collapse (`‹`) button in the docked drawer header alongside the header hamburger toggle.
  - Increased tablet horizontal chat padding (`24px`) and `contentMaxWidth` (`860px`).
- **`src/components/ChatComposer.tsx`**: Matched horizontal padding with the message list (`horizontalPadding`), added `flexShrink: 0`, and kept `paddingTop: 10, paddingBottom: 12` for comfortable spacing above the composer.
- **`__tests__/chatLayoutAndPrivacy.test.ts`**: Added 8 regression tests covering responsive drawer width, horizontal padding, unified card layout, no actions while streaming, near-bottom scroll guard, reasoning privacy, drawer collapse/expand controls, composer padding/multiline, and long Markdown parsing.

## Verification Results
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors under `strict: true`).
- `npm test -- --ci`: **PASS** — **13/13 test suites, 53/53 tests passing** (`5.772 s`).
- **Physical-Device Re-test Status**: **COMPLETE** — Verified physically by the owner on **iPad Air 5 (Apple M1, 8 GB RAM)**.
- **Merge Status**: PR #1 squash-merged into `main` on 2027-01-01 as `d8e48b925d86b103c20ce2a400bd4f73a1333443` (`feat: complete Stage 8A mobile UI stabilization`).

---

# Stage 8B-1 — Image Attachments & Local Vision Inference

Completed & Physically Verified on iPad Air 5 (Apple M1, 8 GB RAM): 2027-01-01

## Phase 0 API Audit (`llama.rn@0.13.1`, zero new dependencies)
Verified directly against installed `node_modules/llama.rn/lib/typescript/index.d.ts` and `types.d.ts`:
- `initMultimodal({ path, use_gpu?, image_min_tokens?, image_max_tokens? }): Promise<boolean>`
- `isMultimodalEnabled(): Promise<boolean>`
- `getMultimodalSupport(): Promise<{ vision: boolean; audio: boolean }>`
- `releaseMultimodal(): Promise<void>`
- `completion({ ..., media_paths?: string | string[] }, callback)`
- `tokenize(text, { media_paths?: string[] })`
- `ctx_shift?: boolean` in `ContextParams`
- `@react-native-documents/picker@12.1.0` supports `types.images` (`public.image` on iOS, `image/*` on Android) with `keepLocalCopy({ destination: 'documentDirectory' })`.

## Scope & Implemented Features
- **Image Attachment Workflow (`src/models/VisionSupport.ts`, `src/models/NativeModelTransfer.ts`, `src/components/ChatComposer.tsx`, `src/screens/ChatScreen.tsx`)**:
  - Enabled local photo library / file picker selection (no camera capture, no external uploads, no base64 in Zustand or SQLite).
  - Enforced conservative mobile limits: `MAX_IMAGES_PER_MESSAGE = 1`, `MAX_IMAGE_FILE_BYTES = 15 MiB`, supported formats (`JPG`, `JPEG`, `PNG`, `BMP`, `GIF`; `WEBP` and `HEIC` explicitly rejected because they are not in `llama.rn@0.13.1`'s documented multimodal format list).
  - Added preview thumbnail, filename, size, and remove button before send; missing-file fallback (`Image unavailable`) on rendered user messages.
  - Honest composer tray labels keep upcoming stages distinct (`Document — Stage 8B-2`, `Audio / Mic — Stage 8C`, `Video — Stage 8D`).
- **Model & `.mmproj` Projector Pairing (`src/models/VisionSupport.ts`, `src/models/ModelCapabilities.ts`)**:
  - Added `InstalledProjector` metadata linked via `InstalledModel.mmproj`.
  - Strict `checkProjectorCompatibility()` prefers exact Hugging Face repo match; for local imports without repo metadata, requires either an exact normalized model stem or at least 2 specific non-generic shared model identifiers (generic architecture words like `qwen`, `llama`, or `vision` alone are rejected).
  - Honest capability reporting: advertises `['Text', 'Vision']` strictly when a projector is attached AND initialized in the active session (`['Text']` otherwise).
- **Multimodal Inference & Memory Safety (`src/inference/InferenceEngine.ts`, `src/inference/LlamaRnEngine.ts`, `src/state/useAppStore.ts`)**:
  - Extended `IInferenceEngine` and `LlamaRnEngine` with `initMultimodal`, `isMultimodalEnabled`, `getMultimodalSupport`, and `releaseMultimodal`.
  - `media_paths` is passed to `llama.rn` strictly when non-empty, preserving text-only inference unchanged.
  - Added `safeReleaseMultimodal()` cleanup on unload, dispose, error recovery, and failed/non-vision init.
  - Conservative iPad Air 5 (8 GB) memory check via `estimateVisionOverheadBytes()` (`1.15 * projectorSize + 160 MiB` working buffer) and `canFitVisionOverhead()`.
  - Default image token bounds: `image_min_tokens = 128`, `image_max_tokens = 512`.
- **Persistence Migration (`src/storage/OpSqlitePersistence.ts`, `src/types/ambient.d.ts`)**:
  - Bumped `CURRENT_SCHEMA_VERSION` from `2` to `3` with non-destructive `ALTER TABLE messages ADD COLUMN attachments_json TEXT;` and `ALTER TABLE installed_models ADD COLUMN mmproj_json TEXT;`.
  - Updated `src/types/ambient.d.ts` shims to match verified `llama.rn@0.13.1`, `@react-native-documents/picker@12.1.0`, and React Native `Image` exports.

## Files Added / Modified in Stage 8B-1
- Added: `src/models/VisionSupport.ts`, `__tests__/localVisionStage8b1.test.ts`
- Modified: `src/types/index.ts`, `src/types/ambient.d.ts`, `src/models/ModelCapabilities.ts`, `src/models/NativeModelTransfer.ts`, `src/storage/OpSqlitePersistence.ts`, `src/inference/InferenceEngine.ts`, `src/inference/LlamaRnEngine.ts`, `src/state/useAppStore.ts`, `src/components/ChatComposer.tsx`, `src/screens/ChatScreen.tsx`, `__tests__/chatLayoutAndPrivacy.test.ts`, `docs/DEVELOPMENT_REPORT.md`, `docs/ARCHITECTURE.md`

## Automated Test & Lint Results (Local Sandbox)
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors under `strict: true`).
- `npm test -- --ci`: **PASS** — **15/15 test suites, 72/72 tests passing** (including 13 tests in `__tests__/localVisionStage8b1.test.ts` and 6 tests in `__tests__/modelsScreenMmprojUi.test.ts` covering attachment workflow, v3 migration/metadata-only persistence, projector pairing/mismatch, honest vision capabilities, multimodal init/release lifecycle, text-only regression, streaming/cancel with images, error handling, and memory limits).
- `npm run lint`: **Not configured** (no ESLint configuration file exists in the repository).


## Stage 8B-1 Native Vision Stabilization Fixes
- **Context Shifting (`ctx_shift: false`)**: Text-only models retain their existing `ctxShift` setting from `ModelOptimizer`. Before calling `initMultimodal()`, `useAppStore.initializeVisionForLoadedModel()` checks `loadedModel.config.ctxShift`; if `true`, it safely stops generation, unloads the old context, and reloads the same model with `ctxShift: false` (updating store state) before initializing the projector. Repeated vision requests skip reloading when vision is already initialized on a `ctxShift: false` context. Failed reloads clear active model state and never claim vision is ready. `LlamaRnEngine.complete()` also guards against `mediaPaths` on a `ctxShift: true` context.
- **Supported Formats**: Restricted to `JPG`, `JPEG`, `PNG`, `BMP`, and `GIF` (`MAX_IMAGE_FILE_BYTES = 15 MiB`). `WEBP` and `HEIC`/`HEIF` are rejected with a clear user-facing message, and rejected copied files are cleaned up immediately.
- **Media Path & Lifecycle Safety**: `normalizeLocalMediaPath()` strips `file://` and decodes URI components to match `llama.rn@0.13.1` path handling. `LlamaRnEngine.complete()` checks image file existence before marking `generating = true`, preventing stuck generation state. `deleteConversation()` only deletes local attachment files not referenced by any remaining conversation.
- **Stricter Projector Pairing**: Local imports without `hfRepoId` require an exact normalized model identifier match or `>= 2` specific non-generic shared tokens.


## Model Library `.mmproj` Controls (`src/screens/ModelsScreen.tsx`)
- Wired existing `useAppStore.importMmprojForModel(modelId)` and `useAppStore.removeMmprojFromModel(modelId)` actions (reusing `NativeDocumentPickerAdapter.pickMmprojFile()`, compatibility validation, and SQLite v3 persistence with zero duplicate logic).
- Each model card now displays a **Vision Projector (`.mmproj`)** section showing the attached filename, file size, and honest status: **`No projector attached`**, **`Projector attached — Vision not initialized`**, or **`Vision ready`** (strictly when the model is loaded and native multimodal initialization succeeded).
- Added **`Attach mmproj`** / **`Replace mmproj`** and **`Remove mmproj`** controls with loading states (`Attaching…` / `Removing…`), inline success banner, error reporting via the existing `lastError` banner, and guards disabling controls during active inference, model loading, or another projector operation.
- Hardened `importMmprojForModel()` to refuse running during active generation and unlink rejected copied projector files; hardened `removeMmprojFromModel()` to refuse running during active generation, release multimodal resources first if loaded, and unlink orphaned projector files only when not referenced by another installed model.

## Out of Scope (Not Started)
- Stage 8B-2 (Local documents & RAG), Stage 8C (Audio/ASR/TTS), Stage 8D (Video frame understanding), and Stage 8E (Generative media) remain explicitly out of scope.

## On-Device Verification Fixes (iPad Air 5)
- Added `'qwen2vl'` and `'qwen25vl'` to `SUPPORTED_LLAMA_CPP_ARCHITECTURES` (`src/inference/GgufParser.ts`).
- Added `extractPickedFilename()` (`src/models/NativeModelTransfer.ts`) to recover the original filename from `picked.uri` when iPadOS Files omits `picked.name`.
- Preserved decimal version numbers (`qwen2.5`, `3.2`) in `extractSpecificTokens()` (`src/models/VisionSupport.ts`) so local `Qwen2.5-VL-3B` models match their corresponding `mmproj-Qwen2.5-VL-3B-Instruct` projector.
- Formatted the latest user message's `content` as OpenAI-style multimodal parts (`[{ type: 'image_url', image_url: { url } }, { type: 'text', text }]`) in `LlamaRnEngine.complete()` whenever `mediaPaths.length > 0` so `llama.rn@0.13.1` injects `RNLLAMA_MTMD_DEFAULT_MEDIA_MARKER`.

## Physical-Device Verification Status (Stage 8B-1)
- **iPad Status: COMPLETE** — The owner installed the latest unsigned iOS IPA from `feat/stage-8b1-local-vision` on **iPad** and confirmed all Stage 8B-1 workflows working:
  - **`Photos`** picker (native photo gallery selection).
  - **`Browse Files`** picker (native Files document picker selection).
  - Image attachment and thumbnail preview.
  - Image removal before sending.
  - Local vision inference using a compatible GGUF vision model and matching `.mmproj` projector (including automatic `ctxShift: false` reload and multimodal initialization).
  - Existing chat functionality.
- **Android Status**: Physical Android device testing has **not** been performed.

## Known Limitations
- Camera capture is intentionally omitted in Stage 8B-1 (photo library / file picker only).
- Single image per message (`MAX_IMAGES_PER_MESSAGE = 1`) for mobile memory safety.
- `WEBP` and `HEIC`/`HEIF` are explicitly rejected (supported formats: `JPG`, `JPEG`, `PNG`, `BMP`, `GIF`).


## Image Attachment Picker Split (`Photos` vs `Browse Files`)

- **Problem**: The single `"Photo / Library"` button in `ChatComposer` opened the iPadOS Files document picker rather than the native Photos gallery.
- **Changes**:
  - Added `react-native-image-picker@8.3.0` (`package.json`, `package-lock.json`, ambient types in `src/types/ambient.d.ts`) to invoke native `PHPickerViewController` on iOS/iPadOS and the system photo picker on Android via `launchImageLibrary({ mediaType: 'photo', selectionLimit: 1, includeBase64: false, assetRepresentationMode: 'compatible', restrictMimeTypes: ['image/jpeg', 'image/png', 'image/bmp', 'image/gif'] })`.
  - Added `NSPhotoLibraryUsageDescription` to `ios/LocalMindAI/Info.plist` scoping usage strictly to local on-device analysis of the user-selected photo.
  - Added `pickImageFromLibrary()` to `DocumentPickerAdapter` / `NativeDocumentPickerAdapter` and exported `pickImageFromPhotoLibrary()` in `src/models/NativeModelTransfer.ts`. Retained `pickImageFile()` and `pickImageAttachment()` unchanged for `Browse Files`.
  - Both paths share the exact same `validateImageAttachment()` rules (`JPG`/`JPEG`/`PNG`/`BMP`/`GIF`, `MAX_IMAGE_FILE_BYTES = 15 MiB`, rejecting `WEBP`/`HEIC`), local app-storage copying (`localmind_attachments/`), cleanup of rejected copies, preview, removal, and inference lifecycle. User cancellations return `null` without error, and permission denials surface a clear message pointing users to Settings or `Browse Files`.
  - Updated `src/components/ChatComposer.tsx` and `src/screens/ChatScreen.tsx` to expose two distinct, accessible buttons: **`🖼 Photos`** (`onPickFromPhotos` / `handlePickFromPhotos`) and **`📁 Browse Files`** (`onPickFromFiles` / `handlePickFromFiles`).
- **Verification**:
  - Added `__tests__/imagePickerSplit.test.ts` covering routing, cancellation, shared validation/rejection, `NativeDocumentPickerAdapter.pickImageFromLibrary()` options/permission/cleanup behavior, UI wiring, and `Info.plist`.
  - `npm run typecheck`: **PASS** (0 errors).
  - `npm test -- --ci`: **PASS** — **16/16 test suites, 88/88 tests passing**.
  - **Physical-Device Status (Picker Split)**: **COMPLETE on iPad** — Owner installed the latest build and confirmed **`Photos`** picker, **`Browse Files`** picker, image attachment and preview, image removal, local vision inference (compatible vision model + `.mmproj`), and existing chat functionality all work. Android physical device testing has **not** been performed.

---

# Stage 8B-2 — Milestone 1: Document Import & Local File Management

Implemented on branch `feat/stage-8b2-local-documents-rag` (PR #3 remains **Draft**): 2027-01-02

## Scope Implemented (Milestone 1 ONLY)
- **Document picker & import (`src/models/NativeModelTransfer.ts`, `src/documents/DocumentImportService.ts`)**:
  - Added `PickedDocumentFile` and `NativeDocumentPickerAdapter.pickDocumentFiles()` using existing `@react-native-documents/picker@12.1.0` (`mode: 'import'`, `allowMultiSelection: true`, `keepLocalCopy` into `documentDirectory`).
  - Handles cancellation cleanly (`[]`, no error), rejects invalid/unsupported files with clear errors, and never retains temporary picker URIs.
- **Validation & path safety (`src/documents/DocumentValidation.ts`)**:
  - Supported formats: **PDF**, **DOCX**, **TXT**, **MD** (`.md`/`.markdown`), **CSV**, **JSON** (`MAX_DOCUMENT_FILE_BYTES = 50 MiB`).
  - Validates extension, reported MIME type, non-empty size, and lightweight magic-byte header checks (PDF `%PDF-`, DOCX ZIP `PK\x03\x04`, NUL-byte rejection for text formats) without loading full documents into JS memory.
  - Sanitizes filenames to block path traversal and uses collision-safe stored names (`<docId>_<safeName>`).
- **Persistent storage (`src/documents/DocumentStorage.ts`)**:
  - Stores imported files under `DocumentDirectoryPath/localmind_documents/` using native `react-native-fs@2.20.0` copy, stat, 64-byte header read, and SHA-256 hashing.
  - Deduplicates identical content by SHA-256 (reuses existing DB row, deletes extra copy) and cleans up copied files on any validation or SQLite write failure.
- **SQLite migration `v4` (`src/storage/OpSqlitePersistence.ts`, `src/documents/DocumentRepository.ts`, `src/types/index.ts`)**:
  - Bumped `CURRENT_SCHEMA_VERSION` from `3` to `4` (additive migration `add_rag_documents_and_conversation_links`).
  - Added `rag_documents` (unique index on `sha256`) and `conversation_documents` (`PRIMARY KEY (conversation_id, document_id)` with `ON DELETE CASCADE` foreign keys). No chunk or embedding tables added in Milestone 1.
  - Added `OpSqlitePersistence.execute()` pass-through method for relational SQL access.
  - Enforces reference-counted deletion: documents still attached to any conversation cannot be deleted until detached; deleting a conversation removes only its `conversation_documents` links while preserving documents referenced by other conversations.
- **Store & UI (`src/state/useAppStore.ts`, `src/components/DocumentManagerModal.tsx`, `src/components/ChatComposer.tsx`, `src/screens/ChatScreen.tsx`)**:
  - Added minimal Milestone 1 document slice to `useAppStore` (`documents`, `attachedDocumentIds`, `documentRefCounts`, `isImportingDocuments`, `documentError`) sharing one `OpSqlitePersistence` instance. Zero changes to chat/vision inference, model loading, KV cache, or image attachments.
  - Replaced the static `Document` placeholder in `ChatComposer` with an active **`📄 Documents`** button opening `DocumentManagerModal` (import, format badge, size, SHA-256 prefix, ref count, attach/detach, error/retry, delete confirmation). `🖼 Photos`, `📁 Browse Files`, `Audio / Mic (Stage 8C)`, and `Video (Stage 8D)` remain intact.

## Verification Results (Milestone 1)
- **Failure-path, concurrency & warning-visibility hardening (post-review fixes)**:
  - `OpSqlitePersistence` routes `ensureMigrated()`, `setItem()`, all non-read-only `execute()` statements, and `withTransaction()` through the single serialized `runExclusiveWrite()` queue, passing a scoped `tx` executor into `withTransaction((tx) => ...)` to prevent nested deadlocks and interleaved writes.
  - `isReadOnlyQuery()` allows only single-statement `SELECT` queries and explicitly allowlisted read-only `PRAGMA` query forms (no `=`, no mutating/unknown parameterized forms, no multi-statement SQL).
  - `DocumentImportService` tracks duplicate-copy unlink failures explicitly on both existing SHA-256 and concurrent `UNIQUE(sha256)` paths without deleting existing records or masking primary errors.
  - `useAppStore` (`documentWarning`, `clearDocumentWarning`, `splitErrorAndCleanupWarning`) and `DocumentManagerModal` surface non-fatal cleanup warnings separately from errors using `theme.warning` / `theme.warningSoft`, with dismiss support and clearing on new imports and conversation switches.
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors under `strict: true`).
- `npm test -- --ci --no-cache`: **PASS** — **17/17 test suites, 119/119 tests passing** (including failure-path rollback, concurrent write isolation, `setItem()`/PRAGMA serialization, duplicate cleanup tracking, warning propagation/dismissal, stale async conversation-switch status guards, and Stage 8B-1 image picker regression guards). Updated `__tests__/localVisionStage8b1.test.ts` schema assertions from `toBe(3)` to `toBeGreaterThanOrEqual(3)` / `toBe(CURRENT_SCHEMA_VERSION)` to accommodate additive `v4`.
- **Platform verification status:** **Not yet physically tested on iPad or Android hardware** for Stage 8B-2 Milestone 1 document import UI/picker behavior (Android physical verification has not yet been performed).

## Out of Scope / Not Implemented (Later Milestones)
- Text extraction (PDF/DOCX/CSV/TXT/MD/JSON), OCR, chunking, `EmbeddingEngine`, embedding model downloads, vector storage, similarity/hybrid retrieval, RAG prompt construction, context injection, and source citations.
