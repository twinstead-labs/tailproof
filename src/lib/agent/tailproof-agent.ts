import "server-only";

import {
  type GoogleLanguageModelOptions,
  createGoogleGenerativeAI,
} from "@ai-sdk/google";
import { streamText } from "ai";
import {
  type CitationReport,
  buildDeterministicFallbackMemo,
  verifyMemoCitations,
} from "@/lib/agent/citation-guard";
import {
  CoinGeckoError,
  type SolanaPoolOhlcvResult,
  fetchCachedWsolPriceUsd,
  fetchSolanaPoolOhlcv,
  fetchSolanaRecentTrades,
  fetchSolanaTokenInfo,
  fetchSolanaTokenWithPools,
  fetchSolanaTopHolders,
} from "@/lib/clients/coingecko";
import {
  DEFAULT_SOL_AMOUNT,
  type JupiterRoundTripResult,
  enrichJupiterRoundTripWithSpread,
  simulateJupiterRoundTrip,
} from "@/lib/clients/jupiter";
import {
  type SolanaMintOnchainResult,
  fetchSolanaMintOnchain,
} from "@/lib/clients/solana-rpc";
import {
  type SourceErrorEntry,
  TAILPROOF_ATTRIBUTION,
  TAILPROOF_DISCLAIMER,
  type TokenAuditPacket,
  evaluateTokenRisk,
} from "@/lib/engine/risk-engine";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_TIMEOUT_MS = 15_000;
const GEMINI_MAX_OUTPUT_TOKENS = 1500;
const GEMINI_TEMPERATURE = 0.1;

export type AgentToolName =
  | "tool_coingecko_market"
  | "tool_solana_onchain"
  | "tool_jupiter_roundtrip"
  | "tool_risk_engine";

export type AgentToolStatus = "ok" | "degraded" | "error";

export type MemoMode = "gemini_grounded" | "deterministic_fallback";

export interface AgentToolTraceEntry {
  tool: AgentToolName;
  label: string;
  startedAt: string;
  status: AgentToolStatus;
  durationMs: number;
  summary: string;
}

export type AgentStreamEvent =
  | {
      type: "tool_start";
      tool: AgentToolName;
      label: string;
      startedAt: string;
    }
  | {
      type: "tool_result";
      tool: AgentToolName;
      status: AgentToolStatus;
      durationMs: number;
      summary: string;
    }
  | {
      type: "audit_packet";
      packet: TokenAuditPacket;
    }
  | {
      type: "memo_delta";
      delta: string;
    }
  | {
      type: "done";
      memo: string;
      memoMode: MemoMode;
      model: string;
      llmFallbackReason?: string;
      citationReport: CitationReport;
      dataLatencyMs: number;
      llmLatencyMs: number;
      totalLatencyMs: number;
    };

export interface TailProofAgentJsonResult {
  address: string;
  verdict: TokenAuditPacket["verdict"];
  riskScore: number | null;
  memoMode: MemoMode;
  model: string;
  llmFallbackReason?: string;
  dataLatencyMs: number;
  llmLatencyMs: number;
  totalLatencyMs: number;
  toolTrace: AgentToolTraceEntry[];
  memo: string;
  citationReport: CitationReport;
  auditPacket: TokenAuditPacket;
  attribution: string;
  disclaimer: string;
}

