import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  referendums: defineTable({
    question: v.string(),
    createdAt: v.number(),
    closesAt: v.number(),
    status: v.union(v.literal("active"), v.literal("historic")),
    yesCount: v.number(),
    noCount: v.number(),
    sourceQuestionId: v.optional(v.id("questionSubmissions"))
  })
    .index("by_status", ["status"])
    .index("by_closesAt", ["closesAt"]),
  votes: defineTable({
    referendumId: v.id("referendums"),
    voterKey: v.string(),
    choice: v.union(v.literal("yes"), v.literal("no")),
    createdAt: v.number()
  })
    .index("by_referendum", ["referendumId"])
    .index("by_referendum_voter", ["referendumId", "voterKey"]),
  questionSubmissions: defineTable({
    text: v.string(),
    createdAt: v.number(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("promoted")),
    approvalCount: v.number()
  })
    .index("by_status", ["status"])
    .index("by_approvalCount", ["approvalCount"]),
  questionApprovals: defineTable({
    questionId: v.id("questionSubmissions"),
    voterKey: v.string(),
    createdAt: v.number()
  })
    .index("by_question", ["questionId"])
    .index("by_question_voter", ["questionId", "voterKey"]),
  appSettings: defineTable({
    debugMode: v.boolean(),
    updatedAt: v.number()
  })
});
