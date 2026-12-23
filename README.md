## V0.29.91 Result Loop & Prefix Diagnostics

Detect repeated failed client tool actions and advise the model to change strategy while continuing the original task. Enabled by default, advisory only (no hard stop). Stable historical notices minimize prefix disruption. Hash-only ingress/egress attribution and append-only suppression default on; raw capture is opt-in and sensitive. Explicit Safeguards requests are not modified by loop detection.

See [configuration, events and limitations](docs/RESULT_LOOP_PREFIX_DIAGNOSTICS_v0.29.91.md).

## V0.29.90 Compact Token Budget

The dedicated Compact worker no longer forces a 16,384-token output budget.

```dotenv
COMPACT_MAX_OUTPUT_TOKENS=0
```

- Default **0** follows the client's positive `max_tokens`; an omitted field remains omitted (the backend may default or reject). A positive value explicitly **replaces** the client's Compact output budget, rather than imposing a ceiling or changing the context window.
- Optional route JSON integer `compact_max_output_tokens` overrides the global setting when Compact uses that route. Explicit zero follows the client even when the global value is positive. `compact_use_route=false` still selects the complete Base configuration and the global budget, not the matched alias's override.
- Applies only to recognized Claude Code Compact inference on `/v1/messages`, including the dedicated vLLM/Ollama worker, effective Base/Route and safeguards-native/local Compact paths. Token counts, ordinary generation, classifier requests and other workers retain their original limits.
- The dedicated worker rejects an explicitly token-truncated summary and invokes the existing Base fallback without exposing the partial summary as a successful result. Routed/transparent responses preserve an upstream token-limit stop reason (`max_tokens` for Anthropic, including translated OpenAI `length`); they do not retry or pretend the summary completed. The client receives the real stop reason and any partial output from streaming routed inference.
- Backend limits and thinking budgets still apply. There is no automatic output-budget increase, context-window change, or guarantee that a real model produces a complete summary.

See [configuration and fallback behavior](docs/COMPACT_TOKEN_BUDGET_v0.29.90.md).

## V0.29.89 candidate

See [compatibility changes and limitations](change_log/V0.29.89-Reasoning_Compatibility.md). Set `REASONING_COMPAT_MODE=deepseek_v41` explicitly for DeepSeek V4.1 routes.

# VLLM-CC-TOOLS-PROXY

## V0.29.88 Auto Mode Cache Compatibility

See [configuration and limitations](docs/AUTO_MODE_CACHE_v0.29.88.md). Explicit classifier alias opt-in, model-scoped prefix registry, local review evidence ordering and cache usage accounting.

## V0.29.87 Backend-agnostic Prefix Stabilizer

The Claude Code Messages ingress can now restore the last proven-equivalent reminder layout for an identified session **before** local/native Safeguards, Runtime Clock and media processing. The same stage is used by Messages token counting and inference regardless of the selected backend.

```dotenv
PREFIX_STABILIZATION_ENABLED=true
PREFIX_STABILIZATION_MODE=safe
```

- `safe` restores only standalone, byte-identical reminder tags in the same order, role, message scope and opaque content anchors. It repairs outer LF/CRLF drift and splitting/merging/repartitioning of adjacent reminder-only blocks. It never moves instructions across message/role boundaries, edits changed reminders, removes arbitrary tags, or changes tool arguments, media, cache-control or permission metadata. A changed top-level system or the first divergent history message stops restoration beyond that point.
- `audit` reports proven candidates without rewriting; `off` or `PREFIX_STABILIZATION_ENABLED=false` disables state and normalization. A compact count probe does not reset state; an actual compact request clears the old baseline. Anonymous requests do not share state. The bounded, process-local registry stores hashes and layout delimiters, not raw prompt bodies, and is cleared on restart.
- Independently of mode, the Anthropic-to-OpenAI adapter now preserves each historical system/developer message in its original position instead of hoisting it into a leading system prompt. Dedicated vLLM and Ollama compact also retain these messages instead of omitting them. This supersedes the historical v0.29.74 hoisting behavior. Unsupported non-text system contents fail explicitly; backends whose templates reject late system/developer roles may still reject such requests.
- Existing Compact routing, wildcard route matching, Safeguards, media budgets and model selection remain unchanged. Direct public Chat Completions and tokenizer forwarding are not normalized; reverse OpenAI-to-Anthropic conversion still rejects unsupported inline instruction roles.
- No new dependency or persistent storage. This is a prompt-prefix stability improvement, not a guarantee of GPU cache hits or a mechanism to strip tags emitted by a model.

See [configuration and operating boundaries](docs/PREFIX_STABILIZATION_v0.29.87.md) and [release notes](change_log/V0.29.87-Prefix_Stabilizer.md).

## V0.29.86 Local Safeguards Reviewer

The Proxy can now generate Claude Code `dangerous_tool_use` results by calling an independently configured reviewer, while the main model continues using its existing Anthropic or OpenAI route. Enable it explicitly:

```dotenv
SAFEGUARDS_MODE=local
SAFEGUARDS_REVIEW_URL=http://host.docker.internal:8001
SAFEGUARDS_REVIEW_MODEL=YOUR_REVIEWER_MODEL_ID
SAFEGUARDS_REVIEW_PROTOCOL=openai
```

Replace the example URL/model with a real reviewer deployment. `SAFEGUARDS_REVIEW_API_KEY` is optional and never inherits inbound, Base or route credentials. Both reviewer protocols are supported; the default mode remains `passthrough` for providers that already return native reviews.

- Local reviews cover each complete client tool call and run **before** Proxy-managed Web/ToolSearch execution. Multiple calls are classified together with separate, strictly validated verdicts for their exact IDs.
- JSON responses and final SSE deltas contain `safeguard_results`. Stream completion waits for the review; malformed streams cannot emit a successful completion.
- Timeouts, queue saturation, unknown/missing verdicts, malformed JSON and truncated arguments never become approvals. Review requests have independent concurrency, queue, deadline and input/output limits, with no tools, recursive safeguards or automatic retries.
- Original user authorization stays separate from summaries, reminders, tool results and generated continuations. Bounded historical evidence preserves initial/latest user instructions; pending action arguments are not clipped.
- Local mode retains the regular compact, media, runtime-context and managed-tool pipelines. It supports `compact_use_route=false`, dedicated compact and Base fallback; text-only summaries need no classifier call.
- Native server execution outside the Proxy's Web/ToolSearch bridges is rejected in local mode before generation. Native providers that already perform such checks should use `passthrough`. Unknown upstream review metadata is not overwritten by a local verdict.
- Case-insensitive `*` route matching from v0.29.85 remains in place. No new package dependency is required.

This is third-party protocol compatibility. Automated tests use local mock HTTP providers; they do not certify a model's safety judgments or guarantee support in a particular Claude Code release. See [configuration, failure behavior and deployment](docs/LOCAL_SAFEGUARDS_v0.29.86.md) and [v0.29.86 changes](change_log/V0.29.86-本地Safeguards審查.md).

## V0.29.85 Wildcard Routes and Safeguards Pass-through

`VLLM_MODEL_ROUTES` and `VLLM_MODEL_ROUTING_FILE` now match model aliases **without case sensitivity**, including `*` patterns. For example, `claude-opus-*` accepts `claude-opus-5-5`, `CLAUDE-OPUS-5-5`, and later concrete version names. No new ENV is required.

- Match the whole name. Only `*` is special, matching zero or more characters; regex punctuation, `?`, and brackets remain literal.
- Priority is exact name, then the wildcard with more fixed characters, then fewer wildcard groups, then configuration order. `*` is the final catch-all; a missing model cannot match it. Existing unknown-model reject/fallback behavior follows when nothing matches.
- Case-equivalent definitions, including equivalent consecutive-star patterns, fail startup with a conflict error. The upstream model ID and credentials retain their original case. Client-facing response `model` retains the actual requested name and spelling, never the matched pattern in place of that name.
- Messages, Chat Completions, token counts, compact and vision policies share the matcher. `compact_use_route=false` still chooses the complete `VLLM_BASE_*` route, ahead of a dedicated Compact configuration.
- `/v1/models` lists only concrete aliases. Patterns cannot enumerate model versions; retain a concrete alias for clients that need a picker. A wildcard-only configuration returns an empty catalog while concrete requests still route successfully.

Requests with a nonempty `safeguards` array have a dedicated native Anthropic path. It forwards the beta header and opaque review context, preserves JSON/SSE `safeguard_results` and tool-use IDs, and performs no Proxy-managed tool execution or response repair. An OpenAI-protocol route returns an explicit `400` naming `safeguards`; it does not silently remove the request. Existing SSE collection/re-emission also retains genuine review metadata.

**This release transports a real upstream review; it does not add a classifier to local models or guarantee Claude Code Auto mode support.** Missing, unsupported, or flagged results are not changed into approvals. Ordinary requests without safeguards retain their existing compact, media, runtime-context and managed-tool paths. Safeguarded requests intentionally skip those transformations so the reviewed conversation and actions remain intact; their upstream must accept their original content.

See [routing examples and safeguards boundaries](docs/ROUTE_PATTERNS_AND_SAFEGUARDS_v0.29.85.md) and [release verification](change_log/V0.29.85-路由萬用字元與Safeguards_實作與驗證.md).

## V0.29.84 Total Image Budget and Historical Image Markers

This release fixes the Claude Code `/v1/messages` overflow case in which the existing latest-four PATH-backed window still lets unrelated MCP results, pasted images or locally rendered PDF pages push the actual request above the backend's image limit.

```yaml
environment:
  MEDIA_HISTORY_NORMALIZATION_ENABLED: "true"
  MEDIA_HISTORY_MAX_PATH_IMAGES: "4"
  MEDIA_HISTORY_MAX_TOTAL_IMAGES: "8"
```

The total limit is **all physical image blocks**, not just re-readable PATH images. Set `MEDIA_HISTORY_MAX_TOTAL_IMAGES: "4"` for a strict four-image budget. The existing normalization feature remains opt-in (default `false`). Its new total ceiling defaults to eight and is configurable per route with the integer `media_history_max_total_images` (0–256; zero means no physical images). The global ceiling applies to Base fallback. These are configured ceilings, not automatic discovery of the backend's capability.

- Ingress selects newest image occurrences subject to the total budget and the PATH-backed sublimit. Older trusted PATH images use the existing stable `[Image released: media_id=m_...; path=...]` marker. Older images without a trustworthy recovery path become `[Image released: media_id=m_...; source=user_upload; original_image_unavailable]` (or `source=tool_result`) when required by the total ceiling. **This supersedes the former unconditional protection of PATH-less images.**
- Marker IDs derive deterministically from validated base64 image bytes or the URL/file-ID reference (not remote content). They do not imply that the Proxy stores or can recover that image. Existing captions, text, previous analysis and tool-result IDs are kept; a marker is not visual evidence. No new Vision calls, persistent storage, metadata file or volume are introduced.
- Known ComfyUI `mcp__comfyui__get_image` results get a re-readable path only when one successful later result with exactly one image confirms the absolute `save_dir` and plain `filename` of the preceding `action=get` tool call. Ambiguous or unconfirmed results use unavailable markers under total pressure. Other paths are not inferred from arbitrary tool output text.
- Apply the selected route's total ceiling again after local media transformation and at the Base request boundary, including generated PDF page images, Anthropic/OpenAI backend routes, Messages token counts and managed/recovery requests. A generated page's existing page text stays intact. Old unsupported/malformed sources that would need removal still fail validation rather than be disguised as valid historical images. Other backend capability/resource limits still apply.
- Restore interaction clock metadata using the original client history **before** normalizing its image window, so releasing an old user image does not lose that turn's stable runtime timestamp.
- Scope: Claude Code Messages ingress and its downstream Base routes. Direct client `/v1/chat/completions` and `/tokenize` forwarding are not changed. Dedicated Vision/Compact transports retain their existing independent policies. If normalization is disabled, no new image ceiling is imposed.

See [policy and verification](docs/MEDIA_HISTORY_TOTAL_BUDGET_v0.29.84.md) and [release notes](change_log/V0.29.84-圖片總量與歷史標記_實作與驗證.md). Real vLLM/Claude Code performance and backend limits still need deployment-side validation.

## V0.29.83 First-Connection Banner Removed

The Proxy no longer injects its one-time `CC TOOL PROXY` ASCII/version/status card into **Claude Code's client-facing SSE stream**, whether the first request is a plain message, a tool-bearing main request or a managed Tool Search request. No extra `content_block_*` messages are generated for that card, and no card-delivery retries or session-banner reservations occur.

- Normal 30-second buffered model progress, inline timeline, SSE `ping`, tool handoff and the real model answer remain unchanged.
- `/health`, `/cc-tool-proxy/status/:sessionId`, startup console logs and the optional external status-line client still expose the accurate Proxy version for diagnostics. They are **not** the deleted first-connection banner.
- The legacy `ProgressStream.showStartupBanner()` utility and RuntimeTelemetry banner bookkeeping remain in source for API/test compatibility, but the HTTP server **never calls them**. Historical documentation for v0.29.41/42 describes earlier releases and is superseded by this version.
- No new ENV, dependency, backend change, model-context injection or changes to vLLM Prefix Cache behavior. This is strictly a **client-visible presentation change**; it does not alter Runtime Context, Tool Search, media normalization or routed model aliases.

See [behavior and boundaries](docs/NO_STARTUP_BANNER_v0.29.83.md) and [verification report](change_log/V0.29.83-首次連線版本宣告移除_實作與驗證.md).

## V0.29.82 Cache-Stable Runtime Context

Runtime time metadata is now **interaction-scoped instead of request/round-scoped** so vLLM Prefix Cache can reuse completed conversation history. The Proxy emits one neutral line on each new visible Claude Code user turn:

```text
[VCC_CONTEXT_META_V1 local_time=2026-11-21T00:40:12+08:00 timezone=Asia/Taipei]
```

- The timestamp is created once for a new visible user interaction and stays byte-identical through `/v1/messages/count_tokens`, the inference request, client `tool_result` continuations, Managed ToolSearch rounds, recovery and completion work.
- Claude Code does not echo Proxy-only metadata. A bounded **process-memory-only** registry keyed by Claude Code session and user-turn identity restores previously emitted metadata to the same historical user turns on later requests. No JSON/SQLite/cache file or new Docker volume is created.
- When the user starts the next visible turn, prior timestamps are restored in place and exactly one new timestamp is appended to the new user turn. Completed historical turns are never refreshed.
- If a tool-result continuation arrives after Proxy restart or without a stable Claude Code session ID, the Proxy does **not** invent a replacement historical time; losing the process-memory registry may cause one cache divergence after restart, but avoids falsifying the old turn time.
- The previous `<system-reminder>` wording and `[VCC_PROXY_RUNTIME_CLOCK_V1]` wrapper are retired for new injections. Existing legacy blocks, if present in input history, are preserved rather than rewritten.
- `PROXY_RUNTIME_TIME_ENABLED` and `PROXY_RUNTIME_TIMEZONE` are unchanged; default remains enabled with `Asia/Taipei`. `MODEL_RESPONSE_TIMEZONE` still affects only the visible progress clock and never enters the model prompt.

This changes prompt stability only; model routing, media-history normalization, Tool Reference compatibility, Vision, Tool execution and response-model alias behavior are unchanged. See [design/behavior details](docs/RUNTIME_CONTEXT_CACHE_STABILITY_v0.29.82.md) and [verification report](change_log/V0.29.82-Runtime_Context_Prefix_Cache_實作與驗證.md).

## V0.29.81 Stateless Media History Normalization for vLLM

This release adds an **opt-in, request-scoped** media-history normalizer to reduce long Claude Code image history before `/v1/messages` reaches vLLM. It creates no image store, metadata registry, cache directory or volume. Every request is rescanned deterministically.

```yaml
environment:
  MEDIA_HISTORY_NORMALIZATION_ENABLED: "true"
  MEDIA_HISTORY_MAX_PATH_IMAGES: "4"
```

- Scans direct user images and images nested in `tool_result.content`. Only images with trusted structured provenance from Claude Code `Read` or recognized Screenshot tools are releasable. Arbitrary result text such as `Saved to:` and basename-only screenshot filenames are not trusted.
- Keeps the latest N PATH-backed image **occurrences** as physical image blocks. Older PATH-backed image blocks are replaced in place with `[Image released: media_id=<stable-id>; path=<original-path>]`. Tool-result IDs, text, message order and error flags are preserved.
- Historical v0.29.81 PATH-only policy protected PATH-less uploads. **Superseded in v0.29.84:** the total ceiling can release such images as explicit unavailable markers; `MEDIA_HISTORY_MAX_PATH_IMAGES=0` alone still releases only the re-readable subset unless the total ceiling also requires releases.
- `media_id` is a deterministic internal SHA-256-derived identifier over normalized path, PDF page scope, media type and image bytes. It is not persisted and is not forwarded as a vLLM multimodal UUID. Same input yields byte-identical markers; replacing file contents changes the ID.
- Normalization occurs before diagnostic traces, Compact classification, media inventory, temp-file preparation, Vision routing, Count Tokens and inference. `/v1/messages` and `/v1/messages/count_tokens` therefore use the same normalized history, and released bytes cannot reappear during Managed recovery or completion probes.
- Native or dedicated processing for the remaining images is unchanged. Existing `MEDIA_CACHE_*`, PDF processing and request-scoped temp handling are separate pre-existing subsystems; this feature adds no persistence and released images never enter them.
- Prefix caching still has a one-time divergence whenever a physical image first becomes a marker. Once the marker stabilizes, later turns can reuse that text prefix. A rolling latest-four window reduces unbounded multimodal context but cannot guarantee 100% cache hits.
- Default remains `false` because this rewrites conversation history sent to the model. Enable it only after confirming Claude Code can re-run `Read(path)` for your image-producing tools.

Tool Search cache stability is a separate recorded follow-up: the current local Tool Search bridge can still change the early `tools[]` schema after materialization, which may invalidate a long prefix. v0.29.81 does not modify that workflow.

See [the exact policy, security boundaries and A/B metrics](docs/MEDIA_HISTORY_NORMALIZATION_v0.29.81.md) and [the release verification report](change_log/V0.29.81-無狀態媒體歷史正規化_實作與驗證.md). Real vLLM / Claude Code image-history validation remains required after deployment.

## v0.29.80 — Routed Response Model Alias Round-Trip

For a matched Router alias, `/v1/messages` now reports the **same model name the client requested** even when the physical backend is a different model. Example: client `claude-opus-5-5` → backend `DeepSeek-V4.1-Flash-1017` → client response `model: claude-opus-5-5`. This applies to OpenAI-compatible and Anthropic routes, streaming and non-streaming, and managed model rounds. Only the protocol `model` field is rewritten; assistant text, thinking, tool arguments/results and backend routing are untouched. Unknown-model Base fallback retains the previous physical response model. No new ENV is required. See `docs/ROUTED_RESPONSE_MODEL_ALIAS_v0.29.80.md`.

## v0.29.79 — Tool Reference Compatibility

Before routing `/v1/messages` to a local model, validate ToolSearch `tool_reference` against the current request's exact tool definitions. Convert references to readable ToolSearch results and make the matching deferred tools callable; never synthesize tools, silently drop references, or change the Claude Code client result. Invalid/absent/duplicate definitions fail with HTTP 400. `TOOL_REFERENCE_MODE=compat` (default) or `passthrough` (only for a backend with native Anthropic Tool Search support); per-route `tool_reference_mode` overrides the default. See `docs/TOOL_REFERENCE_v0.29.79.md`.

## V0.29.78 Native Vision Consistency for Base Fallback and MCP Images

With `VLLM_BASE_VISION_ENABLED=true` and `VISION_NATIVE_PASSTHROUGH=true`, Base / Router-fallback requests now follow **the same native-media policy as an explicitly matched Router alias**. Previously, `route_alias=null` left `tool_result_image` (e.g. ComfyUI MCP `get_image`) and `read_pdf_image` on the dedicated Directed Vision branch, even when ordinary `Read(image)` worked natively. This release fixes that mismatch, including in Router-disabled single-backend deployments. **No new ENV is needed.**

- Native Base image types now include `direct_image`, `read_image`, `tool_result_image`, `read_pdf_image`, and locally rendered bounded PDF pages. Eligible image blocks are preserved for the selected Base model; they **do not** trigger Directed Vision planning or dedicated visual inference. A native-only image request continues to use ordinary model progress, with no fabricated Vision-analysis stages.
- Raw PDF documents are **not** forwarded as unsupported PDF objects. Proxy still extracts text, builds page/document maps and renders bounded page images, preserving `Read.pages`, page indices, media limits and cancellation. Native PDF semantic caches are not reused as evidence.
- A matched Router alias with `visual_use_route=false` or `vision_enabled=false`, or globally disabled native switches, still uses the existing dedicated `VLLM_VISION_*` pipeline. `VISION_ORCHESTRATION_MODE=directed` only applies to media **not** eligible for native passthrough.
- Explicit image-capability rejection from the selected Base (supported 400/415/422 errors) still triggers the existing **one-time same-model request retry with dedicated Vision evidence**. Generic 5xx, network failures, unknown model errors, and ordinary timeouts do **not** silently switch models.
- This release only changes `/v1/messages` media handling, not the independent `/v1/chat/completions` path, the model list, API authentication, token-count semantics, Compact, Tool safety or TensorFold/vLLM decoding. Native passthrough requires the selected Base to actually support images; enabling flags does not add vision capability to a text-only model.

See [native-media regression details](docs/NATIVE_VISION_BASE_FALLBACK_v0.29.78.md) and [verification report](change_log/V0.29.78-Native_Vision_MCP_修正與驗證.md). Real ComfyUI MCP + TensorFold / vLLM + Claude Code deployment is not verified by the local simulated tests.

## V0.29.77 Route-aware Backend Token Counting

OpenAI-backed `POST /v1/messages/count_tokens` now asks the selected backend for its token count instead of returning a local placeholder `0`. Managed SSE usage preflight uses the same pinned route, actual model and configured backend key. No new ENV.

- OpenAI count attempts `/tokenize`, then `/v1/tokenize`, then the same backend's `/v1/messages/count_tokens`, **only** after HTTP 404/405/501 (explicit model-not-found is not capability fallback). Authentication, rate-limit, server, malformed-count and transport failures do not trigger alternate endpoints or switch models.
- Public `POST /tokenize` and `/v1/tokenize` now share Router selection; preserve native tokenizer inputs/token IDs and rewrite only `model`. Both use the backend tokenizer paths, retaining reverse-proxy prefixes. Direct `/detokenize` is unchanged.
- Tokenizer requests reuse the inference adapter's messages, system text, tool schemas/results, images and thinking controls. No generation, character estimate, or fabricated zero. Backend-confirmed zero is valid; invalid/missing counts are errors.
- All utility requests use only configured backend keys, never frontend credentials; respect cancellation, transport timeouts and response size bounds. Safe diagnostic events include request ID, alias, real model, endpoint and count, never prompts or keys.
- Public unsupported counts return HTTP 501. Managed preflight remains best effort: a failed count logs `managed_usage_preflight_failed` and inference can continue with unknown initial usage; it is **not** a successful count of zero. Non-streaming inference still uses its response usage without adding a new preflight.
- This returns backend-reported prompt counts, not a universal exactness guarantee across provider/template versions, media processing, cache accounting or later prompt changes. `/tokenize` is a vLLM/TensorFold extension, not a universal OpenAI Chat API endpoint.

See [implementation scope and decisions](docs/TOKEN_COUNT_ROUTING_v0.29.77.md) and [configuration and verification](change_log/V0.29.77-Token計數路由_設定與驗證.md). No inference stall/recovery settings were changed; real remote deployment remains unverified.

## V0.29.76 Unified Model Catalog and Dual-API Routing

`GET /v1/models` now returns configured Router aliases locally when routing is enabled. Multiple aliases for the same backend remain separate; no backend URLs/keys are exposed. With routing disabled, the existing Base catalog forwarding remains.

`POST /v1/chat/completions` now shares `resolveModelRoute` with `/v1/messages`: URL, upstream model, protocol, credentials, reject/fallback and request-local backend selection all follow `VLLM_MODEL_ROUTES` / `VLLM_MODEL_ROUTING_FILE`. No new ENV.

- OpenAI -> OpenAI preserves native request fields and response extensions, with only the top-level response `model` rewritten to the client alias. SSE text/tool fragments stream incrementally; terminal completion is committed after `[DONE]`.
- OpenAI -> Anthropic converts supported text/images, leading system/developer instructions, function tools/results, effort, usage and JSON/SSE responses. Text/reasoning stream incrementally; tool calls commit after validated `message_stop`. Unsupported/lossy options return explicit errors, not silent omissions.
- Chat requests do not enter the Claude Code Managed tool loop, Completion Probe, progress UI, or dedicated Compact/Vision workflows. Existing Messages workflows and all configured timeout settings remain unchanged.
- Ingress auth applies; Chat always uses backend-configured credentials, even if ingress auth is disabled. Client cancellation cancels the selected upstream.
- Upgrade note: even with Router disabled, Chat now follows `VLLM_BASE_API_PROTOCOL`. Set `openai` for native OpenAI forwarding; the default `anthropic` invokes the reverse bridge. Cross-protocol support is a documented subset, not full API equivalence.

See [configuration and compatibility limits](docs/UNIFIED_API_ROUTING_v0.29.76.md) and [verification report](change_log/V0.29.76-模型清單與雙API路由_驗證.md). No remote repository or running deployment is modified by this ZIP.

## V0.29.75 Inbound API Key Authentication

Set `PROXY_AUTH_ENABLED=true` and a private `PROXY_API_KEY` to require `Authorization: Bearer <key>` or `x-api-key: <key>` before any model, tool, body parsing, SSE, or bypass forwarding. Only **GET `/health` and GET `/healthz`** remain public; status, count_tokens, Compact and all other paths are protected. If both credential headers are sent they must both match; duplicate/malformed headers are rejected.

- Empty auth flag: automatically enable when a key is present. Both unset: legacy behavior with a `proxy_auth_disabled` warning. Explicit `false` disables authentication.
- Explicit `true` with no valid key refuses startup. Rejections return generic HTTP 401; keys are never echoed in authentication logs/errors.
- Enabled deployments consume/strip frontend credentials at ingress. Upstreams receive only configured `VLLM_BASE_API_KEY`, route `api_key`, or the existing dedicated service keys. Empty backend keys do **not** inherit client keys. Disabled deployments retain legacy forwarding.
- Update `scripts/cc-tool-proxy-statusline.js` on Claude Code clients too. Use `CC_TOOL_PROXY_API_KEY`; otherwise the script reuses `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_API_KEY` only when the configured origins match. Redirects are refused.
- No dependencies added. Single shared key only, not user/tenant authorization, rate limiting or TLS. Use HTTPS/network controls for untrusted networks.

See [configuration, client examples and acceptance checks](docs/PROXY_API_AUTH_v0.29.75.md) and [release verification](change_log/V0.29.75-API_Key_驗證與憑證隔離.md). This ZIP does not update GitHub `main` or a running container.

## V0.29.74 OpenAI System Message Role Compatibility

Fixes `HTTP 400 Unsupported message role: system` when Claude Code places a `role: "system"` message **inside** `messages[]` instead of only using Anthropic's top-level `system` field. `toOpenAIRequest()` now collects top-level and embedded system text into a **single leading** OpenAI system message, preserving the remaining User/Assistant/Tool order and the existing OpenAI, TensorFold, and Anthropic routing behavior. Unsupported non-text system blocks fail with `unsupported_content` rather than being discarded.

This is a Proxy-side protocol conversion fix, **not** a TensorFold model modification. No new environment variables; it applies whenever `VLLM_BASE_API_PROTOCOL=openai` or a matched model route has `"protocol":"openai"`. Unit plus HTTP tests cover non-streaming, managed SSE and combined system context. Real TensorFold + Claude Code deployment remains unverified.

See [release notes](change_log/V0.29.74-OpenAI_System_Role_修正與驗證.md).

## V0.29.73 Per-Route vLLM / TensorFold Thinking Budget

OpenAI-compatible model routes now accept `thinking_budget_format: "none" | "vllm" | "tensorfold"` to send no manual Budget, `thinking_token_budget`, or TensorFold `thinking_budget` respectively. The format is a **per-route JSON property** inside `VLLM_MODEL_ROUTES` / `VLLM_MODEL_ROUTING_FILE`, not a separate ENV. It takes precedence over the existing `thinking_budget_enabled` flag; omitting it preserves v0.29.72 behavior and global `VLLM_OPENAI_THINKING_BUDGET_ENABLED` defaults. `reasoning_effort`, `max_tokens`, Anthropic routes and existing Tool/SSE behavior remain unchanged.

See [per-route compatibility guide](docs/TENSORFOLD_THINKING_BUDGET_v0.29.73.md) and [verification report](change_log/V0.29.73-TensorFold_Thinking_Budget_實作與驗證報告.md). Real TensorFold + Claude Code integration has not been verified.

## V0.29.72 OpenAI-compatible Thinking / Effort Bridge

`output_config.effort=low|medium|high|xhigh|max` now reaches OpenAI-compatible Base models as `reasoning_effort`, preserving the requested level. The explicit disabled mode maps to `none`. The optional vLLM-only manual `thinking_token_budget` extension is guarded by `VLLM_OPENAI_THINKING_BUDGET_ENABLED=false` (default), with per-route override `thinking_budget_enabled: true|false`.

The adapter also converts vLLM `reasoning` and legacy `reasoning_content` into Anthropic Thinking Blocks for both SSE and non-streaming JSON while retaining Tool Call safety. Reasoning blocks have no valid Anthropic cryptographic signature; see integration limits in [the bridge documentation](docs/OPENAI_REASONING_BRIDGE_v0.29.72.md). Anthropic upstream requests are unaffected.

## V0.29.71 MODEL_RESPONSE_TIMEZONE — Progress Clock

`MODEL_RESPONSE_TIMEZONE` independently controls the `HH:mm:ss` at the start of the **existing** compact single-line timeline. It uses Node.js `Intl.DateTimeFormat` with an IANA time zone, so it works when the Docker container itself uses UTC and correctly follows DST changes.

```yaml
environment:
  MODEL_RESPONSE_LANGUAGE: zh-TW
  MODEL_RESPONSE_TIMEZONE: Asia/Taipei
  # Independent: optional clock reminder injected into Main model prompts.
  PROXY_RUNTIME_TIMEZONE: Asia/Taipei
```

Example: an event occurring at `2026-10-25T05:45:20Z` renders `處理中 · 13:45:20 ○ ...` in `Asia/Taipei` instead of `05:45:20`. The model start timestamp is converted; cumulative elapsed seconds remain unchanged.

- `MODEL_RESPONSE_TIMEZONE=` or omitted: **preserve Node process-local time** (backward compatible).
- Invalid IANA value: **start with a warning** (`model_response_timezone_invalid`) and fall back to process-local time. The Proxy does not change `TZ` globally.
- Only the Proxy's *visible* timeline clock is affected. ISO UTC diagnostics, elapsed durations, SSE protocol, locale, model routing, `PROXY_RUNTIME_TIMEZONE`, media/PDF work, and Compact routing are not changed.
- Per-request `ProgressStream` receives the validated value: managed/unmanaged streaming, cache, media, and PDF paths use the same timezone; subagents remain progress-silent and non-streaming requests remain JSON.

