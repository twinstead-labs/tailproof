"use client";

import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CopyButton } from "@/components/CopyButton";
import {
  ProgramBadge,
  RealityBadge,
  VerdictBadge,
} from "@/components/VerdictBadge";
import type { LedgerStats } from "@/lib/engine/scout-metrics";
import {
  formatPct,
  formatRelativeTime,
  formatTimeUntilDue,
  formatUsd,
  formatUtcTimestamp,
  shortenAddress,
} from "@/lib/format";
import type { ScoutRunRecord, StorageMode } from "@/lib/storage/ledger-store";
import type {
  AuditCheckpoint,
  AuditLedgerEntry,
  Verdict,
} from "@/lib/types/evidence";

interface LedgerApiResponse {
  stats: LedgerStats;
  entries: AuditLedgerEntry[];
  recentRuns: ScoutRunRecord[];
  storageMode: StorageMode;
  manualSweepAllowed?: boolean;
  attribution: string;
  disclaimer: string;
}

const JUDGE_SAMPLES = [
  {
    label: "JUP (SPL Blue-Chip)",
    address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  },
  {
    label: "PYUSD (Token-2022 Extensions)",
    address: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  },
  {
    label: "Invalid / Non-Mint (Fail-Closed Test)",
    address: "11111111111111111111111111111111",
  },
];

const STORAGE_MODE_LABEL: Record<StorageMode, string> = {
  upstash_redis: "Upstash Redis",
  local_file: "Local Ledger",
  memory: "Memory",
};

type VerdictFilter = "ALL" | Verdict;

