# LocalMind AI — Stage 8B-2 Phase 0: Local Documents & RAG Architecture Audit

- **Repository:** `surfrpt1/localmind-ai`
- **Base branch:** `main` (`ccaf8ab56abbbdce64d99cb1371f6f7058212757`)
- **Date:** 2027-01-02
- **Phase:** Phase 0 — Architecture Audit & Technical Design **only** (no implementation, no dependency changes, no new branch created)
- **Primary physical target:** iPad Air 5 (Apple M1, 8 GB RAM, iPadOS)

---

## 1. Current Architecture Findings

### Baseline Health on Merged `main` (`ccaf8ab`)
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors under `strict: true`).
- `npm test -- --ci --no-cache`: **15/16 suites, 84/88 tests PASS; 1 suite failing (`__tests__/imagePickerSplit.test.ts`, 4 tests)**:
  - All 4 tests inside `NativeDocumentPickerAdapter.pickImageFromLibrary` fail with `SyntaxError: Unexpected token ':'` at `node_modules/react-native-fs/FS.common.js:30` because `jest.resetModules()` + `jest.doMock('react-native-fs', ...)` runs inside `beforeEach` while Jest's Babel transform ignores `node_modules/react-native-fs`.
  - When run in isolation (`npx jest __tests__/imagePickerSplit.test.ts --no-cache`), the suite passes 16/16; on GitHub Actions `CI — Typecheck & Tests` (`ccaf8ab` / `589fd3c`), the suite passed. **Action needed before Stage 8B-2 feature work:** fix mock hoisting/isolation in `__tests__/imagePickerSplit.test.ts` (outside this Phase 0 audit).
- `npm run lint`: **Not configured** (no ESLint configuration file exists in the repository).

### Installed Stack (`package.json`)
| Package | Version | Role |
| --- | --- | --- |
| `react-native` | `0.89.1` (New Architecture) | Cross-platform shell |
| `llama.rn` | `0.13.1` | Local GGUF inference, vision (`mmproj`), **embeddings & rerank** |
| `@op-engineering/op-sqlite` | `19.1.1` | Persistent SQLite (`Scalar` supports `ArrayBuffer` / `ArrayBufferView` BLOBs) |
| `@react-native-documents/picker` | `12.1.0` | Native Files/Document picker (`keepLocalCopy` into `documentDirectory`) |
| `react-native-fs` | `2.20.0` | File I/O, chunk/header reading, local directory management, SHA-256 hashing |
| `react-native-image-picker` | `8.3.0` | Native Photos picker (`PHPickerViewController` / Android system photo picker) |
| `zustand` | `5.1.1` | Client state management (`src/state/useAppStore.ts`) |
| `typescript` | `5.7.3` | Strict static typing |

### Existing Integration Points Audited
- **Composer placeholder (`src/components/ChatComposer.tsx:45–54`):**
  - `PLANNED_MODALITIES` explicitly marks `{ kind: 'document', label: 'Document', stage: 'Stage 8B-2', detail: 'PDF, TXT, MD, DOCX, CSV, JSON' }`.
  - Audio (`Stage 8C`) and Video (`Stage 8D`) remain separate planned items and must stay untouched.
- **Attachments & message lifecycle (`src/state/useAppStore.ts`, `src/types/index.ts`):**
  - Currently `pendingAttachments` is typed as `ImageAttachment[]` with `MAX_IMAGES_PER_MESSAGE = 1`.
  - `sendMessage()` stores metadata-only attachments in `messages.attachments_json` (no base64 blobs in Zustand or SQLite).
  - `deleteConversation()` already demonstrates safe reference-counted file cleanup (only deletes local attachment files not referenced by any remaining conversation).
- **Model Library & GGUF parser (`src/inference/GgufParser.ts`):**
  - `SUPPORTED_LLAMA_CPP_ARCHITECTURES` lists LLM/VLM families (`llama`, `qwen2`, `qwen2vl`, `qwen25vl`, `qwen2moe`, `qwen3`, `qwen3moe`, `gemma`, `gemma2`, `gemma3`, `mistral`, `mistral3`, `phi2`, `phi3`, `deepseek`, etc.).
  - **Gap:** Embedding architectures (e.g., `bert`, `nomic-bert`, `jina-bert-v2`, `qwen2` embedding variants) are not yet explicitly tagged with a model role (`'chat' | 'embedding' | 'reranker'`).
