import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SolanaTokenInfoResult,
  SolanaTokenPoolsResult,
  SolanaTopHoldersResult,
} from "@/lib/clients/coingecko";
import type { JupiterRoundTripResult } from "@/lib/clients/jupiter";
import type { SolanaMintOnchainResult } from "@/lib/clients/solana-rpc";
import {
  TAILPROOF_ATTRIBUTION,
  TAILPROOF_DISCLAIMER,
  evaluateTokenRisk,
} from "@/lib/engine/risk-engine";
import { okEvidence, unavailableEvidence } from "@/lib/types/evidence";

const TEST_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const TEST_TS = "2026-12-02T15:00:00.000Z";

function buildCleanTokenInfo(): SolanaTokenInfoResult {
  const source = "COINGECKO_TOKEN_INFO" as const;
  const endpoint = `/onchain/networks/solana/tokens/${TEST_MINT}/info`;
  return {
    tokenAddress: TEST_MINT,
    fetchedAt: TEST_TS,
    endpoint,
    evidence: {
      name: okEvidence({
        id: "cg.token_info.name",
        label: "Token Name",
        value: "Jupiter",
        source,
        endpoint,
        rawPath: "data.attributes.name",
        fetchedAt: TEST_TS,
      }),
      symbol: okEvidence({
        id: "cg.token_info.symbol",
        label: "Token Symbol",
        value: "JUP",
        source,
        endpoint,
        rawPath: "data.attributes.symbol",
        fetchedAt: TEST_TS,
      }),
      imageUrl: okEvidence({
        id: "cg.token_info.image_url",
        label: "Token Image URL",
        value: "https://example.com/jup.png",
        source,
        endpoint,
        rawPath: "data.attributes.image_url",
        fetchedAt: TEST_TS,
      }),
      gtScore: okEvidence({
        id: "cg.token_info.gt_score",
        label: "GeckoTerminal Score",
        value: 85,
        source,
        endpoint,
        rawPath: "data.attributes.gt_score",
        fetchedAt: TEST_TS,
      }),
      mintAuthority: okEvidence({
        id: "cg.token_info.mint_authority",
        label: "Mint Authority",
        value: "no",
        source,
        endpoint,
        rawPath: "data.attributes.mint_authority",
        fetchedAt: TEST_TS,
      }),
      freezeAuthority: okEvidence({
        id: "cg.token_info.freeze_authority",
        label: "Freeze Authority",
        value: "no",
        source,
        endpoint,
        rawPath: "data.attributes.freeze_authority",
        fetchedAt: TEST_TS,
      }),
      holders: okEvidence({
        id: "cg.token_info.holders",
        label: "Holder Distribution",
        value: {
          count: 50000,
          top10Pct: 22.5,
          top11To20Pct: 8.1,
          top21To40Pct: 10.2,
          restPct: 59.2,
          lastUpdated: TEST_TS,
        },
        source,
        endpoint,
        rawPath: "data.attributes.holders",
        fetchedAt: TEST_TS,
      }),
    },
  };
}

