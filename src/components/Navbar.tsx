"use client";

import { Activity, ShieldCheck, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navbar() {
  const pathname = usePathname();

  const navItems = [
    { href: "/", label: "Scout & Ledger", icon: Activity },
    { href: "/inspect", label: "Due-Diligence Inspector", icon: Search },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-[#090B10]/90 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* Desktop layout */}
        <div className="hidden h-14 items-center justify-between gap-4 md:flex">
          <div className="flex items-center gap-6">
            <Link href="/" className="group flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 transition-colors group-hover:bg-emerald-500/20">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-semibold tracking-tight text-white">
                  TailProof
                </span>
                <span className="text-[11px] text-zinc-400">
                  Autonomous Solana Long-Tail Risk &amp; Execution Guard
                </span>
              </div>
            </Link>

            <nav className="flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? "border-zinc-700/80 bg-zinc-800/90 text-white"
                        : "border-transparent text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              Autonomous 24/7
            </span>
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
            >
              Powered by CoinGecko API
            </a>
          </div>
        </div>

        {/* Mobile layout (< md): clean 2-row header with zero clipping */}
        <div className="flex flex-col gap-2.5 py-2.5 md:hidden">
          <div className="flex items-center justify-between gap-2">
            <Link href="/" className="group flex min-w-0 items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
              </div>
              <span className="truncate text-sm font-semibold tracking-tight text-white">
                TailProof
              </span>
            </Link>

            <div className="flex shrink-0 items-center gap-1.5">
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                24/7
              </span>
              <a
                href="https://www.coingecko.com/en/api"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-[10px] font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
              >
                Powered by CoinGecko API
              </a>
            </div>
          </div>

          <nav className="grid grid-cols-2 gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "border border-zinc-700/80 bg-zinc-800 text-white"
                      : "border border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.href === "/" ? "Scout & Ledger" : "Inspector"}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}
