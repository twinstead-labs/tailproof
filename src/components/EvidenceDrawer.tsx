"use client";

import { AlertTriangle, CheckCircle2, Database, HelpCircle, X } from "lucide-react";
import { useEffect } from "react";
import { CopyButton } from "@/components/CopyButton";
import { formatPct, formatUsd, formatUtcTimestamp } from "@/lib/format";
import type { EvidenceField, EvidenceStatus } from "@/lib/types/evidence";

interface EvidenceDrawerProps {
  field: EvidenceField<unknown> | null;
  onClose: () => void;
}

const STATUS_STYLE: Record<EvidenceStatus, string> = {
  OK: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  UNAVAILABLE: "border-slate-600/50 bg-slate-800/80 text-slate-300",
  ERROR: "border-rose-500/40 bg-rose-500/15 text-rose-300",
};

function formatSummaryValue(field: EvidenceField<unknown>): string {
  if (field.status !== "OK" || field.value === null || field.value === undefined) {
    return "UNAVAILABLE";
  }
  const { id, value } = field;
  if (typeof value === "number") {
    if (id.includes("pct") || id.includes("ratio")) {
      return formatPct(value, {
        signed: id.includes("change") || id.includes("spread"),
      });
    }
    if (id.includes("_usd") || id.includes("liquidity") || id.includes("fdv") || id.includes("market_cap") || id.includes("reserve") || id.includes("price_usd")) {
      return formatUsd(value);
    }
    if (id.includes("sol")) {
      return `${value.toLocaleString("en-US", { maximumFractionDigits: 6 })} SOL`;
    }
    return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
  }
  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

export function EvidenceDrawer({ field, onClose }: EvidenceDrawerProps) {
  useEffect(() => {
    if (!field) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [field, onClose]);

  if (!field) {
    return null;
  }

  const StatusIcon =
    field.status === "OK"
      ? CheckCircle2
      : field.status === "ERROR"
        ? AlertTriangle
        : HelpCircle;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-drawer-title"
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col border-l border-zinc-800 bg-[#0B0E14] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800/90 px-5 py-4">
          <div className="min-w-0 space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
              Evidence Provenance Inspector
            </span>
            <h2
              id="evidence-drawer-title"
              className="text-base font-semibold text-white"
            >
              {field.label}
            </h2>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <code className="break-all rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                {field.id}
              </code>
              <CopyButton value={field.id} label="evidence ID" />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence drawer"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Status + Source Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold ${STATUS_STYLE[field.status]}`}
            >
              <StatusIcon className="h-3.5 w-3.5" />
              <span>{field.status}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-300">
              <Database className="h-3.5 w-3.5 text-zinc-400" />
              <span>{field.source}</span>
            </span>
          </div>

          {/* Formatted Value */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/80 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Verified Value
            </div>
            <div
              className={`mt-1.5 break-all font-mono text-lg font-semibold tabular-nums ${
                field.status === "OK" ? "text-white" : "text-zinc-500"
              }`}
            >
              {formatSummaryValue(field)}
            </div>
          </div>

          {/* Fail-Closed Error Notice */}
          {field.error || field.status !== "OK" ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
              <div className="font-semibold">Fail-Closed Notice</div>
              <p className="mt-1 text-amber-200/90">
                {field.error ??
                  "This metric was unavailable or omitted by the upstream provider. TailProof never fabricates synthetic defaults."}
              </p>
            </div>
          ) : null}

          {/* Raw JSON Value */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Raw Payload Value
            </div>
            <pre className="max-h-52 overflow-x-auto overflow-y-auto rounded-lg border border-zinc-800/90 bg-zinc-950 p-3 font-mono text-xs text-zinc-200">
              {JSON.stringify(field.value, null, 2)}
            </pre>
          </div>

          {/* Provenance Metadata */}
          <div className="space-y-3 rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4 text-xs">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Audit Provenance
            </div>
            <div className="space-y-2.5">
              <div>
                <div className="text-[11px] text-zinc-500">Endpoint</div>
                <code className="mt-0.5 block break-all font-mono text-[11px] text-zinc-200">
                  {field.endpoint}
                </code>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">JSON Raw Path</div>
                <code className="mt-0.5 block break-all font-mono text-[11px] text-emerald-300">
                  {field.rawPath}
                </code>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Fetched At (UTC)</div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-300">
                  {formatUtcTimestamp(field.fetchedAt)} ({field.fetchedAt})
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
