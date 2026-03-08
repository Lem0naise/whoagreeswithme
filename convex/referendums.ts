import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

const MAX_ACTIVE_REFERENDUMS = 5;
const APPROVALS_TO_PROMOTE = 10;
const REFERENDUM_DURATION_MS = 24 * 60 * 60 * 1000;

async function closeExpiredReferendums(ctx: MutationCtx, now: number) {
  const active = await ctx.db
    .query("referendums")
    .withIndex("by_status", (q) => q.eq("status", "active"))
    .collect();

  for (const referendum of active) {
    if (referendum.closesAt <= now) {
      await ctx.db.patch(referendum._id, { status: "historic" });
    }
  }
}

async function promoteApprovedQuestions(ctx: MutationCtx, now: number) {
  const referendumDurationMs = REFERENDUM_DURATION_MS;
  const active = await ctx.db
    .query("referendums")
    .withIndex("by_status", (q) => q.eq("status", "active"))
    .collect();

  const slots = Math.max(0, MAX_ACTIVE_REFERENDUMS - active.length);
  if (slots === 0) return;

  const approved = await ctx.db
    .query("questionSubmissions")
    .withIndex("by_status", (q) => q.eq("status", "approved"))
    .collect();

  const queue = approved
    .filter((q) => q.approvalCount >= APPROVALS_TO_PROMOTE)
    .sort((a, b) => {
      if (b.approvalCount !== a.approvalCount) {
        return b.approvalCount - a.approvalCount;
      }
      return a.createdAt - b.createdAt;
    })
    .slice(0, slots);

  for (const queued of queue) {
    await ctx.db.insert("referendums", {
      question: queued.text,
      createdAt: now,
      closesAt: now + referendumDurationMs,
      status: "active",
      yesCount: 0,
      noCount: 0,
      sourceQuestionId: queued._id
    });

    await ctx.db.patch(queued._id, { status: "promoted" });
  }
}

async function maintainState(ctx: MutationCtx) {
  const now = Date.now();
  await closeExpiredReferendums(ctx, now);
  await promoteApprovedQuestions(ctx, now);
}

export const maintain = mutation({
  args: {},
  handler: async (ctx) => {
    await maintainState(ctx);
  }
});

export const maintainInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    await maintainState(ctx);
  }
});

export const setDebugMode = mutation({
  args: {
    enabled: v.boolean()
  },
  handler: async (ctx, args) => {
    const settings = await ctx.db.query("appSettings").first();
    if (settings) {
      await ctx.db.patch(settings._id, { debugMode: args.enabled, updatedAt: Date.now() });
    } else {
      await ctx.db.insert("appSettings", { debugMode: args.enabled, updatedAt: Date.now() });
    }
    await maintainState(ctx);
  }
});

export const closeReferendum = mutation({
  args: {
    referendumId: v.id("referendums")
  },
  handler: async (ctx, args) => {
    const referendum = await ctx.db.get(args.referendumId);
    if (!referendum || referendum.status !== "active") {
      throw new Error("Referendum is not active.");
    }
    await ctx.db.patch(args.referendumId, { status: "historic", closesAt: Date.now() });
    await maintainState(ctx);
  }
});

export const submitQuestion = mutation({
  args: {
    text: v.string()
  },
  handler: async (ctx, args) => {
    const text = args.text.trim();
    if (text.length < 8) {
      throw new Error("Question must be at least 8 characters.");
    }
    if (text.length > 180) {
      throw new Error("Question must be 180 characters or fewer.");
    }

    await ctx.db.insert("questionSubmissions", {
      text,
      createdAt: Date.now(),
      status: "pending",
      approvalCount: 0
    });

    await maintainState(ctx);
  }
});

