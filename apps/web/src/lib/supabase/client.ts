import { createBrowserClient } from "@supabase/ssr";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";

export function createClient() {
  return createBrowserClient(
    supabaseUrl,
    supabasePublishableKey,
    {
      auth: {
        // The browser auth lock can stay held across the login redirect and leave the workspace on "Loading…" forever.
        lock: async <R,>(_name: string, _acquireTimeout: number, fn: () => Promise<R>) => fn(),
      },
    },
  );
}
