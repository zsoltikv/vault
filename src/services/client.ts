import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const client =
  url && key
    ? createClient<Database>(url, key, {
        global: {
          fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
        },
        auth: {
          flowType: "pkce",
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: "vault-owner-session",
        },
      })
    : null;

export async function beginSignIn() {
  if (!client) throw new Error("Not configured");
  const { error } = await client.auth.signInWithOAuth({
    provider: "github",
    options: {
      redirectTo: new URL(import.meta.env.BASE_URL, location.origin).href,
    },
  });
  if (error) throw error;
}

let callback: Promise<boolean> | undefined;
export function finishRedirect() {
  if (callback) return callback;
  const url = new URL(location.href);
  const code = url.searchParams.get("code");
  const failed =
    url.searchParams.has("error") ||
    new URLSearchParams(url.hash.slice(1)).has("error");
  if (!code && !failed) return Promise.resolve(true);
  history.replaceState(null, "", import.meta.env.BASE_URL);
  callback =
    code && !failed && client
      ? client.auth.exchangeCodeForSession(code).then(
          (result) => !result.error,
          () => false,
        )
      : Promise.resolve(false);
  return callback;
}
