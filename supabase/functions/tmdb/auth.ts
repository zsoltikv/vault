import { createClient } from "@supabase/supabase-js";

export function ownerAuthorization(
  url: string | undefined,
  key: string | undefined,
  transport = fetch,
) {
  return async (jwt: string): Promise<200 | 401 | 403 | 503> => {
    if (!url || !key) return 503;
    const client = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: { Authorization: "Bearer " + jwt },
        fetch: (input, init) =>
          transport(input, { ...init, signal: AbortSignal.timeout(5000) }),
      },
    });
    const { data, error } = await client.auth.getUser(jwt);
    if (error || !data.user)
      return error && (!error.status || error.status >= 500) ? 503 : 401;
    if (data.user.is_anonymous) return 403;
    const owner = await client.rpc("is_vault_owner");
    if (owner.error) return owner.status === 401 ? 401 : 503;
    return owner.data === true ? 200 : 403;
  };
}
