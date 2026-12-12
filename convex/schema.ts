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
  })
    .index("owner", ["owner", "day"])
    .index("pair", ["owner", "day", "other"]),
  players: defineTable({
    key: v.string(),
    lastSubmit: v.optional(v.number()),
  }).index("key", ["key"]),
  activity: defineTable({
    poll: v.id("referendums"),
    day: v.number(),
    count: v.number(),
  })
    .index("poll", ["day", "poll"])
    .index("rank", ["day", "count"]),
  rounds: defineTable({
    attached: v.optional(v.boolean()),
    polls: v.optional(v.array(v.id("referendums"))),
    day: v.number(),
    questions: v.array(
      v.object({ topic: v.string(), options, text: v.string() }),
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
  inbox: defineTable({ options, text: v.string(), player: v.id("players") }),
  limits: defineTable({ minute: v.number(), n: v.number() }).index("minute", [
    "minute",
  ]),
  referendums: defineTable({
    dailyKey: v.optional(v.string()),
    topic: v.optional(v.string()),
    total: v.optional(v.number()),
    options,
    question: v.string(),
    createdAt: v.number(),
    closesAt: v.number(),
    status: v.union(v.literal("active"), v.literal("historic")),
    yesCount: v.number(),
    noCount: v.number(),
    sourceQuestionId: v.optional(v.id("questionSubmissions")),
  })
    .index("by_status", ["status"])
    .index("by_closesAt", ["closesAt"])
    .index("dailyKey", ["dailyKey"])
    .index("total", ["total"])
    .searchIndex("search", { searchField: "question" }),
  votes: defineTable({
    referendumId: v.id("referendums"),
    voterKey: v.string(),
    choice: v.union(v.literal("yes"), v.literal("no")),
    createdAt: v.number(),
  })
    .index("by_referendum", ["referendumId"])
    .index("by_referendum_voter", ["referendumId", "voterKey"]),
  questionSubmissions: defineTable({
    options,
    text: v.string(),
    createdAt: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("promoted"),
    ),
    yesCount: v.number(),
    noCount: v.number(),
  }).index("by_status", ["status"]),
  questionApprovals: defineTable({
    questionId: v.id("questionSubmissions"),
    voterKey: v.string(),
    choice: v.optional(v.union(v.literal("yes"), v.literal("no"))),
    createdAt: v.number(),
  })
    .index("by_question", ["questionId"])
    .index("by_question_voter", ["questionId", "voterKey"]),
  appSettings: defineTable({
    debugMode: v.boolean(),
    updatedAt: v.number(),
  }),
});
