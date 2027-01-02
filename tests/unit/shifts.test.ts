import { MongoServerError, ObjectId } from "mongodb";
import { getCollections, type ClosedShiftDoc, type OpenShiftDoc } from "@/server/db";
import { closeShift, getOpenShift, getShift, openShift } from "@/server/shifts";

jest.mock("@/server/db", () => ({ getCollections: jest.fn() }));

const SHIFT_ID = "65a000000000000000000001";

const OPEN: OpenShiftDoc = {
  _id: new ObjectId(SHIFT_ID),
  cashierId: "cashier-1",
  status: "open",
  openedAt: new Date("2027-01-04T08:00:00.000Z"),
  assignedFloatCents: 10000,
  openingFloatCents: 9950,
  openingDifferenceCents: -50,
  expectedCashCents: 9950,
};

const CLOSED: ClosedShiftDoc = {
  ...OPEN,
  status: "closed",
  closedAt: new Date("2027-01-04T16:00:00.000Z"),
  countedCashCents: 9940,
  differenceCents: -10,
};

// Only these operations exist, so any other write would fail the test.
const shifts = { findOne: jest.fn(), findOneAndUpdate: jest.fn(), insertOne: jest.fn() };

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getCollections).mockResolvedValue({ shifts } as never);
});

test("CLOSE-7: repeating the close returns the stored balance and writes nothing else", async () => {
  shifts.findOneAndUpdate.mockResolvedValue(null);
  shifts.findOne.mockResolvedValue(CLOSED);

  expect(await closeShift("cashier-1", SHIFT_ID, 9940)).toEqual({
    status: "closed",
    shift: {
      id: SHIFT_ID,
      cashierId: "cashier-1",
      status: "closed",
      openedAt: CLOSED.openedAt,
      assignedFloatCents: 10000,
      openingFloatCents: 9950,
      openingDifferenceCents: -50,
      closedAt: CLOSED.closedAt,
      expectedCashCents: 9950,
      countedCashCents: 9940,
      differenceCents: -10,
    },
  });

  // The only write attempted needs an open shift, so it found nothing.
  expect(shifts.findOneAndUpdate).toHaveBeenCalledTimes(1);
  expect(shifts.findOneAndUpdate.mock.calls[0][0]).toEqual({
    _id: CLOSED._id,
    cashierId: "cashier-1",
    status: "open",
  });
  expect(shifts.insertOne).not.toHaveBeenCalled();
  // The shift is read only after that attempt, never before.
  expect(shifts.findOne).toHaveBeenCalledTimes(1);
  expect(shifts.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
    shifts.findOne.mock.invocationCallOrder[0]!,
  );
});

test("CLOSE-7: another count does not return the balance", async () => {
  shifts.findOneAndUpdate.mockResolvedValue(null);
  shifts.findOne.mockResolvedValue(CLOSED);

  expect(await closeShift("cashier-1", SHIFT_ID, 9950)).toEqual({
    status: "closed-with-another-count",
  });
});

test("AUTH-8: another cashier's closed shift is not found, even with another count", async () => {
  shifts.findOneAndUpdate.mockResolvedValue(null);
  // Like the database: it finds the shift only if the filter names its owner.
  shifts.findOne.mockImplementation(async ({ cashierId }) =>
    cashierId === undefined || cashierId === CLOSED.cashierId ? CLOSED : null,
  );

  expect(await closeShift("cashier-2", SHIFT_ID, 0)).toEqual({ status: "not-found" });
  expect(await closeShift("cashier-2", SHIFT_ID, 9940)).toEqual({ status: "not-found" });
  expect(await getShift("cashier-2", SHIFT_ID)).toBeNull();
});

test("a shift that was not closed but is still open is an unexpected error", async () => {
  shifts.findOneAndUpdate.mockResolvedValue(null);
  shifts.findOne.mockResolvedValue(OPEN);

  await expect(closeShift("cashier-1", SHIFT_ID, 9950)).rejects.toThrow("was not closed");
});

test("OPEN-1: only a duplicate key means that a shift is already open", async () => {
  shifts.insertOne.mockRejectedValueOnce(new MongoServerError({ message: "dup", code: 11000 }));
  expect(await openShift("cashier-1", 9950)).toEqual({ status: "already-open" });

  const failure = new MongoServerError({ message: "other", code: 1 });
  shifts.insertOne.mockRejectedValueOnce(failure);
  await expect(openShift("cashier-1", 9950)).rejects.toBe(failure);
});

test("CLOSE-1: an open shift never includes the expected cash", async () => {
  shifts.findOne.mockResolvedValue(OPEN);

  const answers = [
    await openShift("cashier-1", 9950),
    await getOpenShift("cashier-1"),
    await getShift("cashier-1", SHIFT_ID),
  ];
  for (const answer of answers) {
    expect(answer).not.toBeNull();
    expect(JSON.stringify(answer)).not.toMatch(/expected/i);
  }
});
