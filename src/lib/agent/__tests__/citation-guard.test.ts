import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDeterministicFallbackMemo,
  verifyMemoCitations,
} from "@/lib/agent/citation-guard";
import type {
  SolanaTokenInfoResult,
  SolanaTokenPoolsResult,
} from "@/lib/clients/coingecko";
import { evaluateTokenRisk } from "@/lib/engine/risk-engine";
import {
  type EvidenceField,
  okEvidence,
  unavailableEvidence,
} from "@/lib/types/evidence";

const TEST_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const TEST_TS = "2026-12-02T15:50:00.000Z";

function buildSampleEvidenceMap(): Record<string, EvidenceField<unknown>> {
  return {
    "cg.token.price_usd": okEvidence({
      id: "cg.token.price_usd",
      label: "Token Price (USD)",
      value: 1.12,
      source: "COINGECKO_TOKEN_POOLS",
      endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
      rawPath: "data.attributes.price_usd",
      fetchedAt: TEST_TS,
    }),
    "jup.computed.round_trip_loss_pct": okEvidence({
      id: "jup.computed.round_trip_loss_pct",
      label: "Round-Trip Execution Loss (%)",
      value: 0.35,
      source: "TAILPROOF_COMPUTED",
      endpoint: "/swap/v1/quote",
      rawPath: "((inputLamports - leg2.outAmount) / inputLamports) * 100",
      fetchedAt: TEST_TS,
    }),
    "cg.token.fdv_usd": unavailableEvidence({
      id: "cg.token.fdv_usd",
      label: "Fully Diluted Valuation (USD)",
      source: "COINGECKO_TOKEN_POOLS",
      endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
      rawPath: "data.attributes.fdv_usd",
      fetchedAt: TEST_TS,
    }),
  };
}