- **SQLite persistence (`src/storage/OpSqlitePersistence.ts`):**
  - `CURRENT_SCHEMA_VERSION = 3` (`v1`: `schema_migrations`, `kv_store`, `conversations`, `messages`, `installed_models`, `benchmarks`; `v2`: `download_tasks`; `v3`: `messages.attachments_json`, `installed_models.mmproj_json`).
  - `PRAGMA foreign_keys = ON;` is enforced inside `ensureMigrated()`.
  - `@op-engineering/op-sqlite@19.1.1` supports `ArrayBuffer` / `ArrayBufferView` BLOBs (`node_modules/@op-engineering/op-sqlite/lib/typescript/src/types.d.ts:1`) as well as transactions and `executeBatch`.
  - `LocalDatabase.ts` currently uses `KeyValuePersistence` (`getItem`/`setItem`) for JSON blobs, whereas relational RAG tables (documents, chunks, embeddings) must query `OpSqlitePersistence` directly via SQL instead of loading all chunks into memory as JSON.
- **Inference engine (`src/inference/LlamaRnEngine.ts`):**
  - Owns a single `LlamaContext` for chat/vision generation (`loadModel`, `initMultimodal`, `complete`, `stopGeneration`, `clearContext`, `unloadModel`, `dispose`).
  - **Architectural principle:** Do **not** multiplex document embedding calls onto the active chat/vision `LlamaContext`. Use a separate, short-lived `EmbeddingEngine` (or lazily loaded dedicated `LlamaContext`) so chat KV cache, `ctxShift`, and vision projector state remain isolated and untouched.

---

## 2. Recommended Document Extraction Libraries

All extraction runs **100% locally on-device** with zero network calls or backend services.

| Format | Recommended Approach | License | Offline / RN Compatibility | Page / Section Tracking | Notes & Limitations |
| --- | --- | --- | --- | --- | --- |
| **TXT** | Built-in `react-native-fs` chunked read + UTF-8/BOM normalizer | Built-in (MIT) | iOS & Android | Byte/line offsets & blank-line paragraph sections | Stream/read in slices (e.g., 256 KiB) to avoid large string spikes. |
| **Markdown (`.md`)** | Built-in pure-TS parser + `react-native-fs` | Zero extra deps | iOS & Android | Heading hierarchy (`#`–`######`) & section titles | Strip/preserve fenced code blocks cleanly; zero extra native code. |
| **JSON (`.json`)** | Built-in `JSON.parse` (with file-size guard, e.g., ≤ 20 MiB) + recursive key-path flattener | Built-in | iOS & Android | JSON path breadcrumbs (e.g., `$.settings.theme`) | Stream/reject oversized or malformed JSON cleanly with clear user error. |
| **CSV (`.csv`)** | `papaparse` (`5.7.x`, zero deps, RFC 4180 compliant) | MIT | Pure JS — iOS & Android | Header row + row ranges (e.g., `rows 1–50`) | Properly handles quoted newlines/commas; chunk by row groups repeating header row. |
| **DOCX (`.docx`)** | `mammoth` (`extractRawText` / `convertToHtml`) | BSD-2-Clause | JS — verify Buffer/ArrayBuffer polyfill on RN Hermes | Heading styles (`h1`–`h6`) & paragraph index | **Caveat:** DOCX has no fixed page breaks without layout rendering; `mammoth` does not extract headers/footers. Test Hermes compatibility & bundle impact in Milestone 2; fallback: lightweight `jszip` + `word/document.xml` extractor. |
| **PDF (`.pdf`)** | **Native per-page extractor** using **PDFKit** (iOS/iPadOS) and **PdfBox-Android** (Android) (either thin in-repo TurboModule/NativeModule or audited `react-native-pdf-text-extractor` fork) | Apache-2.0 / MIT (verify exact repo license before adopting) | Native, offline, per-page streaming | **Exact 1-indexed page numbers** (`page 1..N`) | **Best choice over PDF.js** because PDFKit is built into iPadOS (zero binary bloat, fast M1 native code) and avoids WebView/worker memory overhead. Must detect encrypted/password-protected PDFs and scanned image-only PDFs (report *"Scanned PDF — OCR not yet supported in Stage 8B-2"* instead of failing silently). |

