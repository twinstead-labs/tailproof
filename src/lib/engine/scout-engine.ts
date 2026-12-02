import "server-only";

import { randomUUID } from "node:crypto";
import {
  CoinGeckoError,
  type SimpleTokenPriceEntry,
  fetchSolanaLongTailPools,
  fetchSolanaSimpleTokenPrices,
  fetchSolanaTokenWithPools,
} from "@/lib/clients/coingecko";
import { runDeterministicAudit } from "@/lib/engine/audit-runner";
import {
  type LedgerStats,
  classifyAuditReality,
  computeLedgerStats,
} from "@/lib/engine/scout-metrics";
import {
  type ScoutRunRecord,
  type StorageMode,
  getLedgerState,
  saveLedgerState,
} from "@/lib/storage/ledger-store";
import type { AuditCheckpoint, AuditLedgerEntry } from "@/lib/types/evidence";

export { classifyAuditReality, computeLedgerStats };
export type { LedgerStats };

export interface ScoutCycleOptions {
  maxNewCalls?: number;
  maxAuditsPerRun?: number;
  dedupHours?: number;
}

export interface ScoutCycleResult {
  ok: boolean;
  run: ScoutRunRecord;
  stats: LedgerStats;
  storageMode: StorageMode;
}

const ONE_HOUR_MS = 60 * 60 * 1000;
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

function createPendingCheckpoint(): AuditCheckpoint {
  return {
    checkedAt: null,
    priceUsd: null,
    liquidityUsd: null,
    priceChangePct: null,
    liquidityChangePct: null,
    realityStatus: "PENDING",
    reason: null,
  };
}

function isCheckpointDue(
  checkpoint: AuditCheckpoint | null,
  ageMs: number,
  thresholdMs: number
): boolean {
  if (ageMs < thresholdMs) {
    return false;
  }
  if (!checkpoint) {
    return true;
  }
  return (
    checkpoint.realityStatus === "PENDING" ||
    checkpoint.realityStatus === "DATA_UNAVAILABLE"
  );
}

/**
 * Executes one autonomous TailProof Scout & Self-Audit cycle:
 * - Phase A: Discovers long-tail Solana pools, audits up to `maxNewCalls` tokens,
 *   and records T+0 snapshots with PENDING 1h/4h checkpoints.
 * - Phase B: Re-checks up to `maxAuditsPerRun` entries due at T+1h or T+4h and
 *   classifies reality against initial T+0 metrics.
 */
