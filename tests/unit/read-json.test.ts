import { MAX_BODY_BYTES, readJson } from "@/app/api/read-json";

function post(body: BodyInit, contentType?: string) {
  const headers: Record<string, string> = contentType ? { "Content-Type": contentType } : {};
  // Bytes have no default Content-Type, unlike text.
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return new Request("http://localhost/api", { method: "POST", headers, body: bytes });
}

test.each(["application/json", "application/json; charset=utf-8", "Application/JSON"])(
  "reads JSON sent as %s",
  async (contentType) => {
    expect(await readJson(post('{"name":"é 🚆"}', contentType))).toEqual({ name: "é 🚆" });
  },
);

test.each([
  undefined,
  "text/plain",
  "text/plain; application/json",
  "application/x-www-form-urlencoded",
  "multipart/form-data",
])("rejects valid JSON sent as %s", async (contentType) => {
  expect(await readJson(post("{}", contentType))).toBeUndefined();
});

test("rejects invalid JSON and a missing body", async () => {
  expect(await readJson(post("{", "application/json"))).toBeUndefined();
  expect(await readJson(post("", "application/json"))).toBeUndefined();
});

test("accepts a body of the maximum size and rejects one more byte", async () => {
  const longest = "a".repeat(MAX_BODY_BYTES - 2);
  expect(await readJson(post(`"${longest}"`, "application/json"))).toBe(longest);
  expect(await readJson(post(`"${longest}a"`, "application/json"))).toBeUndefined();
});

test("stops reading a body without Content-Length once it is too large", async () => {
  let sent = 0;
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1024;
      controller.enqueue(new Uint8Array(1024).fill(32));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = new Request("http://localhost/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: endless,
    duplex: "half",
  } as RequestInit);

  expect(await readJson(request)).toBeUndefined();
  expect(cancelled).toBe(true);
  expect(sent).toBeLessThan(2 * MAX_BODY_BYTES);
});
