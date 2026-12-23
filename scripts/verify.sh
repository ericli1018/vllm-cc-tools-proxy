#!/bin/sh
set -eu

node -e "const [major]=process.versions.node.split('.').map(Number); if(major<22) process.exit(1)"
npm test
npm run check

test ! -e deploy/bootstrap.sh
test -f package-lock.json
grep -Fq 'image: node:22-bookworm-slim' compose.yaml
grep -Fq 'git clone --depth 1 --branch main' compose.yaml
grep -Fq 'git -C "$$SOURCE_DIR" pull --ff-only origin main' compose.yaml
grep -Fq 'proxy-source:/workspace/vllm-cc-tools-proxy' compose.yaml
grep -Fq 'proxy-npm-cache:/root/.npm' compose.yaml
grep -Fq 'proxy-apt-cache:/var/cache/apt/archives' compose.yaml
grep -Fq 'proxy-data:/var/lib/vllm-cc-tools-proxy' compose.yaml
grep -Fq 'DEPENDENCY_FINGERPRINT' compose.yaml
grep -Fq 'npm ci --omit=dev --no-audit --no-fund' compose.yaml
grep -Fq 'node_modules/.dependency-fingerprint' compose.yaml
! grep -Eq 'bootstrap\.sh' compose.yaml
! grep -Eq '^  (document-parser|image-parser|ocr-service):' compose.yaml
for name in MODEL_RESPONSE_TIMEZONE VLLM_BASE_URL VLLM_BASE_MODEL VLLM_BASE_API_KEY VLLM_BASE_CONNECT_TIMEOUT_MS VLLM_BASE_HEADERS_TIMEOUT_MS VLLM_BASE_BODY_TIMEOUT_MS VLLM_VISION_URL VLLM_VISION_MODEL VLLM_VISION_API_KEY VLLM_VISION_PROVIDER VLLM_VISION_THINK VLLM_VISION_TIMEOUT_MS VISION_ORCHESTRATION_MODE WEB_FETCH_API_KEY WEB_FETCH_PROCESSOR_ENABLED WEB_FETCH_PROCESSOR_PROVIDER WEB_FETCH_PROCESSOR_URL WEB_FETCH_PROCESSOR_MODEL WEB_FETCH_PROCESSOR_API_KEY WEB_FETCH_PROCESSOR_THINK WEB_FETCH_PROCESSOR_CONCURRENCY WEB_FETCH_PROCESSOR_TIMEOUT_MS MODEL_RESPONSE_LANGUAGE LOG_PROTOCOL_SNIPPETS DIAGNOSTIC_WEB_TOOL_PASSTHROUGH DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT DIAGNOSTIC_WEB_TOOL_TRACE DIAGNOSTIC_WEB_TOOL_TRACE_DIR; do
  grep -q "^${name}=" .env.example
done
! grep -q '^CONCURRENCY_PROFILE=' .env.example
! grep -q '^MANAGED_MAX_CONCURRENCY=' .env.example
! grep -q '^MANAGED_MAX_QUEUE=' .env.example
! grep -q '^MANAGED_QUEUE_TIMEOUT_MS=' .env.example
! grep -Fq 'CONCURRENCY_PROFILE:' compose.yaml
! grep -Fq 'MANAGED_MAX_CONCURRENCY:' compose.yaml
! grep -Fq 'MANAGED_MAX_QUEUE:' compose.yaml
! grep -Fq 'MANAGED_QUEUE_TIMEOUT_MS:' compose.yaml
grep -Fq 'MANAGED_TASK_TIMEOUT_MS: ${MANAGED_TASK_TIMEOUT_MS:-}' compose.yaml
! grep -q '^MANAGED_TASK_TIMEOUT_MS=' .env.example
grep -Fq 'MANAGED_MODEL_ROUND_TIMEOUT_MS: ${MANAGED_MODEL_ROUND_TIMEOUT_MS:-360000}' compose.yaml
grep -q '^MANAGED_MODEL_ROUND_TIMEOUT_MS=360000$' .env.example
grep -Fq 'VISION_MAX_CONCURRENCY: ${VISION_MAX_CONCURRENCY:-}' compose.yaml
grep -Fq 'MEDIA_CACHE_MAX_MB: ${MEDIA_CACHE_MAX_MB:-0}' compose.yaml
grep -q '^MEDIA_CACHE_MAX_MB=0$' .env.example
grep -Fq "'/api/hello'" src/services/proxy-server.js
test -f src/cache/cache-key.js
test -f src/cache/media-cache.js
test -f src/media/analysis-registry.js
test -f src/visual/crop-errors.js
grep -Fq 'VLLM_VISION_PROVIDER: ${VLLM_VISION_PROVIDER:-vllm}' compose.yaml
grep -Fq 'VLLM_VISION_THINK: ${VLLM_VISION_THINK:-false}' compose.yaml
grep -Fq 'VLLM_VISION_TIMEOUT_MS: ${VLLM_VISION_TIMEOUT_MS:-120000}' compose.yaml
grep -q '^VLLM_VISION_PROVIDER=vllm$' .env.example
grep -q '^VLLM_VISION_THINK=false$' .env.example
grep -q '^VLLM_VISION_TIMEOUT_MS=120000$' .env.example
grep -q '^VISION_ORCHESTRATION_MODE=legacy$' .env.example
grep -Fq 'VISION_ORCHESTRATION_MODE: ${VISION_ORCHESTRATION_MODE:-legacy}' compose.yaml
grep -q '^PROGRESS_HEARTBEAT_MS=30000$' .env.example
grep -q '^SSE_DRAIN_TIMEOUT_MS=10000$' .env.example
grep -Fq 'PROGRESS_HEARTBEAT_MS: ${PROGRESS_HEARTBEAT_MS:-30000}' compose.yaml
grep -Fq 'SSE_DRAIN_TIMEOUT_MS: ${SSE_DRAIN_TIMEOUT_MS:-10000}' compose.yaml
grep -q '^VLLM_BASE_CONNECT_TIMEOUT_MS=10000$' .env.example
grep -q '^VLLM_BASE_HEADERS_TIMEOUT_MS=900000$' .env.example
grep -q '^VLLM_BASE_BODY_TIMEOUT_MS=900000$' .env.example
grep -Fq 'VLLM_BASE_CONNECT_TIMEOUT_MS: ${VLLM_BASE_CONNECT_TIMEOUT_MS:-10000}' compose.yaml
grep -Fq 'VLLM_BASE_HEADERS_TIMEOUT_MS: ${VLLM_BASE_HEADERS_TIMEOUT_MS:-900000}' compose.yaml
grep -Fq 'VLLM_BASE_BODY_TIMEOUT_MS: ${VLLM_BASE_BODY_TIMEOUT_MS:-900000}' compose.yaml
grep -Fq 'VLLM_BASE_MODEL: ${VLLM_BASE_MODEL:-}' compose.yaml
grep -q '^VLLM_BASE_MODEL=$' .env.example
grep -Fq 'WEB_FETCH_API_KEY: ${WEB_FETCH_API_KEY:-}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_ENABLED: ${WEB_FETCH_PROCESSOR_ENABLED:-true}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_PROVIDER: ${WEB_FETCH_PROCESSOR_PROVIDER:-vllm}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_URL: ${WEB_FETCH_PROCESSOR_URL:-}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_MODEL: ${WEB_FETCH_PROCESSOR_MODEL:-}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_API_KEY: ${WEB_FETCH_PROCESSOR_API_KEY:-}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_THINK: ${WEB_FETCH_PROCESSOR_THINK:-false}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_CONCURRENCY: ${WEB_FETCH_PROCESSOR_CONCURRENCY:-3}' compose.yaml
grep -Fq 'WEB_FETCH_PROCESSOR_TIMEOUT_MS: ${WEB_FETCH_PROCESSOR_TIMEOUT_MS:-300000}' compose.yaml
grep -Fq 'MODEL_RESPONSE_LANGUAGE: ${MODEL_RESPONSE_LANGUAGE:-en-US}' compose.yaml
grep -Fq 'MODEL_RESPONSE_TIMEZONE: ${MODEL_RESPONSE_TIMEZONE:-}' compose.yaml
grep -q '^MODEL_RESPONSE_LANGUAGE=en-US$' .env.example
grep -Fq 'LOG_PROTOCOL_SNIPPETS: ${LOG_PROTOCOL_SNIPPETS:-false}' compose.yaml
grep -Fq 'DIAGNOSTIC_WEB_TOOL_PASSTHROUGH: ${DIAGNOSTIC_WEB_TOOL_PASSTHROUGH:-false}' compose.yaml
grep -Fq 'DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT: ${DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT:-1}' compose.yaml
grep -Fq 'DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT: ${DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT:-1}' compose.yaml
grep -Fq 'DIAGNOSTIC_WEB_TOOL_TRACE: ${DIAGNOSTIC_WEB_TOOL_TRACE:-false}' compose.yaml
grep -Fq 'DIAGNOSTIC_WEB_TOOL_TRACE_DIR: ${DIAGNOSTIC_WEB_TOOL_TRACE_DIR:-/var/lib/vllm-cc-tools-proxy/diagnostics/web-tool-trace}' compose.yaml
grep -q '^DIAGNOSTIC_WEB_TOOL_PASSTHROUGH=false$' .env.example
grep -q '^DIAGNOSTIC_WEB_SEARCH_PASSTHROUGH_COUNT=1$' .env.example
grep -q '^DIAGNOSTIC_WEB_FETCH_PASSTHROUGH_COUNT=1$' .env.example
grep -q '^DIAGNOSTIC_WEB_TOOL_TRACE=false$' .env.example
grep -q '^DIAGNOSTIC_WEB_TOOL_TRACE_DIR=/var/lib/vllm-cc-tools-proxy/diagnostics/web-tool-trace$' .env.example
test -f src/proxy/web-tool-diagnostic.js
test -f src/proxy/web-tool-diagnostic-trace-store.js
grep -Fq 'diagnostic_web_tool_passthrough' src/proxy/managed-loop.js
grep -Fq 'client_unmanaged_request' src/services/proxy-server.js
grep -Fq 'client_tool_result_returned' src/services/proxy-server.js
grep -q '^WEB_FETCH_PROCESSOR_ENABLED=true$' .env.example
grep -q '^WEB_FETCH_PROCESSOR_PROVIDER=vllm$' .env.example
grep -q '^WEB_FETCH_PROCESSOR_THINK=false$' .env.example
grep -q '^WEB_FETCH_PROCESSOR_CONCURRENCY=3$' .env.example
grep -q '^WEB_FETCH_PROCESSOR_TIMEOUT_MS=300000$' .env.example
test -f src/proxy/media-progress.js
test -f src/services/base-upstream.js
grep -Fq 'base_upstream_first_event' src/services/proxy-server.js
grep -Fq 'progress_sse_sent' src/services/proxy-server.js
grep -Fq 'base_upstream_request_failed' src/services/proxy-server.js
grep -Fq 'web_fetch_upstream_rejected' src/proxy/web-tools.js

grep -Fq "export const PROGRESS_BLOCK_HEADER = '模型處理中';" src/proxy/progress.js
grep -Fq "export function describeFinalAnthropicProgress" src/proxy/anthropic-sse.js
grep -Fq "handoff_to_claude_code" src/proxy/anthropic-sse.js
grep -Fq "returning_visible_response" src/proxy/anthropic-sse.js
node - <<'NODE'
const fs = require('node:fs');
const source = fs.readFileSync('src/proxy/progress.js', 'utf8');
const runtime = source.slice(source.indexOf('export class ProgressStream'));
if (runtime.includes('VLLMCCP:v1:') || runtime.includes('INVISIBLE_SEPARATOR')) process.exit(1);
NODE
test "$(node -p "require('./package.json').version")" = '0.29.91'
test "$(node --input-type=module -e "import('./src/version.js').then((m) => process.stdout.write(m.VERSION))")" = '0.29.91'


test -f src/i18n/response-language.js
test -f src/proxy/response-language-policy.js
grep -Fq 'MODEL_RESPONSE_LANGUAGE=zh-TW' README.md
grep -Fq 'V0.2.23 response language localization' README.md
grep -Fq 'V0.2.23.1 response-language boundary hotfix' README.md
grep -Fq 'Respond in Traditional Chinese (zh-TW).' README.md
grep -Fq 'V0.2.23.2 native WebSearch forced-choice hotfix' README.md
grep -Fq 'forced_tool_choice' src/services/proxy-server.js
grep -Fq 'managed_forced_tool_choice_satisfied' src/proxy/managed-loop.js
test -f src/proxy/client-web-tool-lifecycle.js
grep -Fq 'parseClaudeCodeWebFetchProcessorChild' src/services/proxy-server.js
grep -Fq 'web_fetch_processor_child_completed' src/services/proxy-server.js
grep -Fq 'web_fetch_tool_result_enriched' src/services/proxy-server.js
grep -Fq 'passthroughManagedWebTools' src/proxy/managed-loop.js
grep -Fq 'claude_code_client_tool' src/services/proxy-server.js
test -f src/proxy/native-web-tools.js
grep -Fq 'normalizeNativeWebToolsRequest' src/services/proxy-server.js
grep -Fq 'native_web_tools_normalized' src/services/proxy-server.js
grep -Fq 'web_search_' src/proxy/native-web-tools.js
grep -Fq 'web_fetch_' src/proxy/native-web-tools.js
grep -Fq 'max_uses_exceeded' src/proxy/native-web-tools.js

