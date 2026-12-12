import { paginationOptsValidator } from "convex/server";
import { options as optionValidator } from "./schema";
import { v, ConvexError } from "convex/values";
import {
  action,
  internalQuery,
  internalMutation,
  mutation,
  query,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { DAY, prompts, insight } from "./game";
const today = () => Math.floor(Date.now() / DAY);
const fail = (message: string): never => {
  throw new ConvexError(message);
};
const hash = (s: string) => bytesToHex(sha256(s));
const auth = { token: v.string() };
const game = { ...auth, day: v.number() };
const choice = v.union(v.literal("yes"), v.literal("no"));
export const session = action({
  args: {},
  handler: async (ctx): Promise<string> => {
    const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    await ctx.runMutation(internal.referendums.register, { key: hash(token) });
    return token;
  },
});
export const register = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const minute = Math.floor(Date.now() / 60000);
    const row = await ctx.db
      .query("limits")
      .withIndex("minute", (q) => q.eq("minute", minute))
      .first();
    if (row) {
      if (row.n >= 600) fail("Too many new players. Try again in a minute.");
      await ctx.db.patch(row._id, { n: row.n + 1 });
    } else await ctx.db.insert("limits", { minute, n: 1 });
    await ctx.db.insert("players", { key });
  },
});
async function player(ctx: QueryCtx, token: string) {
  if (token.length !== 64) fail("Unknown player");
  return (
    (await ctx.db
      .query("players")
      .withIndex("key", (q) => q.eq("key", hash(token)))
      .unique()) ?? fail("Unknown player")
  );
}
const play = (ctx: QueryCtx, id: Id<"players">, day: number) =>
  ctx.db
    .query("plays")
    .withIndex("player", (q) => q.eq("player", id).eq("day", day))
    .unique();
const round = (ctx: QueryCtx, day: number) =>
  ctx.db
    .query("rounds")
    .withIndex("day", (q) => q.eq("day", day))
    .unique();
const empty = (day: number) => ({
  day,
  questions: prompts(day),
  guessTotals: Array<number>(5).fill(0),
  guessCounts: Array<number>(5).fill(0),
  nextDay: 0,
  week: 0,
  bins: Array<number>(32).fill(0),
  yes: Array<number>(5).fill(0),
  n: 0,
  starts: 0,
  visits: 0,
  shares: 0,
  invited: 0,
  converted: 0,
});
const match = (ctx: QueryCtx, invite: string) =>
  ctx.db
    .query("plays")
    .withIndex("invite", (q) => q.eq("invite", invite))
    .unique();
async function pair(ctx: MutationCtx, a: Doc<"plays">, b: Doc<"plays">) {
  if (
    a.player === b.player ||
    a.day !== b.day ||
    a.choices.length !== 5 ||
    b.choices.length !== 5
  )
    return;
  const score = a.choices.filter((c, i) => c === b.choices[i]).length;
  for (const [x, y] of [
    [a, b],
    [b, a],
  ]) {
    const exists = await ctx.db
      .query("matches")
      .withIndex("pair", (q) =>
        q.eq("owner", x.player).eq("day", x.day).eq("other", y.player),
      )
      .first();
    if (!exists)
      await ctx.db.insert("matches", {
        owner: x.player,
        other: y.player,
        day: x.day,
        score,
      });
  }
}
const alias = (owner: string, other: string) =>
  "Player " +
  hash(owner + other)
    .slice(0, 8)
    .toUpperCase();