**Why reject cloud/WebView-heavy options:**
- Cloud APIs violate the offline privacy guarantee.
- Embedding full PDF.js + canvas worker in a hidden WebView adds significant RAM overhead on 8 GB iPad Air 5 and complicates large multi-hundred-page PDFs.

---

## 3. Embedding API Findings in `llama.rn@0.13.1`

Verified directly against installed `node_modules/llama.rn/src/` and `lib/typescript/`:

1. **Embedding IS natively supported over JSI (no upgrade required):**
   - `LlamaContext.embedding(text: string, params?: EmbeddingParams): Promise<NativeEmbeddingResult>` (`src/index.ts:1082–1090`)
     - Calls JSI `llamaEmbedding(contextId, text, params || {})`, which returns `{ embedding: Float32Array }` (`src/jsi.ts:73–77`).
     - Public wrapper converts `Float32Array` to `number[]` (`Array.from(embedding)`).
   - `context.parallel.embedding(text: string, params?: EmbeddingParams)` (`src/index.ts:592–612`)
     - Non-blocking queued embedding via `llamaQueueEmbedding` (`src/jsi.ts:208–211`).
2. **Initialization parameters (`src/index.ts:260, 281, 1638, 1743`, `src/types.ts:181, 217–218`):**
   - `embedding?: boolean` — must be `true` when initializing an embedding context.
   - `pooling_type?: 'none' | 'mean' | 'cls' | 'last' | 'rank'` — matches the embedding model's pooling metadata.
   - `embd_normalize?: number` — e.g., `2` for L2 normalization (so cosine similarity simplifies to dot product).
3. **Optional Rerank API (`src/index.ts:1092–1106`, `src/types.ts:646, 963–967`):**
   - `context.rerank(query: string, documents: string[], params?: RerankParams)` is also present in `llama.rn@0.13.1` (requires a reranker model initialized with `pooling_type: 'rank'` and `embedding: true`). Keep as **optional / post-MVP** to avoid extra model downloads on mobile.
4. **Key caution:**
   - Do **not** call `embedding()` on a chat model loaded for generation unless explicitly re-initialized with `embedding: true` — generative LLMs produce poor retrieval embeddings and toggling `embedding` interferes with generation KV state. Always use a dedicated small embedding GGUF model.
   - Note that `LlamaContext.embedding()` converts the native `Float32Array` to JS `number[]`; for persistence and fast dot-product search we should convert immediately back into `Float32Array` (4 bytes/float) before storing as SQLite `BLOB`.

---

## 4. Recommended Embedding Model Strategy

No model is downloaded automatically; the user imports a compatible embedding GGUF via Model Library (or opts into an explicit HF download).

| Model (GGUF) | Quant / Size | Vector Dim | Context Limit | Required Prefix | License | Assessment |
| --- | --- | --- | --- | --- | --- | --- |
| **`Mozilla/all-MiniLM-L6-v2-GGUF`** | `Q8_0`: **25.3 MB** / `F16`: **46.2 MB** | 384 | 512 (trained on 256) | None | Apache-2.0 | **Best ultra-light fallback / low-RAM Android option.** Very fast; lower English retrieval quality than BGE/Nomic. Older `llama.cpp` WordPiece tokenizers had issues with Indic/Hangul scripts (English & Latin unaffected). |
| **`BAAI/bge-small-en-v1.5` (GGUF)** | ~34–67 MB (33.4M params) | 384 | 512 tokens | Query: `Represent this sentence for searching relevant passages: ` (optional) | MIT | **Best balanced default for English RAG on mobile.** Strong MTEB English retrieval (`53.86` vs MiniLM `42.92`), tiny 384-dim vectors (1.5 KB/chunk). |
| **`nomic-embed-text-v1.5-GGUF`** | `Q4_K_M`: **81 MiB** / `Q8_0` or `F16`: **140 MiB** | 768 (Matryoshka: 512/256) | 8,192 (llama.cpp default 2,048 w/o YaRN) | `search_query: ` and `search_document: ` (**mandatory**) | Apache-2.0 | **Best quality / long-chunk option for iPad Air 5 (8 GB).** Slight extra RAM (+80–140 MiB) and 2x vector size (3 KB/chunk at 768d) unless truncated to 256/512 dims. |

