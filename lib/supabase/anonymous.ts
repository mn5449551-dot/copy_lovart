"use client";

import type { User } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "./client";

export async function ensureAnonymousSession(): Promise<User | null> {
  const supabase = getBrowserSupabaseClient();

  if (!supabase) {
    return null;
  }

  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    throw sessionError;
  }

  if (sessionData.session?.user) {
    return sessionData.session.user;
  }

  const { data, error } = await supabase.auth.signInAnonymously();

  if (error) {
    throw error;
  }

  return data.user;
}
