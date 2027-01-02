import { MongoClient, type ObjectId } from "mongodb";

// Names and formats: D-41 in docs/decisions.md.
export type CashierDoc = { _id: string; name: string; passwordHash: string };
export type SessionDoc = { _id: string; codeHash: string; expiresAt: Date };
export type LoginAttemptsDoc = { _id: string; failures: number; expiresAt: Date };

type ShiftFields = {
  _id: ObjectId;
  cashierId: string;
  openedAt: Date;
  assignedFloatCents: number;
  openingFloatCents: number;
  openingDifferenceCents: number;
  // Stored from the start, but never returned while the shift is open (CLOSE-1).
  expectedCashCents: number;
};
export type OpenShiftDoc = ShiftFields & { status: "open" };
export type ClosedShiftDoc = ShiftFields & {
  status: "closed";
  closedAt: Date;
  countedCashCents: number;
  differenceCents: number;
};
export type ShiftDoc = OpenShiftDoc | ClosedShiftDoc;

type Collections = Awaited<ReturnType<typeof connect>>;

let connection: Promise<Collections> | undefined;

// Connects on first use, so building the app does not need a database.
export function getCollections() {
  connection ??= connect().catch((error) => {
    // The next request tries again, instead of failing until a restart.
    connection = undefined;
    throw error;
  });
  return connection;
}

async function connect() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set.");

  // Without a database, fails before the screen stops waiting (10 seconds).
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = client.db();
    const sessions = db.collection<SessionDoc>("sessions");
    const loginAttempts = db.collection<LoginAttemptsDoc>("loginAttempts");
    const shifts = db.collection<ShiftDoc>("shifts");
    // Indexes are created only on the first connection. After deleting the
    // database or a collection, restart the app, or OPEN-1 is not enforced.
    // MongoDB deletes each count when its date passes (AUTH-17).
    await loginAttempts.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    // Every request looks for its session by this field.
    await sessions.createIndex({ codeHash: 1 });
    // One open shift per cashier, and any number of closed ones (OPEN-1).
    await shifts.createIndex(
      { cashierId: 1 },
      { unique: true, partialFilterExpression: { status: "open" } },
    );

    return {
      cashiers: db.collection<CashierDoc>("cashiers"),
      sessions,
      loginAttempts,
      shifts,
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}
