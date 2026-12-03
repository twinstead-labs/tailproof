import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyAuditReality,
  computeLedgerStats,
  planAuditCheckpoints,
} from "@/lib/engine/scout-metrics";
import type { AuditLedgerEntry } from "@/lib/types/evidence";

function makeEntry(
  overrides: Partial<AuditLedgerEntry> & {
    id: string;
    verdict: AuditLedgerEntry["verdict"];
  }
): AuditLedgerEntry {
  return {
    tokenAddress: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    poolAddress: "Pool111111111111111111111111111111111111111",
    poolName: "TEST / SOL",
    symbol: "TEST",
    riskScore: 0,
    initialPriceUsd: 1.0,
    initialLiquidityUsd: 100_000,
    liquidityToFdvPct: 5.0,
    roundTripLossPct: 0.5,
    tokenProgram: "SPL_TOKEN",
    riskFlags: [],
    createdAt: "2026-12-02T10:00:00.000Z",
    check1h: null,
    check4h: null,
    ...overrides,
  };
}

describe("TailProof Self-Auditing Scout Metrics", () => {
  it("1. classifies LP drain (-35% liquidity drop) as MATERIALIZED_RISK", () => {
    const result = classifyAuditReality({
      initialPriceUsd: 1.0,
      initialLiquidityUsd: 100_000,
      currentPriceUsd: 0.9,
      currentLiquidityUsd: 65_000,
    });

    assert.equal(result.realityStatus, "MATERIALIZED_RISK");
    assert.equal(result.liquidityChangePct, -35);
    assert.ok(Math.abs((result.priceChangePct ?? 0) - -10) < 1e-9);
    assert.match(result.reason, /Liquidity drained/);
  });

  it("2. classifies severe price drop (-45%) as MATERIALIZED_RISK", () => {
    const result = classifyAuditReality({
      initialPriceUsd: 2.0,
      initialLiquidityUsd: 100_000,
      currentPriceUsd: 1.1,
      currentLiquidityUsd: 90_000,
    });

    assert.equal(result.realityStatus, "MATERIALIZED_RISK");
    assert.ok(Math.abs((result.priceChangePct ?? 0) - -45) < 1e-9);
    assert.equal(result.liquidityChangePct, -10);
    assert.match(result.reason, /Price dropped/);
  });

  it("3. classifies delisted / not found token as MATERIALIZED_RISK", () => {
    const result = classifyAuditReality({
      initialPriceUsd: 0.05,
      initialLiquidityUsd: 25_000,
      currentPriceUsd: null,
      currentLiquidityUsd: null,
      delisted: true,
    });

    assert.equal(result.realityStatus, "MATERIALIZED_RISK");
    assert.equal(result.priceChangePct, null);
    assert.equal(result.liquidityChangePct, null);
    assert.match(result.reason, /delisted/i);
  });

  it("4. classifies stable pool (-8% price, -5% liquidity) as HOLDING_STABLE", () => {
    const result = classifyAuditReality({
      initialPriceUsd: 1.0,
      initialLiquidityUsd: 100_000,
      currentPriceUsd: 0.92,
      currentLiquidityUsd: 95_000,
    });

    assert.equal(result.realityStatus, "HOLDING_STABLE");
    assert.ok(Math.abs((result.priceChangePct ?? 0) - -8) < 1e-9);
    assert.equal(result.liquidityChangePct, -5);
  });

  it("5. fails closed with DATA_UNAVAILABLE when live price and liquidity are both null", () => {
    const result = classifyAuditReality({
      initialPriceUsd: 1.0,
      initialLiquidityUsd: 100_000,
      currentPriceUsd: null,
      currentLiquidityUsd: null,
    });

    assert.equal(result.realityStatus, "DATA_UNAVAILABLE");
    assert.equal(result.priceChangePct, null);
    assert.equal(result.liquidityChangePct, null);
  });

  it("6. computeLedgerStats accurately tallies Calls vs Reality across BLOCK, WARN, PASS, and PENDING", () => {
    const entries: AuditLedgerEntry[] = [
      makeEntry({
        id: "1",
        verdict: "BLOCK",
        riskScore: 80,
        check1h: {
          checkedAt: "2026-12-02T11:00:00.000Z",
          priceUsd: 0.1,
          liquidityUsd: 5_000,
          priceChangePct: -90,
          liquidityChangePct: -95,
          realityStatus: "MATERIALIZED_RISK",
        },
        check4h: {
          checkedAt: null,
          priceUsd: null,
          liquidityUsd: null,
          priceChangePct: null,
          liquidityChangePct: null,
          realityStatus: "PENDING",
        },
      }),
      makeEntry({
        id: "2",
        verdict: "WARN",
        riskScore: 35,
        check1h: {
          checkedAt: "2026-12-02T11:00:00.000Z",
          priceUsd: 0.95,
          liquidityUsd: 92_000,
          priceChangePct: -5,
          liquidityChangePct: -8,
          realityStatus: "HOLDING_STABLE",
        },
        check4h: {
          checkedAt: "2026-12-02T14:00:00.000Z",
          priceUsd: 0.4,
          liquidityUsd: 40_000,
          priceChangePct: -60,
          liquidityChangePct: -60,
          realityStatus: "MATERIALIZED_RISK",
        },
      }),
      makeEntry({
        id: "3",
        verdict: "PASS",
        riskScore: 0,
        check1h: {
          checkedAt: "2026-12-02T11:00:00.000Z",
          priceUsd: 1.05,
          liquidityUsd: 102_000,
          priceChangePct: 5,
          liquidityChangePct: 2,
          realityStatus: "HOLDING_STABLE",
        },
        check4h: {
          checkedAt: null,
          priceUsd: null,
          liquidityUsd: null,
          priceChangePct: null,
          liquidityChangePct: null,
          realityStatus: "PENDING",
        },
      }),
      makeEntry({
        id: "4",
        verdict: "PASS",
        riskScore: 0,
        check1h: {
          checkedAt: null,
          priceUsd: null,
          liquidityUsd: null,
          priceChangePct: null,
          liquidityChangePct: null,
          realityStatus: "PENDING",
        },
        check4h: {
          checkedAt: null,
          priceUsd: null,
          liquidityUsd: null,
          priceChangePct: null,
          liquidityChangePct: null,
          realityStatus: "PENDING",
        },
      }),
    ];

    const stats = computeLedgerStats(entries);

    assert.equal(stats.totalCalls, 4);
    assert.deepEqual(stats.byVerdict, {
      PASS: 2,
      WARN: 1,
      BLOCK: 1,
      INSUFFICIENT_DATA: 0,
    });
    assert.equal(stats.audited1hCount, 3);
    assert.equal(stats.audited4hCount, 1);
    assert.equal(stats.warnOrBlockAudited, 2);
    assert.equal(stats.warnOrBlockMaterializedRisk, 2);
    assert.equal(stats.blockAudited, 1);
    assert.equal(stats.blockMaterializedRisk, 1);
    assert.equal(stats.warnAudited, 1);
    assert.equal(stats.warnMaterializedRisk, 1);
    assert.equal(stats.passAudited, 1);
    assert.equal(stats.passHeldStable, 1);
    assert.equal(stats.pendingAuditsCount, 3);
  });

  it("7. classifyAuditReality returns DATA_UNAVAILABLE when initial baseline price and liquidity are both null", () => {
    const result = classifyAuditReality({
      initialPriceUsd: null,
      initialLiquidityUsd: null,
      currentPriceUsd: 1.25,
      currentLiquidityUsd: 200_000,
    });

    assert.equal(result.realityStatus, "DATA_UNAVAILABLE");
    assert.equal(result.priceChangePct, null);
    assert.equal(result.liquidityChangePct, null);
    assert.match(result.reason, /T\+0 baseline/);
  });

  it("8. planAuditCheckpoints expires >3h PENDING 1h windows without double-stamping T+4h onto check1h and prioritizes PENDING over retries", () => {
    const nowMs = Date.parse("2026-12-02T15:00:00.000Z");

    const agedOver4hPending1h = makeEntry({
      id: "aged-4h",
      verdict: "WARN",
      createdAt: "2026-12-02T10:30:00.000Z", // 4.5h old (> 3h, inside 4h–12h)
      check1h: {
        checkedAt: null,
        priceUsd: null,
        liquidityUsd: null,
        priceChangePct: null,
        liquidityChangePct: null,
        realityStatus: "PENDING",
      },
      check4h: {
        checkedAt: null,
        priceUsd: null,
        liquidityUsd: null,
        priceChangePct: null,
        liquidityChangePct: null,
        realityStatus: "PENDING",
      },
    });

    const retry1hUnavailable = makeEntry({
      id: "retry-1h",
      verdict: "PASS",
      createdAt: "2026-12-02T13:30:00.000Z", // 1.5h old
      check1h: {
        checkedAt: "2026-12-02T14:35:00.000Z",
        priceUsd: null,
        liquidityUsd: null,
        priceChangePct: null,
        liquidityChangePct: null,
        realityStatus: "DATA_UNAVAILABLE",
      },
      check4h: {
        checkedAt: null,
        priceUsd: null,
        liquidityUsd: null,
        priceChangePct: null,
        liquidityChangePct: null,
        realityStatus: "PENDING",
      },
    });

    const plan = planAuditCheckpoints(
      [retry1hUnavailable, agedOver4hPending1h],
      nowMs,
      5
    );

    assert.deepEqual(plan.expired1hIndices, [1]);
    assert.equal(plan.dueTargets.length, 2);
    // PENDING target comes strictly before DATA_UNAVAILABLE retry
    assert.equal(plan.dueTargets[0].entry.id, "aged-4h");
    assert.equal(plan.dueTargets[0].due1h, false);
    assert.equal(plan.dueTargets[0].due4h, true);
    assert.equal(plan.dueTargets[1].entry.id, "retry-1h");
    assert.equal(plan.dueTargets[1].due1h, true);
    assert.equal(plan.dueTargets[1].due4h, false);
  });
});
