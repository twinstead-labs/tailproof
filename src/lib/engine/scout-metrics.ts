import type {
  AuditCheckpoint,
  AuditLedgerEntry,
  AuditRealityStatus,
  Verdict,
} from "@/lib/types/evidence";

export const ONE_HOUR_MS = 60 * 60 * 1000;
export const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
export const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

export interface ClassifyAuditRealityInput {
  initialPriceUsd: number | null;
  initialLiquidityUsd: number | null;
  currentPriceUsd: number | null;
  currentLiquidityUsd: number | null;
  delisted?: boolean;
}

export interface ClassifyAuditRealityResult {
  realityStatus: AuditRealityStatus;
  priceChangePct: number | null;
  liquidityChangePct: number | null;
  reason: string;
}

export interface LedgerStats {
  totalCalls: number;
  byVerdict: Record<Verdict, number>;
  audited1hCount: number;
  audited4hCount: number;
  warnOrBlockAudited: number;
  warnOrBlockMaterializedRisk: number;
  blockAudited: number;
  blockMaterializedRisk: number;
  warnAudited: number;
  warnMaterializedRisk: number;
  passAudited: number;
  passHeldStable: number;
  pendingAuditsCount: number;
}

export interface PlannedAuditTarget {
  entryIndex: number;
  entry: AuditLedgerEntry;
  due1h: boolean;
  due4h: boolean;
  hasPending: boolean;
  createdMs: number;
}

export interface PlannedAuditBatch {
  expired1hIndices: number[];
  dueTargets: PlannedAuditTarget[];
}

function isResolvedCheckpoint(
  checkpoint: AuditCheckpoint | null
): checkpoint is AuditCheckpoint & {
  realityStatus: "MATERIALIZED_RISK" | "HOLDING_STABLE";
} {
  return (
    checkpoint !== null &&
    (checkpoint.realityStatus === "MATERIALIZED_RISK" ||
      checkpoint.realityStatus === "HOLDING_STABLE")
  );
}

function isRetryableCheckpoint(checkpoint: AuditCheckpoint | null): boolean {
  if (!checkpoint) {
    return true;
  }
  return (
    checkpoint.realityStatus === "PENDING" ||
    checkpoint.realityStatus === "DATA_UNAVAILABLE"
  );
}

/**
 * Plans which ledger entries are eligible for T+1h (1h <= age < 3h) or
 * T+4h (4h <= age <= 12h) verification, marks expired >3h PENDING 1h windows
 * without double-stamping T+4h prices, and sorts PENDING strictly before
 * DATA_UNAVAILABLE retries (oldest first) to prevent queue starvation.
 */
export function planAuditCheckpoints(
  entries: AuditLedgerEntry[],
  nowMs: number,
  maxAuditsPerRun: number
): PlannedAuditBatch {
  const expired1hIndices: number[] = [];
  const eligible: PlannedAuditTarget[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const createdMs = Date.parse(entry.createdAt);
    if (!Number.isFinite(createdMs)) {
      continue;
    }

    const ageMs = nowMs - createdMs;

    if (
      ageMs >= THREE_HOURS_MS &&
      (!entry.check1h || entry.check1h.realityStatus === "PENDING")
    ) {
      expired1hIndices.push(i);
    }

    const due1h =
      ageMs >= ONE_HOUR_MS &&
      ageMs < THREE_HOURS_MS &&
      isRetryableCheckpoint(entry.check1h);

    const due4h =
      ageMs >= FOUR_HOURS_MS &&
      ageMs <= TWELVE_HOURS_MS &&
      isRetryableCheckpoint(entry.check4h);

    if (!due1h && !due4h) {
      continue;
    }

    const hasPending =
      (due1h && (!entry.check1h || entry.check1h.realityStatus === "PENDING")) ||
      (due4h && (!entry.check4h || entry.check4h.realityStatus === "PENDING"));

    eligible.push({
      entryIndex: i,
      entry,
      due1h,
      due4h,
      hasPending,
      createdMs,
    });
  }

  eligible.sort((a, b) => {
    if (a.hasPending !== b.hasPending) {
      return a.hasPending ? -1 : 1;
    }
    return a.createdMs - b.createdMs;
  });

  return {
    expired1hIndices,
    dueTargets: eligible.slice(0, maxAuditsPerRun),
  };
}

/**
 * Deterministically classifies T+1h / T+4h post-audit reality against T+0 snapshot.
 * Strictly fail-closed: missing live metrics or uncomputable deltas become
 * DATA_UNAVAILABLE (never 0 or false HOLDING_STABLE).
 */
