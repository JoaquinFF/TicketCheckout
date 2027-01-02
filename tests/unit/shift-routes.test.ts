import { NextRequest } from "next/server";
import { GET as getShiftRoute } from "@/app/api/shifts/[shiftId]/route";
import { POST as closeRoute } from "@/app/api/shifts/[shiftId]/close/route";
import { GET as currentRoute } from "@/app/api/shifts/current/route";
import { POST as openRoute } from "@/app/api/shifts/route";
import { getSession } from "@/server/session";
import { closeShift, getOpenShift, getShift, openShift } from "@/server/shifts";

jest.mock("@/server/session", () => ({ getSession: jest.fn() }));
jest.mock("@/server/shifts", () => ({
  closeShift: jest.fn(),
  getOpenShift: jest.fn(),
  getShift: jest.fn(),
  openShift: jest.fn(),
}));

const SHIFT_ID = "65a000000000000000000001";
const MALFORMED_IDS = [
  ["too short", "a".repeat(23)],
  ["too long", "a".repeat(25)],
  ["in uppercase", "A".repeat(24)],
  ["not hexadecimal", "g".repeat(24)],
] as const;

// Every later check also fails, so each test shows which error comes first.
beforeEach(() => {
  jest.resetAllMocks();
  const session = { cashierId: "cashier-1", name: "Robin", expiresAt: new Date() };
  jest.mocked(getSession).mockResolvedValue(session);
  jest.mocked(openShift).mockResolvedValue({ status: "already-open" });
  jest.mocked(getShift).mockResolvedValue(null);
  jest.mocked(closeShift).mockResolvedValue({ status: "not-found" });
});

describe("without a session, an invalid request is still UNAUTHENTICATED", () => {
  beforeEach(() => jest.mocked(getSession).mockResolvedValue(null));
  afterEach(expectNoShiftOperation);

  test("current", async () => {
    await expectError(currentRoute(get(), undefined), 401, "UNAUTHENTICATED");
  });
  test("open", async () => {
    await expectError(openRoute(post({}), undefined), 401, "UNAUTHENTICATED");
  });
  test("read", async () => {
    await expectError(getShiftRoute(get(), context("bad")), 401, "UNAUTHENTICATED");
  });
  test("close", async () => {
    await expectError(closeRoute(post({}), context("bad")), 401, "UNAUTHENTICATED");
  });
});

describe("opening", () => {
  test("an invalid request comes before another cashier", async () => {
    const body = { cashierId: "cashier-2", openingFloatCents: -1 };
    await expectError(openRoute(post(body), undefined), 400, "INVALID_REQUEST");
    expectNoShiftOperation();
  });

  test("OPEN-6: another cashier comes before an open shift", async () => {
    const body = { cashierId: "cashier-2", openingFloatCents: 0 };
    await expectError(openRoute(post(body), undefined), 409, "SESSION_CHANGED");
    expectNoShiftOperation();
  });

  test("OPEN-1: an open shift is reported last", async () => {
    const body = { cashierId: "cashier-1", openingFloatCents: 0 };
    await expectError(openRoute(post(body), undefined), 409, "SHIFT_ALREADY_OPEN");
  });
});

describe("reading and closing", () => {
  test.each(MALFORMED_IDS)("a shift ID that is %s is invalid", async (_name, shiftId) => {
    const closing = post({ countedCashCents: 0 });
    await expectError(getShiftRoute(get(), context(shiftId)), 400, "INVALID_REQUEST");
    await expectError(closeRoute(closing, context(shiftId)), 400, "INVALID_REQUEST");
    expectNoShiftOperation();
  });

  test("an invalid count comes before a shift that is not found", async () => {
    const closing = post({ countedCashCents: -1 });
    await expectError(closeRoute(closing, context(SHIFT_ID)), 400, "INVALID_REQUEST");
    expectNoShiftOperation();
  });

  test("a shift that is not found", async () => {
    const closing = post({ countedCashCents: 0 });
    await expectError(getShiftRoute(get(), context(SHIFT_ID)), 404, "SHIFT_NOT_FOUND");
    await expectError(closeRoute(closing, context(SHIFT_ID)), 404, "SHIFT_NOT_FOUND");
  });

  test("CLOSE-7: a shift closed with another count", async () => {
    jest.mocked(closeShift).mockResolvedValue({ status: "closed-with-another-count" });
    const closing = post({ countedCashCents: 0 });
    await expectError(closeRoute(closing, context(SHIFT_ID)), 409, "SHIFT_CLOSED");
  });
});

function get() {
  return new NextRequest("http://localhost/api/shifts");
}

function post(body: unknown) {
  return new NextRequest("http://localhost/api/shifts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function context(shiftId: string) {
  return { params: Promise.resolve({ shiftId }) };
}

async function expectError(answer: Promise<Response>, status: number, code: string) {
  const response = await answer;
  expect({ status: response.status, body: await response.json() }).toEqual({
    status,
    body: { error: { code, message: expect.any(String) } },
  });
}

function expectNoShiftOperation() {
  for (const operation of [closeShift, getOpenShift, getShift, openShift]) {
    expect(operation).not.toHaveBeenCalled();
  }
}
