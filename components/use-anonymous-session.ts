"use client";

import { useEffect, useState } from "react";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type AuthState = "checking" | "ready" | "missing-env" | "error";

// A single transient sign-in failure used to strand the whole app in a dead
// "error" state until a full reload. Retry a few times with linear backoff before
// surfacing the error badge so a brief network blip recovers on its own.
const MAX_AUTH_ATTEMPTS = 4;
const AUTH_RETRY_BASE_MS = 600;

export function useAnonymousSession() {
  const [authState, setAuthState] = useState<AuthState>("checking");

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function bootstrap(attempt: number) {
      if (!isSupabaseConfigured()) {
        setAuthState("missing-env");
        return;
      }

      try {
        await ensureAnonymousSession();
        if (mounted) {
          setAuthState("ready");
        }
      } catch {
        if (!mounted) {
          return;
        }

        if (attempt < MAX_AUTH_ATTEMPTS) {
          setAuthState("checking");
          timer = setTimeout(
            () => void bootstrap(attempt + 1),
            AUTH_RETRY_BASE_MS * attempt
          );
          return;
        }

        setAuthState("error");
      }
    }

    void bootstrap(1);

    return () => {
      mounted = false;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, []);

  return authState;
}