export async function runAutonomousScoutCycle(
  options: ScoutCycleOptions = {}
): Promise<ScoutCycleResult> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const maxNewCalls = options.maxNewCalls ?? 3;
  const maxAuditsPerRun = options.maxAuditsPerRun ?? 5;
  const dedupHours = options.dedupHours ?? 6;
  const dedupWindowMs = dedupHours * ONE_HOUR_MS;

  const errors: string[] = [];
  const state = await getLedgerState();
  const entries: AuditLedgerEntry[] = [...state.entries];

  // --- Phase A: Scout & Record (T+0) ---
  let candidatesFound = 0;
  let recordedCalls = 0;
  const recordedSymbols: string[] = [];

  try {
    const scoutResult = await fetchSolanaLongTailPools();
    candidatesFound = scoutResult.candidates.length;

    const recentTokens = new Set<string>();
    for (const existing of entries) {
      const createdMs = Date.parse(existing.createdAt);
      if (
        Number.isFinite(createdMs) &&
        startedMs - createdMs <= dedupWindowMs
      ) {
        recentTokens.add(existing.tokenAddress);
      }
    }

    const selected = scoutResult.candidates
      .filter((c) => !recentTokens.has(c.tokenAddress))
      .slice(0, maxNewCalls);

    for (const candidate of selected) {
      try {
        const packet = await runDeterministicAudit(candidate.tokenAddress, {
          solAmount: 1,
        });

        const priceUsd =
          packet.pillars.tokenPools?.evidence.priceUsd.status === "OK"
            ? packet.pillars.tokenPools.evidence.priceUsd.value
            : candidate.priceUsd;

        const liquidityUsd =
          packet.pillars.tokenPools?.evidence.totalReserveInUsd.status === "OK"
            ? packet.pillars.tokenPools.evidence.totalReserveInUsd.value
            : packet.pillars.tokenPools?.evidence.primaryPoolLiquidityUsd
                  .status === "OK"
              ? packet.pillars.tokenPools.evidence.primaryPoolLiquidityUsd.value
              : candidate.liquidityUsd;

        const poolAddress =
          packet.pillars.tokenPools?.evidence.primaryPoolAddress.status === "OK"
            ? packet.pillars.tokenPools.evidence.primaryPoolAddress.value
            : candidate.poolAddress;

        const symbol =
          packet.pillars.tokenInfo?.evidence.symbol.status === "OK"
            ? packet.pillars.tokenInfo.evidence.symbol.value
            : candidate.baseSymbol;

        const liquidityToFdvPct =
          packet.computedMetrics.liquidityToFdvPct.status === "OK"
            ? packet.computedMetrics.liquidityToFdvPct.value
            : null;

        const roundTripLossPct =
          packet.pillars.executionGuard?.roundTripLossPct.status === "OK"
            ? packet.pillars.executionGuard.roundTripLossPct.value
            : null;

        const tokenProgram =
          packet.pillars.onchain?.evidence.tokenProgram.status === "OK"
            ? packet.pillars.onchain.evidence.tokenProgram.value
            : null;

        const newEntry: AuditLedgerEntry = {
          id: randomUUID(),
          tokenAddress: candidate.tokenAddress,
          poolAddress,
          poolName: candidate.poolName,
          symbol,
          verdict: packet.verdict,
          riskScore: packet.riskScore,
          initialPriceUsd: priceUsd,
          initialLiquidityUsd: liquidityUsd,
          liquidityToFdvPct,
          roundTripLossPct,
          tokenProgram,
          riskFlags: packet.riskFlags,
          createdAt: packet.evaluatedAt,
          check1h: createPendingCheckpoint(),
          check4h: createPendingCheckpoint(),
        };

        entries.unshift(newEntry);
        recentTokens.add(candidate.tokenAddress);
        recordedCalls += 1;
        recordedSymbols.push(symbol ?? candidate.tokenAddress.slice(0, 6));
      } catch (err: unknown) {
        errors.push(
          `Scout audit failed for ${candidate.tokenAddress}: ${err instanceof Error ? err.message : "unknown error"}`
        );
      }
    }
  } catch (err: unknown) {
    errors.push(
      `Long-tail pool scouting failed: ${err instanceof Error ? err.message : "unknown error"}`
    );
  }

  // --- Phase B: Self-Audit Verification (T+1h & T+4h) ---
  let audited1hCount = 0;
  let audited4hCount = 0;

  const dueEntries = entries
    .map((entry, idx) => {
      const createdMs = Date.parse(entry.createdAt);
      if (!Number.isFinite(createdMs)) {
        return null;
      }
      const ageMs = Date.now() - createdMs;
      const due1h = isCheckpointDue(entry.check1h, ageMs, ONE_HOUR_MS);
      const due4h = isCheckpointDue(entry.check4h, ageMs, FOUR_HOURS_MS);
      if (!due1h && !due4h) {
        return null;
      }
      return { entry, idx, due1h, due4h };
    })
    .filter(
      (
        item
      ): item is {
        entry: AuditLedgerEntry;
        idx: number;
        due1h: boolean;
        due4h: boolean;
      } => item !== null
    )
    .slice(0, maxAuditsPerRun);

  if (dueEntries.length > 0) {
    const dueAddresses = dueEntries.map((d) => d.entry.tokenAddress);
    let batchPrices: Record<string, SimpleTokenPriceEntry> = {};
    try {
      batchPrices = await fetchSolanaSimpleTokenPrices(dueAddresses);
    } catch {
      // Non-fatal; primary per-token lookup runs below
    }

    const poolChecks = await Promise.allSettled(
      dueEntries.map((d) => fetchSolanaTokenWithPools(d.entry.tokenAddress))
    );

    for (let i = 0; i < dueEntries.length; i++) {
      const due = dueEntries[i];
      const poolOutcome = poolChecks[i];
      const batchFallback = batchPrices[due.entry.tokenAddress];
      const checkedAt = new Date().toISOString();

      let delisted = false;
      let currentPriceUsd: number | null = null;
      let currentLiquidityUsd: number | null = null;

      if (poolOutcome.status === "fulfilled") {
        const ev = poolOutcome.value.evidence;
        currentPriceUsd =
          ev.priceUsd.status === "OK" ? ev.priceUsd.value : null;
        currentLiquidityUsd =
          ev.totalReserveInUsd.status === "OK"
            ? ev.totalReserveInUsd.value
            : ev.primaryPoolLiquidityUsd.status === "OK"
              ? ev.primaryPoolLiquidityUsd.value
              : null;
      } else if (
        poolOutcome.reason instanceof CoinGeckoError &&
        poolOutcome.reason.code === "NOT_FOUND"
      ) {
        delisted = true;
      } else {
        errors.push(
          `Self-audit fetch failed for ${due.entry.tokenAddress}: ${poolOutcome.reason instanceof Error ? poolOutcome.reason.message : "unknown error"}`
        );
      }

      if (!delisted && batchFallback) {
        if (currentPriceUsd === null && batchFallback.priceUsd !== null) {
          currentPriceUsd = batchFallback.priceUsd;
        }
        if (
          currentLiquidityUsd === null &&
          batchFallback.totalReserveInUsd !== null
        ) {
          currentLiquidityUsd = batchFallback.totalReserveInUsd;
        }
      }

      const reality = classifyAuditReality({
        initialPriceUsd: due.entry.initialPriceUsd,
        initialLiquidityUsd: due.entry.initialLiquidityUsd,
        currentPriceUsd,
        currentLiquidityUsd,
        delisted,
      });

      const checkpoint: AuditCheckpoint = {
        checkedAt,
        priceUsd: currentPriceUsd,
        liquidityUsd: currentLiquidityUsd,
        priceChangePct: reality.priceChangePct,
        liquidityChangePct: reality.liquidityChangePct,
        realityStatus: reality.realityStatus,
        reason: reality.reason,
      };

      const target = entries[due.idx];
      if (due.due1h) {
        target.check1h = checkpoint;
        audited1hCount += 1;
      }
      if (due.due4h) {
        target.check4h = checkpoint;
        audited4hCount += 1;
      }
    }
  }

  const finishedMs = Date.now();
  const status: ScoutRunRecord["status"] =
    errors.length === 0
      ? "ok"
      : recordedCalls > 0 || audited1hCount > 0 || audited4hCount > 0
        ? "degraded"
        : "error";

  const run: ScoutRunRecord = {
    runId: randomUUID(),
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: finishedMs - startedMs,
    status,
    candidatesFound,
    recordedCalls,
    audited1hCount,
    audited4hCount,
    recordedSymbols,
    errors,
  };

  const runs = [run, ...state.runs];
  const storageMode = await saveLedgerState(entries, runs);
  const stats = computeLedgerStats(entries);

  return {
    ok: status !== "error",
    run,
    stats,
    storageMode,
  };
}