describe("TailProof Deterministic Citation Guard", () => {
  it("1. resolves valid [[evidence_id]] citations cleanly with isFullyGrounded: true", () => {
    const evidenceMap = buildSampleEvidenceMap();
    const memo = [
      "### Verdict Summary",
      "Spot price is $1.12 [[cg.token.price_usd]] with 0.35% round-trip loss [[jup.computed.round_trip_loss_pct]].",
      "Repeated cite [[cg.token.price_usd]] is deduplicated.",
    ].join("\n");

    const report = verifyMemoCitations(memo, evidenceMap);

    assert.equal(report.isFullyGrounded, true);
    assert.equal(report.groundedCount, 2);
    assert.deepEqual(report.citedIds, [
      "cg.token.price_usd",
      "jup.computed.round_trip_loss_pct",
    ]);
    assert.deepEqual(report.invalidIds, []);
    assert.equal(report.resolvedCitations["cg.token.price_usd"]?.value, 1.12);
    assert.equal(
      report.resolvedCitations["jup.computed.round_trip_loss_pct"]?.source,
      "TAILPROOF_COMPUTED"
    );
  });

  it("2. catches invented citation IDs and UNAVAILABLE fields in invalidIds with isFullyGrounded: false", () => {
    const evidenceMap = buildSampleEvidenceMap();
    const memo =
      "Price is $1.12 [[cg.token.price_usd]], FDV is $500M [[cg.token.fdv_usd]], and fake metric is 99 [[fake.metric]].";

    const report = verifyMemoCitations(memo, evidenceMap);

    assert.equal(report.isFullyGrounded, false);
    assert.deepEqual(report.citedIds, ["cg.token.price_usd"]);
    assert.deepEqual(report.invalidIds, ["cg.token.fdv_usd", "fake.metric"]);
    assert.equal(report.groundedCount, 1);
  });

  it("3. buildDeterministicFallbackMemo yields valid grounded citations without fabricating numbers for UNAVAILABLE fields", () => {
    const tokenInfo: SolanaTokenInfoResult = {
      tokenAddress: TEST_MINT,
      fetchedAt: TEST_TS,
      endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
      evidence: {
        name: okEvidence({
          id: "cg.token_info.name",
          label: "Token Name",
          value: "Jupiter",
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.name",
          fetchedAt: TEST_TS,
        }),
        symbol: okEvidence({
          id: "cg.token_info.symbol",
          label: "Token Symbol",
          value: "JUP",
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.symbol",
          fetchedAt: TEST_TS,
        }),
        imageUrl: unavailableEvidence({
          id: "cg.token_info.image_url",
          label: "Token Image URL",
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.image_url",
          fetchedAt: TEST_TS,
        }),
        gtScore: okEvidence({
          id: "cg.token_info.gt_score",
          label: "GeckoTerminal Score",
          value: 82,
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.gt_score",
          fetchedAt: TEST_TS,
        }),
        mintAuthority: okEvidence({
          id: "cg.token_info.mint_authority",
          label: "Mint Authority",
          value: "no",
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.mint_authority",
          fetchedAt: TEST_TS,
        }),
        freezeAuthority: okEvidence({
          id: "cg.token_info.freeze_authority",
          label: "Freeze Authority",
          value: "no",
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.freeze_authority",
          fetchedAt: TEST_TS,
        }),
        holders: unavailableEvidence({
          id: "cg.token_info.holders",
          label: "Holder Distribution",
          source: "COINGECKO_TOKEN_INFO",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}/info`,
          rawPath: "data.attributes.holders",
          fetchedAt: TEST_TS,
        }),
      },
    };

    const tokenPools: SolanaTokenPoolsResult = {
      tokenAddress: TEST_MINT,
      fetchedAt: TEST_TS,
      endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
      evidence: {
        priceUsd: okEvidence({
          id: "cg.token.price_usd",
          label: "Token Price (USD)",
          value: 0.95,
          source: "COINGECKO_TOKEN_POOLS",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
          rawPath: "data.attributes.price_usd",
          fetchedAt: TEST_TS,
        }),
        fdvUsd: unavailableEvidence({
          id: "cg.token.fdv_usd",
          label: "Fully Diluted Valuation (USD)",
          source: "COINGECKO_TOKEN_POOLS",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
          rawPath: "data.attributes.fdv_usd",
          fetchedAt: TEST_TS,
        }),
        marketCapUsd: unavailableEvidence({
          id: "cg.token.market_cap_usd",
          label: "Market Cap (USD)",
          source: "COINGECKO_TOKEN_POOLS",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
          rawPath: "data.attributes.market_cap_usd",
          fetchedAt: TEST_TS,
        }),
        totalReserveInUsd: okEvidence({
          id: "cg.token.total_reserve_in_usd",
          label: "Total Reserve Across Pools (USD)",
          value: 500_000,
          source: "COINGECKO_TOKEN_POOLS",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
          rawPath: "data.attributes.total_reserve_in_usd",
          fetchedAt: TEST_TS,
        }),
        primaryPoolAddress: unavailableEvidence({
          id: "cg.token.primary_pool_address",
          label: "Primary Pool Address",
          source: "COINGECKO_TOKEN_POOLS",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
          rawPath: "included[0].attributes.address",
          fetchedAt: TEST_TS,
        }),
        primaryPoolLiquidityUsd: unavailableEvidence({
          id: "cg.token.primary_pool_liquidity_usd",
          label: "Primary Pool Liquidity (USD)",
          source: "COINGECKO_TOKEN_POOLS",
          endpoint: `/onchain/networks/solana/tokens/${TEST_MINT}?include=top_pools`,
          rawPath: "included[0].attributes.reserve_in_usd",
          fetchedAt: TEST_TS,
        }),
      },
    };

    const packet = evaluateTokenRisk({
      tokenAddress: TEST_MINT,
      evaluatedAt: TEST_TS,
      tokenInfo,
      tokenPools,
    });

    const memo = buildDeterministicFallbackMemo(packet);
    const report = verifyMemoCitations(memo, packet.evidenceMap);

    assert.equal(report.isFullyGrounded, true);
    assert.deepEqual(report.invalidIds, []);
    assert.ok(report.citedIds.includes("cg.token.price_usd"));
    assert.ok(report.citedIds.includes("cg.token.total_reserve_in_usd"));
    assert.match(memo, /CoinGecko \(/);
    assert.match(memo, /UNAVAILABLE/);
    assert.match(memo, /### Verdict Summary/);
    assert.match(memo, /### Key Risk Drivers/);
    assert.match(memo, /### Execution & On-Chain Reality/);
    assert.match(memo, /### Data Gaps & Fail-Closed Notice/);
  });

  it("4. buildDeterministicFallbackMemo states risk score is UNAVAILABLE (never 0/100) for INSUFFICIENT_DATA", () => {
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

    const memo = buildDeterministicFallbackMemo(packet);
    const report = verifyMemoCitations(memo, packet.evidenceMap);

    assert.equal(packet.riskScore, null);
    assert.deepEqual(report.invalidIds, []);
    assert.match(memo, /UNAVAILABLE/);
    assert.doesNotMatch(memo, /0\/100/);
    assert.match(memo, /Computed Ratios \(2\)/);
  });
});
