import { MongoClient } from "mongodb";
import { API_URL, MONGODB_URI } from "./support";

// Runs once before all the tests, so a missing service gives one clear error.
export default async function setup() {
  try {
    await fetch(`${API_URL}/session`);
  } catch {
    throw new Error(`The app does not answer at ${API_URL}. Build and start it first.`);
  }

  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
  try {
    await client.db().command({ ping: 1 });
  } catch {
    throw new Error(`MongoDB does not answer at ${MONGODB_URI}. Run: docker compose up -d --wait`);
  } finally {
    await client.close();
  }
}
