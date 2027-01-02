import {
  client,
  createCashier,
  expectError,
  expireSessionIn,
  openSession,
  request,
} from "./support";

const ASSIGNED = 10000;
const MAXIMUM = 10_000_000;
const UNKNOWN_SHIFT = "f".repeat(24);

const INVALID_AMOUNTS: [string, unknown][] = [
  ["missing", undefined],
  ["negative", -1],
  ["decimal", 100.5],
  ["sent as text", "10000"],
  ["over 100,000.00 euro", MAXIMUM + 1],
];

type Cashier = Awaited<ReturnType<typeof createLoggedInCashier>>;

afterAll(() => client.close());

describe("every shift route", () => {
  test.each([
    ["GET", "/shifts/current"],
    ["POST", "/shifts"],
    ["GET", `/shifts/${UNKNOWN_SHIFT}`],
    ["POST", `/shifts/${UNKNOWN_SHIFT}/close`],
  ])("AUTH-1: %s %s needs a session", async (method, path) => {
    expectError(await request(method, { path }), 401, "UNAUTHENTICATED");
  });
});

describe("opening a shift", () => {
  test("OPEN-2, OPEN-3: without an open shift, the assigned float is 100.00 euro", async () => {
    await expectNoOpenShift(await createLoggedInCashier());
  });

  test.each([
    ["the assigned float", ASSIGNED, 0],
    ["less cash", 9950, -50],
    ["more cash", 10020, 20],
    ["no cash", 0, -10000],
    ["exactly 100,000.00 euro", MAXIMUM, 9_990_000],
  ])("OPEN-3, OPEN-4, OPEN-5: opens with %s", async (_name, openingFloatCents, difference) => {
    const cashier = await createLoggedInCashier();
    const opened = await open(cashier, openingFloatCents);

    expect(opened.status).toBe(201);
    // The exact fields, so the expected cash cannot be there (CLOSE-1).
    expect(opened.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      cashierId: cashier.cashierId,
      status: "open",
      openedAt: expect.any(String),
      assignedFloatCents: ASSIGNED,
      openingFloatCents,
      openingDifferenceCents: difference,
    });
    expect(Math.abs(Date.now() - Date.parse(opened.body.openedAt))).toBeLessThan(60_000);
  });

  test.each(INVALID_AMOUNTS)(
    "OPEN-4, MONEY-1: an opening float that is %s opens nothing",
    async (_name, amount) => {
      const cashier = await createLoggedInCashier();
      expectError(await open(cashier, amount), 400, "INVALID_REQUEST");
      await expectNoOpenShift(cashier);
    },
  );

  test("contract: an extra field opens nothing", async () => {
    const cashier = await createLoggedInCashier();
    const { cashierId, cookie } = cashier;
    const body = { cashierId, openingFloatCents: ASSIGNED, assignedFloatCents: 0 };

    expectError(await request("POST", { path: "/shifts", cookie, body }), 400, "INVALID_REQUEST");
    await expectNoOpenShift(cashier);
  });

  test("OPEN-1: a second shift is rejected and the first does not change", async () => {
    const cashier = await createLoggedInCashier();
    const first = await open(cashier, 9950);
    expect(first.status).toBe(201);

    expectError(await open(cashier, 20000), 409, "SHIFT_ALREADY_OPEN");
    expect((await current(cashier)).body.shift).toEqual(first.body);
  });

  test("OPEN-1: 5 requests at the same time open only one shift", async () => {
    const cashier = await createLoggedInCashier();
    const amounts = [1, 2, 3, 4, 5];
    const answers = await Promise.all(amounts.map((amount) => open(cashier, amount)));

    const opened = answers.filter(({ status }) => status === 201);
    const rejected = answers.filter(({ status }) => status !== 201);
    expect(opened).toHaveLength(1);
    for (const answer of rejected) expectError(answer, 409, "SHIFT_ALREADY_OPEN");
    expect((await current(cashier)).body.shift).toEqual(opened[0]?.body);
  });

  test("OPEN-6: a screen that shows another cashier opens nothing", async () => {
    const shown = await createLoggedInCashier();
    const logged = await createLoggedInCashier();

    const answer = await open({ ...logged, cashierId: shown.cashierId }, ASSIGNED);
    expectError(answer, 409, "SESSION_CHANGED");
    await expectNoOpenShift(shown);
    await expectNoOpenShift(logged);
  });
});