function buildCleanTokenPools(overrides?: {
  fdvUsd?: number | null;
  totalReserveInUsd?: number | null;
}): SolanaTokenPoolsResult {
  const source = "COINGECKO_TOKEN_POOLS" as const;
  const endpoint = `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`;
  const fdvUsd =
    overrides && "fdvUsd" in overrides ? overrides.fdvUsd : 10_000_000;
  const totalReserve =
    overrides && "totalReserveInUsd" in overrides
      ? overrides.totalReserveInUsd
      : 500_000; // 5% of FDV

  return {
    tokenAddress: TEST_MINT,
    fetchedAt: TEST_TS,
    endpoint,
    evidence: {
      priceUsd: okEvidence({
        id: "cg.token.price_usd",
        label: "Token Price (USD)",
        value: 1.0,
        source,
        endpoint,
        rawPath: "data.attributes.price_usd",
        fetchedAt: TEST_TS,
      }),
      fdvUsd:
        fdvUsd !== null && fdvUsd !== undefined
          ? okEvidence({
              id: "cg.token.fdv_usd",
              label: "Fully Diluted Valuation (USD)",
              value: fdvUsd,
              source,
              endpoint,
              rawPath: "data.attributes.fdv_usd",
              fetchedAt: TEST_TS,
            })
          : unavailableEvidence({
              id: "cg.token.fdv_usd",
              label: "Fully Diluted Valuation (USD)",
              source,
              endpoint,
              rawPath: "data.attributes.fdv_usd",
              fetchedAt: TEST_TS,
            }),
      marketCapUsd: okEvidence({
        id: "cg.token.market_cap_usd",
        label: "Market Cap (USD)",
        value: 5_000_000,
        source,
        endpoint,
        rawPath: "data.attributes.market_cap_usd",
        fetchedAt: TEST_TS,
      }),
      totalReserveInUsd:
        totalReserve !== null && totalReserve !== undefined
          ? okEvidence({
              id: "cg.token.total_reserve_in_usd",
              label: "Total Reserve Across Pools (USD)",
              value: totalReserve,
              source,
              endpoint,
              rawPath: "data.attributes.total_reserve_in_usd",
              fetchedAt: TEST_TS,
            })
          : unavailableEvidence({
              id: "cg.token.total_reserve_in_usd",
              label: "Total Reserve Across Pools (USD)",
              source,
              endpoint,
              rawPath: "data.attributes.total_reserve_in_usd",
              fetchedAt: TEST_TS,
            }),
      primaryPoolAddress: okEvidence({
        id: "cg.token.primary_pool_address",
        label: "Primary Pool Address",
        value: "PoolAddress111111111111111111111111111111111",
        source,
        endpoint,
        rawPath: "included[0].attributes.address",
        fetchedAt: TEST_TS,
      }),
      primaryPoolLiquidityUsd: okEvidence({
        id: "cg.token.primary_pool_liquidity_usd",
        label: "Primary Pool Liquidity (USD)",
        value: 300_000,
        source,
        endpoint,
        rawPath: "included[0].attributes.reserve_in_usd",
        fetchedAt: TEST_TS,
      }),
    },
  };
}

function buildCleanTopHolders(): SolanaTopHoldersResult {
  const source = "COINGECKO_TOP_HOLDERS" as const;
  const endpoint = `/onchain/networks/solana/tokens/${TEST_MINT}/top_holders`;
  return {
    tokenAddress: TEST_MINT,
    fetchedAt: TEST_TS,
    endpoint,
    holders: [],
    evidence: {
      top1HolderPct: okEvidence({
        id: "cg.top_holders.top1_pct",
        label: "Top 1 Holder Concentration (%)",
        value: 6.5,
        source,
        endpoint,
        rawPath: "data.attributes.holders[0].percentage",
        fetchedAt: TEST_TS,
      }),
      top10HoldersPct: okEvidence({
        id: "cg.top_holders.top10_pct",
        label: "Top 10 Holders Concentration (%)",
        value: 24.0,
        source,
        endpoint,
        rawPath: "sum(data.attributes.holders[0..9].percentage)",
        fetchedAt: TEST_TS,
      }),
    },
  };
}

