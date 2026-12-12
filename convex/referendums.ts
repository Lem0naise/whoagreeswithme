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
import { DAY, DAILY_COUNT, prompts, insight } from "./game";
const today = () => Math.floor(Date.now() / DAY);
const fail = (message: string): never => {
  throw new ConvexError(message);
};
const hash = (s: string) => bytesToHex(sha256(s));
const auth = { token: v.string() };
const game = { ...auth, day: v.number() };
const choice = v.union(v.literal("yes"), v.literal("no"));
const archiveSort = v.union(
  v.literal("popular"),
  v.literal("latest"),
  v.literal("agree"),
  v.literal("disagree"),
  v.literal("divisive"),
);
function pollMetrics(yesCount: number, noCount: number) {
  const total = yesCount + noCount;
  return total > 0
    ? {
        total,
        agreeRate: yesCount / total,
        disagreeRate: noCount / total,
        closeness: Math.min(yesCount, noCount) / total,
      }
    : { total: 0, agreeRate: -1, disagreeRate: -1, closeness: -1 };
}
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
async function createRound(ctx: MutationCtx, day: number) {
  const graduated =
    day === today()
      ? await ctx.db
          .query("referendums")
          .withIndex("by_graduation", (q) =>
            q
              .eq("source", "community")
              .eq("featuredDay", undefined)
              .gt("total", 0),
          )
          .order("desc")
          .take(DAILY_COUNT)
      : [];
  const questions: { text: string; options?: { left: string; right: string } }[] =
    [];
  const polls: Id<"referendums">[] = [];
  const seen = new Set<string>();
  for (const poll of graduated) {
    await ctx.db.patch(poll._id, { featuredDay: day });
    questions.push({ text: poll.question, options: poll.options });
    polls.push(poll._id);
    seen.add(poll.question.toLowerCase());
  }
  for (let offset = 0; questions.length < DAILY_COUNT && offset < 5; offset++) {
    for (const q of prompts(day + offset)) {
      if (questions.length >= DAILY_COUNT) break;
      if (seen.has(q.text.toLowerCase())) continue;
      questions.push(q);
      seen.add(q.text.toLowerCase());
    }
  }
  const size = questions.length;
  const id = await ctx.db.insert("rounds", {
    day,
    questions,
    guessTotals: Array<number>(size).fill(0),
    guessCounts: Array<number>(size).fill(0),
    nextDay: 0,
    week: 0,
    bins: Array<number>(1 << size).fill(0),
    yes: Array<number>(size).fill(0),
    n: 0,
    starts: 0,
    visits: 0,
    shares: 0,
    invited: 0,
    converted: 0,
  });
  const created = await ctx.db.get(id);
  if (!created) throw Error();
  await attachPolls(ctx, created, polls);
  await ctx.db.patch(id, { attached: true });
  return (await ctx.db.get(id))!;
}
const match = (ctx: QueryCtx, invite: string) =>
  ctx.db
    .query("plays")
    .withIndex("invite", (q) => q.eq("invite", invite))
    .unique();