describe("recovering a shift", () => {
  test("AUTH-7: it is still open after logging out and in again", async () => {
    const cashier = await createLoggedInCashier();
    const opened = await open(cashier, 9950);
    expect(opened.status).toBe(201);

    expect((await request("DELETE", { cookie: cashier.cookie })).status).toBe(204);
    expect((await current(await logInAgain(cashier))).body).toEqual({
      assignedFloatCents: ASSIGNED,
      shift: opened.body,
    });
  });

  test("AUTH-7: it is still open after the session expires", async () => {
    const cashier = await createLoggedInCashier();
    const opened = await open(cashier, 9950);
    expect(opened.status).toBe(201);

    await expireSessionIn(cashier.cashierId, -1);
    expectError(await current(cashier), 401, "UNAUTHENTICATED");
    expect((await current(await logInAgain(cashier))).body.shift).toEqual(opened.body);
  });

  test("AUTH-8: another cashier cannot see it or close it", async () => {
    const owner = await createLoggedInCashier();
    const other = await createLoggedInCashier();
    const opened = await open(owner, ASSIGNED);
    expect(opened.status).toBe(201);
    const { id } = opened.body;

    const seen = await read(other, id);
    expectError(seen, 404, "SHIFT_NOT_FOUND");
    expect(seen.body).toEqual((await read(other, UNKNOWN_SHIFT)).body);

    const closed = await close(other, id, 0);
    expectError(closed, 404, "SHIFT_NOT_FOUND");
    expect(closed.body).toEqual((await close(other, UNKNOWN_SHIFT, 0)).body);

    await expectNoOpenShift(other);
    expect((await read(owner, id)).body).toEqual(opened.body);
  });

  test("CLOSE-1: while it is open, no answer shows the expected cash", async () => {
    const cashier = await createLoggedInCashier();
    const opened = await open(cashier, 9950);
    expect(opened.status).toBe(201);

    const answers = [opened, await current(cashier), await read(cashier, opened.body.id)];
    for (const { body } of answers) expect(JSON.stringify(body)).not.toMatch(/expected/i);
    // Both are the same shift, field by field.
    expect(answers[1]?.body.shift).toEqual(opened.body);
    expect(answers[2]?.body).toEqual(opened.body);
  });
});

describe("closing a shift", () => {
  test.each([
    ["is right", 9950, 0],
    ["is missing money", 9900, -50],
    ["has too much money", 10000, 50],
    ["is empty", 0, -9950],
    ["has exactly 100,000.00 euro", MAXIMUM, 9_990_050],
  ])(
    "CLOSE-2, CLOSE-3, CLOSE-4, CLOSE-7: the balance when the drawer %s",
    async (_name, countedCashCents, differenceCents) => {
      const cashier = await createLoggedInCashier();
      const opened = await open(cashier, 9950);
      expect(opened.status).toBe(201);

      const closed = await close(cashier, opened.body.id, countedCashCents);
      expect(closed.status).toBe(200);
      expect(closed.body).toEqual({
        ...opened.body,
        status: "closed",
        closedAt: expect.any(String),
        expectedCashCents: 9950,
        countedCashCents,
        differenceCents,
      });
      expect(Date.parse(closed.body.closedAt)).toBeGreaterThanOrEqual(
        Date.parse(opened.body.openedAt),
      );
      expect((await read(cashier, opened.body.id)).body).toEqual(closed.body);
    },
  );

  test.each(INVALID_AMOUNTS)(
    "CLOSE-1, MONEY-1: counted cash that is %s does not close it",
    async (_name, amount) => {
      const cashier = await createLoggedInCashier();
      const opened = await open(cashier, ASSIGNED);
      expect(opened.status).toBe(201);

      expectError(await close(cashier, opened.body.id, amount), 400, "INVALID_REQUEST");
      expect((await read(cashier, opened.body.id)).body).toEqual(opened.body);
    },
  );

  test("contract: an extra field does not close it", async () => {
    const cashier = await createLoggedInCashier();
    const opened = await open(cashier, ASSIGNED);
    expect(opened.status).toBe(201);

    const answer = await request("POST", {
      path: `/shifts/${opened.body.id}/close`,
      cookie: cashier.cookie,
      body: { countedCashCents: ASSIGNED, expectedCashCents: 0 },
    });
    expectError(answer, 400, "INVALID_REQUEST");
    expect((await read(cashier, opened.body.id)).body).toEqual(opened.body);
  });

  test("CLOSE-7: repeating the close with the same count returns the same balance", async () => {
    const cashier = await createLoggedInCashier();
    const { id } = (await open(cashier, 9950)).body;
    const first = await close(cashier, id, 9900);
    expect(first.status).toBe(200);

    const second = await close(cashier, id, 9900);
    expect(second.status).toBe(200);
    // Includes closedAt: the shift was not closed again.
    expect(second.body).toEqual(first.body);
    expect((await read(cashier, id)).body).toEqual(first.body);
  });

  test("CLOSE-7: 5 closes at the same time with the same count give one balance", async () => {
    const cashier = await createLoggedInCashier();
    const { id } = (await open(cashier, 9950)).body;
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => close(cashier, id, 9900)));

    const stored = await read(cashier, id);
    expect(stored.body.status).toBe("closed");
    for (const { status, body } of answers) {
      expect({ status, body }).toEqual({ status: 200, body: stored.body });
    }
  });

  test("AUTH-8: another cashier cannot get the balance of a closed shift", async () => {
    const owner = await createLoggedInCashier();
    const other = await createLoggedInCashier();
    const { id } = (await open(owner, ASSIGNED)).body;
    expect((await close(owner, id, 9900)).status).toBe(200);

    expectError(await read(other, id), 404, "SHIFT_NOT_FOUND");
    expectError(await close(other, id, 9900), 404, "SHIFT_NOT_FOUND");
  });

  test("CLOSE-7, CLOSE-10: the balance can be read after logging out and in again", async () => {
    const cashier = await createLoggedInCashier();
    const { id } = (await open(cashier, ASSIGNED)).body;
    const closed = await close(cashier, id, 9900);
    expect(closed.status).toBe(200);

    expect((await request("DELETE", { cookie: cashier.cookie })).status).toBe(204);
    const recovered = await read(await logInAgain(cashier), id);
    expect(recovered.status).toBe(200);
    expect(recovered.body).toEqual(closed.body);
  });

  test("CLOSE-5, CLOSE-7: closing again with another count is an error and changes nothing", async () => {
    const cashier = await createLoggedInCashier();
    const { id } = (await open(cashier, ASSIGNED)).body;
    const first = await close(cashier, id, 9000);
    expect(first.status).toBe(200);

    expectError(await close(cashier, id, ASSIGNED), 409, "SHIFT_CLOSED");
    expect((await read(cashier, id)).body).toEqual(first.body);
  });

  test("CLOSE-5, CLOSE-7: of 5 closes at the same time, only one counts", async () => {
    const cashier = await createLoggedInCashier();
    const { id } = (await open(cashier, ASSIGNED)).body;
    const amounts = [1, 2, 3, 4, 5];
    const answers = await Promise.all(amounts.map((amount) => close(cashier, id, amount)));

    const closed = answers.filter(({ status }) => status === 200);
    const rejected = answers.filter(({ status }) => status !== 200);
    expect(closed).toHaveLength(1);
    for (const answer of rejected) expectError(answer, 409, "SHIFT_CLOSED");
    expect((await read(cashier, id)).body).toEqual(closed[0]?.body);
  });

  test("OPEN-1: after closing, another shift can be opened", async () => {
    const cashier = await createLoggedInCashier();
    const { id } = (await open(cashier, ASSIGNED)).body;
    expect((await close(cashier, id, ASSIGNED)).status).toBe(200);
    await expectNoOpenShift(cashier);

    const second = await open(cashier, ASSIGNED);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(id);
    expect((await read(cashier, id)).body.status).toBe("closed");
  });
});

