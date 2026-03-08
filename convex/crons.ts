import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "maintain referendums",
  { minutes: 1 },
  internal.referendums.maintainInternal,
  {}
);

export default crons;