export const enter = mutation({
  args: { ...game, invite: v.optional(v.string()) },
  handler: async (ctx, { token, day, invite }) => {
    const p = await player(ctx, token);
    const friend = invite ? await match(ctx, invite) : null;
    if (invite && friend?.day !== day) fail("This challenge is unavailable.");
    if (day !== today() && (!friend || day > today() || day < today() - 30))
      fail("This round has closed.");
    const old = await play(ctx, p._id, day);
    if (old && friend) await pair(ctx, old, friend);
    const ref = friend && friend.player !== p._id ? friend._id : undefined;
    let r = await round(ctx, day);
    if (!r) {
      const data = empty(day);
      const id = await ctx.db.insert("rounds", data);
      r = await ctx.db.get(id);
    }
    if (!r) throw Error();
    if (!r.polls) {
      await attachPolls(ctx, r);
      await ctx.db.patch(r._id, { attached: true });
    }
    if (!old)
      await ctx.db.insert("plays", {
        player: p._id,
        day,
        indexed: true,
        choices: [],
        predictions: [],
        ref,
      });
    else if (ref && (!old.ref || old.choices.length < 5))
      await ctx.db.patch(old._id, { ref });
    if (!old || (!old.ref && ref))
      await ctx.db.patch(r._id, {
        visits: r.visits + Number(!old),
        invited: r.invited + Number(!!ref),
        converted: r.converted + Number(!!ref && old?.choices.length === 5),
      });
  },
});
export const answer = mutation({
  args: {
    ...game,
    index: v.number(),
    agree: v.boolean(),
    prediction: v.number(),
  },
  handler: async (ctx, { token, day, index, agree, prediction }) => {
    const p = await player(ctx, token),
      s = await play(ctx, p._id, day),
      r = await round(ctx, day);
    if (
      !s ||
      !r ||
      index !== s.choices.length ||
      index >= 5 ||
      !Number.isInteger(prediction) ||
      prediction < -1 ||
      prediction > 100
    )
      return fail("Check your latest answer and try again.");
    const live = day === today();
    if (!live && (!s.ref || day < today() - 30)) fail("This round has closed.");
    const ids = await attachPolls(ctx, r);
    await record(ctx, ids[index], p.key, agree, "daily");
    const choices = [...s.choices, agree];
    await ctx.db.patch(s._id, {
      choices,
      predictions: [...s.predictions, prediction],
    });
    if (index === 0) await ctx.db.patch(r._id, { starts: r.starts + 1 });
    if (index === 4) {
      if (!live) await ctx.db.patch(s._id, { late: true });
      if (s.ref) {
        const host = await ctx.db.get(s.ref);
        if (host) await pair(ctx, { ...s, choices }, host);
      }
      const bins = r.bins.slice(),
        yes = r.yes.slice(),
        guessTotals = r.guessTotals.slice(),
        guessCounts = r.guessCounts.slice();
      if (live) {
        [...s.predictions, prediction].forEach((v, i) => {
          if (v >= 0) {
            guessTotals[i] += v;
            guessCounts[i]++;
          }
        });
        for (const lag of [1, 7]) {
          const prev = await play(ctx, p._id, day - lag);
          if (prev?.choices.length === 5 && !prev.late) {
            const prior = await round(ctx, day - lag);
            if (prior)
              await ctx.db.patch(
                prior._id,
                lag === 1
                  ? { nextDay: prior.nextDay + 1 }
                  : { week: prior.week + 1 },
              );
          }
        }
      }
      if (live) {
        bins[choices.reduce((m, c, i) => m + (c ? 1 << i : 0), 0)]++;
        choices.forEach((c, i) => {
          if (c) yes[i]++;
        });
      }
      await ctx.db.patch(r._id, {
        bins,
        yes,
        guessTotals,
        guessCounts,
        n: r.n + Number(live),
        converted: r.converted + Number(!!s.ref),
      });
    }
  },
});
export const share = mutation({
  args: game,
  handler: async (ctx, { token, day }) => {
    const p = await player(ctx, token),
      s = await play(ctx, p._id, day),
      r = await round(ctx, day);
    if (!r || !s || s.choices.length !== 5 || day < today() - 30)
      return fail("Finish the five first.");
    if (!s.shared) await ctx.db.patch(r._id, { shares: r.shares + 1 });
    const invite = hash(token + ":" + s._id).slice(0, 32);
    await ctx.db.patch(s._id, { invite, shared: true });
    return invite;
  },
});
function stats(s: Doc<"plays">, r: Doc<"rounds">) {
  const questions = r.questions;
  return s.choices.map((c, i) => {
    const count = c ? r.yes[i] : r.n - r.yes[i],
      guess = s.predictions[i];
    return {
      ...questions[i],
      agree: c,
      count,
      n: r.n,
      guess,
      score:
        guess < 0 || r.n < 2
          ? null
          : Math.round(100 - Math.abs(guess - (100 * r.yes[i]) / r.n)),
    };
  });
}
export const board = query({
  args: { ...game, invite: v.optional(v.string()) },
  handler: async (ctx, { token, day, invite }) => {
    const p = await player(ctx, token),
      s = await play(ctx, p._id, day),
      r = await round(ctx, day);
    if (!s || !r) return null;
    const done = s.choices.length === 5;
    if (
      invite &&
      (day < today() - 30 || (await match(ctx, invite))?.day !== day)
    )
      return null;
    const friend = invite
      ? await match(ctx, invite)
      : s.ref
        ? await ctx.db.get(s.ref)
        : null;
    const opponent =
      done &&
      day >= today() - 30 &&
      friend?.day === day &&
      friend.player !== p._id
        ? friend
        : null;
    const theirResults = opponent ? stats(opponent, r) : [];
    const mine = done ? stats(s, r) : [];
    const duels = mine.flatMap((item, i) => {
      const theirs = theirResults[i]?.score;
      return item.score != null && theirs != null
        ? [{ mine: item.score, theirs }]
        : [];
    });
    const responses = done
      ? await ctx.db
          .query("matches")
          .withIndex("owner", (q) => q.eq("owner", p._id).eq("day", day))
          .order("desc")
          .take(100)
      : [];
    return {
      answers: r.polls
        ? await Promise.all(
            r.polls.slice(0, s.choices.length).map(async (id) => {
              const poll = await ctx.db.get(id);
              if (!poll) return fail("Poll unavailable.");
              return {
                id,
                question: poll.question,
                options: poll.options,
                yesCount: poll.yesCount,
                noCount: poll.noCount,
              };
            }),
          )
        : [],
      questions: r.questions,
      choices: s.choices,
      results: mine,
      duels,
      n: r.n,
      shared: s.shared,
      myCode: opponent ? alias(opponent.player, p._id) : null,
      friend: opponent?.choices ?? null,
      responses: responses.map((x) => ({
        name: alias(p._id, x.other),
        score: x.score,
      })),
    };
  },
});
export const profile = query({
  args: auth,
  handler: async (ctx, { token }) => {
    const p = await player(ctx, token);
    const recent = await ctx.db
      .query("plays")
      .withIndex("player", (q) => q.eq("player", p._id))
      .order("desc")
      .take(90);
    const matches = await ctx.db
      .query("matches")
      .withIndex("owner", (q) => q.eq("owner", p._id))
      .order("desc")
      .take(300);
    return {
      matches: matches.map((m) => ({
        name: alias(p._id, m.other),
        score: m.score,
      })),
      days: await Promise.all(
        recent
          .filter((s) => s.choices.length === 5 && !s.late)
          .map(async (s) => {
            const r = await round(ctx, s.day);
            return { day: s.day, results: r ? stats(s, r) : [] };
          }),
      ),
    };
  },
});
export const explore = query({
  args: { before: v.number() },
  handler: async (ctx, { before }) => {
    const rounds = await ctx.db
      .query("rounds")
      .withIndex("day", (q) => q.lt("day", Math.min(before, today())))
      .order("desc")
      .take(7);
    return rounds.map((r) => ({
      day: r.day,
      n: r.n,
      yes: r.yes,
      questions: r.questions,
      guesses: r.guessCounts.map((n, i) =>
        n >= 5 ? Math.round(r.guessTotals[i] / n) : null,
      ),
      insight: insight(r.bins),
    }));
  },
});
export const trends = query({
  args: {},
  handler: async (ctx) => {
    const past = await ctx.db
      .query("rounds")
      .withIndex("day", (q) => q.lt("day", today()))
      .order("desc")
      .take(90);
    const labels = new Map<
      string,
      Doc<"rounds">["questions"][number]["options"]
    >();
    const byStatement = new Map<
      string,
      { day: number; yes: number; n: number }[]
    >();
    for (const r of past) {
      if (r.n < 5) continue;
      r.questions.forEach(({ text, options }, i) => {
        labels.set(text, options);
        const points = byStatement.get(text) ?? [];
        points.push({ day: r.day, yes: r.yes[i], n: r.n });
        byStatement.set(text, points);
      });
    }
    return [...byStatement]
      .filter(([, points]) => points.length > 1)
      .map(([text, points]) => ({
        text,
        options: labels.get(text),
        points: points.reverse(),
      }));
  },
});
export const metrics = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("rounds")
      .withIndex("day")
      .order("desc")
      .take(30);
    return rows.map(
      ({
        day,
        visits,
        starts,
        n,
        shares,
        invited,
        converted,
        nextDay,
        week,
      }) => ({
        date: new Date(day * DAY).toISOString().slice(0, 10),
        visits,
        starts,
        liveFinishes: n,
        linksCreated: shares,
        acceptedInvites: invited,
        finishedInvites: converted,
        nextDay,
        week,
      }),
    );
  },
});
export const submitQuestion = mutation({
  args: { ...auth, text: v.string(), options: optionValidator },
  handler: async (ctx, { token, text, options }) => {
    const p = await player(ctx, token);
    text = text.trim().replace(/\s+/g, " ");
    if (
      text.length < 8 ||
      text.length > 160 ||
      /https?:|www\.|@|\d{7}/i.test(text)
    )
      fail("Use 8–160 characters without links or contact details.");
    if (options) {
      options = { left: options.left.trim(), right: options.right.trim() };
      if (
        options.left.toLowerCase() === options.right.toLowerCase() ||
        Object.values(options).some(
          (x) => !x || x.length > 18 || /https?:|www\.|@|\d{7}|[\r\n]/i.test(x),
        )
      )
        fail("Use two different answers, up to 18 characters each. No links.");
    }
    if (p.lastSubmit && Date.now() - p.lastSubmit < 3600000)
      fail("One suggestion per hour, please.");
    await ctx.db.insert("inbox", { text, options, player: p._id });
    await ctx.db.patch(p._id, { lastSubmit: Date.now() });
  },
});
export const review = internalMutation({
  args: { id: v.id("inbox"), accept: v.boolean() },
  handler: async (ctx, { id, accept }) => {
    const item = await ctx.db.get(id);
    if (!item) return;
    if (accept)
      await ctx.db.insert("questionSubmissions", {
        text: item.text,
        options: item.options,
        createdAt: Date.now(),
        status: "pending",
        yesCount: 0,
        noCount: 0,
      });
    await ctx.db.delete(id);
  },
});
const approval = (ctx: QueryCtx, id: Id<"questionSubmissions">, key: string) =>
  ctx.db
    .query("questionApprovals")
    .withIndex("by_question_voter", (q) =>
      q.eq("questionId", id).eq("voterKey", key),
    )
    .first();