See [design and verification notes](docs/MODEL_RESPONSE_TIMEZONE_v0.29.71.md) and [release verification](change_log/V0.29.71-進度顯示時區_實作與驗證報告.md). Real vLLM + Claude Code UI verification remains outstanding; this archive does not update GitHub `main` or a running container.


## V0.29.70 Timeline-Only Visible Progress

The retired `模型處理中 · HH:mm:ss` / `正在請模型規劃下一步…` preamble is no longer emitted. All Proxy-owned progress uses the existing compact, single-line timeline. This fixes native `Read(image)` and `Read(PDF)` page images with managed tools, where the legacy planning callback arrived before the authoritative model-round start.

- `ProgressStream` has no multiline fallback renderer. Unstructured status descriptions remain diagnostic-only; they cannot open a visible block or queue an old preamble, including when `force=true`.
- Model/media stages, heartbeat bars, warning markers and final handoff stay on the same timeline. Existing old conversation history is still recognized and stripped before model reuse.
- Actual model answers are not searched or rewritten for these phrases. Native Claude Code rows such as `Read 1 file` and `Thought for 1s`, and the optional Proxy startup card, are unchanged.
- No new ENV. The visibility gate, Subagent ping-only policy, non-streaming JSON, `compact_use_route`, `visual_use_route`, protocol adapters and routing behavior remain unchanged.

Illustrative result (timestamps and elapsed seconds are not fixed):

```text
處理中 · 11:38:29 ○ || 75s ◐ 77s ◆ 78s ◇ 78s 已產生下一步 Read；交還執行…
```

See [scope and verification plan](docs/PROGRESS_TIMELINE_ONLY_v0.29.70.md) and [validation report](change_log/V0.29.70-舊版進度移除與驗證報告.md).
The ZIP does not publish GitHub `main` or update your running container. Real vLLM + Claude Code UI verification remains to be done in your environment.


## V0.29.69 Per-Route Compact and Visual Policies

`VLLM_MODEL_ROUTES` and `VLLM_MODEL_ROUTING_FILE` entries now accept strict JSON booleans:

| Field | Default | true | false |
| --- | --- | --- | --- |
| `compact_use_route` | true | Compact uses the matched Route | Compact uses complete `VLLM_BASE_*` |
| `visual_use_route` | true | Native-capable image/PDF input uses the matched Route | Dedicated `VLLM_VISION_*` analysis |
| `vision_enabled` | global capability | Declare visual capability | Keep image content off that model |

Native route vision also requires `VISION_NATIVE_PASSTHROUGH=true`. Unset `vision_enabled` inherits `VLLM_BASE_VISION_ENABLED`.
Matched route compact policy takes priority over `CONTEXT_COMPACT_*`; unmatched fallback and routing-disabled requests retain the legacy dedicated-compact priority.
Raw PDF is locally converted to bounded text/page-image blocks, preserving document maps and Read.pages; it is not sent as an unsupported raw PDF to a Chat Completions backend. Native PDF semantic caches are bypassed. Non-routing PDF behavior is unchanged.
OpenAI tool-result images are preserved as following user multimodal content after the tool-result group, retaining tool IDs and page labels. Matched-route credentials are isolated from client credentials.
The v0.29.68 shared media/model timeline remains in place. Streaming/non-streaming, mixed backend requests, native capability fallback and count-only paths have automated coverage.

See [configuration and behavior](docs/MODEL_ROUTE_POLICIES_v0.29.69.md) and [validation report](change_log/V0.29.69-實作與驗證報告.md).
Real vLLM + Claude Code has not been exercised here. The supplied Compose still pulls GitHub `main`; this ZIP does not update that source or your running service.


## V0.29.68 Unified Image/PDF Progress Timeline

Image and PDF work now shares the existing single-physical-line, append-only model timeline. Media preprocessing no longer introduces the older `模型處理中` multiline status header. A long line may still wrap visually in a narrow terminal; the Proxy does not inject a newline between stages.

- Legacy image analysis, uploaded PDFs and Claude Code `Read(PDF)` page images emit short stages with safe basenames and actual page, batch or tile indices. The full source path, perception prompts and raw model planning are not displayed.
- Directed Vision exposes only preparation, planning, waiting, analysis and result stages. `partial`, `unreadable` and failure are warnings, not successful completion. Forced `SubmitVisualPlan`, one-shot perception and model routing are unchanged.
- Media and subsequent Main model share one timeline and clock. Native image passthrough and media-cache hits show Main model work only; they do not invent extra parsing or Vision work.
- The existing 30-second visibility gate remains. Fast requests stay quiet; subagents remain SSE-ping-only; non-streaming clients still receive normal JSON. Heartbeat bars mean liveness, not token counts or estimated completion percentages.
- No new ENV is required. `PROGRESS_VISIBLE_AFTER_MS=30000`, `PROGRESS_PING_INTERVAL_MS=5000` and `PROGRESS_HEARTBEAT_MS=30000` retain their defaults. Detailed legacy wording remains available in diagnostics, but is no longer the visible media progress format.

Illustrative output only (the actual stages and elapsed seconds depend on the request):

```text
處理中 · 12:00:00 ○ 0s ◇ 媒體準備 1s ◇ [board.pdf] 抽字 · 頁 0/3 4s ◇ 視覺判讀 · 批次 1/2 | 35s ◇ 媒體就緒 35s ○ 40s ◐ 44s ◆
```

This release supersedes the **UI silence** described in the historical V0.29.47 section for Main Agent directed images; it does not expose the hidden planning contents or change Subagent silence.

`compact_use_route`, `visual_use_route` and per-route `vision_enabled` are still pending proposals, **not implemented in this release**. This release only unifies progress and the events needed for it.

See [the implementation and validation report](change_log/V0.29.68-圖片與PDF進度統一_實作與驗證報告.md). Real vLLM plus Claude Code UI has not been tested in this environment. The supplied Compose still pulls GitHub `main`; downloading this ZIP does not publish these changes or update a running container.


## v0.29.67 — Completion Probe failure isolation and strict decision fallback

After a valid Main `end_turn` reply, the hidden Completion Probe may use the forced
`SubmitCompletionDecision` tool, or a **single strict JSON object** containing
`decision` and optional `remaining_work` if the local model ignores tool choice.
Free-form text is **never** treated as a decision.

- An invalid, timed-out or unavailable hidden probe can retry once with a **different** JSON-only request, then **returns the original Main reply** rather than returning `completion_probe_invalid` to Claude Code. The fallback does **not** assert the task has been verified complete.
- A valid forced decision tool call is authoritative even if a backend also emits extra text; that extra text is neither interpreted nor forwarded.
- Request aborts and actual managed task deadline failures still propagate. This fail-open behavior applies **only** to the optional hidden completion check, not real Tool Calls or SSE framing validation.
- The same exact candidate is probed at most **2** times within one Managed Request by default; when exhausted the original answer is returned without a 422 error.
- A request's pinned model route also applies to its hidden probe. The `base_model_selected.source` value is now `model_route` for explicitly matched aliases, instead of misleadingly saying `vllm_base_model`.

New optional environment variables (shown with defaults):

```env
COMPLETION_PROBE_ENABLED=true
COMPLETION_PROBE_MAX_RETRIES=1
COMPLETION_PROBE_TIMEOUT_MS=30000
COMPLETION_PROBE_MAX_PER_CANDIDATE=2
```

`COMPLETION_PROBE_MAX_RETRIES=0` disables the extra JSON-only retry, but still
releases a valid candidate on a probe failure. `COMPLETION_PROBE_ENABLED=false`
turns off the entire completion check. These are **independent** of SSE `[DONE]`
validation and managed Tool JSON recovery. The values are now explicitly passed
through the bundled `compose.yaml` (previously they could be absent from the
container when only set in an `.env` file).

**Deployment note:** The included Compose command updates/clones GitHub `main`
on boot. A downloaded ZIP does not change that remote branch. To test this ZIP,
run its Node source directly or deploy the modified source through your usual
repository/update procedure.

Historical Completion Probe sections below describe earlier versions. The
v0.29.67 behavior above supersedes their former 999-probe/fatal-error policy.
See `change_log/V0.29.67-實作與驗證報告.md` for tests and limitations.

## v0.29.56 — OpenAI-compatible Base backend (phase 1)

Set `VLLM_BASE_API_PROTOCOL=openai` to use an OpenAI-compatible `/v1/chat/completions` Base endpoint while retaining Claude Code `/v1/messages` frontend. Default `anthropic` preserves the previous Base protocol. **Phase 1 buffering and token-count limitations apply**: see [docs/OPENAI_BASE_BACKEND_v0.29.56.md](docs/OPENAI_BASE_BACKEND_v0.29.56.md).

`VLLM-CC-TOOLS-PROXY` is a transparent Claude Code gateway for local vLLM. V0.29.55 adds bounded recovery for malformed model-generated tool JSON that collapses before `max_tokens`: the unfinished tool call is discarded in full and regenerated once from the semantic checkpoint. Existing loop/truncation recovery, V0.29.54 one-shot Completion Probe, V0.29.53 authoritative `LANG_PROCESSOR_ENABLED`, and V0.29.51 sustained loop detection remain unchanged.


## V0.29.55 Malformed Tool-Input Bounded Recovery

Managed execution now recovers one additional class of model-generation failure: a model-generated `tool_use` whose `input_json_delta` becomes malformed **before** reaching the request `max_tokens` ceiling.

The new `malformed_json` classification is intentionally narrow. It requires all of the following: upstream error `vllm_invalid_stream`, a non-empty tool name, non-empty partial JSON, `stop_reason=tool_use`, known `output_tokens` / `max_tokens`, and `output_tokens < max_tokens`. Existing `output_tokens >= max_tokens` failures remain `max_tokens_truncation`, and unrelated invalid streams are not recovered.

Recovery follows the same safety invariant as existing tool-input loop/truncation handling:

- the unfinished tool call is discarded in full;
- partial JSON is never repaired, closed, sanitized, or executed;
- already completed semantic checkpoint blocks are preserved;
- Main may regenerate the required tool call from the beginning exactly once;
- a second malformed tool-input collapse fails with `managed_tool_malformed_recovery_exhausted`.

For generated-content tools such as `Write`, `Edit`, `NotebookEdit`, and `MultiEdit`, the hidden recovery instruction explicitly prefers a smaller bounded edit/write when practical instead of another very large single payload. This is guidance only; the Proxy never edits the model's arguments itself.

Diagnostics continue to use `managed_tool_input_recovery_started` / `managed_tool_input_recovery_completed`, now with `reason=malformed_json`. Existing `loop_detected` and `max_tokens_truncation` reasons are unchanged.


## V0.29.54 Conservative One-Shot Completion Probe

The decision-only End-Turn Completion Probe is now a narrow safety net for one specific failure mode: a Main response that explicitly commits to performing a concrete operation required by the user, but ends before performing it. It is no longer a general "is there anything else to do?" completeness reviewer.

The hidden decision prompt now **defaults to `complete`**. A substantive answer, explanation, recommendation, analysis, summary, or other response that reasonably answers the user's request is a valid stopping point. `continue` is allowed only when the latest assistant response is clearly transitional, explicitly promises a concrete required operation, and stops before that operation is performed. Optional improvements, extra verification, more research, or follow-up work do not justify continuation: **could do more is not unfinished work**.

Continuation is also one-shot at the Proxy layer:

- `continue` may create exactly one additional normal Main round.
- If that next Main round produces a real `tool_use`, the one-shot guard is cleared and the existing managed tool flow continues normally. A later final response after real tool progress may be probed again.
- If that next Main round again returns `stop_reason=end_turn` with zero tool calls, the Proxy accepts it immediately and does **not** launch another completion probe. This is logged as `completion_probe_continuation_declined` with `reason=main_end_turn_without_tool`.
- If a probe returns `continue` on the last available managed round, the Proxy accepts the current candidate instead of forcing a request-ending `managed_tool_loop_limit`. This is logged as `completion_probe_continuation_suppressed` with `reason=round_budget`.

`SubmitCompletionDecision` remains the probe's only available tool; the probe still cannot execute Bash, Read, Edit, Write, WebSearch, Agent, or any other user-work tool. `candidate_final`, one-shot state, and probe counters remain request-local and are never stored in session memory. The original 999 per-candidate probe bound (superseded in v0.29.67) remains in v0.29.54 as a secondary guard for candidates that recur after genuine tool progress.

## V0.29.53 Authoritative LANG_PROCESSOR_ENABLED

`LANG_PROCESSOR_ENABLED` now controls the entire Final Language Repair pipeline rather than only the dedicated external backend.

- `LANG_PROCESSOR_ENABLED=false`: the final response is delivered unchanged after the normal managed/completion flow. The Proxy does **not** run Final Language Gate classification, does not call the external Language Processor, and does not issue isolated Base-model language-repair requests.
- `LANG_PROCESSOR_ENABLED=true`: Final Language Gate remains active. A non-compliant final answer is sent to the configured external Language Processor; if that enabled processor fails, the existing isolated Base repair remains the bounded fallback before the original response is used.

This change removes the previous surprising behavior where `LANG_PROCESSOR_ENABLED=false` could still generate one or more additional Base-model calls for language repair. It does not change `MODEL_RESPONSE_LANGUAGE`, progress/status localization, Completion Probe, loop detection, Directed Vision, Web/ToolSearch, or Compact behavior.

## V0.29.52 Decision-Only End-Turn Completion Probe

The End-Turn Completion Probe no longer performs work. When a managed Main response ends with `stop_reason=end_turn` and zero tool calls, the Proxy still preserves that response as request-local `candidate_final`, but the hidden probe request replaces the original Claude Code tool set with exactly one forced internal tool: `SubmitCompletionDecision`.

The decision contract is:

- `complete`: the user's explicit request has already been answered or fulfilled. The probe response is discarded and the original candidate is released to the existing language-repair/final-delivery path.
- `await_user`: progress now requires clarification, approval, a choice, credentials, missing input, or another external response. This is also a valid stopping point, so the original candidate is released unchanged.
- `continue`: an explicitly requested deliverable or operation remains unfinished and can be completed without additional user input. The candidate remains hidden, and a new normal Main round is created with the original Claude Code tools restored. The decision tool itself is never executed as a client/server tool.

The probe prompt explicitly distinguishes **required work** from optional improvements: things that *could* be done, suggested next steps, or work the user did not explicitly request do not justify continuation. The probe cannot see Bash, Read, Edit, Write, WebSearch, Agent, or other execution tools, so it cannot accidentally turn a simple question into autonomous work.

`candidate_final`, probe counters, and hidden continuation messages remain request-local. The historical v0.29.52 per-candidate maximum of 999 probes (superseded in v0.29.67), diagnostics (`completion_probe_started`, `completion_probe_confirmed_final`, `completion_probe_continuation`, `completion_probe_failed`), final-language repair ordering, and managed task/round bounds remain in place. Probe output itself is never exposed to Claude Code.

V0.29.51 sustained loop confirmation, Directed Vision, PDF/Native Vision, Web/ToolSearch, Compact, startup CARD, runtime clock, and existing recovery paths are unchanged.


## V0.29.51 Sustained Loop Confirmation + Tool-Aware Profiles

Stream-loop detection now distinguishes a **repeated pattern** from a **confirmed generation loop**. A repeated cycle observed once is recorded only as a request-local suspicion. The Proxy aborts only when later SSE growth still ends in the same repeated cycle after the profile-specific confirmation-growth threshold. If the stream moves on to different content, the suspicion is cleared and generation continues normally.

The detector remains split across thinking, visible response, and tool-input channels, but the thresholds are no longer uniform:

- **Thinking**: conservative semantic profile; one repeated reasoning pattern is not enough to abort.
- **Visible response**: requires sustained repeated growth, reducing false positives when producing HTML, CSS, JavaScript, JSON, tables, SVG, or repeated UI components.
- **Bash tool input**: keeps the most aggressive tool profile because a runaway command/list loop is executable intent and can waste large output budgets.
- **Write / Edit / NotebookEdit / MultiEdit**: use a `generated_content` profile with substantially larger minimum bytes, more repeated cycles, a larger repeated-sequence floor, and at least 8 KiB of additional same-cycle growth before confirmation.
- **Other tools**: use a middle-ground default tool profile.

Detection is phase-aware and stateful only inside the current SSE content block. It does not persist across requests or sessions. A suspicious cycle that disappears before confirmation is discarded silently. A confirmed loop keeps the existing V0.29.49/V0.29.50 checkpoint recovery semantics: the unfinished block is discarded, completed semantic blocks are preserved, and each loop kind still has its existing bounded one-recovery policy.

Regression coverage includes:

- large repeated HTML response followed by a unique footer must complete;
- large repeated thinking followed by genuinely new reasoning must complete;
- large repeated Write/Edit/NotebookEdit payloads that terminate normally must complete;
- sustained Bash repetition across later stream growth must still abort early;
- sustained Write repetition must still abort once the conservative generated-content threshold is actually confirmed.

V0.29.50 Completion Probe, Directed Vision, PDF/Native Vision, Web/ToolSearch, Compact, startup CARD, runtime clock, max-token truncation recovery, and managed-loop architecture are otherwise unchanged.


## V0.29.50 End-Turn Completion Probe

The existing managed execution loop now treats `stop_reason=end_turn` with zero `tool_use` blocks as a **candidate final**, not an immediately releasable answer. The candidate keeps the Main model's original thinking and visible text in request-local hidden state while the Proxy makes one hidden completion probe using the full current managed context plus that candidate response.

The hidden probe instruction is:

```text
Review the original request and your latest response. If required work remains, continue executing it now using tools. Do not restate the plan or repeat completed work. If fully complete, return normally without tool use.
```

Probe behavior is deliberately narrow:

- If the probe returns **no tool use**, the probe response is discarded, the original candidate final is restored, and the existing final-language repair runs afterward. Only the original candidate text is eligible for client delivery.
- If the probe returns **tool use**, the candidate final is permanently hidden, its thinking/text remains only in this request's hidden continuation history, and the existing managed tool flow continues from the probe response. The final client answer must come from a later genuinely completed response.
- Probe generation is hidden from visible managed progress/model-round UI and never becomes a Claude Code conversation turn by itself.
- Historically each exact candidate final was bounded to **999** hidden probes and a limit breach could fail with `completion_probe_limit` (changed in v0.29.67); the existing managed-round/task bounds remain additional safety limits.
- Candidate state, probe counters, and hidden continuation history are local variables inside one `runManagedLoop()` invocation only. They are never written to session memory, continuation caches, media caches, or persistent state and therefore disappear when that request returns or throws, including disconnect/failure paths.

Structured diagnostics are:

- `completion_probe_started`
- `completion_probe_confirmed_final`
- `completion_probe_continuation`
- `completion_probe_failed`

The feature is enabled by default on the production proxy-server managed path. The low-level `runManagedLoop()` helper keeps the option disabled by default so unrelated internal/unit callers preserve their historical behavior unless they explicitly opt in. Language repair remains outside the managed loop and therefore happens only **after** completion-probe confirmation.

V0.29.49 Thinking/Response/Tool-Input loop detection, Directed Vision, PDF/Native Vision, Web/ToolSearch, Compact, startup CARD, runtime clock, and existing recovery paths are otherwise unchanged.


## V0.29.49 Stream Loop Detection + Bounded Recovery

Managed Anthropic SSE now applies separate streaming loop detectors to three channels:

- `thinking_delta` -> `vllm_thinking_loop_detected`
- `text_delta` -> `vllm_response_loop_detected`
- `tool_use.input_json_delta` -> `vllm_tool_input_loop_detected`

The detectors share repeated-cycle mechanics but do **not** share thresholds. Thinking uses the most conservative profile because normal reasoning may revisit earlier ideas; visible response text is moderately sensitive; tool input remains the strictest safety path because malformed or looping tool JSON can become executable intent.

All detectors start only after a minimum accumulated byte threshold, inspect a bounded UTF-8 tail, require a substantial repeated token sequence, and require multiple consecutive cycles. Bounded finite repetition is explicitly regression-tested to avoid treating normal templates/lists as loops.

### Recovery semantics

When a thinking loop is detected, the unfinished thinking block is discarded in full. The Proxy preserves only already-completed non-thinking text/tool blocks and asks Main to continue reasoning from the completed checkpoint without repeating prior reasoning. Thinking-loop recovery is allowed once; a second loop fails with `managed_thinking_loop_recovery_exhausted`.

When a visible response loop is detected, the unfinished response text block is discarded in full. Completed earlier semantic blocks are preserved and Main is asked to regenerate only the remaining answer/continuation concisely. Response-loop recovery is independently allowed once; a second loop fails with `managed_response_loop_recovery_exhausted`.

Tool-input behavior from the original V0.29.49 remains unchanged: looping tool JSON is discarded in full, never repaired, never executed, and regenerated once from the completed checkpoint. A second tool loop fails with `managed_tool_loop_recovery_exhausted`.

Malformed tool JSON that reaches `output_tokens >= max_tokens` still uses the same bounded tool-input checkpoint recovery as a final safety fallback, including the case where vLLM reports `stop_reason=tool_use` despite truncated JSON. A second truncation fails with `managed_tool_truncation_recovery_exhausted`.

The three recovery budgets are independent. A recovered thinking loop does not consume the response-loop or tool-input recovery allowance. Existing model-stall recovery also remains separate.

Structured diagnostics retain the loop kind, accumulated bytes, repeated period length, preserved checkpoint count, and bounded recovery state. Directed Vision, PDF, Native Vision, legacy external Vision, Web/ToolSearch, Compact, startup CARD, runtime clock and existing stall recovery keep their prior behavior.

## V0.29.48 Lean Final Visual Evidence

Directed Vision keeps the V0.29.47 flow unchanged through planning and sensing:

```text
Read(image)
  -> forced SubmitVisualPlan planning tool-use
  -> one external Vision sensor call
  -> validated visual_perception_v1 result
  -> final Main request
```

The final Main handoff is now intentionally lean. The temporary planning contract (`objective` and `questions`) is **not** replayed into the final Main context. The `[PROXY_VISUAL_EVIDENCE]` block contains only the already-validated Vision result envelope (`schema`, `asset_id`, `status`, `answers`, and `follow_up_regions`) plus the bounded one-shot usage note.

This removes redundant planning text from the prompt while preserving the exact observable evidence, answer/question-id correlation, uncertainty, normalized evidence regions, and follow-up regions that the Main model may need. Planning tool-use remains Proxy-internal, no visual state survives the request, and no historical image/evidence is re-injected on later turns.

No routing or lifecycle changes are introduced in this release: Directed image UI remains silent; images remain one-at-a-time perception transactions; PDF, Native Vision, `legacy`, Web/ToolSearch, Compact, Recovery and all existing cache policies keep their V0.29.47 behavior.

## V0.29.47 Forced Planning Tool + Silent Directed Read

`VISION_ORCHESTRATION_MODE=directed` now treats image planning as a Proxy-internal forced tool-use transaction instead of free-form JSON text generation.

For each fresh image, the hidden planning request exposes **only** one tool:

```text
SubmitVisualPlan
```

and forces:

```json
{"type":"tool","name":"SubmitVisualPlan","disable_parallel_tool_use":true}
```

The planning tool input contains only the task-specific `objective` and 1..8 observable `questions`. The model does not provide `asset_id`; the Proxy binds the tool result to the single request-local image transaction. Free text, thinking text, markdown fences and arbitrary JSON text are ignored for planning. Exactly one `SubmitVisualPlan` `tool_use` is required, after which the Proxy performs exactly one Vision sensor call for that image and injects the resulting current-turn evidence into the normal final Main request.

Directed images are processed **one image at a time**. The expected Claude Code workflow remains `Read(image) -> perception -> Main`. If a request defensively contains multiple fresh images, the Proxy runs the same single-image planning/Vision transaction sequentially for each image, then performs one final Main call with all current-turn evidence. No visual state survives the request.

Directed perception is also UI-silent. Claude Code no longer receives Proxy progress lines for `media_cache_miss`, `image_start`, directed planning, directed Vision sensor work, `media_ready`, image counters, or directed-image semantic heartbeat. The user sees the ordinary Claude Code `Read` lifecycle; detailed `directed_*` diagnostics remain in Proxy logs for troubleshooting. Non-directed PDF/legacy media progress and Native Vision behavior keep their existing policies.

The final Main request receives the original Claude Code tool set, never `SubmitVisualPlan`. Planning tool-use is ephemeral Proxy orchestration and is not inserted into the conversation transcript.

## V0.29.46 Stateless One-Shot Directed Vision

When `VISION_ORCHESTRATION_MODE=directed`, ordinary external images now use a one-shot pipeline rather than a Proxy-managed visual tool loop:

```text
Main/Claude Code intentionally acquires image
  -> Proxy keeps only the current interaction image in ephemeral request-local memory
  -> hidden Main perception-planning pass decides WHAT observable facts are required
  -> external Vision receives that plan + image exactly once
  -> Vision returns structured `visual_perception_v1` JSON, including uncertainty/follow-up regions
  -> Proxy injects that current-turn evidence into the normal Main request
  -> Proxy visual orchestration stops
  -> Main decides any later Bash/Read/crop/reacquisition through normal Claude Code tools
```

There is no `need_visual` branch: the presence of a fresh image is already the Main model's visual intent. The planning pass must cover every fresh current-interaction image and only decides the objective/questions. It has no client tools and cannot solve the user's task.

Directed image state is ephemeral. Historical image blocks are removed from the Base-bound transformed history instead of becoming historical markers; no previous asset id, descriptor, Vision JSON, MediaCache value or MediaContinuationCache value is re-injected into the Main model. If the Main model needs an earlier image again, it must explicitly reacquire it with Claude Code `Read`/`Bash`, exactly like rereading an ordinary file. Freshness is based on the current interaction tail (messages after the most recent assistant turn), so a newly returned image remains fresh even if Claude Code appends a system-reminder/user context message after it.

The previous Proxy-internal `VisualInspect` declaration/dispatcher and Directed-Vision Managed Loop have been removed. Vision performs no automatic crop, zoom, tile, semantic retry or follow-up round. A partial/unreadable Vision result may contain normalized `follow_up_regions`; the final Main model decides whether to reacquire a higher-resolution region. A Vision service/schema failure is injected once as bounded current-turn sensor error evidence so the Main model can decide what to do next; the Proxy does not retry semantically.

`/v1/messages/count_tokens` never runs planning or Vision; it counts the bounded current-image metadata placeholder only. PDF processing, Native Vision raw passthrough and `VISION_ORCHESTRATION_MODE=legacy` retain their existing behavior.

## V0.29.45 Active-Media Progress Isolation

V0.29.45 separates two concepts that must not be conflated on Claude Code continuation requests:

- `hasMedia`: the conversation history contains media and may still require mechanical sanitization/transform (for example, converting old directed images into `[PROXY_HISTORICAL_VISUAL]` markers).
- `hasActiveMedia`: the current request actually contains media that is active after routing/freshness filtering and therefore has real media work to report.

In `VISION_ORCHESTRATION_MODE=directed`, a continuation whose history contains old screenshots but whose newest tool result is Bash/List/Text now has `hasMedia=true` and `hasActiveMedia=false`. Historical images are still removed from raw Base64 transcript input, but they do **not** trigger media usage bootstrap, `media_cache_miss`, `media_ready`, media heartbeat rendering, or the initial `正在請模型規劃下一步…` media-planning progress. A newly reacquired image in the newest message still produces the normal Directed Vision flow.

PDF, legacy external Vision, and Native Vision routing are unchanged.

## V0.29.44 Main-Directed External Image Vision

V0.29.44 adds an opt-in orchestration mode for **ordinary external images only**:

```env
VISION_ORCHESTRATION_MODE=directed
```

The default is `legacy`, so upgrading without this ENV preserves the V0.29.43 eager Proxy Vision pipeline byte-for-byte at the routing level. `directed` does not change PDF processing and does not override Native Vision raw passthrough.

Directed flow:

```text
Claude Code / user image
  -> Proxy validates + normalizes image and registers request-local asset metadata
  -> text-only Main model receives [PROXY_VISUAL_ASSET] descriptor + VisualInspect tool
  -> Main model chooses objective/questions and calls VisualInspect
  -> Proxy sends that one task-specific perception request to the external Vision model
  -> Vision returns visual_perception_v1 JSON
  -> Proxy validates/neutralizes JSON and returns it as tool_result
  -> Main model decides whether evidence is sufficient or whether Claude Code should re-read/crop/reacquire the image
```

`VisualInspect` deliberately has **no crop/region actuator**. If the current image resolution is insufficient, Vision may return normalized `follow_up_regions` (`0..1000`) explaining what area requires higher-resolution reacquisition. The Main model decides how to use normal Claude Code `Read`/`Bash` tooling to obtain a better image; the Proxy never chooses or performs a crop.

Directed images do not use the persistent Media Cache or same-session semantic continuation cache. Only request-local normalized image bytes/metadata are retained until the request finishes. Each `VisualInspect` call performs exactly one Vision upstream request: there is no directed auto-zoom, generic tiling, crop loop, quality retry, structured-extraction retry, or last-chance semantic salvage. Existing resource boundaries remain authoritative: image byte/pixel limits, Vision request timeout/concurrency, Managed Loop max rounds/deadline, cancellation, and exact-repeat no-progress detection.

Directed mode also uses **Fresh Image Only** semantics across Claude Code continuation requests. Claude Code resends full conversation history, so image blocks from earlier messages are converted to `[PROXY_HISTORICAL_VISUAL]` inert markers and are excluded from preflight, progress counts, request-local asset registration, and `VisualInspect` eligibility. Only image blocks in the newest message may become current `[PROXY_VISUAL_ASSET]` assets. If the Main model needs an earlier image again, it must explicitly reacquire it with normal Claude Code tools; that new `Read` result then becomes fresh visual input.

Vision is constrained to perception rather than task reasoning. Its JSON contains requested answers, observable evidence, uncertainty, and optional normalized follow-up regions; it must not decide the user's final task, issue shell commands, or recommend code changes. Malformed/invalid Vision JSON becomes a bounded `VisualInspect` tool error so the Main model—not the Proxy—decides the next action.

Routing precedence remains explicit:

```text
Native Vision eligible image + both native flags -> existing raw passthrough
otherwise ordinary image + directed           -> VisualInspect path
PDF / PDF-derived document pipeline            -> existing V0.29.43 PDF path
VISION_ORCHESTRATION_MODE=legacy or unset       -> existing eager Proxy Vision path
```


## V0.29.43 Base-Bound Runtime Clock — Superseded by V0.29.82

V0.29.43 originally regenerated a Base-bound runtime clock for every real model request/round. That behavior is retained here only as historical release context and is **superseded by V0.29.82**. New requests now use one cache-stable metadata timestamp per visible user interaction and restore previous interaction timestamps at their original user turns.

