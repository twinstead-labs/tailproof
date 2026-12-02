import "server-only";

import { z } from "zod";
import {
  type EvidenceField,
  errorEvidence,
  okEvidence,
  parseFiniteNumber,
  parseNonEmptyString,
  unavailableEvidence,
} from "@/lib/types/evidence";

export const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
export const DEFAULT_SOLANA_RPC_TIMEOUT_MS = 1800;
export const SOLANA_RPC_RETRY_BACKOFF_MS = 250;
export const SPL_TOKEN_PROGRAM_ID =
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID =
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const SOLANA_BASE58_ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const SOLANA_RPC_ENDPOINT_LABEL = "RPC:getAccountInfo(jsonParsed)";

export type SolanaTokenProgram = "SPL_TOKEN" | "TOKEN_2022" | "UNKNOWN";

export type SolanaRpcErrorCode =
  | "INVALID_ADDRESS"
  | "TIMEOUT"
  | "RATE_LIMITED"
  | "RPC_ERROR"
  | "NOT_FOUND"
  | "NOT_A_MINT";

export interface PermanentDelegateInfo {
  active: boolean;
  delegate: string | null;
}

export interface TransferFeeConfigInfo {
  active: boolean;
  feeBasisPoints: number | null;
  olderFeeBasisPoints: number | null;
  transferFeeConfigAuthority: string | null;
  withdrawWithheldAuthority: string | null;
}

export interface TransferHookInfo {
  active: boolean;
  programId: string | null;
  authority: string | null;
}

export interface Token2022ExtensionsEvidence {
  permanentDelegate: EvidenceField<PermanentDelegateInfo>;
  transferFeeConfig: EvidenceField<TransferFeeConfigInfo>;
  transferHook: EvidenceField<TransferHookInfo>;
  detectedExtensions: EvidenceField<string[]>;
}

export interface SolanaMintOnchainEvidence {
  tokenProgram: EvidenceField<SolanaTokenProgram>;
  decimals: EvidenceField<number>;
  supplyRaw: EvidenceField<string>;
  mintAuthority: EvidenceField<string>;
  freezeAuthority: EvidenceField<string>;
}

export interface SolanaMintOnchainResult {
  ok: boolean;
  mintAddress: string;
  fetchedAt: string;
  endpoint: string;
  slot: number | null;
  evidence: SolanaMintOnchainEvidence;
  token2022Extensions: Token2022ExtensionsEvidence | null;
  error?: {
    code: SolanaRpcErrorCode;
    message: string;
  };
}

// --- Zod schemas for Solana getAccountInfo(jsonParsed) ---

