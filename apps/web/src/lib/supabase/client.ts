import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        // The browser auth lock can stay held across the login redirect and leave the workspace on "Loading…" forever.
        lock: async <R,>(_name: string, _acquireTimeout: number, fn: () => Promise<R>) => fn(),
      },
    },
  );
}