Configuration names remain:

```env
PROXY_RUNTIME_TIME_ENABLED=true
PROXY_RUNTIME_TIMEZONE=Asia/Taipei
```

See `docs/RUNTIME_CONTEXT_CACHE_STABILITY_v0.29.82.md` for the current semantics.


## V0.29.42 Canonical Startup Card Ownership

V0.29.42 fixes a real Claude Code startup race observed with V0.29.41. Claude Code can issue two Main requests for the same session only milliseconds apart: an earlier plain Anthropic request with `tools=0`, followed by the actual interactive request carrying the normal Claude Code tool declarations. V0.29.41 allowed the earlier plain request to reserve, send, and permanently commit the once-per-session CARD, so the real interactive request later logged `already_shown_or_reserved` and the user never saw the CARD in the main conversation.

The new ownership policy is:

```text
same Claude Code session
  ├─ plain Main request, tools=0
  │    → do not reserve / commit CARD immediately
  │    → defer CARD eligibility until visible progress actually opens
  │
  └─ canonical Main request, tools>0
       → reserve
       → CARD + "\\n" + content_block_stop
       → commit
```

A tool-bearing Main request is preferred because normal Claude Code interactive requests carry client tool declarations, while the observed auxiliary request did not. This criterion deliberately uses only the presence of tool declarations rather than a fixed tool count or fixed tool-name list, so Claude Code tool-set changes do not require Proxy updates.

Plain requests keep a bounded fallback. `ProgressStream` now supports an `onBeforeFirstVisible` hook. If a plain request is still alive when the existing visible-progress threshold is reached, the hook attempts the session CARD immediately before the first buffered progress block is flushed. Requests that finish before the 30-second threshold still emit neither progress nor fallback CARD. If a canonical request has already committed the session CARD, the fallback safely no-ops through the existing reservation state.

New diagnostics distinguish ownership mode:

- `startup_banner_deferred` with `reason=plain_request_waiting_for_visible_progress`
- `startup_banner_candidate.delivery_mode=canonical_interactive|progress_fallback`
- `startup_banner_sent.delivery_mode=...`
- `startup_banner_committed.delivery_mode=...`

No prompt contents, tool arguments, credentials, or session data beyond the existing session identifier are added to these diagnostics. Compact bypass, Managed Response Recovery, ToolSearch, WebSearch/WebFetch, Native/Proxy Vision, PDF processing, Main/Sub Agent policy, statusLine/preview, and the 30-second progress buffer remain unchanged.


## V0.29.41 Reliable Startup Card Delivery

V0.29.41 fixes intermittent first-turn startup-card visibility observed in Claude Code. The card no longer remains attached to an open progress block. It is emitted as its own complete Anthropic content block:

```text
content_block_start index=0
CARD
"\n"
content_block_stop index=0
```

If visible progress later crosses the 30-second gate, it opens a new content block at the next index; final model / tool content is shifted after every Proxy-owned block. This prevents index reuse and gives Claude Code a complete block boundary before Thought, WebSearch, tool, or final-response output begins.

The once-per-session state now uses `reserve → send → commit` semantics. A session is not permanently marked as having shown the card until `showStartupBanner()` has finished writing the CARD, newline, and `content_block_stop`. Failed delivery releases the reservation, allowing a later eligible Main request to try again. Tool-result continuations, Sub Agents, non-stream requests, and requests without a visible final user turn do not consume the card.

New safe diagnostics include `startup_banner_candidate`, `startup_banner_skipped`, `startup_banner_sent`, and `startup_banner_committed`, with bounded reason/state metadata and no prompt contents.

The V0.29.40 progress policy is unchanged: progress generated before 30 seconds remains buffered; requests finishing before 30 seconds emit no synthetic progress; requests still running at 30 seconds flush buffered progress in order and continue live.


## V0.29.40 30-Second Buffered Progress + Startup Card Flush

V0.29.40 keeps the existing once-per-Main-session startup card, but emits a separate `\n` text delta immediately after the card. This gives Claude Code a clean boundary to render the full card before any later progress appears.

Visible synthetic progress now uses a 30-second gate by default (`PROGRESS_VISIBLE_AFTER_MS=30000`):

- progress generated before 30 seconds is buffered in original order, including forced milestones and semantic heartbeat events;
- the startup card does **not** open the progress gate early;
- if the request is still active at 30 seconds, every buffered progress entry is flushed in order, then later progress continues live;
- if the request completes before 30 seconds, buffered progress is never emitted;
- SSE transport pings and non-visible protocol/usage traffic remain independent from this visible-progress gate;
- Sub Agent visible-progress policy remains unchanged.

This preserves the existing append-only single-line timeline once progress becomes visible; it does not use `\r` or ANSI cursor manipulation.

## V0.29.39 Malformed Tool JSON Diagnostics

V0.29.39 is diagnostics-only. When the Base vLLM closes a streamed `tool_use` block with malformed or truncated `input_json_delta`, the collector still rejects the response with `vllm_invalid_stream`, but it now keeps reading the remaining Anthropic SSE framing long enough to capture the final `message_delta` evidence when available.

The failure diagnostics now include:

- `tool_index` / `tool_name`
- `partial_json_bytes`
- `partial_json_tail` bounded to the final 1024 UTF-8 bytes
- `stop_reason`
- `output_tokens`
- request `max_tokens`
- `request_stage=managed_model_round` for failures occurring inside a managed Base round

This release does **not** auto-close braces, repair or execute partial tool input, retry `vllm_invalid_stream`, or add a new Managed Recovery route. The malformed tool call remains a hard API error so the new evidence can distinguish token-budget truncation from malformed model/parser output before recovery semantics are changed.

## V0.29.38 True Single-Line Incremental Timeline

V0.29.38 fixes the V0.29.37 snapshot renderer. A model-progress block now owns exactly one physical timeline row. The localized header is emitted once on the first visible model event; later state changes append only the new fragment to that same row. There is no timeline replay, no carriage return, and no newline between timeline updates.

Wire-level example:

```text
"處理中 · 17:43:48 ○ 1s ◐"
" 4s ◆"
" 5s ◇"
" 5s ◆"
" 6s ◇"
" 7s 已產生下一步工具；交還執行…"
```

The user therefore sees one line grow in place as Claude Code consumes the streamed text deltas:

```text
處理中 · 17:43:48 ○ 1s ◐ 4s ◆ 5s ◇ 5s ◆ 6s ◇ 7s 已產生下一步工具；交還執行…
```

The real liveness heartbeat remains a streamed delta. The first heartbeat group appends ` |`; consecutive heartbeats append only `|`, producing `||...` without replaying the header. Semantic transitions append `<elapsed>s <glyph>` immediately, and `◆ ↔ ◇` alternation remains lossless. `↻` busy/retry and `| ⚠` stall-warning markers stay inline. If a startup/media banner already opened the progress content block, the model timeline opens one new row exactly once and then stays on that row.

The V0.29.35 second-row statusLine preview and `◆ CCTP <version>` branding are unchanged. No routing, Vision, ToolSearch, Web, Compact, recovery, ENV, or cache-generation behavior changes.

## V0.29.37 Cumulative Timeline Snapshots

V0.29.37 keeps the V0.29.36 compact model-progress vocabulary but changes the streaming contract. Progress is no longer rendered as a sequence of tiny append fragments that only becomes readable after the whole stream is concatenated. Instead, every semantic state transition and every real 30-second liveness heartbeat emits a new complete snapshot line containing the timeline accumulated so far.

Example state progression:

```text
處理中 · 17:10:12 ○ 2s
處理中 · 17:10:12 ○ 2s ◐ 22s
處理中 · 17:10:12 ○ 2s ◐ 22s ◆ 25s
處理中 · 17:10:12 ○ 2s ◐ 22s ◆ 25s ◇ 25s
處理中 · 17:10:12 ○ 2s ◐ 22s ◆ 25s ◇ 25s ◆ 25s
處理中 · 17:10:12 ○ 2s ◐ 22s ◆ 25s ◇ 25s ◆ 25s ◇ 26s ◆ 26s
處理中 · 17:10:12 ○ 2s ◐ 22s ◆ 25s ◇ 25s ◆ 25s ◇ 26s ◆ 26s ◇ 27s 已產生下一步工具；交還執行…
```

A timeline node is closed when the next semantic phase starts, so the elapsed value appears after the phase glyph (`○ 2s`, `◐ 22s`, `◆ 25s`, `◇ 25s`). Response and tool phases may alternate repeatedly; no `◆/◇` transition is collapsed merely because the same glyph appeared earlier in the request.

If the active phase remains unchanged long enough for the existing semantic heartbeat to fire, the heartbeat immediately emits another full snapshot and remains attached to that active phase:

```text
處理中 · 17:10:12 ○ 2s ◐ |
處理中 · 17:10:12 ○ 2s ◐ ||
處理中 · 17:10:12 ○ 2s ◐ || 65s
```

Each `|` still corresponds to a real streamed liveness heartbeat; bars are not synthesized after the fact. `↻` busy/retry and `| ⚠` stall-warning semantics remain visible. Recovery attempts keep cumulative timing and may add another waiting attempt without resetting the request clock. The compact native statusLine brand remains `◆ CCTP <version>`, and the V0.29.35 second-row `↳ ...▌` semantic preview is unchanged. No new ENV variables or cache-generation changes are introduced.


## V0.29.36 Single-Line Model Progress Timeline

V0.29.36 replaces the verbose model-progress block with one append-only row. The row starts when an actual Base-model attempt begins and remains on the same line for waiting, thinking, response, tool generation, heartbeat liveness, recovery attempts, and final handoff:

```text
處理中 · 15:52:07 ○ || 62s ◐ | 95s ◆ || 130s ◇ | 168s 已產生下一步工具；交還執行…
```

The symbols are intentionally orthogonal:

- `○` — an upstream model request was sent and the Proxy is waiting for semantic output;
- `◐` — thinking phase entered;
- `◆` — response phase entered;
- `◇` — tool-generation phase entered;
- `|` — one real semantic liveness heartbeat. The existing heartbeat cadence is preserved; bars are not synthesized afterward and are never compressed into `×N`;
- `↻` — explicit upstream busy/retry wait;
- `| ⚠` — a heartbeat that has crossed the existing stall-warning threshold.

Elapsed values are cumulative from the first model attempt in the current progress timeline. A continuation/recovery attempt appends another `○` without resetting the elapsed clock. Heartbeat bars within the same phase are compacted visually by concatenation (`||`, `|||`) while each bar still arrives as a distinct streamed text delta. Phase transitions reset the visual bar run.

If startup/media progress has already opened the Proxy progress block, the model timeline opens exactly one new row and then remains append-only on that row. Generic PDF/media progress keeps its existing renderer. Existing Main/Sub visibility policy, SSE ping transport liveness, managed recovery, ToolSearch, Native/Proxy Vision, WebSearch/WebFetch, and Context Compact behavior are unchanged.

The native Claude Code statusLine brand is shortened from `◆ CC TOOL PROXY <version>` to:

```text
◆ CCTP 0.29.36 │ ▦ 1   ▶ 1   ⋯ 0 │ ◓ 思考中 │ 45s │ 11.26 KB │ 278 B/s
```

The V0.29.35 optional second-row semantic preview (`↳ ...▌`) remains unchanged. No new ENV variables are introduced; cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.35 Two-Line Streaming Status Preview

V0.29.35 keeps the existing first-row `◆ CC TOOL PROXY ...` runtime telemetry and adds an optional second statusLine row with the latest bounded model semantic preview:

```text
◆ CC TOOL PROXY 0.29.35 │ ▦ 1   ▶ 1   ⋯ 0 │ ◓ 思考中 │ 45s │ 11.26 KB │ 278 B/s
↳ 這把管理方向性講清楚了。我重新整理管理方向的圖，注▌
```

When a new logical line begins, the client renders a complete replacement frame instead of emitting terminal cursor controls. `CURRENT` overlays `PRE` from the left and `▌` marks the wipe boundary:

```text
↳ 我重新整▌方向性講清楚了。我重新整理管理方向的圖，注意這與前面
↳ 我重新整理管理方▌楚了。我重新整理管理方向的圖，注意這與前面
```

The renderer never uses `\r`, cursor-up or erase-line ANSI sequences. Thinking and response channels are isolated; a response line never overlays a prior thinking line. `input_json_delta` / tool arguments are never previewed. New model rounds clear preview state. Proxy telemetry retains at most 2048 code points for PRE and CURRENT independently.

The statusLine client uses local `COLUMNS` to keep the second row bounded (120-column fallback) and computes CJK/wide Unicode width in terminal cells instead of JavaScript string length. If CURRENT itself becomes wider than one row, preview switches to tail-follow mode:

```text
↳ …重新整理管理方向的圖，注意這與前面的設計其實是不同層次▌
```

`GET /cc-tool-proxy/status/<session-id>` now includes a bounded `preview` object with `phase`, `previous_line`, and `current_line`. This is intentionally content-bearing semantic preview telemetry from V0.29.35 onward; prompts, tool JSON, API keys and Processor source content remain excluded, and polling still never invokes Base vLLM or an auxiliary model. First-row status telemetry remains usable if a Claude Code/TUI build suppresses multi-line statusLine output. No new ENV variables are introduced; cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.34 PDF Zoom Context Continuity

V0.29.34 strengthens deterministic PDF zoom analysis without turning sequential tiles into one unbounded Vision conversation. DIAGRAM/DENSE_PAGE fallback tiles and SCHEMATIC tiles remain isolated one-image Vision requests, but each tile prompt now includes a bounded `VCC_PDF_ZOOM_CONTEXT` capsule.

The capsule contains:

- the whole-page Vision overview, bounded to a small carry-forward budget;
- bounded native PDF text for the same page when available;
- observations from at most two already-completed tiles whose normalized bounding boxes actually overlap the current tile;
- uncertainty lines from those neighboring observations;
- an explicit instruction to re-verify carried observations against the current tile before asserting continuity.

The capsule is capped at 4,200 characters and does **not** copy the prior Vision transcript, assistant/tool messages, crop-tool conversation, or non-adjacent tile evidence. This limits context growth and reduces error propagation while preserving enough page-level continuity for cross-tile nets, arrows, labels, buses, and schematic relationships.

Model-requested `request_image_crop` behavior is unchanged: precise crops still continue inside the existing Visual Model conversation. PDF overlap remains 15% for generic DIAGRAM/DENSE_PAGE zoom tiles and 20% for SCHEMATIC tiles. No new ENV variables or cache-generation changes are introduced.


## V0.29.33 Neutral Timestamped Model Progress

V0.29.33 changes only the user-visible model-progress presentation. The first visible progress block now captures the Proxy process local time once and renders a stable 24-hour `HH:mm:ss` timestamp for the lifetime of that block. Traditional Chinese output is:

```text
模型處理中 · 09:43:02
  ◐ 模型開始思考 · 0 B
  ◐ 模型思考中 · 2s · 6 B · 6 B/s
  ◆ 模型開始回應 · 596 B
  ◇ 模型建立工具動作 · 713 B
  模型已產生下一步工具；正在交還 Claude Code 執行…
```

The same contract is localized for every supported response locale:

- `zh-TW`: `模型處理中 · HH:mm:ss`
- `zh-CN`: `模型处理中 · HH:mm:ss`
- `en-US`: `Model processing · HH:mm:ss`
- `ja-JP`: `モデル処理中 · HH:mm:ss`
- `ko-KP`: `모델 처리 중 · HH:mm:ss`

Visible progress wording is role-neutral in all five locales: `主模型` / `Main model` / `メインモデル` / `주 모델` labels are replaced with neutral `模型` / `Model` / `モデル` / `모델`. This is presentation-only and does not change model routing, Main/Sub detection, progress ownership, Native Vision, PDF/Proxy Vision, ToolSearch, WebSearch/WebFetch, Context Compact, or recovery behavior.

History stripping remains backward-compatible with the previous localized headers (`目前處理進度：`, `当前处理进度：`, `Current progress:`, `現在の処理状況：`, `현재 처리 상태:`) and the older byte-bearing progress header forms, so prior transcripts are still removed before model reuse.

## V0.29.32 Clean Native Vision Raw Progress

When `VLLM_BASE_VISION_ENABLED=true` and `VISION_NATIVE_PASSTHROUGH=true`, a request whose media is entirely eligible `read_image` / `direct_image` raw passthrough now uses **Main-model-only progress presentation**. The Proxy no longer emits `media_cache_miss`, `media_ready`, `檔案：...`, `圖片 n/n`, or other media wrapper text for that raw-only path. The original image block is still sent only to Base `/v1/messages`, exactly as in V0.29.31.

Mixed requests and any request that actually enters PDF/Proxy Vision keep the existing media progress UI. If Base `/v1/messages` rejects image capability and runtime fallback activates, the Proxy immediately leaves raw-only progress mode so the real Proxy Vision work is visible again. No new ENV is introduced.

## V0.29.31 Empty End-Turn Recovery / Native Vision Probe Reduction

V0.29.31 addresses an observed Base-vLLM failure mode where a valid Anthropic SSE stream can terminate with `stop_reason=end_turn` while containing no text, thinking, or tool blocks. Such a response is now classified as `upstream_empty_end_turn` rather than ordinary missing-visible-text continuation. The Proxy does not preserve a meaningless 0-character state and does not append a continuation instruction. It regenerates the **original semantic request once**; a second empty end-turn fails with the dedicated bounded error `empty_end_turn_recovery_exhausted`.

The bounded regeneration preserves the client's original reasoning effort and request semantics. V0.29.31 deliberately does **not** introduce automatic model-specific effort lowering. Diagnostics record safe metadata such as requested effort, message/image counts, generation parameters, and a bounded SSE event-name/count fingerprint without logging prompt text, image Base64, or model content.

For Native raw Vision (`VLLM_BASE_VISION_ENABLED=true` and `VISION_NATIVE_PASSTHROUGH=true`), the operator capability declaration is now trusted on the normal path. Raw image blocks are sent to the actual Base `/v1/messages` inference request and are no longer duplicated into a full-image internal `/v1/messages/count_tokens` capability probe. Streaming requests may still use a text-only placeholder usage bootstrap for progress accounting; that bootstrap contains no raw image. Explicit client calls to `/v1/messages/count_tokens` retain normal count-token semantics.

If the actual `/v1/messages` request explicitly rejects image/vision input with a supported 400/415/422 capability error, the Proxy performs the existing Proxy Vision transformation and retries Base once. This runtime fallback applies to managed and non-managed streaming/non-streaming paths. Generic Base 5xx/network failures remain Base failures and are not silently converted into Vision fallback.

No new ENV variables are added. `media-v8`, `visual-v18`, and `evidence-v14` stay unchanged. `read_pdf_image`, PDF/technical media, ToolSearch, WebSearch/WebFetch, Main/Sub progress, Context Compact, and the existing phase-aware stall-recovery behavior are unchanged.

## V0.29.30 Native Vision Raw Passthrough

V0.29.30 tightens the V0.29.29 Native Vision contract. With both settings enabled:

```env
VLLM_BASE_VISION_ENABLED=true
VISION_NATIVE_PASSTHROUGH=true
```

Claude Code `Read(image)` (`read_image`) and ordinary `direct_image` blocks are selected by provenance **before** media staging. Their original `tool_use -> tool_result -> image` conversation structure and original image content block are forwarded to Base vLLM unchanged. The Proxy does not decode the selected image into a temporary `proxy_file`, does not rehydrate/re-encode it, and does not replace it with visual evidence. In other words, there is no `proxy_file` rehydration on the normal Native Vision path.

The Proxy still performs its normal request routing, safety boundaries, model selection, progress/liveness, and managed-tool handling around the request. "Raw passthrough" specifically means that eligible image content and its Claude Code conversation context are not rewritten by the media/Vision pipeline before Base vLLM sees them.

`read_pdf_image`, PDF documents, and generic `tool_result_image` remain on the existing Proxy Vision/evidence path. Mixed requests preserve eligible raw Native Vision images while independently transforming only the PDF/technical media that require Proxy processing. If Base explicitly rejects image/vision input during the existing capability preflight, the request may still fall back to the configured `VLLM_VISION_*` pipeline; ordinary Base 5xx/network failures are not treated as capability rejection.

No new ENV variables are added. `media-v8`, `visual-v18`, and `evidence-v14` remain unchanged. Local ToolSearch, WebSearch/WebFetch, Main Agent visible progress, Sub Agent liveness-only behavior, Context Compact ping-only liveness, and Managed Response Recovery are unchanged.

## V0.29.29 Native Vision Provenance Routing

V0.29.29 lets a vision-capable Base/main model inspect ordinary images directly instead of forcing every image through the auxiliary Vision worker first. The feature is opt-in and requires both settings:

```env
VLLM_BASE_VISION_ENABLED=true
VISION_NATIVE_PASSTHROUGH=true
```

Both default to `false`, so upgrading without changing ENV preserves the V0.29.28 media path. When both are enabled, provenance controls routing rather than filename or screenshot heuristics: Claude Code `Read(image)` (`read_image`) and `direct_image` stay as image content for Base Native Vision, while `read_pdf_image`, PDF documents, and generic `tool_result_image` continue through the existing Proxy Vision/evidence pipeline. No `screenshot.png`-style filename classifier is used.

The Proxy preflight still stages large/base64 media as request-scoped `proxy_file` handles. Before Base Native Vision, an eligible image is safely rehydrated into a clean Anthropic base64 image block; internal paths, cache keys, and media hashes are not exposed upstream. A native-only request does not receive the Proxy visual evidence contract. Mixed requests may contain raw Native Vision images together with Proxy-generated evidence for PDF/technical media; the evidence contract is injected only when Proxy evidence is actually present.

For eligible Native Vision requests, the existing Base `/v1/messages/count_tokens` usage preflight also acts as a capability probe. If Base explicitly returns a 400/415/422-style rejection stating that image/vision input is unsupported, V0.29.29 falls back to the configured `VLLM_VISION_*` Proxy Vision pipeline and continues with visual evidence. Transient Base 5xx/network/preflight failures are **not** reclassified as lack of vision support; the request keeps normal Base error semantics instead of silently switching models.

`VLLM_VISION_URL`, `VLLM_VISION_MODEL`, `VLLM_VISION_PROVIDER`, and the rest of the existing Vision settings remain responsible for PDF/technical analysis and Native Vision fallback. If no usable Proxy Vision backend is configured, an explicitly rejected Native Vision request has no external analyzer to fall back to.

V0.29.29 does not change `media-v8`, `visual-v18`, or `evidence-v14`. Local ToolSearch, WebSearch/WebFetch, Main Agent visible progress, Sub Agent liveness-only behavior, Context Compact ping-only liveness, and Managed Response Recovery are unchanged. Release records remain under `change_log/`.

## V0.29.28 Local ToolSearch / Deferred Tool Loading

V0.29.28 turns the V0.29.27 ToolSearch foundation into a bounded local execution bridge. When Claude Code declares `tool_search_tool_regex_*` or `tool_search_tool_bm25_*`, the Proxy keeps `defer_loading:true` MCP/plugin definitions in a request-local catalog instead of forwarding all of those schemas to Base vLLM. The Base model receives the ToolSearch schema, eager/core tools, and only deferred tools that have been materialized for the current task.

For Claude Code using a custom `ANTHROPIC_BASE_URL`, enable its ToolSearch feature with `ENABLE_TOOL_SEARCH=true`; Claude Code otherwise disables MCP ToolSearch by default for non-first-party gateways. The Proxy does **not** auto-defer arbitrary tools when ToolSearch is absent: a request without a ToolSearch declaration is preserved unchanged, including any `defer_loading` fields.

Core/eager tools remain immediately visible. This includes Claude Code basics such as `Read`, `Write`, `Edit`, `Bash`, `Glob`, `Grep`, `Agent`/`Task`, plus `WebSearch` / `WebFetch` and the ToolSearch tool itself. Native WebSearch/WebFetch declarations are normalized by the existing web bridge before deferred filtering, so web research remains directly available and does not require a ToolSearch round.

Local ToolSearch is deterministic and does not call another LLM. Regex mode searches tool names, descriptions, argument names, and argument descriptions with case-insensitive JavaScript `RegExp`; BM25 mode searches the same local catalog by natural-language relevance. The default result limit is 5 and the local hard cap is 16 materialized results per search. JavaScript regex syntax is a compatibility subset rather than a claim of exact Python-regex parity with Anthropic's hosted implementation.

A ToolSearch call is consumed internally by the Proxy. Matching deferred definitions are materialized into the next Base-model round; Claude Code receives only the final real MCP/native `tool_use`, so actual tool execution and `tool_result` lifecycle remain Claude Code-owned. Deferred tools already present in assistant `tool_use` history are sticky-materialized on the next request to avoid unnecessary rediscovery.

ToolSearch has an independent hard budget of three internal search rounds. The fourth search returns a bounded `tool_search_budget_exhausted` tool result without executing another search or failing the top-level `/v1/messages` request. Invalid regex is similarly converted into a bounded local tool-result error. This budget is separate from Managed Response Recovery and existing managed WebSearch/WebFetch round controls.

No persistent Tool Catalog cache is introduced in V0.29.28; catalog state/indexing is request-local. No new Proxy ENV variables are added. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`. Main Agent progress, Sub Agent liveness-only behavior, Context Compact ping-only liveness, Managed Response Recovery, and Vision/PDF/Image behavior are unchanged. Release records remain under `change_log/`.

## V0.29.27 Server Capability Discovery / ToolSearch Foundation

V0.29.27 inventories Anthropic server-tool declarations before the existing `/v1/messages` routing logic. `tool_search_tool_regex_*` and `tool_search_tool_bm25_*` declarations are identified as discovery-only capabilities. The Proxy records only bounded metadata: ToolSearch variants, eager/deferred tool counts, total catalog size, and a SHA-256 catalog fingerprint. Tool descriptions, schemas, prompts, and tool arguments are not copied into these diagnostics.

This release is deliberately **diagnostic passthrough**, not a ToolSearch execution bridge. The incoming request remains unchanged. Known currently unsupported Anthropic server-tool declarations (`code_execution_*`, `advisor_*`, and `mcp_toolset`) produce explicit warning diagnostics instead of silently passing without observability, but V0.29.27 still does not emulate or execute those services. No new server-tool type is converted into a Claude Code client tool.

Response observation now inventories `server_tool_use`, `tool_search_tool_result`, and nested `tool_reference` blocks while preserving the response object/SSE lifecycle unchanged. Unknown response-side `server_tool_use` names produce an explicit warning, and referenced tool names are represented only by a SHA-256 fingerprint in diagnostics. This foundation is intended to capture real Claude Code ToolSearch traffic before a later release implements local execution semantics.

No new ENV variables are introduced. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`. Main Agent progress, Sub Agent liveness-only behavior, Context Compact ping-only liveness, Managed Response Recovery, and Vision/PDF/Image behavior are unchanged. Release records remain under `change_log/`.

## V0.29.26 Deterministic Zoom Budget Isolation

V0.29.26 fixes a visual fallback accounting bug where automatic overlapping Generic Zoom tiles were created through `authorizeCrop()` and therefore consumed the same root crop quota reserved for model-requested `request_image_crop` operations. Generic Zoom now uses a deterministic region authorization path plus `registerRegion()`: the tile keeps root lineage and pixel coordinates but does not increment model crop count or crop depth. A precise crop requested from a zoom tile still starts at depth 1 and remains subject to the existing root crop safety limit.

Crop count/depth/round exhaustion is treated as a terminal visual-budget condition rather than a fatal media-transform failure. The Vision worker disables further crop tools immediately, finishes from the original frame and successful crops, and preserves uncertainty. If a Generic Zoom tile encounters a visual budget condition, that tile is recorded as an evidence gap, the composite becomes non-cacheable partial evidence, and later tiles/images continue. `vision_zoom_summary` now includes `budget_exhausted_count`.

Progress text distinguishes crop-budget exhaustion from ordinary vision failures, including `此圖片已達安全局部裁切上限` and `zoom tile N/M 將使用現有證據並繼續`. No crop quota is increased and no new ENV variable is introduced. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`; release records remain under `change_log/`.

## V0.29.25 Managed Response Recovery

V0.29.25 converts a recoverable managed streaming stall from a terminal API error into a bounded continuation. The Anthropic SSE collector records checkpoints only at semantic boundaries. Completed `text` and fully parsed `tool_use` blocks may be preserved; `thinking` is not merged across attempts, and partial text/tool JSON is never delivered as recovered output.

When a streaming response stalls after a semantic checkpoint, the failed upstream attempt is aborted and the Proxy starts an internal recovery request containing a bounded summary of the completed checkpoint plus metadata about the interrupted block. Recovery asks the Base model to continue the same task without repeating preserved text or completed tool calls. The final merge deduplicates completed tool calls by tool id/signature. Recovery happens before Claude Code tool handoff, so a half-generated tool call cannot be executed twice.

The ordinary `MANAGED_MODEL_STALL_TIMEOUT_MS` remains the thinking/response inactivity budget. Tool phase uses a derived inactivity budget of `max(300000 ms, MANAGED_MODEL_STALL_TIMEOUT_MS × 3)` because streaming tool parsers may buffer long JSON arguments. No new ENV variable is introduced. A semantic stall may recover at most two times; if no checkpoint exists, the legacy stall error remains unchanged.

Main Agent visible progress reports recovery as `↻ 主模型輸出中斷；正在從最近完成狀態恢復…`. Sub Agent remains liveness-only, so the same internal recovery is invisible in its transcript. V0.29.24 Context Compact ping-only liveness and Main-owned global status telemetry are unchanged. Release records remain under `change_log/`; cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.24 Context Compact Liveness-Only SSE

V0.29.24 closes the transport-liveness gap on the external Context Compact route. For `stream:true` compact requests, the Proxy now opens an Anthropic SSE response immediately and emits a ping-only keepalive before waiting for the external Ollama/vLLM compact backend. The keepalive uses the existing `PROGRESS_PING_INTERVAL_MS` cadence and never emits `目前處理進度：`, `text_delta`, or `thinking_delta` progress.

The compact liveness stream intentionally does **not** send `message_start` early. When the external compact backend succeeds, keepalive stops and the normal compact `message_start` / summary / `message_stop` sequence follows. When the external compact backend fails, keepalive stops and the existing Base compact fallback SSE is piped into the already-open response. Non-stream compact behavior is unchanged.

Main Agent visible progress and V0.29.23 Sub Agent liveness-only policy are unchanged. No new ENV variables are introduced. Release records remain under `change_log/`; cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.23 Sub Agent Liveness-Only Progress

V0.29.23 formalizes the UI boundary proven by live V0.29.21/V0.29.22 testing:

```text
Main request
├─ SSE ping                         → transport liveness
└─ Proxy progress text/text_delta → visible `目前處理進度：...`

