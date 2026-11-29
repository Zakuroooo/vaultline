import mongoose from "mongoose";

// Cache the connection across hot reloads in dev and across route invocations.
// The cache is keyed by URI: if MONGODB_URI changes (e.g. .env.local edited while `next dev` runs),
// we reconnect instead of silently keeping the old database. (Root cause of the "admin can't log in" bug:
// the dev server kept a connection to an empty local Mongo while the seed script wrote to Atlas.)
const g = globalThis as unknown as { mongoConn?: Promise<typeof mongoose>; mongoUri?: string };

export async function connectDb(uri = process.env.MONGODB_URI): Promise<typeof mongoose> {
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (g.mongoConn && g.mongoUri !== uri) {
    const old = g.mongoConn;
    g.mongoConn = undefined;
    await old.then((m) => m.disconnect()).catch(() => {});
  }
  if (!g.mongoConn) {
    g.mongoUri = uri;
    g.mongoConn = mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 }).catch((err) => {
      g.mongoConn = undefined; // allow a retry on the next request
      throw err;
    });
  }
  return g.mongoConn;
}
