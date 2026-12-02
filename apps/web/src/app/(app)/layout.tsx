import { Suspense } from "react";
import { Shell } from "@/components/shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center text-sm text-slate-500">Loading workspace…</main>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