grep -Fq 'normalizeNativeWebToolResponse' src/proxy/managed-loop.js
grep -Fq 'createServerToolStreamBridge' src/proxy/anthropic-sse.js
grep -Fq 'native_web_response_contained' src/proxy/managed-loop.js
grep -Fq 'server_web_mixed_tool_deferred' src/proxy/managed-loop.js
grep -Fq 'sanitizeCompletedServerWebHistory' src/proxy/managed-loop.js
grep -Fq 'web_search_requests' src/proxy/managed-loop.js
grep -Fq 'web_fetch_requests' src/proxy/managed-loop.js

test -f src/proxy/anthropic-usage.js
grep -Fq 'managed_usage_preflight_succeeded' src/services/proxy-server.js
grep -Fq 'managed_usage_preflight_failed' src/services/proxy-server.js
grep -Fq "'/v1/messages/count_tokens'" src/services/proxy-server.js
grep -Fq 'initialUsage' src/proxy/progress.js

test -f src/proxy/evidence-contract.js
test -f src/proxy/protocol-sanitizer.js
test -f src/proxy/managed-final.js
test -f src/proxy/web-result-contract.js
test -f src/services/web-fetch-processor.js
test -f src/proxy/protocol-diagnostics.js
test -f src/proxy/protocol-diagnostic-store.js
test -f src/version.js
grep -Fq 'VCC_PROXY_EVIDENCE_CONTRACT_V1' src/proxy/evidence-contract.js
grep -Fq "pipelineVersion: 'media-v8'" src/config.js
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
grep -Fq 'assertNeutralEvidence' src/proxy/evidence-contract.js
grep -Fq 'sanitizeProtocolHistory' src/services/proxy-server.js
grep -Fq 'incoming_protocol_inventory' src/services/proxy-server.js
grep -Fq 'managed_final_response_repair_start' src/proxy/managed-loop.js
grep -Fq 'managed_final_response_recovery_tool_dispatch' src/proxy/managed-loop.js
grep -Fq 'buildManagedContinuationRecoveryRequest' src/proxy/managed-final.js
grep -Fq 'buildManagedFinalChannelRecoveryRequest' src/proxy/managed-final.js
grep -Fq 'enable_thinking: false' src/proxy/managed-final.js
grep -Fq 'managed_final_response_diagnostic_file' src/proxy/managed-loop.js
grep -Fq 'managed_final_response_diagnostic_file_failed' src/proxy/managed-loop.js
! grep -Fq "onDiagnostic('managed_final_response_anomaly_snippet'" src/proxy/managed-loop.js
! grep -Fq "onDiagnostic('managed_final_response_input_protocol_snippet'" src/proxy/managed-loop.js
grep -Fq 'neutralizeProtocolValue' src/proxy/managed-loop.js
grep -Fq 'renderManagedToolResult' src/proxy/managed-loop.js
grep -Fq 'WEB_SOURCE_CONTENT_BEGIN' src/services/web-fetch-processor.js
grep -Fq 'chat_template_kwargs' src/services/web-fetch-processor.js
! grep -Eq "<document|<visual_asset|<analysis>|<visual_batch" src/proxy/media-adapters.js
! grep -Eq "<page|<native_text|<visual_batch" src/parsers/pdf.js

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  docker compose --env-file .env.example config >/dev/null
else
  echo 'Docker Compose unavailable; static Compose checks passed.'
fi


grep -Fq 'promoteManagedFinalAnswer' src/proxy/managed-final.js
grep -Fq 'managed_final_response_promoted' src/proxy/managed-loop.js
grep -Fq 'sanitizeProtocolToolDefinitions' src/proxy/protocol-sanitizer.js
grep -Fq 'protocol_tool_descriptions_sanitized' src/services/proxy-server.js


grep -Fq 'managed_model_first_byte_received' src/services/proxy-server.js
grep -Fq 'upstream_received_bytes' src/services/proxy-server.js
grep -Fq 'model_elapsed_ms' src/services/proxy-server.js
grep -Fq 'modelFirstByte' src/i18n/response-language.js
grep -Fq 'V0.2.25.2 first-byte progress hotfix' README.md

# V0.2.26 recursive Vision evidence release contract
grep -Fq 'V0.2.26 recursive Vision evidence pipeline' README.md
grep -Fq 'vision_upstream_request' README.md
grep -Fq 'media-v6' README.md
grep -Fq 'visual-v5' README.md

# V0.2.26.1 activity-aware timeout release contract
grep -Fq 'V0.2.26.1 activity-aware managed timeout hotfix' README.md
grep -Fq 'first-byte deadline' README.md
grep -Fq 'streaming inactivity' README.md
grep -Fq 'whole-task hard deadline is now **disabled by default**' README.md


# V0.2.26.2 / V0.2.26.3 historical language-prompt contracts are documented but retired from runtime
 grep -Fq 'V0.2.26.2 native-language visible-output contract' README.md
 grep -Fq 'V0.2.26.3 generation-adjacent language tail' README.md
 ! grep -Fq 'modelInstruction:' src/i18n/response-language.js
 ! grep -Fq 'modelTailInstruction:' src/i18n/response-language.js
 ! grep -Fq 'injectResponseLanguagePolicy(' src/services/proxy-server.js
 ! grep -Fq 'injectResponseLanguageTail(' src/services/proxy-server.js

# V0.2.26.4 Final Language Gate release contract
 grep -Fq 'V0.2.26.4 Final Language Gate' README.md
 grep -Fq 'Final Presentation Language' README.md
 grep -Fq 'External Processor' README.md
 grep -Fq 'isolated Base vLLM language repair' README.md
 grep -Fq 'original Laguna final response' README.md
 grep -Fq '0.2.26+hotfix.4' README.md
 grep -Fq 'applyFinalLanguageGate' src/services/proxy-server.js
 grep -Fq 'rewriteFinalSegmentsWithExternalProcessor' src/services/proxy-server.js
 grep -Fq 'buildBaseLanguageRepairRequest' src/services/proxy-server.js
 test -f src/proxy/final-language-gate.js
 test -f src/services/final-language-repair.js
 test -f change_log/V0.2.26.4-更新說明.md

# V0.2.26.5 Final Language Gate boundary hotfix contract
 grep -Fq 'V0.2.26.5 Final Language Gate boundary hotfix' README.md
 grep -Fq 'native_web_search' README.md
 grep -Fq 'bypass Final Language Gate' README.md
 grep -Fq 'zh-TW / zh-CN' README.md
 grep -Fq '0.2.26+hotfix.5' README.md
 grep -Fq 'if (!nativeWebSearchFastLane)' src/services/proxy-server.js
 grep -Fq 'variantDominates' src/proxy/final-language-gate.js
 test -f change_log/V0.2.26.5-更新說明.md
# V0.2.27 routed schematic PDF release contract
grep -Fq 'V0.2.27 routed schematic PDF pipeline' README.md
grep -Fq 'media-v7' README.md
grep -Fq 'visual-v6' README.md
grep -Fq 'evidence-v2' README.md
test -f src/visual/pdf-page-classifier.js
test -f src/visual/pdf-tiler.js
test -f src/visual/pdf-evidence-merger.js
test -f change_log/V0.2.27-更新說明.md
grep -Fq 'pdf_schematic_tile' src/parsers/pdf.js
grep -Fq 'registerRegion' src/visual/asset-registry.js

# V0.2.27.1 live PDF/media progress hotfix contract
grep -Fq 'V0.2.27.1 live PDF/media progress hotfix' README.md
grep -Fq 'sanitized bootstrap' README.md
grep -Fq 'exact cumulative `message_delta.usage`' README.md
test -f src/proxy/media-usage-bootstrap.js
test -f change_log/V0.2.27.1-更新說明.md
grep -Fq 'managed_usage_bootstrap_succeeded' src/services/proxy-server.js
grep -Fq 'media_usage_exact' src/services/proxy-server.js
grep -Fq 'pdf_schematic_tile_render' src/parsers/pdf.js
grep -Fq 'pdf_schematic_tile_analyze' src/parsers/pdf.js


# V0.2.27.2 native Read.pages focused PDF refinement contract
grep -Fq 'V0.2.27.2 native Read.pages focused PDF refinement' README.md
grep -Fq 'page-scoped cache' README.md
grep -Fiq 'no custom Claude Code tool' README.md
test -f src/proxy/pdf-page-scope.js
test -f change_log/V0.2.27.2-更新說明.md
grep -Fq 'scopeMediaCacheKey' src/cache/cache-key.js
grep -Fq 'mediaOccurrences' src/proxy/media-preflight.js
grep -Fq 'pageScope' src/proxy/media-progress.js
grep -Fq 'requested_pages' src/parsers/pdf.js
grep -Fq 'page_scope_mode' src/parsers/pdf.js


# V0.2.27.3 per-round continuation byte accounting hotfix contract
grep -Fq 'V0.2.27.3 per-round continuation byte accounting hotfix' README.md
grep -Fq 'round_received_bytes' README.md
test -f change_log/V0.2.27.3-更新說明.md
grep -Fq 'getCurrentRoundResponseBytes' src/services/proxy-server.js
grep -Fq 'round_received_bytes: receivedThisRound' src/services/proxy-server.js


# V0.2.28 IMAGE wire-contract observability release contract
grep -Fq 'V0.2.28 IMAGE wire-contract observability' README.md
test -f src/proxy/image-payload-observer.js
test -f change_log/V0.2.28-更新說明.md
grep -Fq 'image_payload_observed' src/services/proxy-server.js
grep -Fq 'image_payload_normalized' src/proxy/media-adapters.js
grep -Fq 'wire_dimensions' src/proxy/media-preflight.js
grep -Fq 'decodedBytes' src/proxy/media-preflight.js
grep -Fq 'media-v7' README.md
grep -Fq 'visual-v6' README.md
grep -Fq 'evidence-v2' README.md

# V0.2.28.1 historical GLM output-contract hardening documentation
grep -Fq 'V0.2.28.1 GLM output contract hardening' README.md
test -f change_log/V0.2.28.1-更新說明.md
grep -Fq 'language_not_compliant' src/proxy/final-language-gate.js
grep -Fq 'visual_reasoning_stripped' src/visual/vision-client.js

# V0.2.28.2 Vision empty-output contract hotfix
grep -Fq 'V0.2.28.2 Vision empty-output contract hotfix' README.md
test -f change_log/V0.2.28.2-更新說明.md
grep -Fq 'vision_output_observed' src/visual/vision-client.js
grep -Fq 'vision_empty_output_retry' src/visual/vision-client.js
grep -Fq "code: 'vision_empty_output'" src/visual/vision-client.js
! grep -Fq 'noThinkSystemPrompt' src/visual/vision-client.js
! grep -Fq 'noThinkSystemPrompt' src/services/final-language-repair.js
grep -Fq 'finalLanguageRepairFallbackBase' src/i18n/response-language.js
grep -Fq 'media-v7' README.md
grep -Fq 'visual-v8' README.md
grep -Fq 'evidence-v4' README.md

# V0.2.28.3 Vision evidence quality gate + adaptive thinking recovery
grep -Fq 'V0.2.28.3 Vision Evidence Quality Gate' README.md
test -f change_log/V0.2.28.3-更新說明.md
grep -Fq 'vision_output_quality' src/visual/vision-client.js
grep -Fq 'vision_quality_retry' src/visual/vision-client.js
grep -Fq "code: 'vision_output_invalid'" src/visual/vision-client.js
grep -Fq 'visual-v9' README.md
grep -Fq 'evidence-v5' README.md



# V0.2.28.8 cache-aware context token accounting
grep -Fq 'V0.2.28.8 cache-aware context token accounting' README.md
test -f change_log/V0.2.28.8-更新說明.md
grep -Fq 'hasInputUsage' src/proxy/progress.js
! grep -Fq 'Math.max(current.input_tokens' src/proxy/progress.js
grep -Fq 'replaces preflight total with cache-split input usage atomically' test/progress.test.js
grep -Fq 'does not double-count vLLM cache-split usage after preflight total' test/progress.test.js

# V0.2.28.7 compact main-model phase progress
grep -Fq 'V0.2.28.7 compact main-model phase progress' README.md
test -f change_log/V0.2.28.7-更新說明.md
grep -Fq 'onStreamPhase' src/proxy/anthropic-sse-collector.js
grep -Fq 'managed_model_stream_phase_changed' src/services/proxy-server.js
grep -Fq "'modelHeartbeat'" test/response-language.test.js
grep -Fq "modelRoundProgress.phase = 'waiting'" src/services/proxy-server.js
! grep -Eq '^CONTINUATION_[A-Z0-9_]+=' .env.example
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js

# V0.2.28.6 Final Language direct-segment repair
grep -Fq 'V0.2.28.6 Final Language direct-segment repair' README.md
test -f change_log/V0.2.28.6-更新說明.md
grep -Fq 'extractLanguageRepairSegmentFromAnthropic' src/services/final-language-repair.js
grep -Fq 'segment_index' src/services/final-language-repair.js
grep -Fq 'segment_count' src/services/final-language-repair.js
! grep -Fq '<<<VCC_LANG_SEGMENT_' src/services/final-language-repair.js
! grep -Fq 'parseLanguageRepairSegments' src/services/final-language-repair.js
! grep -Fq 'encodeLanguageRepairSegments' src/services/final-language-repair.js
! grep -Eq '^CONTINUATION_[A-Z0-9_]+=' .env.example
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.2.28.5 recovery-only managed continuation state compression
grep -Fq 'V0.2.28.5 managed continuation state compression' README.md
test -f change_log/V0.2.28.5-更新說明.md
test -f src/proxy/continuation-state.js
test -f src/services/continuation-state-compressor.js
grep -Fq 'prepareContinuationState' src/proxy/managed-loop.js
grep -Fq 'compressContinuationWindow' src/services/proxy-server.js
grep -Fq 'WEB_FETCH_PROCESSOR_' README.md
grep -Fq 'managed_continuation_state_preserved' src/proxy/continuation-state.js
grep -Fq 'managed_continuation_compression_failed' src/proxy/continuation-state.js
grep -Fq 'CONTINUATION_WINDOW_CHARS = 24_000' src/proxy/continuation-state.js
grep -Fq 'CONTINUATION_OVERLAP_CHARS = 4_000' src/proxy/continuation-state.js
! grep -Eq '^CONTINUATION_[A-Z0-9_]+=' .env.example
! grep -Eq 'CONTINUATION_[A-Z0-9_]+:' compose.yaml
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.2.28.4 schematic tile isolation + Vision transport diagnostics
grep -Fq 'V0.2.28.4 PDF schematic tile isolation' README.md
test -f change_log/V0.2.28.4-更新說明.md
grep -Fq 'pdf_schematic_tile_failed' src/parsers/pdf.js
grep -Fq 'transport_code' src/lib/media.js
grep -Fq 'UND_ERR_HEADERS_TIMEOUT' src/lib/media.js
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
grep -Fq 'visual-v10' README.md
grep -Fq 'evidence-v6' README.md

