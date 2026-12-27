import { Opening } from "../launch/Opening";
import { LaunchScreen } from "../launch/LaunchScreen";
import { Archive } from "../archive/Archive";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { CoreHost } from "../memory-core/MemoryCore";
import { client, beginSignIn, finishRedirect } from "../../services/client";
import { loadArchive, type Access } from "../../services/collection";

type View = Access | { state: "loading" | "signed-out" };
export function OwnerAccess() {
  const [view, setView] = useState<View>({ state: "loading" });
  const [attempt, retry] = useState(0);
  const [actionError, setActionError] = useState(false);
  const access = useRef({ generation: 0, issued: 0, applied: 0 });
  useEffect(() => {
    const db = client;
    if (!db) return;
    const lifecycle = access.current;
    let active = true,
      generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    let unsubscribe: (() => void) | undefined;
    void finishRedirect().then((ok) => {
      if (!active) return;
      setActionError(!ok);
      const { data } = db.auth.onAuthStateChange((_event, session) => {
        const current = ++generation;
        lifecycle.generation++;
        clearTimeout(timer);
        if (!active) return;
        if (!session) {
          setView({ state: "signed-out" });
          return;
        }
        const remaining = (session.expires_at ?? 0) * 1000 - Date.now();
        if (remaining <= 0) {
          setView({ state: "expired" });
          return;
        }
        timer = setTimeout(() => {
          generation++;
          lifecycle.generation++;
          setView({ state: "expired" });
        }, remaining);
        setView({ state: "loading" });
        // Leave the SDK auth callback before making another authenticated request.
        void Promise.resolve()
          .then(() => loadArchive(db))
          .catch(() => ({ state: "error" }) as const)
          .then((result) => {
            if (active && current === generation) setView(result);
          });
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      active = false;
      generation++;
      lifecycle.generation++;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [attempt]);
  async function act(action: () => Promise<unknown>) {
    setActionError(false);
    try {
      await action();
    } catch {
      setActionError(true);
    }
  }
  const signOut = () =>
    act(async () => {
      const { error } = await client!.auth.signOut({ scope: "local" });
      if (error) throw error;
    });
  const refreshArchive = async (requireOwner = false) => {
    if (!client) return;
    const lifecycle = access.current;
    const generation = lifecycle.generation;
    const request = ++lifecycle.issued;
    const result = await loadArchive(client);
    if (generation !== lifecycle.generation || request < lifecycle.applied)
      return;
    if (
      result.state === "owner" ||
      result.state === "expired" ||
      result.state === "denied"
    ) {
      lifecycle.applied = request;
      setView(result);
    }
    if (requireOwner && result.state !== "owner") {
      throw new Error("Could not reload Xbox / PlayStation");
    }
  };
  const pending = !!client && view.state === "loading";
  useEffect(() => {
    if (!pending) return;
    // Offer the same recovery path if Auth or a collection read never settles.
    const timer = window.setTimeout(() => {
      setView((current) =>
        current.state === "loading" ? { state: "error" } : current,
      );
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [pending, attempt]);

  const failed =
    view.state === "error" ||
    view.state === "expired" ||
    view.state === "denied" ||
    (actionError && view.state === "signed-out");
  return (
    <Opening pending={pending} failed={failed}>
      {!pending && renderView()}
    </Opening>
  );

  function renderView() {
    if (view.state === "owner")
      return (
        <CoreHost>
          <Archive
            entries={view.entries}
            seasons={view.seasons}
            metadata={view.metadata}
            gameMetadata={view.gameMetadata}
            externalMappings={view.externalMappings}
            refreshArchive={refreshArchive}
            signOut={signOut}
            actionError={actionError}
          />
        </CoreHost>
      );
    if (!client)
      return (
        <LaunchScreen>
          <div className="access">
            <LockKeyhole size={17} />
            <div>
              <strong>Owner access is not configured.</strong>
              <p>Foundation preview · No private data is connected.</p>
            </div>
          </div>
        </LaunchScreen>
      );
    return (
      <LaunchScreen>
        <section className="access" aria-label="Owner access">
          <LockKeyhole size={17} />
          <div aria-live="polite">
            {view.state === "signed-out" && (
              <>
                <strong>Owner access</strong>
                <p>Sign in to open your private collection.</p>
              </>
            )}
            {view.state === "expired" && (
              <p className="access-warning">
                Your session has expired. Sign in again.
              </p>
            )}
            {view.state === "denied" && (
              <p>This account does not have access to VAULT.</p>
            )}
            {view.state === "error" && (
              <>
                <p role="alert">Your archive could not be loaded.</p>
                <button
                  onClick={() => {
                    setView({ state: "loading" });
                    retry((n) => n + 1);
                  }}
                >
                  Try again
                </button>
              </>
            )}
            {(view.state === "expired" || view.state === "signed-out") && (
              <button
                className="origin-enter"
                onClick={() => void act(beginSignIn)}
              >
                Continue with GitHub <ArrowRight size={19} aria-hidden="true" />
              </button>
            )}
            {view.state !== "signed-out" && view.state !== "loading" && (
              <button onClick={() => void signOut()}>Sign out</button>
            )}
            {actionError && (
              <p role="alert">
                The account request did not finish. Please try again.
              </p>
            )}
          </div>
        </section>
      </LaunchScreen>
    );
  }
}
