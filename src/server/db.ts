import { MongoClient } from "mongodb";

// Names and formats: D-41 in docs/decisions.md.
export type CashierDoc = { _id: string; name: string; passwordHash: string };
export type SessionDoc = { _id: string; codeHash: string; expiresAt: Date };
export type LoginAttemptsDoc = { _id: string; failures: number; expiresAt: Date };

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

  const client = new MongoClient(uri);
  try {
    const db = client.db();
    const sessions = db.collection<SessionDoc>("sessions");
    const loginAttempts = db.collection<LoginAttemptsDoc>("loginAttempts");
    // MongoDB deletes each count when its date passes (AUTH-17).
    await loginAttempts.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    // Every request looks for its session by this field.
    await sessions.createIndex({ codeHash: 1 });

    return {
      cashiers: db.collection<CashierDoc>("cashiers"),
      sessions,
      loginAttempts,
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}
