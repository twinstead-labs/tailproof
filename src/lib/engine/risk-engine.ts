import type {
  SolanaPoolOhlcvResult,
  SolanaRecentTradesResult,
  SolanaTokenInfoResult,
  SolanaTokenPoolsResult,
  SolanaTopHoldersResult,
} from "@/lib/clients/coingecko";
import type { JupiterRoundTripResult } from "@/lib/clients/jupiter";
import type { SolanaMintOnchainResult } from "@/lib/clients/solana-rpc";
import {
  type EvidenceField,
  type RiskFlag,
  type Verdict,
  okEvidence,
  parseFiniteNumber,
  unavailableEvidence,
} from "@/lib/types/evidence";

export const TAILPROOF_ATTRIBUTION = "Powered by CoinGecko API";
export const TAILPROOF_DISCLAIMER =
  "Risk scores, flags, and PASS/WARN/BLOCK verdicts are computed by TailProof — not CoinGecko fields.";

export interface SourceErrorEntry {
  source: string;
  code: string;
  message: string;
}

export interface RiskEngineInput {
  tokenAddress: string;
  evaluatedAt?: string;
  tokenInfo?: SolanaTokenInfoResult | null;
  tokenPools?: SolanaTokenPoolsResult | null;
  topHolders?: SolanaTopHoldersResult | null;
  ohlcv?: SolanaPoolOhlcvResult | null;
  recentTrades?: SolanaRecentTradesResult | null;
  onchain?: SolanaMintOnchainResult | null;
  executionGuard?: JupiterRoundTripResult | null;
  sourceErrors?: SourceErrorEntry[];
}

export interface ComputedMetrics {
  liquidityToFdvPct: EvidenceField<number>;
  effectiveTop10Pct: EvidenceField<number>;
}

export interface TokenAuditPacket {
  tokenAddress: string;
  evaluatedAt: string;
  latencyMs: number | null;
  verdict: Verdict;
  riskScore: number | null;
  isCriticalOverride: boolean;
  issuerControlledContext: boolean;
  riskFlags: RiskFlag[];
  computedMetrics: ComputedMetrics;
  missingEvidenceIds: string[];
  evidenceMap: Record<string, EvidenceField<unknown>>;
  pillars: {
    tokenInfo: SolanaTokenInfoResult | null;
    tokenPools: SolanaTokenPoolsResult | null;
    topHolders: SolanaTopHoldersResult | null;
    ohlcv: SolanaPoolOhlcvResult | null;
    recentTrades: SolanaRecentTradesResult | null;
    onchain: SolanaMintOnchainResult | null;
    executionGuard: JupiterRoundTripResult | null;
  };
  sourceErrors: SourceErrorEntry[];
  attribution: string;
  disclaimer: string;
}

function registerFields(
  registry: Record<string, EvidenceField<unknown>>,
  fields: Array<EvidenceField<unknown> | null | undefined>
) {
  for (const field of fields) {
    if (field) {
      registry[field.id] = field;
    }
  }
}

/**
 * Pure deterministic risk evaluation engine.
 * Computes liquidity ratios, rule-based risk flags with exact evidence provenance,
 * clamped 0-100 risk score, and fail-closed PASS / WARN / BLOCK / INSUFFICIENT_DATA verdict.
 */
