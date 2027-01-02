import { createHash } from "node:crypto";
import {
  client,
  createCashier,
  db,
  expectError,
  expireAttemptsIn,
  expireSessionIn,
  failLogIn,
  logIn,
  loginAttempts,
  openSession,
  request,
  sessions,
  unknownCashierId,
} from "./support";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

afterAll(() => client.close());

describe("logging in", () => {
  test("AUTH-3: a cashier logs in and can ask who they are", async () => {
    const { cashierId, password } = await createCashier();

    const login = await logIn(cashierId, password);
    expect(login.status).toBe(201);
    expect(login.body).toEqual({
      cashierId,
      name: "Test Cashier",
      expiresAt: expect.any(String),
    });

    const { cookie } = await openSession(cashierId, password);
    const current = await request("GET", { cookie });
    expect(current.status).toBe(200);
    expect(current.body).toEqual({
      cashierId,
      name: "Test Cashier",
      expiresAt: expect.any(String),
    });
  });

  test("AUTH-9: a wrong password and an unknown ID get the same answer", async () => {
    const { cashierId } = await createCashier();

    const wrongPassword = await logIn(cashierId, "wrong");
    const unknownId = await logIn(unknownCashierId(), "wrong");

    expectError(wrongPassword, 401, "INVALID_CREDENTIALS");
    expect(unknownId.status).toBe(wrongPassword.status);
    expect(unknownId.body).toEqual(wrongPassword.body);
  });

  test.each([
    ["an extra field", { cashierId: "cashier-1", password: "x", role: "manager" }],
    ["no password", { cashierId: "cashier-1" }],
    ["an empty password", { cashierId: "cashier-1", password: "" }],
    ["a database operator as password", { cashierId: "cashier-1", password: { $ne: "" } }],
    ["a database operator as cashier ID", { cashierId: { $ne: "" }, password: "x" }],
    ["invalid JSON", "{"],
  ])("contract: %s is an invalid request", async (_name, body) => {
    expectError(await request("POST", { body }), 400, "INVALID_REQUEST");
  });

  // Browsers let any website send these two types without asking the API first.
  test.each(["text/plain", "application/x-www-form-urlencoded"])(
    "AUTH-18: the right password sent as %s does not log in",
    async (contentType) => {
      const body = await createCashier();
      const headers = { "Content-Type": contentType };

      const login = await request("POST", { body, headers });
      expectError(login, 400, "INVALID_REQUEST");
      expect(login.headers.getSetCookie()).toEqual([]);
    },
  );

  test("AUTH-18: JSON with a charset is accepted", async () => {
    const body = await createCashier();
    const headers = { "Content-Type": "application/json; charset=utf-8" };
    expect((await request("POST", { body, headers })).status).toBe(201);
  });

  test("API-1: a body of 4096 bytes is accepted, and a larger one is not", async () => {
    const credentials = JSON.stringify(await createCashier());

    // Spaces after the JSON change its size but not its meaning.
    const tooLarge = await request("POST", { body: credentials.padEnd(4097) });
    expectError(tooLarge, 400, "INVALID_REQUEST");
    expect(tooLarge.headers.getSetCookie()).toEqual([]);

    expect((await request("POST", { body: credentials.padEnd(4096) })).status).toBe(201);
  });
});