# V0.2.28.9 Claude Code Context Compact routing guard
test -f src/proxy/context-compact-detector.js
test -f test/context-compact-detector.test.js
grep -Fq 'context_compact_request_detected' src/services/proxy-server.js
grep -Fq 'context_compact_bypass' src/services/proxy-server.js
grep -Fq 'prepareClaudeCodeCompactRequest' src/services/proxy-server.js
grep -Fq 'V0.2.28.9 Context Compact routing guard' README.md
test -f change_log/V0.2.28.9-更新說明.md

# V0.2.28.10 external Context Compact model
 test -f src/services/context-compact-client.js
 test -f test/context-compact-client.test.js
 test -f change_log/V0.2.28.10-更新說明.md
 grep -Fq 'V0.2.28.10 external Context Compact model' README.md
 grep -q '^CONTEXT_COMPACT_PROVIDER=ollama$' .env.example
 grep -q '^CONTEXT_COMPACT_URL=http://host.docker.internal:11434$' .env.example
 grep -q '^CONTEXT_COMPACT_MODEL=qwen3.6:27b-q4_K_M-cc$' .env.example
 grep -q '^CONTEXT_COMPACT_API_KEY=$' .env.example
 grep -q '^CONTEXT_COMPACT_THINK=false$' .env.example
 grep -Fq 'CONTEXT_COMPACT_PROVIDER: ${CONTEXT_COMPACT_PROVIDER:-vllm}' compose.yaml
 grep -Fq 'CONTEXT_COMPACT_URL: ${CONTEXT_COMPACT_URL:-}' compose.yaml
 grep -Fq 'CONTEXT_COMPACT_MODEL: ${CONTEXT_COMPACT_MODEL:-}' compose.yaml
 grep -Fq 'CONTEXT_COMPACT_API_KEY: ${CONTEXT_COMPACT_API_KEY:-}' compose.yaml
 grep -Fq 'CONTEXT_COMPACT_THINK: ${CONTEXT_COMPACT_THINK:-false}' compose.yaml
 grep -Fq "provider === 'ollama'" src/services/context-compact-client.js
 grep -Fq 'think: Boolean(think)' src/services/context-compact-client.js
 grep -Fq 'enable_thinking: Boolean(think)' src/services/context-compact-client.js
 grep -Fq 'context_compact_backend_fallback' src/services/proxy-server.js
 grep -Fq 'context_compact_external' src/services/proxy-server.js
 grep -Fq 'backend_prompt_tokens' src/services/context-compact-client.js


# V0.2.28.11 independent Base connections + explicit-busy retry
test -f src/services/base-busy-retry.js
test -f test/base-busy-retry.test.js
test -f test/vllm-busy-retry.test.js
test -f change_log/V0.2.28.11-更新說明.md
grep -Fq 'V0.2.28.11 independent Base connections' README.md
grep -Fq 'base_upstream_busy_${event}' src/services/proxy-server.js
grep -Fq "event === 'wait'" src/services/proxy-server.js
grep -Fq "event === 'accepted'" src/services/proxy-server.js
! test -e src/concurrency/managed-queue.js
! grep -Fq 'acquireManaged' src/services/proxy-server.js
! grep -Fq 'acquireLargeContext' src/services/proxy-server.js
! grep -Fq 'proxy_queue_timeout' src/services/proxy-server.js
! grep -Fq 'proxy_queue_full' src/services/proxy-server.js





# V0.29.0 progressive document read + persistent source cache
test -f change_log/V0.29.0-更新說明.md
grep -Fq 'V0.29.0 Progressive Document Read + Persistent Source Cache' README.md
test -f src/cache/document-source-cache.js
grep -Fq 'scopePdfDocumentCacheKey' src/cache/cache-key.js
grep -Fq 'documentMapPageThreshold' src/parsers/pdf.js
grep -Fq 'kind=document_map' src/proxy/evidence-contract.js
grep -Fq 'Read.pages' src/proxy/evidence-contract.js
grep -Fq 'DocumentSourceCache' src/services/proxy-server.js
grep -Fq 'media-v8' src/config.js
grep -Fq 'evidence-v14' src/config.js
grep -Fq 'V0.29.0 Read.pages reuses the persistent original PDF source cache' test/proxy-server.test.js
grep -Fq 'V0.29.0 unscoped large PDF returns a bounded document map' test/pdf-parser.test.js



# V0.29.3 Recursive Vision Zoom & Overlapping Tiles
test -f change_log/V0.29.3-更新說明.md
grep -Fq 'V0.29.3 Recursive Vision Zoom & Overlapping Tiles' README.md
grep -Fq 'VISUAL_STATUS: NEEDS_ZOOM' src/visual/vision-client.js
grep -Fq "allowNeedsZoomFallback = false" src/visual/vision-client.js
grep -Fq "marginRatio: 0.12" src/visual/vision-client.js
grep -Fq "maxDepth = 2" src/visual/asset-registry.js
grep -Fq "phase: 'vision_needs_zoom'" src/visual/vision-client.js
grep -Fq "phase: 'pdf_zoom_tile'" src/parsers/pdf.js
grep -Fq "phase: 'pdf_zoom_tile_analyze'" src/parsers/pdf.js
grep -Fq "overlap: 0.15" src/parsers/pdf.js
grep -Fq "overlap: 0.20" src/parsers/pdf.js
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
grep -Fq 'V0.29.3 returns actionable NEEDS_ZOOM' test/vision-client.test.js
grep -Fq 'V0.29.3 DIAGRAM NEEDS_ZOOM falls back' test/pdf-parser.test.js
grep -Fq 'README documents V0.29.3 Recursive Vision Zoom' test/deployment.test.js

# V0.29.2 Vision Output Contract
test -f change_log/V0.29.2-更新說明.md
grep -Fq 'V0.29.2 Vision Output Contract' README.md
grep -Fq 'VISUAL_STATUS: CONTENT' src/visual/vision-client.js
grep -Fq 'VISUAL_STATUS: BLANK' src/visual/vision-client.js
grep -Fq 'VISUAL_STATUS: UNREADABLE' src/visual/vision-client.js
grep -Fq 'VISUAL_EVIDENCE:' src/visual/vision-client.js
! grep -Fq "reasons.push('too_short')" src/visual/vision-client.js
grep -Fq "outputContract: 'raw'" src/visual/pdf-page-classifier.js
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
grep -Fq 'V0.29.2 accepts explicit BLANK Vision status' test/vision-client.test.js
grep -Fq 'V0.29.2 retries a final Vision response that omits VISUAL_STATUS' test/vision-client.test.js
grep -Fq 'README documents V0.29.2 Vision Output Contract' test/deployment.test.js

# V0.29.1 Vision Recovery Safety
test -f change_log/V0.29.1-更新說明.md
grep -Fq 'V0.29.1 Vision Recovery Safety' README.md
grep -Fq 'VLLM_VISION_TIMEOUT_MS=120000' README.md
grep -Fq "code: 'vision_service_timeout'" src/visual/vision-client.js
grep -Fq "phase: 'vision_quality_retry'" src/visual/vision-client.js
grep -Fq "phase: 'image_vision_unavailable'" src/proxy/media-adapters.js
grep -Fq 'evidence_available: false' src/proxy/evidence-contract.js
grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
grep -Fq 'V0.29.1 one recoverable image failure does not stop later images' test/media-adapters.test.js
grep -Fq 'V0.29.1 Vision timeout uses explicit deadline' test/vision-client.test.js

# V0.2.28.20 large payload + media safety
test -f change_log/V0.2.28.20-更新說明.md
grep -Fq 'V0.2.28.20 Large Payload & Media Safety' README.md
test -f src/lib/structure-guard.js
! grep -Fq 'BASE64_PATTERN' src/lib/media.js
grep -Fq 'hasValidBase64AlphabetAndPadding' src/lib/media.js
grep -Fq 'estimateDecodedBytes(data)' src/lib/media.js
grep -Fq 'MAX_REQUEST_STRUCTURE_DEPTH = 128' src/lib/structure-guard.js
grep -Fq '[OMITTED_BASE64]' src/proxy/web-tool-diagnostic-trace-store.js
grep -Fq 'base64_sha256' src/proxy/web-tool-diagnostic-trace-store.js
grep -Fq 'Normalized image exceeds the configured byte limit.' src/parsers/image.js
grep -Fq 'request_stage' src/services/proxy-server.js
grep -Fq 'error_stack' src/services/proxy-server.js
grep -Fq 'V0.2.28.20 large PDF Read request is fileized' test/proxy-server.test.js

# V0.2.28.19 unified round-scoped telemetry + Proxy-global status counters
test -f change_log/V0.2.28.19-更新說明.md
grep -Fq 'V0.2.28.19 Unified Round-Scoped Telemetry' README.md
grep -Fq 'beginModelRound' src/proxy/runtime-telemetry.js
grep -Fq 'endModelRound' src/proxy/runtime-telemetry.js
grep -Fq 'snapshotRequest' src/proxy/runtime-telemetry.js
grep -Fq '▦ ${Math.max' src/i18n/response-language.js
grep -Fq 'proxySessions: proxySnapshot.sessions' src/services/proxy-server.js
grep -Fq 'proxy: {' src/services/proxy-server.js
grep -Fq 'runtimeTelemetry.beginModelRound' src/services/proxy-server.js
grep -Fq 'runtimeTelemetry.endModelRound' src/services/proxy-server.js
grep -Fq "Math.floor((Number(elapsedMs) || 0) / 1000)" src/i18n/response-language.js

# V0.2.28.18 strict Final Language Repair + round semantic-byte completion
test -f change_log/V0.2.28.18-更新說明.md
grep -Fq 'V0.2.28.18 Strict Final Language Repair' README.md
grep -Fq 'final_language_repair_echo_detected' src/proxy/final-language-gate.js
grep -Fq 'final_language_repair_retry' src/proxy/final-language-gate.js
grep -Fq '<TRANSLATE_SOURCE>' src/services/final-language-repair.js
grep -Fq 'completedModelOutputBytes' src/services/proxy-server.js
test "$(node -p "require('./package-lock.json').version")" = '0.29.91'

# V0.2.28.17 semantic model output telemetry
 test -f change_log/V0.2.28.17-更新說明.md
 grep -Fq 'V0.2.28.17 Semantic Model Output Telemetry' README.md
 grep -Fq 'onSemanticDelta' src/proxy/anthropic-sse-collector.js
 grep -Fq 'observeModelDelta' src/proxy/runtime-telemetry.js
 grep -Fq 'wire_received_bytes' src/services/proxy-server.js
 grep -Fq 'model_output_bytes' src/services/proxy-server.js
 grep -Fq 'semantic model delta' test/anthropic-sse-collector.test.js

# V0.2.28.16 Claude Code native statusLine + append-only SSE liveness
test -f change_log/V0.2.28.16-更新說明.md
test -f scripts/cc-tool-proxy-statusline.js
test -f test/runtime-telemetry.test.js
test -f test/statusline-client.test.js
grep -Fq 'V0.2.28.16 Claude Code Native StatusLine + SSE Liveness' README.md
grep -Fq '/cc-tool-proxy/status/' src/services/proxy-server.js
grep -Fq 'formatRuntimeStatusLine' src/i18n/response-language.js
grep -Fq 'snapshotSession' src/proxy/runtime-telemetry.js
grep -Fq 'PROGRESS_HEARTBEAT_MS' README.md
grep -Fq 'refreshInterval' README.md
! grep -Fq '\r${message}${padding}' src/proxy/progress.js

# V0.2.28.14 multilingual runtime progress telemetry
test -f change_log/V0.2.28.14-更新說明.md
grep -Fq 'V0.2.28.14 Multilingual Runtime Progress Telemetry' README.md
grep -Fq 'formatByteRate' src/i18n/response-language.js
grep -Fq 'recentBytesPerSecond' src/services/proxy-server.js
grep -Fq 'stalled' src/services/proxy-server.js
# V0.29.70: legacy headers are recognition-only; visible progress uses the timeline.
grep -Fq 'allProgressBlockHeaders()' src/proxy/progress.js
! grep -Fq 'this.progressHeader' src/proxy/progress.js
! grep -Fq 'progressBlockHeader(this.locale, { receivedBytes:' src/proxy/progress.js

# V0.2.28.13 original-vs-repaired language-shift validation
test -f change_log/V0.2.28.13-更新說明.md
grep -Fq 'LANGUAGE_SHIFT_MIN_TARGET_GAIN = 12' src/proxy/final-language-gate.js
grep -Fq 'LANGUAGE_SHIFT_MIN_SOURCE_REDUCTION_RATIO = 0.30' src/proxy/final-language-gate.js
grep -Fq 'accept_by_language_shift' src/proxy/final-language-gate.js
grep -Fq 'final_language_repair_validation' src/proxy/final-language-gate.js
grep -Fq 'V0.2.28.13 Original-vs-Repaired Language Shift Validation' README.md

