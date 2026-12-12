import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const options = v.optional(
  v.object({ left: v.string(), right: v.string() }),
);
export default defineSchema({
  matches: defineTable({
    owner: v.id("players"),
    other: v.id("players"),
    day: v.number(),
    score: v.number(),
    total: v.optional(v.number()),
  })
    .index("owner", ["owner", "day"])
    .index("pair", ["owner", "day", "other"]),
  players: defineTable({
    key: v.string(),
    lastSubmit: v.optional(v.number()),
    submitWindow: v.optional(v.number()),
    submitCount: v.optional(v.number()),
  }).index("key", ["key"]),
  activity: defineTable({
    poll: v.id("referendums"),
    day: v.number(),
    count: v.number(),
  })
    .index("poll", ["day", "poll"])
    .index("by_poll", ["poll"])
    .index("rank", ["day", "count"]),
  rounds: defineTable({
    attached: v.optional(v.boolean()),
    polls: v.optional(v.array(v.id("referendums"))),
    day: v.number(),
    questions: v.array(
      v.object({
        topic: v.optional(v.string()),
        options,
        text: v.string(),
      }),
    ),
    guessTotals: v.array(v.number()),
    guessCounts: v.array(v.number()),
    nextDay: v.number(),
    week: v.number(),
    bins: v.array(v.number()),
    yes: v.array(v.number()),
    n: v.number(),
    visits: v.number(),
    starts: v.number(),
    shares: v.number(),
    invited: v.number(),
    converted: v.number(),
  })
    .index("day", ["day"])
    .index("attached", ["attached"]),
  plays: defineTable({
    indexed: v.optional(v.boolean()),
    player: v.id("players"),
    day: v.number(),
    choices: v.array(v.boolean()),
    predictions: v.array(v.number()),
    invite: v.optional(v.string()),
    ref: v.optional(v.id("plays")),
    shared: v.optional(v.boolean()),
    late: v.optional(v.boolean()),
  })
    .index("indexed", ["indexed"])
    .index("player", ["player", "day"])
    .index("invite", ["invite"])
    .index("ref", ["ref"]),
  limits: defineTable({ minute: v.number(), n: v.number() }).index("minute", [
    "minute",
  ]),
  adminLimits: defineTable({ minute: v.number(), n: v.number() }).index(
    "minute",
    ["minute"],
  ),
  adminSessions: defineTable({
    tokenHash: v.string(),
    expiresAt: v.number(),
  })
    .index("tokenHash", ["tokenHash"])
    .index("expiresAt", ["expiresAt"]),
  referendums: defineTable({
    dailyKey: v.optional(v.string()),
    source: v.optional(v.union(v.literal("community"), v.literal("daily"))),
    featuredDay: v.optional(v.number()),
    topic: v.optional(v.string()),
    total: v.optional(v.number()),
    agreeRate: v.optional(v.number()),
    disagreeRate: v.optional(v.number()),
    closeness: v.optional(v.number()),
    options,
    question: v.string(),
    createdAt: v.number(),
    closesAt: v.number(),
    status: v.union(v.literal("active"), v.literal("historic")),
    yesCount: v.number(),
    noCount: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_status_createdAt", ["status", "createdAt"])
    .index("by_createdAt", ["createdAt"])
    .index("by_source_createdAt", ["source", "createdAt"])
    .index("by_graduation", ["source", "featuredDay", "total"])
    .index("by_closesAt", ["closesAt"])
    .index("dailyKey", ["dailyKey"])
    .index("total", ["total"])
    .index("agreeRate", ["agreeRate", "total"])
    .index("disagreeRate", ["disagreeRate", "total"])
    .index("closeness", ["closeness", "total"])
    .searchIndex("search", {
      searchField: "question",
      filterFields: ["status", "source"],
    }),
  votes: defineTable({
    referendumId: v.id("referendums"),
    voterKey: v.string(),
    choice: v.union(v.literal("yes"), v.literal("no")),
    createdAt: v.number(),
  })
    .index("by_referendum", ["referendumId"])
    .index("by_referendum_voter", ["referendumId", "voterKey"]),
});
