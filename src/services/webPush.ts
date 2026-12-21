import { client } from "./client";

type Device = {
  state: "active";
  id: string;
  key: string;
  delivery?: string | null;
};
export type PushSettings = {
  key: string | null;
  epoch: string | null;
  registration: ServiceWorkerRegistration;
  subscription: PushSubscription | null;
  device: Device | null;
};

export function pushSupport() {
  const appleMobile =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (
    appleMobile &&
    !matchMedia("(display-mode: standalone)").matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  )
    return "install";
  return isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
    ? "supported"
    : "unsupported";
}

// Home Screen Web Push predates AbortSignal.any on iOS.
async function beforeDeadline<T>(
  milliseconds: number,
  parent: AbortSignal | undefined,
  operation: (signal: AbortSignal) => Promise<T>,
) {
  if (parent?.aborted) throw parent.reason;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, milliseconds);
  parent?.addEventListener("abort", abort, { once: true });
  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", abort);
  }
}

function invoke<T>(body: Record<string, unknown>, parent?: AbortSignal) {
  return beforeDeadline(15000, parent, async (signal) => {
    if (!client) throw new Error("VAULT is not connected");
    const { data, error } = await client.functions.invoke<T>("vault-push", {
      body,
      signal,
    });
    if (error || !data) throw new Error("Notifications are unavailable");
    return data;
  });
}

async function pushRegistration(signal: AbortSignal) {
  // Probe the active worker, not just the presence of a registration. The
  // previous shell may still control this tab until the normal PWA update.
  const worker = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    }),
  ]);
  if (signal.aborted) throw signal.reason;
  if (!worker.active) throw new Error("Reload VAULT to finish the update");
  const channel = new MessageChannel();
  try {
    await new Promise<void>((resolve, reject) => {
      channel.port1.onmessage = ({ data }) => {
        if (data === 1) resolve();
        else reject(new Error("Reload VAULT to finish the update"));
      };
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      worker.active!.postMessage("vault-push-capability", [channel.port2]);
    });
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
  return worker;
}

export async function readPushSettings(
  signal: AbortSignal,
): Promise<PushSettings> {
  const registration = await beforeDeadline(3000, signal, pushRegistration);
  const subscription = await registration.pushManager.getSubscription();
  const [{ key, epoch }, status] = await Promise.all([
    invoke<{ key: string | null; epoch?: string }>(
      { action: "config" },
      signal,
    ),
    subscription
      ? invoke<Device | { state: "inactive" }>(
          { action: "status", endpoint: subscription.endpoint },
          signal,
        )
      : null,
  ]);
  return {
    key,
    epoch: epoch ?? null,
    registration,
    subscription,
    device: status?.state === "active" ? status : null,
  };
}

function applicationKey(value: string) {
  return Uint8Array.from(
    atob(value.replaceAll("-", "+").replaceAll("_", "/")),
    (char) => char.charCodeAt(0),
  );
}

export function matchesPushKey(subscription: PushSubscription, key: string) {
  const buffer = subscription.options?.applicationServerKey;
  if (!buffer) return false;
  const bytes = new Uint8Array(buffer);
  const expected = applicationKey(key);
  return (
    bytes.length === expected.length &&
    bytes.every((value, index) => value === expected[index])
  );
}

export async function enablePush(settings: PushSettings) {
  if (!settings.key || !settings.epoch)
    throw new Error("Push is not configured");
  const subscription =
    (Notification.permission === "granted" ? settings.subscription : null) ??
    (await settings.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationKey(settings.key),
    }));
  if (!matchesPushKey(subscription, settings.key))
    throw new Error("Remove the old subscription first");
  const { keys } = subscription.toJSON();
  const result = await invoke<{ state: string }>({
    action: "subscribe",
    endpoint: subscription.endpoint,
    key: settings.key,
    epoch: settings.epoch,
    p256dh: keys?.p256dh,
    auth: keys?.auth,
    expires: subscription.expirationTime,
  });
  if (result.state === "limit")
    return "Too many enabled devices. Disable push on another device first.";
  if (result.state === "stale")
    return "A subscription was disabled while you were enabling push. Enable again to confirm.";
  if (result.state !== "active") throw new Error("Subscription not enabled");
  return "Notifications enabled on this device.";
}

export async function disablePush(subscription: PushSubscription) {
  await invoke({ action: "disable", endpoint: subscription.endpoint });
  try {
    await subscription.unsubscribe();
  } catch {
    return "Server delivery disabled. Try again to remove the browser subscription.";
  }
  return "Notifications disabled on this device.";
}

export async function testPush(device: string, id: string) {
  const { state } = await invoke<{ state: string }>({
    action: "test",
    device,
    id,
  });
  return state;
}
