import mongoose from "mongoose";
import { publicRoute } from "@/server/auth";

export const GET = publicRoute(async () => {
  await mongoose.connection.db?.admin().ping();
  return Response.json({ status: "ok" });
});