# V0.2.28.12 technical-prose language classification + dedicated Language Processor + session banner
test -f src/proxy/runtime-telemetry.js
test -f change_log/V0.2.28.12-更新說明.md
grep -Fq 'LANG_PROCESSOR_ENABLED=false' .env.example
grep -Fq 'LANG_PROCESSOR_PROVIDER: ${LANG_PROCESSOR_PROVIDER:-vllm}' compose.yaml
grep -Fq 'LANG_PROCESSOR_URL: ${LANG_PROCESSOR_URL:-}' compose.yaml
grep -Fq 'LANG_PROCESSOR_MODEL: ${LANG_PROCESSOR_MODEL:-}' compose.yaml
grep -Fq 'LANG_PROCESSOR_API_KEY: ${LANG_PROCESSOR_API_KEY:-}' compose.yaml
grep -Fq 'LANG_PROCESSOR_THINK: ${LANG_PROCESSOR_THINK:-false}' compose.yaml
grep -Fq 'V0.2.28.12 Technical-Prose Language Classification' README.md
grep -Fq 'CC TOOL PROXY' src/proxy/runtime-telemetry.js
grep -Fq 'showStartupBanner' src/proxy/progress.js
grep -Fq 'languageProcessorAvailable' src/services/proxy-server.js


# V0.29.5 Visual Detail Contract
 test -f change_log/V0.29.5-更新說明.md
 grep -Fq 'V0.29.5 Visual Detail Contract' README.md
 grep -Fq 'VISUAL_DETAIL: SUFFICIENT' src/visual/vision-client.js
 grep -Fq 'VISUAL_DETAIL: NEEDS_ZOOM' src/visual/vision-client.js
 grep -Fq "'visual_detail_missing'" src/visual/vision-client.js
 grep -Fq "visual_detail: quality.visualDetail" src/visual/vision-client.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq "visualPromptVersion: config.cache?.visualPromptVersion || 'visual-v18'" src/proxy/media-adapters.js
 grep -Fq "evidenceContractVersion: config.cache?.evidenceContractVersion || 'evidence-v14'" src/proxy/media-adapters.js
 grep -Fq 'V0.29.5 CONTENT with SUFFICIENT detail' test/vision-client.test.js
 grep -Fq 'V0.29.5 CONTENT with NEEDS_ZOOM detail' test/vision-client.test.js
 grep -Fq 'V0.29.5 CONTENT missing VISUAL_DETAIL' test/vision-client.test.js
 grep -Fq 'V0.29.5 CONTENT plus NEEDS_ZOOM detail' test/media-adapters.test.js
 grep -Fq 'README documents V0.29.5 two-dimensional Visual Detail contract' test/deployment.test.js

# V0.29.4 Generic Zoom Fallback & Vision Contract Repair
 test -f change_log/V0.29.4-更新說明.md
 grep -Fq 'V0.29.4 Generic Zoom Fallback & Vision Contract Repair' README.md
 grep -Fq 'analyzeGenericZoomFallback' src/visual/generic-zoom.js
 grep -Fq 'allowNeedsZoomFallback: true' src/proxy/media-adapters.js
 grep -Fq "overlap: 0.15" src/proxy/media-adapters.js
 grep -Fq 'vision_contract_repaired' src/visual/vision-client.js
 grep -Fq "originTool" src/proxy/media-progress.js
 grep -Fq "sourceKind" src/proxy/media-progress.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq 'V0.29.5 CONTENT plus NEEDS_ZOOM detail' test/media-adapters.test.js
 grep -Fq 'V0.29.4 locally repairs CONTENT evidence marker' test/vision-client.test.js
 grep -Fq 'V0.29.4 localizes generic image zoom-tile progress phases' test/response-language.test.js

# V0.29.6 Generic Zoom Terminal Convergence
 test -f change_log/V0.29.6-更新說明.md
 grep -Fq 'V0.29.6 Generic Zoom Terminal Convergence' README.md
 grep -Fq 'terminal_status: resolved | partial | unreadable' README.md
 grep -Fq 'media_cache_skip' README.md
 grep -Fq 'control_tag_leak' README.md
 grep -Fq "allowNeedsZoomFallback: false" src/proxy/media-adapters.js
 grep -Fq "timeoutMs: Math.min(config.vllmVisionTimeoutMs ?? 120000, 30000)" src/proxy/media-adapters.js
 grep -Fq "onCacheEvent('media_cache_skip'" src/proxy/media-adapters.js
 grep -Fq "onDiagnostic('vision_zoom_summary'" src/proxy/media-adapters.js
 grep -Fq "reasons: ['control_tag_leak']" src/visual/vision-client.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq 'V0.29.6 unresolved generic zoom evidence' test/media-adapters.test.js
 grep -Fq 'V0.29.6 recoverable zoom tile timeout' test/media-adapters.test.js
 grep -Fq 'V0.29.6 persistent literal Vision control tags' test/vision-client.test.js

# V0.29.7 Failure-Aware Vision Recovery
 test -f change_log/V0.29.7-更新說明.md
 grep -Fq 'V0.29.7 Failure-Aware Vision Recovery' README.md
 grep -Fq 'MAX_VISION_RECOVERY_RETRIES = 3' src/visual/vision-client.js
 grep -Fq 'focused_recovery' src/visual/vision-client.js
 grep -Fq 'structured_extraction' src/visual/vision-client.js
 grep -Fq 'last_chance_salvage' src/visual/vision-client.js
 grep -Fq 'VISUAL_COMPLETENESS: COMPLETE | PARTIAL' src/visual/vision-client.js
 grep -Fq "recoveryContext: 'zoom_tile'" src/proxy/media-adapters.js
 grep -Fq "recoveryContext: 'zoom_tile'" src/parsers/pdf.js
 grep -Fq 'partial_count' src/proxy/media-adapters.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq 'V0.29.7 timeout recovery uses three distinct overlays' test/vision-client.test.js
 grep -Fq 'V0.29.7 one PARTIAL recovered zoom tile' test/media-adapters.test.js
 grep -Fq 'README documents V0.29.7 failure-aware Vision recovery' test/deployment.test.js


# V0.29.8 Visual Crop Terminal Recovery
 test -f change_log/V0.29.8-更新說明.md
 test -f change_log/V0.29.8-實作與驗證報告.md
 grep -Fq 'V0.29.8 Visual Crop Terminal Recovery' README.md
 grep -Fq "'visual_crop_depth_limit'" src/visual/crop-errors.js
 grep -Fq "vision_crop_budget_exhausted" src/visual/vision-client.js
 grep -Fq "recoveryContext === 'zoom_tile' ? Math.min(maxCropRounds, 1) : maxCropRounds" src/visual/vision-client.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq 'V0.29.8 crop depth exhaustion becomes non-fatal recovery' test/vision-client.test.js
 grep -Fq 'V0.29.8 zoom tile allows one precise crop round' test/vision-client.test.js
 grep -Fq 'V0.29.8 stubborn zoom tile crop request after budget exhaustion' test/vision-client.test.js
 grep -Fq 'README documents V0.29.8 visual crop terminal recovery' test/deployment.test.js


# V0.29.9 Historical Media Continuation Dedup
 test -f change_log/V0.29.9-更新說明.md
 test -f change_log/V0.29.9-實作與驗證報告.md
 test -f src/cache/media-continuation-cache.js
 grep -Fq 'V0.29.9 Historical Media Continuation Dedup' README.md
 grep -Fq 'media_continuation_cache_hit' src/services/proxy-server.js
 grep -Fq 'media_continuation_cache_write' src/services/proxy-server.js
 grep -Fq 'media_continuation_cache_reset' src/services/proxy-server.js
 grep -Fq 'continuationCacheWriter' src/proxy/media-adapters.js
 grep -Fq 'continuationFreshMessageIndex' src/proxy/media-adapters.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq 'V0.29.9 same-session tool continuation reuses non-persistent historical image evidence' test/proxy-server.test.js
 grep -Fq 'V0.29.9 terminal unavailable image evidence is continuation-reusable' test/media-adapters.test.js
 grep -Fq 'README documents V0.29.9 historical media continuation dedup' test/deployment.test.js


# V0.29.10 Authoritative VLLM_BASE_MODEL Routing
 test -f change_log/V0.29.10-更新說明.md
 test -f change_log/V0.29.10-實作與驗證報告.md
 test -f src/proxy/base-model.js
 grep -Fq 'V0.29.10 Authoritative VLLM_BASE_MODEL Routing' README.md
 grep -Fq 'vllmBaseModel' src/config.js
 grep -Fq 'rewriteBaseRequest' src/services/proxy-server.js
 grep -Fq 'rewriteBaseJsonBody' src/proxy/bypass.js
 grep -Fq 'base_model_selected' src/services/proxy-server.js
 grep -Fq 'base_model_selected' src/proxy/bypass.js
 grep -Fq 'V0.29.10 VLLM_BASE_MODEL is optional authoritative Base model metadata' test/config.test.js
 grep -Fq 'V0.29.10 forwardTransparent overrides JSON model only for the Base upstream copy' test/bypass.test.js
 grep -Fq 'V0.29.10 managed Base upstream overrides client model and emits selection diagnostic' test/proxy-server.test.js
 grep -Fq 'README documents V0.29.10 authoritative VLLM_BASE_MODEL routing' test/deployment.test.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js

echo 'Verification complete.'


# V0.29.11 Base Response Mode-aware Timeout
 test -f change_log/V0.29.11-更新說明.md
 test -f change_log/V0.29.11-實作與驗證報告.md
 grep -Fq 'VLLM_BASE_RESPONSE_MODE=auto' .env.example
 grep -Fq 'MANAGED_MODEL_STALL_TIMEOUT_MS=90000' .env.example
 grep -Fq 'VLLM_BASE_RESPONSE_MODE: ${VLLM_BASE_RESPONSE_MODE:-auto}' compose.yaml
 grep -Fq 'MANAGED_MODEL_STALL_TIMEOUT_MS: ${MANAGED_MODEL_STALL_TIMEOUT_MS:-90000}' compose.yaml
 grep -Fq 'V0.29.11 Base Response Mode-aware Timeout' README.md
 grep -Fq 'VLLM_BASE_RESPONSE_MODE' src/config.js
 grep -Fq 'MANAGED_MODEL_STALL_TIMEOUT_MS' src/config.js
 grep -Fq 'base_response_mode_selected' src/services/proxy-server.js
 grep -Fq 'V0.29.11 Base response mode defaults to auto and validates explicit modes' test/config.test.js
 grep -Fq 'V0.29.11 buffered Base response may stay silent after first bytes until the round completes' test/managed-loop.test.js
 grep -Fq 'V0.29.11 forced buffered Base mode does not treat SSE-framed coarse silence as a stall' test/proxy-server.test.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.29.12 Runtime Memory Lifecycle Hardening
 test -f change_log/V0.29.12-更新說明.md
 test -f change_log/V0.29.12-實作與驗證報告.md
 test -f test/progress-memory.test.js
 grep -Fq 'V0.29.12 Runtime Memory Lifecycle Hardening' README.md
 grep -Fq 'async dispose()' src/proxy/progress.js
 grep -Fq 'await progress?.dispose?.()' src/services/proxy-server.js
 grep -Fq 'progressStreamFactory' src/services/proxy-server.js
 grep -Fq 'DEFAULT_MAX_BYTES = 64 * 1024 * 1024' src/cache/media-continuation-cache.js
 grep -Fq 'DEFAULT_MAX_BYTES_PER_SESSION = 16 * 1024 * 1024' src/cache/media-continuation-cache.js
 grep -Fq 'continuation: mediaContinuationCache.health()' src/services/proxy-server.js
 grep -Fq 'V0.29.12 disposed ProgressStream is collectible' test/progress-memory.test.js
 grep -Fq 'V0.29.12 client disconnect disposes the active ProgressStream exactly once' test/proxy-server.test.js
 grep -Fq 'V0.29.12 continuation cache evicts LRU entries when a session exceeds its byte budget' test/media-continuation-cache.test.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js

# V0.29.16 Diagnostic-First Claude Agent UI Tracing
 test -f change_log/V0.29.16-更新說明.md
 test -f change_log/V0.29.16-實作與驗證報告.md
 test -f src/proxy/claude-agent-diagnostics.js
 grep -Fq 'V0.29.16 Diagnostic-First Claude Agent UI Tracing' README.md
 grep -Fq 'V0.29.12 visible progress semantics are preserved' README.md
 grep -Fq 'claude_agent_request_observed' src/services/proxy-server.js
 grep -Fq 'proxy_progress_first_visible' src/services/proxy-server.js
 grep -Fq 'claude_agent_handoff_observed' src/services/proxy-server.js
 grep -Fq 'describeClaudeAgentRequest' src/proxy/claude-agent-diagnostics.js
 grep -Fq 'describeClaudeAgentHandoff' src/proxy/claude-agent-diagnostics.js
 grep -Fq 'V0.29.16 safely fingerprints Claude Code parent/sub-agent request metadata' test/claude-agent-diagnostics.test.js
 grep -Fq 'V0.29.16 records Agent UI lifecycle diagnostics while preserving V0.29.12 visible progress wire order' test/proxy-server.test.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js