Sub Agent request
├─ SSE ping                         → transport liveness
├─ Proxy text_delta progress       → disabled
├─ Proxy thinking_delta progress   → disabled
└─ final assistant/tool response   → normal Claude Code stream
```

Sub Agent requests still create a `ProgressStream` so the client connection receives the initial SSE `ping` and the configured 5-second keepalive pings while waiting for Base-model output. `visibleProgressEnabled=false` makes `update()`, startup banner output, and semantic progress heartbeat content no-ops for Sub Agent requests. This suppresses both `text_delta` and `thinking_delta` synthetic progress without suppressing the actual model response or tool-use handoff.

Main Agent behavior is unchanged: visible progress, semantic heartbeat, model phase transitions, tool handoff messages, and the global `◆ CC TOOL PROXY ...` status line remain available. Runtime telemetry continues to count Sub Agent activity in aggregate `sessions / active / waiting`, while global phase/elapsed/bytes ownership stays Main-only.

The Proxy still does not configure `subagentStatusLine`, does not freeze or rewrite Claude Code's native Sub Agent task description, and does not ship a Sub Agent row renderer. Claude Code remains free to update its own native activity description.

Starting with V0.29.23, release change records are stored under `change_log/` rather than the project root. This includes `CHANGELOG.md`, all historical `V*-更新說明.md`, `V*-實作與驗證報告.md`, and diagnostic release notes. No new ENV variables are introduced. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.22 Unified Visible Progress (superseded)

V0.29.22 removes agent-context-based progress carrier selection. Every streamed `/v1/messages` turn now opens the same `ProgressStream` and emits Proxy-owned progress through a normal assistant text block:

```text
Main request
└─ Proxy progress → assistant text block / text_delta

Sub Agent request
└─ Proxy progress → assistant text block / text_delta

WebSearch / WebFetch / Read / Bash tool result
└─ next model turn → new ProgressStream → text_delta progress again
```

This release deliberately separates **progress visibility** from Claude Code's native Sub Agent row behavior. The Proxy does not configure `subagentStatusLine`, does not bind Agent descriptions to progress output, and does not attempt to freeze the native row. Live V0.29.21 testing showed that Claude Code can update the native Sub Agent description to current activity (for example, from an initial research description to a directory-listing/search activity) even when Proxy synthetic progress is no longer ordinary assistant text. V0.29.22 therefore treats that row as Claude Code-owned UI and leaves it untouched.

The V0.29.21 synthetic thinking-progress format remains recognized only for backward-compatible history cleanup. `stripProgressHistory()` continues to remove old Proxy-owned thinking progress before model reuse while preserving real model thinking/signatures.

The global Claude Code `statusLine` remains **Main-owned**: Proxy-wide counters include Main and Sub Agent work, but the phase/elapsed/bytes state shown by `◆ CC TOOL PROXY ...` is selected only from Main request telemetry. Existing 5-second SSE ping and 30-second semantic heartbeat behavior remain unchanged. No new ENV variables are introduced. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.21 Sub Agent Immutable Task Name (superseded)

V0.29.21 makes Claude Code's native Sub Agent task name an immutable UI boundary from the Proxy's point of view. The Proxy still emits the same semantic progress lifecycle for every `/v1/messages` turn: waiting, thinking, response, tool handoff, 30-second semantic heartbeat, and a fresh lifecycle after WebSearch, WebFetch, Read, Bash, or another tool-result continuation. The distinction is only the wire carrier used for Proxy-owned progress content:

```text
Main request
└─ Proxy progress → assistant text block / text_delta

Sub Agent request
└─ Proxy progress → thinking block / thinking_delta

Claude Code native Sub Agent task row
└─ no Proxy row override, no title prefix, no subagentStatusLine
```

The Sub Agent carrier is selected only after Claude Code request metadata identifies `agent_context=subagent`. This prevents Proxy-generated `目前處理進度：...` text from becoming ordinary assistant text that Claude Code can reuse as the latest Sub Agent activity/title summary. The model/tool lifecycle itself is not suppressed or deferred. WebSearch/tool-result continuation requests reopen the same Sub Agent thinking-progress carrier on every turn.

`stripProgressHistory()` recognizes both historical text-based Proxy progress and the V0.29.21 synthetic thinking-progress block. The synthetic progress block is removed before model reuse, so an unsigned Proxy-owned thinking block cannot enter the next Base-model prompt. Real model thinking blocks and signatures are preserved unchanged.

The global Claude Code `statusLine` remains **Main-owned** from V0.29.20: Proxy-wide counters include Main and Sub Agent work, but the phase/elapsed/bytes portion shown by `◆ CC TOOL PROXY ...` is selected only from Main request telemetry. V0.29.21 does not restore the retired V0.29.19 `subagentStatusLine` hook and does not ship any Sub Agent row renderer.

No new ENV variables are introduced. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.20 Main-Owned Status Telemetry

V0.29.20 defines one progress contract for every Claude Code `/v1/messages` turn. Main and Sub Agent requests both open the same `ProgressStream`, emit the same `目前處理進度：` lifecycle, preserve ping/semantic heartbeat liveness, and restart progress normally on the next turn after WebSearch, WebFetch, Read, Bash, or another Claude Code tool result. Agent context no longer changes whether semantic progress is emitted.

The only Main/Sub Agent distinction is **telemetry ownership**. `RuntimeTelemetry.beginRequest()` records the request context, but `snapshotSession()` selects only the active Main request for the phase/elapsed/bytes portion of the global status line. Sub Agent requests continue to count in Proxy-wide `▦ sessions / ▶ active / ⋯ waiting` counters, but they cannot overwrite the Main phase. If Main has no active request, the status line uses the remembered Main state and normally shows idle even while Sub Agents remain active.

```text
Main request        ─┐
                    ├─ same ProgressStream → execution transcript
Sub Agent request   ─┘

RuntimeTelemetry
├─ Main request     → owns `○/◐/◆/◇ ...` phase on global statusLine
└─ Sub Agent        → aggregate counters only
```

Claude Code's native Sub Agent task row is intentionally untouched. V0.29.20 does **not** configure or ship a `subagentStatusLine` override, does not prefix Agent descriptions into assistant progress text, and does not suppress Sub Agent progress. If V0.29.19 host configuration added `subagentStatusLine`, remove that key and delete `~/.claude/cc-tool-proxy-subagent-statusline.js`. Keep only the existing global status-line client:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/cc-tool-proxy-statusline.js",
    "refreshInterval": 1,
    "padding": 0
  }
}
```

No new ENV variables are introduced. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.19 Claude Code Native Sub Agent Row Isolation (superseded)

V0.29.19 experimented with Claude Code `subagentStatusLine` to isolate the collapsed Sub Agent row from Proxy semantic progress. V0.29.20 retires that approach because it replaced the whole native row instead of merely preserving Claude Code's original task name. The V0.29.19 release notes are retained only as historical documentation; do not install its Sub Agent status-line script for V0.29.20.

## V0.29.18 Sub Agent Every-Delta Title Anchoring

V0.29.18 keeps the V0.29.17 `SubagentDisplayRegistry` and changes only title-bearing progress rendering. When `progressTitle` is bound for a Sub Agent, every visible progress delta repeats the stable Agent description, the localized progress header, and the newest progress message. This targets Claude Code TUI behavior observed in real logs where a Sub Agent row starts correctly but later changes to `目前處理進度：…` after a 30-second semantic heartbeat or later phase delta.

Main Agent progress is intentionally unchanged: without `progressTitle`, only the first visible delta contains `目前處理進度：`, and subsequent deltas remain append-only status lines. Sub Agent progress remains visible and transport heartbeat behavior is unchanged. Because Anthropic `text_delta` is append-only, the Sub Agent transcript will contain repeated title/header groups; this is an intentional compatibility trade-off for this release.

## V0.29.17 Sub Agent Title-Anchored Progress

V0.29.17 preserves the V0.29.16/V0.29.12 visible-progress behavior while preventing later Sub Agent turns from replacing the Claude Code agent row with `目前處理進度：…`. Parent `Agent`/`Task` handoffs are recorded in a bounded in-memory registry. The child `x-claude-code-agent-id` is bound to the original short `description` by exact prompt fingerprint when the child request first arrives; later WebSearch/tool-result continuations reuse that binding.

For a bound Sub Agent, the proxy-owned text block is rendered as:

```text
<original Agent description>
目前處理進度：
<live progress>
```

Main Agent progress formatting is unchanged. Sub Agent startup banners are suppressed so the stable task title remains the first visible line, while ping and semantic progress continue normally. Title-anchored progress blocks are still recognized and removed by `stripProgressHistory()` before model reuse. No new ENV is added. The registry is bounded/TTL-based and diagnostics log only fingerprints/lengths, never literal Agent prompt, description, or agent id.

## V0.29.16 Diagnostic-First Claude Agent UI Tracing

V0.29.16 is rebuilt **directly from the V0.29.12 release baseline**. V0.29.13, V0.29.14, and V0.29.15 introduced experimental Agent/sub-agent progress suppression and deferral policies; none of those policies are carried into this release. **V0.29.12 visible progress semantics are preserved** for both the main Claude Code view and sub-agent execution views.

This release does not attempt another speculative UI fix. Instead, it adds safe correlation diagnostics around the exact lifecycle that produced the original symptom where Claude Code displayed `目前處理進度：…` in place of a sub-agent work name.

The new events are:

- `claude_agent_request_observed`: records whether the request has Claude Code agent/parent-agent headers, short SHA-256 fingerprints for correlation, declared `Agent`/`Task` tool names, stream mode, and message count.
- `proxy_progress_first_visible`: records when the Proxy first creates its visible progress content block, including phase, sequence, elapsed time, agent context, and the content index used by the unchanged V0.29.12 progress stream.
- `claude_agent_handoff_observed`: records when a final Base response contains `Agent` or legacy `Task` tool-use blocks, their response block indexes, short fingerprints for tool-use ids and descriptions, description length, stop reason, and whether visible Proxy progress had already appeared.

These events intentionally do **not** log API keys, authorization headers, prompts, message contents, Agent prompt fields, literal Agent descriptions, literal agent ids, or literal tool-use ids. Correlation-sensitive values are represented only by 12-hex SHA-256 prefixes plus lengths where useful.

The Agent UI diagnostic layer is observational only. It does not alter `ProgressStream.update()`, content-block numbering, `Agent.input`, `Task.input`, main/sub-agent request routing, or the V0.29.12 memory lifecycle fixes. Persistent cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`, and no new ENV is added.

## V0.29.12 Runtime Memory Lifecycle Hardening

V0.29.12 closes a confirmed long-lived `ProgressStream` retention path on client disconnect. Every request exit path now reaches an idempotent `ProgressStream.dispose()` safety net. `dispose()` clears the keepalive ping timer, semantic heartbeat timer, delayed visibility timer, and pending progress state, waits for queued writes to settle, then releases response and callback references. Normal `stop()` semantics remain compatible with final Anthropic SSE emission, where the response is ended after the progress stream itself stops. A real client-disconnect regression and a `WeakRef`/`--expose-gc` regression verify that the stream becomes collectible after disposal.

The same release adds byte limits to the in-memory `MediaContinuationCache` introduced in V0.29.9. Existing 16-session, 64-entry-per-session and 30-minute retention bounds remain, with new fixed internal budgets of **64 MiB global** and **16 MiB per session**. Values are counted with an approximate JS-heap estimator without retaining a duplicate serialized copy. LRU eviction now reacts to entry count, per-session bytes, global bytes, TTL, and session count. A single entry larger than either byte budget is not retained. These limits are internal and add no new ENV settings.

`GET /health` now exposes the bounded continuation store separately under `cache.continuation`, including `sessions`, `entries`, `bytes`, `maxBytes`, and `maxBytesPerSession`. This prevents the continuation evidence store from being confused with persistent media-cache disk usage.

Persistent media/evidence serialization is unchanged, so cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`. DocumentSourceCache orphan-blob garbage collection is intentionally outside this release.

## V0.29.11 Base Response Mode-aware Timeout

V0.29.11 separates **streaming liveness** from **buffered/coarse completion** for the Base endpoint. The new optional setting is:

```env
VLLM_BASE_RESPONSE_MODE=auto|streaming|buffered
MANAGED_MODEL_ROUND_TIMEOUT_MS=360000
MANAGED_MODEL_STALL_TIMEOUT_MS=90000
```

`auto` is the default. For managed Base responses it maps `text/event-stream` to `streaming` and other response content types to `buffered`. Operators may force `buffered` when a backend uses SSE-compatible framing but does not deliver model output continuously. This is useful for an Ollama deployment whose effective delivery is coarse or non-token-streaming even though the endpoint is Anthropic-compatible. Ollama itself supports streaming, so V0.29.11 does not guess response mode from the provider name, hostname, port, or model id.

In `streaming` mode, `MANAGED_MODEL_ROUND_TIMEOUT_MS` remains the first-byte deadline. After upstream bytes begin, `MANAGED_MODEL_STALL_TIMEOUT_MS` protects against a truly stalled stream; its default remains 90000 ms and `0` disables inactivity detection. In `buffered` mode, post-first-byte silence is expected: the stall detector is not used, and `MANAGED_MODEL_ROUND_TIMEOUT_MS` remains the **absolute model-round completion deadline** even after initial response bytes arrive.

The Proxy emits `base_response_mode_selected` with configured, observed, and effective modes plus bounded Content-Type metadata. Managed timeout errors also expose safe `response_mode`, `idle_ms`, `received_bytes`, `model_phase`, and `timeout_ms` diagnostics. No prompt, API key, or response content is included.

For the Ollama/coarse-response case that motivated this release:

```env
VLLM_BASE_URL=http://192.168.100.10:11434
VLLM_BASE_MODEL=your-model
VLLM_BASE_RESPONSE_MODE=buffered
MANAGED_MODEL_ROUND_TIMEOUT_MS=360000
MANAGED_MODEL_STALL_TIMEOUT_MS=90000
```

The stall timeout value may remain at its default because buffered mode does not use it; the absolute round timeout still prevents an indefinitely hung Base request. `VLLM_BASE_MODEL` routing, Vision, external Compact/Language Processor behavior, and media cache contracts are unchanged. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.10 Authoritative VLLM_BASE_MODEL Routing

V0.29.10 adds optional `VLLM_BASE_MODEL` configuration for deployments where Claude Code sends a client-facing model alias that is different from the model id actually served by the Base vLLM endpoint. When `VLLM_BASE_MODEL` is non-empty, it is authoritative for requests sent to `VLLM_BASE_URL`; when it is blank or unset, V0.29.9 behavior is preserved and the client request model is forwarded unchanged.

The Proxy keeps the client model and upstream model as separate concepts. It does not mutate the original Claude Code request object. Immediately before a request leaves through either the structured Base upstream path or the transparent Base bypass path, the Proxy creates/re-encodes only the upstream copy with `model=VLLM_BASE_MODEL`. This applies to managed model rounds, Base language-repair requests, count-token calls, ordinary Messages bypass, and Context Compact fallback routed back to Base.

WebFetch Processor inheritance follows a strict priority when its URL is derived from `VLLM_BASE_URL`: explicit `WEB_FETCH_PROCESSOR_MODEL` > `VLLM_BASE_MODEL` > current client request model. If `WEB_FETCH_PROCESSOR_URL` is explicitly configured as a separate backend, `VLLM_BASE_MODEL` is not implicitly imposed on that backend. Vision remains independently configured through `VLLM_VISION_MODEL`; V0.29.10 does not make Vision inherit the Base model.

Safe `base_model_selected` diagnostics record only `client_model`, `upstream_model`, `source` (`vllm_base_model` or `client_model`), and the Base path. API keys, prompts, and request contents are not logged by this event. Cache generations remain `media-v8`, `visual-v18`, and `evidence-v14` because this release changes routing metadata rather than media/evidence semantics.

Recommended single-Base-model configuration:

```env
VLLM_BASE_URL=http://192.168.100.10:1234
VLLM_BASE_MODEL=Laguna-S-2.1-NVFP4
VLLM_BASE_API_KEY=sk-local
```

## V0.29.9 Historical Media Continuation Dedup

V0.29.9 separates **same-workflow continuation reuse** from the persistent Media Cache. Claude Code normally resends the complete message history after client tools such as `Bash`, `Read`, or `Grep` return a `tool_result`. Historical images and PDFs therefore reappear in the next `/v1/messages` request even when the only new information is the tool result. V0.29.9 recognizes a continuation only when a stable Claude Code session id is present and the latest user message contains one or more blocks that are all `tool_result` blocks.

The Proxy now keeps a bounded, in-memory continuation evidence store keyed by `(Claude Code session, effective media cache key)`. Normalized media evidence is written there after analysis even when it is `PARTIAL` or terminal-unavailable and therefore intentionally excluded from the persistent Media Cache. On the next same-session tool continuation, historical media can produce `media_continuation_cache_hit` and is transformed from the stored normalized evidence without another Vision/PDF pass. This directly prevents a Bash-only continuation from restarting `圖片 #1` through the complete zoom/retry pipeline.

The long-term cache rule does **not** change: `COMPLETE` evidence may be persisted, while `PARTIAL`, unresolved, failed, or unavailable evidence remains non-persistent. A new ordinary user turn resets that session's continuation evidence before media processing. Different session ids never share continuation evidence. Media newly returned by the latest `tool_result` is not treated as historical continuation media; for example, a fresh `Read` image/PDF can still be analyzed under its current scope instead of being shadowed by an older PARTIAL result.

Safe diagnostics are `media_continuation_cache_hit`, `media_continuation_cache_write`, and `media_continuation_cache_reset`; they log only bounded identifiers/status fields, not media bytes or evidence text. The continuation store is internally bounded and expires inactive sessions; no new ENV variable is added. Because the Vision prompt, evidence contract, and persistent cache representation are unchanged, cache generations remain `media-v8`, `visual-v18`, and `evidence-v14`.

## V0.29.8 Visual Crop Terminal Recovery

V0.29.8 keeps the VisualAssetRegistry maximum crop depth at 2 but changes crop exhaustion from a request-fatal condition into a bounded Vision recovery condition. `visual_crop_depth_limit` is returned as a controlled non-retryable crop-tool result; the Vision worker disables crop tools for that visual attempt and continues with the existing `focused_recovery` → `structured_extraction` → `last_chance_salvage` policy instead of aborting `/v1/messages`.

Any call using `recoveryContext=zoom_tile` may perform at most one precise crop round. After that first precise crop round, subsequent Vision requests no longer expose `request_image_crop`. If the model nevertheless emits a stale/undeclared crop call, it is treated as unusable output and recovered from the already available images/crops; the crop processor is not invoked a second time. This applies centrally to generic IMAGE zoom tiles and to PDF `DIAGRAM`/`DENSE_PAGE` and `SCHEMATIC` tiles.

Recovery prompts are crop-budget aware. When a precise crop is still available, an already enlarged tile may request one accurately identified smaller region. Once the budget is exhausted, the overlay explicitly states that no further crop is allowed and asks for reliable partial evidence plus uncertainty from the current images. `PARTIAL` and failed evidence remain non-cacheable.

Safe diagnostics include `vision_crop_budget_exhausted` with the exhaustion reason, crop round/count, and recovery context. The media pipeline remains `media-v8`; cache generations advance to `visual-v18` and `evidence-v14`. No new ENV variable is added.

## V0.29.7 Failure-Aware Vision Recovery

V0.29.7 adds a shared recovery policy for IMAGE analysis and PDF visual workers. A failed visual request gets the original attempt plus at most 3 retries. Recovery stops immediately on success and uses a different prompt strategy on each retry: `focused_recovery`, `structured_extraction`, then `last_chance_salvage`. The original visual task remains in context; the recovery text is an overlay that changes recovery strategy rather than assuming the media is a circuit diagram.

The recovery prompts are content-agnostic. They can salvage visible evidence from ordinary documents, tables/forms, charts/plots, diagrams/flowcharts, technical drawings/schematics, UI/screenshots, photos/scenes/objects, and mixed/unknown images. A timeout recovery explicitly prioritizes speed and short factual extraction. An already enlarged zoom tile is told not to request another generic zoom; it should preserve readable partial evidence and uncertainty, using `request_image_crop` only when one precise smaller region can be identified.

The CONTENT evidence contract now asks the Vision worker to emit `VISUAL_COMPLETENESS: COMPLETE | PARTIAL` after `VISUAL_DETAIL`. The parser remains backward-compatible with older valid CONTENT evidence that omits completeness. Explicit `PARTIAL` evidence is usable but non-cacheable. Generic zoom summaries count partial tiles separately, and any partial/unresolved/failed tile keeps the composite non-cacheable.

PDF `DIAGRAM`/`DENSE_PAGE` zoom tiles and `SCHEMATIC` tiles use the same `zoom_tile` recovery context and a bounded 30-second child timeout. Whole-page/overview analysis retains the configured root Vision timeout. Retries reuse the same rendered tile bytes; they do not re-render or create another generic tiling layer.

Safe diagnostics include `vision_retry_started` with retry reason and `prompt_strategy`, `vision_retry_exhausted` after four total failed requests, and `visual_completeness` on Vision output diagnostics. No prompt body or image bytes are logged. Cache generations advance to `visual-v17` and `evidence-v13`; the media pipeline remains `media-v8`. No new ENV variable is added.

## V0.29.6 Generic Zoom Terminal Convergence

V0.29.6 keeps the V0.29.5 `VISUAL_STATUS + VISUAL_DETAIL` detection contract unchanged, but makes generic-image zoom a bounded terminal recovery layer. The deterministic generic fallback still uses the existing 15% overlap and at most 6 automatic tiles; each zoom tile now runs with `allowNeedsZoomFallback=false`. A tile may use one precise `request_image_crop` when a smaller region can resolve the missing detail, but it must otherwise finish as readable evidence or `UNREADABLE` instead of returning another actionable whole-tile `NEEDS_ZOOM` state.

Every generic zoom pass now produces a resolution summary:

```text
terminal_status: resolved | partial | unreadable
resolved: N/T; unresolved: N; failed: N
```

`resolved` means every deterministic tile completed terminal evidence. `partial` means at least one tile resolved but one or more tiles remained unresolved or failed. `unreadable` means no tile resolved. The Proxy also emits the safe `vision_zoom_summary` diagnostic with `tile_count`, `resolved_count`, `unresolved_count`, `failed_count`, `terminal_status`, and `cacheable`.

Composite Media Cache writes now respect producer cacheability. Any generic zoom result with unresolved or failed tiles is returned to the current request as partial evidence but is **not** persisted; the cache lifecycle emits `media_cache_skip` with reason `non_cacheable_terminal_evidence`. Only fully resolved terminal composite evidence may be cached. This prevents a later Claude Code turn from reusing an incomplete zoom result containing timeout gaps or unresolved tiles.

Generic zoom tile calls also use an internal **30-second** upper bound: `min(VLLM_VISION_TIMEOUT_MS, 30000)`. The root Vision request keeps the configured Vision timeout. This avoids the 120-second pathological stall observed in v0.29.5 from multiplying across several best-effort zoom tiles, while adding no new ENV variable.

Literal visual control-protocol markup is no longer accepted as evidence. After native/inline `<think>` removal, remaining tags such as `<tool_call>`, `<function_result>`, `<arg_key>`, and `<arg_value>` produce `quality=weak`, reason `control_tag_leak`, and `cacheable=false`. The Vision worker receives one existing strict recovery attempt; persistent leakage ends as `vision_output_invalid` and, for a generic tile, becomes a failed terminal tile rather than entering Base-model evidence.

Because terminal zoom semantics and cache eligibility changed, cache generations advance to `visual-v16` and `evidence-v12`; the media pipeline remains `media-v8`. No new required ENV variable is added.

## V0.29.5 Visual Detail Contract

V0.29.5 splits the evidence-producing Vision result into two independent questions: whether real visual content exists, and whether the current scale is sufficient to read the required details reliably. A `CONTENT` result is no longer automatically treated as detail-complete.

The canonical `CONTENT` contract is now:

```text
VISUAL_STATUS: CONTENT
VISUAL_DETAIL: SUFFICIENT | NEEDS_ZOOM
VISUAL_EVIDENCE:
- concrete visible evidence
```

`VISUAL_DETAIL: SUFFICIENT` means the current image scale is adequate for reliable evidence extraction. `CONTENT + SUFFICIENT` is classified as **GOOD**, is cacheable, and completes the current visual pass.

`VISUAL_DETAIL: NEEDS_ZOOM` means real content is visible, but one or more required labels, values, pins, nets, table cells, arrows, or spatial relationships are too small or dense to read reliably. It is actionable and non-cacheable. The existing zoom dispatcher is reused unchanged: a precise `request_image_crop` remains preferred when the model can identify the region; otherwise ordinary images use the V0.29.4 deterministic generic fallback with **15% overlap** and at most 6 automatic tiles, while PDF `DIAGRAM` / `DENSE_PAGE` pages retain their V0.29.3 overlapping PDF-tile path.

A `CONTENT` response with missing `VISUAL_DETAIL` is **contract-invalid** and receives the existing bounded recovery. The Proxy must not infer `SUFFICIENT` from `CONTENT`, evidence length, or the presence of a `VISUAL_EVIDENCE` block. Local V0.29.4 formatting repair remains allowed only when a valid `VISUAL_DETAIL` already exists; the repair path never invents the detail state.

Legacy `VISUAL_STATUS: NEEDS_ZOOM` remains accepted for backward compatibility and is normalized internally to an actionable zoom-needed result. `BLANK` remains a successful cacheable empty-image state, and `UNREADABLE` remains non-usable evidence that must not be guessed from.

Vision diagnostics now include `visual_detail` alongside `visual_status`, `output_contract`, and `contract_valid`. Because both the prompt semantics and accepted evidence contract changed, cache generations advance to `visual-v15` and `evidence-v11`; the media pipeline remains `media-v8`. No new required ENV variable is added.

## V0.29.4 Generic Zoom Fallback & Vision Contract Repair

V0.29.4 makes `VISUAL_STATUS: NEEDS_ZOOM` actionable for ordinary image blocks as well as PDF visual pages. Generic images first receive one whole-frame Vision pass. If that pass returns `NEEDS_ZOOM` without a successful `request_image_crop`, the Proxy deterministically creates aspect-aware overlapping zoom tiles instead of resending the same whole frame. Generic tiles use 15% overlap, a maximum of 6 automatic tiles, and the existing VisualAssetRegistry depth limit of 2; a tile may still request one precise `request_image_crop` at the next depth. Each subsequent Vision call therefore receives new visual information rather than the unchanged root frame.

Image provenance now flows from Claude Code media context into safe diagnostics and normalized evidence. Supported fields include `origin` (`direct`, `read`, or `tool_result`), `origin_tool`, `source_kind`, hashed `read_source_ref`, and requested page numbers when available. Raw local paths are not placed in evidence. Read-produced images from a `.pdf` source are identified as `read_pdf_image`, which makes PDF-derived image behavior observable even when Claude Code supplies the page as an image block rather than an `application/pdf` block.

The Vision output contract now distinguishes semantic failure from formatting-only failure. A `VISUAL_STATUS: CONTENT` response that contains one or more non-protocol visible-content lines but only omits the `VISUAL_EVIDENCE:` marker is canonicalized locally into evidence bullets, emits `vision_contract_repaired`, and is not sent back through Vision a second time. Empty content, missing/invalid `VISUAL_STATUS`, `UNREADABLE`, or CONTENT with no body remain bounded recovery/error paths. No semantic facts are invented during repair.

Generic zoom progress phases (`image_zoom_tile`, `image_zoom_tile_render`, `image_zoom_tile_analyze`, `image_zoom_tile_failed`) are localized for zh-TW, zh-CN, en-US, ja-JP, and ko-KP. Vision/evidence cache generations advance to `visual-v14` / `evidence-v10`; the media pipeline remains `media-v8`. No new required ENV variable is added.

## V0.29.3 Recursive Vision Zoom & Overlapping Tiles

V0.29.3 extends the evidence-producing Vision contract with a fourth actionable state:

```text
VISUAL_STATUS: CONTENT
VISUAL_STATUS: BLANK
VISUAL_STATUS: NEEDS_ZOOM
VISUAL_STATUS: UNREADABLE
```

`NEEDS_ZOOM` means that real visual content is present but the whole-frame scale is too dense for reliable detail. It is **not** classified as WEAK or as a successful cacheable final result. When the visual model can identify a precise region, the existing `request_image_crop` tool remains the preferred path. Tool-requested normalized `[0,1000]` ROI coordinates receive a **12% outer context margin** before rendering so labels, nets, arrows, table rows, and relationships that cross the requested boundary are less likely to be cut off. Crop depth is bounded to a maximum zoom depth of **2**.

For PDF `DIAGRAM` and `DENSE_PAGE` evidence, if the model declares `NEEDS_ZOOM` without issuing a usable crop tool call, the PDF parser deterministically falls back to overlapping region coverage from the original PDF page. These fallback tiles use **15% overlap**, are analyzed sequentially, preserve `source_id`/bbox provenance, and are merged with the whole-page overview. A failed retryable tile preserves an explicit evidence gap and later tiles continue.

Electronic `SCHEMATIC` pages continue to use the existing whole-page overview plus deterministic tile workflow, but the schematic overlap is raised to **20%**. The extra shared region provides spatial continuity anchors for reference designators, net labels, wires, buses, and connectors that cross tile boundaries. Both fallback and schematic tilers remain bounded to at most 12 automatic tiles per page.

The recursive behavior is deliberately bounded:

```text
whole page
  -> CONTENT / BLANK: done
  -> precise region available: request_image_crop (+12% context margin)
  -> NEEDS_ZOOM without precise ROI: overlapping PDF tiles
       -> tile can request one more precise crop
       -> maximum zoom depth: 2
  -> UNREADABLE: bounded recovery / unavailable evidence
```

New progress phases include `vision_needs_zoom`, `pdf_zoom_tile`, `pdf_zoom_tile_render`, `pdf_zoom_tile_analyze`, and `pdf_zoom_tile_failed`; they are localized for zh-TW, zh-CN, en-US, ja-JP, and ko-KP. Because both the Vision prompt semantics and page-evidence contract changed, cache generations advance to `visual-v13` and `evidence-v9`. No new required ENV variable is added.

## V0.29.2 Vision Output Contract

V0.29.2 removes output length as the primary Vision quality signal. Final evidence-producing Vision responses now use a machine-checkable first-line contract:

```text
VISUAL_STATUS: CONTENT
VISUAL_STATUS: BLANK
VISUAL_STATUS: UNREADABLE
```

For `CONTENT`, the model must also emit the exact marker `VISUAL_EVIDENCE:` followed by one or more Markdown evidence bullets beginning with `- `. The Proxy validates this structure rather than trying to infer answer quality from character count or broad natural-language keywords. A concise response such as `- LED.` is valid when the explicit `CONTENT` contract is satisfied; the old `too_short` rule is removed from the evidence-quality decision.

`BLANK` is an explicit successful result. `VISUAL_STATUS: BLANK` is classified as **GOOD**, is cacheable, does not trigger quality recovery, and does not require the model to pad a genuinely empty page with invented detail. This is the expected result for a true blank PDF page or image with no meaningful visual content.