describe("blocking after failed attempts", () => {
  test("AUTH-4: after 5 failures, even the right password is blocked", async () => {
    const { cashierId, password } = await createCashier();
    await failLogIn(cashierId, 5);

    const blocked = await logIn(cashierId, password);
    expectError(blocked, 429, "TOO_MANY_ATTEMPTS");

    const secondsLeft = Number(blocked.headers.get("Retry-After"));
    expect(secondsLeft).toBeGreaterThan(280);
    expect(secondsLeft).toBeLessThanOrEqual(300);
  });

  test("AUTH-9: an unknown ID is blocked too", async () => {
    const cashierId = unknownCashierId();
    await failLogIn(cashierId, 5);
    expectError(await logIn(cashierId, "wrong"), 429, "TOO_MANY_ATTEMPTS");
  });

  test("AUTH-4: trying during the block does not extend it, and then it ends", async () => {
    const { cashierId, password } = await createCashier();
    await failLogIn(cashierId, 5);
    await expireAttemptsIn(cashierId, 60);

    await logIn(cashierId, "wrong");
    const blocked = await logIn(cashierId, "wrong");
    expectError(blocked, 429, "TOO_MANY_ATTEMPTS");
    const secondsLeft = Number(blocked.headers.get("Retry-After"));
    expect(secondsLeft).toBeGreaterThan(0);
    expect(secondsLeft).toBeLessThanOrEqual(60);

    await expireAttemptsIn(cashierId, -1);
    expect((await logIn(cashierId, password)).status).toBe(201);
  });

  test("AUTH-10: a successful login resets the count", async () => {
    const { cashierId, password } = await createCashier();
    await failLogIn(cashierId, 4);
    expect((await logIn(cashierId, password)).status).toBe(201);

    await failLogIn(cashierId, 4);
    expect((await logIn(cashierId, password)).status).toBe(201);
  });

  test("AUTH-10: 5 minutes without failures reset the count", async () => {
    const { cashierId, password } = await createCashier();
    await failLogIn(cashierId, 4);
    await expireAttemptsIn(cashierId, -1);

    await failLogIn(cashierId, 4);
    expect((await logIn(cashierId, password)).status).toBe(201);
  });

  test("AUTH-10: each failure restarts the 5 minutes", async () => {
    const { cashierId } = await createCashier();
    await failLogIn(cashierId, 1);
    await expireAttemptsIn(cashierId, 60);

    await expectFailureToExpireInFiveMinutes(cashierId);
  });

  test("AUTH-4, AUTH-11: a block does not affect other cashiers or an open session", async () => {
    const blocked = await createCashier();
    const other = await createCashier();
    const { cookie } = await openSession(blocked.cashierId, blocked.password);
    await failLogIn(blocked.cashierId, 5);
    expect((await logIn(blocked.cashierId, blocked.password)).status).toBe(429);

    expect((await request("GET", { cookie })).status).toBe(200);
    expect((await logIn(other.cashierId, other.password)).status).toBe(201);
  });

  test("AUTH-12: 5 failures at the same time all count", async () => {
    const { cashierId, password } = await createCashier();

    const attempts = Array.from({ length: 5 }, () => logIn(cashierId, "wrong"));
    for (const attempt of await Promise.all(attempts)) {
      expectError(attempt, 401, "INVALID_CREDENTIALS");
    }

    expectError(await logIn(cashierId, password), 429, "TOO_MANY_ATTEMPTS");
  });

  test("AUTH-17: counts are deleted after 5 minutes, also for unknown IDs", async () => {
    await expectFailureToExpireInFiveMinutes(unknownCashierId());

    const indexes = await loginAttempts.indexes();
    expect(indexes).toContainEqual(
      expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
    );
  });
});

