import "server-only";

import { z } from "zod";
import {
  type EvidenceField,
  okEvidence,
  parseFiniteNumber,
  parseNonEmptyString,
  unavailableEvidence,
} from "@/lib/types/evidence";

export const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
export const SOLANA_NETWORK_ID = "solana";
export const WRAPPED_SOL_ADDRESS =
  "So11111111111111111111111111111111111111112";
export const DEFAULT_COINGECKO_TIMEOUT_MS = 2500;

export type CoinGeckoErrorCode =
  | "MISSING_API_KEY"
  | "AUTH_ERROR"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR"
  | "NOT_FOUND";

export class CoinGeckoError extends Error {
  readonly code: CoinGeckoErrorCode;
  readonly statusCode?: number;
  readonly endpoint: string;

  constructor(
    code: CoinGeckoErrorCode,
    message: string,
    endpoint: string,
    statusCode?: number
  ) {
    super(message);
    this.name = "CoinGeckoError";
    this.code = code;
    this.endpoint = endpoint;
    this.statusCode = statusCode;
  }
}

export interface MegafilterOptions {
  page?: number;
  sort?: string;
  checks?: string;
  timeoutMs?: number;
}

export interface MegafilterPoolSummary {
  id: string;
  address: string | null;
  name: string | null;
  dexId: string | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  baseTokenPriceUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  poolCreatedAt: string | null;
}

export interface SolanaMegafilterResult {
  pools: MegafilterPoolSummary[];
  fetchedAt: string;
  endpoint: string;
  meta: {
    count: number;
    network: typeof SOLANA_NETWORK_ID;
    sort: string;
    checks: string | null;
  };
}

export interface TokenHoldersSummary {
  count: number | null;
  top10Pct: number | null;
  top11To20Pct: number | null;
  top21To40Pct: number | null;
  restPct: number | null;
  lastUpdated: string | null;
}

export interface SolanaTokenInfoEvidence {
  name: EvidenceField<string>;
  symbol: EvidenceField<string>;
  imageUrl: EvidenceField<string>;
  gtScore: EvidenceField<number>;
  mintAuthority: EvidenceField<string>;
  freezeAuthority: EvidenceField<string>;
  holders: EvidenceField<TokenHoldersSummary>;
}

export interface SolanaTokenInfoResult {
  tokenAddress: string;
  fetchedAt: string;
  endpoint: string;
  evidence: SolanaTokenInfoEvidence;
}

export interface SolanaTokenPoolsEvidence {
  priceUsd: EvidenceField<number>;
  fdvUsd: EvidenceField<number>;
  marketCapUsd: EvidenceField<number>;
  totalReserveInUsd: EvidenceField<number>;
  primaryPoolAddress: EvidenceField<string>;
  primaryPoolLiquidityUsd: EvidenceField<number>;
}

export interface SolanaTokenPoolsResult {
  tokenAddress: string;
  fetchedAt: string;
  endpoint: string;
  evidence: SolanaTokenPoolsEvidence;
}

export interface TopHolderEntry {
  rank: number | null;
  address: string | null;
  label: string | null;
  amount: number | null;
  percentage: number | null;
  valueUsd: number | null;
}

export interface SolanaTopHoldersEvidence {
  top1HolderPct: EvidenceField<number>;
  top10HoldersPct: EvidenceField<number>;
}

export interface SolanaTopHoldersResult {
  tokenAddress: string;
  fetchedAt: string;
  endpoint: string;
  holders: TopHolderEntry[];
  evidence: SolanaTopHoldersEvidence;
}

export type OhlcvTimeframe = "minute" | "hour" | "day";

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SolanaPoolOhlcvEvidence {
  candleCount: EvidenceField<number>;
  periodPriceChangePct: EvidenceField<number>;
}

export interface SolanaPoolOhlcvResult {
  poolAddress: string;
  timeframe: OhlcvTimeframe;
  aggregate: number;
  limit: number;
  fetchedAt: string;
  endpoint: string;
  candles: OhlcvCandle[];
  evidence: SolanaPoolOhlcvEvidence;
}

export interface RecentTradeEntry {
  type: "buy" | "sell" | null;
  volumeUsd: number | null;
  txHash: string | null;
  blockTimestamp: string | null;
}

export interface SolanaRecentTradesEvidence {
  recentBuyCount: EvidenceField<number>;
  recentSellCount: EvidenceField<number>;
  buyVolumeUsd: EvidenceField<number>;
  sellVolumeUsd: EvidenceField<number>;
}

export interface SolanaRecentTradesResult {
  tokenAddress: string;
  fetchedAt: string;
  endpoint: string;
  trades: RecentTradeEntry[];
  evidence: SolanaRecentTradesEvidence;
}

export interface LongTailPoolOptions {
  minAgeHours?: number;
  maxAgeHours?: number;
  minLiquidityUsd?: number;
  limit?: number;
  timeoutMs?: number;
}

export interface ScoutPoolCandidate {
  poolAddress: string;
  tokenAddress: string;
  poolName: string | null;
  baseSymbol: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  poolCreatedAt: string | null;
  ageHours: number | null;
  endpoint: string;
  fetchedAt: string;
}

export interface SolanaLongTailPoolsResult {
  candidates: ScoutPoolCandidate[];
  fetchedAt: string;
  endpoint: string;
  usedFallback: boolean;
}

export interface SimpleTokenPriceEntry {
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  totalReserveInUsd: number | null;
}

// --- Zod schemas for CoinGecko Onchain JSON:API responses ---

const NullableStringOrNumberSchema = z.union([z.string(), z.number()]).nullable().optional();