**Recommendation:**
- Store `embedding_model_id`, `embedding_dim`, and `prefix_mode` in SQLite alongside every embedding vector so the app **never compares vectors from mismatched models or dimensions**.
- If the user switches embedding models, mark existing documents as `reindex_required` and offer explicit one-tap re-indexing.
- **No silent downloads:** Model Library gets a clear **Embedding Model** role filter (`chat` vs `embedding`) reusing the existing `importGgufViaPicker()` / HF download flow.

---

## 5. Proposed Database Schema (SQLite Migration `v4`)

Backward-compatible additive migration on top of `LOCALMIND_MIGRATIONS` (`CURRENT_SCHEMA_VERSION` `3 → 4`). Leaves all existing `conversations`, `messages`, `installed_models`, `benchmarks`, and `download_tasks` tables intact.

```sql
-- Migration v4: add_rag_documents_and_embeddings
CREATE TABLE IF NOT EXISTS rag_documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  format TEXT NOT NULL,               -- 'pdf' | 'txt' | 'md' | 'docx' | 'csv' | 'json'
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,            -- app-managed path in localmind_documents/
  file_size_bytes INTEGER NOT NULL,
  sha256 TEXT,
  page_count INTEGER,                 -- PDF page count, NULL if unpaginated
  chunk_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,               -- 'imported' | 'extracting' | 'chunking' | 'embedding' | 'ready' | 'failed' | 'reindex_required'
  error_message TEXT,
  embedding_model_id TEXT,
  embedding_dim INTEGER,
  imported_at TEXT NOT NULL,
  indexed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rag_document_chunks (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  token_estimate INTEGER NOT NULL,
  page_number INTEGER,                -- 1-indexed for PDF; NULL otherwise
  section_title TEXT,                 -- Markdown/DOCX heading, CSV row range, or JSON path
  char_start INTEGER,
  char_end INTEGER,
  FOREIGN KEY (document_id) REFERENCES rag_documents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_doc
  ON rag_document_chunks(document_id, chunk_index);

CREATE TABLE IF NOT EXISTS rag_chunk_embeddings (
  chunk_id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding_blob BLOB NOT NULL,       -- raw Float32Array (little-endian), 4 * dimensions bytes
  FOREIGN KEY (chunk_id) REFERENCES rag_document_chunks(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES rag_documents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rag_embeddings_doc_model
  ON rag_chunk_embeddings(document_id, model_id);

CREATE TABLE IF NOT EXISTS conversation_documents (
  conversation_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  attached_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, document_id),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES rag_documents(id) ON DELETE CASCADE
);
```

- **Cascade safety:** `PRAGMA foreign_keys = ON` is already enforced in `OpSqlitePersistence.ensureMigrated()`. Deleting a row from `rag_documents` automatically deletes its `rag_document_chunks`, `rag_chunk_embeddings`, and `conversation_documents` links. Disk cleanup removes the file in `localmind_documents/` after SQL deletion succeeds.
- **Storage footprint:** 1,000 chunks × 384 floats × 4 bytes ≈ **1.46 MiB** BLOB storage (or **2.93 MiB** for 768 dims). Even 10,000 chunks easily fit in SQLite (< 30 MiB) without needing an external vector DB or native `sqlite-vec` C extension.
- **Optional lexical fallback:** Avoid assuming SQLite FTS5 is compiled on both platforms until runtime-verified (`SELECT sqlite_compileoption_used('ENABLE_FTS5')`); implement pure-JS BM25/keyword scoring over scoped document chunks as a reliable baseline for exact term matching.

---

## 6. Proposed RAG Pipeline