export function classifyAuditReality(
  input: ClassifyAuditRealityInput
): ClassifyAuditRealityResult {
  if (input.delisted === true) {
    return {
      realityStatus: "MATERIALIZED_RISK",
      priceChangePct: null,
      liquidityChangePct: null,
      reason: "Pool/token no longer indexed or delisted after initial call.",
    };
  }

  if (input.currentPriceUsd === null && input.currentLiquidityUsd === null) {
    return {
      realityStatus: "DATA_UNAVAILABLE",
      priceChangePct: null,
      liquidityChangePct: null,
      reason: "Live price and liquidity metrics are unavailable.",
    };
  }

  const priceChangePct =
    input.initialPriceUsd !== null &&
    input.initialPriceUsd > 0 &&
    input.currentPriceUsd !== null &&
    Number.isFinite(input.currentPriceUsd)
      ? ((input.currentPriceUsd - input.initialPriceUsd) /
          input.initialPriceUsd) *
        100
      : null;

  const liquidityChangePct =
    input.initialLiquidityUsd !== null &&
    input.initialLiquidityUsd > 0 &&
    input.currentLiquidityUsd !== null &&
    Number.isFinite(input.currentLiquidityUsd)
      ? ((input.currentLiquidityUsd - input.initialLiquidityUsd) /
          input.initialLiquidityUsd) *
        100
      : null;

  if (priceChangePct === null && liquidityChangePct === null) {
    return {
      realityStatus: "DATA_UNAVAILABLE",
      priceChangePct: null,
      liquidityChangePct: null,
      reason: "Unable to compute price or liquidity delta against T+0 baseline.",
    };
  }

  if (liquidityChangePct !== null && liquidityChangePct <= -30) {
    return {
      realityStatus: "MATERIALIZED_RISK",
      priceChangePct,
      liquidityChangePct,
      reason: `Liquidity drained by ${Math.abs(liquidityChangePct).toFixed(2)}% (>= 30% threshold).`,
    };
  }

  if (priceChangePct !== null && priceChangePct <= -40) {
    return {
      realityStatus: "MATERIALIZED_RISK",
      priceChangePct,
      liquidityChangePct,
      reason: `Price dropped by ${Math.abs(priceChangePct).toFixed(2)}% (>= 40% threshold).`,
    };
  }

  return {
    realityStatus: "HOLDING_STABLE",
    priceChangePct,
    liquidityChangePct,
    reason: "Price and liquidity remained within stability thresholds.",
  };
}

/**
 * Computes transparent "Calls vs Reality" metrics across the autonomous ledger.
 */
export function computeLedgerStats(entries: AuditLedgerEntry[]): LedgerStats {
  const byVerdict: Record<Verdict, number> = {
    PASS: 0,
    WARN: 0,
    BLOCK: 0,
    INSUFFICIENT_DATA: 0,
  };

  let audited1hCount = 0;
  let audited4hCount = 0;
  let warnOrBlockAudited = 0;
  let warnOrBlockMaterializedRisk = 0;
  let blockAudited = 0;
  let blockMaterializedRisk = 0;
  let warnAudited = 0;
  let warnMaterializedRisk = 0;
  let passAudited = 0;
  let passHeldStable = 0;
  let pendingAuditsCount = 0;

  for (const entry of entries) {
    byVerdict[entry.verdict] = (byVerdict[entry.verdict] ?? 0) + 1;

    const resolved1h = isResolvedCheckpoint(entry.check1h);
    const resolved4h = isResolvedCheckpoint(entry.check4h);

    if (resolved1h) {
      audited1hCount += 1;
    }
    if (resolved4h) {
      audited4hCount += 1;
    }

    if (
      entry.check1h?.realityStatus === "PENDING" ||
      entry.check4h?.realityStatus === "PENDING"
    ) {
      pendingAuditsCount += 1;
    }

    const latestOutcome = resolved4h
      ? entry.check4h!.realityStatus
      : resolved1h
        ? entry.check1h!.realityStatus
        : null;

    if (latestOutcome !== null) {
      if (entry.verdict === "BLOCK") {
        blockAudited += 1;
        warnOrBlockAudited += 1;
        if (latestOutcome === "MATERIALIZED_RISK") {
          blockMaterializedRisk += 1;
          warnOrBlockMaterializedRisk += 1;
        }
      } else if (entry.verdict === "WARN") {
        warnAudited += 1;
        warnOrBlockAudited += 1;
        if (latestOutcome === "MATERIALIZED_RISK") {
          warnMaterializedRisk += 1;
          warnOrBlockMaterializedRisk += 1;
        }
      } else if (entry.verdict === "PASS") {
        passAudited += 1;
        if (latestOutcome === "HOLDING_STABLE") {
          passHeldStable += 1;
        }
      }
    }
  }

  return {
    totalCalls: entries.length,
    byVerdict,
    audited1hCount,
    audited4hCount,
    warnOrBlockAudited,
    warnOrBlockMaterializedRisk,
    blockAudited,
    blockMaterializedRisk,
    warnAudited,
    warnMaterializedRisk,
    passAudited,
    passHeldStable,
    pendingAuditsCount,
  };
}
