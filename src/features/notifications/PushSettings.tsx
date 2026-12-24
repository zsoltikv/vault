import { useEffect, useRef, useState } from "react";
import {
  disablePush,
  enablePush,
  matchesPushKey,
  pushSupport,
  readPushSettings,
  testPush,
  type PushSettings as Settings,
} from "../../services/webPush";

const deliveryText: Record<string, string> = {
  queued: "Notification queued. It may retry if retry processing is enabled.",
  sending: "Submitting the notification.",
  accepted:
    "Accepted by the push service. Check this device for the notification.",
  failed: "The notification could not be sent.",
  unconfirmed:
    "Delivery could not be confirmed. It will not be sent again automatically.",
  inactive: "This subscription is no longer active.",
  limited: "Wait 30 seconds before sending another test.",
};

export function PushSettings() {
  const support = pushSupport();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(support === "supported");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const pendingTest = useRef<{ device: string; id: string } | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    if (support !== "supported") return;
    const controller = new AbortController();
    const refresh = () => {
      if (!pending.current) setLoading(true);
      void readPushSettings(controller.signal)
        .then((value) => {
          if (controller.signal.aborted) return;
          setSettings(value);
          setError("");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setSettings(null);
          setError("Notifications are unavailable. Reload VAULT or try again.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    };
    refresh();
    const onFocus = () => {
      if (!pending.current) {
        setNotice("");
        setRevision((value) => value + 1);
      }
    };
    window.addEventListener("focus", onFocus);
    navigator.serviceWorker.addEventListener("controllerchange", onFocus);
    return () => {
      controller.abort();
      window.removeEventListener("focus", onFocus);
      navigator.serviceWorker.removeEventListener("controllerchange", onFocus);
    };
  }, [revision, support]);

  function act(operation: () => Promise<string>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    void operation()
      .then(setNotice)
      .catch(() => {
        setNotice("The notification action could not be confirmed. Try again.");
      })
      .finally(() => {
        pending.current = false;
        setBusy(false);
        setLoading(true);
        setRevision((value) => value + 1);
      });
  }

  const keyChanged =
    settings?.key &&
    settings.subscription &&
    (!matchesPushKey(settings.subscription, settings.key) ||
      (settings.device && settings.device.key !== settings.key));
  const denied =
    support === "supported" && Notification.permission === "denied";
  const active =
    support === "supported" &&
    Notification.permission === "granted" &&
    !keyChanged &&
    !!settings?.key &&
    !!settings.device;

  return (
    <section
      className="settings-section"
      aria-labelledby="push-settings-heading"
    >
      <h2 id="push-settings-heading">Notifications</h2>
      <p>
        Choose Release alerts on a saved game to share its title and date
        changes with enabled devices.
      </p>
      {support === "install" && (
        <p>
          Add VAULT to your Home Screen, then open it there to enable
          notifications.
        </p>
      )}
      {support === "unsupported" && (
        <p>This browser does not support Web Push for VAULT.</p>
      )}
      {loading && <p role="status">Checking notifications…</p>}
      {error && <p role="alert">{error}</p>}
      {settings && (
        <>
          <p>
            {denied
              ? "Notifications are blocked in this device’s settings."
              : !settings.key
                ? "Push sending is not available in this environment."
                : keyChanged
                  ? "The push key changed. Disable the old subscription before enabling it again."
                  : active
                    ? "Enabled on this device."
                    : "Not enabled on this device."}
          </p>
          <div className="push-actions">
            {settings.key && !active && !denied && !keyChanged && (
              <button
                disabled={busy || loading}
                onClick={() => act(() => enablePush(settings))}
              >
                Enable on this device
              </button>
            )}
            {active && settings.device && (
              <button
                disabled={busy || loading}
                onClick={() =>
                  act(async () => {
                    const device = settings.device!.id;
                    if (pendingTest.current?.device !== device)
                      pendingTest.current = { device, id: crypto.randomUUID() };
                    const result = await testPush(
                      device,
                      pendingTest.current.id,
                    );
                    pendingTest.current = null;
                    return (
                      deliveryText[result] ??
                      "The test notification could not be sent."
                    );
                  })
                }
              >
                Send test notification
              </button>
            )}
            {settings.subscription && (
              <button
                disabled={busy || loading}
                onClick={() => act(() => disablePush(settings.subscription!))}
              >
                Disable on this device
              </button>
            )}
            {(settings.device?.delivery === "queued" ||
              settings.device?.delivery === "sending") && (
              <button
                disabled={busy || loading}
                onClick={() => {
                  setNotice("");
                  setRevision((value) => value + 1);
                }}
              >
                Check status
              </button>
            )}
          </div>
          {!notice && settings.device?.delivery && (
            <p role="status">{deliveryText[settings.device.delivery]}</p>
          )}
        </>
      )}
      {error && !settings && (
        <button
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        >
          Try again
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