# V0.29.17 / V0.29.18 historical title-prefix compatibility artifacts
 test -f change_log/V0.29.17-更新說明.md
 test -f change_log/V0.29.17-實作與驗證報告.md
 test -f change_log/V0.29.18-更新說明.md
 test -f change_log/V0.29.18-實作與驗證報告.md
 grep -Fq 'V0.29.17 Sub Agent Title-Anchored Progress' README.md
 grep -Fq 'V0.29.18 Sub Agent Every-Delta Title Anchoring' README.md
 grep -Fq 'V0.29.19 history stripping remains backward-compatible with V0.29.17/18 title-anchored progress blocks' test/progress.test.js
 test ! -f src/proxy/subagent-display-registry.js
 test ! -f test/subagent-display-registry.test.js
 ! grep -Fq 'SubagentDisplayRegistry' src/services/proxy-server.js
 ! grep -Fq 'subagent_progress_title_bound' src/services/proxy-server.js
 ! grep -Fq 'subagent_display_handoff_registered' src/services/proxy-server.js
 ! grep -Fq 'progressTitle:' src/services/proxy-server.js
 ! grep -Fq 'this.progressTitle' src/proxy/progress.js

# V0.29.19 historical native Sub Agent row experiment (superseded in V0.29.20)
 test -f change_log/V0.29.19-更新說明.md
 test -f change_log/V0.29.19-實作與驗證報告.md
 test ! -f scripts/cc-tool-proxy-subagent-statusline.js
 test ! -f test/subagent-statusline-client.test.js
 grep -Fq 'V0.29.19 Claude Code Native Sub Agent Row Isolation (superseded)' README.md

# V0.29.20 Main-Owned Status Telemetry
 test -f change_log/V0.29.20-更新說明.md
 test -f change_log/V0.29.20-實作與驗證報告.md
 grep -Fq 'V0.29.20 Main-Owned Status Telemetry' README.md
 grep -Fq 'V0.29.20 session status is owned by Main request while Sub Agent still counts as active work' test/runtime-telemetry.test.js
 grep -Fq 'V0.29.20 Sub Agent state never overwrites remembered Main session state' test/runtime-telemetry.test.js
 grep -Fq 'V0.29.20 status endpoint renders Main phase while aggregate counters include Sub Agent requests' test/proxy-server.test.js
 grep -Fq 'V0.29.23 keeps Main visible progress while Sub Agent is liveness-only across WebSearch continuation' test/proxy-server.test.js
 grep -Fq 'V0.29.20 keeps Claude Code native Sub Agent task rows untouched and documents Main-owned global statusLine' test/deployment.test.js
 grep -Fq "agentContext: claudeAgentRequestContext?.context || 'main'" src/services/proxy-server.js
 grep -Fq "state.sessionId === session && state.agentContext === 'main'" src/proxy/runtime-telemetry.js
 grep -Fq "status_owner: 'main'" src/services/proxy-server.js
 ! grep -Fq 'SubagentDisplayRegistry' src/services/proxy-server.js
 ! grep -Fq 'progressTitle:' src/services/proxy-server.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.29.21 historical thinking-carrier compatibility (superseded in V0.29.22)
 test -f change_log/V0.29.21-更新說明.md
 test -f change_log/V0.29.21-實作與驗證報告.md
 grep -Fq 'V0.29.21 Sub Agent Immutable Task Name (superseded)' README.md
 grep -Fq "carrier = 'text'" src/proxy/progress.js
 grep -Fq "carrier === 'thinking'" src/proxy/progress.js
 grep -Fq "? { type: 'thinking', thinking: '', signature: '' }" src/proxy/progress.js
 grep -Fq "? { type: 'thinking_delta', thinking:" src/proxy/progress.js
 grep -Fq 'V0.29.21 stripProgressHistory removes synthetic thinking progress without removing real model thinking' test/progress.test.js
 ! grep -Fq "const progressCarrier = () => claudeAgentRequestContext?.context === 'subagent' ? 'thinking' : 'text';" src/services/proxy-server.js

# V0.29.22 Unified Visible Progress
 test -f change_log/V0.29.22-更新說明.md
 test -f change_log/V0.29.22-實作與驗證報告.md
 grep -Fq 'V0.29.22 Unified Visible Progress' README.md
 grep -Fq 'V0.29.22 Main and Sub Agent progress use the same visible text carrier' test/progress.test.js
 grep -Fq 'V0.29.22 restores one visible text progress carrier while leaving native Sub Agent rows untouched' test/deployment.test.js
 grep -Fq 'progress_carrier:' src/services/proxy-server.js
 ! grep -Fq 'progressCarrier =' src/services/proxy-server.js
 ! grep -Fq 'carrier: progressCarrier' src/services/proxy-server.js
 test ! -f scripts/cc-tool-proxy-subagent-statusline.js
 test ! -f test/subagent-statusline-client.test.js
 test ! -f src/proxy/subagent-display-registry.js
 test ! -f test/subagent-display-registry.test.js
 ! grep -Fq 'SubagentDisplayRegistry' src/services/proxy-server.js
 ! grep -Fq 'subagent_progress_title_bound' src/services/proxy-server.js
 ! grep -Fq 'subagent_display_handoff_registered' src/services/proxy-server.js
 ! grep -Fq 'progressTitle:' src/services/proxy-server.js
 ! grep -Fq 'this.progressTitle' src/proxy/progress.js
 grep -Fq "state.sessionId === session && state.agentContext === 'main'" src/proxy/runtime-telemetry.js
 grep -Fq "status_owner: 'main'" src/services/proxy-server.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.29.23 Sub Agent Liveness-Only Progress + change_log layout
 test -f change_log/CHANGELOG.md
 test -f change_log/V0.29.23-更新說明.md
 test -f change_log/V0.29.23-實作與驗證報告.md
 test ! -f CHANGELOG.md
 ! find . -maxdepth 1 -type f \( -name 'V*-更新說明.md' -o -name 'V*-實作與驗證報告.md' -o -name 'V*-診斷說明.md' \) | grep -q .
 grep -Fq 'V0.29.23 Sub Agent Liveness-Only Progress' README.md
 grep -Fq 'visibleProgressEnabled = true' src/proxy/progress.js
 grep -Fq 'if (!this.visibleProgressEnabled || this.closed || this.progressClosed || !message) return;' src/proxy/progress.js
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq 'claude_agent_progress_policy' src/services/proxy-server.js
 grep -Fq "transport_liveness: 'sse_ping'" src/services/proxy-server.js
 grep -Fq 'V0.29.23 liveness-only ProgressStream sends ping without synthetic visible progress' test/progress.test.js
 grep -Fq 'V0.29.23 keeps Main visible progress while Sub Agent is liveness-only across WebSearch continuation' test/proxy-server.test.js
 grep -Fq 'V0.29.23 keeps release change logs under change_log instead of project root' test/deployment.test.js
 grep -Fq 'V0.29.23 makes Sub Agent progress liveness-only while Main keeps visible progress' test/deployment.test.js
 test ! -f scripts/cc-tool-proxy-subagent-statusline.js
 test ! -f test/subagent-statusline-client.test.js
 test ! -f src/proxy/subagent-display-registry.js
 ! grep -Fq 'progressTitle:' src/services/proxy-server.js
 grep -Fq "state.sessionId === session && state.agentContext === 'main'" src/proxy/runtime-telemetry.js
 grep -Fq "status_owner: 'main'" src/services/proxy-server.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.29.24 External Context Compact Liveness-Only SSE
 test -f change_log/V0.29.24-更新說明.md
 test -f change_log/V0.29.24-實作與驗證報告.md
 test ! -f CHANGELOG.md
 ! find . -maxdepth 1 -type f \( -name 'V*-更新說明.md' -o -name 'V*-實作與驗證報告.md' -o -name 'V*-診斷說明.md' \) | grep -q .
 grep -Fq 'V0.29.24 Context Compact Liveness-Only SSE' README.md
 grep -Fq 'async function openContextCompactLiveness' src/services/proxy-server.js
 grep -Fq "formatSseEvent('ping', { type: 'ping' })" src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_open' src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_stop' src/services/proxy-server.js
 grep -Fq "compactLiveness?.stop('external_compact_complete')" src/services/proxy-server.js
 grep -Fq "compactLiveness?.stop('base_compact_fallback')" src/services/proxy-server.js
 grep -Fq 'V0.29.24 streaming external compact opens ping-only SSE before the delayed summary' test/proxy-server.test.js
 grep -Fq 'V0.29.24 streaming external compact keeps Base compact fallback after ping-only SSE has opened' test/proxy-server.test.js
 grep -Fq 'V0.29.24 adds liveness-only SSE for external Context Compact without changing Main or Sub Agent progress policy' test/deployment.test.js
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq "state.sessionId === session && state.agentContext === 'main'" src/proxy/runtime-telemetry.js
 grep -Fq "status_owner: 'main'" src/services/proxy-server.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.29.25 Managed Response Recovery
 test -f change_log/V0.29.25-更新說明.md
 test -f change_log/V0.29.25-實作與驗證報告.md
 test ! -f CHANGELOG.md
 ! find . -maxdepth 1 -type f \( -name 'V*-更新說明.md' -o -name 'V*-實作與驗證報告.md' -o -name 'V*-診斷說明.md' \) | grep -q .
 grep -Fq 'V0.29.25 Managed Response Recovery' README.md
 grep -Fq 'PROXY_MANAGED_RESPONSE_RECOVERY' src/proxy/managed-loop.js
 grep -Fq 'DEFAULT_MAX_STALL_RECOVERY_ROUNDS = 2' src/proxy/managed-loop.js
 grep -Fq 'DEFAULT_TOOL_STALL_TIMEOUT_MS = 300_000' src/proxy/managed-loop.js
 grep -Fq 'managed_model_stall_recovery_started' src/proxy/managed-loop.js
 grep -Fq 'managed_model_stall_recovery_completed' src/proxy/managed-loop.js
 grep -Fq 'onCheckpoint' src/proxy/anthropic-sse-collector.js
 grep -Fq 'completed_blocks' src/proxy/anthropic-sse-collector.js
 grep -Fq "phase: modelRoundProgress.phase || 'waiting'" src/services/proxy-server.js
 grep -Fq 'V0.29.25 collector exposes only completed blocks as a recovery checkpoint while a later tool block is partial' test/anthropic-sse-collector.test.js
 grep -Fq 'V0.29.25 tool phase uses a longer inactivity budget than normal streaming phases' test/managed-loop.test.js
 grep -Fq 'V0.29.25 recovers a stalled tool-phase response from completed blocks and drops duplicate recovered tool calls' test/managed-loop.test.js
 grep -Fq 'V0.29.25 managed proxy recovers a stalled streamed response from completed semantic blocks' test/proxy-server.test.js
 grep -Fq 'V0.29.25 adds phase-aware Managed Response Recovery without new ENV settings' test/deployment.test.js
 ! grep -Eq '^MANAGED_MODEL_TOOL_STALL_TIMEOUT_MS=' .env.example
 ! grep -Eq '^MAX_STALL_RECOVERY_ROUNDS=' .env.example
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_open' src/services/proxy-server.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js


# V0.29.26 Deterministic Zoom Budget Isolation
 test -f change_log/V0.29.26-更新說明.md
 test -f change_log/V0.29.26-實作與驗證報告.md
 grep -Fq 'V0.29.26 Deterministic Zoom Budget Isolation' README.md
 grep -Fq 'authorizeRegion(sourceId, bbox' src/visual/asset-registry.js
 grep -Fq 'registry.authorizeRegion(rootAsset.sourceId, tile.bbox)' src/visual/generic-zoom.js
 grep -Fq 'registry.registerRegion(rootAsset.sourceId' src/visual/generic-zoom.js
 ! grep -Fq 'authorizeCrop(rootAsset.sourceId, tile.bbox, 1)' src/visual/generic-zoom.js
 grep -Fq 'vision_zoom_budget_exhausted' src/visual/generic-zoom.js
 grep -Fq 'budget_exhausted_count: zoom.budgetExhaustedCount' src/proxy/media-adapters.js
 grep -Fq "['visual_crop_count_limit', 'visual_crop_depth_limit', 'visual_crop_round_limit']" src/visual/vision-client.js
 grep -Fq 'V0.29.26 deterministic region authorization preserves lineage without consuming crop depth or count' test/asset-registry.test.js
 grep -Fq 'V0.29.26 generic deterministic zoom tiles do not consume model crop quota' test/generic-zoom.test.js
 grep -Fq 'V0.29.26 crop budget exhaustion inside a generic zoom worker is partial evidence, not fatal' test/generic-zoom.test.js
 grep -Fq 'V0.29.26 root crop-count exhaustion disables further crop tools and completes from existing evidence' test/vision-client.test.js
 grep -Fq 'V0.29.26 visual budget exhaustion progress is explicit and localized' test/response-language.test.js
 grep -Fq 'V0.29.26 isolates deterministic zoom tiles from model crop quota and degrades budget exhaustion safely' test/deployment.test.js
 ! grep -Eq '^VISUAL_GENERIC_ZOOM_CROP_LIMIT=' .env.example
 ! grep -Eq '^VISUAL_CROP_BUDGET=' .env.example
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_open' src/services/proxy-server.js
 grep -Fq 'PROXY_MANAGED_RESPONSE_RECOVERY' src/proxy/managed-loop.js


