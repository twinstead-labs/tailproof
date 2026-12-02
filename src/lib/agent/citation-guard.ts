import type { TokenAuditPacket } from "@/lib/engine/risk-engine";
import type { DataSource, EvidenceField } from "@/lib/types/evidence";

export interface ResolvedCitation {
  id: string;
  label: string;
  value: unknown;
  source: DataSource;
  endpoint: string;
  fetchedAt: string;
}

export interface CitationReport {
  citedIds: string[];
  invalidIds: string[];
  groundedCount: number;
  isFullyGrounded: boolean;
  resolvedCitations: Record<string, ResolvedCitation>;
}

const CITATION_TAG_REGEX = /\[\[([^\[\]]+)\]\]/g;

/**
 * Verifies every `[[evidence_id]]` citation in an LLM-generated or fallback
 * Markdown memo against the deterministic `evidenceMap` registry.
 * Any ID missing from `evidenceMap` or whose field status !== "OK" is flagged
 * in `invalidIds` (fail-closed anti-hallucination guard).
 */
export function verifyMemoCitations(
  memoMarkdown: string,
  evidenceMap: Record<string, EvidenceField<unknown>>
): CitationReport {
  const citedSet = new Set<string>();
  const invalidSet = new Set<string>();
  const resolvedCitations: Record<string, ResolvedCitation> = {};

  for (const match of memoMarkdown.matchAll(CITATION_TAG_REGEX)) {
    const rawId = match[1]?.trim() ?? "";
    if (!rawId) {
      continue;
    }

    const field = Object.prototype.hasOwnProperty.call(evidenceMap, rawId)
      ? evidenceMap[rawId]
      : undefined;

    if (!field || field.status !== "OK") {
      invalidSet.add(rawId);
      continue;
    }

    citedSet.add(rawId);
    if (!Object.prototype.hasOwnProperty.call(resolvedCitations, rawId)) {
      resolvedCitations[rawId] = {
        id: field.id,
        label: field.label,
        value: field.value,
        source: field.source,
        endpoint: field.endpoint,
        fetchedAt: field.fetchedAt,
      };
    }
  }

  const citedIds = Array.from(citedSet);
  const invalidIds = Array.from(invalidSet);

  return {
    citedIds,
    invalidIds,
    groundedCount: citedIds.length,
    isFullyGrounded: citedIds.length > 0 && invalidIds.length === 0,
    resolvedCitations,
  };
}

function getOkField(
  evidenceMap: Record<string, EvidenceField<unknown>>,
  id: string
): EvidenceField<unknown> | null {
  const field = Object.prototype.hasOwnProperty.call(evidenceMap, id)
    ? evidenceMap[id]
    : undefined;
  return field && field.status === "OK" && field.value !== null ? field : null;
}

function formatNumber(val: unknown, decimals = 2): string {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return "unavailable";
  }
  return val.toLocaleString("en-US", { maximumFractionDigits: decimals });
}

