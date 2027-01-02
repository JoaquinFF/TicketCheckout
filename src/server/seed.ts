import { MongoClient } from "mongodb";
import type { CashierDoc } from "./db.ts";
import { hashPassword } from "./password.ts";

// Run with "npm run db:seed". Node runs this file directly, outside Next.js,
// so its imports need the .ts extension and cannot use "@/" (D-46).

// Fictional cashiers. These passwords are public and only for the demo (D-39).
const CASHIERS = [
  { id: "cashier-1", name: "Robin Example", password: "demo-robin" },
  { id: "cashier-2", name: "Sam Example", password: "demo-sam" },
];

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI is not set. Copy .env.example to .env.local.");

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
try {
  const cashiers = client.db().collection<CashierDoc>("cashiers");
  for (const { id, name, password } of CASHIERS) {
    const passwordHash = await hashPassword(password);
    // Replaces the cashier, so running it again restores the demo password.
    await cashiers.replaceOne({ _id: id }, { name, passwordHash }, { upsert: true });
    console.log(`${id} (${name}), password: ${password}`);
  }
} finally {
  await client.close();
}
