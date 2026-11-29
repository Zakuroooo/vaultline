/** Usage: npm run seed   (reads MONGODB_URI, STORAGE_DIR, SEED_PASSWORD from .env.local) */
import mongoose from "mongoose";
import { DEMO_USERS, seed } from "../src/server/seed";

export { seed };

seed()
  .then(() => {
    console.log("Seeded users:", DEMO_USERS.map((u) => `${u.email} (${u.role})`).join(", "));
    return mongoose.disconnect();
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
