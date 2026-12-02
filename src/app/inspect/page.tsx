import { Suspense } from "react";
import { InspectShellClient } from "@/components/InspectShellClient";

export default function InspectPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-4 py-12 font-mono text-xs text-zinc-500 sm:px-6">
          Loading TailProof Inspector...
        </div>
      }
    >
      <InspectShellClient />
    </Suspense>
  );
}
