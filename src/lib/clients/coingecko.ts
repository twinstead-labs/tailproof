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

const MegafilterResponseSchema = z
  .object({
    data: z.array(MegafilterPoolItemSchema),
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
