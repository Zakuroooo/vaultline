import mongoose from "mongoose";

// Cache the connection across hot reloads in dev and across route invocations.
const g = globalThis as unknown as { mongoConn?: Promise<typeof mongoose> };

export function connectDb(uri = process.env.MONGODB_URI): Promise<typeof mongoose> {
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (!g.mongoConn) {
    g.mongoConn = mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 }).catch((err) => {
      g.mongoConn = undefined; // allow a retry on the next request
      throw err;
    });
  }
  return g.mongoConn;
}
