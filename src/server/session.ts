import { createHash, randomBytes } from "node:crypto";
import { getCollections } from "./db";
import { clearFailures, findBlock, recordFailure } from "./login-attempts";
import { verifyPassword } from "./password";

export const SESSION_SECONDS = 12 * 60 * 60;

export type Session = { cashierId: string; name: string; expiresAt: Date };

export type LogInResult =
  | { status: "logged-in"; code: string; session: Session }
  | { status: "invalid-credentials" }
  | { status: "blocked"; until: Date };

export async function logIn(cashierId: string, password: string): Promise<LogInResult> {
  // Only saves work. The writes below decide, because the ID can become
  // blocked while the password is being checked (D-43).
  const alreadyBlocked = await findBlock(cashierId);
  if (alreadyBlocked) return { status: "blocked", until: alreadyBlocked };

  const { cashiers, sessions } = await getCollections();
  const cashier = await cashiers.findOne({ _id: cashierId });
  // Also runs for an unknown ID, so both cases take the same time (AUTH-16).
  const isRight = await verifyPassword(password, cashier?.passwordHash);

  if (!cashier || !isRight) {
    const blocked = await recordFailure(cashierId);
    return blocked ? { status: "blocked", until: blocked } : { status: "invalid-credentials" };
  }

  const blocked = await clearFailures(cashierId);
  if (blocked) return { status: "blocked", until: blocked };

  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  // The cashier ID is the _id, so this replaces any previous session (AUTH-5).
  await sessions.replaceOne(
    { _id: cashierId },
    { codeHash: hashCode(code), expiresAt },
    { upsert: true },
  );
  return { status: "logged-in", code, session: { cashierId, name: cashier.name, expiresAt } };
}

export async function getSession(code: string): Promise<Session | null> {
  const { cashiers, sessions } = await getCollections();
  const session = await sessions.findOne(activeSession(code));
  if (!session) return null;

  const cashier = await cashiers.findOne({ _id: session._id });
  if (!cashier) return null;
  return { cashierId: cashier._id, name: cashier.name, expiresAt: session.expiresAt };
}

// Returns false if there was no valid session to end.
export async function logOut(code: string) {
  const { sessions } = await getCollections();
  const { deletedCount } = await sessions.deleteOne(activeSession(code));
  return deletedCount === 1;
}

function activeSession(code: string) {
  return { codeHash: hashCode(code), expiresAt: { $gt: new Date() } };
}

// A fast hash is enough: nobody can guess a random code (D-41).
function hashCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}