const MegafilterPoolAttributesSchema = z
  .object({
    name: z.string().nullable().optional(),
    address: z.string().nullable().optional(),
    base_token_price_usd: NullableStringOrNumberSchema,
    base_token_address: z.string().nullable().optional(),
    quote_token_address: z.string().nullable().optional(),
    dex_id: z.string().nullable().optional(),
    pool_created_at: z.string().nullable().optional(),
    reserve_in_usd: NullableStringOrNumberSchema,
    liquidity_usd: NullableStringOrNumberSchema,
    fdv_usd: NullableStringOrNumberSchema,
    market_cap_usd: NullableStringOrNumberSchema,
    volume_usd: z
      .object({
        h24: NullableStringOrNumberSchema,
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

const MegafilterPoolItemSchema = z
  .object({
    id: z.string(),
    type: z.string().optional(),
    attributes: MegafilterPoolAttributesSchema.optional(),
    relationships: z
      .object({
        base_token: z
          .object({
            data: z.object({ id: z.string().optional() }).nullable().optional(),
          })
          .optional(),
        quote_token: z
          .object({
            data: z.object({ id: z.string().optional() }).nullable().optional(),
          })
          .optional(),
        dex: z
          .object({
            data: z.object({ id: z.string().optional() }).nullable().optional(),
          })
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const IncludedTokenSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    attributes: z
      .object({
        address: z.string().nullable().optional(),
        symbol: z.string().nullable().optional(),
        name: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const MegafilterResponseSchema = z
  .object({
    data: z.array(MegafilterPoolItemSchema),
    included: z.array(IncludedTokenSchema).optional(),
  })
  .passthrough();

const SimpleTokenPriceResponseSchema = z
  .object({
    data: z
      .object({
        id: z.string().optional(),
        type: z.string().optional(),
        attributes: z
          .object({
            token_prices: z.record(z.string(), NullableStringOrNumberSchema).optional(),
            fdv_usd: z.record(z.string(), NullableStringOrNumberSchema).optional(),
            market_cap_usd: z.record(z.string(), NullableStringOrNumberSchema).optional(),
            total_reserve_in_usd: z
              .record(z.string(), NullableStringOrNumberSchema)
              .optional(),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const HoldersSchema = z
  .object({
    count: NullableStringOrNumberSchema,
    distribution_percentage: z
      .object({
        top_10: NullableStringOrNumberSchema,
        "11_20": NullableStringOrNumberSchema,
        "21_40": NullableStringOrNumberSchema,
        rest: NullableStringOrNumberSchema,
      })
      .passthrough()
      .nullable()
      .optional(),
    last_updated: z.string().nullable().optional(),
  })
  .passthrough();

const TokenInfoResponseSchema = z
  .object({
    data: z
      .object({
        id: z.string().optional(),
        type: z.string().optional(),
        attributes: z
          .object({
            name: z.string().nullable().optional(),
            symbol: z.string().nullable().optional(),
            image_url: z.string().nullable().optional(),
            gt_score: NullableStringOrNumberSchema,
            mint_authority: z.union([z.string(), z.boolean()]).nullable().optional(),
            freeze_authority: z.union([z.string(), z.boolean()]).nullable().optional(),
            holders: HoldersSchema.nullable().optional(),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const IncludedPoolSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    attributes: z
      .object({
        address: z.string().nullable().optional(),
        reserve_in_usd: NullableStringOrNumberSchema,
        liquidity_usd: NullableStringOrNumberSchema,
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const TokenWithPoolsResponseSchema = z
  .object({
    data: z
      .object({
        id: z.string().optional(),
        type: z.string().optional(),
        attributes: z
          .object({
            price_usd: NullableStringOrNumberSchema,
            fdv_usd: NullableStringOrNumberSchema,
            market_cap_usd: NullableStringOrNumberSchema,
            total_reserve_in_usd: NullableStringOrNumberSchema,
          })
          .passthrough(),
        relationships: z
          .object({
            top_pools: z
              .object({
                data: z
                  .array(
                    z
                      .object({
                        id: z.string(),
                        type: z.string().optional(),
                      })
                      .passthrough()
                  )
                  .optional(),
              })
              .optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough(),
    included: z.array(IncludedPoolSchema).optional(),
  })
  .passthrough();

const TopHolderItemSchema = z
  .object({
    rank: NullableStringOrNumberSchema,
    address: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    amount: NullableStringOrNumberSchema,
    percentage: NullableStringOrNumberSchema,
    value: NullableStringOrNumberSchema,
  })
  .passthrough();

const TopHoldersResponseSchema = z
  .object({
    data: z
      .object({
        id: z.string().optional(),
        type: z.string().optional(),
        attributes: z
          .object({
            last_updated_at: z.string().nullable().optional(),
            holders: z.array(TopHolderItemSchema).nullable().optional(),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const PoolOhlcvResponseSchema = z
  .object({
    data: z
      .object({
        id: z.string().optional(),
        type: z.string().optional(),
        attributes: z
          .object({
            ohlcv_list: z.array(z.array(z.unknown())).nullable().optional(),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const RecentTradeItemSchema = z
  .object({
    id: z.string().optional(),
    type: z.string().optional(),
    attributes: z
      .object({
        kind: z.string().nullable().optional(),
        volume_in_usd: NullableStringOrNumberSchema,
        tx_hash: z.string().nullable().optional(),
        block_timestamp: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const RecentTradesResponseSchema = z
  .object({
    data: z.array(RecentTradeItemSchema),
  })
  .passthrough();

// --- Internal helpers ---

function stripSolanaPrefix(resourceId: string | undefined): string | null {
  const parsed = parseNonEmptyString(resourceId);
  if (!parsed) {
    return null;
  }
  return parsed.startsWith(`${SOLANA_NETWORK_ID}_`)
    ? parsed.slice(SOLANA_NETWORK_ID.length + 1)
    : parsed;
}

function parseAuthorityValue(input: unknown): string | null {
  if (typeof input === "boolean") {
    return input ? "yes" : "no";
  }
  return parseNonEmptyString(input);
}

async function cgFetch<T>(
  path: string,
  query: Record<string, string | number | undefined>,
  schema: z.ZodType<T>,
  timeoutMs = DEFAULT_COINGECKO_TIMEOUT_MS
): Promise<{ payload: T; fetchedAt: string; endpoint: string }> {
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(query)) {
    if (val !== undefined && String(val).length > 0) {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  const endpoint = qs.length > 0 ? `${path}?${qs}` : path;

  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    throw new CoinGeckoError(
      "MISSING_API_KEY",
      "Server environment variable COINGECKO_API_KEY is not configured.",
      endpoint
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${COINGECKO_PRO_BASE_URL}${endpoint}`, {
      method: "GET",
      headers: {
        "x-cg-pro-api-key": apiKey,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new CoinGeckoError(
          "AUTH_ERROR",
          `CoinGecko API authentication failed (HTTP ${response.status}).`,
          endpoint,
          response.status
        );
      }
      if (response.status === 404) {
        throw new CoinGeckoError(
          "NOT_FOUND",
          `CoinGecko resource not found at ${endpoint} (HTTP 404).`,
          endpoint,
          response.status
        );
      }
      if (response.status === 429) {
        throw new CoinGeckoError(
          "RATE_LIMITED",
          "CoinGecko API rate limit exceeded (HTTP 429).",
          endpoint,
          response.status
        );
      }
      throw new CoinGeckoError(
        "UPSTREAM_ERROR",
        `CoinGecko API returned HTTP ${response.status}.`,
        endpoint,
        response.status
      );
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      throw new CoinGeckoError(
        "UPSTREAM_ERROR",
        "CoinGecko API returned invalid JSON.",
        endpoint,
        response.status
      );
    }

    const parsed = schema.safeParse(rawJson);
    if (!parsed.success) {
      throw new CoinGeckoError(
        "UPSTREAM_ERROR",
        `CoinGecko response schema mismatch: ${parsed.error.issues[0]?.message ?? "invalid payload"}`,
        endpoint,
        response.status
      );
    }

    return {
      payload: parsed.data,
      fetchedAt: new Date().toISOString(),
      endpoint,
    };
  } catch (err: unknown) {
    if (err instanceof CoinGeckoError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new CoinGeckoError(
        "TIMEOUT",
        `CoinGecko API request timed out after ${timeoutMs}ms.`,
        endpoint
      );
    }
    throw new CoinGeckoError(
      "UPSTREAM_ERROR",
      err instanceof Error ? err.message : "Unknown CoinGecko fetch failure.",
      endpoint
    );
  } finally {
    clearTimeout(timer);
  }
}

// --- Public CoinGecko Analyst API Client Methods ---

/**
 * Queries CoinGecko Onchain Megafilter scoped to Solana pools.
 * Note: `no_honeypot` is unsupported on Solana; defaults to `checks=good_gt_score`.
 */
export async function fetchSolanaMegafilter(
  options: MegafilterOptions = {}
): Promise<SolanaMegafilterResult> {
  const sort = options.sort ?? "h24_volume_usd_desc";
  const checks =
    options.checks === undefined
      ? "good_gt_score"
      : options.checks === "no_honeypot"
        ? "good_gt_score"
        : options.checks;

  const { payload, fetchedAt, endpoint } = await cgFetch(
    "/onchain/pools/megafilter",
    {
      networks: SOLANA_NETWORK_ID,
      sort,
      checks: checks.length > 0 ? checks : undefined,
      page: options.page,
    },
    MegafilterResponseSchema,
    options.timeoutMs
  );

  const pools: MegafilterPoolSummary[] = payload.data.map((item) => {
    const attrs = item.attributes ?? {};
    const baseTokenAddress =
      parseNonEmptyString(attrs.base_token_address) ??
      stripSolanaPrefix(item.relationships?.base_token?.data?.id);
    const quoteTokenAddress =
      parseNonEmptyString(attrs.quote_token_address) ??
      stripSolanaPrefix(item.relationships?.quote_token?.data?.id);
    const dexId =
      parseNonEmptyString(attrs.dex_id) ??
      parseNonEmptyString(item.relationships?.dex?.data?.id);

    return {
      id: item.id,
      address: parseNonEmptyString(attrs.address) ?? stripSolanaPrefix(item.id),
      name: parseNonEmptyString(attrs.name),
      dexId,
      baseTokenAddress,
      quoteTokenAddress,
      baseTokenPriceUsd: parseFiniteNumber(attrs.base_token_price_usd),
      liquidityUsd: parseFiniteNumber(
        attrs.reserve_in_usd ?? attrs.liquidity_usd
      ),
      fdvUsd: parseFiniteNumber(attrs.fdv_usd),
      marketCapUsd: parseFiniteNumber(attrs.market_cap_usd),
      volume24hUsd: parseFiniteNumber(attrs.volume_usd?.h24),
      poolCreatedAt: parseNonEmptyString(attrs.pool_created_at),
    };
  });

  return {
    pools,
    fetchedAt,
    endpoint,
    meta: {
      count: pools.length,
      network: SOLANA_NETWORK_ID,
      sort,
      checks: checks.length > 0 ? checks : null,
    },
  };
}

/**
 * Fetches Solana token metadata, gt_score, mint/freeze authorities, and holder
 * distribution from `/onchain/networks/solana/tokens/{address}/info`.
 */
export async function fetchSolanaTokenInfo(
  tokenAddress: string,
  options: { timeoutMs?: number } = {}
): Promise<SolanaTokenInfoResult> {
  const path = `/onchain/networks/${SOLANA_NETWORK_ID}/tokens/${encodeURIComponent(tokenAddress)}/info`;
  const { payload, fetchedAt, endpoint } = await cgFetch(
    path,
    {},
    TokenInfoResponseSchema,
    options.timeoutMs
  );

  const attrs = payload.data.attributes;
  const source = "COINGECKO_TOKEN_INFO" as const;

  const nameVal = parseNonEmptyString(attrs.name);
  const symbolVal = parseNonEmptyString(attrs.symbol);
  const imageVal = parseNonEmptyString(attrs.image_url);
  const gtScoreVal = parseFiniteNumber(attrs.gt_score);
  const mintAuthorityVal = parseAuthorityValue(attrs.mint_authority);
  const freezeAuthorityVal = parseAuthorityValue(attrs.freeze_authority);

  const rawHolders = attrs.holders;
  const holdersSummary: TokenHoldersSummary | null = rawHolders
    ? {
        count: parseFiniteNumber(rawHolders.count),
        top10Pct: parseFiniteNumber(rawHolders.distribution_percentage?.top_10),
        top11To20Pct: parseFiniteNumber(
          rawHolders.distribution_percentage?.["11_20"]
        ),
        top21To40Pct: parseFiniteNumber(
          rawHolders.distribution_percentage?.["21_40"]
        ),
        restPct: parseFiniteNumber(rawHolders.distribution_percentage?.rest),
        lastUpdated: parseNonEmptyString(rawHolders.last_updated),
      }
    : null;

  const hasHoldersMetric =
    holdersSummary !== null &&
    (holdersSummary.count !== null ||
      holdersSummary.top10Pct !== null ||
      holdersSummary.top11To20Pct !== null ||
      holdersSummary.top21To40Pct !== null ||
      holdersSummary.restPct !== null);

  return {
    tokenAddress,
    fetchedAt,
    endpoint,
    evidence: {
      name:
        nameVal !== null
          ? okEvidence({
              id: "cg.token_info.name",
              label: "Token Name",
              value: nameVal,
              source,
              endpoint,
              rawPath: "data.attributes.name",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.name",
              label: "Token Name",
              source,
              endpoint,
              rawPath: "data.attributes.name",
              fetchedAt,
            }),
      symbol:
        symbolVal !== null
          ? okEvidence({
              id: "cg.token_info.symbol",
              label: "Token Symbol",
              value: symbolVal,
              source,
              endpoint,
              rawPath: "data.attributes.symbol",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.symbol",
              label: "Token Symbol",
              source,
              endpoint,
              rawPath: "data.attributes.symbol",
              fetchedAt,
            }),
      imageUrl:
        imageVal !== null
          ? okEvidence({
              id: "cg.token_info.image_url",
              label: "Token Image URL",
              value: imageVal,
              source,
              endpoint,
              rawPath: "data.attributes.image_url",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.image_url",
              label: "Token Image URL",
              source,
              endpoint,
              rawPath: "data.attributes.image_url",
              fetchedAt,
            }),
      gtScore:
        gtScoreVal !== null
          ? okEvidence({
              id: "cg.token_info.gt_score",
              label: "GeckoTerminal Score",
              value: gtScoreVal,
              source,
              endpoint,
              rawPath: "data.attributes.gt_score",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.gt_score",
              label: "GeckoTerminal Score",
              source,
              endpoint,
              rawPath: "data.attributes.gt_score",
              fetchedAt,
            }),
      mintAuthority:
        mintAuthorityVal !== null
          ? okEvidence({
              id: "cg.token_info.mint_authority",
              label: "Mint Authority",
              value: mintAuthorityVal,
              source,
              endpoint,
              rawPath: "data.attributes.mint_authority",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.mint_authority",
              label: "Mint Authority",
              source,
              endpoint,
              rawPath: "data.attributes.mint_authority",
              fetchedAt,
            }),
      freezeAuthority:
        freezeAuthorityVal !== null
          ? okEvidence({
              id: "cg.token_info.freeze_authority",
              label: "Freeze Authority",
              value: freezeAuthorityVal,
              source,
              endpoint,
              rawPath: "data.attributes.freeze_authority",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.freeze_authority",
              label: "Freeze Authority",
              source,
              endpoint,
              rawPath: "data.attributes.freeze_authority",
              fetchedAt,
            }),
      holders:
        hasHoldersMetric && holdersSummary !== null
          ? okEvidence({
              id: "cg.token_info.holders",
              label: "Holder Distribution",
              value: holdersSummary,
              source,
              endpoint,
              rawPath: "data.attributes.holders",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token_info.holders",
              label: "Holder Distribution",
              source,
              endpoint,
              rawPath: "data.attributes.holders",
              fetchedAt,
            }),
    },
  };
}

/**
 * Fetches Solana token market metrics and top pools from
 * `/onchain/networks/solana/tokens/{address}?include=top_pools`.
 */
export async function fetchSolanaTokenWithPools(
  tokenAddress: string,
  options: { timeoutMs?: number } = {}
): Promise<SolanaTokenPoolsResult> {
  const path = `/onchain/networks/${SOLANA_NETWORK_ID}/tokens/${encodeURIComponent(tokenAddress)}`;
  const { payload, fetchedAt, endpoint } = await cgFetch(
    path,
    { include: "top_pools" },
    TokenWithPoolsResponseSchema,
    options.timeoutMs
  );

  const attrs = payload.data.attributes;
  const source = "COINGECKO_TOKEN_POOLS" as const;

  const priceUsdVal = parseFiniteNumber(attrs.price_usd);
  const fdvUsdVal = parseFiniteNumber(attrs.fdv_usd);
  const marketCapUsdVal = parseFiniteNumber(attrs.market_cap_usd);
  const totalReserveVal = parseFiniteNumber(attrs.total_reserve_in_usd);

  const primaryPoolRefId = payload.data.relationships?.top_pools?.data?.[0]?.id;
  const includedPools = payload.included ?? [];
  const matchedPoolIndex = primaryPoolRefId
    ? includedPools.findIndex(
        (item) => item.type === "pool" && item.id === primaryPoolRefId
      )
    : -1;
  const matchedPool =
    matchedPoolIndex >= 0 ? includedPools[matchedPoolIndex] : undefined;

  const includedAddress = parseNonEmptyString(matchedPool?.attributes?.address);
  const fallbackPoolAddress = stripSolanaPrefix(primaryPoolRefId);
  const primaryPoolAddressVal = includedAddress ?? fallbackPoolAddress;
  const primaryPoolAddressPath =
    includedAddress !== null
      ? `included[${matchedPoolIndex}].attributes.address`
      : "data.relationships.top_pools.data[0].id";

  const hasReserveField =
    matchedPool?.attributes?.reserve_in_usd !== undefined &&
    matchedPool?.attributes?.reserve_in_usd !== null;
  const primaryPoolLiquidityVal = parseFiniteNumber(
    matchedPool?.attributes?.reserve_in_usd ??
      matchedPool?.attributes?.liquidity_usd
  );
  const primaryPoolLiquidityPath =
    matchedPoolIndex >= 0
      ? hasReserveField
        ? `included[${matchedPoolIndex}].attributes.reserve_in_usd`
        : `included[${matchedPoolIndex}].attributes.liquidity_usd`
      : "included[0].attributes.reserve_in_usd";

  return {
    tokenAddress,
    fetchedAt,
    endpoint,
    evidence: {
      priceUsd:
        priceUsdVal !== null
          ? okEvidence({
              id: "cg.token.price_usd",
              label: "Token Price (USD)",
              value: priceUsdVal,
              source,
              endpoint,
              rawPath: "data.attributes.price_usd",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token.price_usd",
              label: "Token Price (USD)",
              source,
              endpoint,
              rawPath: "data.attributes.price_usd",
              fetchedAt,
            }),
      fdvUsd:
        fdvUsdVal !== null
          ? okEvidence({
              id: "cg.token.fdv_usd",
              label: "Fully Diluted Valuation (USD)",
              value: fdvUsdVal,
              source,
              endpoint,
              rawPath: "data.attributes.fdv_usd",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token.fdv_usd",
              label: "Fully Diluted Valuation (USD)",
              source,
              endpoint,
              rawPath: "data.attributes.fdv_usd",
              fetchedAt,
            }),
      marketCapUsd:
        marketCapUsdVal !== null
          ? okEvidence({
              id: "cg.token.market_cap_usd",
              label: "Market Cap (USD)",
              value: marketCapUsdVal,
              source,
              endpoint,
              rawPath: "data.attributes.market_cap_usd",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token.market_cap_usd",
              label: "Market Cap (USD)",
              source,
              endpoint,
              rawPath: "data.attributes.market_cap_usd",
              fetchedAt,
            }),
      totalReserveInUsd:
        totalReserveVal !== null
          ? okEvidence({
              id: "cg.token.total_reserve_in_usd",
              label: "Total Reserve Across Pools (USD)",
              value: totalReserveVal,
              source,
              endpoint,
              rawPath: "data.attributes.total_reserve_in_usd",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token.total_reserve_in_usd",
              label: "Total Reserve Across Pools (USD)",
              source,
              endpoint,
              rawPath: "data.attributes.total_reserve_in_usd",
              fetchedAt,
            }),
      primaryPoolAddress:
        primaryPoolAddressVal !== null
          ? okEvidence({
              id: "cg.token.primary_pool_address",
              label: "Primary Pool Address",
              value: primaryPoolAddressVal,
              source,
              endpoint,
              rawPath: primaryPoolAddressPath,
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token.primary_pool_address",
              label: "Primary Pool Address",
              source,
              endpoint,
              rawPath: primaryPoolAddressPath,
              fetchedAt,
            }),
      primaryPoolLiquidityUsd:
        primaryPoolLiquidityVal !== null
          ? okEvidence({
              id: "cg.token.primary_pool_liquidity_usd",
              label: "Primary Pool Liquidity (USD)",
              value: primaryPoolLiquidityVal,
              source,
              endpoint,
              rawPath: primaryPoolLiquidityPath,
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.token.primary_pool_liquidity_usd",
              label: "Primary Pool Liquidity (USD)",
              source,
              endpoint,
              rawPath: primaryPoolLiquidityPath,
              fetchedAt,
            }),
    },
  };
}

/**
 * Fetches top token holders from
 * `/onchain/networks/solana/tokens/{address}/top_holders`.
 */
export async function fetchSolanaTopHolders(
  tokenAddress: string,
  options: { timeoutMs?: number } = {}
): Promise<SolanaTopHoldersResult> {
  const path = `/onchain/networks/${SOLANA_NETWORK_ID}/tokens/${encodeURIComponent(tokenAddress)}/top_holders`;
  const { payload, fetchedAt, endpoint } = await cgFetch(
    path,
    {},
    TopHoldersResponseSchema,
    options.timeoutMs
  );

  const source = "COINGECKO_TOP_HOLDERS" as const;
  const rawHolders = payload.data.attributes.holders ?? [];

  const holders: TopHolderEntry[] = rawHolders.map((h) => ({
    rank: parseFiniteNumber(h.rank),
    address: parseNonEmptyString(h.address),
    label: parseNonEmptyString(h.label),
    amount: parseFiniteNumber(h.amount),
    percentage: parseFiniteNumber(h.percentage),
    valueUsd: parseFiniteNumber(h.value),
  }));

  const top1Pct = holders.length > 0 ? holders[0].percentage : null;
  const top10Percentages = holders
    .slice(0, 10)
    .map((h) => h.percentage)
    .filter((pct): pct is number => pct !== null);

  const top10PctSum =
    top10Percentages.length > 0
      ? top10Percentages.reduce((acc, val) => acc + val, 0)
      : null;

  return {
    tokenAddress,
    fetchedAt,
    endpoint,
    holders,
    evidence: {
      top1HolderPct:
        top1Pct !== null
          ? okEvidence({
              id: "cg.top_holders.top1_pct",
              label: "Top 1 Holder Concentration (%)",
              value: top1Pct,
              source,
              endpoint,
              rawPath: "data.attributes.holders[0].percentage",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.top_holders.top1_pct",
              label: "Top 1 Holder Concentration (%)",
              source,
              endpoint,
              rawPath: "data.attributes.holders[0].percentage",
              fetchedAt,
            }),
      top10HoldersPct:
        top10PctSum !== null
          ? okEvidence({
              id: "cg.top_holders.top10_pct",
              label: "Top 10 Holders Concentration (%)",
              value: top10PctSum,
              source,
              endpoint,
              rawPath: "sum(data.attributes.holders[0..9].percentage)",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.top_holders.top10_pct",
              label: "Top 10 Holders Concentration (%)",
              source,
              endpoint,
              rawPath: "sum(data.attributes.holders[0..9].percentage)",
              fetchedAt,
            }),
    },
  };
}

/**
 * Fetches OHLCV candles for a Solana pool from
 * `/onchain/networks/solana/pools/{pool_address}/ohlcv/{timeframe}`.
 */
export async function fetchSolanaPoolOhlcv(
  poolAddress: string,
  options: {
    timeframe?: OhlcvTimeframe;
    aggregate?: number;
    limit?: number;
    timeoutMs?: number;
  } = {}
): Promise<SolanaPoolOhlcvResult> {
  const timeframe: OhlcvTimeframe = options.timeframe ?? "hour";
  const aggregate = options.aggregate ?? 1;
  const limit = options.limit ?? 24;

  const path = `/onchain/networks/${SOLANA_NETWORK_ID}/pools/${encodeURIComponent(poolAddress)}/ohlcv/${timeframe}`;
  const { payload, fetchedAt, endpoint } = await cgFetch(
    path,
    { aggregate, limit },
    PoolOhlcvResponseSchema,
    options.timeoutMs
  );

  const source = "COINGECKO_OHLCV" as const;
  const rawList = payload.data.attributes.ohlcv_list;

  const candles: OhlcvCandle[] = [];
  if (Array.isArray(rawList)) {
    for (const tuple of rawList) {
      if (!Array.isArray(tuple) || tuple.length < 6) {
        continue;
      }
      const timestamp = parseFiniteNumber(tuple[0]);
      const open = parseFiniteNumber(tuple[1]);
      const high = parseFiniteNumber(tuple[2]);
      const low = parseFiniteNumber(tuple[3]);
      const close = parseFiniteNumber(tuple[4]);
      const volume = parseFiniteNumber(tuple[5]);
      if (
        timestamp !== null &&
        open !== null &&
        high !== null &&
        low !== null &&
        close !== null &&
        volume !== null
      ) {
        candles.push({ timestamp, open, high, low, close, volume });
      }
    }
    candles.sort((a, b) => a.timestamp - b.timestamp);
  }

  const hasRawList = Array.isArray(rawList);
  const firstCandle = candles.length > 0 ? candles[0] : null;
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : null;
  const periodChangePct =
    firstCandle !== null && lastCandle !== null && firstCandle.open > 0
      ? ((lastCandle.close - firstCandle.open) / firstCandle.open) * 100
      : null;

  return {
    poolAddress,
    timeframe,
    aggregate,
    limit,
    fetchedAt,
    endpoint,
    candles,
    evidence: {
      candleCount: hasRawList
        ? okEvidence({
            id: "cg.ohlcv.candle_count",
            label: "OHLCV Candle Count",
            value: candles.length,
            source,
            endpoint,
            rawPath: "data.attributes.ohlcv_list.length",
            fetchedAt,
          })
        : unavailableEvidence({
            id: "cg.ohlcv.candle_count",
            label: "OHLCV Candle Count",
            source,
            endpoint,
            rawPath: "data.attributes.ohlcv_list.length",
            fetchedAt,
          }),
      periodPriceChangePct:
        periodChangePct !== null
          ? okEvidence({
              id: "cg.ohlcv.period_price_change_pct",
              label: "OHLCV Period Price Change (%)",
              value: periodChangePct,
              source,
              endpoint,
              rawPath: "((last.close - first.open) / first.open) * 100",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.ohlcv.period_price_change_pct",
              label: "OHLCV Period Price Change (%)",
              source,
              endpoint,
              rawPath: "((last.close - first.open) / first.open) * 100",
              fetchedAt,
            }),
    },
  };
}

/**
 * Fetches recent DEX trades (latest 15) for a Solana token from
 * `/onchain/networks/solana/tokens/{address}/trades`.
 */
export async function fetchSolanaRecentTrades(
  tokenAddress: string,
  options: { timeoutMs?: number } = {}
): Promise<SolanaRecentTradesResult> {
  const path = `/onchain/networks/${SOLANA_NETWORK_ID}/tokens/${encodeURIComponent(tokenAddress)}/trades`;
  const { payload, fetchedAt, endpoint } = await cgFetch(
    path,
    {},
    RecentTradesResponseSchema,
    options.timeoutMs
  );

  const source = "COINGECKO_TRADES" as const;
  const trades: RecentTradeEntry[] = payload.data.slice(0, 15).map((item) => {
    const attrs = item.attributes;
    const rawKind = parseNonEmptyString(attrs?.kind)?.toLowerCase();
    const type: "buy" | "sell" | null =
      rawKind === "buy" ? "buy" : rawKind === "sell" ? "sell" : null;
    return {
      type,
      volumeUsd: parseFiniteNumber(attrs?.volume_in_usd),
      txHash: parseNonEmptyString(attrs?.tx_hash),
      blockTimestamp: parseNonEmptyString(attrs?.block_timestamp),
    };
  });

  if (trades.length === 0) {
    return {
      tokenAddress,
      fetchedAt,
      endpoint,
      trades,
      evidence: {
        recentBuyCount: unavailableEvidence({
          id: "cg.trades.recent_buy_count",
          label: "Recent Buy Count (max 15)",
          source,
          endpoint,
          rawPath: "data[0..14].attributes.kind=='buy'",
          fetchedAt,
        }),
        recentSellCount: unavailableEvidence({
          id: "cg.trades.recent_sell_count",
          label: "Recent Sell Count (max 15)",
          source,
          endpoint,
          rawPath: "data[0..14].attributes.kind=='sell'",
          fetchedAt,
        }),
        buyVolumeUsd: unavailableEvidence({
          id: "cg.trades.buy_volume_usd",
          label: "Recent Buy Volume (USD)",
          source,
          endpoint,
          rawPath: "sum(buy.attributes.volume_in_usd)",
          fetchedAt,
        }),
        sellVolumeUsd: unavailableEvidence({
          id: "cg.trades.sell_volume_usd",
          label: "Recent Sell Volume (USD)",
          source,
          endpoint,
          rawPath: "sum(sell.attributes.volume_in_usd)",
          fetchedAt,
        }),
      },
    };
  }

  const buys = trades.filter((t) => t.type === "buy");
  const sells = trades.filter((t) => t.type === "sell");

  const buyVols = buys
    .map((t) => t.volumeUsd)
    .filter((v): v is number => v !== null);
  const sellVols = sells
    .map((t) => t.volumeUsd)
    .filter((v): v is number => v !== null);

  const buyVolSum =
    buys.length === 0
      ? 0
      : buyVols.length > 0
        ? buyVols.reduce((acc, v) => acc + v, 0)
        : null;
  const sellVolSum =
    sells.length === 0
      ? 0
      : sellVols.length > 0
        ? sellVols.reduce((acc, v) => acc + v, 0)
        : null;

  return {
    tokenAddress,
    fetchedAt,
    endpoint,
    trades,
    evidence: {
      recentBuyCount: okEvidence({
        id: "cg.trades.recent_buy_count",
        label: "Recent Buy Count (max 15)",
        value: buys.length,
        source,
        endpoint,
        rawPath: "data[0..14].attributes.kind=='buy'",
        fetchedAt,
      }),
      recentSellCount: okEvidence({
        id: "cg.trades.recent_sell_count",
        label: "Recent Sell Count (max 15)",
        value: sells.length,
        source,
        endpoint,
        rawPath: "data[0..14].attributes.kind=='sell'",
        fetchedAt,
      }),
      buyVolumeUsd:
        buyVolSum !== null
          ? okEvidence({
              id: "cg.trades.buy_volume_usd",
              label: "Recent Buy Volume (USD)",
              value: buyVolSum,
              source,
              endpoint,
              rawPath: "sum(buy.attributes.volume_in_usd)",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.trades.buy_volume_usd",
              label: "Recent Buy Volume (USD)",
              source,
              endpoint,
              rawPath: "sum(buy.attributes.volume_in_usd)",
              fetchedAt,
            }),
      sellVolumeUsd:
        sellVolSum !== null
          ? okEvidence({
              id: "cg.trades.sell_volume_usd",
              label: "Recent Sell Volume (USD)",
              value: sellVolSum,
              source,
              endpoint,
              rawPath: "sum(sell.attributes.volume_in_usd)",
              fetchedAt,
            })
          : unavailableEvidence({
              id: "cg.trades.sell_volume_usd",
              label: "Recent Sell Volume (USD)",
              source,
              endpoint,
              rawPath: "sum(sell.attributes.volume_in_usd)",
              fetchedAt,
            }),
    },
  };
}

const EXCLUDED_MAINSTREAM_MINTS = new Set<string>([
  WRAPPED_SOL_ADDRESS, // Wrapped SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

function computeAgeHours(isoTimestamp: string | null): number | null {
  if (!isoTimestamp) {
    return null;
  }
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) {
    return null;
  }
  const diffHours = (Date.now() - ms) / 3_600_000;
  return Number.isFinite(diffHours) && diffHours >= 0 ? diffHours : null;
}

function normalizeLongTailCandidates(
  payload: z.infer<typeof MegafilterResponseSchema>,
  endpoint: string,
  fetchedAt: string
): ScoutPoolCandidate[] {
  const tokenMap = new Map<
    string,
    { address: string | null; symbol: string | null }
  >();
  for (const item of payload.included ?? []) {
    if (item.type === "token") {
      tokenMap.set(item.id, {
        address: parseNonEmptyString(item.attributes?.address),
        symbol: parseNonEmptyString(item.attributes?.symbol),
      });
    }
  }

  const results: ScoutPoolCandidate[] = [];
  for (const item of payload.data) {
    const attrs = item.attributes ?? {};
    const poolAddress =
      parseNonEmptyString(attrs.address) ?? stripSolanaPrefix(item.id);
    const baseRelId = item.relationships?.base_token?.data?.id;
    const includedBase = baseRelId ? tokenMap.get(baseRelId) : undefined;
    const tokenAddress =
      parseNonEmptyString(attrs.base_token_address) ??
      includedBase?.address ??
      stripSolanaPrefix(baseRelId);

    if (!poolAddress || !tokenAddress) {
      continue;
    }
    if (EXCLUDED_MAINSTREAM_MINTS.has(tokenAddress)) {
      continue;
    }

    const poolName = parseNonEmptyString(attrs.name);
    const fallbackSymbol = poolName
      ? parseNonEmptyString(poolName.split("/")[0])
      : null;
    const baseSymbol = includedBase?.symbol ?? fallbackSymbol;
    const poolCreatedAt = parseNonEmptyString(attrs.pool_created_at);

    results.push({
      poolAddress,
      tokenAddress,
      poolName,
      baseSymbol,
      priceUsd: parseFiniteNumber(attrs.base_token_price_usd),
      liquidityUsd: parseFiniteNumber(
        attrs.reserve_in_usd ?? attrs.liquidity_usd
      ),
      fdvUsd: parseFiniteNumber(attrs.fdv_usd),
      volume24hUsd: parseFiniteNumber(attrs.volume_usd?.h24),
      poolCreatedAt,
      ageHours: computeAgeHours(poolCreatedAt),
      endpoint,
      fetchedAt,
    });
  }
  return results;
}

/**
 * Discovers long-tail Solana pools via CoinGecko Megafilter (2h–72h default),
 * falling back to `/onchain/networks/solana/new_pools` if fewer than 3
 * non-stablecoin candidates are returned.
 */
export async function fetchSolanaLongTailPools(
  options: LongTailPoolOptions = {}
): Promise<SolanaLongTailPoolsResult> {
  const minAgeHours = options.minAgeHours ?? 2;
  const maxAgeHours = options.maxAgeHours ?? 72;
  const minLiquidityUsd = options.minLiquidityUsd ?? 5000;
  const limit = options.limit ?? 15;

  const seenTokens = new Set<string>();
  const collected: ScoutPoolCandidate[] = [];
  let primaryEndpoint = "/onchain/pools/megafilter";
  let primaryFetchedAt = new Date().toISOString();

  try {
    const primary = await cgFetch(
      "/onchain/pools/megafilter",
      {
        networks: SOLANA_NETWORK_ID,
        checks: "good_gt_score",
        reserve_in_usd_min: minLiquidityUsd,
        pool_created_hour_min: minAgeHours,
        pool_created_hour_max: maxAgeHours,
        sort: "h24_volume_usd_desc",
        include: "base_token",
      },
      MegafilterResponseSchema,
      options.timeoutMs
    );

    primaryEndpoint = primary.endpoint;
    primaryFetchedAt = primary.fetchedAt;

    for (const candidate of normalizeLongTailCandidates(
      primary.payload,
      primary.endpoint,
      primary.fetchedAt
    )) {
      if (!seenTokens.has(candidate.tokenAddress)) {
        seenTokens.add(candidate.tokenAddress);
        collected.push(candidate);
      }
    }
  } catch {
    // Allow fallback to new_pools below
  }

  let usedFallback = false;
  if (collected.length < 3) {
    usedFallback = true;
    const fallback = await cgFetch(
      `/onchain/networks/${SOLANA_NETWORK_ID}/new_pools`,
      { include: "base_token" },
      MegafilterResponseSchema,
      options.timeoutMs
    );

    primaryEndpoint = fallback.endpoint;
    primaryFetchedAt = fallback.fetchedAt;

    for (const candidate of normalizeLongTailCandidates(
      fallback.payload,
      fallback.endpoint,
      fallback.fetchedAt
    )) {
      if (seenTokens.has(candidate.tokenAddress)) {
        continue;
      }
      if (
        candidate.liquidityUsd === null ||
        candidate.liquidityUsd < minLiquidityUsd
      ) {
        continue;
      }
      if (candidate.ageHours === null || candidate.ageHours < 1) {
        continue;
      }
      seenTokens.add(candidate.tokenAddress);
      collected.push(candidate);
    }
  }

  return {
    candidates: collected.slice(0, limit),
    fetchedAt: primaryFetchedAt,
    endpoint: primaryEndpoint,
    usedFallback,
  };
}

function lookupRecordNumber(
  record: Record<string, string | number | null | undefined> | undefined,
  address: string
): number | null {
  if (!record) {
    return null;
  }
  if (Object.prototype.hasOwnProperty.call(record, address)) {
    return parseFiniteNumber(record[address]);
  }
  const lower = address.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(record, lower)) {
    return parseFiniteNumber(record[lower]);
  }
  return null;
}

/**
 * Fetches batch Solana token prices, market cap / FDV, and total reserves
 * from `/onchain/simple/networks/solana/token_price/{addresses}` (up to 20 per call).
 */
export async function fetchSolanaSimpleTokenPrices(
  tokenAddresses: string[],
  options: { timeoutMs?: number } = {}
): Promise<Record<string, SimpleTokenPriceEntry>> {
  const uniqueAddresses = Array.from(
    new Set(
      tokenAddresses.map((addr) => addr.trim()).filter((addr) => addr.length > 0)
    )
  );

  const result: Record<string, SimpleTokenPriceEntry> = {};
  if (uniqueAddresses.length === 0) {
    return result;
  }

  const chunkSize = 20;
  for (let i = 0; i < uniqueAddresses.length; i += chunkSize) {
    const chunk = uniqueAddresses.slice(i, i + chunkSize);
    const encodedChunk = chunk.map((addr) => encodeURIComponent(addr)).join(",");
    const path = `/onchain/simple/networks/${SOLANA_NETWORK_ID}/token_price/${encodedChunk}`;

    const { payload } = await cgFetch(
      path,
      {
        include_market_cap: "true",
        include_24hr_vol: "true",
        include_total_reserve_in_usd: "true",
      },
      SimpleTokenPriceResponseSchema,
      options.timeoutMs
    );

    const attrs = payload.data.attributes;
    for (const addr of chunk) {
      result[addr] = {
        priceUsd: lookupRecordNumber(attrs.token_prices, addr),
        fdvUsd: lookupRecordNumber(attrs.fdv_usd, addr),
        marketCapUsd: lookupRecordNumber(attrs.market_cap_usd, addr),
        totalReserveInUsd: lookupRecordNumber(attrs.total_reserve_in_usd, addr),
      };
    }
  }

  return result;
}

const WSOL_CACHE_TTL_MS = 60_000;

interface CachedWsolPrice {
  priceUsd: number;
  fetchedAtMs: number;
}

const globalForWsolCache = globalThis as typeof globalThis & {
  __tailproofWsolPriceCache?: CachedWsolPrice | null;
};

/**
 * Returns cached Wrapped SOL USD spot price for up to 60 seconds to save
 * CoinGecko Analyst API quota across concurrent token audits.
 * Never caches null or upstream errors (fail-closed).
 */
export async function fetchCachedWsolPriceUsd(
  timeoutMs?: number
): Promise<number | null> {
  const nowMs = Date.now();
  const cached = globalForWsolCache.__tailproofWsolPriceCache;
  if (
    cached &&
    Number.isFinite(cached.priceUsd) &&
    cached.priceUsd > 0 &&
    nowMs - cached.fetchedAtMs < WSOL_CACHE_TTL_MS
  ) {
    return cached.priceUsd;
  }

  const res = await fetchSolanaTokenWithPools(WRAPPED_SOL_ADDRESS, {
    timeoutMs,
  });
  const priceUsd =
    res.evidence.priceUsd.status === "OK" ? res.evidence.priceUsd.value : null;

  if (priceUsd !== null && Number.isFinite(priceUsd) && priceUsd > 0) {
    globalForWsolCache.__tailproofWsolPriceCache = {
      priceUsd,
      fetchedAtMs: Date.now(),
    };
  }

  return priceUsd;
}