### Data Flow
```text
User picks file (iOS Files / Android SAF via @react-native-documents/picker)
  → Copy into app-managed localmind_documents/ + compute SHA-256 + validate size/format
  → Insert rag_documents (status='imported')
  → Background/sequential indexing job (separate from active chat generation):
      1. Extract text page-by-page / section-by-section (status='extracting')
      2. Normalize whitespace, preserve page_number / section_title
      3. Chunk text with configurable size & overlap (status='chunking')
      4. Persist chunks in SQLite transaction (never hold full doc + all embeddings in RAM)
      5. Load dedicated EmbeddingEngine (LlamaContext with embedding:true, pooling_type)
      6. Embed chunks in small batches, store Float32Array BLOBs (status='embedding')
      7. Release EmbeddingEngine if memory headroom is tight
      8. Update status='ready', chunk_count, indexed_at
  → On Chat sendMessage() when documents are attached to conversation:
      1. Embed user query (with model-required query prefix if any)
      2. Load candidate embeddings scoped to attached document_ids & matching model_id
      3. Compute dot-product (L2-normalized cosine similarity) + optional keyword boost
      4. Select top-K chunks within token budget (default K=4, max ~1,200 context tokens)
      5. Inject clearly delimited context block + citation instructions into prompt
      6. Stream local LLM answer via existing LlamaRnEngine.complete()
      7. Persist retrieved CitationRef[] metadata on the assistant message for transparent UI display
```

### Chunking Strategy
- **Defaults:**
  - `chunkSizeChars ≈ 1,600` (~350–450 tokens; safely fits `bge-small-en-v1.5` 512-token limit and `nomic-embed-text-v1.5` with room for task prefix).
  - `chunkOverlapChars ≈ 240` (~15% overlap).
  - For `all-MiniLM-L6-v2` (256-token effective training window), dynamically cap at `~900` chars.
- **Boundary-aware splitting:** Prefer splitting on Markdown/DOCX headings → blank lines (paragraphs) → sentence boundaries → word boundaries. Never split across PDF page boundaries silently without recording primary `page_number`.
- **CSV / JSON rules:** Chunk CSV by groups of rows while prepending the header row to every chunk; chunk JSON by top-level entries/objects with key-path prefixes.

### Retrieval & Hybrid Scoring
- **Scoped by default:** Only search documents explicitly attached to the current conversation (unless user enables a global library toggle).
- **Exact scan speed:** Dot product over 5,000 × 384 `Float32Array` vectors in JS/Hermes takes only a few milliseconds — zero approximate-index complexity needed at mobile scale.
- **Hybrid option (post-basic cosine):** Weighted combination (e.g., `0.75 * normalizedCosine + 0.25 * lexicalScore`) helps medical/legal/code terms, part numbers, and exact acronyms.
- **Minimum similarity threshold:** Filter out low-relevance chunks so the model doesn't hallucinate from unrelated documents when no match exists; show *"No relevant passages found in attached documents"* honestly.

### Context Injection & Source Citations
- Inject retrieved chunks into the prompt with explicit numbered markers:
  ```text
  Use the following local document excerpts to answer the user's question. Cite sources using [1], [2], etc. If the excerpts do not contain the answer, say so clearly.

  [1] report.pdf (p. 4):
  <chunk text>

  [2] notes.md (§ Installation):
  <chunk text>
  ```
- Persist structured `citations: CitationRef[]` (`chunkId`, `documentId`, `fileName`, `pageNumber`, `sectionTitle`, `score`, `snippet`) on the assistant `ChatMessage` so users can tap `[1]` to inspect the exact excerpt and page/section locally.
- **Safety:** Guard against prompt-injection text inside imported documents by clearly separating untrusted document excerpts from system instructions and never allowing retrieved text to trigger tool calls.

### UI / UX Plan
- **Document Library** (new sub-tab or section inside `ModelsScreen` / dedicated `DocumentsScreen` modal): import files, view status chips (`Importing`, `Extracting`, `Embedding 12/48`, `Ready`, `Failed`, `Re-index Needed`), inspect chunk/page count & size, retry failed indexing, re-index, and delete.
- **ChatComposer tray:** Upgrade `{ kind: 'document', stage: 'Stage 8B-2' }` to active **Document** picker once indexing & retrieval actually work (keep **Audio** / **Video** as planned). Show attached doc chips above the composer.
- **Transparency:** While retrieving, show `"Searching attached documents…"` status; on assistant replies, show compact collapsible **Sources (N)** chips linking to file name, page/section, similarity score, and snippet.
- **Honest gating:** Do not advertise RAG as active until an embedding model is imported and at least one document is indexed (`status = 'ready'`).