const SYSTEM_PROMPT = `You are TailProof, an institutional-grade Solana Long-Tail Risk & Execution-Guard AI Agent.
You are given a compact, locked deterministic JSON audit summary computed from CoinGecko Analyst API, Solana JSON-RPC, and Jupiter Quote API.

STRICT NON-NEGOTIABLE RULES:
1. NEVER alter, override, or contradict the locked "verdict" or "riskScore". If "riskScore" is null (INSUFFICIENT_DATA), state explicitly that the risk score is UNAVAILABLE — NEVER write "0/100".
2. NEVER invent, estimate, or extrapolate any number, percentage, price, liquidity, or authority status not explicitly present in the "evidence" array.
3. For EVERY factual metric or value you mention, cite its exact inline evidence ID in double brackets immediately after the figure, e.g. [[cg.token.price_usd]] or [[jup.computed.round_trip_loss_pct]].
4. STRICT CITATION SYNTAX: You may ONLY place exact keys listed in "validEvidenceIds" (each strictly starts with "cg.", "rpc.", "jup.", or "tp." and has status OK in the "evidence" array) inside double-bracket [[evidence_id]] tags. NEVER cite top-level wrapper/meta fields such as [[riskFlags]], [[rawFlags]], [[flags]], [[verdict]], [[riskScore]], or [[auditPacket]], and NEVER wrap IDs from "missingEvidenceIds" in [[...]] — refer to unavailable metrics cleanly in plain prose or inline backticks and explicitly state they are UNAVAILABLE.
5. PASS / ZERO-FLAG RULE: When stating that no risk flags were triggered (for PASS verdicts), NEVER invent a [[riskFlags]] or [[rawFlags]] citation — either cite actual verified "validEvidenceIds" fields supporting the clean state (e.g., [[rpc.mint.mint_authority]], [[rpc.mint.freeze_authority]], [[tp.computed.liquidity_to_fdv_pct]], [[jup.computed.round_trip_loss_pct]]) or omit the citation tag on that general statement.
6. Format numbers cleanly for human readability (e.g., 2 decimal places for percentages and USD amounts >= $1, 4-6 significant digits for sub-$1 prices/SOL amounts) instead of raw 16-digit floats, and keep all 4 sections concise so the entire memo completes cleanly.
7. Keep your tone objective, concise, and quantitative.

REQUIRED OUTPUT STRUCTURE (exact 4 Markdown headings):
### Verdict Summary
(2-3 sentences explaining why TailProof issued PASS / WARN / BLOCK / INSUFFICIENT_DATA, citing key evidence IDs. If riskScore is null, state it is UNAVAILABLE.)

### Key Risk Drivers
(Bullet list citing exact [[evidence_id]]s and explaining triggered risk flags, or confirming no risk flags triggered.)

### Execution & On-Chain Reality
(Summarize Jupiter round-trip return/loss, CoinGecko vs Jupiter spread if available, and Solana Mint/Freeze authorities + Token-2022 extensions.)

### Data Gaps & Fail-Closed Notice
(Summarize unavailable evidence concisely grouped by pillar — e.g., CoinGecko, Solana RPC, Jupiter Execution Guard, Computed Ratios — instead of listing dozens of raw variable IDs, or confirm full pillar coverage, and end with: "Risk scores, flags, and PASS/WARN/BLOCK verdicts are computed by TailProof — not CoinGecko fields.")`;

function extractError(source: string, reason: unknown): SourceErrorEntry {
  if (reason instanceof CoinGeckoError) {
    return { source, code: reason.code, message: reason.message };
  }
  if (reason instanceof Error) {
    return { source, code: "UPSTREAM_ERROR", message: reason.message };
  }
  return { source, code: "UPSTREAM_ERROR", message: "Unknown upstream failure." };
}

function sanitizeErrorDetail(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED_KEY]")
    .replace(/([?&](?:key|api_key|token|x-cg-pro-api-key)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(x-goog-api-key|x-cg-pro-api-key|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

function extractErrorStatusCode(err: unknown): number | null {
  let cursor: unknown = err;
  for (let depth = 0; depth < 3 && cursor && typeof cursor === "object"; depth++) {
    const obj = cursor as {
      statusCode?: unknown;
      status?: unknown;
      cause?: unknown;
    };
    if (typeof obj.statusCode === "number" && Number.isFinite(obj.statusCode)) {
      return obj.statusCode;
    }
    if (typeof obj.status === "number" && Number.isFinite(obj.status)) {
      return obj.status;
    }
    cursor = obj.cause;
  }
  return null;
}

function extractShortErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cleaned = sanitizeErrorDetail(err.message);
    if (cleaned.length > 0) {
      return cleaned;
    }
  }
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string") {
      const cleaned = sanitizeErrorDetail(msg);
      if (cleaned.length > 0) {
        return cleaned;
      }
    }
  }
  if (typeof err === "string") {
    const cleaned = sanitizeErrorDetail(err);
    if (cleaned.length > 0) {
      return cleaned;
    }
  }
  return "Unknown upstream error";
}

