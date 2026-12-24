import { expect, it } from "vitest";
import { createLocalRuntime, localConfig } from "../../server/oracle/runtime";

const example = {
  mode: "local-synthetic",
  connectionMode: "direct",
  primaryPin: "a".repeat(64),
  hostname: "oracle.test",
  port: 5544,
  caFile: "/tmp/fixture.crt",
  password: "synthetic-marker-only",
};
it.each([
  {},
  { ...example, connectionMode: undefined },
  { ...example, connectionMode: "transaction" },
  { ...example, primaryPin: undefined },
  { ...example, primaryPin: "bad" },
  { ...example, poolSize: 3 },
  { ...example, poolSize: 0 },
  { ...example, connectionString: "postgres://fake:marker@invalid" },
  { ...example, mode: "hosted" },
  { ...example, hostname: "example.org" },
  { ...example, port: 0 },
  { ...example, password: "" },
  { ...example, caFile: "" },
  { ...example, ssl: false },
  { ...example, automatic: true },
  { ...example, delivery: true },
])("rejects incomplete or unsafe runtime configuration %#", (input) => {
  expect(() => localConfig(input)).toThrow(/^oracle database unavailable$/);
});
it("does not start connections or automation on construction and refuses work after stop", async () => {
  const runtime = createLocalRuntime(example, () => {});
  expect(runtime.automatic).toBe(false);
  expect(runtime.delivery).toBe(false);
  await runtime.stop();
  await expect(
    runtime.database.transaction(async () => 42),
  ).rejects.toMatchObject({ code: "stopped" });
});

it("omits credentials and continuity pins from serialized configuration and errors", () => {
  const config = localConfig(example);
  expect(JSON.stringify(config)).not.toContain(example.password);
  expect(JSON.stringify(config)).not.toContain(example.primaryPin);
  expect(Object.keys(config)).not.toContain("password");
  expect(() =>
    localConfig({
      ...example,
      port: -1,
      password: "postgres://private:fixture@invalid",
    }),
  ).toThrow(/^oracle database unavailable$/);
});

import {
  captureEvidence,
  deploymentPreflight,
} from "../../server/oracle/preflight";
it("blocks unavailable or malformed inspection without leaking diagnostics", () => {
  const marker = "postgres://fake:secret@invalid";
  const input = {
    mode: "direct",
    primaryPin: "a".repeat(64),
    snapshot: "b".repeat(64),
    poolSize: 1,
  };
  for (const read of [
    () => {
      throw new Error(marker);
    },
    () => marker,
    () => JSON.stringify({ pin: marker }),
  ]) {
    const result = deploymentPreflight(read, input);
    expect(result).toEqual({
      status: "BLOCKED",
      blocked: ["inspection-unavailable"],
      warnings: [],
    });
    expect(() => captureEvidence(read)).toThrow(
      /^oracle evidence unavailable$/,
    );
  }
});
it("fails closed on an unapproved mode, even with well-formed evidence", () => {
  const ref = "a".repeat(64);
  const read = () =>
    JSON.stringify({
      pin: ref,
      snapshot: ref,
      schema: ref,
      version: 170012,
      maxConnections: 100,
      available: 50,
      loginLimit: 2,
      manifestBytes: 0,
      manifestLimit: 1024,
      copyBytes: 0,
      copyLimit: 1024,
      review: 0,
      expired: 0,
    });
  expect(JSON.stringify(captureEvidence(read))).toBe('"[redacted]"');
  const result = deploymentPreflight(read, {
    mode: "transaction",
    primaryPin: ref,
    snapshot: ref,
    poolSize: 2,
  });
  expect(result.status).toBe("BLOCKED");
  expect(result.blocked).toContain("connection-mode");
  expect(JSON.stringify(result)).not.toContain(ref);
});
