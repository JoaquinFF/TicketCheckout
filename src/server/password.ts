import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

// Only Node modules here: the seed command also uses this file, outside Next.js.
// The stored format is described in D-41, in docs/decisions.md.
const PARAMETERS = { N: 16384, r: 8, p: 5 };
const SALT_BYTES = 16;
const HASH_BYTES = 32;

// Stands in for the hash of a cashier that does not exist (AUTH-16).
// Both parts are random, so no password is known to match it.
const FAKE_HASH = format(randomBytes(SALT_BYTES), randomBytes(HASH_BYTES));

export async function hashPassword(password: string) {
  const salt = randomBytes(SALT_BYTES);
  return format(salt, await deriveKey(password, salt, HASH_BYTES, PARAMETERS));
}

// Without a stored hash it does the same work and always answers false.
export async function verifyPassword(password: string, storedHash: string | undefined) {
  const [algorithm, N, r, p, salt, hash] = (storedHash ?? FAKE_HASH).split("$");
  const expected = Buffer.from(hash ?? "", "base64url");
  // The length matters: an empty hash would match every password.
  if (algorithm !== "scrypt" || !salt || expected.length !== HASH_BYTES) {
    throw new Error("The stored password hash has an unknown format.");
  }

  const actual = await deriveKey(password, Buffer.from(salt, "base64url"), HASH_BYTES, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(actual, expected) && storedHash !== undefined;
}

function format(salt: Buffer, hash: Buffer) {
  const { N, r, p } = PARAMETERS;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

// Asynchronous, so a slow hash does not stop the other requests.
function deriveKey(password: string, salt: Buffer, length: number, options: ScryptOptions) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, length, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}