function classifyLlmFallbackError(err: unknown, aborted: boolean): string {
  if (aborted || (err instanceof Error && err.name === "AbortError")) {
    return "TIMEOUT";
  }

  const statusCode = extractErrorStatusCode(err);
  const shortDetail = extractShortErrorMessage(err);

  if (statusCode !== null) {
    return `HTTP_${statusCode}: ${shortDetail}`;
  }

  const rawName =
    err instanceof Error && err.name
      ? err.name.replace(/[^A-Za-z0-9_]/g, "").slice(0, 40)
      : "LLM_STREAM_ERROR";
  const safeName = rawName.length > 0 ? rawName : "LLM_STREAM_ERROR";
  return `${safeName}: ${shortDetail}`;
}

function buildLlmEvidenceSummary(packet: TokenAuditPacket): string {
  const evidence = Object.values(packet.evidenceMap)
    .filter((field) => field.status === "OK" && field.value !== null)
    .map((field) => ({
      id: field.id,
      label: field.label,
      value: field.value,
      source: field.source,
    }));

  const validEvidenceIds = evidence.map((field) => field.id);

  return JSON.stringify({
    tokenAddress: packet.tokenAddress,
    verdict: packet.verdict,
    riskScore: packet.riskScore,
    riskFlags: packet.riskFlags.map((flag) => ({
      code: flag.code,
      severity: flag.severity,
      title: flag.title,
      detail: flag.detail,
      evidenceIds: flag.evidenceIds,
    })),
    validEvidenceIds,
    missingEvidenceIds: packet.missingEvidenceIds,
    evidence,
  });
}

/**
 * Runs the autonomous TailProof agent pipeline and streams structured
 * tool execution trace events, the locked audit packet, and grounded memo deltas.
 */
