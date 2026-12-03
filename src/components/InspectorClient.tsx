"use client";

import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  Layers,
  Link2,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { EvidenceDrawer } from "@/components/EvidenceDrawer";
import { GroundedMemo } from "@/components/GroundedMemo";
import { OhlcvChart } from "@/components/OhlcvChart";
import { ProgramBadge, VerdictBadge } from "@/components/VerdictBadge";
import type { CitationReport } from "@/lib/agent/citation-guard";
import type {
  AgentStreamEvent,
  AgentToolName,
  AgentToolStatus,
  MemoMode,
} from "@/lib/agent/tailproof-agent";
import type { TokenAuditPacket } from "@/lib/engine/risk-engine";
import {
  formatPct,
  formatRelativeTime,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import type {
  AuditLedgerEntry,
  EvidenceField,
  RiskSeverity,
} from "@/lib/types/evidence";

const DEFAULT_INSPECT_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SIM_SIZES = [0.5, 1, 5] as const;

const JUDGE_SAMPLES = [
  {
    label: "JUP (SPL Blue-Chip)",
    address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  },
  {
    label: "PYUSD (Token-2022)",
    address: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  },
  {
    label: "Invalid / Non-Mint",
    address: "11111111111111111111111111111111",
  },
];

interface ToolTraceUiState {
  tool: AgentToolName;
  label: string;
  state: "pending" | "running" | "done";
  status?: AgentToolStatus;
  durationMs?: number;
  summary?: string;
}

const INITIAL_TRACE: Record<AgentToolName, ToolTraceUiState> = {
  tool_coingecko_market: {
    tool: "tool_coingecko_market",
    label: "CoinGecko Analyst",
    state: "pending",
  },
  tool_solana_onchain: {
    tool: "tool_solana_onchain",
    label: "Solana RPC (1x)",
    state: "pending",
  },
  tool_jupiter_roundtrip: {
    tool: "tool_jupiter_roundtrip",
    label: "Jupiter Round-Trip",
    state: "pending",
  },
  tool_risk_engine: {
    tool: "tool_risk_engine",
    label: "Risk Engine",
    state: "pending",
  },
};

interface AuditSessionState {
  key: string;
  trace: Record<AgentToolName, ToolTraceUiState>;
  auditPacket: TokenAuditPacket | null;
  memo: string;
  isStreaming: boolean;
  memoMode: MemoMode | null;
  model: string | null;
  llmFallbackReason?: string;
  citationReport: CitationReport | null;
  dataLatencyMs: number | null;
  llmLatencyMs: number | null;
  totalLatencyMs: number | null;
  streamError: string | null;
}

function createFreshSession(key: string): AuditSessionState {
  return {
    key,
    trace: {
      tool_coingecko_market: { ...INITIAL_TRACE.tool_coingecko_market },
      tool_solana_onchain: { ...INITIAL_TRACE.tool_solana_onchain },
      tool_jupiter_roundtrip: { ...INITIAL_TRACE.tool_jupiter_roundtrip },
      tool_risk_engine: { ...INITIAL_TRACE.tool_risk_engine },
    },
    auditPacket: null,
    memo: "",
    isStreaming: true,
    memoMode: null,
    model: null,
    citationReport: null,
    dataLatencyMs: null,
    llmLatencyMs: null,
    totalLatencyMs: null,
    streamError: null,
  };
}

const SEVERITY_STYLES: Record<RiskSeverity, string> = {
  CRITICAL: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  WARN: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  INFO: "border-sky-500/40 bg-sky-500/15 text-sky-300",
};

function formatSol(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "UNAVAILABLE";
  }
  return `${val.toFixed(4)} SOL`;
}

