import { client } from "./client";
import { validateBackup, type BackupDocument } from "./backupContract";

function backupClient() {
  if (!client) throw new Error("Owner access is unavailable.");
  return client;
}

function fail(error: { code: string; message: string }): never {
  if (error.code === "40001")
    throw new Error("The archive changed. Preview the file again.");
  if (error.code === "55P03")
    throw new Error(
      "The archive is busy. Try again after the current write finishes.",
    );
  if (error.code === "42501" || error.code === "PGRST301")
    throw new Error("Owner access is required. Check your session.");
  if (error.code === "22023") throw new Error(error.message);
  throw new Error(
    "The backup request did not complete. Check your connection and preview again before retrying a restore.",
  );
}

export async function exportBackup() {
  const { data, error } = await backupClient().rpc("export_vault_backup");
  if (error) fail(error);
  return validateBackup(data);
}

export async function previewRestore(backup: BackupDocument) {
  const { data, error } = await backupClient().rpc("preview_vault_restore", {
    p_backup: backup,
  });
  if (error) fail(error);
  return data!;
}

export async function applyRestore(backup: BackupDocument, revision: string) {
  const { data, error } = await backupClient().rpc("apply_vault_restore", {
    p_backup: backup,
    p_revision: revision,
  });
  if (error) fail(error);
  return data!;
}
