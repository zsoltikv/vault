import type { observeReleases } from "./release-monitor.ts";

type Complete = Extract<
  Parameters<typeof observeReleases>[1],
  { status: "complete" }
>;
export type ReleaseRequest = Pick<Complete, "source" | "gameId" | "observedAt">;

// The transport supplies data, never the trusted observation clock or a DB handle.
// The only supported record dialect today is the existing IGDB catalog contract.
export interface ReleaseProvider {
  read(gameId: number, signal: AbortSignal): Promise<unknown>;
}

export function syntheticProvider(...responses: unknown[]): ReleaseProvider {
  const fixtures = structuredClone(responses);
  return {
    async read(_gameId, signal) {
      signal.throwIfAborted();
      if (!fixtures.length) throw new Error("No fixture");
      return fixtures.shift();
    },
  };
}

export function validRequest(request: ReleaseRequest): boolean {
  return (
    request?.source === "igdb" &&
    Number.isSafeInteger(request.gameId) &&
    request.gameId > 0 &&
    Number.isSafeInteger(request.observedAt) &&
    Math.abs(request.observedAt) <= 8640000000000000
  );
}

type ReadResult =
  | { observation: Complete }
  | {
      error:
        | "provider-timeout"
        | "provider-failed"
        | "invalid-response"
        | "incomplete";
    };

export async function readObservation(
  provider: ReleaseProvider,
  request: ReleaseRequest,
): Promise<ReadResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("timeout"));
        controller.abort();
      }, 2000);
    });
    const data = await Promise.race([
      provider.read(request.gameId, controller.signal),
      timeout,
    ]);
    if (controller.signal.aborted) return { error: "provider-timeout" };
    if (!data || typeof data !== "object" || Array.isArray(data))
      return { error: "invalid-response" };
    const row = data as Record<string, unknown>;
    if (row.source !== request.source || row.gameId !== request.gameId)
      return { error: "invalid-response" };
    if (row.status === "failed") return { error: "provider-failed" };
    if (row.status === "incomplete") return { error: "incomplete" };
    // Never infer references from the returned rows, including on an empty page.
    if (
      row.status !== "complete" ||
      !Array.isArray(row.references) ||
      !Array.isArray(row.rows) ||
      row.references.length > 1500 ||
      row.rows.length >= 1500
    )
      return { error: "invalid-response" };
    return {
      observation: {
        ...request,
        status: "complete",
        references: structuredClone(row.references),
        rows: structuredClone(row.rows),
      },
    };
  } catch {
    return {
      error: controller.signal.aborted ? "provider-timeout" : "provider-failed",
    };
  } finally {
    clearTimeout(timer);
  }
}
