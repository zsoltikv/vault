import { client } from "./client";

export type Watch = {
  enabled: boolean;
  platform: number | null;
  choices: number[];
  date: string | null;
  region: string | null;
  checked: string | null;
  reason: string | null;
  devices: number;
};
export async function releaseWatch(target: string, platform?: number) {
  if (!client) throw new Error("Unavailable");
  const { data, error } = await client.rpc("release_setting", {
    p_target: target,
    ...(platform !== undefined ? { p_platform: platform } : {}),
  });
  if (error || !data || !Array.isArray(data.choices))
    throw new Error("Unavailable");
  return data;
}
