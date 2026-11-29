// Runs once when the Next.js server starts. Starts the trash purge + orphan sweep timer (Node runtime only).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.DISABLE_JOBS !== "true") {
    const { startJobs } = await import("./server/jobs");
    startJobs();
  }
}
