export async function providerJson(
  response: Response,
  maxBytes: number,
  parse: (json: string) => unknown = JSON.parse,
): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing provider response");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return parse(json + decoder.decode());
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) throw new Error("Provider response too large");
      json += decoder.decode(chunk.value, { stream: true });
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
