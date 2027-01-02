import { getSession, logIn, logOut, parseRetryAfter } from "@/app/session-client";

const session = {
  cashierId: "cashier-1",
  name: "Robin Example",
  expiresAt: "2027-01-04T20:00:00.000Z",
};

const fetchMock = jest.spyOn(globalThis, "fetch");
afterEach(() => fetchMock.mockReset());
afterAll(() => fetchMock.mockRestore());

function answerError(status: number, code: string, headers?: Record<string, string>) {
  const body = { error: { code, message: "For developers." } };
  fetchMock.mockResolvedValue(Response.json(body, { status, headers }));
}

test("logging in sends the cashier ID and the password, and returns the session", async () => {
  fetchMock.mockResolvedValue(Response.json(session, { status: 201 }));

  expect(await logIn("cashier-1", "demo-password")).toEqual({ ok: true, value: session });

  const [url, options] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe("/api/session");
  expect(options?.method).toBe("POST");
  expect(JSON.parse(String(options?.body))).toEqual({
    cashierId: "cashier-1",
    password: "demo-password",
  });
});

test("a blocked login returns the time left", async () => {
  answerError(429, "TOO_MANY_ATTEMPTS", { "Retry-After": "240" });
  expect(await logIn("cashier-1", "x")).toEqual({
    ok: false,
    code: "TOO_MANY_ATTEMPTS",
    retryAfterSeconds: 240,
  });
});

test("the current session is recovered", async () => {
  fetchMock.mockResolvedValue(Response.json(session));
  expect(await getSession()).toEqual({ ok: true, value: session });
});

test("an expired session returns its code", async () => {
  answerError(401, "UNAUTHENTICATED");
  expect(await getSession()).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
});

test("logging out accepts an answer with no body", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  expect(await logOut()).toEqual({ ok: true, value: null });
});

test("logging out counts as done if the session had already ended", async () => {
  answerError(401, "UNAUTHENTICATED");
  expect(await logOut()).toEqual({ ok: true, value: null });
});

test("logging out reports any other error", async () => {
  answerError(500, "INTERNAL_ERROR");
  expect(await logOut()).toMatchObject({ ok: false, code: "INTERNAL_ERROR" });
});

test("a request with no answer stops after 10 seconds", async () => {
  const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
  fetchMock.mockImplementation(async (_url, options) => {
    options?.signal?.throwIfAborted();
    return Response.json(session);
  });
  try {
    expect(await getSession()).toMatchObject({ ok: false, code: "NO_CONNECTION" });
    expect(timeout).toHaveBeenCalledWith(10_000);
  } finally {
    timeout.mockRestore();
  }
});

test("no answer is reported as no connection", async () => {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  expect(await logOut()).toMatchObject({ ok: false, code: "NO_CONNECTION" });
});

test.each([
  ["an error that is not JSON", new Response("Internal Server Error", { status: 500 })],
  ["an error with no code", Response.json({}, { status: 500 })],
  ["an empty error", Response.json(null, { status: 500 })],
  ["a session with no cashier ID", Response.json({ ...session, cashierId: undefined })],
  ["a session with no name", Response.json({ ...session, name: undefined })],
  ["a session with no end date", Response.json({ ...session, expiresAt: undefined })],
  ["an empty session", Response.json(null)],
])("%s is reported as an unexpected answer", async (_name, response) => {
  fetchMock.mockResolvedValue(response);
  expect(await getSession()).toMatchObject({ ok: false, code: "UNEXPECTED_ANSWER" });
});

test.each([
  ["240", 240],
  ["1", 1],
  [null, null],
  ["", null],
  ["0", null],
  ["-5", null],
  ["1.5", null],
  ["Mon, 04 Jan 2027 20:00:00 GMT", null],
])("parseRetryAfter(%p) is %p", (header, expected) => {
  expect(parseRetryAfter(header)).toBe(expected);
});
