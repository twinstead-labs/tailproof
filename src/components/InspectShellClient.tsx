"use client";

import { ArrowLeft, ExternalLink, Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { CopyButton } from "@/components/CopyButton";

const DEFAULT_SAMPLE_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

export function InspectShellClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const rawAddress = searchParams.get("address")?.trim() || "";
  const [inputAddress, setInputAddress] = useState(rawAddress);

  const activeAddress = rawAddress || DEFAULT_SAMPLE_MINT;
  const apiUrl = `/api/agent/analyze?address=${encodeURIComponent(activeAddress)}`;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = inputAddress.trim();
    if (!trimmed) return;
    router.push(`/inspect?address=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Scout &amp; Ledger</span>
        </Link>
        <span className="font-mono text-[11px] text-zinc-500">
          Due-Diligence &amp; Execution Guard Inspector
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={inputAddress}
            onChange={(e) => setInputAddress(e.target.value)}
            placeholder="Paste Solana token mint address..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pl-9 pr-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none sm:text-sm"
          />
        </div>
        <button
          type="submit"
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 sm:text-sm"
        >
          Inspect Token
        </button>
      </form>

      <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Inspector Route Ready (Full Streaming UI in Day 7)</span>
            </div>
            <h1 className="text-lg font-semibold text-white">
              Target Solana Mint
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-200">
                {activeAddress}
              </code>
              <CopyButton value={activeAddress} label="mint address" />
            </div>
            {!rawAddress ? (
              <p className="text-xs text-zinc-500">
                No `?address=` parameter supplied; defaulting to JUP sample.
              </p>
            ) : null}
          </div>

          <a
            href={apiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
          >
            <span>Open Live Agent JSON</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