export function InspectorClient() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const rawAddress = searchParams.get("address")?.trim() || "";
  const activeAddress = rawAddress || DEFAULT_INSPECT_MINT;

  const [mintInput, setMintInput] = useState(activeAddress);
  const [solAmount, setSolAmount] = useState<number>(1);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [selectedEvidence, setSelectedEvidence] =
    useState<EvidenceField<unknown> | null>(null);
  const [activeTab, setActiveTab] = useState<"holders" | "trades">("holders");
  const [gapsOpen, setGapsOpen] = useState(false);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const [latestScouted, setLatestScouted] = useState<AuditLedgerEntry | null>(
    null
  );

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/ledger", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { entries?: AuditLedgerEntry[] } | null) => {
        if (!controller.signal.aborted && data?.entries?.[0]) {
          setLatestScouted(data.entries[0]);
        }
      })
      .catch(() => {
        // Non-fatal optional quick-sample fetch
      });
    return () => controller.abort();
  }, []);

  const auditKey = `${activeAddress}::${solAmount}::${reloadNonce}`;
  const [session, setSession] = useState<AuditSessionState>(() =>
    createFreshSession("")
  );

  // Sync URL address into input when user clicks Quick Samples or navigates
  const [prevActiveAddress, setPrevActiveAddress] = useState(activeAddress);
  if (prevActiveAddress !== activeAddress) {
    setPrevActiveAddress(activeAddress);
    setMintInput(activeAddress);
  }

  useEffect(() => {
    const controller = new AbortController();

    async function runStream() {
      // Microtask yield ensures state updates never run synchronously in effect body
      await Promise.resolve();
      if (controller.signal.aborted) return;

      setSession(createFreshSession(auditKey));

      try {
        const res = await fetch("/api/agent/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: activeAddress, solAmount }),
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          let errMessage = `Audit request failed (HTTP ${res.status})`;
          try {
            const errJson = (await res.json()) as {
              error?: { message?: string };
            };
            if (errJson.error?.message) {
              errMessage = errJson.error.message;
            }
          } catch {
            // Ignore non-JSON error body
          }
          if (controller.signal.aborted) return;
          setSession((prev) => ({
            ...prev,
            key: auditKey,
            isStreaming: false,
            streamError: errMessage,
          }));
          return;
        }

        if (!res.body) {
          throw new Error("Response stream body is empty.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const applyEvent = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line) return;

          let evt: AgentStreamEvent | { type: "error"; message: string };
          try {
            evt = JSON.parse(line) as
              | AgentStreamEvent
              | { type: "error"; message: string };
          } catch {
            return;
          }

          if (evt.type === "tool_start") {
            setSession((prev) => ({
              ...prev,
              trace: {
                ...prev.trace,
                [evt.tool]: {
                  ...prev.trace[evt.tool],
                  tool: evt.tool,
                  state: "running",
                },
              },
            }));
          } else if (evt.type === "tool_result") {
            setSession((prev) => ({
              ...prev,
              trace: {
                ...prev.trace,
                [evt.tool]: {
                  ...prev.trace[evt.tool],
                  tool: evt.tool,
                  state: "done",
                  status: evt.status,
                  durationMs: evt.durationMs,
                  summary: evt.summary,
                },
              },
            }));
          } else if (evt.type === "audit_packet") {
            setSession((prev) => ({
              ...prev,
              auditPacket: evt.packet,
            }));
          } else if (evt.type === "memo_delta") {
            setSession((prev) => ({
              ...prev,
              memo: prev.memo + evt.delta,
            }));
          } else if (evt.type === "done") {
            setSession((prev) => ({
              ...prev,
              memo: evt.memo,
              memoMode: evt.memoMode,
              model: evt.model,
              llmFallbackReason: evt.llmFallbackReason,
              citationReport: evt.citationReport,
              dataLatencyMs: evt.dataLatencyMs,
              llmLatencyMs: evt.llmLatencyMs,
              totalLatencyMs: evt.totalLatencyMs,
              isStreaming: false,
            }));
          } else if (evt.type === "error") {
            setSession((prev) => ({
              ...prev,
              isStreaming: false,
              streamError: evt.message,
            }));
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) {
            await reader.cancel().catch(() => {});
            return;
          }
          if (done) {
            buffer += decoder.decode();
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const l of lines) {
            applyEvent(l);
          }
        }

        if (buffer.trim().length > 0 && !controller.signal.aborted) {
          applyEvent(buffer);
        }

        if (!controller.signal.aborted) {
          setSession((prev) =>
            prev.isStreaming ? { ...prev, isStreaming: false } : prev
          );
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setSession((prev) => ({
          ...prev,
          key: auditKey,
          isStreaming: false,
          streamError:
            err instanceof Error ? err.message : "Failed to stream audit.",
        }));
      }
    }

    void runStream();

    return () => {
      controller.abort();
    };
  }, [activeAddress, solAmount, auditKey]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = mintInput.trim();
    if (!trimmed) return;
    if (trimmed === activeAddress) {
      setReloadNonce((n) => n + 1);
    } else {
      router.replace(`/inspect?address=${encodeURIComponent(trimmed)}`);
    }
  };

  const selectAddress = (addr: string) => {
    setMintInput(addr);
    if (addr === activeAddress) {
      setReloadNonce((n) => n + 1);
    } else {
      router.replace(`/inspect?address=${encodeURIComponent(addr)}`);
    }
  };

  const activeSession =
    session.key === auditKey ? session : createFreshSession(auditKey);
  const packet = activeSession.auditPacket;
  const evidenceMap = packet?.evidenceMap ?? {};

  const tokenName =
    packet?.pillars.tokenInfo?.evidence.name.status === "OK"
      ? packet.pillars.tokenInfo.evidence.name.value
      : null;
  const tokenSymbol =
    packet?.pillars.tokenInfo?.evidence.symbol.status === "OK"
      ? packet.pillars.tokenInfo.evidence.symbol.value
      : null;
  const tokenImageUrl =
    packet?.pillars.tokenInfo?.evidence.imageUrl.status === "OK"
      ? packet.pillars.tokenInfo.evidence.imageUrl.value
      : null;
  const tokenProgram =
    packet?.pillars.onchain?.evidence.tokenProgram.status === "OK"
      ? packet.pillars.onchain.evidence.tokenProgram.value
      : null;

  const priceField = evidenceMap["cg.token.price_usd"];
  const fdvField = evidenceMap["cg.token.fdv_usd"];
  const liqField =
    evidenceMap["cg.token.total_reserve_in_usd"]?.status === "OK"
      ? evidenceMap["cg.token.total_reserve_in_usd"]
      : evidenceMap["cg.token.primary_pool_liquidity_usd"] ??
        evidenceMap["cg.token.total_reserve_in_usd"];
  const liqToFdvField = evidenceMap["tp.computed.liquidity_to_fdv_pct"];
  const top10Field = evidenceMap["tp.computed.effective_top10_pct"];
  const gtScoreField = evidenceMap["cg.token_info.gt_score"];

  const jup = packet?.pillars.executionGuard ?? null;
  const onchain = packet?.pillars.onchain ?? null;
  const topHolders = packet?.pillars.topHolders ?? null;
  const recentTrades = packet?.pillars.recentTrades ?? null;
  const ohlcv = packet?.pillars.ohlcv ?? null;
  const primaryPoolAddr =
    packet?.pillars.tokenPools?.evidence.primaryPoolAddress.status === "OK"
      ? packet.pillars.tokenPools.evidence.primaryPoolAddress.value
      : null;

  const [linkCopied, setLinkCopied] = useState(false);

  const openEvidenceById = (id: string) => {
    const field = Object.prototype.hasOwnProperty.call(evidenceMap, id)
      ? evidenceMap[id]
      : undefined;
    if (field) {
      setSelectedEvidence(field);
    }
  };

  const handleCopyAuditLink = async () => {
    if (!packet || typeof window === "undefined") return;
    const url = `${window.location.origin}/inspect?address=${encodeURIComponent(packet.tokenAddress)}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleExportJson = () => {
    if (!packet || typeof window === "undefined") return;
    const rawSlug = tokenSymbol?.trim() || shortenAddress(packet.tokenAddress, 4, 4);
    const safeSlug =
      rawSlug.toLowerCase().replace(/[^a-z0-9_-]/g, "") ||
      packet.tokenAddress.slice(0, 8);
    const blob = new Blob([JSON.stringify(packet, null, 2)], {
      type: "application/json",
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tailproof-audit-${safeSlug}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const liqToFdvVal =
    liqToFdvField?.status === "OK" && typeof liqToFdvField.value === "number"
      ? liqToFdvField.value
      : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6">
      {/* 1. Top Command & Simulation Controls */}
      <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4 sm:p-5">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Scout &amp; Ledger</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-zinc-500">
                Jupiter Simulation Size:
              </span>
              <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                {SIM_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setSolAmount(size)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                      solAmount === size
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                    }`}
                  >
                    {size} SOL
                  </button>
                ))}
              </div>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={mintInput}
                onChange={(e) => setMintInput(e.target.value)}
                placeholder="Paste any Solana token mint address..."
                aria-label="Solana token mint address"
                className="w-full rounded-lg border border-zinc-800 bg-[#090B10] py-2.5 pl-9 pr-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:text-sm"
              />
            </div>
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 sm:text-sm"
            >
              {activeSession.isStreaming ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              <span>Run AI Audit</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-500">
              Judge Quick-Samples:
            </span>
            {JUDGE_SAMPLES.map((sample) => (
              <button
                key={sample.address}
                type="button"
                onClick={() => selectAddress(sample.address)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  activeAddress === sample.address
                    ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-200"
                    : "border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-zinc-700 hover:text-white"
                }`}
              >
                <span>{sample.label}</span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {shortenAddress(sample.address)}
                </span>
              </button>
            ))}
            {latestScouted ? (
              <button
                type="button"
                onClick={() => selectAddress(latestScouted.tokenAddress)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  activeAddress === latestScouted.tokenAddress
                    ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-200"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400/50 hover:bg-emerald-500/20"
                }`}
              >
                <span>
                  Latest Scouted Long-Tail (
                  {latestScouted.symbol ??
                    shortenAddress(latestScouted.tokenAddress)}{" "}
                  · {latestScouted.verdict})
                </span>
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* 2. Live Agent Execution Trace Strip */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            <span>Autonomous Agent Tool Trace</span>
          </div>
          {activeSession.dataLatencyMs !== null &&
          activeSession.llmLatencyMs !== null ? (
            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-300">
              Data &amp; Risk: {(activeSession.dataLatencyMs / 1000).toFixed(2)}s
              {" · "}AI Memo: {(activeSession.llmLatencyMs / 1000).toFixed(2)}s
            </span>
          ) : activeSession.totalLatencyMs !== null ? (
            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-300">
              Total: {(activeSession.totalLatencyMs / 1000).toFixed(2)}s
            </span>
          ) : activeSession.isStreaming ? (
            <span className="font-mono text-[11px] text-emerald-400">
              Streaming pipeline...
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              "tool_coingecko_market",
              "tool_solana_onchain",
              "tool_jupiter_roundtrip",
              "tool_risk_engine",
            ] as AgentToolName[]
          ).map((toolName) => {
            const t = activeSession.trace[toolName];
            return (
              <div
                key={toolName}
                className="flex flex-col justify-between gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-zinc-200">
                    {t.label}
                  </span>
                  {t.state === "running" ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      <span>Running</span>
                    </span>
                  ) : t.state === "done" && t.status ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        t.status === "ok"
                          ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                          : t.status === "degraded"
                            ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                            : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      <span>{t.status}</span>
                      {t.durationMs !== undefined ? (
                        <span className="tabular-nums opacity-85">
                          · {t.durationMs}ms
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                      Queued
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 font-mono text-[11px] text-zinc-400">
                  {t.summary ??
                    (t.state === "running"
                      ? "Executing upstream verification..."
                      : "Waiting...")}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Stream Request Error Banner */}
      {activeSession.streamError ? (
        <section className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200">
          <div className="flex items-center gap-2 font-semibold text-rose-300">
            <AlertTriangle className="h-4 w-4" />
            <span>Audit Rejected / Failed Closed</span>
          </div>
          <p className="mt-1 font-mono text-rose-200/90">
            {activeSession.streamError}
          </p>
        </section>
      ) : null}

      {/* 3. Deterministic Verdict Banner & 6 Clickable Core KPI Cards */}
      {packet ? (
        <>
          <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/45 p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              {/* Token Identity */}
              <div className="flex items-start gap-3.5">
                {tokenImageUrl && failedLogoUrl !== tokenImageUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={tokenImageUrl}
                    alt={tokenSymbol ?? "Token"}
                    onError={() => setFailedLogoUrl(tokenImageUrl)}
                    className="h-12 w-12 shrink-0 rounded-full border border-zinc-700/80 bg-zinc-950 object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-950 font-mono text-sm font-semibold text-zinc-300">
                    {(tokenSymbol ?? "?").slice(0, 3)}
                  </div>
                )}

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-semibold text-white sm:text-xl">
                      {tokenName ?? "Unverified Solana Mint"}
                    </h1>
                    {tokenSymbol ? (
                      <span className="rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-0.5 font-mono text-xs font-medium text-zinc-200">
                        ${tokenSymbol}
                      </span>
                    ) : null}
                    <ProgramBadge program={tokenProgram} />
                    {packet.issuerControlledContext ? (
                      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-300">
                        Issuer-Controlled Token-2022
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      title={packet.tokenAddress}
                      className="font-mono text-xs text-zinc-400"
                    >
                      {shortenAddress(packet.tokenAddress, 6, 6)}
                    </span>
                    <CopyButton
                      value={packet.tokenAddress}
                      label="mint address"
                    />
                    <a
                      href={`https://solscan.io/token/${encodeURIComponent(packet.tokenAddress)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px] text-zinc-400 transition-colors hover:text-emerald-400"
                    >
                      <span>Solscan</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyAuditLink()}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
                    >
                      {linkCopied ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Link2 className="h-3 w-3 text-zinc-400" />
                      )}
                      <span>{linkCopied ? "Copied" : "Copy Audit Link"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
                    >
                      <Download className="h-3 w-3 text-zinc-400" />
                      <span>Export JSON</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Verdict + Risk Gauge */}
              <div className="flex flex-wrap items-center gap-5 border-t border-zinc-800/80 pt-4 lg:border-t-0 lg:pt-0">
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    TailProof Verdict
                  </span>
                  <VerdictBadge verdict={packet.verdict} size="sm" />
                </div>

                <div className="min-w-[160px] space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Risk Score
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums text-white">
                      {packet.riskScore === null ? "—" : packet.riskScore}
                      <span className="text-xs font-normal text-zinc-500">
                        /100
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all ${
                        packet.riskScore === null
                          ? "bg-transparent"
                          : packet.verdict === "BLOCK"
                            ? "bg-rose-500"
                            : packet.verdict === "WARN"
                              ? "bg-amber-500"
                              : packet.verdict === "PASS"
                                ? "bg-emerald-500"
                                : "bg-slate-500"
                      }`}
                      style={{
                        width:
                          packet.riskScore === null
                            ? "0%"
                            : `${Math.max(4, packet.riskScore)}%`,
                      }}
                    />
                  </div>
                  {packet.riskScore === null ? (
                    <div className="font-mono text-[10px] uppercase tracking-wide text-slate-400">
                      UNAVAILABLE
                    </div>
                  ) : packet.isCriticalOverride ? (
                    <div className="font-mono text-[10px] font-medium text-rose-400">
                      Critical Flag Override
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mt-4 border-t border-zinc-800/80 pt-3 text-[11px] text-zinc-400">
              {packet.disclaimer}
            </div>
          </section>

          {/* 6 Clickable Core Metric Cards */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: "Spot Price (USD)",
                field: priceField,
                display: formatUsd(
                  priceField?.status === "OK"
                    ? (priceField.value as number | null)
                    : null
                ),
                tone: "text-white",
              },
              {
                label: "FDV (USD)",
                field: fdvField,
                display: formatUsd(
                  fdvField?.status === "OK"
                    ? (fdvField.value as number | null)
                    : null
                ),
                tone: "text-white",
              },
              {
                label: "Total Pool Liquidity",
                field: liqField,
                display: formatUsd(
                  liqField?.status === "OK"
                    ? (liqField.value as number | null)
                    : null
                ),
                tone: "text-white",
              },
              {
                label: "Liquidity / FDV",
                field: liqToFdvField,
                display: formatPct(liqToFdvVal),
                tone:
                  liqToFdvVal === null
                    ? "text-zinc-500"
                    : liqToFdvVal < 0.5
                      ? "text-rose-300"
                      : liqToFdvVal < 2
                        ? "text-amber-300"
                        : "text-emerald-300",
              },
              {
                label: "Top-10 Holders %",
                field: top10Field,
                display: formatPct(
                  top10Field?.status === "OK"
                    ? (top10Field.value as number | null)
                    : null
                ),
                tone: "text-white",
              },
              {
                label: "GT Quality Score",
                field: gtScoreField,
                display:
                  gtScoreField?.status === "OK" &&
                  typeof gtScoreField.value === "number"
                    ? `${gtScoreField.value.toFixed(1)} / 100`
                    : "UNAVAILABLE",
                tone:
                  gtScoreField?.status === "OK" &&
                  typeof gtScoreField.value === "number" &&
                  gtScoreField.value < 40
                    ? "text-amber-300"
                    : "text-white",
              },
            ].map((card) => {
              const isUnavailable =
                !card.field || card.field.status !== "OK";
              return (
                <button
                  key={card.label}
                  type="button"
                  disabled={!card.field}
                  onClick={() => {
                    if (card.field) setSelectedEvidence(card.field);
                  }}
                  title={
                    card.field
                      ? `Click to inspect provenance (${card.field.id})`
                      : "Metric unavailable"
                  }
                  className="flex flex-col items-start justify-between gap-2 rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-3.5 text-left transition-colors hover:border-emerald-500/40 hover:bg-zinc-900/70 disabled:cursor-default disabled:hover:border-zinc-800/90"
                >
                  <div className="flex w-full items-center justify-between gap-1 text-[11px] text-zinc-400">
                    <span className="truncate">{card.label}</span>
                    {card.field ? (
                      <span className="font-mono text-[9px] text-zinc-600">
                        REF
                      </span>
                    ) : null}
                  </div>
                  {isUnavailable ? (
                    <span className="inline-flex rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
                      UNAVAILABLE
                    </span>
                  ) : (
                    <span
                      className={`font-mono text-base font-semibold tabular-nums ${card.tone}`}
                    >
                      {card.display}
                    </span>
                  )}
                </button>
              );
            })}
          </section>

          {/* 4. Two-Column Institutional Deep-Dive Layout */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Main Column */}
            <div className="flex flex-col gap-5 lg:col-span-7">
              <GroundedMemo
                memo={activeSession.memo}
                isStreaming={activeSession.isStreaming}
                memoMode={activeSession.memoMode}
                model={activeSession.model}
                llmFallbackReason={activeSession.llmFallbackReason}
                citationReport={activeSession.citationReport}
                evidenceMap={evidenceMap}
                onSelectEvidence={setSelectedEvidence}
              />

              {/* Deterministic Risk Flags Panel */}
              <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
                <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    <h2 className="text-sm font-semibold text-white">
                      Deterministic Risk Flags
                    </h2>
                  </div>
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                    {packet.riskFlags.length} triggered
                  </span>
                </div>

                <div className="p-4">
                  {packet.riskFlags.length === 0 ? (
                    <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span>
                        No deterministic risk flags triggered across on-chain,
                        liquidity, holder, or Jupiter execution checks.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {packet.riskFlags.map((flag) => (
                        <div
                          key={flag.code}
                          className="rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-3.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${SEVERITY_STYLES[flag.severity]}`}
                            >
                              {flag.severity}
                            </span>
                            <code className="font-mono text-xs font-semibold text-zinc-200">
                              {flag.code}
                            </code>
                            <span className="text-xs text-zinc-400">
                              — {flag.title}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                            {flag.detail}
                          </p>
                          {flag.evidenceIds.length > 0 ? (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {flag.evidenceIds.map((id) => {
                                const field = evidenceMap[id];
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    disabled={!field}
                                    onClick={() => openEvidenceById(id)}
                                    className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20 disabled:border-zinc-800 disabled:bg-zinc-900 disabled:text-zinc-500"
                                  >
                                    {id}
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <OhlcvChart ohlcv={ohlcv} primaryPoolAddress={primaryPoolAddr} />
            </div>

            {/* Right Rail */}
            <div className="flex flex-col gap-5 lg:col-span-5">
              {/* Execution Guard Widget (Jupiter Round-Trip) */}
              <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
                <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-white">
                      Execution Guard (Jupiter Round-Trip)
                    </h2>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {solAmount} SOL Sim
                  </span>
                </div>

                <div className="space-y-4 p-4">
                  {jup?.sellRouteBlocked.status === "OK" &&
                  jup.sellRouteBlocked.value === true ? (
                    <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/50 bg-rose-500/15 p-3 text-xs text-rose-200">
                      <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                      <div>
                        <div className="font-semibold text-rose-200">
                          CRITICAL ALERT: SELL ROUTE BLOCKED
                        </div>
                        <p className="mt-0.5 text-rose-200/90">
                          Buy leg succeeded, but Jupiter returned NO_ROUTE on
                          the immediate sell leg (potential honeypot or frozen
                          liquidity).
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {/* 3-Step Visual Flow */}
                  <div className="grid grid-cols-3 items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3 text-center font-mono">
                    <div className="space-y-0.5">
                      <div className="text-[10px] uppercase text-zinc-500">
                        Input
                      </div>
                      <div className="text-xs font-semibold tabular-nums text-white">
                        {solAmount} SOL
                      </div>
                    </div>

                    <div className="flex flex-col items-center gap-0.5 border-x border-zinc-800/80 px-1">
                      <div className="flex items-center gap-1 text-[10px] uppercase text-zinc-500">
                        <span>Buy</span>
                        <ArrowRight className="h-2.5 w-2.5" />
                        <span>Sell</span>
                      </div>
                      {jup?.sellRouteBlocked.status === "OK" &&
                      jup.sellRouteBlocked.value === true ? (
                        <span className="text-[11px] font-semibold text-rose-400">
                          Blocked
                        </span>
                      ) : jup?.ok ? (
                        <span className="text-[11px] text-emerald-300">
                          Quoted
                        </span>
                      ) : (
                        <span className="text-[11px] text-amber-300">
                          No Route
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!jup?.returnSol}
                      onClick={() => {
                        if (jup?.returnSol) setSelectedEvidence(jup.returnSol);
                      }}
                      className="space-y-0.5 text-center transition-opacity hover:opacity-85 disabled:cursor-default"
                    >
                      <div className="text-[10px] uppercase text-zinc-500">
                        Return
                      </div>
                      <div
                        className={`text-xs font-semibold tabular-nums ${
                          jup?.returnSol.status === "OK"
                            ? "text-white"
                            : "text-zinc-500"
                        }`}
                      >
                        {jup?.returnSol.status === "OK"
                          ? formatSol(jup.returnSol.value)
                          : "UNAVAILABLE"}
                      </div>
                    </button>
                  </div>

                  {jup && !jup.ok && jup.error ? (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-[11px] text-amber-300">
                      {jup.error.code}: {jup.error.message}
                    </div>
                  ) : null}

                  {/* Clickable Execution Metrics */}
                  <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                    {[
                      {
                        label: "Round-Trip Loss",
                        field: jup?.roundTripLossPct,
                        val: formatPct(
                          jup?.roundTripLossPct.status === "OK"
                            ? jup.roundTripLossPct.value
                            : null
                        ),
                      },
                      {
                        label: "CG vs Jup Spread",
                        field: jup?.cgBuySpreadPct,
                        val: formatPct(
                          jup?.cgBuySpreadPct.status === "OK"
                            ? jup.cgBuySpreadPct.value
                            : null,
                          { signed: true }
                        ),
                      },
                      {
                        label: "Buy Impact / Hops",
                        field: jup?.leg1.priceImpactPct,
                        val:
                          jup?.leg1.priceImpactPct.status === "OK"
                            ? `${formatPct(jup.leg1.priceImpactPct.value)} · ${jup.leg1.routeCount.value ?? "?"} ${jup.leg1.routeCount.value === 1 ? "hop" : "hops"}`
                            : "UNAVAILABLE",
                      },
                      {
                        label: "Sell Impact / Hops",
                        field: jup?.leg2?.priceImpactPct,
                        val:
                          jup?.leg2?.priceImpactPct.status === "OK"
                            ? `${formatPct(jup.leg2.priceImpactPct.value)} · ${jup.leg2.routeCount.value ?? "?"} ${jup.leg2.routeCount.value === 1 ? "hop" : "hops"}`
                            : "UNAVAILABLE",
                      },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={!item.field}
                        onClick={() => {
                          if (item.field) setSelectedEvidence(item.field);
                        }}
                        className="flex flex-col items-start gap-1 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5 text-left transition-colors hover:border-emerald-500/40 disabled:cursor-default disabled:hover:border-zinc-800/80"
                      >
                        <span className="text-[10px] uppercase text-zinc-500">
                          {item.label}
                        </span>
                        <span
                          className={`tabular-nums font-semibold ${
                            item.val === "UNAVAILABLE"
                              ? "text-zinc-500"
                              : "text-zinc-200"
                          }`}
                        >
                          {item.val}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Modern Solana On-Chain & Token-2022 Security Panel */}
              <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-white">
                      Solana On-Chain &amp; Token-2022
                    </h2>
                  </div>
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] tabular-nums text-zinc-400">
                    {onchain?.slot
                      ? `RPC Slot ${onchain.slot.toLocaleString("en-US")}`
                      : "RPC:getAccountInfo"}
                  </span>
                </div>

                <div className="space-y-3 p-4 text-xs">
                  {onchain && !onchain.ok && onchain.error ? (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-200">
                      {onchain.error.code}: {onchain.error.message}
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    {[
                      {
                        label: "Token Program",
                        field: onchain?.evidence.tokenProgram,
                      },
                      {
                        label: "Mint Authority",
                        field: onchain?.evidence.mintAuthority,
                      },
                      {
                        label: "Freeze Authority",
                        field: onchain?.evidence.freezeAuthority,
                      },
                    ].map((row) => {
                      const f = row.field;
                      const val = f?.status === "OK" ? f.value : null;
                      const isRevoked = val === "REVOKED";
                      const isPubkey =
                        typeof val === "string" &&
                        val !== "REVOKED" &&
                        val !== "SPL_TOKEN" &&
                        val !== "TOKEN_2022" &&
                        val !== "UNKNOWN";

                      return (
                        <div
                          key={row.label}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2"
                        >
                          <button
                            type="button"
                            disabled={!f}
                            onClick={() => {
                              if (f) setSelectedEvidence(f);
                            }}
                            className="text-left text-zinc-400 hover:text-emerald-300 disabled:hover:text-zinc-400"
                          >
                            {row.label}
                          </button>

                          <div className="flex items-center gap-1.5">
                            {val === null ? (
                              <span className="font-mono text-[11px] text-zinc-500">
                                UNAVAILABLE
                              </span>
                            ) : row.label === "Token Program" ? (
                              <ProgramBadge program={val} />
                            ) : isRevoked ? (
                              <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                                REVOKED
                              </span>
                            ) : (
                              <>
                                <span
                                  title={val}
                                  className="rounded border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300"
                                >
                                  {isPubkey ? shortenAddress(val) : val}
                                </span>
                                {isPubkey ? (
                                  <CopyButton value={val} label={row.label} />
                                ) : null}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Token-2022 Extensions or SPL Note */}
                  {tokenProgram === "TOKEN_2022" && onchain?.token2022Extensions ? (
                    <div className="space-y-2 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                        <Layers className="h-3.5 w-3.5" />
                        <span>Token-2022 Dangerous Extensions</span>
                      </div>

                      <div className="space-y-1.5 font-mono text-[11px]">
                        {/* Permanent Delegate */}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedEvidence(
                              onchain.token2022Extensions!.permanentDelegate
                            )
                          }
                          className="flex w-full items-center justify-between rounded border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-1.5 text-left hover:border-violet-500/40"
                        >
                          <span className="text-zinc-300">
                            PermanentDelegate
                          </span>
                          {onchain.token2022Extensions.permanentDelegate.value
                            ?.active ? (
                            <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                              ACTIVE (CRITICAL)
                            </span>
                          ) : (
                            <span className="text-emerald-400">Inactive</span>
                          )}
                        </button>

                        {/* Transfer Fee */}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedEvidence(
                              onchain.token2022Extensions!.transferFeeConfig
                            )
                          }
                          className="flex w-full items-center justify-between rounded border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-1.5 text-left hover:border-violet-500/40"
                        >
                          <span className="text-zinc-300">
                            TransferFeeConfig
                          </span>
                          {onchain.token2022Extensions.transferFeeConfig.value
                            ?.active ? (
                            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                              {onchain.token2022Extensions.transferFeeConfig
                                .value.feeBasisPoints !== null
                                ? `${(onchain.token2022Extensions.transferFeeConfig.value.feeBasisPoints / 100).toFixed(2)}% (${onchain.token2022Extensions.transferFeeConfig.value.feeBasisPoints} bps)`
                                : "Mutable Authority"}
                            </span>
                          ) : (
                            <span className="text-emerald-400">Inactive</span>
                          )}
                        </button>

                        {/* Transfer Hook */}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedEvidence(
                              onchain.token2022Extensions!.transferHook
                            )
                          }
                          className="flex w-full items-center justify-between rounded border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-1.5 text-left hover:border-violet-500/40"
                        >
                          <span className="text-zinc-300">TransferHook</span>
                          {onchain.token2022Extensions.transferHook.value
                            ?.active ? (
                            <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                              ACTIVE (CRITICAL)
                            </span>
                          ) : (
                            <span className="text-emerald-400">Inactive</span>
                          )}
                        </button>
                      </div>

                      {onchain.token2022Extensions.detectedExtensions.value &&
                      onchain.token2022Extensions.detectedExtensions.value
                        .length > 0 ? (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {onchain.token2022Extensions.detectedExtensions.value.map(
                            (ext) => (
                              <span
                                key={ext}
                                className="rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] text-violet-200"
                              >
                                {ext}
                              </span>
                            )
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : tokenProgram === "SPL_TOKEN" ? (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Standard SPL Token — Token-2022 extension risks not
                        applicable.
                      </span>
                    </div>
                  ) : null}
                </div>
              </section>

              {/* Holder Distribution & Recent On-Chain Trades (Tabbed Card) */}
              <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-2.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab("holders")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        activeTab === "holders"
                          ? "bg-zinc-800 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>Top 10 Holders</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("trades")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        activeTab === "trades"
                          ? "bg-zinc-800 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      <span>Recent Trades</span>
                    </button>
                  </div>

                  <a
                    href="https://www.coingecko.com/en/api"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-emerald-400"
                  >
                    <span>Data powered by CoinGecko API</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>

                <div className="p-4">
                  {activeTab === "holders" ? (
                    topHolders && topHolders.holders.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[360px] border-collapse text-left font-mono text-[11px] tabular-nums">
                          <thead>
                            <tr className="border-b border-zinc-800/80 text-[10px] uppercase text-zinc-500">
                              <th className="pb-2 font-medium">#</th>
                              <th className="pb-2 font-medium">Wallet</th>
                              <th className="pb-2 font-medium">Share</th>
                              <th className="pb-2 text-right font-medium">
                                Value
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {topHolders.holders.slice(0, 10).map((h, idx) => (
                              <tr key={`${h.address ?? idx}-${idx}`}>
                                <td className="py-2 text-zinc-500">
                                  {h.rank ?? idx + 1}
                                </td>
                                <td className="py-2">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      title={h.address ?? undefined}
                                      className="text-zinc-200"
                                    >
                                      {shortenAddress(h.address)}
                                    </span>
                                    {h.address ? (
                                      <CopyButton value={h.address} />
                                    ) : null}
                                    {h.label ? (
                                      <span className="rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 text-[9px] text-zinc-400">
                                        {h.label}
                                      </span>
                                    ) : null}
                                  </div>
                                </td>
                                <td className="py-2">
                                  <div className="flex items-center gap-2">
                                    <span className="w-12 text-zinc-200">
                                      {formatPct(h.percentage)}
                                    </span>
                                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-zinc-800">
                                      <div
                                        className="h-full bg-emerald-500/80"
                                        style={{
                                          width: `${Math.min(100, Math.max(2, h.percentage ?? 0))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2 text-right text-zinc-300">
                                  {formatUsd(h.valueUsd)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="py-6 text-center font-mono text-xs text-zinc-500">
                        TOP HOLDERS DATA UNAVAILABLE (Fail-Closed)
                      </div>
                    )
                  ) : recentTrades && recentTrades.trades.length > 0 ? (
                    <div className="space-y-3">
                      {/* Buy vs Sell Bar */}
                      {(() => {
                        const buys =
                          recentTrades.evidence.recentBuyCount.value ?? 0;
                        const sells =
                          recentTrades.evidence.recentSellCount.value ?? 0;
                        const total = buys + sells;
                        const buyPct = total > 0 ? (buys / total) * 100 : 50;
                        return (
                          <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-2.5 font-mono text-[11px] tabular-nums">
                            <div className="flex items-center justify-between">
                              <span className="text-emerald-300">
                                Buys: {buys} (
                                {formatUsd(
                                  recentTrades.evidence.buyVolumeUsd.value
                                )}
                                )
                              </span>
                              <span className="text-rose-300">
                                Sells: {sells} (
                                {formatUsd(
                                  recentTrades.evidence.sellVolumeUsd.value
                                )}
                                )
                              </span>
                            </div>
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-rose-500/40">
                              <div
                                className="h-full bg-emerald-500/80"
                                style={{ width: `${buyPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })()}

                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[340px] border-collapse text-left font-mono text-[11px] tabular-nums">
                          <thead>
                            <tr className="border-b border-zinc-800/80 text-[10px] uppercase text-zinc-500">
                              <th className="pb-2 font-medium">Type</th>
                              <th className="pb-2 font-medium">Volume</th>
                              <th className="pb-2 font-medium">Time</th>
                              <th className="pb-2 text-right font-medium">
                                Tx
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {recentTrades.trades.slice(0, 10).map((tr, idx) => (
                              <tr key={`${tr.txHash ?? idx}-${idx}`}>
                                <td className="py-1.5">
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${
                                      tr.type === "buy"
                                        ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                                        : tr.type === "sell"
                                          ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                                          : "border-zinc-700 bg-zinc-800 text-zinc-400"
                                    }`}
                                  >
                                    {tr.type ?? "—"}
                                  </span>
                                </td>
                                <td className="py-1.5 text-zinc-200">
                                  {formatUsd(tr.volumeUsd)}
                                </td>
                                <td className="py-1.5 text-zinc-400">
                                  {formatRelativeTime(tr.blockTimestamp)}
                                </td>
                                <td className="py-1.5 text-right">
                                  {tr.txHash ? (
                                    <a
                                      href={`https://solscan.io/tx/${encodeURIComponent(tr.txHash)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-zinc-400 hover:text-emerald-400"
                                    >
                                      <span>{shortenAddress(tr.txHash)}</span>
                                      <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  ) : (
                                    <span className="text-zinc-500">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="py-6 text-center font-mono text-xs text-zinc-500">
                      RECENT TRADES UNAVAILABLE (Fail-Closed)
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>

          {/* 5. Fail-Closed Data Gaps & Source Diagnostics Strip */}
          {packet.missingEvidenceIds.length > 0 ||
          packet.sourceErrors.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/30">
              <button
                type="button"
                onClick={() => setGapsOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-zinc-900/60"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  <span className="text-xs font-semibold text-zinc-200">
                    Fail-Closed Data Gaps &amp; Source Diagnostics
                  </span>
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                    {packet.missingEvidenceIds.length} unavailable ·{" "}
                    {packet.sourceErrors.length} error(s)
                  </span>
                </div>
                {gapsOpen ? (
                  <ChevronUp className="h-4 w-4 text-zinc-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-zinc-400" />
                )}
              </button>

              {gapsOpen ? (
                <div className="space-y-4 border-t border-zinc-800/80 p-4 text-xs">
                  {packet.missingEvidenceIds.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="font-mono text-[11px] uppercase text-zinc-500">
                        Unavailable Evidence Fields (Click to Inspect)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {packet.missingEvidenceIds.map((id) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => openEvidenceById(id)}
                            className="rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 font-mono text-[11px] text-slate-300 hover:border-slate-500 hover:text-white"
                          >
                            {id}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {packet.sourceErrors.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="font-mono text-[11px] uppercase text-zinc-500">
                        Upstream Source Errors
                      </div>
                      <div className="space-y-1.5">
                        {packet.sourceErrors.map((err, idx) => (
                          <div
                            key={`${err.source}-${idx}`}
                            className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-200"
                          >
                            <span className="font-semibold">{err.source}</span>{" "}
                            [{err.code}]: {err.message}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}

      <EvidenceDrawer
        field={selectedEvidence}
        onClose={() => setSelectedEvidence(null)}
      />
    </div>
  );
}
