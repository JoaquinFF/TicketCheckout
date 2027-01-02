import { MongoServerError, ObjectId } from "mongodb";
import { getCollections, type ClosedShiftDoc, type OpenShiftDoc, type ShiftDoc } from "./db";

// Fixed until the manager role exists (OPEN-2).
export const ASSIGNED_FLOAT_CENTS = 10000;

const DUPLICATE_KEY = 11000;

export type OpenShift = ReturnType<typeof toOpenShift>;
export type ClosedShift = ReturnType<typeof toClosedShift>;

export type OpenShiftResult = { status: "opened"; shift: OpenShift } | { status: "already-open" };

export type CloseShiftResult =
  | { status: "closed"; shift: ClosedShift }
  | { status: "not-found" }
  | { status: "closed-with-another-count" };

export async function getOpenShift(cashierId: string): Promise<OpenShift | null> {
  const { shifts } = await getCollections();
  const shift = await shifts.findOne<OpenShiftDoc>({ cashierId, status: "open" });
  return shift && toOpenShift(shift);
}

// Another cashier's shift is not found, like one that does not exist (AUTH-8).
export async function getShift(
  cashierId: string,
  shiftId: string,
): Promise<OpenShift | ClosedShift | null> {
  const { shifts } = await getCollections();
  const shift = await shifts.findOne({ _id: new ObjectId(shiftId), cashierId });
  if (!shift) return null;
  return shift.status === "open" ? toOpenShift(shift) : toClosedShift(shift);
}

export async function openShift(
  cashierId: string,
  openingFloatCents: number,
): Promise<OpenShiftResult> {
  const { shifts } = await getCollections();
  const shift: OpenShiftDoc = {
    _id: new ObjectId(),
    cashierId,
    status: "open",
    openedAt: new Date(),
    assignedFloatCents: ASSIGNED_FLOAT_CENTS,
    openingFloatCents,
    openingDifferenceCents: openingFloatCents - ASSIGNED_FLOAT_CENTS,
    // There are no sales yet (CLOSE-2).
    expectedCashCents: openingFloatCents,
  };
  try {
    await shifts.insertOne(shift);
  } catch (error) {
    // The unique index decides, so requests that arrive together open only one (OPEN-1).
    if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) {
      return { status: "already-open" };
    }
    throw error;
  }
  return { status: "opened", shift: toOpenShift(shift) };
}

export async function closeShift(
  cashierId: string,
  shiftId: string,
  countedCashCents: number,
): Promise<CloseShiftResult> {
  const { shifts } = await getCollections();
  const ownShift = { _id: new ObjectId(shiftId), cashierId };

  // A single operation: the difference uses the expected cash of that very moment.
  const closed = await shifts.findOneAndUpdate(
    { ...ownShift, status: "open" },
    [
      {
        $set: {
          status: "closed",
          closedAt: new Date(),
          countedCashCents,
          differenceCents: { $subtract: [countedCashCents, "$expectedCashCents"] },
        },
      },
    ],
    { returnDocument: "after" },
  );
  if (closed?.status === "closed") return { status: "closed", shift: toClosedShift(closed) };

  // Nothing was written. A closed shift never changes, so reading it now is safe (CLOSE-5).
  const stored = await shifts.findOne(ownShift);
  if (!stored) return { status: "not-found" };
  if (stored.status === "open") throw new Error(`Shift ${shiftId} is open but was not closed.`);
  if (stored.countedCashCents !== countedCashCents) return { status: "closed-with-another-count" };
  return { status: "closed", shift: toClosedShift(stored) };
}

// Field by field, so the expected cash of an open shift is never returned (CLOSE-1).
function toOpenShift(shift: OpenShiftDoc) {
  return { ...openingFields(shift), status: shift.status };
}

function toClosedShift(shift: ClosedShiftDoc) {
  return {
    ...openingFields(shift),
    status: shift.status,
    closedAt: shift.closedAt,
    expectedCashCents: shift.expectedCashCents,
    countedCashCents: shift.countedCashCents,
    differenceCents: shift.differenceCents,
  };
}

function openingFields(shift: ShiftDoc) {
  return {
    id: shift._id.toHexString(),
    cashierId: shift.cashierId,
    openedAt: shift.openedAt,
    assignedFloatCents: shift.assignedFloatCents,
    openingFloatCents: shift.openingFloatCents,
    openingDifferenceCents: shift.openingDifferenceCents,
  };
}