# V0.29.27 Server Capability Discovery / ToolSearch Foundation
 test -f change_log/V0.29.27-更新說明.md
 test -f change_log/V0.29.27-實作與驗證報告.md
 grep -Fq 'V0.29.27 Server Capability Discovery / ToolSearch Foundation' README.md
 test -f src/proxy/server-capabilities.js
 grep -Fq 'inspectAnthropicServerCapabilities' src/proxy/server-capabilities.js
 grep -Fq 'inspectAnthropicServerResponse' src/proxy/server-capabilities.js
 grep -Fq 'tool_search_tool_(regex|bm25)' src/proxy/server-capabilities.js
 grep -Fq 'anthropic_server_capability_inventory' src/services/proxy-server.js
 grep -Fq 'tool_search_request_observed' src/services/proxy-server.js
 grep -Fq 'anthropic_server_tool_unsupported' src/services/proxy-server.js
 grep -Fq 'anthropic_server_response_inventory' src/services/proxy-server.js
 grep -Fq 'anthropic_server_tool_use_unknown' src/services/proxy-server.js
 grep -Fq 'V0.29.28 inventories ToolSearch as a local bridge and suppresses deferred schemas before Base vLLM' test/server-capability-discovery.test.js
 grep -Fq 'V0.29.27 preserves streamed ToolSearch lifecycle blocks and reports tool_reference inventory' test/server-capability-discovery.test.js
 ! grep -Eq '^TOOL_SEARCH_' .env.example
 ! grep -Eq '^SERVER_CAPABILITY_' .env.example
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_open' src/services/proxy-server.js
 grep -Fq 'PROXY_MANAGED_RESPONSE_RECOVERY' src/proxy/managed-loop.js


# V0.29.28 Local ToolSearch / Deferred Tool Loading
 test -f change_log/V0.29.28-更新說明.md
 test -f change_log/V0.29.28-實作與驗證報告.md
 grep -Fq 'V0.29.28 Local ToolSearch / Deferred Tool Loading' README.md
 grep -Fq 'ENABLE_TOOL_SEARCH=true' README.md
 test -f src/proxy/tool-search.js
 grep -Fq 'prepareLocalToolSearchRequest' src/proxy/tool-search.js
 grep -Fq 'executeLocalToolSearch' src/proxy/tool-search.js
 grep -Fq 'MAX_LOCAL_TOOL_SEARCH_ROUNDS = 3' src/proxy/tool-search.js
 grep -Fq 'MAX_LOCAL_RESULT_LIMIT = 16' src/proxy/tool-search.js
 grep -Fq 'local_tool_search_catalog_prepared' src/services/proxy-server.js
 grep -Fq 'local_tool_search_executed' src/proxy/managed-loop.js
 grep -Fq 'V0.29.28 inventories ToolSearch as a local bridge and suppresses deferred schemas before Base vLLM' test/server-capability-discovery.test.js
 grep -Fq 'local ToolSearch hard-stops calls beyond the three-round budget even inside one model response' test/tool-search-core.test.js
 grep -Fq 'V0.29.28 locally bridges ToolSearch while keeping core WebSearch and WebFetch eager' test/deployment.test.js
 ! grep -Eq '^TOOL_SEARCH_' .env.example
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_open' src/services/proxy-server.js
 grep -Fq 'PROXY_MANAGED_RESPONSE_RECOVERY' src/proxy/managed-loop.js



# V0.29.31 Empty End-Turn Recovery / Native Vision Probe Reduction
 test -f change_log/V0.29.31-更新說明.md
 test -f change_log/V0.29.31-實作與驗證報告.md
 grep -Fq 'V0.29.31 Empty End-Turn Recovery / Native Vision Probe Reduction' README.md
 grep -Fq 'upstream_empty_end_turn' src/proxy/managed-final.js
 grep -Fq 'managed_empty_end_turn_regeneration_started' src/proxy/managed-loop.js
 grep -Fq 'empty_end_turn_recovery_exhausted' src/proxy/managed-loop.js
 grep -Fq 'native_vision_image_probe_skipped' src/services/proxy-server.js
 grep -Fq 'operator_declared_base_vision_capability' src/services/proxy-server.js
 grep -Fq 'base_image_capability_rejected_runtime' src/services/proxy-server.js
 grep -Fq 'event_sequence' src/proxy/anthropic-sse-collector.js
 grep -Fq 'event_counts' src/proxy/anthropic-sse-collector.js
 grep -Fq 'V0.29.31 hardens empty end_turn recovery and keeps Native raw image probes off count_tokens' test/deployment.test.js
 ! grep -Eq '^EMPTY_END_TURN_' .env.example
 node --test test/native-vision-routing.test.js test/managed-loop.test.js test/anthropic-sse-collector.test.js

# V0.29.30 Native Vision Raw Passthrough
 test -f change_log/V0.29.30-更新說明.md
 test -f change_log/V0.29.30-實作與驗證報告.md
 grep -Fq 'V0.29.30 Native Vision Raw Passthrough' README.md
 grep -Fq 'passthroughPaths' src/proxy/media-preflight.js
 grep -Fq 'native_vision_raw_passthrough_selected' src/proxy/media-adapters.js
 grep -Fq 'passthroughPaths: nativeVisionPassthroughPaths' src/services/proxy-server.js
 grep -Fq 'V0.29.30 keeps Read/direct Native Vision image blocks raw instead of staging and rebuilding them' test/deployment.test.js
 node --test test/native-vision-routing.test.js

# V0.29.29 Native Vision Provenance Routing
 test -f change_log/V0.29.29-更新說明.md
 test -f change_log/V0.29.29-實作與驗證報告.md
 grep -Fq 'V0.29.29 Native Vision Provenance Routing' README.md
 grep -q '^VLLM_BASE_VISION_ENABLED=false$' .env.example
 grep -q '^VISION_NATIVE_PASSTHROUGH=false$' .env.example
 grep -Fq 'VLLM_BASE_VISION_ENABLED: ${VLLM_BASE_VISION_ENABLED:-false}' compose.yaml
 grep -Fq 'VISION_NATIVE_PASSTHROUGH: ${VISION_NATIVE_PASSTHROUGH:-false}' compose.yaml
 grep -Fq "['direct_image', 'read_image'].includes(provenance.sourceKind)" src/proxy/media-adapters.js
 grep -Fq 'native_vision_route_selected' src/services/proxy-server.js
 grep -Fq 'native_vision_base_probe_succeeded' src/services/proxy-server.js
 grep -Fq 'native_vision_fallback_selected' src/services/proxy-server.js
 grep -Fq 'base_image_capability_rejected' src/services/proxy-server.js
 grep -Fq 'V0.29.29 routes ordinary Read/direct images to Base Native Vision while preserving PDF and technical-image Proxy Vision' test/deployment.test.js
 node --test test/native-vision-routing.test.js
 grep -Fq "pipelineVersion: 'media-v8'" src/config.js
 grep -Fq "visualPromptVersion: 'visual-v18'" src/config.js
 grep -Fq "evidenceContractVersion: 'evidence-v14'" src/config.js
 grep -Fq "visibleProgressEnabled: claudeAgentRequestContext?.context !== 'subagent'" src/services/proxy-server.js
 grep -Fq 'context_compact_client_stream_open' src/services/proxy-server.js
 grep -Fq 'PROXY_MANAGED_RESPONSE_RECOVERY' src/proxy/managed-loop.js


# V0.29.32 Clean Native Vision Raw Progress
test -f change_log/V0.29.32-更新說明.md
test -f change_log/V0.29.32-實作與驗證報告.md
grep -Fq 'V0.29.32 Clean Native Vision Raw Progress' README.md
grep -Fq 'nativeVisionRawOnly' src/services/proxy-server.js
node --test test/native-vision-routing.test.js


# V0.29.33 Neutral Timestamped Model Progress
test -f change_log/V0.29.33-更新說明.md
test -f change_log/V0.29.33-實作與驗證報告.md
grep -Fq 'V0.29.33 Neutral Timestamped Model Progress' README.md
grep -Fq "progressHeader: '模型處理中'" src/i18n/response-language.js
grep -Fq "progressHeader: '模型处理中'" src/i18n/response-language.js
grep -Fq "progressHeader: 'Model processing'" src/i18n/response-language.js
grep -Fq "progressHeader: 'モデル処理中'" src/i18n/response-language.js
grep -Fq "progressHeader: '모델 처리 중'" src/i18n/response-language.js
! grep -Eq '主模型|Main model|main model|main-model|メインモデル|주 모델' src/i18n/response-language.js
node --test test/v02933-progress-localization.test.js


# V0.29.34 PDF Zoom Context Continuity
test -f change_log/V0.29.34-更新說明.md
test -f change_log/V0.29.34-實作與驗證報告.md
grep -Fq 'V0.29.34 PDF Zoom Context Continuity' README.md
test -f src/visual/pdf-zoom-context.js
grep -Fq 'VCC_PDF_ZOOM_CONTEXT' src/visual/pdf-zoom-context.js
grep -Fq 'Prior adjacent tile observations' src/visual/pdf-zoom-context.js
grep -Fq 'buildPdfZoomContext' src/parsers/pdf.js
node --test test/pdf-zoom-context.test.js
node --test test/pdf-parser.test.js --test-name-pattern='V0.29.34'


# V0.29.35 Two-Line Streaming Status Preview
test -f change_log/V0.29.35-更新說明.md
test -f change_log/V0.29.35-實作與驗證報告.md
grep -Fq 'V0.29.35 Two-Line Streaming Status Preview' README.md
grep -Fq 'value: semanticValue' src/proxy/anthropic-sse-collector.js
grep -Fq 'observePreviewDelta' src/proxy/runtime-telemetry.js
grep -Fq 'PREVIEW_LINE_MAX_CHARS = 2048' src/proxy/runtime-telemetry.js
grep -Fq 'previewPreviousLine' src/services/proxy-server.js
grep -Fq "const cursor = '▌'" scripts/cc-tool-proxy-statusline.js
grep -Fq 'dropLeftColumns' scripts/cc-tool-proxy-statusline.js
grep -Fq 'process.env.COLUMNS' scripts/cc-tool-proxy-statusline.js
node --test test/statusline-client.test.js test/runtime-telemetry.test.js test/anthropic-sse-collector.test.js
node --test test/proxy-server.test.js --test-name-pattern='V0.29.35 session status exposes'
node --test test/deployment.test.js --test-name-pattern='V0.29.35 adds a bounded two-line semantic status preview'

# V0.29.36 Single-Line Model Progress Timeline
test -f change_log/V0.29.36-更新說明.md
test -f change_log/V0.29.36-實作與驗證報告.md
grep -Fq 'V0.29.36 Single-Line Model Progress Timeline' README.md
grep -Fq 'heartbeatRun' src/proxy/progress.js
grep -Fq "timelineHeader: '處理中'" src/i18n/response-language.js
grep -Fq '◆ CCTP' src/i18n/response-language.js
node --test test/v02936-progress-timeline.test.js test/vllm-busy-retry.test.js
node --test test/deployment.test.js --test-name-pattern='V0.29.36 renders one append-only model timeline'



# V0.29.37 Cumulative Timeline Snapshots (historical release documentation)
 test -f change_log/V0.29.37-更新說明.md
 test -f change_log/V0.29.37-實作與驗證報告.md
 grep -Fq 'V0.29.37 Cumulative Timeline Snapshots' README.md
 node --test test/deployment.test.js --test-name-pattern='V0.29.37 cumulative snapshot release history remains documented'

# V0.29.38 True Single-Line Incremental Timeline
 test -f change_log/V0.29.38-更新說明.md
 test -f change_log/V0.29.38-實作與驗證報告.md
 grep -Fq 'V0.29.38 True Single-Line Incremental Timeline' README.md
 grep -Fq 'timeline_inline' src/proxy/progress.js
 grep -Fq 'timeline.append' src/proxy/progress.js
 grep -Fq 'this.modelTimeline.content' src/proxy/progress.js
 ! grep -Fq 'timeline_snapshot' src/proxy/progress.js
 node --test test/v02938-progress-inline.test.js test/v02937-progress-snapshots.test.js test/v02936-progress-timeline.test.js test/vllm-busy-retry.test.js
 node --test test/deployment.test.js --test-name-pattern='V0.29.38 uses one physical model timeline row'


# V0.29.39 malformed tool JSON diagnostics-only release contract
test -f change_log/V0.29.39-更新說明.md
test -f change_log/V0.29.39-實作與驗證報告.md
grep -Fq 'V0.29.39 Malformed Tool JSON Diagnostics' README.md
grep -Fq 'partial_json_tail' src/proxy/anthropic-sse-collector.js
grep -Fq "requestStage = 'managed_model_round'" src/services/proxy-server.js
node --test test/anthropic-sse-collector.test.js --test-name-pattern='V0.29.39 collector preserves malformed tool diagnostics'
node --test test/proxy-server.test.js --test-name-pattern='V0.29.39 malformed managed tool JSON logs'
node --test test/deployment.test.js --test-name-pattern='V0.29.39 keeps malformed tool handling diagnostics-only'


# V0.29.40 startup card + 30-second buffered visible-progress contract
test -f change_log/V0.29.40-更新說明.md
test -f change_log/V0.29.40-實作與驗證報告.md
grep -Fq 'V0.29.40 30-Second Buffered Progress + Startup Card Flush' README.md
grep -Fq 'PROGRESS_VISIBLE_AFTER_MS=30000' .env.example
grep -Fq 'PROGRESS_VISIBLE_AFTER_MS: ${PROGRESS_VISIBLE_AFTER_MS:-30000}' compose.yaml
grep -Fq 'startup_banner_newline' src/proxy/progress.js
grep -Fq 'pendingUpdates' src/proxy/progress.js
node --test test/progress.test.js --test-name-pattern='V0.29.40'
node --test test/config.test.js --test-name-pattern='V0.29.40'
node --test test/deployment.test.js --test-name-pattern='V0.29.40 buffers visible progress'

# V0.29.41 reliable startup-card delivery contract
test -f change_log/V0.29.41-更新說明.md
test -f change_log/V0.29.41-實作與驗證報告.md
grep -Fq 'V0.29.41 Reliable Startup Card Delivery' README.md
grep -Fq 'startup_banner_block_stop' src/proxy/progress.js
grep -Fq 'nextContentIndex' src/proxy/progress.js
! grep -Fq 'reserveBanner(clientSessionId, requestId)' src/services/proxy-server.js
! grep -Fq 'commitBanner(clientSessionId, requestId)' src/services/proxy-server.js
! grep -Fq 'startup_banner_skipped' src/services/proxy-server.js
node --test test/progress.test.js --test-name-pattern='V0.29.41 startup banner closes'
node --test test/runtime-telemetry.test.js --test-name-pattern='V0.29.41 startup banner reservation'
node --test test/anthropic-sse.test.js --test-name-pattern='V0.29.41 final model content'
node --test test/deployment.test.js --test-name-pattern='V0.29.83 no server startup card'


