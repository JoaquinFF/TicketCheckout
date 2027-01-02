import { scryptSync } from "node:crypto";
import { hashPassword, verifyPassword } from "@/server/password";

test("AUTH-15: the hash has the format of D-41", async () => {
  const hash = await hashPassword("demo-password");
  expect(hash).toMatch(/^scrypt\$16384\$8\$5\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
});

test("the same password gets a different salt each time", async () => {
  expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
});

test("only the exact password matches", async () => {
  const password = " Contraseña 🚆 ";
  const hash = await hashPassword(password);

  expect(await verifyPassword(password, hash)).toBe(true);
  expect(await verifyPassword(password.trim(), hash)).toBe(false);
  expect(await verifyPassword(password.toLowerCase(), hash)).toBe(false);
  expect(await verifyPassword(password.normalize("NFD"), hash)).toBe(false);
});

test("a hash made with other parameters still works", async () => {
  const salt = Buffer.from("0123456789abcdef");
  const key = scryptSync("old", salt, 32, { N: 1024, r: 4, p: 1 });
  const hash = `scrypt$1024$4$1$${salt.toString("base64url")}$${key.toString("base64url")}`;

  expect(await verifyPassword("old", hash)).toBe(true);
  expect(await verifyPassword("new", hash)).toBe(false);
});

test("without a stored hash, no password matches", async () => {
  expect(await verifyPassword("anything", undefined)).toBe(false);
});

test.each([
  ["plain text", "plain-text"],
  ["a hash that decodes to 0 bytes", "scrypt$16384$8$5$AAAAAAAAAAAAAAAAAAAAAA$!!"],
  ["a hash of 31 bytes", `scrypt$16384$8$5$AAAAAAAAAAAAAAAAAAAAAA$${"A".repeat(42)}`],
])("stored as %s, it is an error and never a match", async (_name, storedHash) => {
  await expect(verifyPassword("anything", storedHash)).rejects.toThrow("unknown format");
});