async function pair(
  ctx: MutationCtx,
  a: Doc<"plays">,
  b: Doc<"plays">,
  total: number,
) {
  if (
    a.player === b.player ||
    a.day !== b.day ||
    a.choices.length !== total ||
    b.choices.length !== total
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
        total,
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
    const ref = friend && friend.player !== p._id ? friend._id : undefined;
    let r = await round(ctx, day);
    if (!r) r = await createRound(ctx, day);
    const size = r.questions.length;
    if (old && friend) await pair(ctx, old, friend, size);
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
    else if (ref && (!old.ref || old.choices.length < size))
      await ctx.db.patch(old._id, { ref });
    if (!old || (!old.ref && ref))
      await ctx.db.patch(r._id, {
        visits: r.visits + Number(!old),
        invited: r.invited + Number(!!ref),
        converted: r.converted + Number(!!ref && old?.choices.length === size),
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
    const size = r?.questions.length ?? 0;
    if (
      !s ||
      !r ||
      index !== s.choices.length ||
      index >= size ||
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
    if (index === size - 1) {
      if (!live) await ctx.db.patch(s._id, { late: true });
      if (s.ref) {
        const host = await ctx.db.get(s.ref);
        if (host) await pair(ctx, { ...s, choices }, host, size);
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
          if (prev && !prev.late) {
            const prior = await round(ctx, day - lag);
            if (prior && prev.choices.length === prior.questions.length)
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
    if (!r || !s || s.choices.length !== r.questions.length || day < today() - 30)
      return fail("Finish today’s questions first.");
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
    const done = s.choices.length === r.questions.length;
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
    let streak = 0;
    if (done) {
      const recent = await ctx.db
        .query("plays")
        .withIndex("player", (q) => q.eq("player", p._id))
        .order("desc")
        .take(90);
      const liveDays: number[] = [];
      for (const item of recent) {
        if (item.late) continue;
        if (liveDays.length && item.day < liveDays[liveDays.length - 1] - 1)
          break;
        const itemRound = item.day === day ? r : await round(ctx, item.day);
        if (itemRound && item.choices.length === itemRound.questions.length) {
          if (liveDays.length === 0) {
            if (item.day < today() - 1) break;
            liveDays.push(item.day);
          } else if (liveDays[liveDays.length - 1] - item.day === 1) {
            liveDays.push(item.day);
          }
        }
      }
      streak = liveDays.length;
    }
    return {
      answers: r.polls
        ? await Promise.all(
            r.polls.slice(0, s.choices.length).map(async (id) => {
              const poll = await ctx.db.get(id);
              return poll
                ? {
                    id,
                    question: poll.question,
                    options: poll.options,
                    yesCount: poll.yesCount,
                    noCount: poll.noCount,
                  }
                : null;
            }),
          )
        : [],
      questions: r.questions,
      choices: s.choices,
      predictions: s.predictions,
      results: mine,
      duels,
      n: r.n,
      streak,
      invite: s.invite ?? null,
      shared: s.shared,
      myCode: opponent ? alias(opponent.player, p._id) : null,
      friend: opponent?.choices ?? null,
      responses: responses.map((x) => ({
        name: alias(p._id, x.other),
        score: x.score,
        total: x.total ?? r.questions.length,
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
    const resolvedDays = (
      await Promise.all(
        recent
          .filter((s) => !s.late)
          .map(async (s) => {
            const r = await round(ctx, s.day);
            return r && s.choices.length === r.questions.length
              ? { day: s.day, results: stats(s, r) }
              : null;
          }),
      )
    ).filter((d): d is NonNullable<typeof d> => d !== null);
    return {
      matches: matches.map((m) => ({
        name: alias(p._id, m.other),
        score: m.score,
        total: m.total ?? 5,
      })),
      days: resolvedDays,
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
    const now = Date.now();
    const hour = Math.floor(now / 3600000);
    const count = p.submitWindow === hour ? (p.submitCount ?? 0) : 0;
    if (count >= 10) fail("Up to 10 questions an hour, please.");
    const id = await ctx.db.insert("referendums", {
      source: "community",
      question: text,
      options,
      createdAt: now,
      closesAt: now + DAY,
      status: "active",
      yesCount: 0,
      noCount: 0,
      ...pollMetrics(0, 0),
    });
    await ctx.db.patch(p._id, {
      lastSubmit: now,
      submitWindow: hour,
      submitCount: count + 1,
    });
    return id;
  },
});
const voted = (ctx: QueryCtx, id: Id<"referendums">, key: string) =>
  ctx.db
    .query("votes")
    .withIndex("by_referendum_voter", (q) =>
      q.eq("referendumId", id).eq("voterKey", key),
    )
    .first();
// A permanent poll is independent of the daily score snapshot.
async function attachPolls(
  ctx: MutationCtx,
  r: Doc<"rounds">,
  preset: Id<"referendums">[] = [],
) {
  if (r.polls) return r.polls;
  const polls: Id<"referendums">[] = [];
  for (const [i, q] of r.questions.entries()) {
    if (preset[i]) {
      polls.push(preset[i]);
      continue;
    }
    const key = JSON.stringify([q.text, q.options?.left, q.options?.right]);
    const existing = await ctx.db
      .query("referendums")
      .withIndex("dailyKey", (x) => x.eq("dailyKey", key))
      .unique();
    const id =
      existing?._id ??
      (await ctx.db.insert("referendums", {
        dailyKey: key,
        source: "daily",
        featuredDay: r.day,
        question: q.text,
        options: q.options,
        createdAt: r.day * DAY,
        closesAt: (r.day + 1) * DAY,
        status: "historic",
        yesCount: 0,
        noCount: 0,
        ...pollMetrics(0, 0),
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
  if (prior) {
    if (source === "archive") fail("Already voted.");
    return;
  }
  await ctx.db.insert("votes", {
    referendumId: id,
    voterKey: key,
    choice: yes ? "yes" : "no",
    createdAt: Date.now(),
  });
  const yesCount = a.yesCount + Number(yes);
  const noCount = a.noCount + Number(!yes);
  await ctx.db.patch(id, {
    yesCount,
    noCount,
    ...pollMetrics(yesCount, noCount),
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
  const mine = (await voted(ctx, a._id, key))?.choice;
  return { ...a, mine };
}
export const archive = query({
  args: {
    ...auth,
    term: v.string(),
    sort: archiveSort,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { token, term, sort, paginationOpts }) => {
    const p = await player(ctx, token);
    const base = ctx.db.query("referendums");
    const search = term.trim().slice(0, 80);
    const rows = await (
      search
        ? base.withSearchIndex("search", (q) => q.search("question", search))
        : sort === "agree"
          ? base.withIndex("agreeRate").order("desc")
          : sort === "disagree"
            ? base.withIndex("disagreeRate").order("desc")
            : sort === "divisive"
              ? base.withIndex("closeness").order("desc")
              : sort === "latest"
                ? base.withIndex("by_closesAt").order("desc")
                : base.withIndex("total").order("desc")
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
    const active = (
      await ctx.db
        .query("referendums")
        .withIndex("by_status_createdAt", (q) => q.eq("status", "active"))
        .order("desc")
        .take(10)
    ).filter((x) => x.closesAt > Date.now() && x.featuredDay !== today());
    for (const a of active) {
      const decorated = await decorate(ctx, a, p.key);
      if (!decorated.mine) return decorated;
    }
    return active[0] ? decorate(ctx, active[0], p.key) : null;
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
    .withIndex("closeness", (q) => q.eq("closeness", undefined))
    .take(40))
    await ctx.db.patch(a._id, pollMetrics(a.yesCount, a.noCount));
  for (const a of await ctx.db
    .query("referendums")
    .withIndex("by_source_createdAt", (q) => q.eq("source", undefined))
    .take(40))
    await ctx.db.patch(a._id, {
      source: a.dailyKey || a.topic ? "daily" : "community",
    });
}

async function maintain(ctx: MutationCtx) {
  const now = Date.now();
  const active = await ctx.db
    .query("referendums")
    .withIndex("by_status_createdAt", (q) => q.eq("status", "active"))
    .take(50);
  for (const a of active)
    if (a.closesAt <= now) await ctx.db.patch(a._id, { status: "historic" });
}
export const maintainInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    await maintain(ctx);
    await backfill(ctx);
    for (const limit of await ctx.db
      .query("limits")
      .withIndex("minute", (q) => q.lt("minute", Math.floor(now / 60000) - 1))
      .take(30))
      await ctx.db.delete(limit._id);
    for (const limit of await ctx.db
      .query("adminLimits")
      .withIndex("minute", (q) => q.lt("minute", Math.floor(now / 60000) - 1))
      .take(30))
      await ctx.db.delete(limit._id);
    for (const sess of await ctx.db
      .query("adminSessions")
      .withIndex("expiresAt", (q) => q.lte("expiresAt", now))
      .take(50))
      await ctx.db.delete(sess._id);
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
  args: { ...auth, poll: v.string() },
  handler: async (ctx, { token, poll }) => {
    const p = await player(ctx, token);
    const id = ctx.db.normalizeId("referendums", poll);
    const pinned = id ? await ctx.db.get(id) : null;
    const now = Date.now();
    const live = (
      await ctx.db
        .query("referendums")
        .withIndex("by_status_createdAt", (q) => q.eq("status", "active"))
        .order("desc")
        .take(30)
    ).filter((a) => a.closesAt > now);
    return {
      live: await Promise.all(
        (poll ? (pinned ? [pinned] : []) : live).map((a) =>
          decorate(ctx, a, p.key),
        ),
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
export const invitePreview = query({
  args: { invite: v.string(), day: v.number() },
  handler: async (ctx, { invite, day }) => {
    if (
      invite.length !== 32 ||
      !Number.isInteger(day) ||
      day < today() - 30 ||
      day > today()
    )
      return null;
    const s = await match(ctx, invite);
    if (!s || s.day !== day) return null;
    const r = await round(ctx, day);
    if (!r || s.choices.length !== r.questions.length) return null;
    const mine = stats(s, r);
    const scores = mine.flatMap((x) => (x.score === null ? [] : [x.score]));
    const avgScore = scores.length
      ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
      : null;
    const rarest =
      r.n >= 5
        ? mine.reduce((a, b) => (a.count < b.count ? a : b))
        : null;
    const rarestPct = rarest
      ? Math.round((rarest.count * 100) / rarest.n)
      : null;
    return { avgScore, rarestPct };
  },
});
export const surprise = query({
  args: {
    ...auth,
    seed: v.number(),
    excludeId: v.optional(v.id("referendums")),
  },
  handler: async (ctx, { token, seed, excludeId }) => {
    const p = await player(ctx, token);
    const recent = await ctx.db
      .query("referendums")
      .withIndex("by_createdAt")
      .order("desc")
      .take(50);
    const unvoted: Doc<"referendums">[] = [];
    for (const a of recent) {
      if (a._id === excludeId) continue;
      if (!(await voted(ctx, a._id, p.key))) unvoted.push(a);
    }
    if (!unvoted.length) return null;
    const picked = unvoted[Math.abs(Math.floor(seed)) % unvoted.length];
    return decorate(ctx, picked, p.key);
  },
});
export const myPrompts = query({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, { ids }) => {
    const out: {
      id: Id<"referendums">;
      question: string;
      featuredDay?: number;
      total: number;
    }[] = [];
    for (const raw of ids.slice(0, 20)) {
      const id = ctx.db.normalizeId("referendums", raw);
      if (!id) continue;
      const poll = await ctx.db.get(id);
      if (!poll) continue;
      out.push({
        id: poll._id,
        question: poll.question,
        featuredDay: poll.featuredDay,
        total: poll.yesCount + poll.noCount,
      });
    }
    return out;
  },
});

function equalHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function requireAdmin(ctx: QueryCtx, adminToken: string) {
  if (adminToken.length !== 64) fail("Unauthorized");
  const session = await ctx.db
    .query("adminSessions")
    .withIndex("tokenHash", (q) => q.eq("tokenHash", hash(adminToken)))
    .unique();
  if (!session || session.expiresAt <= Date.now()) fail("Unauthorized");
  return session;
}
export const checkAdminAttempt = internalMutation({
  args: {},
  handler: async (ctx) => {
    const minute = Math.floor(Date.now() / 60000);
    const row = await ctx.db
      .query("adminLimits")
      .withIndex("minute", (q) => q.eq("minute", minute))
      .first();
    if (row) {
      if (row.n >= 10) fail("Too many login attempts. Wait a minute.");
      await ctx.db.patch(row._id, { n: row.n + 1 });
    } else await ctx.db.insert("adminLimits", { minute, n: 1 });
  },
});
export const createAdminSession = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }) => {
    await ctx.db.insert("adminSessions", {
      tokenHash,
      expiresAt: Date.now() + 7 * DAY,
    });
  },
});
export const adminLogin = action({
  args: { password: v.string() },
  handler: async (ctx, { password }): Promise<string> => {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected)
      return fail(
        "Review login is not configured. Set ADMIN_PASSWORD in Convex env.",
      );
    await ctx.runMutation(internal.referendums.checkAdminAttempt, {});
    if (!equalHex(hash(password), hash(expected)))
      return fail("Wrong password.");
    const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    await ctx.runMutation(internal.referendums.createAdminSession, {
      tokenHash: hash(token),
    });
    return token;
  },
});
export const adminLogout = mutation({
  args: { adminToken: v.string() },
  handler: async (ctx, { adminToken }) => {
    if (adminToken.length !== 64) return;
    const session = await ctx.db
      .query("adminSessions")
      .withIndex("tokenHash", (q) => q.eq("tokenHash", hash(adminToken)))
      .unique();
    if (session) await ctx.db.delete(session._id);
  },
});
export const reviewSession = query({
  args: { adminToken: v.string() },
  handler: async (ctx, { adminToken }) => {
    if (adminToken.length !== 64) return false;
    const session = await ctx.db
      .query("adminSessions")
      .withIndex("tokenHash", (q) => q.eq("tokenHash", hash(adminToken)))
      .unique();
    return Boolean(session && session.expiresAt > Date.now());
  },
});
export const reviewList = query({
  args: {
    adminToken: v.string(),
    term: v.string(),
    filter: v.union(v.literal("community"), v.literal("live"), v.literal("all")),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { adminToken, term, filter, paginationOpts }) => {
    await requireAdmin(ctx, adminToken);
    const base = ctx.db.query("referendums");
    const search = term.trim().slice(0, 80);
    return (
      search
        ? base.withSearchIndex("search", (q) => {
            const s = q.search("question", search);
            if (filter === "community") return s.eq("source", "community");
            if (filter === "live") return s.eq("status", "active");
            return s;
          })
        : filter === "live"
          ? base
              .withIndex("by_status_createdAt", (q) => q.eq("status", "active"))
              .order("desc")
          : filter === "community"
            ? base
                .withIndex("by_source_createdAt", (q) =>
                  q.eq("source", "community"),
                )
                .order("desc")
            : base.withIndex("by_createdAt").order("desc")
    ).paginate({
      ...paginationOpts,
      numItems: Math.min(30, paginationOpts.numItems),
    });
  },
});
export const cleanupPollVotes = internalMutation({
  args: { id: v.id("referendums") },
  handler: async (ctx, { id }) => {
    const batch = await ctx.db
      .query("votes")
      .withIndex("by_referendum", (q) => q.eq("referendumId", id))
      .take(200);
    for (const v of batch) await ctx.db.delete(v._id);
    if (batch.length === 200)
      await ctx.scheduler.runAfter(
        0,
        internal.referendums.cleanupPollVotes,
        { id },
      );
  },
});
export const removePoll = mutation({
  args: { adminToken: v.string(), id: v.id("referendums") },
  handler: async (ctx, { adminToken, id }) => {
    await requireAdmin(ctx, adminToken);
    const poll = await ctx.db.get(id);
    if (!poll) return;
    await ctx.db.delete(id);
    const acts = await ctx.db
      .query("activity")
      .withIndex("by_poll", (q) => q.eq("poll", id))
      .take(100);
    for (const a of acts) await ctx.db.delete(a._id);
    const votes = await ctx.db
      .query("votes")
      .withIndex("by_referendum", (q) => q.eq("referendumId", id))
      .take(200);
    for (const v of votes) await ctx.db.delete(v._id);
    if (votes.length === 200)
      await ctx.scheduler.runAfter(
        0,
        internal.referendums.cleanupPollVotes,
        { id },
      );
  },
});