export const approveQuestion = mutation({
  args: {
    questionId: v.id("questionSubmissions"),
    voterKey: v.string(),
    debug: v.optional(v.boolean())
  },
  handler: async (ctx, args) => {
    await maintainState(ctx);

    const question = await ctx.db.get(args.questionId);
    if (!question) {
      throw new Error("Question not found.");
    }
    if (question.status === "promoted") {
      throw new Error("Question already promoted.");
    }

    if (!args.debug) {
      const existing = await ctx.db
        .query("questionApprovals")
        .withIndex("by_question_voter", (q) => q.eq("questionId", args.questionId).eq("voterKey", args.voterKey))
        .first();

      if (existing) {
        throw new Error("You already approved this question.");
      }
    }

    const approvalVoterKey = args.debug
      ? `${args.voterKey}_dbg_${Date.now()}_${Math.random().toString(36).slice(2)}`
      : args.voterKey;

    await ctx.db.insert("questionApprovals", {
      questionId: args.questionId,
      voterKey: approvalVoterKey,
      createdAt: Date.now()
    });

    const nextCount = question.approvalCount + 1;
    await ctx.db.patch(args.questionId, {
      approvalCount: nextCount,
      status: nextCount >= APPROVALS_TO_PROMOTE ? "approved" : "pending"
    });

    await maintainState(ctx);
  }
});

export const vote = mutation({
  args: {
    referendumId: v.id("referendums"),
    voterKey: v.string(),
    choice: v.union(v.literal("yes"), v.literal("no"))
  },
  handler: async (ctx, args) => {
    await maintainState(ctx);

    const referendum = await ctx.db.get(args.referendumId);
    if (!referendum || referendum.status !== "active" || referendum.closesAt <= Date.now()) {
      throw new Error("This referendum is closed.");
    }

    const existingVote = await ctx.db
      .query("votes")
      .withIndex("by_referendum_voter", (q) => q.eq("referendumId", args.referendumId).eq("voterKey", args.voterKey))
      .first();

    if (existingVote) {
      throw new Error("You already voted on this referendum.");
    }

    await ctx.db.insert("votes", {
      referendumId: args.referendumId,
      voterKey: args.voterKey,
      choice: args.choice,
      createdAt: Date.now()
    });

    await ctx.db.patch(args.referendumId, {
      yesCount: referendum.yesCount + (args.choice === "yes" ? 1 : 0),
      noCount: referendum.noCount + (args.choice === "no" ? 1 : 0)
    });
  }
});

export const getHomepageData = query({
  args: {
    voterKey: v.string()
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    const allReferendums = await ctx.db.query("referendums").collect();

    const activeRaw = allReferendums
      .filter((r) => r.status === "active" && r.closesAt > now)
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, MAX_ACTIVE_REFERENDUMS);

    const historic = allReferendums
      .filter((r) => r.status === "historic" || (r.status === "active" && r.closesAt <= now))
      .sort((a, b) => b.closesAt - a.closesAt)
      .slice(0, 20);

    const active = await Promise.all(
      activeRaw.map(async (referendum) => {
        const userVote = await ctx.db
          .query("votes")
          .withIndex("by_referendum_voter", (q) => q.eq("referendumId", referendum._id).eq("voterKey", args.voterKey))
          .first();

        return {
          ...referendum,
          hasVoted: Boolean(userVote),
          userChoice: userVote?.choice ?? null
        };
      })
    );

    const questionPool = await ctx.db
      .query("questionSubmissions")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();

    const approvedQueue = await ctx.db
      .query("questionSubmissions")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    const upcomingRaw = [...questionPool, ...approvedQueue]
      .sort((a, b) => {
        if (b.approvalCount !== a.approvalCount) return b.approvalCount - a.approvalCount;
        return a.createdAt - b.createdAt;
      })
      .slice(0, 12);

    const upcoming = await Promise.all(
      upcomingRaw.map(async (question) => {
        const alreadyApproved = await ctx.db
          .query("questionApprovals")
          .withIndex("by_question_voter", (q) => q.eq("questionId", question._id).eq("voterKey", args.voterKey))
          .first();

        return {
          ...question,
          approvedByMe: Boolean(alreadyApproved)
        };
      })
    );

    return {
      now,
      active,
      historic,
      upcoming,
      approvalsToPromote: APPROVALS_TO_PROMOTE,
      maxActive: MAX_ACTIVE_REFERENDUMS
    };
  }
});

export const seedStarterReferendums = mutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db.query("referendums").collect();
    if (existing.length > 0) return;

    const now = Date.now();
    const starters = [
      "Should cities make public transit free for everyone?",
      "Should remote work stay a standard option for office jobs?",
      "Should schools start later for teenagers?"
    ];

    for (const question of starters) {
      await ctx.db.insert("referendums", {
        question,
        createdAt: now,
        closesAt: now + REFERENDUM_DURATION_MS,
        status: "active",
        yesCount: 0,
        noCount: 0
      });
    }
  }
});

export type ReferendumId = Id<"referendums">;