---

## 7. iPad Air 5 (Apple M1, 8 GB RAM) Performance & Memory Estimates

- **Typical chat budget:** ~4.5–5.5 GB peak (e.g., 3B–4B Q4_K_M / Q5_K_M LLM + KV cache + iOS Jetsam 384 MiB safety margin + UI).
- **Embedding model overhead:**
  - `bge-small-en-v1.5` (33M, Q8_0/F16): **~60–120 MiB** runtime RAM.
  - `nomic-embed-text-v1.5` (137M, Q4_K_M/Q8_0): **~130–250 MiB** runtime RAM.
- **Concurrency rule:**
  - **Indexing** should either run **before** loading a large chat LLM or prompt the user / check `DeviceProfile` RAM headroom before co-loading both contexts simultaneously. On an 8 GB iPad Air 5 with a 3B Q4/Q5 model, a tiny 33M embedding model usually fits, whereas co-loading alongside a 7B/8B model risks Jetsam termination.
  - **Safe default:** Run indexing serially in batches (`yield` between chunks so UI stays responsive), persist after every batch for crash/cancel resume, and **unload the embedding `LlamaContext` automatically** after indexing completes when free RAM is below threshold.
- **Thermal & battery:** Throttle long indexing jobs (e.g., 300+ page PDFs) with cancellation/pause controls and keep CPU thread count conservative (`min(4, cores)`).

---

## 8. Android Compatibility Considerations

- **Native PDF extraction:** `PdfBox-Android` runs offline without Google Play Services; test memory usage on large PDFs with `MemoryUsageSetting.setupTempFileOnly()` or page-by-page extraction to avoid OOM under Android LMK.
- **Document URIs:** `@react-native-documents/picker` returns `content://` URIs copied via `keepLocalCopy` into `documentDirectory`, matching the verified Stage 8B-1 file-copy path.
- **Embedding model choice:** On 4–6 GB RAM Android phones, prefer `bge-small-en-v1.5` or `all-MiniLM-L6-v2` (`Q8_0`, 25 MB) and **never** co-load the embedding context with a large chat LLM.
- **Verification note:** Physical Android device testing has **not** been performed in this repository to date and must be explicitly planned in Stage 8B-2 testing before claiming Android device verification.

---

## 9. Security & Offline Guarantees

- Zero cloud AI APIs, zero external document uploads, zero telemetry, zero silent model downloads.
- All imported files stay inside app-managed sandbox storage (`localmind_documents/`), excluded from backups if desired, and deleted cleanly when the user removes a document.
- Malformed, encrypted, oversized, or unsupported files fail gracefully with descriptive errors and remove any partially copied files.
- Prompt injection mitigation: retrieved excerpts are delimited as untrusted reference text and cannot modify system policies or invoke app actions.

---

## 10. Risks & Unresolved Questions

1. **Baseline test quirk on `main` (`__tests__/imagePickerSplit.test.ts`):** Fails 4 tests under full-suite `jest --ci --no-cache` due to `react-native-fs` Flow syntax in `node_modules` when `jest.resetModules()` runs. Needs a clean mock fix before adding Stage 8B-2 tests.
2. **PDF native module choice:** Decide between adding a thin in-repo iOS `PDFKit` + Android `PdfBox-Android` native module vs. vetting a third-party package (`react-native-pdf-text-extractor` maintenance, New Architecture TurboModule support, and license).
3. **`mammoth` on React Native Hermes:** Needs spike verification for `Buffer`/`ArrayBuffer` and bundle size; fallback is a minimal ZIP + XML text extractor for `word/document.xml`.
4. **Scanned / image-only PDFs:** Text extraction returns empty text; OCR (Apple Vision / Tesseract) is explicitly **out of scope** for Stage 8B-2 unless requested later.
5. **Dual-context memory on 8 GB iPad Air 5:** Confirm whether `LlamaContext` co-loading (e.g., 3B LLM + `bge-small-en-v1.5`) stays comfortably beneath iOS Jetsam limits on real hardware, or whether automatic unload/reload on query embedding is preferable.
6. **Multilingual / Indic text embeddings:** Note `llama.cpp` WordPiece tokenizer caveats for non-Latin scripts on older BERT-style models; confirm behavior for users indexing non-English documents.
7. **SQLite FTS5 availability:** Verify whether `@op-engineering/op-sqlite@19.1.1` ships with FTS5 enabled on both iOS and Android before relying on FTS5; fall back to pure-JS lexical scoring if absent.

