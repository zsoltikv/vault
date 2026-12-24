import { retryDelay } from "../_shared/retry-after.ts";

export type Vapid = { subject: string; publicKey: string; privateKey: string };
export type Claim = {
  payload?: {
    type: "vault-release";
    id: string;
    target: string;
    title: string;
    kind: "advanced" | "delayed";
    before: string;
    after: string;
  };
  id: string;
  claim: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  ttl: number;
};
export type Outcome =
  | { result: "accepted" | "failed" | "gone" }
  | { result: "unconfirmed"; delay?: number }
  | { result: "retry"; delay: number };

export function pushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (
      url.href === value &&
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.pathname !== "/" &&
      ((url.hostname === "fcm.googleapis.com" &&
        url.pathname.startsWith("/fcm/send/")) ||
        (url.hostname === "updates.push.services.mozilla.com" &&
          url.pathname.startsWith("/wpush/")) ||
        url.hostname.endsWith(".push.apple.com"))
    );
  } catch {
    return false;
  }
}

export function pushKey(
  value: unknown,
  length: number,
  publicPoint = false,
): value is string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(value) ||
    value.length !== Math.ceil((length * 8) / 6)
  )
    return false;
  try {
    const decoded = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
    return (
      decoded.length === length &&
      (!publicPoint || decoded.charCodeAt(0) === 4) &&
      btoa(decoded)
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "") === value
    );
  } catch {
    return false;
  }
}

export async function postPush(
  claim: Claim,
  prepare: () => { headers: HeadersInit; body: BodyInit },
  transport: typeof fetch,
  now = Date.now,
): Promise<Outcome> {
  if (!pushEndpoint(claim.endpoint) || claim.ttl <= 0)
    return { result: "failed" };
  let request;
  try {
    request = prepare();
  } catch {
    // Invalid subscription material or VAPID configuration: no POST was sent.
    return { result: "failed" };
  }
  try {
    const response = await transport(claim.endpoint, {
      method: "POST",
      ...request,
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    void response.body?.cancel().catch(() => undefined);
    if (response.ok) return { result: "accepted" };
    if (response.status === 404 || response.status === 410)
      return { result: "gone" };
    const after = response.headers.get("Retry-After");
    if (response.status === 429)
      return { result: "retry", delay: retryDelay(after, now()) };
    if (response.status === 503 && after)
      return { result: "unconfirmed", delay: retryDelay(after, now()) };
    return { result: response.status >= 500 ? "unconfirmed" : "failed" };
  } catch {
    return { result: "unconfirmed" };
  }
}

export function pushPayload(claim: Claim) {
  return JSON.stringify(claim.payload ?? { type: "vault-test", id: claim.id });
}