# V0.29.42 canonical startup-card ownership + visible-progress fallback contract
test -f change_log/V0.29.42-更新說明.md
test -f change_log/V0.29.42-實作與驗證報告.md
grep -Fq 'V0.29.42 Canonical Startup Card Ownership' README.md
! grep -Fq 'startupBannerCanonicalInteractive' src/services/proxy-server.js
! grep -Fq 'plain_request_waiting_for_visible_progress' src/services/proxy-server.js
! grep -Fq "deliveryMode: 'progress_fallback'" src/services/proxy-server.js
grep -Fq 'onBeforeFirstVisible' src/proxy/progress.js
grep -Fq '#runBeforeFirstVisible' src/proxy/progress.js
node --test test/progress.test.js --test-name-pattern='V0.29.42 first-visible hook'
node --test test/proxy-server.test.js --test-name-pattern='V0.29.83 auxiliary and tool-bearing'
node --test test/deployment.test.js --test-name-pattern='V0.29.83 removed first-visible banner hooks'


# V0.29.43 Base-bound runtime clock contract
test -f src/proxy/runtime-clock.js
test -f change_log/V0.29.43-更新說明.md
test -f change_log/V0.29.43-實作與驗證報告.md
grep -Fq 'V0.29.43 Base-Bound Runtime Clock' README.md
grep -q '^PROXY_RUNTIME_TIME_ENABLED=true$' .env.example
grep -q '^PROXY_RUNTIME_TIMEZONE=Asia/Taipei$' .env.example
grep -Fq 'PROXY_RUNTIME_TIME_ENABLED: ${PROXY_RUNTIME_TIME_ENABLED:-true}' compose.yaml
grep -Fq 'PROXY_RUNTIME_TIMEZONE: ${PROXY_RUNTIME_TIMEZONE:-Asia/Taipei}' compose.yaml
grep -Fq 'injectRuntimeClockReminder' src/services/proxy-server.js
node --test test/config.test.js --test-name-pattern='V0.29.43 runtime clock'
node --test test/proxy-server.test.js --test-name-pattern='V0.29.43 injects a second-precision'


# V0.29.44 directed-mode configuration and legacy routing history
test -f src/visual/directed-vision.js
test -f change_log/V0.29.44-更新說明.md
test -f change_log/V0.29.44-實作與驗證報告.md
grep -Fq 'V0.29.44 Main-Directed External Image Vision' README.md
grep -q '^VISION_ORCHESTRATION_MODE=legacy$' .env.example
grep -Fq 'VISION_ORCHESTRATION_MODE: ${VISION_ORCHESTRATION_MODE:-legacy}' compose.yaml
grep -Fq 'visual_perception_v1' src/visual/directed-vision.js
! grep -Fq 'request_image_crop' src/visual/directed-vision.js
node --test --test-name-pattern='V0.29.44 directed mode leaves PDF' test/proxy-server.test.js
node --test --test-name-pattern='V0.29.44 exposes opt-in' test/deployment.test.js


# V0.29.45 active-media progress isolation history
test -f change_log/V0.29.45-更新說明.md
test -f change_log/V0.29.45-實作與驗證報告.md
grep -Fq 'V0.29.45 Active-Media Progress Isolation' README.md
grep -Fq 'const hasActiveMedia = activeMediaCount > 0' src/services/proxy-server.js
grep -Fq 'const hasVisibleActiveMedia = visibleActiveMediaCount > 0' src/services/proxy-server.js
grep -Fq 'request.stream === true && hasVisibleActiveMedia && !allMediaCached' src/services/proxy-server.js
grep -Fq 'showInitialModelProgress: hasVisibleActiveMedia' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.46 directed historical-only continuation' test/proxy-server.test.js
node --test --test-name-pattern='V0.29.45 separates historical media cleanup' test/deployment.test.js


# V0.29.46 stateless one-shot Directed Vision history
test -f change_log/V0.29.46-更新說明.md
test -f change_log/V0.29.46-實作與驗證報告.md
grep -Fq 'V0.29.46 Stateless One-Shot Directed Vision' README.md
grep -Fq 'PROXY_VISUAL_EVIDENCE' src/visual/directed-vision.js
grep -Fq 'buildDirectedPlanningRequest' src/services/proxy-server.js
grep -Fq 'executeDirectedPerception' src/services/proxy-server.js
grep -Fq 'injectDirectedPerceptionEvidence' src/services/proxy-server.js
grep -Fq 'currentInteractionStartIndex' src/services/proxy-server.js
! grep -Rq 'DIRECTED_VISUAL_TOOL_NAME\|executeDirectedVisualInspect\|isDirectedVisualToolName\|PROXY_HISTORICAL_VISUAL' src
node --test --test-name-pattern='V0.29.46 directed historical images|V0.29.46 directed fresh image may precede|V0.29.46 directed count_tokens' test/proxy-server.test.js

# V0.29.47 forced planning contract; v0.29.68 replaces silent UI with safe short stages
test -f change_log/V0.29.47-更新說明.md
test -f change_log/V0.29.47-實作與驗證報告.md
grep -Fq 'V0.29.47 Forced Planning Tool + Silent Directed Read' README.md
grep -Fq 'VCC_DIRECTED_VISUAL_PLANNING_V2' src/visual/directed-vision.js
grep -Fq "PLANNING_TOOL_NAME = 'SubmitVisualPlan'" src/visual/directed-vision.js
grep -Fq "tool_choice = { type: 'tool', name: PLANNING_TOOL_NAME, disable_parallel_tool_use: true }" src/visual/directed-vision.js
grep -Fq 'const hasVisibleActiveMedia = visibleActiveMediaCount > 0' src/services/proxy-server.js
node --test test/v02947-directed-tool-planning.test.js
node --test --test-name-pattern='V0.29.47 directed image performs forced|V0.29.68 directed image shows short planning|V0.29.47 multiple fresh images' test/proxy-server.test.js
node --test --test-name-pattern='V0.29.47 directed image planning uses forced' test/deployment.test.js


# V0.29.48 lean final visual evidence contract
test -f change_log/V0.29.48-更新說明.md
test -f change_log/V0.29.48-實作與驗證報告.md
grep -Fq 'V0.29.48 Lean Final Visual Evidence' README.md
grep -Fq "JSON.stringify(result)" src/visual/directed-vision.js
! grep -Fq 'perception_request: entry.plan' src/visual/directed-vision.js
node --test test/v02948-directed-evidence.test.js
node --test --test-name-pattern='V0.29.47 directed image performs forced' test/proxy-server.test.js


# V0.29.49 thinking/response/tool-input loop detection + bounded recovery contract
test -f change_log/V0.29.49-更新說明.md
test -f change_log/V0.29.49-實作與驗證報告.md
grep -Fq 'V0.29.49 Stream Loop Detection + Bounded Recovery' README.md
grep -Fq 'vllm_thinking_loop_detected' src/proxy/anthropic-sse-collector.js
grep -Fq 'vllm_response_loop_detected' src/proxy/anthropic-sse-collector.js
grep -Fq 'vllm_tool_input_loop_detected' src/proxy/anthropic-sse-collector.js
grep -Fq 'managed_stream_loop_recovery_started' src/proxy/managed-loop.js
grep -Fq 'managed_thinking_loop_recovery_exhausted' src/proxy/managed-loop.js
grep -Fq 'managed_response_loop_recovery_exhausted' src/proxy/managed-loop.js
grep -Fq 'managed_tool_input_recovery_started' src/proxy/managed-loop.js
grep -Fq 'managed_tool_loop_recovery_exhausted' src/proxy/managed-loop.js
grep -Fq 'managed_tool_truncation_recovery_exhausted' src/proxy/managed-loop.js
node --test --test-name-pattern='V0.29.49 collector aborts|V0.29.49 collector does not classify' test/anthropic-sse-collector.test.js
node --test --test-name-pattern='V0.29.49 recovers once|V0.29.49 tool-input recovery is bounded|V0.29.49 thinking and response loop recovery' test/managed-loop.test.js
node --test --test-name-pattern='V0.29.49 detects thinking response and tool-input loops' test/deployment.test.js


# V0.29.50 End-Turn Completion Probe contract
test -f change_log/V0.29.50-更新說明.md
test -f change_log/V0.29.50-實作與驗證報告.md
grep -Fq 'V0.29.50 End-Turn Completion Probe' README.md
grep -Fq 'DEFAULT_MAX_COMPLETION_PROBES_PER_CANDIDATE = 2' src/proxy/managed-loop.js
grep -Fq 'completion_probe_started' src/proxy/managed-loop.js
grep -Fq 'completion_probe_confirmed_final' src/proxy/managed-loop.js
grep -Fq 'completion_probe_continuation' src/proxy/managed-loop.js
grep -Fq 'completion_probe_failed' src/proxy/managed-loop.js
# The default is still true, but v0.29.65+ allows an explicit ENV override.
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { loadConfig } from './src/config.js';
const base = { VLLM_BASE_URL: 'http://127.0.0.1:8000' };
assert.equal(loadConfig(base).completionProbeEnabled, true);
assert.equal(loadConfig({ ...base, COMPLETION_PROBE_ENABLED: 'false' }).completionProbeEnabled, false);
assert.equal(loadConfig({ ...base, COMPLETION_PROBE_ENABLED: 'true' }).completionProbeEnabled, true);
NODE
grep -Fq 'completionProbeEnabled: config.completionProbeEnabled === true' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.50 completion probe' test/managed-loop.test.js test/proxy-server.test.js
node --test --test-name-pattern='V0.29.50 completion probe is request-local' test/deployment.test.js

# V0.29.51 sustained loop confirmation + tool-aware profiles contract
test -f change_log/V0.29.51-更新說明.md
test -f change_log/V0.29.51-實作與驗證報告.md
grep -Fq 'V0.29.51 Sustained Loop Confirmation + Tool-Aware Profiles' README.md
grep -Fq "confirmation_stage: 'sustained'" src/proxy/anthropic-sse-collector.js
grep -Fq 'confirmGrowthBytes' src/proxy/anthropic-sse-collector.js
grep -Fq 'generated_content' src/proxy/anthropic-sse-collector.js
grep -Fq 'GENERATED_CONTENT_TOOLS' src/proxy/anthropic-sse-collector.js
node --test --test-name-pattern='V0.29.51' test/anthropic-sse-collector.test.js test/deployment.test.js

# V0.29.52 decision-only End-Turn Completion Probe contract
test -f change_log/V0.29.52-更新說明.md
test -f change_log/V0.29.52-實作與驗證報告.md
grep -Fq 'V0.29.52 Decision-Only End-Turn Completion Probe' README.md
grep -Fq "COMPLETION_DECISION_TOOL_NAME = 'SubmitCompletionDecision'" src/proxy/managed-loop.js
grep -Fq 'Default to COMPLETE' src/proxy/managed-loop.js
grep -Fq 'Could do more is not unfinished work' src/proxy/managed-loop.js
grep -Fq 'probe.tools = [completionDecisionToolDefinition()]' src/proxy/managed-loop.js
grep -Fq "probe.tool_choice = { type: 'tool', name: COMPLETION_DECISION_TOOL_NAME, disable_parallel_tool_use: true }" src/proxy/managed-loop.js
grep -Fq 'buildCompletionContinuationRequest' src/proxy/managed-loop.js
node --test test/v02952-completion-decision-probe.test.js
node --test --test-name-pattern='V0.29.52 completion probe is decision-only' test/deployment.test.js
node --test --test-name-pattern='V0.29.50 completion probe' test/managed-loop.test.js test/proxy-server.test.js


# V0.29.53 authoritative LANG_PROCESSOR_ENABLED contract
test -f change_log/V0.29.53-更新說明.md
test -f change_log/V0.29.53-實作與驗證報告.md
grep -Fq 'V0.29.53 Authoritative LANG_PROCESSOR_ENABLED' README.md
grep -Fq 'false disables both external and Base-model language repair' .env.example
grep -Fq 'if (!config.langProcessor?.enabled) return response;' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.53' test/proxy-server.test.js test/deployment.test.js test/version.test.js


# V0.29.54 conservative one-shot Completion Probe contract
test -f change_log/V0.29.54-更新說明.md
test -f change_log/V0.29.54-實作與驗證報告.md
grep -Fq 'V0.29.54 Conservative One-Shot Completion Probe' README.md
grep -Fq 'Default to COMPLETE' src/proxy/managed-loop.js
grep -Fq 'completionContinuationPending' src/proxy/managed-loop.js
grep -Fq 'completion_probe_continuation_declined' src/proxy/managed-loop.js
grep -Fq 'main_end_turn_without_tool' src/proxy/managed-loop.js
grep -Fq 'completion_probe_continuation_suppressed' src/proxy/managed-loop.js
grep -Fq "reason: 'round_budget'" src/proxy/managed-loop.js
node --test test/v02954-completion-probe-one-shot.test.js
node --test --test-name-pattern='V0.29.54' test/deployment.test.js test/version.test.js


# V0.29.55 malformed tool-input bounded recovery contract
test -f change_log/V0.29.55-更新說明.md
test -f change_log/V0.29.55-實作與驗證報告.md
grep -Fq 'V0.29.55 Malformed Tool-Input Bounded Recovery' README.md
grep -Fq "return 'malformed_json'" src/proxy/managed-loop.js
grep -Fq 'managed_tool_malformed_recovery_exhausted' src/proxy/managed-loop.js
grep -Fq 'managed_tool_malformed_recovery_exhausted' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.55' test/managed-loop.test.js test/proxy-server.test.js test/deployment.test.js test/version.test.js