describe("the session", () => {
  test("AUTH-1: no cookie, or a false one, is rejected", async () => {
    const { cashierId, password } = await createCashier();
    const { code, cookie } = await openSession(cashierId, password);
    const changedCode = (code.startsWith("a") ? "b" : "a") + code.slice(1);

    const falseCookies = [
      undefined,
      "session=",
      "session=made-up-code",
      `session=${cashierId}`,
      `session=${changedCode}`,
    ];
    for (const falseCookie of falseCookies) {
      expectError(await request("GET", { cookie: falseCookie }), 401, "UNAUTHENTICATED");
      expectError(await request("DELETE", { cookie: falseCookie }), 401, "UNAUTHENTICATED");
    }

    expect((await request("GET", { cookie })).status).toBe(200);
  });

  test("AUTH-6: it lasts 12 hours and then stops working", async () => {
    const { cashierId, password } = await createCashier();
    const before = Date.now();
    const { cookie, expiresAt } = await openSession(cashierId, password);
    const after = Date.now();

    expect(Date.parse(expiresAt)).toBeGreaterThanOrEqual(before + 12 * HOUR);
    expect(Date.parse(expiresAt)).toBeLessThanOrEqual(after + 12 * HOUR);

    await expireSessionIn(cashierId, 60);
    expect((await request("GET", { cookie })).status).toBe(200);

    await expireSessionIn(cashierId, -1);
    expectError(await request("GET", { cookie }), 401, "UNAUTHENTICATED");
    expectError(await request("DELETE", { cookie }), 401, "UNAUTHENTICATED");
  });

  test("AUTH-6: using it does not extend it", async () => {
    const { cashierId, password } = await createCashier();
    const { cookie, expiresAt } = await openSession(cashierId, password);

    for (let i = 0; i < 2; i++) {
      const current = await request("GET", { cookie });
      expect(current.status).toBe(200);
      expect(current.body.expiresAt).toBe(expiresAt);
      expect(current.headers.getSetCookie()).toEqual([]);
    }

    const stored = await sessions.findOne({ _id: cashierId });
    expect(stored?.expiresAt.toISOString()).toBe(expiresAt);
  });

  test("AUTH-5: a second login replaces the first session", async () => {
    const { cashierId, password } = await createCashier();
    const first = await openSession(cashierId, password);
    const second = await openSession(cashierId, password);

    expectError(await request("GET", { cookie: first.cookie }), 401, "UNAUTHENTICATED");
    expect((await request("GET", { cookie: second.cookie })).status).toBe(200);
  });

  test("AUTH-13: after logging out, a copied cookie does not work", async () => {
    const { cashierId, password } = await createCashier();
    const { cookie } = await openSession(cashierId, password);

    const logout = await request("DELETE", { cookie });
    expect(logout.status).toBe(204);
    expect(logout.headers.getSetCookie()[0]).toMatch(/^session=;.*Max-Age=0/i);

    expectError(await request("GET", { cookie }), 401, "UNAUTHENTICATED");
  });

  test("AUTH-14: the cookie is hidden from page code and from other sites", async () => {
    const { cashierId, password } = await createCashier();
    const login = await logIn(cashierId, password);
    expect(login.status).toBe(201);

    const attributes = login.headers
      .getSetCookie()[0]
      ?.toLowerCase()
      .split(";")
      .map((part) => part.trim());
    expect(attributes).toEqual(
      expect.arrayContaining(["httponly", "samesite=strict", "path=/", "max-age=43200"]),
    );
  });

  test.each([
    ["https", true],
    ["http", false],
  ])("AUTH-14: behind a proxy that uses %s, Secure is %s", async (protocol, isSecure) => {
    const body = await createCashier();
    const headers = { "X-Forwarded-Proto": protocol };

    const login = await request("POST", { body, headers });
    expect(login.status).toBe(201);
    expect(/;\s*secure\s*(;|$)/i.test(login.headers.getSetCookie()[0] ?? "")).toBe(isSecure);
  });

  test("AUTH-15: passwords and session codes are not stored as they are", async () => {
    const { cashierId, password } = await createCashier();
    const wrongPassword = `wrong-${unknownCashierId()}`;
    expectError(await logIn(cashierId, wrongPassword), 401, "INVALID_CREDENTIALS");

    // Before the successful login, because that one may delete the count.
    const afterFailure = await readWholeDatabase();
    const { code } = await openSession(cashierId, password);
    const stored = afterFailure + (await readWholeDatabase());

    expect(stored).toContain(cashierId);
    // Not "not.toContain": on failure it would print the whole database.
    expect(stored.includes(wrongPassword)).toBe(false);
    expect(stored.includes(password)).toBe(false);
    expect(stored.includes(code)).toBe(false);

    const session = await sessions.findOne({ _id: cashierId });
    expect(session?.codeHash).toBe(createHash("sha256").update(code).digest("hex"));
  });
});

async function expectFailureToExpireInFiveMinutes(cashierId: string) {
  const before = Date.now();
  await failLogIn(cashierId, 1);
  const after = Date.now();

  const attempts = await loginAttempts.findOne({ _id: cashierId });
  // MongoDB only deletes documents whose field is a real date.
  expect(attempts?.expiresAt).toBeInstanceOf(Date);
  expect(attempts?.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 5 * MINUTE);
  expect(attempts?.expiresAt.getTime()).toBeLessThanOrEqual(after + 5 * MINUTE);
}

async function readWholeDatabase() {
  const collections = await db.collections();
  const documents = await Promise.all(collections.map((c) => c.find().toArray()));
  return JSON.stringify(documents);
}