function formatUsd(val: unknown): string {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return "unavailable";
  }
  return val < 0.01
    ? `$${val.toPrecision(4)}`
    : `$${val.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function summarizeMissingByPillar(missingIds: string[]): string {
  if (missingIds.length === 0) {
    return "All audited evidence fields returned valid data.";
  }

  let cgCount = 0;
  let rpcCount = 0;
  let jupCount = 0;
  let computedCount = 0;

  for (const id of missingIds) {
    if (id.startsWith("cg.")) {
      cgCount += 1;
    } else if (id.startsWith("rpc.")) {
      rpcCount += 1;
    } else if (id.startsWith("jup.")) {
      jupCount += 1;
    } else {
      computedCount += 1;
    }
  }

  const parts: string[] = [];
  if (cgCount > 0) parts.push(`CoinGecko (${cgCount})`);
  if (rpcCount > 0) parts.push(`Solana RPC (${rpcCount})`);
  if (jupCount > 0) parts.push(`Jupiter Execution Guard (${jupCount})`);
  if (computedCount > 0) parts.push(`Computed Ratios (${computedCount})`);

  return `${missingIds.length} field(s) unavailable across ${parts.join(", ")}.`;
}

/**
 * Deterministic, fail-closed Markdown memo builder used when GEMINI_API_KEY
 * is absent or the LLM stream errors/times out. Every cited `[[evidence_id]]`
 * strictly corresponds to an `status === "OK"` field in `packet.evidenceMap`.
 */
export function buildDeterministicFallbackMemo(
  packet: TokenAuditPacket
): string {
  const { evidenceMap } = packet;

  const symbolField = getOkField(evidenceMap, "cg.token_info.symbol");
  const nameField = getOkField(evidenceMap, "cg.token_info.name");
  const priceField = getOkField(evidenceMap, "cg.token.price_usd");
  const fdvField = getOkField(evidenceMap, "cg.token.fdv_usd");
  const totalReserveField = getOkField(
    evidenceMap,
    "cg.token.total_reserve_in_usd"
  );
  const primaryLiqField = getOkField(
    evidenceMap,
    "cg.token.primary_pool_liquidity_usd"
  );
  const liqToFdvField = getOkField(
    evidenceMap,
    "tp.computed.liquidity_to_fdv_pct"
  );
  const top10Field = getOkField(evidenceMap, "tp.computed.effective_top10_pct");
  const gtScoreField = getOkField(evidenceMap, "cg.token_info.gt_score");

  const tokenLabel =
    symbolField && nameField
      ? `${String(nameField.value)} (${String(symbolField.value)}) [[${symbolField.id}]]`
      : symbolField
        ? `${String(symbolField.value)} [[${symbolField.id}]]`
        : `\`${packet.tokenAddress}\``;

  const scorePhrase =
    packet.riskScore === null
      ? "a computed risk score that is **UNAVAILABLE**"
      : `a computed risk score of **${packet.riskScore}/100**`;

  // 1. Verdict Summary
  const summaryParts: string[] = [
    `TailProof evaluated ${tokenLabel} and issued a deterministic **${packet.verdict}** verdict with ${scorePhrase}.`,
  ];

  if (priceField || fdvField || totalReserveField || primaryLiqField || liqToFdvField) {
    const marketBits: string[] = [];
    if (priceField) {
      marketBits.push(
        `spot price ${formatUsd(priceField.value)} [[${priceField.id}]]`
      );
    }
    if (fdvField) {
      marketBits.push(`FDV ${formatUsd(fdvField.value)} [[${fdvField.id}]]`);
    }
    if (totalReserveField) {
      marketBits.push(
        `total pool liquidity ${formatUsd(totalReserveField.value)} [[${totalReserveField.id}]]`
      );
    } else if (primaryLiqField) {
      marketBits.push(
        `primary pool liquidity ${formatUsd(primaryLiqField.value)} [[${primaryLiqField.id}]]`
      );
    }
    if (liqToFdvField) {
      marketBits.push(
        `liquidity-to-FDV ratio ${formatNumber(liqToFdvField.value)}% [[${liqToFdvField.id}]]`
      );
    }
    summaryParts.push(`Observed market metrics: ${marketBits.join(", ")}.`);
  }

  if (packet.verdict === "INSUFFICIENT_DATA") {
    summaryParts.push(
      "Critical on-chain and market evidence pillars were unavailable, so TailProof failed closed."
    );
  }

  // 2. Key Risk Drivers
  const driverLines: string[] = [];
  if (packet.riskFlags.length === 0) {
    const okSignals: string[] = [];
    if (totalReserveField) {
      okSignals.push(
        `total pool reserve ${formatUsd(totalReserveField.value)} [[${totalReserveField.id}]]`
      );
    } else if (primaryLiqField) {
      okSignals.push(
        `primary pool liquidity ${formatUsd(primaryLiqField.value)} [[${primaryLiqField.id}]]`
      );
    }
    if (top10Field) {
      okSignals.push(
        `top-10 holder concentration ${formatNumber(top10Field.value)}% [[${top10Field.id}]]`
      );
    }
    if (gtScoreField) {
      okSignals.push(
        `GeckoTerminal score ${formatNumber(gtScoreField.value, 1)} [[${gtScoreField.id}]]`
      );
    }
    driverLines.push(
      okSignals.length > 0
        ? `- No deterministic risk flags triggered across ${okSignals.join(", ")}.`
        : "- No deterministic risk flags were triggered for the available evidence."
    );
  } else {
    for (const flag of packet.riskFlags) {
      const okCitations = flag.evidenceIds
        .filter((id) => getOkField(evidenceMap, id) !== null)
        .map((id) => `[[${id}]]`);
      const citationSuffix =
        okCitations.length > 0 ? ` (${okCitations.join(", ")})` : "";
      driverLines.push(
        `- **[${flag.severity}] ${flag.code}**: ${flag.detail}${citationSuffix}`
      );
    }
  }

  // 3. Execution & On-Chain Reality
  const executionBullets: string[] = [];

  const returnSolField = getOkField(evidenceMap, "jup.computed.return_sol");
  const lossPctField = getOkField(
    evidenceMap,
    "jup.computed.round_trip_loss_pct"
  );
  const sellBlockedField = getOkField(
    evidenceMap,
    "jup.computed.sell_route_blocked"
  );
  const spreadField = getOkField(evidenceMap, "jup.computed.cg_buy_spread_pct");

  if (returnSolField && lossPctField) {
    const spreadNote = spreadField
      ? `, with a CoinGecko vs Jupiter buy spread of ${formatNumber(spreadField.value)}% [[${spreadField.id}]]`
      : "";
    executionBullets.push(
      `- **Jupiter Round-Trip**: Simulated swap returns ${formatNumber(returnSolField.value, 4)} SOL [[${returnSolField.id}]] (round-trip loss ${formatNumber(lossPctField.value)}% [[${lossPctField.id}]]${spreadNote}).`
    );
  } else if (sellBlockedField && sellBlockedField.value === true) {
    executionBullets.push(
      `- **Jupiter Round-Trip**: Sell route is blocked [[${sellBlockedField.id}]]; round-trip return is unavailable.`
    );
  } else {
    executionBullets.push(
      "- **Jupiter Round-Trip**: Round-trip execution metrics are currently unavailable."
    );
  }

  const programField = getOkField(evidenceMap, "rpc.mint.token_program");
  const mintAuthField = getOkField(evidenceMap, "rpc.mint.mint_authority");
  const freezeAuthField = getOkField(evidenceMap, "rpc.mint.freeze_authority");
  const permDelegateField = getOkField(
    evidenceMap,
    "rpc.token2022.permanent_delegate"
  );
  const transferFeeField = getOkField(
    evidenceMap,
    "rpc.token2022.transfer_fee_config"
  );
  const transferHookField = getOkField(
    evidenceMap,
    "rpc.token2022.transfer_hook"
  );

  if (programField || mintAuthField || freezeAuthField) {
    const onchainParts: string[] = [];
    if (programField) {
      onchainParts.push(
        `program \`${String(programField.value)}\` [[${programField.id}]]`
      );
    }
    if (mintAuthField) {
      onchainParts.push(
        `mint authority \`${String(mintAuthField.value)}\` [[${mintAuthField.id}]]`
      );
    }
    if (freezeAuthField) {
      onchainParts.push(
        `freeze authority \`${String(freezeAuthField.value)}\` [[${freezeAuthField.id}]]`
      );
    }
    if (permDelegateField) {
      const val = permDelegateField.value as { active?: boolean };
      onchainParts.push(
        `permanent delegate ${val.active ? "ACTIVE" : "inactive"} [[${permDelegateField.id}]]`
      );
    }
    if (transferFeeField) {
      const val = transferFeeField.value as { active?: boolean };
      onchainParts.push(
        `transfer fee ${val.active ? "ACTIVE" : "inactive"} [[${transferFeeField.id}]]`
      );
    }
    if (transferHookField) {
      const val = transferHookField.value as { active?: boolean };
      onchainParts.push(
        `transfer hook ${val.active ? "ACTIVE" : "inactive"} [[${transferHookField.id}]]`
      );
    }
    executionBullets.push(
      `- **On-Chain Solana Mint**: ${onchainParts.join("; ")}.`
    );
  } else {
    executionBullets.push(
      "- **On-Chain Solana Mint**: On-chain mint authority and program data are currently unavailable."
    );
  }

  // 4. Data Gaps & Fail-Closed Notice
  const gapSectionLines: string[] = [];
  if (packet.missingEvidenceIds.length > 0) {
    gapSectionLines.push(
      `- ${summarizeMissingByPillar(packet.missingEvidenceIds)} Missing metrics were treated fail-closed as \`UNAVAILABLE\` and never defaulted to zero.`
    );
  } else {
    gapSectionLines.push(
      "- All audited evidence fields across CoinGecko, Solana RPC, and Jupiter returned valid data."
    );
  }
  gapSectionLines.push(`- ${packet.disclaimer}`);

  return [
    "### Verdict Summary",
    summaryParts.join(" "),
    "",
    "### Key Risk Drivers",
    driverLines.join("\n"),
    "",
    "### Execution & On-Chain Reality",
    executionBullets.join("\n"),
    "",
    "### Data Gaps & Fail-Closed Notice",
    gapSectionLines.join("\n"),
  ].join("\n");
}