const voted = (ctx: QueryCtx, id: Id<"referendums">, key: string) =>
  ctx.db
    .query("votes")
    .withIndex("by_referendum_voter", (q) =>
      q.eq("referendumId", id).eq("voterKey", key),
    )
    .first();
// A permanent poll is independent of the daily score snapshot.
async function attachPolls(ctx: MutationCtx, r: Doc<"rounds">) {
  if (r.polls) return r.polls;
  const polls: Id<"referendums">[] = [];
  for (const q of r.questions) {
    const key = JSON.stringify([q.text, q.options?.left, q.options?.right]);
    const existing = await ctx.db
      .query("referendums")
      .withIndex("dailyKey", (x) => x.eq("dailyKey", key))
      .unique();
    const id =
      existing?._id ??
      (await ctx.db.insert("referendums", {
        dailyKey: key,
        topic: q.topic,
        question: q.text,
        options: q.options,
        createdAt: r.day * DAY,
        closesAt: (r.day + 1) * DAY,
        status: "historic",
        yesCount: 0,
        noCount: 0,
      }));
    polls.push(id);
  }
  await ctx.db.patch(r._id, { polls });
  return polls;
}
async function record(
  ctx: MutationCtx,
  id: Id<"referendums">,
  key: string,
  yes: boolean,
  source: "daily" | "archive" | "migration",
) {
  const a = await ctx.db.get(id);
  if (!a) return fail("Poll unavailable.");
  const prior = await voted(ctx, id, key);
  if (
    prior ||
    (a.sourceQuestionId && (await approval(ctx, a.sourceQuestionId, key)))
  ) {
    if (source === "archive") fail("Already voted.");
    return;
  }
  await ctx.db.insert("votes", {
    referendumId: id,
    voterKey: key,
    choice: yes ? "yes" : "no",
    createdAt: Date.now(),
  });
  const total = a.yesCount + a.noCount + 1;
  await ctx.db.patch(id, {
    yesCount: a.yesCount + Number(yes),
    noCount: a.noCount + Number(!yes),
    total,
  });
  if (source === "archive" && a.closesAt <= Date.now()) {
    const existing = await ctx.db
      .query("activity")
      .withIndex("poll", (q) => q.eq("day", today()).eq("poll", id))
      .unique();
    if (existing)
      await ctx.db.patch(existing._id, { count: existing.count + 1 });
    else await ctx.db.insert("activity", { poll: id, day: today(), count: 1 });
  }
}
async function decorate(ctx: QueryCtx, a: Doc<"referendums">, key: string) {
  const mine = (
    (await voted(ctx, a._id, key)) ??
    (a.sourceQuestionId ? await approval(ctx, a.sourceQuestionId, key) : null)
  )?.choice;
  return { ...a, mine };
}
export const archive = query({
  args: {
    ...auth,
    term: v.string(),
    popular: v.boolean(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { token, term, popular, paginationOpts }) => {
    const p = await player(ctx, token);
    const base = ctx.db.query("referendums");
    const search = term.trim().slice(0, 80);
    const rows = await (
      search
        ? base.withSearchIndex("search", (q) => q.search("question", search))
        : popular
          ? base.withIndex("total").order("desc")
          : base.withIndex("by_closesAt").order("desc")
    ).paginate({
      ...paginationOpts,
      numItems: Math.min(30, paginationOpts.numItems),
    });
    return {
      ...rows,
      page: await Promise.all(rows.page.map((a) => decorate(ctx, a, p.key))),
    };
  },
});
export const promoted = query({
  args: auth,
  handler: async (ctx, { token }) => {
    const p = await player(ctx, token);
    const active = await ctx.db
      .query("referendums")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(5);
    const a = active.find((x) => x.closesAt > Date.now());
    return a ? decorate(ctx, a, p.key) : null;
  },
});
export const comeback = query({
  args: auth,
  handler: async (ctx, { token }) => {
    const p = await player(ctx, token);
    const current = await round(ctx, today());
    const top = await ctx.db
      .query("activity")
      .withIndex("rank", (q) => q.eq("day", today()).gte("count", 3))
      .order("desc")
      .take(6);
    for (const x of top) {
      if (current?.polls?.includes(x.poll)) continue;
      const a = await ctx.db.get(x.poll);
      if (a) return { ...(await decorate(ctx, a, p.key)), recent: x.count };
    }
    return null;
  },
});
// Rebuild old games in bounded batches. Mark each play once, including partial games.
async function backfill(ctx: MutationCtx) {
  for (const r of await ctx.db
    .query("rounds")
    .withIndex("attached", (q) => q.eq("attached", undefined))
    .take(4)) {
    await attachPolls(ctx, r);
    await ctx.db.patch(r._id, { attached: true });
  }
  for (const s of await ctx.db
    .query("plays")
    .withIndex("indexed", (q) => q.eq("indexed", undefined))
    .take(16)) {
    const r = await round(ctx, s.day),
      p = await ctx.db.get(s.player);
    if (r && p) {
      const ids = await attachPolls(ctx, r);
      for (const [i, c] of s.choices.entries())
        await record(ctx, ids[i], p.key, c, "migration");
    }
    await ctx.db.patch(s._id, { indexed: true });
  }
  for (const a of await ctx.db
    .query("referendums")
    .withIndex("total", (q) => q.eq("total", undefined))
    .take(40))
    await ctx.db.patch(a._id, { total: a.yesCount + a.noCount });
}

async function maintain(ctx: MutationCtx) {
  const now = Date.now();
  const active = await ctx.db
    .query("referendums")
    .withIndex("by_status", (q) => q.eq("status", "active"))
    .take(5);
  for (const a of active)
    if (a.closesAt <= now) await ctx.db.patch(a._id, { status: "historic" });
  const slots = 5 - active.filter((a) => a.closesAt > now).length;
  if (slots) {
    const queue = await ctx.db
      .query("questionSubmissions")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .take(slots);
    for (const a of queue) {
      await ctx.db.insert("referendums", {
        total: a.yesCount + a.noCount,
        question: a.text,
        options: a.options,
        createdAt: now,
        closesAt: now + DAY,
        status: "active",
        yesCount: a.yesCount,
        noCount: a.noCount,
        sourceQuestionId: a._id,
      });
      await ctx.db.patch(a._id, { status: "promoted" });
    }
  }
}
export const maintainInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    await maintain(ctx);
    await backfill(ctx);
    for (const limit of await ctx.db
      .query("limits")
      .withIndex("minute", (q) =>
        q.lt("minute", Math.floor(Date.now() / 60000) - 1),
      )
      .take(30))
      await ctx.db.delete(limit._id);
    const pending = await ctx.db
      .query("questionSubmissions")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .take(30);
    for (const a of pending)
      if (a.createdAt < Date.now() - 7 * DAY) {
        for (const row of await ctx.db
          .query("questionApprovals")
          .withIndex("by_question", (q) => q.eq("questionId", a._id))
          .take(20))
          await ctx.db.delete(row._id);
        await ctx.db.delete(a._id);
      }
  },
});
export const approveQuestion = mutation({
  args: { ...auth, id: v.id("questionSubmissions"), choice },
  handler: async (ctx, { token, id, choice }) => {
    const p = await player(ctx, token),
      a = await ctx.db.get(id);
    if (
      !a ||
      a.status !== "pending" ||
      a.createdAt < Date.now() - 7 * DAY ||
      (await approval(ctx, id, p.key))
    )
      return fail("Already voted or closed.");
    await ctx.db.insert("questionApprovals", {
      questionId: id,
      voterKey: p.key,
      choice,
      createdAt: Date.now(),
    });
    await ctx.db.patch(id, {
      yesCount: a.yesCount + Number(choice === "yes"),
      noCount: a.noCount + Number(choice === "no"),
      status: a.yesCount + a.noCount >= 9 ? "approved" : "pending",
    });
    await maintain(ctx);
  },
});
export const vote = mutation({
  args: { ...auth, id: v.id("referendums"), choice },
  handler: async (ctx, { token, id, choice }) => {
    const p = await player(ctx, token);
    await record(ctx, id, p.key, choice === "yes", "archive");
  },
});
export const community = query({
  args: { ...auth, poll: v.string(), before: v.number() },
  handler: async (ctx, { token, poll, before }) => {
    const p = await player(ctx, token);
    const id = ctx.db.normalizeId("referendums", poll);
    const pinned = id ? await ctx.db.get(id) : null;
    const live = await ctx.db
      .query("referendums")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(5);
    const pending = await ctx.db
      .query("questionSubmissions")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .order("desc")
      .take(20);
    const history = await ctx.db
      .query("referendums")
      .withIndex("by_closesAt", (q) =>
        q.lt("closesAt", Math.min(before, Date.now())),
      )
      .order("desc")
      .take(20);
    return {
      history,
      live: await Promise.all(
        (poll ? (pinned ? [pinned] : []) : live).map(async (a) => ({
          ...a,
          mine: (
            (await voted(ctx, a._id, p.key)) ??
            (a.sourceQuestionId
              ? await approval(ctx, a.sourceQuestionId, p.key)
              : null)
          )?.choice,
        })),
      ),
      pending: await Promise.all(
        pending.map(async (a) => ({
          ...a,
          mine: (await approval(ctx, a._id, p.key))?.choice,
        })),
      ),
    };
  },
});
export const preview = query({
  args: { poll: v.string() },
  handler: async (ctx, { poll }) => {
    const id = ctx.db.normalizeId("referendums", poll);
    return id ? (await ctx.db.get(id))?.question : null;
  },
});