function CheckpointCell({
  checkpoint,
  createdAt,
  offsetMinutes,
}: {
  checkpoint: AuditCheckpoint | null;
  createdAt: string;
  offsetMinutes: number;
}) {
  if (!checkpoint || checkpoint.realityStatus === "PENDING") {
    return (
      <div className="flex flex-col gap-1">
        <RealityBadge status="PENDING" />
        <span className="font-mono text-[11px] tabular-nums text-zinc-500">
          Pending ({formatTimeUntilDue(createdAt, offsetMinutes)})
        </span>
      </div>
    );
  }

  if (checkpoint.realityStatus === "DATA_UNAVAILABLE") {
    return (
      <div className="flex flex-col gap-1">
        <RealityBadge status="DATA_UNAVAILABLE" />
        <span className="font-mono text-[11px] text-zinc-500">
          Metrics unavailable
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <RealityBadge status={checkpoint.realityStatus} />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums">
        <span
          className={
            checkpoint.priceChangePct === null
              ? "text-zinc-500"
              : checkpoint.priceChangePct <= -40
                ? "text-rose-400"
                : checkpoint.priceChangePct >= 0
                  ? "text-emerald-400"
                  : "text-zinc-300"
          }
        >
          Px {formatPct(checkpoint.priceChangePct, { signed: true })}
        </span>
        <span
          className={
            checkpoint.liquidityChangePct === null
              ? "text-zinc-500"
              : checkpoint.liquidityChangePct <= -30
                ? "text-rose-400"
                : checkpoint.liquidityChangePct >= 0
                  ? "text-emerald-400"
                  : "text-zinc-300"
          }
        >
          LP {formatPct(checkpoint.liquidityChangePct, { signed: true })}
        </span>
      </div>
    </div>
  );
}

export function DashboardClient() {
  const router = useRouter();
  const [mintInput, setMintInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const [ledger, setLedger] = useState<LedgerApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [sweeping, setSweeping] = useState(false);
  const [sweepNotice, setSweepNotice] = useState<string | null>(null);
  const [cronDrawerOpen, setCronDrawerOpen] = useState(false);
  const cronTrailRef = useRef<HTMLElement | null>(null);

  const fetchLedgerPayload = useCallback(async (signal?: AbortSignal) => {
    const res = await fetch("/api/ledger", { cache: "no-store", signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch ledger (HTTP ${res.status})`);
    }
    return (await res.json()) as LedgerApiResponse;
  }, []);

  const loadLedger = useCallback(
    async (isRefresh = true) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setFetchError(null);

      try {
        const data = await fetchLedgerPayload();
        setLedger(data);
      } catch (err: unknown) {
        setFetchError(
          err instanceof Error ? err.message : "Failed to load ledger."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchLedgerPayload]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchLedgerPayload(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setLedger(data);
        setFetchError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setFetchError(
          err instanceof Error ? err.message : "Failed to load ledger."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [fetchLedgerPayload]);

  const handleAuditSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = mintInput.trim();
    if (!trimmed) {
      setInputError("Paste a Solana token mint address to run an AI audit.");
      return;
    }
    setInputError(null);
    router.push(`/inspect?address=${encodeURIComponent(trimmed)}`);
  };

  const handleRunScoutSweep = async () => {
    setSweeping(true);
    setSweepNotice(null);
    try {
      const res = await fetch("/api/cron/scout", {
        method: "POST",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 503) {
        setSweepNotice(
          "Autonomous sweep runs on schedule via QStash Cron; manual trigger is restricted in production."
        );
        return;
      }
      if (!res.ok) {
        setSweepNotice(`Scout sweep returned HTTP ${res.status}.`);
        return;
      }
      const body = (await res.json()) as {
        run?: ScoutRunRecord;
      };
      if (body.run) {
        setSweepNotice(
          `Scout sweep complete: ${body.run.candidatesFound} pools scanned, ${body.run.recordedCalls} new call(s) recorded, ${body.run.audited1hCount + body.run.audited4hCount} self-audit check(s) updated in ${body.run.durationMs}ms.`
        );
      }
      await loadLedger(true);
    } catch {
      setSweepNotice("Unable to reach scout endpoint.");
    } finally {
      setSweeping(false);
    }
  };

  const filteredEntries = useMemo(() => {
    const entries = ledger?.entries ?? [];
    if (verdictFilter === "ALL") {
      return entries;
    }
    return entries.filter((e) => e.verdict === verdictFilter);
  }, [ledger, verdictFilter]);

  const stats = ledger?.stats;

  const warnBlockPct =
    stats && stats.warnOrBlockAudited > 0
      ? ((stats.warnOrBlockMaterializedRisk / stats.warnOrBlockAudited) * 100).toFixed(0)
      : null;

  const passStablePct =
    stats && stats.passAudited > 0
      ? ((stats.passHeldStable / stats.passAudited) * 100).toFixed(0)
      : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6">
      {/* 1. Top Quick-Audit Command Bar */}
      <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4 sm:p-5">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="text-base font-semibold tracking-tight text-white sm:text-lg">
              Solana Long-Tail Risk &amp; Execution-Guard Terminal
            </h1>
            <span className="font-mono text-[11px] text-zinc-400">
              Deterministic Risk Engine + Gemini Grounded Citations + Jupiter
              Exit Simulation
            </span>
          </div>

          <form
            onSubmit={handleAuditSubmit}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={mintInput}
                onChange={(e) => {
                  setMintInput(e.target.value);
                  if (inputError) setInputError(null);
                }}
                placeholder="Paste any Solana token mint address..."
                aria-label="Solana token mint address"
                className="w-full rounded-lg border border-zinc-800 bg-[#090B10] py-2.5 pl-9 pr-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:text-sm"
              />
            </div>
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 sm:text-sm"
            >
              <span>Run AI Audit</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {inputError ? (
            <p className="text-xs text-rose-400">{inputError}</p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-medium text-zinc-500">
              Judge Quick-Samples:
            </span>
            {JUDGE_SAMPLES.map((sample) => (
              <Link
                key={sample.address}
                href={`/inspect?address=${encodeURIComponent(sample.address)}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-emerald-500/40 hover:bg-zinc-800 hover:text-white"
              >
                <span>{sample.label}</span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {shortenAddress(sample.address)}
                </span>
              </Link>
            ))}
            {ledger?.entries[0] ? (
              <Link
                href={`/inspect?address=${encodeURIComponent(ledger.entries[0].tokenAddress)}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200 transition-colors hover:border-emerald-400/50 hover:bg-emerald-500/20"
              >
                <span>
                  Latest Scouted Long-Tail (
                  {ledger.entries[0].symbol ??
                    shortenAddress(ledger.entries[0].tokenAddress)}{" "}
                  · {ledger.entries[0].verdict})
                </span>
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      {/* 2. Self-Auditing "Calls vs Reality" KPI Strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Total Autonomous Calls */}
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Total Autonomous Calls</span>
            <Terminal className="h-3.5 w-3.5 text-zinc-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {loading ? "—" : (stats?.totalCalls ?? 0)}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
              PASS {stats?.byVerdict.PASS ?? 0}
            </span>
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
              WARN {stats?.byVerdict.WARN ?? 0}
            </span>
            <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-300">
              BLOCK {stats?.byVerdict.BLOCK ?? 0}
            </span>
          </div>
        </div>

        {/* Card 2: Flagged Risk Materialized (<=4h) */}
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Flagged Risk Materialized (≤4h)</span>
            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {loading ? (
              "—"
            ) : stats && stats.warnOrBlockAudited > 0 ? (
              <span>
                {stats.warnOrBlockMaterializedRisk}/{stats.warnOrBlockAudited}{" "}
                <span className="text-sm font-normal text-rose-300">
                  ({warnBlockPct}%)
                </span>
              </span>
            ) : (
              <span className="text-sm font-medium text-zinc-400">
                Awaiting T+1h/T+4h
              </span>
            )}
          </div>
          {!loading && stats && stats.warnOrBlockAudited > 0 ? (
            <div className="mt-1.5 font-mono text-[11px] tabular-nums text-zinc-300">
              BLOCK {stats.blockMaterializedRisk}/{stats.blockAudited} · WARN{" "}
              {stats.warnMaterializedRisk}/{stats.warnAudited}
            </div>
          ) : null}
          <p className="mt-2 text-[11px] text-zinc-500">
            Flagged calls suffering &ge;30% LP drain or &ge;40% drop within 4h
          </p>
        </div>

        {/* Card 3: Verified PASS Survival (<=4h) */}
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Verified PASS Survival (≤4h)</span>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {loading ? (
              "—"
            ) : stats && stats.passAudited > 0 ? (
              <span>
                {stats.passHeldStable}/{stats.passAudited}{" "}
                <span className="text-sm font-normal text-emerald-300">
                  ({passStablePct}%)
                </span>
              </span>
            ) : (
              <span className="text-sm font-medium text-zinc-400">
                Awaiting T+1h/T+4h
              </span>
            )}
          </div>
          <p className="mt-2 text-[11px] text-zinc-500">
            Verified PASS calls holding stable at T+1h / T+4h checkpoints
          </p>
        </div>

        {/* Card 4: Pending Self-Audits & Storage */}
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Pending Self-Audits</span>
            <Database className="h-3.5 w-3.5 text-zinc-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-white">
              {loading ? "—" : (stats?.pendingAuditsCount ?? 0)}
            </span>
            {ledger?.storageMode ? (
              <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                {STORAGE_MODE_LABEL[ledger.storageMode]}
              </span>
            ) : null}
          </div>
          <p className="mt-2 font-mono text-[11px] tabular-nums text-zinc-500">
            Audited: {stats?.audited1hCount ?? 0} (1h) ·{" "}
            {stats?.audited4hCount ?? 0} (4h)
          </p>
        </div>
      </section>

      {/* 3. Interactive Filter Bar & Controls */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["ALL", "BLOCK", "WARN", "PASS"] as VerdictFilter[]).map(
              (filter) => {
                const active = verdictFilter === filter;
                const count =
                  filter === "ALL"
                    ? (stats?.totalCalls ?? 0)
                    : (stats?.byVerdict[filter] ?? 0);
                return (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setVerdictFilter(filter)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-xs transition-colors ${
                      active
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    <span>{filter}</span>
                    <span className="tabular-nums text-[10px] opacity-80">
                      {count}
                    </span>
                  </button>
                );
              }
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadLedger(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
            {ledger?.manualSweepAllowed === false ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
                  <Clock className="h-3 w-3 text-emerald-400" />
                  <span>QStash Cron: Every 30m</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCronDrawerOpen(true);
                    window.requestAnimationFrame(() => {
                      cronTrailRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    });
                  }}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-mono text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                >
                  <Terminal className="h-3 w-3" />
                  <span>
                    Audit Trail ({ledger.recentRuns.length} runs)
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleRunScoutSweep()}
                disabled={sweeping}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
              >
                {sweeping ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>
                  {sweeping ? "Running Sweep..." : "Run Scout Sweep Now"}
                </span>
              </button>
            )}
          </div>
        </div>

        {sweepNotice ? (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2 text-xs text-zinc-300">
            {sweepNotice}
          </div>
        ) : null}

        {fetchError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300">
            <span>{fetchError}</span>
            <button
              type="button"
              onClick={() => void loadLedger(false)}
              className="rounded border border-rose-500/40 bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200 transition-colors hover:bg-rose-500/30"
            >
              Retry
            </button>
          </div>
        ) : null}
      </section>

      {/* 4. Autonomous Long-Tail Scout & Self-Auditing Ledger Table */}
      <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/30">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-white">
              Autonomous Self-Auditing Ledger (Calls vs Reality)
            </h2>
            <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
              {filteredEntries.length} shown
            </span>
          </div>
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-zinc-500 transition-colors hover:text-emerald-400"
          >
            <span>Data powered by CoinGecko API</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            <span>Loading autonomous ledger snapshots...</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <Clock className="h-6 w-6 text-zinc-600" />
            <div className="max-w-md space-y-1">
              <p className="text-sm font-medium text-zinc-200">
                No ledger calls match this filter yet
              </p>
              <p className="text-xs text-zinc-500">
                TailProof&apos;s autonomous scout discovers long-tail Solana
                pools on schedule, locks T+0 risk verdicts, and re-audits at
                T+1h and T+4h. Trigger a sweep above or test a Quick-Sample.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {JUDGE_SAMPLES.slice(0, 2).map((s) => (
                <Link
                  key={s.address}
                  href={`/inspect?address=${encodeURIComponent(s.address)}`}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-emerald-500/40 hover:text-white"
                >
                  Inspect {s.label}
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1140px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-zinc-800/80 bg-zinc-950/60 font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                    <th className="px-4 py-3 font-medium">Token / Pool</th>
                    <th className="px-4 py-3 font-medium">T+0 Call</th>
                    <th className="px-4 py-3 font-medium">T+0 Snapshot</th>
                    <th className="px-4 py-3 font-medium">T+1h Reality</th>
                    <th className="px-4 py-3 font-medium">T+4h Reality</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 text-xs">
                  {filteredEntries.map((entry) => {
                    const visibleFlags = entry.riskFlags.slice(0, 2);
                    const hiddenFlagCount = Math.max(
                      0,
                      entry.riskFlags.length - visibleFlags.length
                    );

                    return (
                      <tr
                        key={entry.id}
                        className="transition-colors hover:bg-zinc-900/50"
                      >
                        {/* Token / Pool */}
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-white">
                                {entry.symbol ?? "UNKNOWN"}
                              </span>
                              {entry.poolName ? (
                                <span className="text-[11px] text-zinc-400">
                                  {entry.poolName}
                                </span>
                              ) : null}
                              <ProgramBadge program={entry.tokenProgram} />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span
                                title={entry.tokenAddress}
                                className="font-mono text-[11px] text-zinc-400"
                              >
                                {shortenAddress(entry.tokenAddress)}
                              </span>
                              <CopyButton
                                value={entry.tokenAddress}
                                label={entry.symbol ?? entry.tokenAddress}
                              />
                              <span
                                title={formatUtcTimestamp(entry.createdAt)}
                                className="whitespace-nowrap font-mono text-[11px] text-zinc-500"
                              >
                                · {formatRelativeTime(entry.createdAt)}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* T+0 Call */}
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                              <VerdictBadge verdict={entry.verdict} size="xs" />
                              <span className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-zinc-200">
                                {entry.riskScore === null
                                  ? "—/100"
                                  : `${entry.riskScore}/100`}
                              </span>
                            </div>
                            {visibleFlags.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {visibleFlags.map((flag) => (
                                  <span
                                    key={flag.code}
                                    title={flag.detail}
                                    className="inline-flex whitespace-nowrap rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                                  >
                                    {flag.code}
                                  </span>
                                ))}
                                {hiddenFlagCount > 0 ? (
                                  <span className="inline-flex whitespace-nowrap rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                                    +{hiddenFlagCount}
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="font-mono text-[11px] text-zinc-500">
                                No risk flags
                              </span>
                            )}
                          </div>
                        </td>

                        {/* T+0 Snapshot */}
                        <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums">
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                              <span className="text-zinc-500">Price</span>
                              <span
                                className={
                                  entry.initialPriceUsd === null
                                    ? "text-zinc-500"
                                    : "text-zinc-200"
                                }
                              >
                                {formatUsd(entry.initialPriceUsd)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                              <span className="text-zinc-500">Liq</span>
                              <span
                                className={
                                  entry.initialLiquidityUsd === null
                                    ? "text-zinc-500"
                                    : "text-zinc-200"
                                }
                              >
                                {formatUsd(entry.initialLiquidityUsd)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                              <span className="text-zinc-500">Liq/FDV</span>
                              <span
                                className={
                                  entry.liquidityToFdvPct === null
                                    ? "text-zinc-500"
                                    : "text-zinc-300"
                                }
                              >
                                {formatPct(entry.liquidityToFdvPct)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                              <span className="text-zinc-500">Jup RT</span>
                              <span
                                className={
                                  entry.roundTripLossPct === null
                                    ? "text-zinc-500"
                                    : entry.roundTripLossPct > 5
                                      ? "text-amber-300"
                                      : "text-zinc-300"
                                }
                              >
                                {formatPct(entry.roundTripLossPct)}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* T+1h Reality */}
                        <td className="px-4 py-3.5 align-top">
                          <CheckpointCell
                            checkpoint={entry.check1h}
                            createdAt={entry.createdAt}
                            offsetMinutes={60}
                          />
                        </td>

                        {/* T+4h Reality */}
                        <td className="px-4 py-3.5 align-top">
                          <CheckpointCell
                            checkpoint={entry.check4h}
                            createdAt={entry.createdAt}
                            offsetMinutes={240}
                          />
                        </td>

                        {/* Action */}
                        <td className="px-4 py-3.5 text-right align-top">
                          <Link
                            href={`/inspect?address=${encodeURIComponent(entry.tokenAddress)}`}
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-500/50 hover:bg-zinc-800 hover:text-white"
                          >
                            <span>Inspect</span>
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards */}
            <div className="divide-y divide-zinc-800/80 md:hidden">
              {filteredEntries.map((entry) => {
                const visibleFlags = entry.riskFlags.slice(0, 2);
                const hiddenFlagCount = Math.max(
                  0,
                  entry.riskFlags.length - visibleFlags.length
                );

                return (
                  <div key={entry.id} className="space-y-3 p-4">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-white">
                            {entry.symbol ?? "UNKNOWN"}
                          </span>
                          <ProgramBadge program={entry.tokenProgram} />
                          <span
                            title={formatUtcTimestamp(entry.createdAt)}
                            className="whitespace-nowrap font-mono text-[11px] text-zinc-500"
                          >
                            · {formatRelativeTime(entry.createdAt)}
                          </span>
                        </div>
                        {entry.poolName ? (
                          <div className="truncate text-[11px] text-zinc-400">
                            {entry.poolName}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <VerdictBadge verdict={entry.verdict} size="xs" />
                        <span className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-zinc-200">
                          {entry.riskScore === null
                            ? "—/100"
                            : `${entry.riskScore}/100`}
                        </span>
                      </div>
                    </div>

                    {/* Risk Flags */}
                    {visibleFlags.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {visibleFlags.map((flag) => (
                          <span
                            key={flag.code}
                            title={flag.detail}
                            className="inline-flex whitespace-nowrap rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                          >
                            {flag.code}
                          </span>
                        ))}
                        {hiddenFlagCount > 0 ? (
                          <span className="inline-flex whitespace-nowrap rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                            +{hiddenFlagCount}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* 2x2 Metrics Grid */}
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5 font-mono text-[11px] tabular-nums">
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="text-zinc-500">Price</span>
                        <span
                          className={
                            entry.initialPriceUsd === null
                              ? "text-zinc-500"
                              : "text-zinc-200"
                          }
                        >
                          {formatUsd(entry.initialPriceUsd)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="text-zinc-500">Liq</span>
                        <span
                          className={
                            entry.initialLiquidityUsd === null
                              ? "text-zinc-500"
                              : "text-zinc-200"
                          }
                        >
                          {formatUsd(entry.initialLiquidityUsd)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="text-zinc-500">Liq/FDV</span>
                        <span
                          className={
                            entry.liquidityToFdvPct === null
                              ? "text-zinc-500"
                              : "text-zinc-300"
                          }
                        >
                          {formatPct(entry.liquidityToFdvPct)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="text-zinc-500">Jup RT</span>
                        <span
                          className={
                            entry.roundTripLossPct === null
                              ? "text-zinc-500"
                              : entry.roundTripLossPct > 5
                                ? "text-amber-300"
                                : "text-zinc-300"
                          }
                        >
                          {formatPct(entry.roundTripLossPct)}
                        </span>
                      </div>
                    </div>

                    {/* 2-Column Reality Strip */}
                    <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-zinc-800/70 bg-zinc-950/40 p-2.5">
                      <div className="space-y-1">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          T+1h Reality
                        </div>
                        <CheckpointCell
                          checkpoint={entry.check1h}
                          createdAt={entry.createdAt}
                          offsetMinutes={60}
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          T+4h Reality
                        </div>
                        <CheckpointCell
                          checkpoint={entry.check4h}
                          createdAt={entry.createdAt}
                          offsetMinutes={240}
                        />
                      </div>
                    </div>

                    {/* Card Footer */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          title={entry.tokenAddress}
                          className="font-mono text-[11px] text-zinc-400"
                        >
                          {shortenAddress(entry.tokenAddress)}
                        </span>
                        <CopyButton
                          value={entry.tokenAddress}
                          label={entry.symbol ?? entry.tokenAddress}
                        />
                      </div>
                      <Link
                        href={`/inspect?address=${encodeURIComponent(entry.tokenAddress)}`}
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-500/50 hover:bg-zinc-800 hover:text-white"
                      >
                        <span>Inspect</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* 5. Autonomous Cron Audit Trail (Collapsible Panel) */}
      <section
        ref={cronTrailRef}
        className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/30 scroll-mt-20"
      >
        <button
          type="button"
          onClick={() => setCronDrawerOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-zinc-900/60"
        >
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-semibold text-zinc-200 sm:text-sm">
              Autonomous Cron Audit Trail
            </span>
            <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
              {ledger?.recentRuns.length ?? 0} runs
            </span>
          </div>
          {cronDrawerOpen ? (
            <ChevronUp className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400" />
          )}
        </button>

        {cronDrawerOpen ? (
          <div className="border-t border-zinc-800/80">
            {!ledger || ledger.recentRuns.length === 0 ? (
              <p className="px-4 py-6 text-xs text-zinc-500">
                No autonomous scout runs recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-zinc-800/80 bg-zinc-950/60 uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-2.5 font-medium">Run ID</th>
                      <th className="px-4 py-2.5 font-medium">UTC Timestamp</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 font-medium">Duration</th>
                      <th className="px-4 py-2.5 font-medium">Candidates</th>
                      <th className="px-4 py-2.5 font-medium">Recorded</th>
                      <th className="px-4 py-2.5 font-medium">1h Audits</th>
                      <th className="px-4 py-2.5 font-medium">4h Audits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                    {ledger.recentRuns.map((run) => (
                      <tr key={run.runId} className="hover:bg-zinc-900/40">
                        <td className="px-4 py-2.5 text-zinc-400">
                          {run.runId.slice(0, 8)}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-300">
                          {formatUtcTimestamp(run.startedAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] uppercase ${
                              run.status === "ok"
                                ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                                : run.status === "degraded"
                                  ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                                  : "border-rose-500/35 bg-rose-500/15 text-rose-300"
                            }`}
                          >
                            {run.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">{run.durationMs}ms</td>
                        <td className="px-4 py-2.5">{run.candidatesFound}</td>
                        <td className="px-4 py-2.5">
                          {run.recordedCalls}
                          {run.recordedSymbols.length > 0
                            ? ` (${run.recordedSymbols.join(", ")})`
                            : ""}
                        </td>
                        <td className="px-4 py-2.5">{run.audited1hCount}</td>
                        <td className="px-4 py-2.5">{run.audited4hCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