---

## 11. Proposed Implementation Stages (Independently Testable Milestones)

1. **Milestone 0 — Test Hygiene & Branch Setup** (after PM approval):
   - Create `feat/stage-8b2-local-documents-rag` from `main` (`ccaf8ab`).
   - Fix `react-native-fs` mock isolation in `__tests__/imagePickerSplit.test.ts` so full-suite `jest --ci --no-cache` is 16/16 locally and on CI.
2. **Milestone 1 — Document Import & Local File Management**:
   - SQLite `v4` migration (`OpSqlitePersistence.ts`), `localmind_documents/` copy/SHA-256/validation, deletion cascade, unit tests.
3. **Milestone 2 — Text Extraction & Metadata**:
   - TXT, Markdown, JSON, CSV (`papaparse`), DOCX (`mammoth` or lightweight XML fallback), and native PDF (PDFKit / PdfBox-Android) behind a shared `DocumentExtractor` interface.
   - Graceful handling of encrypted, scanned, malformed, and oversized files. Unit tests with real fixture samples.
4. **Milestone 3 — Chunking & Incremental Indexing**:
   - Boundary-aware chunker preserving `page_number` and `section_title`, configurable size/overlap, resumable/cancellable SQLite persistence.
5. **Milestone 4 — Local Embeddings & Retrieval**:
   - `EmbeddingEngine` wrapping `llama.rn@0.13.1` (`embedding: true`, `pooling_type`, `embd_normalize: 2`), Model Library `embedding` model role, `Float32Array` BLOB storage, cosine/dot-product + lexical fallback retrieval, mismatch detection.
6. **Milestone 5 — Context Injection & Source Citations**:
   - Scoped query retrieval in `sendMessage()`, token-budgeted context assembly, prompt-injection delimiters, structured `citations` persisted on assistant messages.
7. **Milestone 6 — UI Integration, CI Builds & Physical iPad Verification**:
   - Document Library UI, indexing progress/cancel/retry, active `ChatComposer` Document picker, collapsible source citation chips, fresh unsigned iOS IPA + Android debug APK builds, physical iPad Air 5 testing (Android physical testing tracked separately).

---

## 12. Testing & Acceptance Criteria

- **Automated unit & integration tests (all stages):**
  - Migration `v3 → v4` preserves all existing Stage 8A/8B-1 records and enforces `ON DELETE CASCADE`.
  - Extractors pass fixtures for PDF (multi-page, encrypted, scanned/empty), TXT, Markdown, DOCX, CSV (quoted commas/newlines), and JSON (nested paths, malformed).
  - Chunker respects max size, overlap, heading/paragraph boundaries, and page references.
  - Embedding engine mocks verify `embedding: true`, `pooling_type`, mandatory prefixes (`nomic-embed-text-v1.5`), `Float32Array` round-trip fidelity, and model-mismatch rejection.
  - Retrieval returns accurately ranked top-K chunks scoped strictly to attached documents; unrelated queries return empty under threshold.
  - Document deletion removes DB rows, chunks, embeddings, conversation links, and disk file cleanly.
  - Text-only chat, vision (`.mmproj`), Photos, and Browse Files regression tests remain 100% passing.
- **Physical iPad Air 5 acceptance criteria (before merging Stage 8B-2):**
  - Import & index a real multi-page PDF, Markdown, DOCX, CSV, JSON, and TXT offline.
  - Ask grounded questions and verify accurate answers with clickable page/section citations.
  - Verify no external network activity, responsive UI during indexing, safe memory headroom alongside a loaded chat model, and clean deletion.
