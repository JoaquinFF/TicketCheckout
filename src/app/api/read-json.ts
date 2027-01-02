// Far more than any request of this API needs.
export const MAX_BODY_BYTES = 4 * 1024;

// Returns undefined if the body is not JSON, is too large or cannot be read.
export async function readJson(request: Request): Promise<unknown> {
  // A form on another site can send JSON as text, but not with this header:
  // the browser asks for permission first, and this API does not give it.
  const contentType = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json" || !request.body) return undefined;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    // Counts what really arrives, because Content-Length may be missing.
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.length;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}