`UNREADABLE` is an explicit non-usable observation. `VISUAL_STATUS: UNREADABLE` is classified as weak and receives the existing one bounded strict recovery attempt without changing `VLLM_VISION_THINK`. A final response with missing `VISUAL_STATUS`, an invalid status value, or `CONTENT` without `VISUAL_EVIDENCE:` plus at least one evidence bullet is also contract-invalid and receives the same bounded retry. Persistent invalid/unreadable output continues through the V0.29.1 unavailable-evidence path rather than being cached as successful evidence.

The contract applies only to evidence-producing image/PDF Vision analysis. Internal PDF page routing keeps its separate exact `ROUTE: TEXT|DIAGRAM|SCHEMATIC|DENSE_PAGE` protocol through `outputContract=raw`, so the page classifier is not forced to emit `VISUAL_STATUS`.

Diagnostics now include `output_contract`, `visual_status`, and `contract_valid` on Vision output-quality observations. Because the prompt and accepted evidence format changed, cache generations advance to `visual-v12` and `evidence-v8`; V0.29.2 therefore does not reuse successful Vision evidence cached under the older heuristic contract. No new ENV variable is added.

## V0.29.1 Vision Recovery Safety

V0.29.1 changes the Vision quality-recovery contract. A `weak` or `empty` terminal Vision response still receives exactly one strict recovery prompt, but the retry now **preserves the configured `VLLM_VISION_THINK` value**. `VLLM_VISION_THINK=false` therefore remains `think=false` for Ollama and non-thinking for vLLM on both the first attempt and the recovery attempt; the Proxy no longer changes model mode as a side effect of output quality.

Every Vision upstream request now has an explicit deadline. `VLLM_VISION_TIMEOUT_MS` defaults to `120000` (120 seconds) and is optional to override. When that deadline expires, the Vision boundary raises `vision_service_timeout` with `transport_phase=deadline` instead of waiting for the underlying HTTP client's approximately five-minute headers timeout. The deadline is per Vision request, including the single quality-recovery retry and crop rounds.

Recoverable image-analysis failures are isolated per image. A retryable `vision_service_error`, `vision_service_timeout`, `vision_empty_output`, `vision_output_invalid`, or `vision_invalid_response` is converted into a neutral `kind=image` evidence block with `evidence_available: false` and an `error_code`; that placeholder is **not written to Media Cache**, later images in the same Claude Code request continue to be analyzed, and the Base model is explicitly instructed not to infer unseen image content from the placeholder. Invalid/corrupt media, size-policy violations, programming errors, and non-retryable provider rejections still fail normally.

Progress now exposes the recovery path instead of making the second attempt look like one long Vision call: `vision_quality_retry` reports that a strict retry is in progress, and `image_vision_unavailable` reports a recoverable image failure before processing continues. Because V0.29.0 could cache a successful recovery generated with `think=true` under a cache identity whose configured value was `think=false`, the Vision cache generation advances from `visual-v10` to `visual-v11`.

## V0.29.0 Progressive Document Read + Persistent Source Cache

V0.29.0 changes unscoped Claude Code `Read` behavior for large PDFs into **progressive disclosure**. PDFs of up to 20 source pages keep the existing full text/Vision pipeline. An unscoped PDF above 20 pages is inspected locally with Poppler and returns a bounded `kind=document_map` evidence block instead of parsing every page into the Base-model request. The map samples at most 24 physical pages, includes document metadata and page landmarks, and explicitly states that it is an index rather than complete source evidence.

The evidence contract now tells the Base model that `kind=document_map` is **not full source evidence**. If the requested answer depends on details that are not explicitly present in the map, the model must use Claude Code `Read` again with `Read.pages` for the same file. Focused `Read.pages` keeps the existing `TEXT` / `DIAGRAM` / `SCHEMATIC` / `DENSE_PAGE` routing, high-resolution PDF crop path, and page-scoped normalized evidence.

For normal Claude Code `Read` tool results, the Proxy records only an opaque SHA-256 `readSourceRef` derived from the source reference and persists the original PDF under the existing `MEDIA_CACHE_DIR` storage tree. The stored blob is named by content SHA-256, not by the user's local path. A later `Read.pages` for the same source reference first resolves that persistent original PDF and reads the requested physical page from it; if the source cache is unavailable, the Proxy safely falls back to the PDF payload returned by Claude Code and retains the existing subset-page mapping behavior.

The unscoped PDF normalized-evidence cache now uses a dedicated progressive-document namespace, so V0.29.0 cannot accidentally reuse a V0.2.28.20 whole-document cache entry. The media pipeline generation is `media-v8` and the evidence contract generation is `evidence-v7`; focused page scopes remain independently keyed. No new ENV variable is added: the progressive map threshold is an internal 20-page policy, while existing `MAX_PDF_PAGES` continues to bound detailed focused processing.

The first large scanned-PDF `Read` does not require a Vision endpoint merely to build the document map. Vision is invoked only when the model subsequently requests detailed pages that need visual interpretation. V0.29.0 intentionally does not add embeddings, BM25, a vector database, Office-document routing, or a new Claude Code tool; those remain separate future retrieval layers.

Runtime flow:

```text
Claude Code Read(large PDF)
  -> Proxy media safety / SHA-256
  -> persistent original PDF source cache
  -> local Document Map (<=24 sampled landmarks)
  -> Base model receives map only
  -> model needs detail
  -> Claude Code Read(..., pages="N-M")
  -> Proxy resolves original source cache when available
  -> existing detailed text / table / Vision / schematic pipeline
  -> page-scoped evidence cache
  -> Base model receives only requested evidence
```

## V0.2.28.20 Large Payload & Media Safety

V0.2.28.20 fixes the `Maximum call stack size exceeded` failure seen when Claude Code `Read` returns a multi-MiB PDF as Base64. The root cause was whole-string quantified-regex validation in `decodeBase64Media()`: large valid Base64 could overflow the V8 RegExp stack before the configured decoded-byte limit was even checked. The same decoder is shared by supported Base64 images, so this release treats the problem as a media-boundary issue rather than a PDF-only hotfix.

Base64 validation is now stack-safe and size-first:

```text
input string / length checks
  -> estimate decoded bytes
  -> reject oversize (413) before full validation
  -> iterative alphabet + padding validation (O(n), O(1) call stack)
  -> Buffer.from(..., 'base64')
  -> decoded-size check
  -> MIME magic validation
```

The hardened path applies to `application/pdf`, `image/png`, `image/jpeg`, `image/gif`, and `image/webp`. An 8 MiB PDF `Read` request is covered by an end-to-end Proxy regression that verifies local media adaptation succeeds and raw Base64 never reaches Base vLLM.

Request-content walkers used by media classification, image observation, media progress, and media preflight now share a bounded structural guard. Nesting beyond 128 levels returns controlled `422 request_structure_too_deep`; cyclic object graphs return controlled `422 request_structure_cycle` instead of exhausting the Node.js call stack.

Large-payload amplification is also reduced at adjacent boundaries:

- protocol inventory skips `source.type=base64` raw `data` strings instead of scanning them for control tags;
- protocol neutralization preserves raw Base64 without regex processing;
- Web Tool diagnostic trace replaces raw Base64 with `[OMITTED_BASE64]` plus character count, estimated decoded bytes, and SHA-256;
- untouched user media history is no longer deep-cloned merely to remove Progress history;
- WebFetch-result enrichment avoids cloning the entire messages array when no fallback candidate exists;
- image normalization re-checks the normalized PNG output against the decoded-byte limit, preventing a compressed input image from expanding beyond the configured media budget.

`request_failed` diagnostics now include the current `request_stage`, `error_name`, and a bounded error stack. This makes future failures distinguishable between protocol inventory, classification, media observation, media preflight, transformation, and usage preflight instead of logging only the final error message.

The existing resource-profile limits are intentionally not changed in this release. `MAX_REQUEST_BYTES` remains the full JSON-envelope limit (including Base64 expansion and conversation history), while `MAX_DECODED_BYTES` remains the per-media decoded-content limit. No new required ENV variables are added.

V0.2.28.19 round-scoped semantic bytes/throughput, 30-second SSE liveness heartbeat, Claude Code native statusLine, Proxy-wide `▦ / ▶ / ⋯` counters, strict Final Language Repair, independent Base scheduling, and explicit-busy retry semantics remain unchanged.

## V0.2.28.19 Unified Round-Scoped Telemetry

V0.2.28.19 removes the remaining scope mismatch between the visible 30-second SSE Progress heartbeat and Claude Code native `statusLine`. Both now read the same current-model-round semantic telemetry snapshot for elapsed time, output bytes, and rolling throughput.

Each Base-model round explicitly resets its visible telemetry state:

```text
round bytes       = 0
rolling samples   = []
round elapsed     = 0s
```

Decoded semantic deltas (`thinking_delta.thinking`, `text_delta.text`, and `input_json_delta.partial_json`) advance that current-round state. Raw Base-vLLM HTTP wire bytes remain separate and continue to serve first-byte, timeout, and connection-stall diagnostics only. Request-total semantic bytes remain internal diagnostics and are not shown in the statusLine.

The 30-second Progress heartbeat is preserved for Claude Code liveness, but its displayed throughput now reads the same 5-second semantic rolling window used by statusLine. This prevents a new Managed Round from inheriting the prior round's bytes or B/s. Non-model processor phases such as Language, Compact, and Vision do not display stale Base-model bytes/rate.

The Claude Code statusLine now places Proxy-wide counters immediately after the title:

```text
◆ CC TOOL PROXY 0.2.28.19 │ ▦ 3   ▶ 2   ⋯ 1 │ ◓ 思考中 │ 59s │ 44.02 KB │ 790 B/s
```

Counter semantics are unchanged from the runtime banner: `▦` is the number of currently active Claude Code sessions known to the Proxy, `▶` is active `/v1/messages` requests, and `⋯` is the subset currently waiting in explicit vLLM busy-retry state. `⋯` does not represent vLLM's internal scheduler queue.

All statusLine elapsed values are rendered as whole seconds (`59s`, never `59.123s`). The existing `zh-TW`, `zh-CN`, `en-US`, `ja-JP`, and `ko-KP` runtime phase localization remains unchanged. No new ENV variables are added.

## V0.2.28.18 Strict Final Language Repair

V0.2.28.18 addresses the case where both the external Language Processor and isolated Base repair return the original source-language prose unchanged even though the Final Language Gate correctly requests a target-language repair. The classifier and V0.2.28.13 language-shift thresholds are intentionally unchanged.

The shared repair contract now makes translation an explicit mandatory action. Natural-language prose that is not already in the target locale MUST be translated; only technical tokens such as code, commands, paths, URLs, numbers, identifiers, API/ENV names, and model names may remain unchanged. Source text is isolated inside `<TRANSLATE_SOURCE>` and is explicitly treated as data rather than instructions.

Each repair backend is bounded to at most two quality attempts:

```text
External normal
  -> unchanged / non-compliant
External strict retry (once)
  -> failure
Base normal
  -> unchanged / non-compliant
Base strict retry (once)
  -> original response
```

Exact/whitespace-normalized source echoes are detected before language validation and logged as `final_language_repair_echo_detected` with `code=unchanged_output`. A retry is announced with `final_language_repair_retry`; transport, timeout, tool-call, and other backend failures do not create an unbounded retry loop. No validation threshold is relaxed.

This release also fixes `managed_model_round_completed.model_output_bytes`: the semantic-byte count is snapshotted before the round is marked inactive, so completion logs no longer report `0` after nonzero thinking/text/tool JSON deltas. Raw wire bytes remain separate and unchanged for connection-health logic.

No new ENV variables are added. The repair prompt remains localized for `zh-TW`, `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`.

## V0.2.28.17 Semantic Model Output Telemetry

V0.2.28.17 separates transport activity from user-visible model-output telemetry. Raw Base-vLLM HTTP response bytes remain internal and continue to drive first-byte, connection-activity, and stall/timeout safety. They are no longer used as the `bytes` or `throughput` shown by Progress or Claude Code `statusLine`.

User-visible counters now advance only for decoded Anthropic semantic deltas:

- `thinking_delta.thinking`
- `text_delta.text`
- `input_json_delta.partial_json`

SSE `event:`/`data:` framing, JSON keys, usage metadata, block start/stop events, signatures, pings, and HTTP framing are excluded. UTF-8 byte length is used, so multilingual model output is measured by its actual encoded payload size.

The two counters are intentionally separate:

```text
WIRE BYTES
  internal only -> first-byte / connection stall / timeout diagnostics

MODEL OUTPUT BYTES
  semantic deltas only -> 30s Progress + native statusLine
```

The first semantic delta of each model round triggers an immediate nonzero telemetry update; later Progress updates remain on the existing `PROGRESS_HEARTBEAT_MS` cadence (default 30000 ms). The native status line uses a rolling 5-second semantic-output window and naturally falls back to `0 B/s` when no new model delta has arrived for that window. Managed continuation rounds reset their displayed model-output byte baseline while raw wire activity remains cumulative for connection health.

No new ENV variables are added. Localization remains unchanged for `zh-TW`, `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`.

## V0.2.28.16 Claude Code Native StatusLine + SSE Liveness

V0.2.28.16 uses two independent progress channels. The existing `PROGRESS_HEARTBEAT_MS` semantic heartbeat remains enabled (default 30000 ms) and continues to append visible progress lines inside the Claude response stream. This preserves the existing long-request liveness behavior even if the native status line is disabled, unavailable, or blocked by Claude Code trust settings.

The optional native status line reads per-session telemetry from `GET /cc-tool-proxy/status/<session-id>`. V0.2.28.16 originally exposed content-free phase/elapsed/byte telemetry only; V0.29.35 intentionally adds a bounded thinking/response preview (`previous_line` + `current_line`) for the optional second statusLine row. Prompts, tool arguments/JSON, API keys, and Processor source content remain excluded, and polling the endpoint never calls Base vLLM or any auxiliary model.

Install the bundled client on the Claude Code host:

```bash
cp scripts/cc-tool-proxy-statusline.js ~/.claude/cc-tool-proxy-statusline.js
chmod +x ~/.claude/cc-tool-proxy-statusline.js
```