test("API-1: opening and closing accept only JSON of up to 4096 bytes", async () => {
  const cashier = await createLoggedInCashier();
  const { cashierId, cookie } = cashier;
  const text = { "Content-Type": "text/plain" };

  const path = "/shifts";
  const opening = JSON.stringify({ cashierId, openingFloatCents: ASSIGNED });
  const openingAsText = await request("POST", { path, cookie, body: opening, headers: text });
  expectError(openingAsText, 400, "INVALID_REQUEST");
  const openingTooLarge = await request("POST", { path, cookie, body: opening.padEnd(4097) });
  expectError(openingTooLarge, 400, "INVALID_REQUEST");
  await expectNoOpenShift(cashier);

  const opened = await request("POST", { path, cookie, body: opening.padEnd(4096) });
  expect(opened.status).toBe(201);

  const closePath = `/shifts/${opened.body.id}/close`;
  const closing = JSON.stringify({ countedCashCents: ASSIGNED });
  const closingAsText = await request("POST", {
    path: closePath,
    cookie,
    body: closing,
    headers: text,
  });
  expectError(closingAsText, 400, "INVALID_REQUEST");
  const closingTooLarge = await request("POST", {
    path: closePath,
    cookie,
    body: closing.padEnd(4097),
  });
  expectError(closingTooLarge, 400, "INVALID_REQUEST");
  expect((await read(cashier, opened.body.id)).body.status).toBe("open");

  const closed = await request("POST", { path: closePath, cookie, body: closing.padEnd(4096) });
  expect(closed.status).toBe(200);
});

async function createLoggedInCashier() {
  const { cashierId, password } = await createCashier();
  const { cookie } = await openSession(cashierId, password);
  return { cashierId, password, cookie };
}

async function logInAgain(cashier: Cashier): Promise<Cashier> {
  const { cookie } = await openSession(cashier.cashierId, cashier.password);
  return { ...cashier, cookie };
}

function current({ cookie }: Cashier) {
  return request("GET", { path: "/shifts/current", cookie });
}

function open({ cashierId, cookie }: Cashier, openingFloatCents: unknown) {
  return request("POST", { path: "/shifts", cookie, body: { cashierId, openingFloatCents } });
}

function read({ cookie }: Cashier, shiftId: string) {
  return request("GET", { path: `/shifts/${shiftId}`, cookie });
}

function close({ cookie }: Cashier, shiftId: string, countedCashCents: unknown) {
  return request("POST", { path: `/shifts/${shiftId}/close`, cookie, body: { countedCashCents } });
}

async function expectNoOpenShift(cashier: Cashier) {
  const { status, body } = await current(cashier);
  expect({ status, body }).toEqual({
    status: 200,
    body: { assignedFloatCents: ASSIGNED, shift: null },
  });
}
