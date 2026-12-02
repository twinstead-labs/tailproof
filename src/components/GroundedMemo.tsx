"use client";

import {
  AlertTriangle,
  Bot,
  Link2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { ReactNode } from "react";
import type { CitationReport } from "@/lib/agent/citation-guard";
import type { MemoMode } from "@/lib/agent/tailproof-agent";
import type { EvidenceField } from "@/lib/types/evidence";

interface GroundedMemoProps {
  memo: string;
  isStreaming: boolean;
  memoMode: MemoMode | null;
  model: string | null;
  llmFallbackReason?: string;
  citationReport: CitationReport | null;
  evidenceMap: Record<string, EvidenceField<unknown>>;
  onSelectEvidence: (field: EvidenceField<unknown>) => void;
}

const SHORT_ID_LABELS: Record<string, string> = {
  "cg.token.price_usd": "CG · Price",
  "cg.token.fdv_usd": "CG · FDV",
  "cg.token.market_cap_usd": "CG · MCap",
  "cg.token.total_reserve_in_usd": "CG · Liquidity",
  "cg.token.primary_pool_address": "CG · Pool",
  "cg.token.primary_pool_liquidity_usd": "CG · Pool Liq",
  "cg.token_info.name": "CG · Name",
  "cg.token_info.symbol": "CG · Symbol",
  "cg.token_info.gt_score": "CG · GT Score",
  "cg.token_info.holders": "CG · Holders",
  "cg.top_holders.top1_pct": "CG · Top 1%",
  "cg.top_holders.top10_pct": "CG · Top 10%",
  "cg.ohlcv.candle_count": "CG · Candles",
  "cg.ohlcv.period_price_change_pct": "CG · 24h Chg",
  "cg.trades.recent_buy_count": "CG · Buys",
  "cg.trades.recent_sell_count": "CG · Sells",
  "cg.trades.buy_volume_usd": "CG · Buy Vol",
  "cg.trades.sell_volume_usd": "CG · Sell Vol",
  "rpc.mint.token_program": "RPC · Program",
  "rpc.mint.decimals": "RPC · Decimals",
  "rpc.mint.supply_raw": "RPC · Supply",
  "rpc.mint.mint_authority": "RPC · MintAuth",
  "rpc.mint.freeze_authority": "RPC · FreezeAuth",
  "rpc.token2022.permanent_delegate": "RPC · PermDelegate",
  "rpc.token2022.transfer_fee_config": "RPC · TransferFee",
  "rpc.token2022.transfer_hook": "RPC · TransferHook",
  "rpc.token2022.detected_extensions": "RPC · Extensions",
  "jup.computed.return_sol": "JUP · Return",
  "jup.computed.round_trip_loss_pct": "JUP · RT Loss",
  "jup.computed.sell_route_blocked": "JUP · SellBlocked",
  "jup.computed.implied_buy_price_sol": "JUP · BuyPrice",
  "jup.computed.cg_buy_spread_pct": "JUP · CG Spread",
  "jup.leg1.out_amount": "JUP · Leg1 Out",
  "jup.leg1.price_impact_pct": "JUP · Leg1 Impact",
  "jup.leg1.route_count": "JUP · Leg1 Hops",
  "jup.leg2.out_amount": "JUP · Leg2 Out",
  "jup.leg2.price_impact_pct": "JUP · Leg2 Impact",
  "jup.leg2.route_count": "JUP · Leg2 Hops",
  "tp.computed.liquidity_to_fdv_pct": "TP · Liq/FDV",
  "tp.computed.effective_top10_pct": "TP · Top 10%",
};

function getPillLabel(id: string): string {
  if (SHORT_ID_LABELS[id]) {
    return SHORT_ID_LABELS[id];
  }
  const parts = id.split(".");
  const prefix = parts[0]?.toUpperCase() ?? "EV";
  const tail = parts[parts.length - 1] ?? id;
  return `${prefix} · ${tail}`;
}

function renderInlineTokens(
  text: string,
  evidenceMap: Record<string, EvidenceField<unknown>>,
  onSelectEvidence: (field: EvidenceField<unknown>) => void,
  keyPrefix: string
): ReactNode[] {
  const tokenRegex = /(\[\[[^\[\]]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;

  for (const match of text.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }

    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith("[[") && token.endsWith("]]")) {
      const id = token.slice(2, -2).trim();
      const field = Object.prototype.hasOwnProperty.call(evidenceMap, id)
        ? evidenceMap[id]
        : undefined;

      if (field && field.status === "OK") {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onSelectEvidence(field)}
            title={`Inspect provenance: ${field.id}`}
            className="mx-0.5 inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 align-baseline font-mono text-[11px] font-medium text-emerald-300 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20"
          >
            <Link2 className="h-2.5 w-2.5 shrink-0" />
            <span>{getPillLabel(id)}</span>
          </button>
        );
      } else {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => {
              if (field) onSelectEvidence(field);
            }}
            disabled={!field}
            title={
              field
                ? `Evidence ${id} is ${field.status}`
                : `Unverified citation ID: ${id}`
            }
            className="mx-0.5 inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 align-baseline font-mono text-[11px] font-medium text-rose-300"
          >
            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
            <span>[UNVERIFIED: {id}]</span>
          </button>
        );
      }
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {renderInlineTokens(
            token.slice(2, -2),
            evidenceMap,
            onSelectEvidence,
            `${key}-b`
          )}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-amber-200/90"
        >
          {token.slice(1, -1)}
        </code>
      );
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function GroundedMemo({
  memo,
  isStreaming,
  memoMode,
  model,
  llmFallbackReason,
  citationReport,
  evidenceMap,
  onSelectEvidence,
}: GroundedMemoProps) {
  const lines = memo.split(/\r?\n/);

  const blocks: ReactNode[] = [];
  let listItems: string[] = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const current = listItems;
    listItems = [];
    const k = `list-${blockKey++}`;
    blocks.push(
      <ul key={k} className="space-y-2 pl-4 text-sm leading-relaxed text-zinc-300">
        {current.map((item, idx) => (
          <li key={`${k}-${idx}`} className="list-disc marker:text-emerald-500/70">
            {renderInlineTokens(item, evidenceMap, onSelectEvidence, `${k}-${idx}`)}
          </li>
        ))}
      </ul>
    );
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    if (trimmed.startsWith("### ")) {
      flushList();
      blocks.push(
        <h3
          key={`h3-${blockKey++}`}
          className="border-b border-zinc-800/80 pb-1.5 pt-2 text-xs font-semibold uppercase tracking-wider text-emerald-300 first:pt-0"
        >
          {trimmed.slice(4)}
        </h3>
      );
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushList();
      blocks.push(
        <h3
          key={`h2-${blockKey++}`}
          className="border-b border-zinc-800/80 pb-1.5 pt-2 text-xs font-semibold uppercase tracking-wider text-emerald-300 first:pt-0"
        >
          {trimmed.slice(3)}
        </h3>
      );
      continue;
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      listItems.push(trimmed.slice(2));
      continue;
    }

    flushList();
    const pKey = `p-${blockKey++}`;
    blocks.push(
      <p key={pKey} className="text-sm leading-relaxed text-zinc-300">
        {renderInlineTokens(trimmed, evidenceMap, onSelectEvidence, pKey)}
      </p>
    );
  }
  flushList();

  return (
    <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            Grounded AI Risk Memo
          </h2>

          {isStreaming ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
              <Sparkles className="h-3 w-3 animate-pulse" />
              <span>Streaming Live...</span>
            </span>
          ) : memoMode === "gemini_grounded" ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
              <Sparkles className="h-3 w-3" />
              <span>Gemini Grounded · {model ?? "gemini"}</span>
            </span>
          ) : memoMode === "deterministic_fallback" ? (
            <span
              title={llmFallbackReason ? `Fallback reason: ${llmFallbackReason}` : undefined}
              className="inline-flex items-center gap-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300"
            >
              <span>Deterministic Fallback</span>
              {llmFallbackReason ? (
                <span className="text-[10px] opacity-80">
                  ({llmFallbackReason})
                </span>
              ) : null}
            </span>
          ) : null}
        </div>

        {/* Citation Guard Badge */}
        {citationReport ? (
          citationReport.isFullyGrounded ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {citationReport.groundedCount}/{citationReport.groundedCount}{" "}
                Citations Verified · 0 Hallucinations
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>
                {citationReport.groundedCount} Verified ·{" "}
                {citationReport.invalidIds.length} Unverified
              </span>
            </span>
          )
        ) : null}
      </div>

      {/* Memo Content */}
      <div className="space-y-3 px-5 py-4">
        {memo.trim().length === 0 ? (
          <div className="flex items-center gap-2 py-6 font-mono text-xs text-zinc-500">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            <span>
              Waiting for deterministic audit lock before synthesizing grounded
              memo...
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {blocks}
            {isStreaming ? (
              <span className="inline-block h-4 w-2 animate-pulse bg-emerald-400 align-middle" />
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