const ExtensionItemSchema = z
  .object({
    extension: z.string(),
    state: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const MintParsedInfoSchema = z
  .object({
    decimals: z.number().optional(),
    supply: z.string().optional(),
    isInitialized: z.boolean().optional(),
    mintAuthority: z.string().nullable().optional(),
    freezeAuthority: z.string().nullable().optional(),
    extensions: z.array(ExtensionItemSchema).optional(),
  })
  .passthrough();

const GetAccountInfoResponseSchema = z
  .object({
    jsonrpc: z.string().optional(),
    id: z.union([z.number(), z.string()]).optional(),
    error: z
      .object({
        code: z.number().optional(),
        message: z.string().optional(),
      })
      .passthrough()
      .optional(),
    result: z
      .object({
        context: z
          .object({
            slot: z.number().optional(),
          })
          .passthrough()
          .optional(),
        value: z
          .object({
            owner: z.string().optional(),
            data: z.unknown().optional(),
          })
          .passthrough()
          .nullable(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const ParsedAccountDataSchema = z
  .object({
    program: z.string().optional(),
    parsed: z
      .object({
        type: z.string().optional(),
        info: MintParsedInfoSchema.optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

// --- Helpers ---

function buildFailClosedMintEvidence(
  fetchedAt: string,
  errorMessage: string,
  mode: "ERROR" | "UNAVAILABLE"
): SolanaMintOnchainEvidence {
  const build =
    mode === "ERROR"
      ? <T,>(id: string, label: string, rawPath: string) =>
          errorEvidence<T>({
            id,
            label,
            source: "SOLANA_RPC",
            endpoint: SOLANA_RPC_ENDPOINT_LABEL,
            rawPath,
            fetchedAt,
            error: errorMessage,
          })
      : <T,>(id: string, label: string, rawPath: string) =>
          unavailableEvidence<T>({
            id,
            label,
            source: "SOLANA_RPC",
            endpoint: SOLANA_RPC_ENDPOINT_LABEL,
            rawPath,
            fetchedAt,
            error: errorMessage,
          });

  return {
    tokenProgram: build<SolanaTokenProgram>(
      "rpc.mint.token_program",
      "Solana Token Program",
      "result.value.owner"
    ),
    decimals: build<number>(
      "rpc.mint.decimals",
      "Mint Decimals",
      "result.value.data.parsed.info.decimals"
    ),
    supplyRaw: build<string>(
      "rpc.mint.supply_raw",
      "Mint Raw Supply",
      "result.value.data.parsed.info.supply"
    ),
    mintAuthority: build<string>(
      "rpc.mint.mint_authority",
      "On-Chain Mint Authority",
      "result.value.data.parsed.info.mintAuthority"
    ),
    freezeAuthority: build<string>(
      "rpc.mint.freeze_authority",
      "On-Chain Freeze Authority",
      "result.value.data.parsed.info.freezeAuthority"
    ),
  };
}

function parseAuthorityField(
  id: string,
  label: string,
  rawPath: string,
  fetchedAt: string,
  hasKey: boolean,
  rawValue: string | null | undefined
): EvidenceField<string> {
  if (!hasKey || rawValue === undefined) {
    return unavailableEvidence({
      id,
      label,
      source: "SOLANA_RPC",
      endpoint: SOLANA_RPC_ENDPOINT_LABEL,
      rawPath,
      fetchedAt,
    });
  }
  if (rawValue === null) {
    return okEvidence({
      id,
      label,
      value: "REVOKED",
      source: "SOLANA_RPC",
      endpoint: SOLANA_RPC_ENDPOINT_LABEL,
      rawPath,
      fetchedAt,
    });
  }
  const pubkey = parseNonEmptyString(rawValue);
  if (pubkey !== null) {
    return okEvidence({
      id,
      label,
      value: pubkey,
      source: "SOLANA_RPC",
      endpoint: SOLANA_RPC_ENDPOINT_LABEL,
      rawPath,
      fetchedAt,
    });
  }
  return unavailableEvidence({
    id,
    label,
    source: "SOLANA_RPC",
    endpoint: SOLANA_RPC_ENDPOINT_LABEL,
    rawPath,
    fetchedAt,
  });
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function parseToken2022Extensions(
  extensions: Array<{ extension: string; state?: Record<string, unknown> }>,
  fetchedAt: string
): Token2022ExtensionsEvidence {
  const source = "SOLANA_RPC" as const;
  const endpoint = SOLANA_RPC_ENDPOINT_LABEL;

  const detectedNames = extensions.map((ext) => ext.extension);

  const permIdx = extensions.findIndex(
    (ext) => ext.extension === "permanentDelegate"
  );
  const permDelegate =
    permIdx >= 0
      ? parseNonEmptyString(extensions[permIdx]?.state?.delegate)
      : null;

  const feeIdx = extensions.findIndex(
    (ext) => ext.extension === "transferFeeConfig"
  );
  const feeState = feeIdx >= 0 ? extensions[feeIdx]?.state : undefined;
  const newerFeeObj = asRecord(feeState?.newerTransferFee);
  const olderFeeObj = asRecord(feeState?.olderTransferFee);
  const newerBps = parseFiniteNumber(newerFeeObj?.transferFeeBasisPoints);
  const olderBps = parseFiniteNumber(olderFeeObj?.transferFeeBasisPoints);
  const effectiveBps = newerBps ?? olderBps;
  const feeConfigAuthority = parseNonEmptyString(
    feeState?.transferFeeConfigAuthority
  );
  const withdrawAuthority = parseNonEmptyString(
    feeState?.withdrawWithheldAuthority
  );
  const feeActive =
    feeIdx >= 0 &&
    ((effectiveBps !== null && effectiveBps > 0) ||
      feeConfigAuthority !== null);

  const hookIdx = extensions.findIndex(
    (ext) => ext.extension === "transferHook"
  );
  const hookState = hookIdx >= 0 ? extensions[hookIdx]?.state : undefined;
  const hookProgramId = parseNonEmptyString(hookState?.programId);
  const hookAuthority = parseNonEmptyString(hookState?.authority);

  return {
    detectedExtensions: okEvidence({
      id: "rpc.token2022.detected_extensions",
      label: "Token-2022 Detected Extensions",
      value: detectedNames,
      source,
      endpoint,
      rawPath: "result.value.data.parsed.info.extensions",
      fetchedAt,
    }),
    permanentDelegate: okEvidence({
      id: "rpc.token2022.permanent_delegate",
      label: "Token-2022 Permanent Delegate",
      value: {
        active: permDelegate !== null,
        delegate: permDelegate,
      },
      source,
      endpoint,
      rawPath:
        permIdx >= 0
          ? `result.value.data.parsed.info.extensions[${permIdx}].state.delegate`
          : "result.value.data.parsed.info.extensions",
      fetchedAt,
    }),
    transferFeeConfig: okEvidence({
      id: "rpc.token2022.transfer_fee_config",
      label: "Token-2022 Transfer Fee Config",
      value: {
        active: feeActive,
        feeBasisPoints: effectiveBps,
        olderFeeBasisPoints: olderBps,
        transferFeeConfigAuthority: feeConfigAuthority,
        withdrawWithheldAuthority: withdrawAuthority,
      },
      source,
      endpoint,
      rawPath:
        feeIdx >= 0
          ? `result.value.data.parsed.info.extensions[${feeIdx}].state`
          : "result.value.data.parsed.info.extensions",
      fetchedAt,
    }),
    transferHook: okEvidence({
      id: "rpc.token2022.transfer_hook",
      label: "Token-2022 Transfer Hook",
      value: {
        active: hookProgramId !== null,
        programId: hookProgramId,
        authority: hookAuthority,
      },
      source,
      endpoint,
      rawPath:
        hookIdx >= 0
          ? `result.value.data.parsed.info.extensions[${hookIdx}].state.programId`
          : "result.value.data.parsed.info.extensions",
      fetchedAt,
    }),
  };
}

// --- Public Client Method ---

/**
 * Fetches on-chain Solana mint account state and Token-2022 extensions
 * using EXACTLY ONE `getAccountInfo(jsonParsed)` RPC call.
 */
export async function fetchSolanaMintOnchain(
  mintAddress: string,
  options: { timeoutMs?: number } = {}
): Promise<SolanaMintOnchainResult> {
  const fetchedAt = new Date().toISOString();
  const trimmedMint = mintAddress.trim();

  if (!SOLANA_BASE58_ADDRESS_PATTERN.test(trimmedMint)) {
    const msg =
      "Invalid Solana mint address format. Expected Base58 string (32-44 chars).";
    return {
      ok: false,
      mintAddress: trimmedMint,
      fetchedAt,
      endpoint: SOLANA_RPC_ENDPOINT_LABEL,
      slot: null,
      evidence: buildFailClosedMintEvidence(fetchedAt, msg, "ERROR"),
      token2022Extensions: null,
      error: {
        code: "INVALID_ADDRESS",
        message: msg,
      },
    };
  }

  const rpcUrl = process.env.SOLANA_RPC_URL?.trim() || DEFAULT_SOLANA_RPC_URL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_SOLANA_RPC_TIMEOUT_MS;
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getAccountInfo",
          params: [
            trimmedMint,
            { encoding: "jsonParsed", commitment: "confirmed" },
          ],
        }),
        cache: "no-store",
        signal: controller.signal,
      });

      const responseTime = new Date().toISOString();

      if (response.status >= 500 && attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, SOLANA_RPC_RETRY_BACKOFF_MS)
        );
        continue;
      }

      if (response.status === 429) {
        const msg = "Solana RPC rate limit exceeded (HTTP 429).";
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot: null,
          evidence: buildFailClosedMintEvidence(responseTime, msg, "ERROR"),
          token2022Extensions: null,
          error: { code: "RATE_LIMITED", message: msg },
        };
      }

      if (!response.ok) {
        const msg = `Solana RPC returned HTTP ${response.status}.`;
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot: null,
          evidence: buildFailClosedMintEvidence(responseTime, msg, "ERROR"),
          token2022Extensions: null,
          error: { code: "RPC_ERROR", message: msg },
        };
      }

      let rawJson: unknown;
      try {
        rawJson = await response.json();
      } catch {
        const msg = "Solana RPC returned invalid JSON.";
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot: null,
          evidence: buildFailClosedMintEvidence(responseTime, msg, "ERROR"),
          token2022Extensions: null,
          error: { code: "RPC_ERROR", message: msg },
        };
      }

      const parsedRpc = GetAccountInfoResponseSchema.safeParse(rawJson);
      if (!parsedRpc.success) {
        const msg = "Solana RPC response schema mismatch.";
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot: null,
          evidence: buildFailClosedMintEvidence(responseTime, msg, "ERROR"),
          token2022Extensions: null,
          error: { code: "RPC_ERROR", message: msg },
        };
      }

      if (parsedRpc.data.error) {
        const msg =
          parsedRpc.data.error.message ??
          `Solana RPC returned error code ${parsedRpc.data.error.code ?? "unknown"}.`;
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot: null,
          evidence: buildFailClosedMintEvidence(responseTime, msg, "ERROR"),
          token2022Extensions: null,
          error: { code: "RPC_ERROR", message: msg },
        };
      }

      const slot = parseFiniteNumber(parsedRpc.data.result?.context?.slot);
      const accountValue = parsedRpc.data.result?.value;

      if (accountValue === null || accountValue === undefined) {
        const msg = "Mint account not found on Solana.";
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot,
          evidence: buildFailClosedMintEvidence(
            responseTime,
            msg,
            "UNAVAILABLE"
          ),
          token2022Extensions: null,
          error: { code: "NOT_FOUND", message: msg },
        };
      }

      const owner = parseNonEmptyString(accountValue.owner);
      const tokenProgram: SolanaTokenProgram =
        owner === SPL_TOKEN_PROGRAM_ID
          ? "SPL_TOKEN"
          : owner === TOKEN_2022_PROGRAM_ID
            ? "TOKEN_2022"
            : "UNKNOWN";

      const parsedData = ParsedAccountDataSchema.safeParse(accountValue.data);
      const parsedType = parsedData.success
        ? parsedData.data.parsed?.type
        : undefined;
      const mintInfo = parsedData.success
        ? parsedData.data.parsed?.info
        : undefined;

      if (parsedType !== "mint" || !mintInfo) {
        const msg = `Account exists (owner: ${owner ?? "unknown"}) but is not a parsed SPL/Token-2022 mint.`;
        const failEvidence = buildFailClosedMintEvidence(
          responseTime,
          msg,
          "UNAVAILABLE"
        );
        if (owner !== null) {
          failEvidence.tokenProgram = okEvidence({
            id: "rpc.mint.token_program",
            label: "Solana Token Program",
            value: tokenProgram,
            source: "SOLANA_RPC",
            endpoint: SOLANA_RPC_ENDPOINT_LABEL,
            rawPath: "result.value.owner",
            fetchedAt: responseTime,
          });
        }
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: responseTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot,
          evidence: failEvidence,
          token2022Extensions: null,
          error: { code: "NOT_A_MINT", message: msg },
        };
      }

      const decimalsVal = parseFiniteNumber(mintInfo.decimals);
      const supplyRawVal = parseNonEmptyString(mintInfo.supply);

      const hasMintAuthKey = Object.prototype.hasOwnProperty.call(
        mintInfo,
        "mintAuthority"
      );
      const hasFreezeAuthKey = Object.prototype.hasOwnProperty.call(
        mintInfo,
        "freezeAuthority"
      );

      const evidence: SolanaMintOnchainEvidence = {
        tokenProgram:
          owner !== null
            ? okEvidence({
                id: "rpc.mint.token_program",
                label: "Solana Token Program",
                value: tokenProgram,
                source: "SOLANA_RPC",
                endpoint: SOLANA_RPC_ENDPOINT_LABEL,
                rawPath: "result.value.owner",
                fetchedAt: responseTime,
              })
            : unavailableEvidence({
                id: "rpc.mint.token_program",
                label: "Solana Token Program",
                source: "SOLANA_RPC",
                endpoint: SOLANA_RPC_ENDPOINT_LABEL,
                rawPath: "result.value.owner",
                fetchedAt: responseTime,
              }),
        decimals:
          decimalsVal !== null
            ? okEvidence({
                id: "rpc.mint.decimals",
                label: "Mint Decimals",
                value: decimalsVal,
                source: "SOLANA_RPC",
                endpoint: SOLANA_RPC_ENDPOINT_LABEL,
                rawPath: "result.value.data.parsed.info.decimals",
                fetchedAt: responseTime,
              })
            : unavailableEvidence({
                id: "rpc.mint.decimals",
                label: "Mint Decimals",
                source: "SOLANA_RPC",
                endpoint: SOLANA_RPC_ENDPOINT_LABEL,
                rawPath: "result.value.data.parsed.info.decimals",
                fetchedAt: responseTime,
              }),
        supplyRaw:
          supplyRawVal !== null
            ? okEvidence({
                id: "rpc.mint.supply_raw",
                label: "Mint Raw Supply",
                value: supplyRawVal,
                source: "SOLANA_RPC",
                endpoint: SOLANA_RPC_ENDPOINT_LABEL,
                rawPath: "result.value.data.parsed.info.supply",
                fetchedAt: responseTime,
              })
            : unavailableEvidence({
                id: "rpc.mint.supply_raw",
                label: "Mint Raw Supply",
                source: "SOLANA_RPC",
                endpoint: SOLANA_RPC_ENDPOINT_LABEL,
                rawPath: "result.value.data.parsed.info.supply",
                fetchedAt: responseTime,
              }),
        mintAuthority: parseAuthorityField(
          "rpc.mint.mint_authority",
          "On-Chain Mint Authority",
          "result.value.data.parsed.info.mintAuthority",
          responseTime,
          hasMintAuthKey,
          mintInfo.mintAuthority
        ),
        freezeAuthority: parseAuthorityField(
          "rpc.mint.freeze_authority",
          "On-Chain Freeze Authority",
          "result.value.data.parsed.info.freezeAuthority",
          responseTime,
          hasFreezeAuthKey,
          mintInfo.freezeAuthority
        ),
      };

      const token2022Extensions =
        tokenProgram === "TOKEN_2022"
          ? parseToken2022Extensions(mintInfo.extensions ?? [], responseTime)
          : null;

      return {
        ok: true,
        mintAddress: trimmedMint,
        fetchedAt: responseTime,
        endpoint: SOLANA_RPC_ENDPOINT_LABEL,
        slot,
        evidence,
        token2022Extensions,
      };
    } catch (err: unknown) {
      if (attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, SOLANA_RPC_RETRY_BACKOFF_MS)
        );
        continue;
      }

      const errTime = new Date().toISOString();
      if (err instanceof Error && err.name === "AbortError") {
        const msg = `Solana RPC request timed out after ${timeoutMs}ms.`;
        return {
          ok: false,
          mintAddress: trimmedMint,
          fetchedAt: errTime,
          endpoint: SOLANA_RPC_ENDPOINT_LABEL,
          slot: null,
          evidence: buildFailClosedMintEvidence(errTime, msg, "ERROR"),
          token2022Extensions: null,
          error: { code: "TIMEOUT", message: msg },
        };
      }

      const msg =
        err instanceof Error ? err.message : "Unknown Solana RPC fetch failure.";
      return {
        ok: false,
        mintAddress: trimmedMint,
        fetchedAt: errTime,
        endpoint: SOLANA_RPC_ENDPOINT_LABEL,
        slot: null,
        evidence: buildFailClosedMintEvidence(errTime, msg, "ERROR"),
        token2022Extensions: null,
        error: { code: "RPC_ERROR", message: msg },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const fallbackTime = new Date().toISOString();
  const fallbackMsg = "Solana RPC request failed after retry.";
  return {
    ok: false,
    mintAddress: trimmedMint,
    fetchedAt: fallbackTime,
    endpoint: SOLANA_RPC_ENDPOINT_LABEL,
    slot: null,
    evidence: buildFailClosedMintEvidence(fallbackTime, fallbackMsg, "ERROR"),
    token2022Extensions: null,
    error: { code: "RPC_ERROR", message: fallbackMsg },
  };
}