function buildCleanOnchain(options?: {
  permanentDelegate?: string | null;
}): SolanaMintOnchainResult {
  const source = "SOLANA_RPC" as const;
  const endpoint = "RPC:getAccountInfo(jsonParsed)";
  const hasPermDelegate = Boolean(options?.permanentDelegate);
  const tokenProgram = hasPermDelegate ? "TOKEN_2022" : "SPL_TOKEN";

  return {
    ok: true,
    mintAddress: TEST_MINT,
    fetchedAt: TEST_TS,
    endpoint,
    slot: 300_000_000,
    evidence: {
      tokenProgram: okEvidence({
        id: "rpc.mint.token_program",
        label: "Solana Token Program",
        value: tokenProgram,
        source,
        endpoint,
        rawPath: "result.value.owner",
        fetchedAt: TEST_TS,
      }),
      decimals: okEvidence({
        id: "rpc.mint.decimals",
        label: "Mint Decimals",
        value: 6,
        source,
        endpoint,
        rawPath: "result.value.data.parsed.info.decimals",
        fetchedAt: TEST_TS,
      }),
      supplyRaw: okEvidence({
        id: "rpc.mint.supply_raw",
        label: "Mint Raw Supply",
        value: "10000000000000",
        source,
        endpoint,
        rawPath: "result.value.data.parsed.info.supply",
        fetchedAt: TEST_TS,
      }),
      mintAuthority: okEvidence({
        id: "rpc.mint.mint_authority",
        label: "On-Chain Mint Authority",
        value: "REVOKED",
        source,
        endpoint,
        rawPath: "result.value.data.parsed.info.mintAuthority",
        fetchedAt: TEST_TS,
      }),
      freezeAuthority: okEvidence({
        id: "rpc.mint.freeze_authority",
        label: "On-Chain Freeze Authority",
        value: "REVOKED",
        source,
        endpoint,
        rawPath: "result.value.data.parsed.info.freezeAuthority",
        fetchedAt: TEST_TS,
      }),
    },
    token2022Extensions: hasPermDelegate
      ? {
          detectedExtensions: okEvidence({
            id: "rpc.token2022.detected_extensions",
            label: "Token-2022 Detected Extensions",
            value: ["permanentDelegate"],
            source,
            endpoint,
            rawPath: "result.value.data.parsed.info.extensions",
            fetchedAt: TEST_TS,
          }),
          permanentDelegate: okEvidence({
            id: "rpc.token2022.permanent_delegate",
            label: "Token-2022 Permanent Delegate",
            value: {
              active: true,
              delegate: options?.permanentDelegate ?? null,
            },
            source,
            endpoint,
            rawPath:
              "result.value.data.parsed.info.extensions[0].state.delegate",
            fetchedAt: TEST_TS,
          }),
          transferFeeConfig: okEvidence({
            id: "rpc.token2022.transfer_fee_config",
            label: "Token-2022 Transfer Fee Config",
            value: {
              active: false,
              feeBasisPoints: null,
              olderFeeBasisPoints: null,
              transferFeeConfigAuthority: null,
              withdrawWithheldAuthority: null,
            },
            source,
            endpoint,
            rawPath: "result.value.data.parsed.info.extensions",
            fetchedAt: TEST_TS,
          }),
          transferHook: okEvidence({
            id: "rpc.token2022.transfer_hook",
            label: "Token-2022 Transfer Hook",
            value: {
              active: false,
              programId: null,
              authority: null,
            },
            source,
            endpoint,
            rawPath: "result.value.data.parsed.info.extensions",
            fetchedAt: TEST_TS,
          }),
        }
      : null,
  };
}