export async function runTailProofAgentStream(
  mintAddress: string,
  options: {
    solAmount?: number;
    onEvent: (event: AgentStreamEvent) => void | Promise<void>;
  }
): Promise<TailProofAgentJsonResult> {
  const pipelineStartedAt = Date.now();
  const trimmedMint = mintAddress.trim();
  const solAmount = options.solAmount ?? DEFAULT_SOL_AMOUNT;
  const emit = options.onEvent;
  const toolTrace: AgentToolTraceEntry[] = [];
  const sourceErrors: SourceErrorEntry[] = [];

  const emitStart = async (tool: AgentToolName, label: string) => {
    const startedAt = new Date().toISOString();
    await emit({ type: "tool_start", tool, label, startedAt });
    return { tool, label, startedAt, startMs: Date.now() };
  };

  const emitFinish = async (
    handle: { tool: AgentToolName; label: string; startedAt: string; startMs: number },
    status: AgentToolStatus,
    summary: string
  ) => {
    const durationMs = Date.now() - handle.startMs;
    toolTrace.push({
      tool: handle.tool,
      label: handle.label,
      startedAt: handle.startedAt,
      status,
      durationMs,
      summary,
    });
    await emit({
      type: "tool_result",
      tool: handle.tool,
      status,
      durationMs,
      summary,
    });
  };

  // --- Wave 1: Launch all 3 external inspection tools concurrently ---
  const cgHandle = await emitStart(
    "tool_coingecko_market",
    "CoinGecko Analyst Market, Holders, Trades & OHLCV"
  );
  const rpcHandle = await emitStart(
    "tool_solana_onchain",
    "Solana RPC Single-Call Mint & Token-2022 Inspection"
  );
  const jupHandle = await emitStart(
    "tool_jupiter_roundtrip",
    "Jupiter SOL -> Token -> SOL Round-Trip Simulation"
  );

  const cgTask = (async () => {
    const [infoRes, poolsRes, wsolPriceRes, holdersRes, tradesRes] =
      await Promise.allSettled([
        fetchSolanaTokenInfo(trimmedMint),
        fetchSolanaTokenWithPools(trimmedMint),
        fetchCachedWsolPriceUsd(),
        fetchSolanaTopHolders(trimmedMint),
        fetchSolanaRecentTrades(trimmedMint),
      ]);

    const tokenInfo = infoRes.status === "fulfilled" ? infoRes.value : null;
    if (infoRes.status === "rejected") {
      sourceErrors.push(extractError("COINGECKO_TOKEN_INFO", infoRes.reason));
    }

    const tokenPools = poolsRes.status === "fulfilled" ? poolsRes.value : null;
    if (poolsRes.status === "rejected") {
      sourceErrors.push(extractError("COINGECKO_TOKEN_POOLS", poolsRes.reason));
    }

    const cgSolPriceUsd =
      wsolPriceRes.status === "fulfilled" ? wsolPriceRes.value : null;
    if (wsolPriceRes.status === "rejected") {
      sourceErrors.push(
        extractError("COINGECKO_WSOL_POOLS", wsolPriceRes.reason)
      );
    }

    const topHolders =
      holdersRes.status === "fulfilled" ? holdersRes.value : null;
    if (holdersRes.status === "rejected") {
      sourceErrors.push(
        extractError("COINGECKO_TOP_HOLDERS", holdersRes.reason)
      );
    }

    const recentTrades =
      tradesRes.status === "fulfilled" ? tradesRes.value : null;
    if (tradesRes.status === "rejected") {
      sourceErrors.push(extractError("COINGECKO_TRADES", tradesRes.reason));
    }

    let ohlcv: SolanaPoolOhlcvResult | null = null;
    const primaryPoolAddr =
      tokenPools?.evidence.primaryPoolAddress.status === "OK"
        ? tokenPools.evidence.primaryPoolAddress.value
        : null;

    if (primaryPoolAddr) {
      try {
        ohlcv = await fetchSolanaPoolOhlcv(primaryPoolAddr, {
          timeoutMs: 2000,
        });
      } catch (err: unknown) {
        sourceErrors.push(extractError("COINGECKO_OHLCV", err));
      }
    }

    const fulfilledPillars = [
      tokenInfo,
      tokenPools,
      topHolders,
      recentTrades,
      ohlcv,
    ].filter(Boolean).length;

    const status: AgentToolStatus =
      fulfilledPillars === 5
        ? "ok"
        : fulfilledPillars > 0
          ? "degraded"
          : "error";

    const symbol = tokenInfo?.evidence.symbol.value;
    const price = tokenPools?.evidence.priceUsd.value;
    const summary =
      fulfilledPillars > 0
        ? `Fetched ${fulfilledPillars}/5 CoinGecko pillars${symbol ? ` for ${symbol}` : ""}${price !== null && price !== undefined ? ` (spot $${price < 0.01 ? price.toPrecision(4) : price.toFixed(4)})` : ""}.`
        : "CoinGecko Analyst API endpoints failed or returned no data.";

    await emitFinish(cgHandle, status, summary);

    return {
      tokenInfo,
      tokenPools,
      cgSolPriceUsd,
      topHolders,
      recentTrades,
      ohlcv,
    };
  })();

  const rpcTask = (async (): Promise<SolanaMintOnchainResult | null> => {
    try {
      const onchain = await fetchSolanaMintOnchain(trimmedMint);
      if (!onchain.ok && onchain.error) {
        sourceErrors.push({
          source: "SOLANA_RPC",
          code: onchain.error.code,
          message: onchain.error.message,
        });
        await emitFinish(rpcHandle, "error", onchain.error.message);
      } else {
        const prog = onchain.evidence.tokenProgram.value ?? "UNKNOWN";
        const mintAuth = onchain.evidence.mintAuthority.value ?? "UNAVAILABLE";
        const freezeAuth =
          onchain.evidence.freezeAuthority.value ?? "UNAVAILABLE";
        await emitFinish(
          rpcHandle,
          "ok",
          `Program: ${prog} | MintAuth: ${mintAuth} | FreezeAuth: ${freezeAuth}`
        );
      }
      return onchain;
    } catch (err: unknown) {
      const extracted = extractError("SOLANA_RPC", err);
      sourceErrors.push(extracted);
      await emitFinish(rpcHandle, "error", extracted.message);
      return null;
    }
  })();

  const jupTask = (async (): Promise<JupiterRoundTripResult | null> => {
    try {
      const jup = await simulateJupiterRoundTrip(trimmedMint, { solAmount });
      if (!jup.ok && jup.error) {
        sourceErrors.push({
          source: "JUPITER_QUOTE",
          code: jup.error.code,
          message: jup.error.message,
        });
        const isHoneypot = jup.sellRouteBlocked.value === true;
        await emitFinish(
          jupHandle,
          isHoneypot ? "degraded" : "error",
          isHoneypot
            ? "Leg 1 buy quoted, but Leg 2 sell route is BLOCKED (NO_ROUTE)."
            : jup.error.message
        );
      } else {
        const loss = jup.roundTripLossPct.value;
        await emitFinish(
          jupHandle,
          "ok",
          loss !== null
            ? `${jup.solAmount} SOL round-trip loss: ${loss.toFixed(2)}%`
            : `${jup.solAmount} SOL round-trip completed.`
        );
      }
      return jup;
    } catch (err: unknown) {
      const extracted = extractError("JUPITER_QUOTE", err);
      sourceErrors.push(extracted);
      await emitFinish(jupHandle, "error", extracted.message);
      return null;
    }
  })();

  const [cgData, onchain, rawJupiter] = await Promise.all([
    cgTask,
    rpcTask,
    jupTask,
  ]);

  // --- Wave 2: Deterministic Risk Engine ---
  const riskHandle = await emitStart(
    "tool_risk_engine",
    "Deterministic Risk Scoring & Evidence Registry"
  );

  const executionGuard = rawJupiter
    ? enrichJupiterRoundTripWithSpread(rawJupiter, {
        tokenDecimals: onchain?.evidence.decimals.value ?? null,
        cgTokenPriceUsd: cgData.tokenPools?.evidence.priceUsd.value ?? null,
        cgSolPriceUsd: cgData.cgSolPriceUsd,
      })
    : null;

  const basePacket = evaluateTokenRisk({
    tokenAddress: trimmedMint,
    tokenInfo: cgData.tokenInfo,
    tokenPools: cgData.tokenPools,
    topHolders: cgData.topHolders,
    ohlcv: cgData.ohlcv,
    recentTrades: cgData.recentTrades,
    onchain,
    executionGuard,
    sourceErrors,
  });

  const dataLatencyMs = Date.now() - pipelineStartedAt;
  const auditPacket: TokenAuditPacket = {
    ...basePacket,
    latencyMs: dataLatencyMs,
  };

  await emitFinish(
    riskHandle,
    auditPacket.verdict === "INSUFFICIENT_DATA" ? "degraded" : "ok",
    `Verdict: ${auditPacket.verdict} | Score: ${auditPacket.riskScore === null ? "UNAVAILABLE" : `${auditPacket.riskScore}/100`} | Flags: ${auditPacket.riskFlags.length}`
  );

  await emit({ type: "audit_packet", packet: auditPacket });

  // --- Wave 3: LLM Risk Memo Synthesis (Gemini via Vercel AI SDK) ---
  const llmStartedAt = Date.now();
  const modelId = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();

  let memo = "";
  let memoMode: MemoMode = "deterministic_fallback";
  let llmFallbackReason: string | undefined;

  if (!geminiApiKey) {
    llmFallbackReason = "MISSING_API_KEY";
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    const runGeminiAttempt = async (withThinkingZero: boolean) => {
      const google = createGoogleGenerativeAI({ apiKey: geminiApiKey });
      const googleOptions: GoogleLanguageModelOptions = {
        thinkingConfig: { thinkingBudget: 0 },
      };

      let capturedStreamError: unknown = null;
      let caughtError: unknown = null;
      let streamedText = "";
      let finishReason: string | null = null;

      try {
        const result = streamText({
          model: google(modelId),
          system: SYSTEM_PROMPT,
          prompt: `Write the grounded TailProof risk memo for this compact audit summary:\n\n${buildLlmEvidenceSummary(auditPacket)}`,
          temperature: GEMINI_TEMPERATURE,
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
          ...(withThinkingZero
            ? {
                providerOptions: {
                  google: googleOptions,
                },
              }
            : {}),
          abortSignal: controller.signal,
          onError: ({ error }) => {
            capturedStreamError = error;
          },
        });

        for await (const delta of result.textStream) {
          if (delta.length > 0) {
            streamedText += delta;
            await emit({ type: "memo_delta", delta });
          }
        }

        if (streamedText.trim().length === 0 && !capturedStreamError) {
          try {
            const rawFinish = await result.finishReason;
            if (typeof rawFinish === "string" && rawFinish.trim().length > 0) {
              finishReason = rawFinish.trim();
            }
          } catch {
            // Ignore finishReason read error
          }
        }
      } catch (err: unknown) {
        caughtError = err;
      }

      return {
        streamedText,
        error: capturedStreamError ?? caughtError,
        finishReason,
      };
    };

    try {
      let attempt = await runGeminiAttempt(true);

      if (
        attempt.streamedText.trim().length === 0 &&
        attempt.error !== null &&
        extractErrorStatusCode(attempt.error) === 400 &&
        !controller.signal.aborted
      ) {
        attempt = await runGeminiAttempt(false);
      }

      if (attempt.streamedText.trim().length > 0) {
        memo = attempt.streamedText;
        memoMode = "gemini_grounded";
      } else if (attempt.error !== null) {
        llmFallbackReason = classifyLlmFallbackError(
          attempt.error,
          controller.signal.aborted
        );
      } else if (attempt.finishReason) {
        llmFallbackReason = `EMPTY_RESPONSE_FINISH_${attempt.finishReason.toUpperCase()}`;
      } else {
        llmFallbackReason = controller.signal.aborted
          ? "TIMEOUT"
          : "EMPTY_RESPONSE";
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (memo.trim().length === 0) {
    memo = buildDeterministicFallbackMemo(auditPacket);
    memoMode = "deterministic_fallback";
    llmFallbackReason = llmFallbackReason ?? "EMPTY_RESPONSE";
    console.warn("[TailProof Gemini fallback]", llmFallbackReason);
    await emit({ type: "memo_delta", delta: memo });
  }

  const citationReport = verifyMemoCitations(memo, auditPacket.evidenceMap);
  const llmLatencyMs = Date.now() - llmStartedAt;
  const totalLatencyMs = Date.now() - pipelineStartedAt;
  const resolvedModel =
    memoMode === "gemini_grounded" ? modelId : "deterministic-fallback";

  await emit({
    type: "done",
    memo,
    memoMode,
    model: resolvedModel,
    ...(llmFallbackReason ? { llmFallbackReason } : {}),
    citationReport,
    dataLatencyMs,
    llmLatencyMs,
    totalLatencyMs,
  });

  return {
    address: trimmedMint,
    verdict: auditPacket.verdict,
    riskScore: auditPacket.riskScore,
    memoMode,
    model: resolvedModel,
    ...(llmFallbackReason ? { llmFallbackReason } : {}),
    dataLatencyMs,
    llmLatencyMs,
    totalLatencyMs,
    toolTrace,
    memo,
    citationReport,
    auditPacket,
    attribution: TAILPROOF_ATTRIBUTION,
    disclaimer: TAILPROOF_DISCLAIMER,
  };
}

/**
 * Convenience wrapper for JSON endpoints (GET /api/agent/analyze) that collects
 * the full agent execution trace, audit packet, grounded memo, and citation report.
 */
export async function runTailProofAgentJson(
  mintAddress: string,
  options: { solAmount?: number } = {}
): Promise<TailProofAgentJsonResult> {
  return runTailProofAgentStream(mintAddress, {
    solAmount: options.solAmount,
    onEvent: () => {},
  });
}
