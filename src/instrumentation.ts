// Runs once when the Next.js server starts (Node runtime only).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.SEED_ON_START === "true") {
    // Docker: create the demo users on first start (idempotent).
    const { seed } = await import("./server/seed");
    await seed().then(() => console.log("Demo users seeded")).catch((err) => console.error("Seeding failed", err));
  }
  if (process.env.DISABLE_JOBS !== "true") {
    const { startJobs } = await import("./server/jobs");
    startJobs();
  }
}