# V0.29.68 shared media/model progress timeline contract
grep -Fq 'V0.29.68 Unified Image/PDF Progress Timeline' README.md
grep -Fq 'timelineDetails(details = {})' src/proxy/media-progress.js
grep -Fq 'details.media_timeline === true' src/proxy/progress.js
node --test test/v02968-media-timeline.test.js test/v02968-media-http.test.js

# V0.29.69 per-route compact/visual policies and protocol boundary
test -f docs/MODEL_ROUTE_POLICIES_v0.29.69.md
test -f change_log/V0.29.69-實作與驗證報告.md
grep -Fq 'V0.29.69 Per-Route Compact and Visual Policies' README.md
node --test test/v02969-route-policies.test.js test/v02969-route-http.test.js

# V0.29.70 timeline-only visible progress; keep legacy history compatibility.
grep -Fq 'V0.29.70 Timeline-Only Visible Progress' README.md
node --test test/v02970-timeline-only.test.js
node --test --test-name-pattern='V0.29.70' test/v02969-route-http.test.js

# V0.29.71 per-request visible progress timezone (independent of Runtime Clock).
grep -Fq 'V0.29.71 MODEL_RESPONSE_TIMEZONE — Progress Clock' README.md
grep -q '^MODEL_RESPONSE_TIMEZONE=$' .env.example
grep -Fq 'MODEL_RESPONSE_TIMEZONE: ${MODEL_RESPONSE_TIMEZONE:-}' compose.yaml
grep -Fq "event: 'model_response_timezone_invalid'" src/index.js
grep -Fq 'modelResponseTimezone: config.modelResponseTimezone' src/services/proxy-server.js
test -f docs/MODEL_RESPONSE_TIMEZONE_v0.29.71.md
test -f change_log/V0.29.71-進度顯示時區_實作與驗證報告.md
node --test test/v02971-progress-timezone.test.js

# V0.29.72 OpenAI Thinking/Effort bridge, optional vLLM budget, and streaming tool safety.
grep -q '^VLLM_OPENAI_THINKING_BUDGET_ENABLED=false$' .env.example
grep -Fq 'VLLM_OPENAI_THINKING_BUDGET_ENABLED: ${VLLM_OPENAI_THINKING_BUDGET_ENABLED:-false}' compose.yaml
grep -Fq 'thinking_budget_enabled' src/proxy/model-router.js
grep -Fq "out.reasoning_effort = selectedEffort" src/services/openai-upstream-adapter.js
grep -Fq "'vllm' : 'none'" src/services/openai-upstream-adapter.js
test -f docs/OPENAI_REASONING_BRIDGE_v0.29.72.md
test -f change_log/V0.29.72-OpenAI推理參數轉換_實作與驗證報告.md
node --test test/v02972-openai-reasoning.test.js

# V0.29.73 OpenAI vendor-specific per-route thinking budget fields.
grep -Fq 'thinking_budget_format' src/proxy/model-router.js
grep -Fq "'tensorfold' ? 'thinking_budget' : 'thinking_token_budget'" src/services/openai-upstream-adapter.js
grep -Fq 'thinkingBudgetFormat: selectedRoute.thinkingBudgetFormat' src/services/proxy-server.js
grep -Fq 'thinking_budget_format' .env.example
test -f docs/TENSORFOLD_THINKING_BUDGET_v0.29.73.md
test -f change_log/V0.29.73-TensorFold_Thinking_Budget_實作與驗證報告.md

# V0.29.74/87: preserve text-only system/developer history in place (no hoisting).
grep -Fq "if (msg.role === 'system' || msg.role === 'developer')" src/services/openai-upstream-adapter.js
grep -Fq 'messages.push({ role: msg.role, content: systemMessageText(msg.content) })' src/services/openai-upstream-adapter.js
! grep -Fq "messages.unshift({ role: 'system'" src/services/openai-upstream-adapter.js
test -f change_log/V0.29.74-OpenAI_System_Role_修正與驗證.md
node --test --test-name-pattern='V0.29.74' test/openai-upstream-adapter.test.js test/openai-http-integration.test.js

# V0.29.75: authenticate ingress before model/tool work; isolate backend credentials.
test -f src/proxy/api-auth.js
test -f docs/PROXY_API_AUTH_v0.29.75.md
test -f change_log/V0.29.75-API_Key_驗證與憑證隔離.md
grep -q '^PROXY_AUTH_ENABLED=$' .env.example
grep -q '^PROXY_API_KEY=$' .env.example
node --test --test-name-pattern='V0.29.75' test/proxy-auth.test.js test/statusline-client.test.js test/deployment.test.js

# V0.29.76: one router for model discovery and both client API protocols.
test -f docs/UNIFIED_API_ROUTING_v0.29.76.md
test -f src/services/chat-completions.js
test -f src/services/openai-client-adapter.js
grep -Fq 'V0.29.76 Unified Model Catalog and Dual-API Routing' README.md
node --test test/v02976-unified-routing.test.js test/v02976-chat-stream.test.js

# V0.29.77: token counting must query the selected route, never a zero stub.
test -f src/services/token-count.js
test -f docs/TOKEN_COUNT_ROUTING_v0.29.77.md
! grep -Fq 'approximateTokenCount' src/services/proxy-server.js
grep -Fq 'countOpenAIInputTokens' src/services/proxy-server.js
node --test test/v02977-token-routing.test.js test/v02977-token-prompt.test.js

# V0.29.78: Native Vision must handle MCP tool-result and Read(PDF) page images on Base fallback.
test -f docs/NATIVE_VISION_BASE_FALLBACK_v0.29.78.md
test -f change_log/V0.29.78-Native_Vision_MCP_修正與驗證.md
grep -Fq 'V0.29.78 Native Vision Consistency for Base Fallback and MCP Images' README.md
grep -Fq 'const nativePdfEvidence = mediaConfig.nativePdfPassthrough === true' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.78' test/v02969-route-http.test.js test/v02969-route-policies.test.js test/native-vision-routing.test.js

# v0.29.79 Tool Reference validation and compatibility suite
test -f src/proxy/tool-reference-compat.js
node --test test/v02979-tool-reference.test.js test/v02979-router-mode.test.js test/v02979-tool-reference-http.test.js


# v0.29.80 routed /v1/messages responses must expose the client alias, never the physical backend model.
test -f docs/ROUTED_RESPONSE_MODEL_ALIAS_v0.29.80.md
grep -Fq 'restoreRoutedClientModel' src/services/proxy-server.js
node --test test/v02980-response-model-alias.test.js

# V0.29.81: stateless vLLM media-history normalization.
test -f src/proxy/media-provenance.js
test -f src/proxy/media-history-normalizer.js
test -f docs/MEDIA_HISTORY_NORMALIZATION_v0.29.81.md
test -f change_log/V0.29.81-無狀態媒體歷史正規化_實作與驗證.md
grep -q '^MEDIA_HISTORY_NORMALIZATION_ENABLED=false$' .env.example
grep -q '^MEDIA_HISTORY_MAX_PATH_IMAGES=4$' .env.example
! grep -Eq 'node:fs|writeFile|mkdir|MEDIA_HISTORY_(METADATA|CACHE)_(DIR|PATH)' src/proxy/media-history-normalizer.js
node --test test/v02981-media-history-normalizer.test.js test/v02981-media-history-http.test.js


# V0.29.82: cache-stable interaction-scoped runtime context.
test -f docs/RUNTIME_CONTEXT_CACHE_STABILITY_v0.29.82.md
test -f change_log/V0.29.82-Runtime_Context_Prefix_Cache_實作與驗證.md
grep -Fq '[VCC_CONTEXT_META_V1 local_time=' src/proxy/runtime-clock.js
grep -Fq 'RuntimeClockRegistry' src/proxy/runtime-clock.js
grep -Fq 'RuntimeClockRegistry' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.82' test/v02982-runtime-context.test.js test/v02982-runtime-context-http.test.js test/proxy-server.test.js


# V0.29.83: remove the server-owned first-connection banner only.
test -f docs/NO_STARTUP_BANNER_v0.29.83.md
test -f change_log/V0.29.83-首次連線版本宣告移除_實作與驗證.md
! grep -Fq 'formatStartupBanner' src/services/proxy-server.js
! grep -Fq 'maybeShowStartupBanner' src/services/proxy-server.js
! grep -Fq 'onBeforeFirstVisible:' src/services/proxy-server.js
grep -Fq 'formatRuntimeStatusLine' src/services/proxy-server.js
node --test --test-name-pattern='V0.29.83' test/v02983-no-startup-banner.test.js test/proxy-server.test.js test/deployment.test.js

# V0.29.84: total image budget (including non-rereadable images and rendered PDFs).
grep -q '^MEDIA_HISTORY_MAX_TOTAL_IMAGES=8$' .env.example
test -f docs/MEDIA_HISTORY_TOTAL_BUDGET_v0.29.84.md
test -f change_log/V0.29.84-圖片總量與歷史標記_實作與驗證.md
node --test --test-name-pattern='V0.29.84' test/v02984-image-budget.test.js test/v02969-route-http.test.js

# V0.29.85: concrete client aliases, wildcard policies, and genuine safeguards transport.
test -f src/services/safeguards-pass-through.js
test -f docs/ROUTE_PATTERNS_AND_SAFEGUARDS_v0.29.85.md
test -f change_log/V0.29.85-路由萬用字元與Safeguards_實作與驗證.md
node --test test/v02985-model-route-patterns.test.js test/v02985-route-http.test.js test/v02985-safeguards.test.js test/v02985-safeguards-http.test.js

# V0.29.86: independent local reviewer and pre-execution safeguards.
test -f src/services/safeguards-reviewer.js
test -f src/services/safeguards-session.js
test -f docs/LOCAL_SAFEGUARDS_v0.29.86.md
test -f change_log/V0.29.86-本地Safeguards審查.md
for name in SAFEGUARDS_MODE SAFEGUARDS_REVIEW_URL SAFEGUARDS_REVIEW_MODEL SAFEGUARDS_REVIEW_PROTOCOL SAFEGUARDS_REVIEW_API_KEY SAFEGUARDS_REVIEW_TIMEOUT_MS SAFEGUARDS_REVIEW_MAX_TOKENS SAFEGUARDS_REVIEW_MAX_CONCURRENT SAFEGUARDS_REVIEW_MAX_QUEUE SAFEGUARDS_REVIEW_QUEUE_TIMEOUT_MS SAFEGUARDS_REVIEW_MAX_INPUT_CHARS SAFEGUARDS_REVIEW_MAX_RESPONSE_BYTES SAFEGUARDS_REVIEW_TRANSCRIPT_CHAR_BUDGET SAFEGUARDS_REVIEW_TRANSCRIPT_ENTRY_CHAR_LIMIT SAFEGUARDS_REVIEW_TOOL_RESULT_CHAR_LIMIT; do
  grep -q "^${name}=" .env.example
  grep -q "^      ${name}:" compose.yaml
done
node --test test/v02986-safeguards-config.test.js test/v02986-safeguards-reviewer.test.js test/v02986-safeguards-session.test.js test/v02986-safeguards-managed.test.js test/v02986-safeguards-http.test.js test/v02986-safeguards-pass-through.test.js

# V0.29.87: backend-agnostic prefix stabilization and preserved instruction roles.
test -f src/proxy/prefix-stabilizer.js
test -f src/proxy/system-message-text.js
test -f docs/PREFIX_STABILIZATION_v0.29.87.md
test -f change_log/V0.29.87-Prefix_Stabilizer.md
grep -q '^PREFIX_STABILIZATION_ENABLED=true$' .env.example
grep -q '^PREFIX_STABILIZATION_MODE=safe$' .env.example
grep -q '^      PREFIX_STABILIZATION_ENABLED:' compose.yaml
grep -q '^      PREFIX_STABILIZATION_MODE:' compose.yaml
node --test test/v02987-prefix-stabilizer.test.js test/v02987-prefix-http.test.js

# V0.29.90: independent Compact output budget and explicit truncation fallback.
grep -q '^COMPACT_MAX_OUTPUT_TOKENS=0$' .env.example
grep -Fq 'COMPACT_MAX_OUTPUT_TOKENS: ${COMPACT_MAX_OUTPUT_TOKENS:-0}' compose.yaml
test -f docs/COMPACT_TOKEN_BUDGET_v0.29.90.md
test -f change_log/V0.29.90-Compact_Token_Budget.md
! grep -Fq 'MAX_OUTPUT_TOKENS = 16384' src/services/context-compact-client.js
node --test test/v02990-compact-budget.test.js

# V0.29.91: result-loop advice and wire attribution.
test -f docs/RESULT_LOOP_PREFIX_DIAGNOSTICS_v0.29.91.md
test -f change_log/V0.29.91-Result_Loop_Prefix_Diagnostics.md
for name in TOOL_RESULT_LOOP_ENABLED TOOL_RESULT_LOOP_MODE TOOL_RESULT_LOOP_WARNING_COUNT TOOL_RESULT_LOOP_MAX_NOTICES PREFIX_DIAGNOSTICS_ENABLED PREFIX_DIAGNOSTICS_IGNORE_APPEND_ONLY PREFIX_CAPTURE_ENABLED PREFIX_CAPTURE_DIR PREFIX_CAPTURE_MAX_MB PREFIX_CAPTURE_RETENTION_DAYS; do
  grep -q "^${name}=" .env.example
  grep -q "^      ${name}:" compose.yaml
done
node --test test/v02991-result-loop.test.js