function buildExecutionGuard(options?: {
  sellRouteBlocked?: boolean;
  roundTripLossPct?: number;
}): JupiterRoundTripResult {
  const endpoint = "/swap/v1/quote";
  const sellBlocked = options?.sellRouteBlocked ?? false;
  const lossPct = options?.roundTripLossPct ?? 0.4;

  return {
    ok: !sellBlocked,
    tokenMint: TEST_MINT,
    solAmount: 1,
    inputLamports: 1_000_000_000,
    slippageBps: 100,
    fetchedAt: TEST_TS,
    returnSol: sellBlocked
      ? unavailableEvidence({
          id: "jup.computed.return_sol",
          label: "Simulated Return (SOL)",
          source: "TAILPROOF_COMPUTED",
          endpoint,
          rawPath: "leg2.outAmount / 1e9",
          fetchedAt: TEST_TS,
        })
      : okEvidence({
          id: "jup.computed.return_sol",
          label: "Simulated Return (SOL)",
          value: 1 - lossPct / 100,
          source: "TAILPROOF_COMPUTED",
          endpoint,
          rawPath: "leg2.outAmount / 1e9",
          fetchedAt: TEST_TS,
        }),
    roundTripLossPct: sellBlocked
      ? unavailableEvidence({
          id: "jup.computed.round_trip_loss_pct",
          label: "Round-Trip Execution Loss (%)",
          source: "TAILPROOF_COMPUTED",
          endpoint,
          rawPath: "((inputLamports - leg2.outAmount) / inputLamports) * 100",
          fetchedAt: TEST_TS,
        })
      : okEvidence({
          id: "jup.computed.round_trip_loss_pct",
          label: "Round-Trip Execution Loss (%)",
          value: lossPct,
          source: "TAILPROOF_COMPUTED",
          endpoint,
          rawPath: "((inputLamports - leg2.outAmount) / inputLamports) * 100",
          fetchedAt: TEST_TS,
        }),
    sellRouteBlocked: okEvidence({
      id: "jup.computed.sell_route_blocked",
      label: "Sell Route Blocked",
      value: sellBlocked,
      source: "TAILPROOF_COMPUTED",
      endpoint,
      rawPath: "leg1.ok && leg2.error.code === 'NO_ROUTE'",
      fetchedAt: TEST_TS,
    }),
    impliedBuyPriceSol: okEvidence({
      id: "jup.computed.implied_buy_price_sol",
      label: "Implied Jupiter Buy Price (SOL)",
      value: 0.005,
      source: "TAILPROOF_COMPUTED",
      endpoint,
      rawPath: "solAmount / (leg1.outAmount / 10^decimals)",
      fetchedAt: TEST_TS,
    }),
    cgBuySpreadPct: okEvidence({
      id: "jup.computed.cg_buy_spread_pct",
      label: "Jupiter vs CoinGecko Buy Spread (%)",
      value: 0.5,
      source: "TAILPROOF_COMPUTED",
      endpoint,
      rawPath:
        "((impliedBuyPriceSol * cgSolPriceUsd - cgTokenPriceUsd) / cgTokenPriceUsd) * 100",
      fetchedAt: TEST_TS,
    }),
    leg1: {
      ok: true,
      endpoint,
      fetchedAt: TEST_TS,
      outAmountRaw: okEvidence({
        id: "jup.leg1.out_amount",
        label: "Buy Leg Out Amount",
        value: "200000000",
        source: "JUPITER_QUOTE",
        endpoint,
        rawPath: "outAmount",
        fetchedAt: TEST_TS,
      }),
      priceImpactPct: okEvidence({
        id: "jup.leg1.price_impact_pct",
        label: "Buy Leg Price Impact (%)",
        value: 0.1,
        source: "JUPITER_QUOTE",
        endpoint,
        rawPath: "priceImpactPct (x100)",
        fetchedAt: TEST_TS,
      }),
      routeCount: okEvidence({
        id: "jup.leg1.route_count",
        label: "Buy Leg Route Hops",
        value: 1,
        source: "JUPITER_QUOTE",
        endpoint,
        rawPath: "routePlan.length",
        fetchedAt: TEST_TS,
      }),
    },
    leg2: sellBlocked
      ? {
          ok: false,
          endpoint,
          fetchedAt: TEST_TS,
          outAmountRaw: unavailableEvidence({
            id: "jup.leg2.out_amount",
            label: "Sell Leg Out Amount",
            source: "JUPITER_QUOTE",
            endpoint,
            rawPath: "outAmount",
            fetchedAt: TEST_TS,
          }),
          priceImpactPct: unavailableEvidence({
            id: "jup.leg2.price_impact_pct",
            label: "Sell Leg Price Impact (%)",
            source: "JUPITER_QUOTE",
            endpoint,
            rawPath: "priceImpactPct (x100)",
            fetchedAt: TEST_TS,
          }),
          routeCount: unavailableEvidence({
            id: "jup.leg2.route_count",
            label: "Sell Leg Route Hops",
            source: "JUPITER_QUOTE",
            endpoint,
            rawPath: "routePlan.length",
            fetchedAt: TEST_TS,
          }),
          error: {
            code: "NO_ROUTE",
            message: "COULD_NOT_FIND_ANY_ROUTE",
            statusCode: 400,
          },
        }
      : {
          ok: true,
          endpoint,
          fetchedAt: TEST_TS,
          outAmountRaw: okEvidence({
            id: "jup.leg2.out_amount",
            label: "Sell Leg Out Amount",
            value: "996000000",
            source: "JUPITER_QUOTE",
            endpoint,
            rawPath: "outAmount",
            fetchedAt: TEST_TS,
          }),
          priceImpactPct: okEvidence({
            id: "jup.leg2.price_impact_pct",
            label: "Sell Leg Price Impact (%)",
            value: 0.1,
            source: "JUPITER_QUOTE",
            endpoint,
            rawPath: "priceImpactPct (x100)",
            fetchedAt: TEST_TS,
          }),
          routeCount: okEvidence({
            id: "jup.leg2.route_count",
            label: "Sell Leg Route Hops",
            value: 1,
            source: "JUPITER_QUOTE",
            endpoint,
            rawPath: "routePlan.length",
            fetchedAt: TEST_TS,
          }),
        },
  };
}

