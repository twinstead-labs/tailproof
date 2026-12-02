import { ExternalLink } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-zinc-800/90 bg-[#090B10]">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <a
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-fit items-center gap-1 font-medium text-zinc-400 transition-colors hover:text-emerald-400"
        >
          <span>Data powered by CoinGecko API</span>
          <ExternalLink className="h-3 w-3" />
        </a>
        <p className="text-zinc-500">
          Risk scores, PASS/WARN/BLOCK verdicts, and T+1h/T+4h audit labels are
          computed by TailProof — not CoinGecko fields.
        </p>
      </div>
    </footer>
  );
}