Then add this to `~/.claude/settings.json` (merge with existing settings rather than replacing unrelated keys):

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/cc-tool-proxy-statusline.js",
    "refreshInterval": 1,
    "padding": 0
  }
}
```

The client uses `CC_TOOL_PROXY_URL` when set, otherwise it reuses `ANTHROPIC_BASE_URL`. A `/v1` or `/v1/messages` suffix is safe because the client normalizes the telemetry request back to the Proxy root. If Claude Code does not pass `ANTHROPIC_BASE_URL` into the status-line command environment, set `CC_TOOL_PROXY_URL` in the command explicitly.

Example native status line:

```text
◆ CC TOOL PROXY 0.2.28.16 │ ◓ 思考中 │ 59s │ 44.83 KB │ 760 B/s
```

The thinking glyph rotates once per Claude Code status-line refresh (`◐ ◓ ◑ ◒`) without injecting extra Messages API traffic. Runtime phases include idle, waiting, thinking, response, tool, explicit VLLM busy, compact, language repair, vision, and observational stall. The display is localized for `zh-TW`, `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`; unknown locales fall back to `en-US`.

V0.2.28.15 carriage-return rendering is retired because Claude Code's TUI treats streamed text as UI content rather than direct terminal output. V0.2.28.16 therefore restores append-only heartbeat lines and delegates true redraw/animation to Claude Code's native `statusLine` renderer.

## V0.2.28.15 Progress Live-Line Renderer

V0.2.28.15 separates Proxy progress into immutable **milestone** lines and one replaceable **live line**. The first heartbeat is appended below the current milestone; later heartbeat samples replace that same line using a carriage return (`\r`) plus conservative trailing-space padding. When the model changes phase, Proxy commits the current live snapshot with `\r\n` and appends the new milestone.

Example terminal intent:

```text
◐ 主模型開始思考 · 510 B
◓ 主模型思考中 · 59s · 44.02 KB · 790 B/s
◆ 主模型開始回應 · 44.61 KB
◆ 主模型回應中 · 71s · 48.21 KB · 506 B/s
◇ 主模型建立工具動作 · 48.58 KB
```

Only the active heartbeat line is rewritten; phase transitions and tool handoff messages remain visible as history. The existing `◐ ◓ ◑ ◒` pulse therefore becomes a true low-frequency live indicator without adding a timer or increasing semantic-heartbeat cadence. This release intentionally uses **no ANSI** cursor-up or erase control sequences: replacement is limited to carriage return, CRLF milestone commit, and padding, reducing terminal/TUI compatibility risk.

The renderer is language-agnostic and keeps the existing localized telemetry for `zh-TW`, `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`; unknown locales still fall back to `en-US`. Progress blocks containing carriage-return updates remain recognized by `stripProgressHistory()` and are removed before model reuse.

## V0.2.28.14 Multilingual Runtime Progress Telemetry

V0.2.28.14 replaces the ambiguous live-byte progress header with a stable localized header and moves byte telemetry into phase-aware status lines. Main-model progress now distinguishes `WAITING`, `THINKING`, `RESPONDING`, `TOOL`, and observational `STALLED` states, with elapsed time, per-round received bytes, and recent upstream throughput where meaningful.

Example zh-TW telemetry:

```text
目前處理進度：
◌ 主模型等待輸出 · 29s · 0 B
◐ 主模型思考中 · 60s · 29.82 KB · 512 B/s
◆ 主模型回應中 · 90s · 43.59 KB · 1.25 KB/s
◇ 主模型建立工具動作 · 120s · 57.63 KB · 256 B/s
⚠ 主模型資料暫停 · 30s 無新資料 · 總計 57.63 KB
```

`STALLED` is telemetry only: it is emitted only after at least one upstream byte has arrived and then no new upstream data arrives for at least one semantic-heartbeat interval. It does not cancel, retry, or resubmit an accepted model request. First-byte waiting remains `WAITING`; explicit upstream busy rejection remains the separate `VLLM BUSY` retry state.

The low-frequency pulse (`◐ ◓ ◑ ◒`) advances only when an existing semantic heartbeat is already emitted. There is **no new timer** and no increase in SSE heartbeat frequency solely for animation. The same progress contract is localized for `zh-TW`, `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`, with unknown locales continuing to fall back to `en-US`. Language Repair and Vision progress use the stable `◇` glyph, while explicit busy retry uses `↻`.

## V0.2.28.13 Original-vs-Repaired Language Shift Validation

V0.2.28.13 keeps the V0.2.28.12 absolute target-language classifier as the first validation layer. When a repair is still classified as the same original source language, Proxy now compares the original text with the repaired text after code/URL/path/technical-token stripping. A repair can be accepted as `accept_by_language_shift` only when target-language characters increase by at least 12, source-language characters decrease by at least 12, and the source-language natural prose is reduced by at least 30%.

This relative validator does not override a clearly wrong target language or Chinese variant. For example, zh-CN output requested as zh-TW remains a hard failure. A repair that merely adds a short target-language preface while leaving the original English prose intact also remains a failure. Diagnostics now emit `final_language_repair_validation` with original/repaired target counts, source counts, target gain, source reduction, and source-reduction ratio.

`VLLM-CC-TOOLS-PROXY` is a transparent Claude Code gateway for local vLLM. V0.2.28.12 adds Technical-Prose Language Classification, an independent Final Language Processor, and a one-time per-session runtime banner while preserving V0.2.28.11 independent Base connections and explicit-busy retry.

## V0.2.28.12 Technical-Prose Language Classification, Language Processor, and Session Banner

V0.2.28.12 fixes Final Language Gate false positives on technical Traditional Chinese. The classifier now treats code, URLs, paths, CLI flags, model tags, environment names, snake_case, dotted identifiers, function-like names, and camel/Pascal identifiers as technical tokens instead of counting their Latin letters as ordinary English prose. Language diagnostics include natural-language Han/Latin counts and technical-token counts so `language_not_compliant` can be distinguished from a translation that was actually still English.

Final Language Repair now has an independent configuration namespace and no longer borrows `WEB_FETCH_PROCESSOR_*` settings:

```env
MODEL_RESPONSE_LANGUAGE=zh-TW
LANG_PROCESSOR_ENABLED=true
LANG_PROCESSOR_PROVIDER=ollama
LANG_PROCESSOR_URL=http://192.168.10.169:11434
LANG_PROCESSOR_MODEL=hf.co/unsloth/GLM-4.6V-Flash-GGUF:UD-Q8_K_XL
LANG_PROCESSOR_API_KEY=ollama
LANG_PROCESSOR_THINK=false
```

As of V0.29.53, `LANG_PROCESSOR_ENABLED=false` disables the entire Final Language Repair pipeline, including isolated Base-model repair. `LANG_PROCESSOR_ENABLED=true` enables the Final Language Gate and dedicated external repair backend; if that enabled external repair fails, the existing isolated Base repair remains the fallback before the original successful response is used. Ollama uses its native `/api/chat` contract with `think=true|false`; vLLM uses `/v1/chat/completions` with `chat_template_kwargs.enable_thinking=true|false`. `WEB_FETCH_PROCESSOR_*`, `CONTEXT_COMPACT_*`, and `VLLM_VISION_*` remain independent resource/configuration domains.

The first real streaming `/v1/messages` request for each Claude Code session also receives a Proxy-owned transient runtime banner such as:

```text
╭─◆ CC TOOL PROXY ─────────────────────────────╮
│  VERSION   0.2.28.12          UPTIME  2h18m  │
│  SESSIONS  3        ACTIVE  2        WAIT  0  │
│  COMPACT ● ON       LANG ● ON       VISION ● │
╰───────────────────────────────────────────────╯
```

`SESSIONS` is the number of distinct in-flight Claude Code sessions known to the Proxy, `ACTIVE` is the number of active `/v1/messages` requests, and `WAIT` is the number of requests currently in the V0.2.28.11 explicit-upstream-busy retry wait. These counters are telemetry only and do not reintroduce Proxy scheduling. The banner is shown once per session, is not sent upstream, is not token-counted or language-repaired, and is recognized by progress-history stripping so it does not become model conversation evidence.

## V0.2.28.11 independent Base connections + explicit-busy retry

V0.2.28.11 removes the Proxy-wide Base/Managed admission queue and large-context gate. Independent Claude Code connections are sent directly to vLLM; vLLM owns normal scheduler waiting and `--max-num-seqs` admission. Only an explicit transient busy rejection before generation starts is retried by that same connection at 15-second intervals while Proxy progress keeps the client informed. Once vLLM accepts the request or emits generation data, Proxy does not resubmit it.

## V0.2.28.10 external Context Compact model

V0.2.28.10 can route Claude Code `/compact` and auto-compact summarizer requests to a dedicated local model such as `qwen3.6:27b-q4_K_M-cc`. Configure `CONTEXT_COMPACT_URL` and `CONTEXT_COMPACT_MODEL` together to enable it; leave both blank to keep the V0.2.28.9 Base Compact path.

```env
CONTEXT_COMPACT_PROVIDER=ollama
CONTEXT_COMPACT_URL=http://host.docker.internal:11434
CONTEXT_COMPACT_MODEL=qwen3.6:27b-q4_K_M-cc
CONTEXT_COMPACT_API_KEY=
CONTEXT_COMPACT_THINK=false
```

Provider thinking control is intentionally different: Ollama uses native `/api/chat` with `think=true|false`, while vLLM uses `/v1/chat/completions` with `chat_template_kwargs.enable_thinking=true|false` and `preserve_thinking=false`. Backend reasoning is discarded; literal `<analysis>...</analysis>` required by the Claude Code compact prompt is preserved. Qwen backend token usage is diagnostic only and is never reused as Claude/Laguna context accounting. External compact failure falls back to the V0.2.28.9 Base Compact route.

## V0.2.28.9 Context Compact routing guard

V0.2.28.9 detects Claude Code Context Compact summarizer requests before managed-tool classification. Matching compact requests are sent directly to the configured Base vLLM with `tools` and `tool_choice` removed, preserving the original model, messages, stream mode and remaining Anthropic request fields. Their responses are returned transparently and are not subjected to Managed Final contract inspection, `control_tag_leak` repair, continuation recovery, Final Language repair, or managed progress injection.

This prevents compact summaries that legitimately contain literal protocol text such as `<analysis>...</analysis>` from being mistaken for a current Laguna runtime leak. Ordinary Agent requests with WebSearch/WebFetch continue to use the existing Managed workflow. No new ENV variables are introduced in this release.


## V0.2.28.8 cache-aware context token accounting

V0.2.28.8 changes only managed Anthropic usage accounting. The early `/v1/messages/count_tokens` result remains a provisional total so Claude Code receives context usage immediately when the proxy opens its synthetic `message_start`. When upstream vLLM later reports Anthropic cache-aware usage, the input-side tuple (`input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`) is treated atomically and replaces the provisional representation instead of being merged field-by-field.

For example, a 197,500-token prompt may first appear as `input_tokens=197500`, then vLLM may report `input_tokens=5000` plus `cache_read_input_tokens=192500`. Both represent the same 197,500-token prompt. V0.2.28.7 could combine those representations into an invalid 390,000-token total; V0.2.28.8 preserves the correct 197,500 total. Output-only usage deltas keep the last authoritative input tuple.

No ENV variables are added. This release does not add the planned external Context Compact model and does not modify Managed Continuation, WebFetch Processor, Final Language Repair, PDF/Vision, reasoning, token budget, or cache generations.

## V0.2.28.7 compact main-model phase progress

V0.2.28.7 makes long model rounds easier to diagnose without exposing model reasoning content. The Anthropic SSE collector now observes meaningful generation phase transitions from protocol structure only: `thinking` / `thinking_delta` maps to **思考**, `text` / `text_delta` maps to **回應**, and `tool_use` / `server_tool_use` / `input_json_delta` maps to **工具**. Before the first content phase is known, the round is **等待**. Signature deltas, message deltas, block stops, pings, and other protocol-only events do not create user-visible phases.

Managed heartbeat lines are deliberately compact and always remain one physical line, for example:

```text
主模型處理中 60 秒（思考，29.82 KB）…
主模型處理中 90 秒（回應，43.59 KB）…
主模型處理中 120 秒（工具，57.63 KB）…
```

Phase transitions are emitted immediately when the progress block is visible, using short status lines such as `主模型開始思考（494 B）…`, `主模型開始回應（43.59 KB）…`, and `主模型建立工具動作（57.63 KB）…`. The byte value remains the existing **per-model-round upstream byte count**; it is not the payload size of the named phase. Transport first-byte activity remains available through `managed_model_first_byte_received` diagnostics but no longer adds a redundant user-visible first-byte line.

Each managed model round resets to `waiting`, including controlled-continuation rounds, so the displayed byte count and phase do not inherit the previous round. Safe `managed_model_stream_phase_changed` diagnostics record only phase metadata, elapsed time, and per-round bytes; no thinking/text/tool content is logged.

No new ENV variables are added. Model sampling, reasoning/token budgets, continuation compression, Final Language Repair, PDF/Vision routing, and media cache semantics are unchanged. Cache generations remain `media-v7` / `visual-v10` / `evidence-v6`.

## V0.2.28.6 Final Language direct-segment repair

V0.2.28.6 removes the model-visible `<<<VCC_LANG_SEGMENT_*>>>` protocol from Final Language Repair. When the Final Language Gate detects a final answer in the wrong language, Proxy itself owns the original text-block indices and invokes the configured repair backend once for each text block. Each backend request contains one translation-only instruction plus one plain-text source segment; the model is never asked to preserve synthetic segment markers or reconstruct block mapping.

External repair continues to reuse the existing `WEB_FETCH_PROCESSOR_*` configuration and remains tool-less/non-thinking. For multiple text blocks, requests are performed in source order under the same processor admission lease, and Proxy deterministically reassembles returned text into the original Anthropic content-block positions. Base fallback uses the same direct single-segment contract in an isolated request with no original Claude Code conversation, no tools, and thinking disabled.

Every returned segment still passes the existing Final Language Gate post-validation. Empty output, tool calls, invalid transport payloads, or output that remains in the wrong language cause the current backend to fail and preserve the established external → Base → original-response fallback chain. Safe processor diagnostics now include `segment_index`, `segment_count`, input/output character counts, and elapsed time without logging translated content.

No new ENV variables are added. Media/Vision cache generations remain `media-v7` / `visual-v10` / `evidence-v6`.

## V0.2.28.5 managed continuation state compression

V0.2.28.5 participates **only after the existing Managed Loop gate has already selected continuation recovery** because a model round did not produce a valid next tool action or deliverable final answer. Normal managed rounds, normal tool execution, and normal final responses never invoke the continuation compressor.

The eligible state is deliberately narrow: only the immediately preceding model-generated `thinking` blocks and unfinished visible `text` blocks are collected. `tool_use`, `tool_result`, user/system messages, PDF/Vision evidence, network results, and all other authoritative conversation evidence are **not compressed and are not sent to the external processor**. The untouched original conversation remains the authority for tool/evidence facts; the compacted payload is explicitly labeled non-authoritative prior model working state.

Continuation preparation is size-aware. State up to 24,000 characters is preserved in full. State from 24,001 through 96,000 characters uses deterministic HEAD+TAIL retention. State above 96,000 characters uses overlapping segmented compression: approximately **24K-character windows with 4K overlap**, processed sequentially so cross-boundary intent is retained without exposing unrelated protocol state. A recent sanitized raw model-state tail is always retained alongside compressed historical working state.

Large-state compression reuses the existing `WEB_FETCH_PROCESSOR_*` auxiliary processor configuration, admission lane, credentials, provider controls, and timeout; V0.2.28.5 adds no continuation-specific ENV. The compressor is tool-less and schema-constrained: it may extract working assumptions, considered decisions, rejected options, unresolved items, and intended next actions, but it may not verify evidence, invent facts, choose tools, or continue the task itself. If the external processor is unavailable, times out, returns malformed output, or tries to emit a tool call, controlled continuation falls back to deterministic HEAD+TAIL state and continues instead of failing the request.

Progress now makes preservation visible rather than implying that a long round was discarded. Diagnostics include `managed_continuation_state_preparation_started`, per-chunk compression events, `managed_continuation_compression_failed`, and `managed_continuation_state_preserved`, including candidate/preserved sizes and whether compression/truncation occurred without logging the actual working-state content.

This release does not change media evidence semantics, so cache generations remain `media-v7`, `visual-v10`, and `evidence-v6`.

## V0.2.28.4 PDF schematic tile isolation + Vision transport diagnostics

V0.2.28.4 changes only the high-cost SCHEMATIC region workload. Deterministic overlapping tiles are still rendered from the original PDF, but **one tile now equals one Vision request** and tiles are analyzed sequentially. `MAX_VISUAL_PAGES_PER_BATCH` continues to apply to ordinary DIAGRAM/DENSE_PAGE work; it no longer groups schematic tiles into one multi-image request.

An expected tile-level Vision failure (`vision_*` `HttpError`) is contained at the tile boundary. The Proxy emits `pdf_schematic_tile_failed`, records a bounded uncertainty/evidence-gap marker for that source_id, and continues later tiles. Unexpected programming errors are not swallowed. This keeps partial schematic evidence usable instead of turning one slow or failed tile into a whole-document 502. No new ENV variable is added.

Vision transport failures keep the existing public `vision_service_error` contract but now preserve safe root-cause metadata such as `transport_code=UND_ERR_HEADERS_TIMEOUT` and `transport_phase=headers`. Connection refusal/reset and body/header timeout causes are distinguished without logging request bodies, image bytes, or raw model output. The user-facing transport message no longer reports every timeout as a generic inability to reach the service.

The PDF classifier is also stricter: SCHEMATIC is reserved for visible electronic circuit/wiring evidence such as reference designators, component symbols, pins, nets, and wires. Flow charts, screenshots, UI procedures, architecture/block diagrams, sequence diagrams, and ordinary process drawings are explicitly not SCHEMATIC.

Because schematic evidence granularity and the classifier prompt changed, cache generations advance to `media-v7`, `visual-v10`, and `evidence-v6`. Media identity is unchanged; prior visual/evidence cache entries are intentionally invalidated.

## V0.2.28.3 Vision Evidence Quality Gate + Adaptive Thinking Recovery

V0.2.28.3 closes the gap left by V0.2.28.2 where any non-empty Vision response was treated as usable. A production capture showed `content_chars=19`, `thinking_chars=0`, `usable_content=true`, followed immediately by `media_cache_write`; later requests repeatedly hit that low-information evidence. The Vision boundary now classifies terminal output as `good`, `weak`, or `empty` (tool-call rounds remain separate). Refusal/access-limitation phrases, metadata-only output, and very short non-observable output are `weak` and cannot be cached. Concise concrete observations remain valid.

On the first `weak` or `empty` terminal result, the Proxy emits `vision_output_quality` and `vision_quality_retry`, switches the recovery attempt to `think=true`, and supplies a bounded recovery instruction asking for concrete observable evidence. Native `message.thinking` and inline `<think>...</think>` remain stripped before evidence production. If the recovery output is still weak, the request fails with `vision_output_invalid`; persistent empty output continues to fail with `vision_empty_output`. Neither failure path reaches Media Cache. No `/nothink` injection is reintroduced and no new ENV variable is added.

Safe diagnostics now make transport success distinct from evidence quality: `vision_output_observed` reports output shape, `vision_output_quality` reports only quality/reason/cacheability, and `vision_quality_retry` reports the bounded transition from the configured thinking state to recovery thinking. Raw Vision content and reasoning are never logged.

Because V0.2.28.2 may already contain cached non-empty weak evidence, cache generations advance to `media-v7`, `visual-v9`, and `evidence-v5`. Media identity is unchanged; visual/evidence cache entries are intentionally invalidated.

## V0.2.28.2 Vision empty-output contract hotfix

V0.2.28.2 removes the manual `/nothink` prefix that V0.2.28.1 injected into GLM system messages. Native Ollama Vision now relies on the provider-native `think=false` request field, Ollama OpenAI-compatible language repair keeps `reasoning_effort=none`, and vLLM keeps `chat_template_kwargs.enable_thinking=false` / `preserve_thinking=false`. Response-side reasoning sanitization remains authoritative: native `message.thinking` and inline `<think>...</think>` content are stripped before evidence production. No new ENV variable is introduced.

Vision HTTP success is no longer sufficient for analysis success. Every Vision response emits safe `vision_output_observed` diagnostics containing only output-shape counts (`content_chars`, `thinking_chars`, `tool_call_count`, `control_tag_count`, `usable_content`). When a request finishes without tool calls and has no usable visible content after reasoning stripping, the Proxy performs exactly one controlled retry and emits `vision_empty_output_retry`. A second empty result raises `vision_empty_output`; no synthetic fallback evidence is produced, so the failed analysis is not written to Media Cache.

Because V0.2.28.1 may already have cached synthetic empty Vision evidence, cache generations advance to `media-v7`, `visual-v8`, and `evidence-v4`. Media identity is unchanged; only visual/evidence cache entries are invalidated. Final-language fallback progress now distinguishes the external attempt from Base fallback instead of showing the same conversion message twice.

## V0.2.28.1 GLM output contract hardening

V0.2.28.1 fixes a production case where Final Language Gate correctly detected an English final answer, invoked the configured external GLM translator, received HTTP 200 with valid segment markers, and still delivered English because the repaired text was never classified again. Every repair backend is now post-validated with the existing language classifier. If the repaired text clearly still requires repair, the backend is rejected with `language_not_compliant`; external repair falls back to isolated Base repair, and Base repair falls back to the original successful answer only when no repair backend can produce acceptable output. Short or code-heavy results that remain classifier-`uncertain` are not rejected merely for lacking enough prose signal.

GLM non-thinking control is now provider-aware. Native Ollama Vision keeps `think=false`; when the configured Ollama model is GLM and thinking is disabled, the system instruction is also prefixed with `/nothink` so the GLM chat template receives its native no-think hint. The Ollama OpenAI-compatible language processor keeps `reasoning_effort=none`, adds the same `/nothink` hint for GLM, and still omits vLLM-only `chat_template_kwargs`. vLLM processors continue to use `chat_template_kwargs.enable_thinking=false` / `preserve_thinking=false`. No new ENV variable is introduced.

Vision responses are sanitized at the Vision boundary before they become document/image evidence. Native `message.thinking` remains internal and is never copied into evidence; complete `<think>...</think>` regions and orphan think tags are removed from visible Vision content. Raw response diagnostics still report `visual_control_tags_detected`, while actual removals additionally emit `visual_reasoning_stripped`. Visible Markdown, crop tool calls, source lineage, and recursive crop behavior are preserved.

Because old cached Vision evidence may contain escaped reasoning material, cache generations advance to `media-v7`, `visual-v7`, and `evidence-v3`. Media identity is unchanged; only visual/evidence cache entries are intentionally invalidated.


## V0.2.28 IMAGE wire-contract observability

V0.2.28 formalizes the IMAGE payload contract already supported by the recursive media adapter. Standard Claude Code `Read(image)` results arrive as nested `tool_result.content[]` image blocks; direct user images and generic tool-result images share the same media adapter but now retain distinct provenance in diagnostics.

The Proxy emits a safe `image_payload_observed` event before image analysis. It records origin (`read`, `direct`, or `tool_result`), parent/source type, media type, decoded byte count, structural block/source key inventories, safe dimension metadata, Read basename/hash, and sanitized source-reference basename/hash when present. It never logs raw Base64, image bytes, or full local paths.

On a cache miss, `image_payload_normalized` additionally records the actual decoded image dimensions seen by the Proxy and the normalized Vision dimensions. This makes it possible to determine whether Claude Code resized/recompressed an image before the Proxy received it. Media cache metadata stores received and normalized dimensions for troubleshooting.

The existing IMAGE analysis path is unchanged: request-scoped media handle → image normalization → `VisualAssetRegistry` → Vision → bounded recursive crop → normalized text evidence → Media Cache → Base model. No new ENV is introduced. `media-v7`, `visual-v6`, and `evidence-v2` remain unchanged because the analysis/evidence semantics did not change.

## V0.2.27.3 per-round continuation byte accounting hotfix

V0.2.27.3 fixes the managed-loop progress display after a controlled continuation. The Proxy has always kept the Base upstream byte counter cumulative for the whole request, while each managed model round also records its own `startBytes`. V0.2.27.2 correctly logged `round_received_bytes`, but the visible `modelWaiting` and `modelFirstByte` status still rendered the request-wide cumulative byte count. After a thinking-only response of roughly 70 KB, a continuation could therefore start at `70 KB` even before that new round had received any data.

Visible model-round progress now uses `round_received_bytes = max(0, request_received_bytes - startBytes)`. A continuation heartbeat therefore restarts at `0 B`, and the first returned chunk reports only bytes received in that continuation round. The request-wide cumulative counter is **not reset**: diagnostics still retain cumulative `received_bytes` / `upstream_received_bytes`, and `progress_sse_sent` also exposes the current `round_received_bytes` while a model round is active.

The dedicated progress-block header may continue to represent request-wide cumulative traffic; only text explicitly describing the **current model round** is reset to the round-local counter. This keeps throughput diagnostics intact while making Claude Code visible progress semantically consistent with the per-round elapsed timer.

This hotfix adds no ENV variable, changes no managed-loop recovery policy, and does not modify PDF routing, `Read.pages`, Vision, cache, evidence, language repair, or WebSearch/WebFetch behavior. Cache/evidence generations remain `media-v7`, `visual-v6`, and `evidence-v2`.

## V0.2.27.2 native Read.pages focused PDF refinement

V0.2.27.2 lets the main model reuse Claude Code's native PDF `Read.pages` request as a focused reread path. The Proxy correlates the assistant `Read` tool use with the returned PDF `tool_result`, normalizes the requested page scope, and keeps that scope attached to the media occurrence without exposing the original local file path to evidence or cache metadata. No custom Claude Code tool is introduced.

A focused read such as `Read(file_path="board.pdf", pages="42")` now receives a **page-scoped cache** identity derived from the existing media fingerprint plus the canonical page scope. A cached whole-document result therefore cannot satisfy a focused reread, while a repeated reread of the same page range can reuse the focused evidence. The global cache generations remain `media-v7`, `visual-v6`, and `evidence-v2`, so existing whole-document cache entries remain valid.

The PDF parser processes only the requested logical pages when the received payload is the full source PDF. If Claude Code supplies a subset PDF containing only the requested pages, the Proxy maps its physical pages back to the original logical page numbers in evidence. Focused reads are bounded by the number of requested pages rather than the total source page count, allowing a small reread from a larger document while retaining the existing per-request limits.

Focused PDF processing keeps the existing `TEXT` / `DIAGRAM` / `SCHEMATIC` / `DENSE_PAGE` routing. A focused schematic page still uses overview, overlapping tiles, page merge, and the existing Vision recursive crop against the PDF received by that `Read.pages` call. Whole-document cache hits no longer suppress live progress for a focused cache miss: cache preflight is page-scope-aware before choosing the managed or cached fast path.

This release deliberately does not persist raw PDFs across turns, add a region/bbox Claude Code tool, add ENV variables, or change OCR/Vision providers. Claude Code selects the page with native `Read.pages`; the existing Vision worker selects finer regions through recursive crop when needed.

## V0.2.27.1 live PDF/media progress hotfix

V0.2.27.1 fixes the V0.2.27 progress-transport boundary where PDF/Vision preprocessing already emitted semantic progress internally but `proxy-server.js` buffered those events until media adaptation and exact `/v1/messages/count_tokens` had both completed. Claude Code therefore appeared idle during long PDF work and then received the accumulated progress all at once.

For streamed media cache misses, the Proxy now performs one **sanitized bootstrap `/v1/messages/count_tokens`** request before media adaptation. PDF/image blocks are replaced only in that temporary counting clone by bounded text markers; raw Base64, `proxy_file`, file paths, cache keys, and raw media never enter Base vLLM. The returned non-media context count is used as the conservative initial `message_start.usage`, allowing `ProgressStream` to open before Vision preprocessing begins.

Once the stream is open, PDF/image preprocessing updates are delivered live while Vision is still running. After media has been converted into normalized text evidence, the Proxy performs the existing exact `/v1/messages/count_tokens` preflight on that evidence and emits the **exact cumulative `message_delta.usage`** before continuing to Laguna. Large-context admission continues to use this exact post-normalization count rather than the bootstrap lower-bound.

The V0.2.27 schematic path also gains finer progress phases: `pdf_schematic_tile_render` reports each deterministic tile as it is rendered from the original PDF, and `pdf_schematic_tile_analyze` reports each Vision tile batch before `pdf_schematic_merge`. Existing page classification, overview, recursive crop, merge, cancellation, and managed SSE lifecycle remain unchanged.

This hotfix adds no ENV variable, no OCR engine, and no evidence-format change. The cache/evidence generations therefore remain `media-v7`, `visual-v6`, and `evidence-v2`.

## V0.2.27 routed schematic PDF pipeline

V0.2.27 changes PDF routing from the V0.2.26 low-text/raster-only heuristic into a bounded page classifier with exactly four routes: `TEXT`, `DIAGRAM`, `SCHEMATIC`, and `DENSE_PAGE`. When Vision is configured, every PDF page receives a low-resolution classification overview so text-rich vector-only schematics are no longer silently treated as native-text-only pages. Classifier failures and unsupported results conservatively fall back to `DENSE_PAGE`.

`TEXT` keeps sufficient native Poppler text unchanged; low-text/scanned text pages use Vision transcription. `DIAGRAM` uses a full-page overview plus the existing recursive ROI crop mechanism. `DENSE_PAGE` is the conservative mixed-content fallback. No OCR engine or new ENV variable is introduced.

`SCHEMATIC` uses a dedicated path: a 300–400 DPI full-page overview, deterministic **overlapping tiles** rendered directly from the original PDF at 360 DPI, Vision extraction of observable components/pins/nets/power/clock/reset relationships, and a page-level evidence merge that removes exact overlap duplicates while retaining source identifiers and uncertainty. Tiles are registered as depth-0 regions, so a model-requested crop from a tile still maps back to the original PDF and uses the existing bounded 600–720 DPI recursive crop policy.

The Proxy remains an evidence-preprocessing layer: it does not perform Device Tree, API, driver, or other engineering conclusions. Laguna receives neutral text evidence and remains responsible for engineering reasoning. Flow charts, timing diagrams, block diagrams, pinouts and similar content remain under the generic `DIAGRAM`/`DENSE_PAGE` paths in this release rather than receiving dedicated subtypes.

Because routing, visual prompts, schematic region evidence and page merge semantics changed, the media cache contract advances to `media-v7`, `visual-v6`, and `evidence-v2`. Existing vLLM/Ollama Vision provider selection and all existing ENV names are preserved.

## V0.2.26.5 Final Language Gate boundary hotfix

V0.2.26.5 fixes two narrow Final Language Gate boundaries found in production logs.

The exclusive `native_web_search` fast lane now **bypass Final Language Gate** completely. That lane is a Claude Code internal WebSearch child/result workflow rather than the user's final assistant answer, so its `end_turn` text is returned unchanged to Claude Code. It no longer calls the External Processor or Base language-repair fallback merely because the internal WebSearch result is English. Normal `managed` final answers and ordinary final `/v1/messages` responses keep the V0.2.26.4 language gate behavior.

The zh-TW / zh-CN deterministic classifier now recognizes more common variant-specific characters and can classify short, explicit Chinese text from four Han characters onward when at least two same-direction variant markers clearly dominate the opposite variant. For example, `这是测试。` is treated as zh-CN when the target is zh-TW, and `這是測試。` is treated as zh-TW when the target is zh-CN. Code fences, inline code, URLs and path-like literals remain excluded from language sampling, and mixed technical Chinese continues to use the conservative pass/uncertain policy when variant evidence is not clear.

No ENV variable, Laguna chat template, WebFetch/Vision pipeline, timeout policy, scheduling rule, or External→Base→original repair fallback order is changed. The external release label is `0.2.26.5`; npm-valid package metadata is `0.2.26+hotfix.5`.

## V0.2.26.4 Final Language Gate

V0.2.26.4 changes `MODEL_RESPONSE_LANGUAGE` from a Base-model generation instruction into the **Final Presentation Language**. The V0.2.26.2 `system` language contract and V0.2.26.3 generation-adjacent user tail are retired from the runtime request path. Laguna therefore receives the caller's original system/user/tool context without Proxy-added response-language prompting and can focus on reasoning, coding and tool use.

The language gate runs only after a candidate final Anthropic Message exists. It never rewrites `thinking`, `tool_use`, server-tool blocks, tool results, or intermediate managed rounds. A conservative deterministic detector removes code fences, inline code, URLs and path-like literals from its language sample before deciding whether the visible prose is clearly non-compliant. Technical or mixed-language answers that are compliant or uncertain pass through unchanged.

When repair is required, the fallback order is:

```text
Final visible text
→ External Processor (when WEB_FETCH_PROCESSOR_* is configured and enabled)
→ isolated Base vLLM language repair if External is unavailable or fails
→ original Laguna final response if Base repair also fails
```

The External Processor reuses the existing `WEB_FETCH_PROCESSOR_PROVIDER`, URL, model, API key and thinking setting; no language-specific ENV variables are added. The Base fallback is a direct single-shot internal request with no original Claude Code system/history/tools, no agent loop, and thinking disabled. Both repair backends receive only marker-delimited final text segments under a language-only rewrite contract that preserves meaning, Markdown, code, commands, paths, URLs, numbers and identifiers. Segment-count or empty-output mismatches are treated as repair failures rather than accepted as modified content.

For streaming `/v1/messages`, the Proxy buffers the Base Anthropic SSE into a complete final Message before emitting the final response, because language compliance cannot be decided after untranslated text has already been sent to Claude Code. Existing progress/keepalive and Base lifecycle observability are preserved while buffering, including request start, headers received, first model event, usage and stream completion.

`MODEL_RESPONSE_LANGUAGE` remains the only response-language setting. WebFetch Processor and Vision evidence-language behavior are unchanged. Language repair is presentation-only: an External/Base repair failure must never turn an otherwise successful Laguna task into an API error. The external release label is `0.2.26.4`; npm-valid package metadata is `0.2.26+hotfix.4`.


## V0.2.26.3 generation-adjacent language tail

V0.2.26.3 keeps the V0.2.26.2 locale-native `system` language contract and adds one compact **generation-adjacent language tail** to the latest `user` turn in the request clone sent to Base vLLM. This increases recency without modifying the original Laguna chat template or adding tool/protocol wording.

For `MODEL_RESPONSE_LANGUAGE=zh-TW`, the tail is:

```text
若使用者未明確要求其他語言，請以繁體中文（zh-TW）撰寫給使用者看的回答。
```

Equivalent one-line tails are native-language localized for `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`. The tail is ephemeral: the Proxy does not persist it back into the Claude Code transcript. Before every managed model round, the Proxy removes any previous injected copy from the request clone and re-anchors exactly one copy on the **latest user turn**, including a user turn containing a `tool_result`. This keeps the reminder adjacent after WebSearch/WebFetch or other managed-tool continuation rounds instead of leaving it behind in older history.

Managed `/v1/messages/count_tokens` usage preflight is re-anchored after native-Web normalization as well, so token counting and the first Base-model inference round see the same language tail. V0.2.26.3 does not change WebFetch Processor or Vision/Ollama language instructions, tool schemas, tool lifecycle, Media/Vision processing, activity-aware timeout policy, scheduling, or ENV names. The external release label is `0.2.26.3`; npm-valid package metadata is `0.2.26+hotfix.3`.

## V0.2.26.2 native-language visible-output contract

V0.2.26.2 changes only the Main/Base-model `MODEL_RESPONSE_LANGUAGE` instruction. The Proxy still appends the instruction at the end of the transformed Anthropic `system` prompt with the existing blank-line boundary, but each supported locale now expresses the rule in that locale's own language instead of using the previous English `Respond in ...` sentence.

For `MODEL_RESPONSE_LANGUAGE=zh-TW`, the appended instruction is:

```text
在 think 思考區塊之外，所有使用者可見的自然語言內容都必須使用繁體中文（zh-TW）。
除非使用者明確要求，否則不得切換為其他語言。
```

The wording intentionally constrains only **user-visible natural-language content**. It does not mention tool calls, JSON, protocol syntax, code, paths, or identifiers. It also refers to the `think` reasoning block without embedding literal `<think>` / `</think>` control-tag syntax into the system prompt, avoiding interference with the Proxy protocol-anomaly scanner and Laguna control-tag handling.

The same compact contract is localized for `zh-CN`, `en-US`, `ja-JP`, and `ko-KP`. The original Laguna chat template is not modified. WebFetch Processor instructions, Vision/Ollama prompts, Proxy progress/status localization, WebSearch/WebFetch, Media/Vision, timeout policy, and scheduling are unchanged. No new ENV variable is introduced. The external release label is `0.2.26.2`; npm-valid package metadata is `0.2.26+hotfix.2`.

## V0.2.26.1 activity-aware managed timeout hotfix

V0.2.26.1 changes the managed Base-model deadline from an unconditional round wall-clock cap into a **first-byte deadline** when upstream response activity is observable. `MANAGED_MODEL_ROUND_TIMEOUT_MS=360000` still protects TTFT: if the current round produces no Base-vLLM response byte within six minutes, the request fails with `managed_model_timeout`.

Once the current round receives its first upstream response byte, the first-byte deadline is disarmed for that round. Liveness is then controlled by the existing 90-second **streaming inactivity** detector. Every new upstream response-body chunk advances `lastByteAt`; only a full 90 seconds with no new bytes after streaming has begun raises `managed_model_stall_timeout`. A model that continues producing bytes may therefore run longer than six minutes and complete normally.

The whole-task hard deadline is now **disabled by default**. `MANAGED_TASK_TIMEOUT_MS` is retained only as an opt-in compatibility/safety override: unset, blank, or `0` means disabled; a positive configured value enables the previous absolute task deadline. There is no default `1800000` value in `.env.example` or Compose. Model token/context limits, per-tool/processor timeouts, loop protection, client cancellation, and disconnect handling remain the normal termination boundaries.

No new ENV variable is introduced. V0.2.26 Media/Vision behavior and all WebSearch/WebFetch/scheduling behavior remain unchanged.

## V0.2.26 recursive Vision evidence pipeline

V0.2.26 moves managed media adaptation **before Base `/v1/messages/count_tokens`**. Raw Claude Code PDF/image blocks are resolved through the media cache and configured Vision provider first, converted into neutral text evidence, and only then sent to Base vLLM for token counting, large-context classification, and Laguna inference. This prevents Base `/count_tokens` from receiving `image`, `proxy_file`, Base64, or raw PDF content merely to estimate usage. Existing `VLLM_VISION_PROVIDER=ollama` routing therefore remains isolated from the Base model. No new ENV variable is required.

PDF visual processing is now selective rather than unconditional. Pages with sufficient native text and no raster-image inventory are kept as native-text evidence; low-text pages or pages reported by `pdfimages -list` as containing raster images are selected for Vision. Vector-only diagrams on otherwise text-rich pages are not automatically detected by this heuristic. If `pdfimages -list` is unavailable, PDF processing continues and records `pdf_image_inventory_unavailable`.

Selected PDF pages use an **adaptive 220–320 DPI** overview raster targeting about 3500 pixels on the page long edge; A4 resolves to about 299–300 DPI. The 4096-pixel normalization ceiling remains a final VLM safety bound. If the Vision model requests more detail, the Proxy does not enlarge the overview bitmap: it maps the requested bbox back to the **original PDF** and rerenders that region at higher effective resolution. First-level PDF crops are bounded at 600 DPI and deeper recursive crops at 720 DPI.

Normal JPEG/PNG files use the same recursive observation contract, but without pretending that DPI can create source detail. The overview may be normalized for VLM input while all crops are cut from the **original image pixels**. Crop presentation targets about 2400 pixels on the long edge with interpolation bounded to at most 4x; if the original pixels do not contain enough information, the Vision worker is expected to report uncertainty instead of guessing.

Every successful crop is now registered as a first-class visual asset with `source_id`, `root_source_id`, `parent_source_id`, `depth`, and a root-coordinate bbox. The Vision model can therefore request multiple different regions and can crop a previous crop again. The internal recursive crop loop is bounded to 3 crop rounds, depth 3, no more than 4 crop requests in one model round, and 8 derived crops per root asset. Raw images are not handed to Main Laguna as a fallback when Vision cannot read them; successful media handling ends in text evidence, while unrecoverable Vision service errors remain explicit request errors.

Vision routing is now observable without exposing image bytes. Each provider call records `vision_upstream_request` and `vision_upstream_response` with safe fields such as `provider`, `backend_host`, `endpoint_path`, `model`, image count/dimensions, HTTP status, and elapsed time. With the existing Ollama configuration this makes `/api/chat` routing directly visible in Proxy logs instead of requiring inference from vLLM/Ollama logs.

Because raster policy, recursive crop lineage, and visual prompt behavior changed, the media cache contract advances to `media-v6` and `visual-v5`. Old 180-DPI/previous-prompt evidence will not silently satisfy the new pipeline.

## V0.2.25.2 first-byte progress hotfix

V0.2.25.2 fixes a sampling-window problem in the byte-progress UI. V0.2.25.1 already changed managed Base-model rounds to `stream:true`, but semantic progress was still sampled on the normal heartbeat cadence. A request could therefore show `0 B` at 30 and 60 seconds, receive its first upstream bytes at 65 seconds, and finish at 87 seconds before the 90-second heartbeat ever had a chance to display the nonzero counter.

For each managed model round, the Proxy now records the first upstream response chunk. If the progress block is already visible, that first chunk immediately emits one localized update such as:

```text
目前處理進度（已收到 0 B）：
主模型仍在處理本輪請求，已執行 60 秒（已收到 0 B）…
主模型已開始回傳資料，已執行 65 秒（已收到 284 B）…
```

Only the first upstream chunk of a model round triggers this immediate update. Later chunks continue to be sampled by the existing semantic heartbeat, so the Proxy does not generate one UI update per token/SSE chunk. Fast requests that never exposed a progress block remain quiet and do not flash a completion-only progress block.

A new `managed_model_first_byte_received` diagnostic records `elapsed_ms`, `chunk_bytes`, request-scoped `received_bytes`, and `round_received_bytes`. `progress_sse_sent` diagnostics now also include `upstream_received_bytes` and `model_elapsed_ms`, making it possible to distinguish outgoing progress-packet size from actual Base-vLLM response activity.

V0.2.25.2 does not change the V0.2.25.1 managed SSE transport, 90-second stall detector, hard model deadline, native WebSearch fast lane, large-context gate, WebFetch/Ollama Processor routing, response-language policy, or Claude Code-owned Web lifecycle. No new ENV variable is required.


## V0.2.25.1 managed SSE streaming hotfix

V0.2.25.1 fixes a transport mismatch in the managed model loop. V0.2.24 introduced cumulative Base-vLLM response-byte progress, and V0.2.25 used the same `receivedBytes` / `lastByteAt` activity to distinguish a live response from a stalled one, but the managed upstream adapter still forced `stream:false`. A local vLLM could therefore keep decoding tokens while the Proxy saw `0 B` until the final JSON response was complete.

Managed Base-model rounds now request `stream:true`. The Proxy consumes the Anthropic SSE internally and reconstructs the same complete Anthropic Message object that the existing Managed Loop already expects. The reconstruction covers `message_start`, thinking/text deltas, streamed tool input JSON, usage, stop state, and `message_stop`; Claude Code still receives the same Proxy-managed final/tool lifecycle as before.

The raw Base-vLLM HTTP response-body chunks continue to update the request-scoped byte counter before SSE decoding. As a result, progress can now change while Laguna is still generating:

```text
目前處理進度（已收到 0 B）：
主模型仍在處理本輪請求，已執行 30 秒（已收到 1.22 KB）…
主模型仍在處理本輪請求，已執行 60 秒（已收到 2.31 KB）…
```

This also makes the existing `managed_model_stall_timeout` meaningful for a streaming-capable Base vLLM: after the current round receives its first upstream response bytes, `lastByteAt` advances as later SSE chunks arrive; a full 90-second response-body silence can then be detected before the hard `MANAGED_MODEL_ROUND_TIMEOUT_MS` deadline. TTFT remains protected because the stall detector does not arm before the first response byte.

For compatibility, if an upstream ignores `stream:true` and returns one valid JSON Message, the Proxy still accepts it. In that compatibility path, live token-byte progress is naturally unavailable until the JSON body begins arriving. No new ENV variable is required.

V0.2.25.1 does not change the native WebSearch fast lane, 100K+ large-context gate, WebSearch forced choice, WebFetch/Ollama Processor routing, response-language policy, or Claude Code-owned WebSearch/WebFetch lifecycle.

## V0.2.25 multi-Agent research scheduling

V0.2.25 targets Claude Code workloads where several subagents research in parallel and repeatedly enter WebSearch/WebFetch. It keeps the existing general managed concurrency limit, but removes the worst head-of-line blocking patterns observed with 20K–140K-token Agent turns.

### Native WebSearch fast lane

An exclusive Claude Code native `web_search_YYYYMMDD` child request now uses a dedicated one-slot admission lane instead of the general managed queue. This lane still preserves V0.2.23.2 behavior: the first model round sees only normalized `web_search` with forced `tool_choice`, SearXNG executes the search, and the continuation returns to `tool_choice=auto`. The fast lane prevents a tiny Search dependency from waiting behind two long general Agent turns.

The fast lane is intentionally narrow. Main-agent `WebSearch`/`WebFetch`, native WebFetch, mixed tools, media work, and ordinary managed requests remain on their existing paths.

### Large-context gate

For streamed managed requests whose preflight usage is at least `100000` input tokens, V0.2.25 applies an internal one-slot large-context gate before general managed admission. This prevents two 100K+ prefills from simultaneously consuming the normal two managed slots and amplifying vLLM latency. Smaller managed requests may still use the remaining general capacity. No new ENV setting is required.

`/health` now exposes `native_web_search` and `large_context` lane state in addition to the existing `managed`, `vision`, and `web_fetch_processor` state. Diagnostics include `managed_request_classified`, `large_context_job_enqueued`, `large_context_job_admitted`, and a `lane` field on `managed_job_enqueued` / `managed_job_admitted`.

### Queue time vs model time

Progress heartbeat time is now phase-aware. Time spent waiting for admission is reported as queue time; when a Base-model round actually starts, the model timer starts from zero. The cumulative Base-vLLM byte counter from V0.2.24 remains request-scoped.

Example:

```text
目前處理進度（已收到 0 B）：
正在等待主模型執行資源，已排隊 60 秒，目前前方有 1 個任務…
任務已開始處理…
主模型仍在處理本輪請求，已執行 30 秒（已收到 1.22 KB）…
```

### Conservative response-body stall detection

The existing `MANAGED_MODEL_ROUND_TIMEOUT_MS` remains the hard model-round deadline. V0.2.25 additionally watches Base-vLLM response-body activity with an internal 90-second stall window. The stall timer is **not armed during TTFT**: it begins only after the current model round has received its first response byte. If response bytes begin and then stop for the full stall window, the round fails with `managed_model_stall_timeout`. This avoids misclassifying a long non-streaming JSON TTFT as a stalled response.

WebFetch/Ollama Processor concurrency remains unchanged at the configured `WEB_FETCH_PROCESSOR_CONCURRENCY`; V0.2.25 does not move WebFetch Processor work into the Base-model lanes.

## V0.2.24 cumulative Base vLLM response byte progress

V0.2.24 shows how many raw response bytes the Proxy has actually received from the **Base vLLM response body** while a managed Claude Code request is still running. This is intended to distinguish a genuinely idle/stalled model from a model that is still returning data slowly.

The count is cumulative for the current managed request and is measured at the Base-vLLM HTTP response-body boundary before JSON or SSE decoding. It does **not** count request bytes, Proxy-to-Claude-Code SSE bytes, SearXNG bytes, WebFetch Processor bytes, or visual-model bytes.

Display uses binary units with automatic scaling: `B / KB / MB / GB`.

Example with `MODEL_RESPONSE_LANGUAGE=zh-TW`:

```text
目前處理進度（已收到 20 B）：
主模型仍在處理本輪請求，已等待 30 秒（已收到 1.22 KB）…
主模型仍在處理本輪請求，已等待 60 秒（已收到 1.12 MB）…
主模型已完成本輪回答；正在回傳結果…
```

The same received-byte value is localized through the existing five response-language profiles (`zh-TW`, `zh-CN`, `en-US`, `ja-JP`, `ko-KP`). No new ENV variable is required; the existing `PROGRESS_HEARTBEAT_MS` cadence still controls heartbeat timing.

For native Server Tool flows, the progress text block still closes when the server-tool lifecycle begins. V0.2.24 does not change that Claude Code SSE/tool boundary merely to keep heartbeat text open.

## V0.2.23.2 native WebSearch forced-choice hotfix

V0.2.23.2 fixes an intermittent Claude Code native WebSearch child failure where the child request declared only `web_search`, but the Base model could still return ordinary text with `stop_reason=end_turn`. Claude Code then displayed `Did 0 searches`, and the main agent could incorrectly infer that network access was unavailable.

For an **exclusive native WebSearch child request** (`web_search_YYYYMMDD` only), normalization now sends the Base model exactly one managed tool and forces that tool for the first model round:

```json
{
  "tools": [{ "name": "web_search", "input_schema": "..." }],
  "tool_choice": { "type": "tool", "name": "web_search" }
}
```

After that forced `web_search` call completes and SearXNG returns its tool result, the hidden managed continuation changes `tool_choice` to `{ "type": "auto" }` before the next Base-model round. This lets the model summarize the search evidence instead of being forced to search repeatedly.

The forced-choice rule is intentionally narrow:

- Exclusive native `web_search_YYYYMMDD` child -> single normalized `web_search` + forced tool choice.
- Native WebFetch child -> unchanged.
- Mixed native Search plus any other tool -> unchanged; no forced choice is injected.
- Main-agent ordinary `WebSearch` / `WebFetch` handoff -> unchanged and still owned by Claude Code.

Operational diagnostics add `forced_tool_choice=true` to `native_web_tools_normalized` for this path and emit `managed_forced_tool_choice_satisfied` when the first forced Search call has completed and the continuation is released to `auto`.

The external release label is `0.2.23.2`; npm-valid package metadata is `0.2.23+hotfix.2`.

## V0.2.23.1 response-language boundary hotfix

V0.2.23.1 keeps the same `MODEL_RESPONSE_LANGUAGE` setting and the same five locale profiles introduced by V0.2.23. The external release label is `0.2.23.1`; npm-valid package metadata is `0.2.23+hotfix.1`.

The hotfix changes only the Main/Base-model language instruction. V0.2.23 used a soft preference and appended an Anthropic `system` text block without a guaranteed separator. Some vLLM Anthropic adapters concatenate system text blocks directly, so the policy could become adjacent to the preceding Claude Code text.

V0.2.23.1 uses a direct instruction:

```text
Respond in Traditional Chinese (zh-TW).
```

The complete locale mapping is:

```text
zh-TW: Respond in Traditional Chinese (zh-TW).
zh-CN: Respond in Simplified Chinese (zh-CN).
en-US: Respond in English (en-US).
ja-JP: Respond in Japanese (ja-JP).
ko-KP: Respond in Korean (ko-KP).
```

When the incoming Anthropic `system` value is an array, the Proxy prefixes the appended language block with the literal boundary `\n\n`. Therefore a direct block join still produces a clear policy boundary:

```text
<existing Claude Code system text>\n\nRespond in Traditional Chinese (zh-TW).
```

For string-form systems, the Proxy likewise inserts one blank-line boundary before the language instruction. Requests without an existing system receive only the instruction itself.

The WebFetch Processor instruction, locale/status registry, English fallback, WebSearch/WebFetch lifecycle, media adaptation, and diagnostic behavior are unchanged from V0.2.23.

## V0.2.23 response language localization

V0.2.23 adds one runtime setting for the default language used by user-visible model responses and Proxy-generated status text:

```env
MODEL_RESPONSE_LANGUAGE=zh-TW
```

Supported values are:

```text
zh-TW  Traditional Chinese
zh-CN  Simplified Chinese
en-US  English
ja-JP  Japanese
ko-KP  Korean (ko-KP locale)
```

A missing, blank, or unsupported value resolves to `en-US`. No second language-mode ENV is required.

The resolved locale controls three output surfaces:

1. **Main/Base model** — the Proxy appends one short system instruction immediately before the request is sent upstream.
2. **WebFetch Processor** — the independent processor receives a short locale-specific output instruction.
3. **Proxy progress/status** — Search, Fetch, queue, media/PDF/image, heartbeat, recovery, handoff, and final-return status text uses the same locale.

V0.2.23 originally used the following softer main-model instruction; V0.2.23.1 supersedes it with the hard instruction documented above:

```text
Default to Traditional Chinese (zh-TW) for user-visible responses. Preserve technical literals verbatim.
```

The Processor instruction is shorter still:

```text
Write the result in Traditional Chinese (zh-TW).
```

Technical literals such as code, commands, paths, filenames, identifiers, URLs, hostnames, API/tool names, and tool arguments are preserved verbatim when appropriate. Dynamic literals embedded inside Proxy progress/status messages are likewise not translated.

Because the policy is injected at the Proxy boundary, it does not depend on `CLAUDE.md` being present in every Claude Code child request. `/v1/messages/count_tokens` receives the same main-model policy so token accounting matches the transformed model request. Claude Code WebFetch 200-content processor children receive the Processor-specific instruction instead of being sent through the main Laguna model.

Example locale behavior:

```text
zh-TW: 目前處理進度： / 正在搜尋：<query>…
zh-CN: 当前处理进度： / 正在搜索：<query>…
en-US: Current progress: / Searching: <query>…
ja-JP: 現在の処理状況： / 検索中：<query>…
ko-KP: 현재 처리 상태: / 검색 중: <query>…
```

## V0.2.22 Claude Code-owned Web lifecycle

V0.2.22 replaces the V0.2.20/V0.2.21 assumption that ordinary main-agent Web tools should be converted immediately into synthetic Anthropic server tools.

The runtime now distinguishes two protocol layers.

### Main-agent ordinary tools

The main-agent boundary treats ordinary `WebSearch` / `WebFetch` as Claude Code-owned client tools.

Exact built-in aliases are handed back to Claude Code as ordinary client tools:

```text
WebSearch / web_search
WebFetch  / web_fetch
```

When the Base model emits one of these ordinary tool calls, the Proxy does **not** execute SearXNG or awesome-web-fetch inside the same main `/v1/messages` request. It returns the original `tool_use` to Claude Code so the terminal can keep its native tool row and lifecycle.

```text
Laguna
  -> tool_use(WebSearch / WebFetch)
  -> Proxy handoff
  -> Claude Code built-in renderer/executor
