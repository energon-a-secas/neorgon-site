import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("Prune expired admin authentication records", { minutes: 5 }, internal.authDb.prune, {});
export default crons;
