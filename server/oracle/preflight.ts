import { readFileSync } from "node:fs";
import { incarnationSQL } from "./runtime.ts";

const tables = [
  "baselines",
  "events",
  "receipts",
  "runs",
  "run_slots",
  "run_history",
  "batches",
  "operator_log",
  "capacity",
  "archive_catalog",
  "archive_parts",
  "restored_parts",
];
const sql = readFileSync(new URL("./preflight.sql", import.meta.url), "utf8")
  .replace("/*INCARNATION*/", incarnationSQL)
  .replace(
    "/*EVIDENCE*/",
    tables
      .map(
        (name) =>
          `select '${name}',encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') from vault_oracle.${name} t`,
      )
      .join("\n union all "),
  );
type Reader = (statement: string) => string;
type Inspection = {
  pin: string;
  snapshot: string;
  schema: string;
  version: number;
  writable: boolean;
  transaction: boolean;
  roles: boolean;
  acl: boolean;
  capacity: boolean;
  invariants: boolean;
  review: number;
  expired: number;
  maxConnections: number;
  available: number;
  loginLimit: number;
  manifestBytes: number;
  manifestLimit: number;
  copyBytes: number;
  copyLimit: number;
};
const digest = /^[a-f0-9]{64}$/;
function inspect(read: Reader): Inspection {
  const data = JSON.parse(read(sql));
  if (
    !data ||
    ![data.pin, data.schema, data.snapshot].every(
      (x) => typeof x === "string" && digest.test(x),
    )
  )
    throw new Error("invalid inspection");
  return data;
}
// Reference capture is for a trusted, quiescent source only. Never refresh
// these values from a replacement to make a failed comparison pass.
export function captureEvidence(read: Reader) {
  try {
    const { pin, snapshot, schema } = inspect(read);
    return Object.freeze({ pin, snapshot, schema, toJSON: () => "[redacted]" });
  } catch {
    throw new Error("oracle evidence unavailable");
  }
}
const contract =
  "5dc7cea59293e7fc6320f949944365569e5b5b9a388a9e26ba9bf85777cf6147";
type Input = {
  mode: string;
  primaryPin: string;
  snapshot: string;
  poolSize: number;
};
export function deploymentPreflight(read: Reader, input: Input) {
  const blocked: string[] = [],
    warnings: string[] = [];
  const status = () =>
    blocked.length
      ? ("BLOCKED" as const)
      : warnings.length
        ? ("WARN" as const)
        : ("PASS" as const);
  try {
    if (input.mode !== "direct") blocked.push("connection-mode");
    if (![1, 2].includes(input.poolSize)) blocked.push("pool-size");
    const facts = inspect(read);
    if (Math.floor(facts.version / 10000) !== 17)
      blocked.push("postgres-version");
    if (facts.schema !== contract) blocked.push("migration-contract");
    if (facts.pin !== input.primaryPin || facts.snapshot !== input.snapshot)
      blocked.push("continuity-review");
    for (const name of [
      "writable",
      "transaction",
      "roles",
      "acl",
      "capacity",
      "invariants",
    ] as const)
      if (facts[name] !== true) blocked.push(name);
    if (facts.available < input.poolSize || facts.loginLimit < input.poolSize)
      blocked.push("connection-limit");
    else if (facts.available <= input.poolSize + 1)
      warnings.push("low-headroom");
    if (facts.review || facts.expired) warnings.push("manual-review");
    if (
      facts.manifestBytes >= facts.manifestLimit * 0.9 ||
      facts.copyBytes >= facts.copyLimit * 0.9
    )
      warnings.push("low-capacity");
    const {
      version,
      maxConnections,
      available,
      loginLimit,
      manifestBytes,
      manifestLimit,
      copyBytes,
      copyLimit,
      review,
      expired,
    } = facts;
    const metrics = {
      version,
      maxConnections,
      available,
      loginLimit,
      manifestBytes,
      manifestLimit,
      copyBytes,
      copyLimit,
      review,
      expired,
    };
    if (!Object.values(metrics).every(Number.isSafeInteger))
      throw new Error("invalid report");
    return { status: status(), blocked, warnings, metrics };
  } catch {
    return {
      status: "BLOCKED" as const,
      blocked: ["inspection-unavailable"],
      warnings: [],
    };
  }
}