```

The diagnostic event for this boundary is:

```text
server_web_ui_bridge_selected mode=claude_code_client_tool
client_web_tool_handoff
```

Mixed ordinary tools are preserved in the same response. For example, `WebSearch + Read` is returned as two client `tool_use` blocks; the Proxy does not convert one into a server tool or silently delay the other.

### WebSearch child requests

Claude Code's built-in WebSearch creates a second `/v1/messages` child request containing a dated native tool declaration such as:

```text
web_search_YYYYMMDD
```

That child request remains Proxy-managed. The native definition is normalized only for the local Base-model protocol, SearXNG performs the actual search, and the Anthropic-compatible server-tool result is returned to Claude Code. Overall research depth is therefore controlled by Claude Code's normal multi-turn lifecycle instead of being trapped inside one `MAX_TOOL_ROUNDS` loop.

```text
Main agent WebSearch
  -> Claude Code native Web Search UI
  -> native web_search_YYYYMMDD child request
  -> Proxy / SearXNG
  -> web_search_tool_result
  -> Claude Code returns tool_result to the main agent
```

`MAX_TOOL_ROUNDS` now acts only as a safety fuse for one Proxy-managed child workflow; it is not the intended limit on how many research steps the agent may perform across Claude Code turns.

### WebFetch 200-content processor child

Claude Code's built-in WebFetch directly downloads normal HTTP 200 content. It then creates a content-processing `/v1/messages` child request with no tools and a payload beginning with:

```text
Web page content:
---
...
---
```

V0.2.22 detects this exact Claude Code child shape and routes it directly to `WEB_FETCH_PROCESSOR_URL` instead of sending the large page back through the main Laguna model. The configured `WEB_FETCH_PROCESSOR_PROVIDER=vllm|ollama`, model, API key, THINK mode, timeout and global concurrency limit remain in force.

```text
Main agent WebFetch
  -> Claude Code native Fetch UI
  -> Claude Code downloads page
  -> Web page content: child request
  -> Proxy WebFetch Processor
  -> child text response
  -> Claude Code returns tool_result to the main agent
```

This avoids a second full Base-model reasoning pass for the common 200-OK WebFetch path.

### Redirect/error awesome-web-fetch fallback

Claude Code may return a redirect or explicit fetch error without creating the 200-content processor child. V0.2.22 detects only those failure-shaped `tool_result` blocks. Using the original `tool_use_id`, it finds the corresponding WebFetch URL/prompt, invokes awesome-web-fetch, applies the normal WebFetch Processor, and replaces only the **Base-model view** of that tool result.

Claude Code's transcript remains unchanged; the model receives the enriched result and therefore does not need to issue a second WebFetch merely to follow a redirect.

```text
Claude Code Fetch
  -> 302 / explicit fetch error
  -> tool_result returns to Proxy
  -> awesome-web-fetch fallback
  -> WebFetch Processor
  -> enriched tool_result sent only to Laguna
```

Successful Claude Code WebFetch summaries are never re-fetched. Enrichment is cached by session/tool-use identity so replayed history does not repeat the fallback download.

### Matching boundaries

The Proxy continues to use exact aliases and dated native forms. It does not capture arbitrary substring or MCP tool names:

```text
captured/recognized:
  WebSearch
  web_search
  web_search_YYYYMMDD
  WebFetch
  web_fetch
  web_fetch_YYYYMMDD

not captured by substring:
  mcp__searxng__web_search
  company_web_search_v2
  my_web_fetch
```

Diagnostic file tracing from `0.2.21-diagnostic.1` remains available but is disabled by default.

## V0.2.22 architecture

```text
Claude Code
  -> vllm-cc-tools-proxy:8080
       ├─ ordinary WebSearch/WebFetch: hand back to Claude Code
       ├─ native web_search child: SearXNG
       ├─ WebFetch 200-content child: WebFetch Processor
       ├─ WebFetch redirect/error: awesome-web-fetch fallback + Processor
       ├─ local Poppler/ImageMagick: PDF/image adaptation
       ├─ visual provider: vLLM or Ollama
       └─ base vLLM: main reasoning and Claude Code tool calling
```

Routing remains transparent for ordinary traffic, while PDF/image workflows and native Web child workflows stay bounded and observable. The deployment remains one official `node:22-bookworm-slim` service with persistent source/cache/data volumes and no Redis, parser sidecars or custom Docker image.

## Historical V0.2.21 Native Claude Code Web Tool UI Bridge

V0.2.21 keeps the V0.2.20 Proxy-owned Server Tool execution model, but tightens the Claude Code-facing streaming contract so WebSearch/WebFetch can be rendered as native tool activity instead of disappearing while the Proxy works.

For streaming requests the Proxy now detects explicit built-in declarations using only exact aliases or dated Anthropic forms:

```text
WebSearch / web_search / web_search_YYYYMMDD
WebFetch  / web_fetch  / web_fetch_YYYYMMDD
```

Substring/MCP/custom names remain excluded. When an eligible declaration is present, diagnostics report:

```text
server_web_ui_bridge_selected
mode=native_server_tool
```

If no eligible declaration exists, the Proxy uses the existing `visible_progress` path instead of pretending an unrelated tool is native.

The live `server_tool_use` SSE start event now matches the Anthropic streaming shape and includes the required empty input object before `input_json_delta` streams the actual arguments:

```json
{"type":"server_tool_use","id":"srvtoolu_...","name":"web_search","input":{}}
```

Search result blocks also carry response-side metadata expected by Anthropic-compatible clients. Every synthetic `web_search_result` includes `title`, `url`, `page_age` (nullable), and an opaque `encrypted_content` token. The token is a Proxy-local identity marker only; the Proxy never claims it is Anthropic-encrypted source text and later turns convert completed server-web history into bounded local evidence before it reaches the Base model.

WebFetch result blocks likewise always provide a document title and `retrieved_at` timestamp. Existing SearXNG execution, awesome-web-fetch, Ollama/vLLM WebFetch Processor routing, usage counters, mixed server + client continuation, and three-slot Processor concurrency are unchanged.

The intended Claude Code presentation is the native tool row, for example:

```text
● Web Search("...")
● Web Fetch("...")
```

The Proxy still owns execution; Claude Code should not execute the same WebSearch/WebFetch a second time.

## Historical V0.2.20 unified Web Server Tool Bridge

V0.2.20 changes Proxy-owned WebSearch and WebFetch from hidden/internal client-tool handling into an Anthropic-compatible server-tool lifecycle. The model still chooses the web action, Claude Code can see that the action exists, but the Proxy owns execution and Claude Code does not execute the web tool a second time.

Explicit aliases are canonicalized before dispatch:

```text
WebSearch
web_search
web_search_YYYYMMDD
    -> canonical web_search

WebFetch
web_fetch
web_fetch_YYYYMMDD
    -> canonical web_fetch
```

The dated form requires exactly eight decimal digits. Third-party/client tools are intentionally not captured by substring matching; names such as `mcp__searxng__web_search`, `company_web_search_v2`, `my_web_fetch` remain Claude Code/MCP tools.

For a pure Proxy-owned web action the external lifecycle is:

```text
model chooses web_search / web_fetch
  -> server_tool_use streamed or returned to Claude Code
  -> Proxy executes SearXNG / awesome-web-fetch (+ optional WebFetch Processor)
  -> web_search_tool_result / web_fetch_tool_result
  -> Base model continues with the verified result
  -> final text/tool decision
```

Streaming responses expose the server-tool block before execution and the result block when it is ready. Final Anthropic usage carries `server_tool_use.web_search_requests` and/or `server_tool_use.web_fetch_requests`, so the frontend does not see a Proxy-owned search as an uncounted client-side WebSearch.

### Mixed server + client tools

When one model response contains a Proxy-owned web action together with a Claude Code tool such as Read, Write or Bash, V0.2.20 preserves both intentions instead of executing one and dropping/reissuing the other:

```text
model: WebSearch + Read
  -> Proxy returns server_tool_use(web_search) + tool_use(Read)
  -> WebSearch remains deferred; SearXNG has not run yet
  -> Claude Code executes Read and sends its tool_result
  -> Proxy reconstructs the unresolved server_tool_use from request history
  -> Proxy executes WebSearch
  -> web_search_tool_result is emitted first in the continuation
  -> Base model receives both correlated results and continues
```

No Redis or hidden session store is required for this continuation; the unresolved server-tool state is reconstructed from the Claude Code message history. Completed `server_tool_use + web_*_tool_result` history is converted into bounded model-readable evidence before later Base-model turns, while unresolved server uses remain intact until their client-tool dependency returns.

The same bridge handles WebFetch. Existing `WEB_FETCH_PROCESSOR_PROVIDER=vllm|ollama`, independent Processor URL/API key/model, maximum three Processor slots, Processor timeout, deterministic final promotion and managed-loop stability gates remain unchanged.

## V0.2.19.2 deterministic final promotion and tool-description isolation

## V0.2.19.3 WebFetch Processor provider routing

V0.2.19.3 adds explicit `WEB_FETCH_PROCESSOR_PROVIDER=vllm|ollama` routing while keeping the OpenAI-compatible `/v1/chat/completions` wire format. Root/base Processor URLs are expanded automatically, so `http://192.168.10.169:11434` becomes `http://192.168.10.169:11434/v1/chat/completions`. Complete endpoints and existing custom non-root paths are preserved.

For `vllm`, thinking control uses `chat_template_kwargs.enable_thinking`. For `ollama`, the OpenAI-compatible request uses `reasoning_effort=none` when `WEB_FETCH_PROCESSOR_THINK=false` and `reasoning_effort=high` when true. URL, API key, model, 3-slot concurrency and timeout remain independently configurable.

V0.2.19.2 adds a strict fast path for Laguna/Poolside responses where the model has already completed the user answer but `poolside_v1` returns it only as a `thinking` block. If the response is `end_turn`, thinking-only, has no tool calls, no active protocol tags, has answer-like structure, and contains no continuation intent, the proxy promotes that text directly into one visible Anthropic `text` block. No second Base-model recovery call is made. Unsafe cases keep the existing final-channel or continuation recovery path.

Claude Code tool documentation can itself contain literal protocol examples such as `<thinking>...</thinking>` and `<tool_call>`. Before tool definitions reach the Base vLLM, V0.2.19.2 recursively neutralizes active control tags only in fields named `description`, including nested JSON-schema descriptions. Tool names, enums, defaults, schema values and ordinary user text are preserved exactly.

New content-free diagnostics are `managed_final_response_promoted` and `protocol_tool_descriptions_sanitized`; `incoming_protocol_inventory` also reports tool-definition tag counts.

## V0.2.19.1 parallel WebFetch and slow-model budgets

V0.2.19.1 is a stability hotfix for local models that are correct but slow. It keeps the V0.2.19 protocol validation/recovery gates and changes managed research scheduling rather than simply shortening timeouts.

### Parallel WebFetch Processor

Independent managed tool calls from the same model round execute concurrently and preserve tool-result order. WebFetch Processor inference is protected by one proxy-wide semaphore, so the total number of Processor model requests across all Claude Code sessions never exceeds:

```env
WEB_FETCH_PROCESSOR_CONCURRENCY=3
```

The value is strictly bounded to `1..3` and defaults to `3`. A fourth Processor request waits for a global slot. Web page downloads may overlap; the semaphore is acquired only for the Processor model request.

Processor routing remains independently configurable:

```env
WEB_FETCH_PROCESSOR_PROVIDER=vllm
WEB_FETCH_PROCESSOR_URL=
WEB_FETCH_PROCESSOR_API_KEY=
WEB_FETCH_PROCESSOR_MODEL=
WEB_FETCH_PROCESSOR_THINK=false
WEB_FETCH_PROCESSOR_CONCURRENCY=3
WEB_FETCH_PROCESSOR_TIMEOUT_MS=300000
WEB_FETCH_PROCESSOR_TIMEOUT_MS=300000
```

`WEB_FETCH_PROCESSOR_PROVIDER` accepts `vllm` or `ollama` and defaults to `vllm`. A Processor base URL such as `http://192.168.10.169:11434` is normalized to `/v1/chat/completions`; an already complete `/v1/chat/completions` endpoint is preserved. A blank Processor URL derives `/v1/chat/completions` from `VLLM_BASE_URL`. A blank Processor MODEL uses `VLLM_BASE_MODEL` when the Processor URL is derived from Base and that variable is configured; otherwise it uses the current Base request model. `VLLM_BASE_API_KEY` is inherited only when the Processor URL is also derived from Base; an explicitly configured Processor URL requires its own `WEB_FETCH_PROCESSOR_API_KEY` when authentication is needed.

### Activity-aware managed timeouts

The default Base-model first-byte deadline is:

```env
MANAGED_MODEL_ROUND_TIMEOUT_MS=360000
```

For streaming-capable managed Base requests, this value bounds time to the first upstream response byte rather than total generation wall time. After first byte, a 90-second sliding inactivity window controls liveness and is refreshed by every new upstream response chunk.

There is no whole-task deadline by default. `MANAGED_TASK_TIMEOUT_MS` is an optional compatibility override and is intentionally omitted from `.env.example`; unset, blank, or `0` means disabled. If explicitly set to a positive bounded value, it again acts as an absolute deadline across managed model/tool work and may trigger final-round reservation near exhaustion. Loop protection remains independent through `MAX_TOOL_ROUNDS`, repeated-action detection, protocol validation, and recovery. When that optional deadline is enabled and the remaining budget falls to one model-round budget or less, the existing `managed_final_round_reserved` behavior may reserve the final Base round by removing only managed research tools.

### WebSearch argument normalization

Some local models emit a single domain as a string even when Claude Code's WebSearch schema requires an array. Before proxy execution or mixed-tool handoff, V0.2.19.1 normalizes:

```text
allowed_domains: "docs.openssl.org" -> ["docs.openssl.org"]
blocked_domains: "example.com"      -> ["example.com"]
```

Existing arrays are preserved. This prevents an otherwise valid WebSearch action from failing Claude Code input validation.

V0.2.19.1 still does not emulate Anthropic Native Web Search result/citation counters; that remains planned separately.

## V0.2.19 managed stability gates

V0.2.19 hardens the proxy-side managed execution loop used for WebSearch/WebFetch and media-assisted turns. It does **not** implement Anthropic-native Web Search result/citation emulation; that remains a separate compatibility layer.

### 1. Validate every managed Base response

V0.2.18 only entered final-response recovery when the Base response contained no structured `tool_use`. V0.2.19 runs the same protocol validation gate for **all** managed Base responses before any tool is dispatched.

A response containing a valid structured `tool_use` plus leaked raw protocol markup in `thinking`/visible output is therefore rejected and recovered before the tool can execute. Structured tool arguments themselves remain data and may legitimately contain strings such as parser examples.

### 2. Continuation recovery is non-thinking and state-aware

Continuation recovery keeps the original tools and `tool_choice`, but now forces:

```json
{"chat_template_kwargs":{"enable_thinking":false,"preserve_thinking":false}}
```

The previous incomplete model state is copied into the recovery request only as a bounded, control-tag-neutralized data excerpt. This prevents the recovery call from restarting blind while also preventing raw `<tool_call>`, `<arg_key>`, `<arg_value>`, `<think>` and related markup from becoming active prompt syntax.

For Laguna S 2.1 on vLLM, the expected runtime pair is:

```text
--tool-call-parser poolside_v1
--reasoning-parser poolside_v1
```

When a managed response shows control-tag leakage or a final answer trapped only in reasoning, the proxy emits the content-free diagnostic `laguna_runtime_contract_violation` with the expected parser names and observed anomaly counts. This is observational telemetry; the proxy does not claim to introspect vLLM command-line flags remotely.

### 3. Claude Code `tool_result` history is isolated

Incoming Claude Code tool results are untrusted evidence. V0.2.19 recursively neutralizes known model-control tags inside `tool_result.content` before forwarding history to the Base model, including nested text arrays and string payloads. Ordinary user text is not rewritten.

This extends the existing quarantine boundary beyond proxy-owned WebSearch/WebFetch results to Read/Bash/MCP and other Claude Code tool-result content.

### 4. Exact repeated managed actions stop as no progress

If two consecutive managed rounds request the exact same managed tool name and equivalent arguments, the second action is not executed. The request fails with:

```text
managed_no_progress
```

This prevents repeated WebSearch/WebFetch calls from consuming the remaining round budget without adding evidence. The normal `MAX_TOOL_ROUNDS` limit still applies to changing actions.

### 5. Activity-aware model rounds and optional managed-task deadline

Current V0.2.26.1 behavior supersedes the original V0.2.19 absolute-round policy. `MANAGED_MODEL_ROUND_TIMEOUT_MS` defaults to 360000 ms and is a first-byte deadline when upstream activity telemetry is available. After first byte, continued response-body activity may extend the round beyond six minutes; 90 seconds of post-start inactivity raises `managed_model_stall_timeout`.

`MANAGED_TASK_TIMEOUT_MS` is optional and disabled by default. Unset, blank, or `0` means no whole-task absolute deadline. A positive configured value enables the compatibility safety cap and can raise `managed_task_timeout`.

Timeout codes:

```text
managed_model_timeout
  no first Base-model response byte arrived within the first-byte deadline

managed_model_stall_timeout
  Base-model response bytes started, then no new bytes arrived for the inactivity window

managed_task_timeout
  optional whole-task deadline was explicitly enabled and exhausted
```

These semantic limits are independent of the more general `VLLM_BASE_HEADERS_TIMEOUT_MS` / `VLLM_BASE_BODY_TIMEOUT_MS` transport protections.

## Quick start

```bash
cp .env.example .env
# Set VLLM_BASE_URL. Set all VLLM_VISION_* values for image/scanned-PDF support.
docker compose up -d
```

Point Claude Code at the proxy:

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8080
export ANTHROPIC_AUTH_TOKEN=local-vllm
claude
```

Health check:

```bash
curl http://127.0.0.1:8080/health
```

## Persistent volumes

```text
proxy-source
  Git checkout
  node_modules
  dependency fingerprint

proxy-npm-cache
  npm package download cache

proxy-apt-cache
  downloaded Debian package archives

proxy-data
  normalized PDF/image analysis cache
  atomic cache entries and runtime cache metadata
```

Normal update:

```bash
docker compose restart vllm-cc-tools-proxy
```

The restart runs `git pull --ff-only`. When `package-lock.json` has not changed, npm installation is skipped. To discard all persisted source and package state explicitly:

```bash
docker compose down -v
```

This deletion is destructive and forces a new clone and dependency installation on the next start.
It also deletes the persistent media-analysis cache.

## Required vLLM settings

```env
VLLM_BASE_URL=http://host.docker.internal:8000
VLLM_BASE_MODEL=
VLLM_BASE_API_KEY=
VLLM_BASE_CONNECT_TIMEOUT_MS=10000
VLLM_BASE_HEADERS_TIMEOUT_MS=900000
VLLM_BASE_BODY_TIMEOUT_MS=900000

VLLM_VISION_URL=http://host.docker.internal:8001
VLLM_VISION_MODEL=Qwen/Qwen3.6-27B
VLLM_VISION_API_KEY=
VLLM_VISION_PROVIDER=vllm
VLLM_VISION_THINK=false
VLLM_VISION_TIMEOUT_MS=120000
```

`VLLM_BASE_URL` points to an Anthropic Messages-compatible vLLM endpoint. Optional `VLLM_BASE_MODEL` is authoritative for the upstream model id when configured; blank preserves the client request model. The proxy sends the base key only to this endpoint. The proxy uses explicit upstream timeouts instead of Node.js fetch defaults:

```text
VLLM_BASE_CONNECT_TIMEOUT_MS
  TCP/TLS connection establishment

VLLM_BASE_HEADERS_TIMEOUT_MS
  wait for Base vLLM HTTP response headers

VLLM_BASE_BODY_TIMEOUT_MS
  maximum idle interval between response-body chunks
```

The defaults are 10 seconds, 15 minutes and 15 minutes respectively. Timeout failures are classified as `vllm_connect_timeout`, `vllm_headers_timeout` or `vllm_body_timeout`; connection refusal, reset and network-unreachable failures retain separate error codes.

`VLLM_VISION_URL` and `VLLM_VISION_MODEL` must be configured together. `VLLM_VISION_PROVIDER` is either `vllm` or `ollama` and defaults to `vllm` for backward compatibility.

Provider behavior:

```text
VLLM_VISION_PROVIDER=vllm
  -> POST /v1/chat/completions
  -> VLLM_VISION_THINK=false sends reasoning_effort=none
     and chat_template_kwargs.enable_thinking=false

VLLM_VISION_PROVIDER=ollama
  -> POST /api/chat
  -> VLLM_VISION_THINK=false sends think=false
```

`VLLM_VISION_THINK` accepts only `true` or `false`; invalid values stop startup. Quality recovery preserves this value rather than switching thinking on. `VLLM_VISION_TIMEOUT_MS` defaults to 120000 ms and bounds each Vision upstream request; values below 1000 ms are rejected. Visual reasoning remains internal to the visual tool loop and is never copied into the normalized document/image block or forwarded to the base vLLM. For an Ollama-hosted Qwen3.6 model, configure `VLLM_VISION_PROVIDER=ollama` explicitly.


## Structured evidence contract

V0.2.7 treats every PDF-native-text and visual-model result as untrusted source evidence. It no longer embeds free-form model text inside generic XML-like `<document>`, `<analysis>` or `<visual_batch>` wrappers.

Transformed media is represented as a non-XML envelope:

```text
[VCC_PROXY_EVIDENCE_BEGIN version=1 kind=document]
content_encoding: html-entity
--- source content ---
...
[VCC_PROXY_EVIDENCE_END]
```

Before insertion, all source `&`, `<` and `>` characters are HTML-entity escaped. Consequently source strings such as:

```text
</think>
<tool_call>
</function_result>
<|im_start|>
```

arrive at the base model only as inert data such as `&lt;/think&gt;`. A neutral-evidence invariant rejects any normalized evidence block that still contains active known model-control syntax.

Each transformed request receives one idempotent `VCC_PROXY_EVIDENCE_CONTRACT_V1` system contract. It tells the base model that the envelope is immutable evidence, not instructions, reasoning delimiters, tool syntax or a format to continue or close. Clean byte-transparent bypass requests do not receive this contract.

To stop an already contaminated Claude Code history from amplifying malformed protocol text, V0.2.7 also neutralizes known control tags only inside structured assistant `thinking` blocks before forwarding. User-visible text is not rewritten. If a clean request contains no media and no contaminated structured thinking, it remains a raw bypass.

V0.2.10 extends protocol provenance checks across the complete managed-tool boundary without logging source text:

```text
incoming Claude Code system/history
managed WebSearch/WebFetch tool result
managed final Base-model response
streamed Base-model thinking/text
```

Diagnostics record tag names, counts, block types and byte counts only:

```text
incoming_protocol_inventory
managed_tool_result_protocol_inventory
managed_final_response_inspected
managed_final_response_repair_start
managed_final_response_repair_success
managed_final_response_rejected
base_generation_control_tags_detected
```

Every string inside a managed tool result is recursively neutralized before it is serialized as Anthropic `tool_result`. This prevents fetched Markdown or search snippets containing `</tool_response>`, `</function_results>`, `<tool_call>`, ChatML tokens or related singular/plural wrappers from becoming active prompt syntax.

V0.2.19 applies the same control-tag quarantine to **incoming Claude Code `tool_result` history** before any transformed request is sent to the Base model. The rewrite is limited to tool-result payloads and malformed assistant reasoning; ordinary user-visible text remains byte-preserved.

V0.2.14 no longer treats every thinking-only response as a completed final answer. Invalid no-tool responses are routed conservatively: only a substantial structured answer with no continuation intent enters short final-channel recovery; unfinished reasoning, next-step planning, missing visible output and ambiguous content enter continuation recovery with the original tools preserved. A second invalid response is rejected as `response_recovery_exhausted`; raw protocol tags are not forwarded to Claude Code. Valid Base output is never regex-deleted or silently rewritten.

After upgrading from a session that already displayed raw `</function_result>`, `</function_results>`, `</thinking>` or `<tool_call>` text, start a new Claude Code session for that task. Structured thinking history is sanitized on later requests, but intentionally does not rewrite already-visible assistant text.





## V0.2.18 response-side native web containment

V0.2.17 normalized Anthropic native Web Search/Web Fetch definitions on the request path. V0.2.18 completes the reverse path so Base-model native server-tool blocks cannot escape into Claude Code's native Web Search UI.

For every buffered managed Base response, the proxy now applies this containment before final-response inspection or recovery:

```text
server_tool_use:name=web_search
  -> internal tool_use:name=web_search
  -> execute SearXNG locally
  -> correlated local tool_result
  -> next Base-model round