export function evaluateTokenRisk(input: RiskEngineInput): TokenAuditPacket {
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  const tokenInfo = input.tokenInfo ?? null;
  const tokenPools = input.tokenPools ?? null;
  const topHolders = input.topHolders ?? null;
  const ohlcv = input.ohlcv ?? null;
  const recentTrades = input.recentTrades ?? null;
  const onchain = input.onchain ?? null;
  const executionGuard = input.executionGuard ?? null;

  // 1. Collect every EvidenceField from all available pillars into O(1) registry
  const evidenceMap: Record<string, EvidenceField<unknown>> = {};

  if (tokenInfo) {
    registerFields(evidenceMap, [
      tokenInfo.evidence.name,
      tokenInfo.evidence.symbol,
      tokenInfo.evidence.imageUrl,
      tokenInfo.evidence.gtScore,
      tokenInfo.evidence.mintAuthority,
      tokenInfo.evidence.freezeAuthority,
      tokenInfo.evidence.holders,
    ]);
  }

  if (tokenPools) {
    registerFields(evidenceMap, [
      tokenPools.evidence.priceUsd,
      tokenPools.evidence.fdvUsd,
      tokenPools.evidence.marketCapUsd,
      tokenPools.evidence.totalReserveInUsd,
      tokenPools.evidence.primaryPoolAddress,
      tokenPools.evidence.primaryPoolLiquidityUsd,
    ]);
  }

  if (topHolders) {
    registerFields(evidenceMap, [
      topHolders.evidence.top1HolderPct,
      topHolders.evidence.top10HoldersPct,
    ]);
  }

  if (ohlcv) {
    registerFields(evidenceMap, [
      ohlcv.evidence.candleCount,
      ohlcv.evidence.periodPriceChangePct,
    ]);
  }

  if (recentTrades) {
    registerFields(evidenceMap, [
      recentTrades.evidence.recentBuyCount,
      recentTrades.evidence.recentSellCount,
      recentTrades.evidence.buyVolumeUsd,
      recentTrades.evidence.sellVolumeUsd,
    ]);
  }

  if (onchain) {
    registerFields(evidenceMap, [
      onchain.evidence.tokenProgram,
      onchain.evidence.decimals,
      onchain.evidence.supplyRaw,
      onchain.evidence.mintAuthority,
      onchain.evidence.freezeAuthority,
    ]);
    if (onchain.token2022Extensions) {
      registerFields(evidenceMap, [
        onchain.token2022Extensions.detectedExtensions,
        onchain.token2022Extensions.permanentDelegate,
        onchain.token2022Extensions.transferFeeConfig,
        onchain.token2022Extensions.transferHook,
      ]);
    }
  }

  if (executionGuard) {
    registerFields(evidenceMap, [
      executionGuard.returnSol,
      executionGuard.roundTripLossPct,
      executionGuard.sellRouteBlocked,
      executionGuard.impliedBuyPriceSol,
      executionGuard.cgBuySpreadPct,
      executionGuard.leg1.outAmountRaw,
      executionGuard.leg1.priceImpactPct,
      executionGuard.leg1.routeCount,
    ]);
    if (executionGuard.leg2) {
      registerFields(evidenceMap, [
        executionGuard.leg2.outAmountRaw,
        executionGuard.leg2.priceImpactPct,
        executionGuard.leg2.routeCount,
      ]);
    }
  }

  // 2. Deterministic computed metrics
  const totalReserveField = tokenPools?.evidence.totalReserveInUsd;
  const primaryPoolLiqField = tokenPools?.evidence.primaryPoolLiquidityUsd;
  const fdvField = tokenPools?.evidence.fdvUsd;

  const effectiveLiqField =
    totalReserveField &&
    totalReserveField.status === "OK" &&
    totalReserveField.value !== null
      ? totalReserveField
      : primaryPoolLiqField &&
          primaryPoolLiqField.status === "OK" &&
          primaryPoolLiqField.value !== null
        ? primaryPoolLiqField
        : null;

  const effectiveLiquidityUsd = effectiveLiqField?.value ?? null;

  const primaryFdvField =
    fdvField &&
    fdvField.status === "OK" &&
    fdvField.value !== null &&
    fdvField.value > 0
      ? fdvField
      : null;

  let derivedFdvField: EvidenceField<number> | null = null;
  if (!primaryFdvField) {
    const priceField = tokenPools?.evidence.priceUsd;
    const supplyField = onchain?.evidence.supplyRaw;
    const decimalsField = onchain?.evidence.decimals;

    const priceUsd =
      priceField?.status === "OK" &&
      priceField.value !== null &&
      Number.isFinite(priceField.value) &&
      priceField.value > 0
        ? priceField.value
        : null;
    const supplyNum =
      supplyField?.status === "OK" && supplyField.value !== null
        ? parseFiniteNumber(supplyField.value)
        : null;
    const decimals =
      decimalsField?.status === "OK" &&
      decimalsField.value !== null &&
      Number.isInteger(decimalsField.value) &&
      decimalsField.value >= 0 &&
      decimalsField.value <= 18
        ? decimalsField.value
        : null;

    if (
      priceUsd !== null &&
      supplyNum !== null &&
      supplyNum > 0 &&
      decimals !== null
    ) {
      const derivedFdv = (supplyNum / Math.pow(10, decimals)) * priceUsd;
      if (Number.isFinite(derivedFdv) && derivedFdv > 0) {
        derivedFdvField = okEvidence({
          id: "tp.computed.derived_fdv_usd",
          label: "On-Chain Derived FDV (USD)",
          value: derivedFdv,
          source: "TAILPROOF_COMPUTED",
          endpoint: "RPC:getAccountInfo + COINGECKO_TOKEN_POOLS",
          rawPath: "(rpc.mint.supply_raw / 10^rpc.mint.decimals) * cg.token.price_usd",
          fetchedAt: evaluatedAt,
        });
        evidenceMap[derivedFdvField.id] = derivedFdvField;
      }
    }
  }

  const effectiveFdvField = primaryFdvField ?? derivedFdvField;
  const fdvUsd = effectiveFdvField?.value ?? null;
  const fdvEndpoint =
    effectiveFdvField?.id === "tp.computed.derived_fdv_usd"
      ? "RPC:getAccountInfo + COINGECKO_TOKEN_POOLS"
      : (effectiveLiqField?.endpoint ??
        fdvField?.endpoint ??
        "TAILPROOF_RISK_ENGINE");

  const liquidityToFdvPct: EvidenceField<number> =
    effectiveLiquidityUsd !== null &&
    fdvUsd !== null &&
    fdvUsd > 0 &&
    effectiveFdvField !== null
      ? okEvidence({
          id: "tp.computed.liquidity_to_fdv_pct",
          label: "Liquidity to FDV Ratio (%)",
          value: (effectiveLiquidityUsd / fdvUsd) * 100,
          source: "TAILPROOF_COMPUTED",
          endpoint: fdvEndpoint,
          rawPath: `(${effectiveLiqField?.id ?? "liquidity"} / ${effectiveFdvField.id}) * 100`,
          fetchedAt: evaluatedAt,
        })
      : unavailableEvidence({
          id: "tp.computed.liquidity_to_fdv_pct",
          label: "Liquidity to FDV Ratio (%)",
          source: "TAILPROOF_COMPUTED",
          endpoint: fdvField?.endpoint ?? "TAILPROOF_RISK_ENGINE",
          rawPath: "(effectiveLiquidityUsd / effectiveFdvUsd) * 100",
          fetchedAt: evaluatedAt,
          error:
            effectiveLiquidityUsd === null
              ? "Effective liquidity USD is unavailable."
              : "FDV USD is missing or non-positive.",
        });

  const topHolders10Field = topHolders?.evidence.top10HoldersPct;
  const infoHoldersField = tokenInfo?.evidence.holders;
  const infoTop10Val =
    infoHoldersField?.status === "OK"
      ? (infoHoldersField.value?.top10Pct ?? null)
      : null;

  let effectiveTop10Pct: EvidenceField<number>;
  let effectiveTop10SourceIds: string[] = [];

  if (
    topHolders10Field &&
    topHolders10Field.status === "OK" &&
    topHolders10Field.value !== null
  ) {
    effectiveTop10Pct = okEvidence({
      id: "tp.computed.effective_top10_pct",
      label: "Top 10 Holder Concentration (%)",
      value: topHolders10Field.value,
      source: "COINGECKO_TOP_HOLDERS",
      endpoint: topHolders10Field.endpoint,
      rawPath: topHolders10Field.rawPath,
      fetchedAt: topHolders10Field.fetchedAt,
    });
    effectiveTop10SourceIds = [
      "tp.computed.effective_top10_pct",
      topHolders10Field.id,
    ];
  } else if (infoHoldersField && infoTop10Val !== null) {
    effectiveTop10Pct = okEvidence({
      id: "tp.computed.effective_top10_pct",
      label: "Top 10 Holder Concentration (%)",
      value: infoTop10Val,
      source: "COINGECKO_TOKEN_INFO",
      endpoint: infoHoldersField.endpoint,
      rawPath: `${infoHoldersField.rawPath}.distribution_percentage.top_10`,
      fetchedAt: infoHoldersField.fetchedAt,
    });
    effectiveTop10SourceIds = [
      "tp.computed.effective_top10_pct",
      infoHoldersField.id,
    ];
  } else {
    effectiveTop10Pct = unavailableEvidence({
      id: "tp.computed.effective_top10_pct",
      label: "Top 10 Holder Concentration (%)",
      source: "TAILPROOF_COMPUTED",
      endpoint: "TAILPROOF_RISK_ENGINE",
      rawPath: "topHolders.top10HoldersPct ?? tokenInfo.holders.top10Pct",
      fetchedAt: evaluatedAt,
    });
  }

  registerFields(evidenceMap, [liquidityToFdvPct, effectiveTop10Pct]);

  // 3. Deterministic Risk Rules
  const riskFlags: RiskFlag[] = [];
  let rawScore = 0;

  // --- Execution Guard (Jupiter Round-Trip) ---
  const sellBlockedField = executionGuard?.sellRouteBlocked;
  const sellBlocked =
    sellBlockedField?.status === "OK" && sellBlockedField.value === true;

  if (sellBlocked && sellBlockedField) {
    rawScore += 60;
    riskFlags.push({
      code: "SELL_ROUTE_BLOCKED",
      severity: "CRITICAL",
      title: "Sell Route Blocked (Honeypot Signal)",
      detail:
        "Jupiter buy simulation succeeded, but the immediate sell simulation returned NO_ROUTE. Token may have frozen transfers or one-way liquidity.",
      evidenceIds: [
        sellBlockedField.id,
        executionGuard?.leg1.outAmountRaw.id ?? "jup.leg1.out_amount",
      ],
    });
  }

  const lossField = executionGuard?.roundTripLossPct;
  const roundTripLossPct =
    lossField?.status === "OK" ? lossField.value : null;

  if (roundTripLossPct !== null && lossField) {
    if (roundTripLossPct > 15) {
      rawScore += 45;
      riskFlags.push({
        code: "EXTREME_ROUNDTRIP_LOSS",
        severity: "CRITICAL",
        title: "Extreme Round-Trip Execution Loss",
        detail: `Simulated ${executionGuard?.solAmount ?? 1} SOL round-trip loses ${roundTripLossPct.toFixed(2)}% (> 15% threshold).`,
        evidenceIds: [lossField.id],
      });
    } else if (roundTripLossPct > 5) {
      rawScore += 20;
      riskFlags.push({
        code: "ELEVATED_ROUNDTRIP_LOSS",
        severity: "WARN",
        title: "Elevated Round-Trip Execution Loss",
        detail: `Simulated ${executionGuard?.solAmount ?? 1} SOL round-trip loses ${roundTripLossPct.toFixed(2)}% (> 5% threshold).`,
        evidenceIds: [lossField.id],
      });
    }
  }

  const spreadField = executionGuard?.cgBuySpreadPct;
  const cgBuySpreadPct =
    spreadField?.status === "OK" ? spreadField.value : null;

  if (cgBuySpreadPct !== null && spreadField && Math.abs(cgBuySpreadPct) > 5) {
    rawScore += 15;
    riskFlags.push({
      code: "CG_JUPITER_SPREAD_DEVIATION",
      severity: "WARN",
      title: "CoinGecko vs Jupiter Spot Spread Deviation",
      detail: `Implied Jupiter execution price deviates by ${cgBuySpreadPct.toFixed(2)}% from CoinGecko spot (> 5% threshold).`,
      evidenceIds: [spreadField.id],
    });
  }

  // --- Liquidity & Valuation ---
  const gtScoreField = tokenInfo?.evidence.gtScore;
  const gtScoreVal =
    gtScoreField?.status === "OK" && gtScoreField.value !== null
      ? gtScoreField.value
      : null;
  const isBlueChipFloatException =
    effectiveLiquidityUsd !== null &&
    effectiveLiquidityUsd >= 1_000_000 &&
    gtScoreVal !== null &&
    gtScoreVal >= 65;

  const liqToFdvVal =
    liquidityToFdvPct.status === "OK" ? liquidityToFdvPct.value : null;

  if (liqToFdvVal !== null && effectiveLiqField && effectiveFdvField) {
    if (liqToFdvVal < 0.5) {
      if (isBlueChipFloatException && gtScoreField) {
        rawScore += 15;
        riskFlags.push({
          code: "LOW_DEX_FLOAT_VS_FDV",
          severity: "WARN",
          title: "Low DEX Liquidity vs FDV (Substantial Pool Depth)",
          detail: `Liquidity-to-FDV ratio is ${liqToFdvVal.toFixed(2)}% (< 0.5%), but on-chain DEX liquidity is substantial ($${effectiveLiquidityUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} >= $1M) and GT Score is ${gtScoreVal.toFixed(1)} (>= 65); low DEX-to-FDV ratio may reflect CEX-dominated liquidity or locked supply.`,
          evidenceIds: [
            liquidityToFdvPct.id,
            effectiveLiqField.id,
            effectiveFdvField.id,
            gtScoreField.id,
          ],
        });
      } else {
        rawScore += 40;
        riskFlags.push({
          code: "CRITICAL_LIQ_TO_FDV",
          severity: "CRITICAL",
          title: "Critically Thin Liquidity vs FDV",
          detail: `Liquidity-to-FDV ratio is ${liqToFdvVal.toFixed(2)}% (< 0.5% critical floor) without blue-chip DEX depth (>= $1M) and GT Score (>= 65) qualification. High slippage and exit-liquidity risk.`,
          evidenceIds: [
            liquidityToFdvPct.id,
            effectiveLiqField.id,
            effectiveFdvField.id,
          ],
        });
      }
    } else if (liqToFdvVal < 2.0) {
      rawScore += 20;
      riskFlags.push({
        code: "THIN_LIQ_TO_FDV",
        severity: "WARN",
        title: "Thin Liquidity vs FDV",
        detail: `Liquidity-to-FDV ratio is ${liqToFdvVal.toFixed(2)}% (< 2.0% threshold).`,
        evidenceIds: [
          liquidityToFdvPct.id,
          effectiveLiqField.id,
          effectiveFdvField.id,
        ],
      });
    }
  }

  if (
    effectiveLiquidityUsd !== null &&
    effectiveLiqField &&
    effectiveLiquidityUsd < 25000
  ) {
    rawScore += 20;
    riskFlags.push({
      code: "LOW_ABSOLUTE_LIQUIDITY",
      severity: "WARN",
      title: "Low Absolute Pool Liquidity",
      detail: `Effective USD liquidity is $${effectiveLiquidityUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })} (< $25,000 threshold).`,
      evidenceIds: [effectiveLiqField.id],
    });
  }

  // --- Modern Solana On-Chain Checks (RPC) ---
  const ext = onchain?.token2022Extensions;
  if (ext) {
    const permField = ext.permanentDelegate;
    if (permField.status === "OK" && permField.value?.active === true) {
      rawScore += 40;
      riskFlags.push({
        code: "TOKEN2022_PERMANENT_DELEGATE",
        severity: "CRITICAL",
        title: "Token-2022 Permanent Delegate Active",
        detail:
          "Mint retains an active PermanentDelegate (authority can transfer or burn tokens from any wallet; expected for some regulated stablecoins, critical rug risk on unverified long-tail tokens).",
        evidenceIds: [permField.id],
      });
    }

    const hookField = ext.transferHook;
    if (
      hookField.status === "OK" &&
      hookField.value?.active === true &&
      hookField.value.programId !== null
    ) {
      rawScore += 35;
      riskFlags.push({
        code: "TOKEN2022_TRANSFER_HOOK_ACTIVE",
        severity: "CRITICAL",
        title: "Token-2022 Transfer Hook Active",
        detail: `Mint executes custom external TransferHook program (${hookField.value.programId}) on every transfer.`,
        evidenceIds: [hookField.id],
      });
    }

    const feeField = ext.transferFeeConfig;
    if (feeField.status === "OK" && feeField.value) {
      const feeBps = feeField.value.feeBasisPoints;
      const feeAuthority = feeField.value.transferFeeConfigAuthority;

      if (feeBps !== null && feeBps >= 500) {
        rawScore += 35;
        riskFlags.push({
          code: "TOKEN2022_HIGH_TRANSFER_FEE",
          severity: "CRITICAL",
          title: "Token-2022 High Transfer Fee",
          detail: `Mint enforces a ${(feeBps / 100).toFixed(2)}% (${feeBps} bps) transfer fee (>= 5% threshold).`,
          evidenceIds: [feeField.id],
        });
      } else if (
        (feeBps !== null && feeBps > 0 && feeBps < 500) ||
        ((feeBps === 0 || feeBps === null) && feeAuthority !== null)
      ) {
        rawScore += 15;
        riskFlags.push({
          code: "TOKEN2022_TRANSFER_FEE_OR_MUTABLE",
          severity: "WARN",
          title: "Token-2022 Transfer Fee Active or Mutable",
          detail:
            feeBps !== null && feeBps > 0
              ? `Mint enforces a ${(feeBps / 100).toFixed(2)}% (${feeBps} bps) transfer fee.`
              : `Mint retains an active transferFeeConfigAuthority (${feeAuthority}) that can raise transfer fees.`,
          evidenceIds: [feeField.id],
        });
      }
    }
  }

  const mintAuthField = onchain?.evidence.mintAuthority;
  if (
    mintAuthField &&
    mintAuthField.status === "OK" &&
    mintAuthField.value !== null &&
    mintAuthField.value !== "REVOKED"
  ) {
    rawScore += 20;
    riskFlags.push({
      code: "MINT_AUTHORITY_ACTIVE",
      severity: "WARN",
      title: "Mint Authority Not Revoked",
      detail: `Active mint authority (${mintAuthField.value}) can mint additional token supply.`,
      evidenceIds: [mintAuthField.id],
    });
  }

  const freezeAuthField = onchain?.evidence.freezeAuthority;
  if (
    freezeAuthField &&
    freezeAuthField.status === "OK" &&
    freezeAuthField.value !== null &&
    freezeAuthField.value !== "REVOKED"
  ) {
    rawScore += 20;
    riskFlags.push({
      code: "FREEZE_AUTHORITY_ACTIVE",
      severity: "WARN",
      title: "Freeze Authority Not Revoked",
      detail: `Active freeze authority (${freezeAuthField.value}) can freeze holder token accounts.`,
      evidenceIds: [freezeAuthField.id],
    });
  }

  // --- Holder Concentration & Market Quality ---
  const top10Val =
    effectiveTop10Pct.status === "OK" ? effectiveTop10Pct.value : null;

  if (top10Val !== null) {
    if (top10Val > 70) {
      rawScore += 20;
      riskFlags.push({
        code: "EXTREME_HOLDER_CONCENTRATION",
        severity: "WARN",
        title: "Extreme Top-10 Holder Concentration",
        detail: `Top 10 holders control ${top10Val.toFixed(2)}% of supply (> 70% threshold).`,
        evidenceIds: effectiveTop10SourceIds,
      });
    } else if (top10Val > 50) {
      rawScore += 10;
      riskFlags.push({
        code: "HIGH_HOLDER_CONCENTRATION",
        severity: "WARN",
        title: "High Top-10 Holder Concentration",
        detail: `Top 10 holders control ${top10Val.toFixed(2)}% of supply (> 50% threshold).`,
        evidenceIds: effectiveTop10SourceIds,
      });
    }
  }

  if (
    gtScoreField &&
    gtScoreField.status === "OK" &&
    gtScoreField.value !== null &&
    gtScoreField.value < 40
  ) {
    rawScore += 15;
    riskFlags.push({
      code: "LOW_GT_SCORE",
      severity: "WARN",
      title: "Low GeckoTerminal Quality Score",
      detail: `GeckoTerminal score is ${gtScoreField.value.toFixed(1)} (< 40 threshold).`,
      evidenceIds: [gtScoreField.id],
    });
  }

  // 4. Fail-Closed Completeness & Missing Evidence Tracking
  const missingEvidenceIds = Object.values(evidenceMap)
    .filter((field) => field.status !== "OK")
    .map((field) => field.id);

  const hasOnchain = Boolean(onchain?.ok);
  const hasMarket = Boolean(
    tokenPools &&
      (tokenPools.evidence.priceUsd.status === "OK" ||
        tokenPools.evidence.fdvUsd.status === "OK" ||
        tokenPools.evidence.totalReserveInUsd.status === "OK" ||
        tokenPools.evidence.primaryPoolLiquidityUsd.status === "OK")
  );

  const insufficientData = !hasOnchain && !hasMarket;
  if (insufficientData) {
    riskFlags.push({
      code: "INSUFFICIENT_EVIDENCE",
      severity: "WARN",
      title: "Insufficient On-Chain and Market Evidence",
      detail:
        "Both Solana on-chain mint verification and CoinGecko market data are unavailable. Failing closed with INSUFFICIENT_DATA.",
      evidenceIds: missingEvidenceIds,
    });
  } else {
    const onchainFailed = onchain?.ok !== true;
    const jupFailed =
      executionGuard?.ok !== true &&
      executionGuard?.error?.code !== "WSOL_SELF_SWAP" &&
      executionGuard?.sellRouteBlocked.value !== true;
    const liqFdvMissing = liquidityToFdvPct.status !== "OK";
    const top10Missing = effectiveTop10Pct.status !== "OK";

    if (onchainFailed || jupFailed || liqFdvMissing || top10Missing) {
      const failedPillars: string[] = [];
      const partialEvidenceIds: string[] = [];

      if (onchainFailed) {
        failedPillars.push("Solana on-chain RPC");
        for (const id of [
          "rpc.mint.token_program",
          "rpc.mint.mint_authority",
          "rpc.mint.freeze_authority",
        ]) {
          if (evidenceMap[id]) {
            partialEvidenceIds.push(id);
          }
        }
      }

      if (jupFailed) {
        failedPillars.push("Jupiter round-trip execution");
        for (const id of [
          "jup.computed.round_trip_loss_pct",
          "jup.computed.sell_route_blocked",
        ]) {
          if (evidenceMap[id]) {
            partialEvidenceIds.push(id);
          }
        }
      }

      if (liqFdvMissing) {
        failedPillars.push("Liquidity/FDV ratio");
        for (const id of [
          liquidityToFdvPct.id,
          "cg.token.fdv_usd",
        ]) {
          if (evidenceMap[id]) {
            partialEvidenceIds.push(id);
          }
        }
      }

      if (top10Missing) {
        failedPillars.push("Top-10 holder concentration");
        if (evidenceMap[effectiveTop10Pct.id]) {
          partialEvidenceIds.push(effectiveTop10Pct.id);
        }
      }

      const formattedPillars =
        failedPillars.length <= 2
          ? failedPillars.join(" and ")
          : `${failedPillars.slice(0, -1).join(", ")}, and ${failedPillars[failedPillars.length - 1]}`;

      rawScore += 20;
      riskFlags.push({
        code: "PARTIAL_VERIFICATION",
        severity: "WARN",
        title: "Partial Verification Coverage",
        detail: `${formattedPillars} verification failed or was unavailable. TailProof caps the verdict at WARN (cannot issue PASS) without full security verification.`,
        evidenceIds: Array.from(new Set(partialEvidenceIds)),
      });
    }
  }

  // 5. Score & Verdict (100% Deterministic, Fail-Closed)
  const riskScore: number | null = insufficientData
    ? null
    : Math.max(0, Math.min(100, rawScore));
  const hasCriticalFlag = riskFlags.some((f) => f.severity === "CRITICAL");
  const hasWarnFlag = riskFlags.some((f) => f.severity === "WARN");
  const hasPartialVerification = riskFlags.some(
    (f) => f.code === "PARTIAL_VERIFICATION"
  );

  let verdict: Verdict;
  if (insufficientData) {
    verdict = "INSUFFICIENT_DATA";
  } else if (
    sellBlocked ||
    (roundTripLossPct !== null && roundTripLossPct > 15) ||
    (liqToFdvVal !== null && liqToFdvVal < 0.5 && !isBlueChipFloatException) ||
    hasCriticalFlag ||
    (riskScore !== null && riskScore >= 65)
  ) {
    verdict = "BLOCK";
  } else if (
    hasPartialVerification ||
    (riskScore !== null && riskScore >= 20) ||
    hasWarnFlag
  ) {
    verdict = "WARN";
  } else {
    verdict = "PASS";
  }

  const isCriticalOverride =
    verdict === "BLOCK" && riskScore !== null && riskScore < 65;

  const tokenProgram =
    onchain?.evidence.tokenProgram.status === "OK"
      ? onchain.evidence.tokenProgram.value
      : null;
  const permanentDelegateActive =
    ext?.permanentDelegate.status === "OK" &&
    ext.permanentDelegate.value?.active === true;

  const issuerControlledContext =
    tokenProgram === "TOKEN_2022" &&
    permanentDelegateActive &&
    effectiveLiquidityUsd !== null &&
    effectiveLiquidityUsd >= 1_000_000 &&
    gtScoreVal !== null &&
    gtScoreVal >= 70;

  return {
    tokenAddress: input.tokenAddress,
    evaluatedAt,
    latencyMs: null,
    verdict,
    riskScore,
    isCriticalOverride,
    issuerControlledContext,
    riskFlags,
    computedMetrics: {
      liquidityToFdvPct,
      effectiveTop10Pct,
    },
    missingEvidenceIds,
    evidenceMap,
    pillars: {
      tokenInfo,
      tokenPools,
      topHolders,
      ohlcv,
      recentTrades,
      onchain,
      executionGuard,
    },
    sourceErrors: input.sourceErrors ?? [],
    attribution: TAILPROOF_ATTRIBUTION,
    disclaimer: TAILPROOF_DISCLAIMER,
  };
}