describe("TailProof Deterministic Risk Engine", () => {
  it("1. returns PASS for a clean SPL token with revoked authorities, healthy Liq/FDV, and low round-trip loss", () => {
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: buildCleanTokenPools(),
      topHolders: buildCleanTopHolders(),
      onchain: buildCleanOnchain(),
      executionGuard: buildExecutionGuard({ roundTripLossPct: 0.4 }),
    });

    assert.equal(packet.verdict, "PASS");
    assert.equal(packet.riskScore, 0);
    assert.equal(packet.riskFlags.length, 0);
    assert.equal(packet.computedMetrics.liquidityToFdvPct.status, "OK");
    assert.equal(packet.computedMetrics.liquidityToFdvPct.value, 5);
    assert.equal(packet.attribution, TAILPROOF_ATTRIBUTION);
    assert.equal(packet.disclaimer, TAILPROOF_DISCLAIMER);
  });

  it("2. returns instant BLOCK with SELL_ROUTE_BLOCKED when Jupiter sell leg is blocked", () => {
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: buildCleanTokenPools(),
      topHolders: buildCleanTopHolders(),
      onchain: buildCleanOnchain(),
      executionGuard: buildExecutionGuard({ sellRouteBlocked: true }),
    });

    assert.equal(packet.verdict, "BLOCK");
    assert.ok(packet.riskScore !== null && packet.riskScore >= 60);
    const sellFlag = packet.riskFlags.find(
      (f) => f.code === "SELL_ROUTE_BLOCKED"
    );
    assert.ok(sellFlag, "Expected SELL_ROUTE_BLOCKED flag");
    assert.equal(sellFlag.severity, "CRITICAL");
    assert.ok(sellFlag.evidenceIds.includes("jup.computed.sell_route_blocked"));
  });

  it("3. returns BLOCK with TOKEN2022_PERMANENT_DELEGATE when Token-2022 permanentDelegate is active", () => {
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: buildCleanTokenPools(),
      topHolders: buildCleanTopHolders(),
      onchain: buildCleanOnchain({
        permanentDelegate: "Delegate11111111111111111111111111111111111",
      }),
      executionGuard: buildExecutionGuard(),
    });

    assert.equal(packet.verdict, "BLOCK");
    const permFlag = packet.riskFlags.find(
      (f) => f.code === "TOKEN2022_PERMANENT_DELEGATE"
    );
    assert.ok(permFlag, "Expected TOKEN2022_PERMANENT_DELEGATE flag");
    assert.equal(permFlag.severity, "CRITICAL");
    assert.match(permFlag.detail, /PermanentDelegate/);
    assert.ok(
      permFlag.evidenceIds.includes("rpc.token2022.permanent_delegate")
    );
    assert.ok(
      packet.evidenceMap["rpc.token2022.permanent_delegate"]?.status === "OK"
    );
  });

  it("4. keeps liquidityToFdvPct strictly UNAVAILABLE (value: null, never 0) when both fdvUsd and derived FDV inputs are missing", () => {
    const cleanOnchain = buildCleanOnchain();
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: buildCleanTokenPools({ fdvUsd: null }),
      topHolders: buildCleanTopHolders(),
      onchain: {
        ...cleanOnchain,
        evidence: {
          ...cleanOnchain.evidence,
          supplyRaw: unavailableEvidence({
            id: "rpc.mint.supply_raw",
            label: "Mint Raw Supply",
            source: "SOLANA_RPC",
            endpoint: "RPC:getAccountInfo(jsonParsed)",
            rawPath: "result.value.data.parsed.info.supply",
            fetchedAt: TEST_TS,
          }),
        },
      },
      executionGuard: buildExecutionGuard(),
    });

    assert.equal(
      packet.computedMetrics.liquidityToFdvPct.status,
      "UNAVAILABLE"
    );
    assert.equal(packet.computedMetrics.liquidityToFdvPct.value, null);
    assert.ok(
      packet.missingEvidenceIds.includes("tp.computed.liquidity_to_fdv_pct")
    );
    assert.ok(packet.missingEvidenceIds.includes("cg.token.fdv_usd"));
    assert.equal(
      packet.riskFlags.some((f) => f.code === "CRITICAL_LIQ_TO_FDV"),
      false
    );
    assert.equal(packet.verdict, "WARN");
    assert.ok(
      packet.riskFlags.some((f) => f.code === "PARTIAL_VERIFICATION"),
      "Expected PARTIAL_VERIFICATION when liquidityToFdvPct is UNAVAILABLE"
    );
  });

  it("5. fails closed with INSUFFICIENT_DATA when both market and on-chain pillars are unavailable", () => {
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: null,
      tokenPools: null,
      topHolders: null,
      ohlcv: null,
      recentTrades: null,
      onchain: null,
      executionGuard: null,
    });

    assert.equal(packet.verdict, "INSUFFICIENT_DATA");
    assert.equal(packet.riskScore, null);
    const insuffFlag = packet.riskFlags.find(
      (f) => f.code === "INSUFFICIENT_EVIDENCE"
    );
    assert.ok(insuffFlag, "Expected INSUFFICIENT_EVIDENCE flag");
    assert.ok(
      packet.missingEvidenceIds.includes("tp.computed.liquidity_to_fdv_pct")
    );
  });

  it("6. calibrates blue-chip tokens (Liq/FDV < 0.5% with >= $1M DEX liquidity AND gtScore >= 65) as LOW_DEX_FLOAT_VS_FDV WARN instead of BLOCK", () => {
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: buildCleanTokenPools({
        fdvUsd: 1_000_000_000,
        totalReserveInUsd: 2_000_000, // 0.2% Liq/FDV, >= $1M DEX depth, gtScore = 85
      }),
      topHolders: buildCleanTopHolders(),
      onchain: buildCleanOnchain(),
      executionGuard: buildExecutionGuard({ roundTripLossPct: 0.4 }),
    });

    assert.equal(packet.verdict, "WARN");
    assert.equal(
      packet.riskFlags.some((f) => f.code === "CRITICAL_LIQ_TO_FDV"),
      false
    );
    const blueChipFlag = packet.riskFlags.find(
      (f) => f.code === "LOW_DEX_FLOAT_VS_FDV"
    );
    assert.ok(blueChipFlag, "Expected LOW_DEX_FLOAT_VS_FDV flag");
    assert.equal(blueChipFlag.severity, "WARN");
    assert.ok(
      blueChipFlag.evidenceIds.includes("cg.token_info.gt_score"),
      "Expected LOW_DEX_FLOAT_VS_FDV to cite cg.token_info.gt_score"
    );
    assert.match(blueChipFlag.detail, /CEX-dominated liquidity|locked supply/);
  });

  it("7. emits PARTIAL_VERIFICATION and caps verdict at WARN (never PASS) when RPC and Jupiter fail", () => {
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: buildCleanTokenPools(),
      topHolders: buildCleanTopHolders(),
      onchain: {
        ...buildCleanOnchain(),
        ok: false,
        error: { code: "RPC_ERROR", message: "RPC timeout" },
      },
      executionGuard: {
        ...buildExecutionGuard(),
        ok: false,
        error: { code: "TIMEOUT", message: "Jupiter timeout" },
      },
    });

    assert.equal(packet.verdict, "WARN");
    assert.ok(packet.riskScore !== null && packet.riskScore >= 20);
    const partialFlag = packet.riskFlags.find(
      (f) => f.code === "PARTIAL_VERIFICATION"
    );
    assert.ok(partialFlag, "Expected PARTIAL_VERIFICATION flag");
    assert.equal(partialFlag.severity, "WARN");
    assert.match(partialFlag.detail, /Solana on-chain RPC/);
    assert.match(partialFlag.detail, /Jupiter round-trip execution/);
  });

  it("8. derives on-chain FDV fallback (tp.computed.derived_fdv_usd) when cg.token.fdv_usd is missing and catches CRITICAL_LIQ_TO_FDV", () => {
    const pools = buildCleanTokenPools({
      fdvUsd: null,
      totalReserveInUsd: 50_000,
    });
    const cleanOnchain = buildCleanOnchain();
    // Price $0.05 * (1,000,000,000 tokens = 1e15 raw @ 6 decimals) = $50,000,000 derived FDV
    // $50,000 / $50,000,000 = 0.10% Liq/FDV -> CRITICAL_LIQ_TO_FDV -> BLOCK
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: buildCleanTokenInfo(),
      tokenPools: {
        ...pools,
        evidence: {
          ...pools.evidence,
          priceUsd: okEvidence({
            id: "cg.token.price_usd",
            label: "Token Price (USD)",
            value: 0.05,
            source: "COINGECKO_TOKEN_POOLS",
            endpoint: pools.endpoint,
            rawPath: "data.attributes.price_usd",
            fetchedAt: TEST_TS,
          }),
        },
      },
      topHolders: buildCleanTopHolders(),
      onchain: {
        ...cleanOnchain,
        evidence: {
          ...cleanOnchain.evidence,
          supplyRaw: okEvidence({
            id: "rpc.mint.supply_raw",
            label: "Mint Raw Supply",
            value: "1000000000000000",
            source: "SOLANA_RPC",
            endpoint: cleanOnchain.endpoint,
            rawPath: "result.value.data.parsed.info.supply",
            fetchedAt: TEST_TS,
          }),
        },
      },
      executionGuard: buildExecutionGuard({ roundTripLossPct: 0.5 }),
    });

    const derivedField = packet.evidenceMap["tp.computed.derived_fdv_usd"];
    assert.ok(derivedField && derivedField.status === "OK");
    assert.equal(derivedField.value, 50_000_000);
    assert.equal(packet.computedMetrics.liquidityToFdvPct.status, "OK");
    assert.ok(
      Math.abs((packet.computedMetrics.liquidityToFdvPct.value ?? 0) - 0.1) <
        1e-6
    );
    assert.equal(packet.verdict, "BLOCK");
    const critFlag = packet.riskFlags.find(
      (f) => f.code === "CRITICAL_LIQ_TO_FDV"
    );
    assert.ok(critFlag, "Expected CRITICAL_LIQ_TO_FDV flag");
    assert.ok(
      critFlag.evidenceIds.includes("tp.computed.derived_fdv_usd"),
      "Expected CRITICAL_LIQ_TO_FDV to cite tp.computed.derived_fdv_usd"
    );
  });

  it("9. requires BOTH >= $1M liquidity AND gtScore >= 65 for LOW_DEX_FLOAT_VS_FDV exception (otherwise BLOCK)", () => {
    const cleanInfo = buildCleanTokenInfo();
    const lowScorePacket = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: {
        ...cleanInfo,
        evidence: {
          ...cleanInfo.evidence,
          gtScore: okEvidence({
            id: "cg.token_info.gt_score",
            label: "GeckoTerminal Score",
            value: 35,
            source: "COINGECKO_TOKEN_INFO",
            endpoint: cleanInfo.endpoint,
            rawPath: "data.attributes.gt_score",
            fetchedAt: TEST_TS,
          }),
        },
      },
      tokenPools: buildCleanTokenPools({
        fdvUsd: 1_000_000_000,
        totalReserveInUsd: 2_000_000, // >= $1M liq, 0.2% Liq/FDV, gtScore = 35
      }),
      topHolders: buildCleanTopHolders(),
      onchain: buildCleanOnchain(),
      executionGuard: buildExecutionGuard({ roundTripLossPct: 0.4 }),
    });

    assert.equal(lowScorePacket.verdict, "BLOCK");
    assert.ok(
      lowScorePacket.riskFlags.some((f) => f.code === "CRITICAL_LIQ_TO_FDV")
    );
    assert.equal(
      lowScorePacket.riskFlags.some((f) => f.code === "LOW_DEX_FLOAT_VS_FDV"),
      false
    );

    const unavailableScorePacket = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: {
        ...cleanInfo,
        evidence: {
          ...cleanInfo.evidence,
          gtScore: unavailableEvidence({
            id: "cg.token_info.gt_score",
            label: "GeckoTerminal Score",
            source: "COINGECKO_TOKEN_INFO",
            endpoint: cleanInfo.endpoint,
            rawPath: "data.attributes.gt_score",
            fetchedAt: TEST_TS,
          }),
        },
      },
      tokenPools: buildCleanTokenPools({
        fdvUsd: 1_000_000_000,
        totalReserveInUsd: 2_000_000,
      }),
      topHolders: buildCleanTopHolders(),
      onchain: buildCleanOnchain(),
      executionGuard: buildExecutionGuard({ roundTripLossPct: 0.4 }),
    });

    assert.equal(unavailableScorePacket.verdict, "BLOCK");
    assert.ok(
      unavailableScorePacket.riskFlags.some(
        (f) => f.code === "CRITICAL_LIQ_TO_FDV"
      )
    );
    assert.equal(
      unavailableScorePacket.riskFlags.some(
        (f) => f.code === "LOW_DEX_FLOAT_VS_FDV"
      ),
      false
    );
  });

  it("10. triggers PARTIAL_VERIFICATION and caps verdict at WARN when effectiveTop10Pct is UNAVAILABLE", () => {
    const cleanInfo = buildCleanTokenInfo();
    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo: {
        ...cleanInfo,
        evidence: {
          ...cleanInfo.evidence,
          holders: unavailableEvidence({
            id: "cg.token_info.holders",
            label: "Holder Distribution",
            source: "COINGECKO_TOKEN_INFO",
            endpoint: cleanInfo.endpoint,
            rawPath: "data.attributes.holders",
            fetchedAt: TEST_TS,
          }),
        },
      },
      tokenPools: buildCleanTokenPools(),
      topHolders: null,
      onchain: buildCleanOnchain(),
      executionGuard: buildExecutionGuard({ roundTripLossPct: 0.4 }),
    });

    assert.equal(packet.computedMetrics.effectiveTop10Pct.status, "UNAVAILABLE");
    assert.equal(packet.verdict, "WARN");
    const partialFlag = packet.riskFlags.find(
      (f) => f.code === "PARTIAL_VERIFICATION"
    );
    assert.ok(partialFlag, "Expected PARTIAL_VERIFICATION flag");
    assert.match(partialFlag.detail, /Top-10 holder concentration/);
  });
});
