import { Suspense } from "react";
import { InspectorClient } from "@/components/InspectorClient";

export default function InspectPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-12 font-mono text-xs text-zinc-500 sm:px-6">
          Loading TailProof Due-Diligence &amp; Execution Guard Inspector...
        </div>
      }
    >
      <InspectorClient />
    </Suspense>
  );
}
