import Link from "next/link";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-zinc-950 px-6 py-12 text-zinc-100">
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6">
        <div className="inline-flex w-fit items-center rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs font-medium tracking-wide text-zinc-300">
          Solana Long-Tail Risk &amp; Execution-Guard Agent
        </div>

        <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
          TailProof
        </h1>

        <p className="text-base leading-relaxed text-zinc-400 sm:text-lg">
          Autonomous, fail-closed Solana token risk verification with
          data-grounded provenance citations.
        </p>

        <div className="pt-2">
          <Link
            href="/api/health/coingecko"
            className="inline-flex items-center justify-center rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
          >
            Test CoinGecko Health Check (/api/health/coingecko)
          </Link>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-2xl flex-col gap-1 border-t border-zinc-800/80 pt-6 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
        <span>Powered by CoinGecko API</span>
        <span>
          Risk scores and verdicts are computed by TailProof — not CoinGecko
          fields.
        </span>
      </footer>
    </div>
  );
}