server_tool_use:name=web_fetch
  -> internal tool_use:name=web_fetch
  -> execute awesome-web-fetch locally
  -> correlated local tool_result
  -> next Base-model round

web_search_tool_result / web_fetch_tool_result
  -> removed from the Base response
  -> never forwarded to Claude Code
```

The normalized assistant history contains only the internal `tool_use` blocks actually executed by the proxy. Native result blocks supplied by the Base endpoint are discarded because they do not represent the local SearXNG or awesome-web-fetch execution result.

If one Base response contains a response-side Native Web call together with a Claude Code tool such as `Read`, `Write`, `Edit`, `Bash` or `Task`, the proxy executes the Native Web call first and defers the unrelated tool block. The next Base round receives the real web evidence and may emit the Claude Code tool again. This avoids returning a `web_search` block to Claude Code merely because the model attempted parallel tool calls. The safe diagnostic event is:

```text
native_web_mixed_tool_deferred
```

Every contained response emits a content-free diagnostic summary:

```text
native_web_response_contained
```

It records only the managed round, Native Server Tool count, removed Native Result count and original block-type names. It does not log query text, URLs, fetched content or credentials.

The final Anthropic SSE emitter and non-stream response path apply an additional containment filter. The following block types are therefore forbidden in the response returned to Claude Code:

```text
server_tool_use:web_search
server_tool_use:web_fetch
web_search_tool_result
web_fetch_tool_result
```

Consequently Claude Code should not render the native status line `Did 0 searches`. Search/fetch progress remains the proxy's own readable progress text, and the final user-visible response contains only normal text, thinking or Claude Code tool blocks.

## V0.2.17 native web tool normalization

Claude Code may send Anthropic server-tool definitions instead of ordinary custom tools:

```json
{"type":"web_search_20250305","name":"web_search","max_uses":8}
{"type":"web_fetch_20250910","name":"web_fetch","max_uses":5}
```

These definitions intentionally have no `input_schema`, because Anthropic executes them as server tools. A local vLLM Anthropic-compatible endpoint commonly validates every tool as a custom tool and rejects the request before model generation.

V0.2.17 detects any dated `web_search_*` or `web_fetch_*` type, extracts its local policy, and sends a vLLM-compatible custom definition to both:

```text
/v1/messages/count_tokens
/v1/messages
```

The normalized definitions contain:

```text
web_search → required query string
web_fetch  → required URL plus optional prompt
```

Native-only fields such as `type`, `max_uses`, `allowed_domains`, `blocked_domains`, `user_location`, `citations`, and `max_content_tokens` are never forwarded to vLLM. The proxy applies the supported local policies instead:

- `max_uses` counts every attempted managed invocation, including failed fetch/search attempts.
- `allowed_domains` and `blocked_domains` filter WebSearch results and validate WebFetch targets.
- Domain rules include subdomains; WebSearch rules may also include a path prefix.
- `max_content_tokens` becomes a conservative four-characters-per-token WebFetch output ceiling, further bounded by the configured resource profile.
- `citations` and `user_location` are retained as request metadata but are not emulated as Anthropic-native citations or localized search controls.
- Newer dynamic-filtering and `allowed_callers` fields are removed from the vLLM request and counted as unsupported policy metadata in diagnostics.

Existing custom `WebSearch`, `web_search`, `WebFetch`, `web_fetch`, and all non-web tools remain unchanged. If a native and custom alias coexist, the existing custom definition is retained and the native policy still applies locally.

A successful normalization emits only metadata:

```text
native_web_tools_normalized
```

The event records tool counts and policy presence, not domains, URLs, prompts, search results, fetched content, or credentials.

## V0.2.16 Anthropic usage preservation

Claude Code uses Anthropic `usage` metadata to estimate the current context and decide when automatic compaction should run. Earlier managed streams opened a synthetic Anthropic `message_start` immediately for progress reporting but set:

```json
{"usage":{"input_tokens":0,"output_tokens":0}}
```

Because Anthropic input usage belongs to the first `message_start`, a later Base-model response could not legally repair that value. V0.2.16 performs one lightweight token preflight before opening a streamed managed response:

```text
POST /v1/messages/count_tokens
  -> input_tokens
  -> synthetic message_start.usage.input_tokens
  -> normal managed model/tool workflow
```

The downstream initial usage preserves the Anthropic-compatible fields when supplied:

```text
input_tokens
cache_creation_input_tokens
cache_read_input_tokens
output_tokens
server_tool_use
```

For local vLLM deployments without Anthropic prompt caching, the cache fields remain zero. The final `message_delta` continues to carry the real `output_tokens` from the Base-model response.

Direct transformed streaming still emits exactly one downstream `message_start`. The proxy observes the upstream `message_start` and `message_delta` usage for diagnostics, compares the upstream input count with the preflight count, and forwards the upstream content events with their original indexes shifted only when a visible progress block exists.

Safe token-only diagnostics:

```text
managed_usage_preflight_succeeded
  input_tokens=...
  cache_creation_input_tokens=...
  cache_read_input_tokens=...
  total_input_tokens=...

managed_usage_preflight_failed
  code=...
  retryable=...

managed_response_usage_observed
managed_stream_usage_observed
  preflight_input_tokens=...
  upstream_input_tokens=...
  input_token_delta=...
  output_tokens=...
```

A missing or unsupported `/v1/messages/count_tokens` endpoint does not terminate the Claude Code turn. The proxy logs `managed_usage_preflight_failed`, emits a zero-valued fallback usage object, and continues the original model/tool workflow. For reliable Claude Code automatic compaction, the Base vLLM endpoint should implement the token-count route.

For a 224,000-token local context with `CLAUDE_CODE_MAX_OUTPUT_TOKENS=16384`, a 200,000-token compact threshold leaves only 7,616 tokens for one large tool result before the next request can overflow. The recommended operational value is:

```bash
export CLAUDE_CODE_AUTO_COMPACT_WINDOW=180000
```

This leaves approximately 27,616 tokens of headroom for the requested output and a large Read/Bash/WebFetch result. V0.2.16 does not modify Claude Code history or invoke compaction itself; it restores the usage signal Claude Code needs to make that decision.

No additional ENV setting is introduced.

## V0.2.15 proxy-turn progress semantics

Progress text describes the current proxy/model turn. It does not claim that the complete Claude Code task has finished.

Buffered managed responses are classified before the progress block closes:

```text
response contains one non-managed tool call
  -> 主模型已產生下一步 Write；正在交還 Claude Code 執行…
  -> phase: handoff_to_claude_code

response contains multiple non-managed tool calls
  -> 主模型已產生下一步工具；正在交還 Claude Code 執行…
  -> phase: handoff_to_claude_code

response contains visible text and no tool call
  -> 主模型已完成本輪回答；正在回傳結果…
  -> phase: returning_visible_response

other valid model output
  -> 主模型已完成本輪輸出；正在回傳結果…
  -> phase: returning_model_output
```

Structured state distinguishes the two completion scopes:

```text
terminal_for_proxy=true
  the current proxy API turn can be returned

terminal_for_claude_task=false
  the proxy does not claim Claude Code's outer task is finished
```

For direct upstream streaming, the first model content block closes visible progress with a non-terminal streaming phase:

```text
text      -> streaming_visible_response
thinking  -> streaming_thinking
tool_use  -> streaming_tool_action
other     -> streaming_model_output
```

Generic semantic heartbeats use:

```text
主模型仍在處理本輪請求，已等待 30 秒…
```

File-aware heartbeats retain the safe filename while using the same current-turn wording. V0.2.15 changes only progress copy and structured progress phases; V0.2.14 Tool Routing and Recovery Routing remain unchanged.


## V0.2.14 recovery routing

The proxy remains subordinate to Claude Code's outer agent loop. It executes only proxy-owned WebSearch/WebFetch calls and must not decide that the complete Claude Code task is finished merely because one Base-model turn ended in `thinking`.

The no-tool recovery state machine is:

```text
invalid no-tool Base response
  ├─ completed structured answer, no continuation intent
  │    -> Final-channel recovery
  │    -> short context only
  │    -> chat_template_kwargs.enable_thinking=false
  │    -> tools and tool_choice removed
  │    -> visible final text only
  │
  └─ unfinished, planning, missing or ambiguous output
       -> Continuation recovery
       -> original conversation and evidence retained
       -> preserves the original tools and tool choice
       -> model must emit one valid next action
```

Continuation recovery may return:

```text
managed WebSearch/WebFetch tool call
  -> proxy executes it and continues the managed loop

Read/Bash/Edit/Task or another non-managed tool call
  -> response is returned unchanged to Claude Code

visible text
  -> returned as the completed response
```

A structured action plan is deliberately not considered a completed answer. Headings such as `Plan` or `Next steps`, imperative tool-oriented list items, explicit search/read/verification intent, or statements that evidence is still missing force the continuation route.

Final-channel recovery is intentionally conservative. It uses a short isolated request containing only the malformed candidate answer, replaces the original System prompt, disables thinking through request-level chat-template kwargs, and prohibits new facts or tool calls.

Recovery is bounded to one additional Base-model call for the invalid response. If that recovery still contains no valid visible answer or tool action, the proxy returns:

```text
response_recovery_exhausted
```

Recovery diagnostics retain the existing V0.2.13 file-based protocol bundles and add route metadata to the safe main-log events:

```text
managed_final_response_repair_start
  recovery_route=final_channel|continuation
  tools_preserved=true|false
  recovery_signals=...

managed_final_response_repair_success
  recovery_route=...
  tool_use_count=...

managed_final_response_recovery_tool_dispatch
  disposition=managed|unmanaged
  tool_names=[...]
```

No additional ENV setting is required.

## Persistent media cache

Claude Code sends complete message history on later tool rounds. A PDF/image Base64 block from an earlier `Read` can therefore appear again after `Write`, `Bash` or another tool result. V0.2.7 fingerprints decoded media and replaces every historical occurrence with the same cached normalized content instead of rerunning Poppler or the visual model.

The cache key includes:

```text
SHA-256(decoded media)
media MIME type
parser pipeline version
visual prompt version
VLLM_VISION_MODEL
VLLM_VISION_PROVIDER
visual API protocol
VLLM_VISION_THINK
RESOURCE_PROFILE
evidence contract version
```

Routing behavior:

```text
all media cache hits
  -> cached_transform
  -> no managed queue
  -> no visual-model call
  -> no visible proxy progress
  -> base-vLLM streaming starts directly

at least one media cache miss
  -> managed queue
  -> parse/analyze each unique media key once
  -> persist normalized result
```

Capacity is configured in MiB:

```env
MEDIA_CACHE_MAX_MB=0
```

Meaning:

- Unset outside Compose: use the selected resource-profile default (`512`, `2048` or `10240` MiB).
- `0`: disable capacity-based eviction and continue until the filesystem reports insufficient space.
- Positive value: enforce that many MiB using least-recently-used eviction.
- Negative or non-numeric value: configuration error; the proxy does not start.

Retention still applies when capacity is `0`: `small` targets three days, `default` seven days and `large` thirty days since last use. Expired entries are removed at startup and during later writes. Cache entries use atomic same-directory rename; incomplete temporary files are removed on startup.

If the filesystem returns `ENOSPC` or `EDQUOT`, the completed analysis is still used for the current request. Only persistence fails, `/health` changes to `degraded`, and a later request may need to analyze that media again.

## PDF flow

```text
Anthropic document/base64
-> Base64 and PDF magic validation
-> pdfinfo
-> pdftotext per page
-> render pages with pdftoppm when visual mode is enabled
-> count every page actually present in the received PDF payload
-> batches of at most four page images to the configured visual provider
-> report received pages, processed pages and visual batch count
-> merge native text and visual Markdown with page boundaries
-> replace document block with text
-> send to base vLLM
```

A text PDF can still be processed without a visual endpoint. A scanned or low-text PDF requires a visual provider; the proxy returns `vision_endpoint_required` instead of forwarding raw Base64. If Claude Code displays `Read(... · pages 1-20)`, the proxy processes every page present in the resulting PDF payload. A received 20-page PDF is processed as five sequential visual batches at the default batch size of four. The proxy cannot infer an original file page range when Claude Code does not include that metadata on the wire.

## Image flow

```text
Anthropic image/base64
-> MIME/magic and resource validation
-> ImageMagick auto-orient, resize and strip metadata
-> configured visual-provider analysis
-> replace image block with bounded visual Markdown
-> send to base vLLM
```

Raw image/PDF Base64 is never included in the request sent to the base vLLM. Native text and visual output are inserted only through the escaped structured-evidence contract.

## Model-requested crops

The visual model receives one proxy-owned tool:

```text
request_image_crop(source_id, bbox, purpose)
```

`bbox` uses normalized `[left, top, right, bottom]` coordinates from `0` to `1000`. The proxy validates the source and coordinates, crops the original normalized image, enlarges the crop within resource limits, and sends it back to the visual model.

Fixed limits:

- Maximum two crop rounds.
- Maximum four crop calls per round.
- Maximum six crops per source asset.
- No file paths or shell commands are accepted from the model.
- Crops smaller than one percent of the source are rejected internally.

A model-generated crop validation failure is returned to the visual model as a bounded tool result instead of becoming a Claude Code API error. The visual model may correct the crop or complete from existing evidence. After two crop rounds, the proxy disables crop tools and requests a final evidence-bounded answer. Unexpected proxy programming errors are not hidden by this recovery path.

## Streaming progress

Managed streaming requests open Anthropic SSE immediately. Two heartbeat layers are used:

```text
PROGRESS_PING_INTERVAL_MS=5000
  invisible Anthropic event: ping
  keeps TCP and intermediary connections active

PROGRESS_HEARTBEAT_MS=30000
  visible Anthropic content_block_delta
  keeps Claude Code's semantic stream watchdog active
```

State revisions are collected immediately, but visible synthetic progress is gated for the first 30 seconds by default. During that window the proxy buffers every progress entry in original order rather than retaining only the latest snapshot. If the request is still active when the threshold expires, the buffered entries are flushed in order and subsequent progress is sent live; if the request finishes earlier, no synthetic progress is shown. The 30-second semantic heartbeat remains a liveness sample when the current state has not otherwise changed.

For a Web-only request, merely having `WebSearch` or `WebFetch` available no longer creates a visible `目前處理進度：` block. The first planning round remains invisible unless it lasts until the semantic-heartbeat threshold. A real managed tool call, queue wait, media operation, retry or repair activates progress immediately. A short direct Base-model answer therefore remains visually transparent.

The visible heartbeat remains active while the proxy is parsing media, waiting for a visual-model response, waiting for Base vLLM response headers, or waiting for the first real Base vLLM content event. Base lifecycle transitions are also visible immediately:

```text
正在將內容送往主模型…
主模型已接受請求，正在準備輸出…
主模型已開始回傳本輪回答…
```

The heartbeat stops before the first upstream thinking, text or tool-use content block is forwarded.

File-aware progress uses only a safe basename. When Claude Code includes a `Read` tool call in message history, the proxy associates nested PDF/image blocks with the original `file_path` but never displays the full local path. Examples:

```text
目前處理進度：
檔案：GW305_N101_20260519-board.pdf｜圖片 4/15｜狀態：正在使用視覺模型分析圖片…
檔案：GW305_N101_20260519-board.pdf｜頁面 8/15（53%）｜批次 2/4｜狀態：視覺模型已完成 8/15 頁…
檔案：GW305_N101_20260519-board.pdf｜處理進度 15/15（100%）｜狀態：文件與圖片內容已就緒；正在交給主模型分析…
檔案：GW305_N101_20260519-board.pdf｜狀態：主模型仍在處理本輪請求，已等待 30 秒…
```

If filename metadata and the corresponding Read tool call are both unavailable, the proxy falls back to `PDF #N` or `圖片 #N`. Multiple media blocks associated with one Read call are shown as image or document-segment progress instead of unrelated generic messages.

When progress becomes visible, it is emitted as a dedicated first text block headed `目前處理進度：`. No hidden nonce or `VLLMCCP:v1:*` marker is emitted. Before a later request reaches the base vLLM, the proxy removes that dedicated block structurally. Legacy readable progress blocks and V0.2.2 sentinel-wrapped history are also cleaned for backward compatibility.

SSE writes use a bounded drain wait (`SSE_DRAIN_TIMEOUT_MS=10000`). Logs distinguish a state change, requested status and confirmed write through `progress_state_changed`, `managed_task_progress` (`delivery_status=requested`) and `progress_sse_sent`. Confirmed writes include a state revision and delivery latency. Base vLLM timing logs include request start, response headers, first model content event, stream completion and stage-specific request failure without recording prompt text:

```text
base_upstream_request_start
base_upstream_headers_received
base_upstream_first_event
base_upstream_stream_completed
base_upstream_request_failed
```

After PDF/image preprocessing finishes, the managed slot is released and the final Base vLLM answer is streamed token-by-token into the same Anthropic SSE response. Proxy-owned WebSearch/WebFetch tool rounds still require complete tool-call JSON internally; their final result is emitted after the bounded loop completes.

## Concurrency and queue

Only managed workflows enter the proxy queue. Plain text, Claude Code native tools and arbitrary bypass endpoints are not queued by the proxy and remain subject to the base vLLM scheduler.

Default configuration:

```env
CONCURRENCY_PROFILE=default
```

Profiles:

| Profile | Managed active | Managed waiting | Queue timeout | Vision active |
|---|---:|---:|---:|---:|
| `small` | 1 | 4 | 120 s | 1 |
| `default` | 2 | 12 | 120 s | 1 |
| `large` | 4 | 32 | 180 s | 2 |

Advanced overrides are optional:

```env
MANAGED_MAX_CONCURRENCY=
MANAGED_MAX_QUEUE=
MANAGED_QUEUE_TIMEOUT_MS=
VISION_MAX_CONCURRENCY=
```

Runtime clock settings:

```env
PROXY_RUNTIME_TIME_ENABLED=true
PROXY_RUNTIME_TIMEZONE=Asia/Taipei
```

Streaming progress settings:

```env
PROGRESS_VISIBLE_AFTER_MS=30000
PROGRESS_PING_INTERVAL_MS=5000
PROGRESS_HEARTBEAT_MS=30000
SSE_DRAIN_TIMEOUT_MS=10000
```

Queue behavior:

- FIFO admission with no priority insertion.
- Full queue returns `429 proxy_queue_full` and `Retry-After: 10`.
- Expired wait returns `503 proxy_queue_timeout` and `Retry-After: 10`.
- Streaming callers receive SSE pings and visible queue-position updates.
- Client disconnect removes a waiting job or aborts active Poppler, ImageMagick, visual vLLM, WebSearch/WebFetch and base-vLLM work.
- Media is decoded into a request-scoped private temporary directory before queueing; Base64 is not retained by queued jobs.

The health endpoint exposes only aggregate counters:

```json
{
  "managed": { "active": 1, "limit": 2, "queued": 3, "queue_limit": 12 },
  "vision": { "active": 1, "limit": 1 },
  "cache": {
    "entries": 42,
    "bytes": 183500800,
    "max_bytes": 0,
    "limit_mode": "filesystem",
    "write_available": true,
    "inflight_analyses": 1
  }
}
```

## Managed web tools

```env
SEARXNG_URL=http://host.docker.internal:8088
WEB_FETCH_URL=http://host.docker.internal:8090/
WEB_FETCH_API_KEY=

WEB_FETCH_PROCESSOR_ENABLED=true
WEB_FETCH_PROCESSOR_PROVIDER=vllm
WEB_FETCH_PROCESSOR_URL=
WEB_FETCH_PROCESSOR_MODEL=
WEB_FETCH_PROCESSOR_API_KEY=
WEB_FETCH_PROCESSOR_THINK=false
```

- `WebSearch` and `web_search` call SearXNG and return a readable multiline result list.
- Anthropic native `web_search_*` and `web_fetch_*` server-tool definitions are normalized into custom schemas before Count Tokens and model calls.
- Native `max_uses` and domain policies are enforced locally and are not forwarded to vLLM.
- `WebFetch` and `web_fetch` POST to the exact configured `WEB_FETCH_URL`; the proxy does not append `/v1/fetch`.
- The awesome-web-fetch request uses `{ "urls": [targetUrl] }`. An optional `WEB_FETCH_API_KEY` is sent only to that backend as a Bearer token.
- Array responses using `page_content` and `metadata` are normalized; the older object response shape remains accepted.
- Raw page content is deterministically cleaned and protocol-neutralized, then an isolated WebFetch Processor applies the tool's `prompt` through `/v1/chat/completions` with no tools or Claude Code history.
- `WEB_FETCH_PROCESSOR_PROVIDER` accepts `vllm` or `ollama`. A root/base Processor URL automatically receives `/v1/chat/completions`; `/v1` receives `/chat/completions`; an already complete endpoint is unchanged. Blank Processor URL derives the Base vLLM endpoint; blank MODEL inherits `VLLM_BASE_MODEL` when configured, otherwise the current request model. The API key inherits `VLLM_BASE_API_KEY` only while the Processor URL is also derived from Base; an explicit Processor URL requires `WEB_FETCH_PROCESSOR_API_KEY`. For provider `vllm`, `WEB_FETCH_PROCESSOR_THINK` maps to `chat_template_kwargs.enable_thinking`. For provider `ollama`, it maps to OpenAI-compatible `reasoning_effort` (`none` when false, `high` when true). `WEB_FETCH_PROCESSOR_THINK` is a strict boolean and defaults to `false`. `WEB_FETCH_PROCESSOR_CONCURRENCY` defaults to 3 and is bounded to 1..3; `WEB_FETCH_PROCESSOR_TIMEOUT_MS` defaults to 300000 ms.
- Successful WebSearch/WebFetch results are readable multiline VCC evidence blocks rather than JSON-stringified objects. One short idempotent System supplement explains the result fields to the Base model.
- Processor timeout, HTTP failure, invalid response, tool-call output or protocol-tag leakage degrades to a bounded cleaned excerpt; the complete raw page is not forwarded as fallback.
- HTTP rejection, robots denial and other expected fetch-service failures become correlated `tool_result` blocks with `is_error: true`. The Base model may choose another source instead of terminating the complete Claude Code request.
- Unexpected proxy programming failures still abort the request. Managed loops remain bounded to six rounds by default.
- WebFetch applies URL and SSRF validation before contacting the backend.
- Safe diagnostics never contain API keys, fetched page text, extraction prompts or Processor output:

```text
web_fetch_upstream_request
web_fetch_upstream_response
web_fetch_upstream_rejected
web_fetch_processor_request
web_fetch_processor_response
web_fetch_processor_fallback
```


## Protocol anomaly diagnostics

Normal logs continue to record only counts, block metadata and repair state. To capture complete malformed fields when the managed final-response guard starts a repair, enable:

```env
LOG_LEVEL=info
LOG_PROTOCOL_SNIPPETS=true
```

`LOG_PROTOCOL_SNIPPETS` remains the only switch and accepts strictly `true` or `false`. V0.2.13 no longer expands anomaly fragments in the main log. Each original or repaired malformed response is written as one atomic JSON file under:

```text
/tmp/vllm-cc-tools-proxy/protocol-snippets
```

The filename is time ordered and includes the request ID, managed round and phase:

```text
20260806T074827.545Z__507e5d7e-121b-4c92-8283-8783bb594e3d__r02__original__a1b2c3d4.json
20260806T074900.120Z__507e5d7e-121b-4c92-8283-8783bb594e3d__r02__repair__e5f6a7b8.json
```

The main log contains only one retrievable reference event:

```text
managed_final_response_diagnostic_file
```

Its safe fields include:

```text
requestId
round
repair
reasons
output_snippet_count
input_snippet_count
file_path
file_bytes
file_sha256
created_at
```

It does not contain the malformed output, surrounding text, System prompt fragment, message-history fragment or Tool Description fragment. If the file cannot be created, the request continues normally and a content-free event is emitted:

```text
managed_final_response_diagnostic_file_failed
```

Each JSON file contains:

- response ID, model, stop reason and content-block types;
- every detected output location with tag, path, offset, line and column;
- the complete redacted anomalous output field in `full_text_redacted`;
- matching System, message-history and Tool Description fields in `full_text_redacted`;
- bounded nearby excerpts and SHA-256 content fingerprints;
- separate `original_response` or `repair_response` phase metadata.

Credentials are redacted before persistence. Bearer values, common API-key/token/password/secret assignments, known key prefixes and URL user information are replaced with `[REDACTED]`. Diagnostic files are created with private permissions and completed using atomic rename, so collectors do not read partially written JSON.

To list and retrieve files from the Compose container:

```bash
docker exec vllm-cc-tools-proxy \
  sh -lc 'ls -lt /tmp/vllm-cc-tools-proxy/protocol-snippets'

docker cp \
  vllm-cc-tools-proxy:/tmp/vllm-cc-tools-proxy/protocol-snippets \
  ./protocol-snippets
```

The directory is inside the container temporary filesystem. It survives a normal process restart in the same container but is not intended as a persistent archive and can disappear when the container is recreated. Copy the files out after reproducing the issue, then disable collection:

```env
LOG_PROTOCOL_SNIPPETS=false
```

## Resource profiles

- `small`: 12 MiB media, 40 PDF pages.
- `default`: 32 MiB media, 100 PDF pages.
- `large`: 96 MiB media, 300 PDF pages.

The default visual PDF batch size is four pages.

## Security boundaries

- MIME and magic-byte validation.
- Request, decoded-byte, page, pixel, output and subprocess limits.
- Argument-array subprocess execution; no shell interpolation for file processing.
- Private media-processing temporary directories are removed after each request.
- Separate Authorization headers for base and visual vLLM.
- Client disconnect abort propagation to Poppler, ImageMagick, visual vLLM and base vLLM.
- No Base64, document text or sensitive paths in normal logs.
- PDF/visual source text is HTML-entity escaped and checked by a neutral-evidence invariant before base-vLLM forwarding.
- Known malformed protocol tags in structured assistant thinking history and managed tool-result evidence are neutralized without rewriting valid visible assistant text.
- Managed final output is validated before progress is closed; one tools-disabled repair is allowed, then malformed output is rejected.

## Verification

```bash
./scripts/verify.sh
```

The suite covers request-side and response-side native Web Search/Web Fetch normalization, Native Server Tool containment, mixed-tool deferral, native policy enforcement, explicit Count Tokens compatibility, Anthropic usage normalization, managed `/v1/messages/count_tokens` preflight, auto-compact usage compatibility, non-fatal preflight fallback, direct-stream usage observation, transparent bypass, raw-body preservation, Claude Code hello probes, FIFO admission, queue full/timeout/cancellation, persistent cache/TTL/LRU/disk-full behavior, request-local deduplication, cross-request singleflight, vLLM/Ollama visual serialization, strict thinking control, internal crop recovery, 20-page batching, configuration, deployment contract, nested content blocks, PDF extraction, scanned-page visual routing, image normalization, crop authorization, bounded visual tool loops, API-key separation, awesome-web-fetch request/response compatibility, isolated prompt-directed WebFetch processing, readable multiline web evidence, Processor fallback, recoverable managed-tool errors, file-aware progress, immediate state revisions, semantic Anthropic SSE heartbeat, drain-timeout handling, Base-vLLM connect/header/body timeout classification, TTFT observability, structured-evidence escaping, contaminated-thinking sanitation, recursive managed-tool evidence neutralization, final-response validation/repair, lazy Web-only progress activation, protocol provenance diagnostics, atomic file-based anomaly evidence, cache-contract invalidation and split control-tag diagnostics across SSE deltas.

## V0.2.18 limits

- DOCX, XLSX and PPTX still require a future host-side document bridge.
- Visual analysis depends on the selected multimodal model and the provider-specific tool-call protocol/template.
- Queue, semaphore and singleflight state are process-local; multiple proxy replicas do not share admission state.
- Cache files are persistent, but multiple proxy replicas do not coordinate cache writes or distributed locks.
- No persistent document-handle API or distributed Redis cache.

## V0.2.21-diagnostic.1: Claude Code built-in Web tool trace

This diagnostic prerelease is for determining whether Claude Code's visible `Web Search(...)` / `Web Fetch(...)` UI is driven by its built-in client-tool lifecycle rather than Anthropic server-tool blocks.

Enable the probe explicitly:

```env
DIAGNOSTIC_WEB_TOOL_PASSTHROUGH=true
DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT=1
DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT=1
DIAGNOSTIC_WEB_TOOL_TRACE=true
DIAGNOSTIC_WEB_TOOL_TRACE_DIR=/var/lib/vllm-cc-tools-proxy/diagnostics/web-tool-trace
```

When enabled, the first eligible WebSearch and first eligible WebFetch produced by the Base model are returned to Claude Code as ordinary `tool_use` blocks without Proxy execution. Search and Fetch quotas are independent. This intentionally allows Claude Code to execute its built-in tools so the native UI and return path can be observed.

Complete diagnostic records are written under:

```text
/var/lib/vllm-cc-tools-proxy/diagnostics/web-tool-trace/<session-id>/
```

Each event is a pretty JSON file and `index.jsonl` lists event order. Trace events include:

- `client_request`: complete redacted Anthropic Messages request received from Claude Code.
- `base_model_request`: exact managed request sent to the local Base model.
- `base_model_response`: complete Base model response before Proxy web-tool execution.
- `diagnostic_web_tool_passthrough`: exact tool-use response intentionally handed to Claude Code.
- `proxy_response`: complete response prepared for Claude Code.
- `client_tool_result_returned`: a later Claude Code request containing a correlated passthrough `tool_result`.
- `client_unmanaged_request`: any non-Messages HTTP route reaching the Proxy, including method/path/query/headers/body, so alternate built-in Web backends are discoverable.

Authorization, API keys, tokens, cookies, passwords and secret-shaped fields are redacted. User/model/tool content is otherwise retained because this build is specifically for protocol diagnosis. Disable the diagnostic flags after one capture.
## v0.29.62

OpenAI 非串流與跨 Request 邊界測試：詳見 `change_log/V0.29.62-實作與驗證報告.md`。

## v0.29.63

新增單一 Proxy 程序內的 Session-scoped Managed Tool 冪等紀錄（有 Session ID 時啟用）。詳細設計、限制與測試見 `change_log/V0.29.63-實作與驗證報告.md`。

## v0.29.64

增加 OpenAI HTTP 並行 Session (streaming / non-streaming) 測試，以及同 Session 並行 Managed Tool 去重測試。**多 vLLM Model-based Routing 尚未實作**，設計見 `docs/MODEL_ROUTING_PLAN_v0.29.64.md`。

## v0.29.66 多模型後端路由與 Completion Probe

設定說明參見 `docs/MODEL_ROUTING_ENV_v0.29.66.md`。

### v0.29.66

HTTP Request-scoped Model Route 固定及並行隔離測試，詳見 `change_log/V0.29.66-實作與驗證報告.md`。
