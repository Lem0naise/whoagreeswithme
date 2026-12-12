import { convexTest } from "convex-test";
import { expect, it, vi, afterEach } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import {
  prompts,
  insight,
  verdict,
  DAY,
  LAUNCH_DAY,
  dayNumber,
  guessEmoji,
  scoreRank,
} from "../convex/game";
const modules = import.meta.glob("../convex/**/*.ts");
const db = api.referendums;
const setup = () => convexTest(schema, modules);
const day = Math.floor(Date.now() / DAY);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
async function join(t: ReturnType<typeof setup>, invite?: string) {
  const token = await t.action(db.session, {});
  const args = { day, token, invite };
  await t.mutation(db.enter, args);
  return args;
}
async function finish(
  t: ReturnType<typeof setup>,
  args: Awaited<ReturnType<typeof join>>,
  agree = true,
) {
  for (let index = 0; index < 3; index++)
    await t.mutation(db.answer, {
      day: args.day,
      token: args.token,
      index,
      agree,
      prediction: 50,
    });
}
it("has three unique questions every day and accurate tie handling", () => {
  for (let i = 0; i < 365; i++)
    expect(new Set(prompts(day + i).map((p) => p.text)).size).toBe(3);
  expect(verdict(0, 0)).toBe("No votes");
  expect(verdict(1, 2)).toBe("Tie");
  expect(verdict(500, 1001)).toBe("Disagree");
});
it("suppresses small and noisy associations", () => {
  const bins = Array(8).fill(0);
  bins[0] = bins[5] = 40;
  expect(insight(bins)).toBeNull();
  bins[1] = bins[4] = 40;
  expect(insight(bins)).toBeNull();
  bins[0] = bins[5] = 160;
  expect(insight(bins)?.difference).toBe(60);
});
it("rejects forgery, duplicates and invalid guesses", async () => {
  const t = setup(),
    p = await join(t);
  const input = { day, token: p.token, index: 0, agree: true, prediction: 42 };
  await expect(
    t.mutation(db.answer, { ...input, token: "fake" }),
  ).rejects.toThrow();
  await expect(
    t.mutation(db.answer, { ...input, prediction: 101 }),
  ).rejects.toThrow();
  await t.mutation(db.answer, input);
  await expect(t.mutation(db.answer, input)).rejects.toThrow();
  expect((await t.query(db.board, p))?.n).toBe(0);
});
it("reveals a comparison only after both finish and scores predictions", async () => {
  const t = setup(),
    a = await join(t);
  await finish(t, a);
  const invite = await t.mutation(db.share, { day, token: a.token });
  const b = await join(t, invite);
  expect((await t.query(db.board, b))?.friend).toBeNull();
  await finish(t, b, false);
  const board = await t.query(db.board, b);
  expect(board?.friend).toEqual(Array(3).fill(true));
  expect(board?.results[0].score).toBe(100);
  expect((await t.query(db.board, a))?.responses[0].score).toEqual(0);
  expect(
    (await t.query(db.profile, { token: a.token })).days[0].results[0].count,
  ).toBe(1);
});
it("keeps late challenges out of final tallies", async () => {
  const t = setup(),
    a = await join(t);
  await finish(t, a);
  const invite = await t.mutation(db.share, { day, token: a.token });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime((day + 1) * DAY);
  const b = await join(t, invite);
  await finish(t, b, false);
  expect((await t.query(db.explore, { before: day + 1 }))[0].n).toBe(1);
});
it("publishes community polls straight to live, allows multiple per hour up to 10, expires after 24h and preserves links", async () => {
  const t = setup(),
    a = await join(t);
  const form = { token: a.token, text: "Toast should be burnt." };
  const id = await t.mutation(db.submitQuestion, form);
  for (let i = 1; i < 10; i++)
    await t.mutation(db.submitQuestion, {
      token: a.token,
      text: `Extra prompt number ${i}`,
    });
  await expect(t.mutation(db.submitQuestion, form)).rejects.toThrow(/10/);
  const read = () => t.query(db.community, { token: a.token, poll: "" });
  const live = (await read()).live.find((p) => p._id === id)!;
  expect(live.question).toBe(form.text);
  expect(live.status).toBe("active");
  await t.mutation(db.vote, { token: a.token, id: live._id, choice: "no" });
  await expect(
    t.mutation(db.vote, { token: a.token, id: live._id, choice: "yes" }),
  ).rejects.toThrow();
  expect((await read()).live.find((p) => p._id === id)?.noCount).toBe(1);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + DAY + 1);
  await t.mutation(internal.referendums.maintainInternal, {});
  expect(await t.query(db.preview, { poll: live._id })).toBe(form.text);
  expect((await read()).live).toHaveLength(0);
});
it("counts returning players and repeat matches once per day", async () => {
  const t = setup(),
    a = await join(t),
    b = await join(t);
  await finish(t, a);
  await finish(t, b);
  const invite = await t.mutation(db.share, { day, token: a.token });
  for (let i = 0; i < 2; i++) await t.mutation(db.enter, { ...b, invite });
  expect((await t.query(db.profile, { token: b.token })).matches).toHaveLength(
    1,
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime((day + 1) * DAY);
  await t.mutation(db.enter, { ...a, day: day + 1 });
  for (let index = 0; index < 3; index++)
    await t.mutation(db.answer, {
      day: day + 1,
      token: a.token,
      index,
      agree: true,
      prediction: -1,
    });
  expect((await t.query(internal.referendums.metrics, {}))[1]).toMatchObject({
    nextDay: 1,
    liveFinishes: 2,
    acceptedInvites: 1,
    finishedInvites: 1,
  });
});
it("keeps counters consistent for a simulated burst of 100 players", async () => {
  const t = setup();
  const group = await Promise.all(Array.from({ length: 100 }, () => join(t)));
  await Promise.all(group.map((p, i) => finish(t, p, i < 60)));
  const b = await t.query(db.board, group[0]);
  expect(b?.n).toBe(100);
  expect(b?.results[0].count).toBe(60);
});
it("allows returning friends to compare, prevents expired links and ignores late streaks", async () => {
  const t = setup(),
    a = await join(t);
  await finish(t, a);
  const invite = await t.mutation(db.share, { day, token: a.token });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime((day + 2) * DAY);
  const b = await join(t, invite);
  await finish(t, b);
  expect((await t.query(db.board, b))?.duels).toEqual([]);
  expect((await t.query(db.profile, { token: b.token })).days).toEqual([]);
  vi.setSystemTime((day + 31) * DAY);
  await expect(t.mutation(db.enter, b)).rejects.toThrow();
  expect(await t.query(db.board, b)).toBeNull();
});
it("blocks public links in community submissions", async () => {
  const t = setup(),
    a = await join(t);
  await expect(
    t.mutation(db.submitQuestion, {
      token: a.token,
      text: "Go to https://example.com",
    }),
  ).rejects.toThrow();
});

it("counts incomplete games immediately and resurfaces popular old polls without changing the original round", async () => {
  const t = setup(),
    a = await join(t);
  await t.mutation(db.answer, {
    token: a.token,
    day,
    index: 0,
    agree: true,
    prediction: -1,
  });
  const last = (await t.query(db.board, a))!.answers[0]!;
  expect(last.yesCount).toBe(1);
  const archive = (
    term = "",
    sort: "popular" | "latest" | "agree" | "disagree" | "divisive" = "popular",
  ) =>
    t.query(db.archive, {
      term,
      sort,
      token: a.token,
      paginationOpts: { numItems: 10, cursor: null },
    });
  expect((await archive()).page[0].mine).toBe("yes");
  expect(
    (await archive(last.question.split(" ")[0])).page.some(
      (x) => x._id === last.id,
    ),
  ).toBe(true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime((day + 1) * DAY);
  for (let i = 0; i < 3; i++) {
    expect(await t.query(db.comeback, { token: a.token })).toBeNull();
    const token = await t.action(db.session, {});
    await t.mutation(db.vote, { token, id: last.id, choice: "no" });
    await expect(
      t.mutation(db.vote, { token, id: last.id, choice: "no" }),
    ).rejects.toThrow();
  }
  expect((await t.query(db.comeback, { token: a.token }))?.noCount).toBe(3);
  expect((await t.query(db.explore, { before: day + 1 }))[0].n).toBe(0);
});
it("preserves custom labels on immediate community polls", async () => {
  const t = setup(),
    { token } = await join(t);
  const text = "Choose a side",
    options = { left: "Cats", right: "Dogs" };
  await expect(
    t.mutation(db.submitQuestion, {
      token,
      text,
      options: { left: "dogs", right: " Dogs " },
    }),
  ).rejects.toThrow();
  await t.mutation(db.submitQuestion, { token, text, options });
  const live = (await t.query(db.community, { token, poll: "" })).live[0];
  expect(live.options).toEqual(options);
  expect(live.source).toBe("community");
});
it("protects the review page with a password and removes inappropriate polls cleanly", async () => {
  const t = setup(),
    a = await join(t);
  const badId = await t.mutation(db.submitQuestion, {
    token: a.token,
    text: "Inappropriate community post",
  });
  await t.mutation(db.vote, { token: a.token, id: badId, choice: "yes" });

  await expect(
    t.action(db.adminLogin, { password: "secret" }),
  ).rejects.toThrow(/not configured/i);

  vi.stubEnv("ADMIN_PASSWORD", "top-secret-pass");
  await expect(
    t.action(db.adminLogin, { password: "wrong" }),
  ).rejects.toThrow(/Wrong password/);
  await expect(
    t.query(db.reviewList, {
      adminToken: "fake",
      term: "",
      filter: "community",
      paginationOpts: { numItems: 10, cursor: null },
    }),
  ).rejects.toThrow();
  await expect(
    t.mutation(db.removePoll, { adminToken: "fake", id: badId }),
  ).rejects.toThrow();

  const adminToken = await t.action(db.adminLogin, {
    password: "top-secret-pass",
  });
  expect(await t.query(db.reviewSession, { adminToken })).toBe(true);

  const list = await t.query(db.reviewList, {
    adminToken,
    term: "",
    filter: "community",
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(list.page.some((p) => p._id === badId)).toBe(true);

  await t.mutation(db.removePoll, { adminToken, id: badId });
  expect(await t.run((ctx) => ctx.db.get(badId))).toBeNull();
  expect(
    await t.run((ctx) =>
      ctx.db
        .query("votes")
        .withIndex("by_referendum", (q) => q.eq("referendumId", badId))
        .collect(),
    ),
  ).toHaveLength(0);
  expect((await t.query(db.community, { token: a.token, poll: "" })).live).toHaveLength(0);

  await t.mutation(db.adminLogout, { adminToken });
  expect(await t.query(db.reviewSession, { adminToken })).toBe(false);
  await expect(
    t.mutation(db.removePoll, { adminToken, id: badId }),
  ).rejects.toThrow();
});
it("keeps one pick-one question in each new round of three", () => {
  for (let i = 0; i < 100; i++) {
    const list = prompts(day + i);
    expect(list).toHaveLength(3);
    expect(list.filter((q) => q.options)).toHaveLength(1);
    expect(list[0].options).toBeUndefined();
    expect(list[1].options).toBeDefined();
    expect(list[2].options).toBeUndefined();
  }
});
it("sorts explore polls by highest agree, highest disagree, and most divisive", async () => {
  const t = setup();
  const viewer = await join(t);
  const voters = await Promise.all(
    Array.from({ length: 10 }, () => t.action(db.session, {})),
  );
  const polls = await t.run(async (ctx) => {
    const now = Date.now();
    const make = (question: string) =>
      ctx.db.insert("referendums", {
        question,
        createdAt: now,
        closesAt: now + DAY,
        status: "historic",
        yesCount: 0,
        noCount: 0,
        total: 0,
        agreeRate: -1,
        disagreeRate: -1,
        closeness: -1,
      });
    return {
      agree: await make("Mostly agree"),
      disagree: await make("Mostly disagree"),
      split: await make("Evenly split"),
      empty: await make("Unvoted poll"),
    };
  });
  // Mostly agree: 9 yes, 1 no
  for (let i = 0; i < 10; i++)
    await t.mutation(db.vote, {
      token: voters[i],
      id: polls.agree,
      choice: i < 9 ? "yes" : "no",
    });
  // Mostly disagree: 1 yes, 9 no
  for (let i = 0; i < 10; i++)
    await t.mutation(db.vote, {
      token: voters[i],
      id: polls.disagree,
      choice: i < 1 ? "yes" : "no",
    });
  // Evenly split: 5 yes, 5 no
  for (let i = 0; i < 10; i++)
    await t.mutation(db.vote, {
      token: voters[i],
      id: polls.split,
      choice: i < 5 ? "yes" : "no",
    });
  const fetchSort = (
    sort: "popular" | "latest" | "agree" | "disagree" | "divisive",
  ) =>
    t
      .query(db.archive, {
        token: viewer.token,
        term: "",
        sort,
        paginationOpts: { numItems: 20, cursor: null },
      })
      .then((res) => res.page.map((p) => p.question));

  const byAgree = await fetchSort("agree");
  expect(byAgree[0]).toBe("Mostly agree");
  expect(byAgree[1]).toBe("Evenly split");
  expect(byAgree[2]).toBe("Mostly disagree");

  const byDisagree = await fetchSort("disagree");
  expect(byDisagree[0]).toBe("Mostly disagree");
  expect(byDisagree[1]).toBe("Evenly split");
  expect(byDisagree[2]).toBe("Mostly agree");

  const byDivisive = await fetchSort("divisive");
  expect(byDivisive[0]).toBe("Evenly split");
  expect(byDivisive.slice(1, 3).sort()).toEqual([
    "Mostly agree",
    "Mostly disagree",
  ]);
  expect(byDivisive.indexOf("Unvoted poll")).toBeGreaterThanOrEqual(3);
});
it("imports older partial plays once and preserves the first permanent vote", async () => {
  const t = setup(),
    a = await join(t);
  const poll = await t.run(async (ctx) => {
    const play = (await ctx.db.query("plays").first())!;
    const round = (await ctx.db.query("rounds").first())!;
    await ctx.db.patch(play._id, {
      choices: [true],
      predictions: [-1],
      indexed: undefined,
    });
    await ctx.db.patch(round._id, { attached: undefined, polls: undefined });
    return round.polls![0];
  });
  for (let i = 0; i < 2; i++)
    await t.mutation(internal.referendums.maintainInternal, {});
  expect(await t.run((ctx) => ctx.db.get(poll))).toMatchObject({
    yesCount: 1,
    noCount: 0,
    total: 1,
  });
  await expect(
    t.mutation(db.vote, { token: a.token, id: poll, choice: "no" }),
  ).rejects.toThrow();
});
it("graduates top voted community polls into Today's 3 without repeats or double-counting", async () => {
  const t = setup();
  const alice = await t.action(db.session, {});
  const bob = await t.action(db.session, {});

  const low = await t.mutation(db.submitQuestion, {
    token: alice,
    text: "Community low vote question",
  });
  const top = await t.mutation(db.submitQuestion, {
    token: alice,
    text: "Community top vote question",
    options: { left: "Tea", right: "Coffee" },
  });
  await t.mutation(db.submitQuestion, {
    token: alice,
    text: "Community zero vote question",
  });

  await t.mutation(db.vote, { token: alice, id: low, choice: "yes" });
  await t.mutation(db.vote, { token: alice, id: top, choice: "yes" });
  await t.mutation(db.vote, { token: bob, id: top, choice: "no" });

  // Next day opens: top (2 votes) and low (1 vote) graduate; slot 3 falls back to bank.
  // Zero-vote poll stays unfeatured and does not take slot 3.
  vi.useFakeTimers({ toFake: ["Date"] });
  const nextDay = day + 1;
  vi.setSystemTime(nextDay * DAY);

  await t.mutation(db.enter, { token: alice, day: nextDay });
  const board = await t.query(db.board, { token: alice, day: nextDay });
  expect(board?.questions.map((q) => q.text)).toEqual([
    "Community top vote question",
    "Community low vote question",
    prompts(nextDay)[0].text,
  ]);
  expect(board?.questions[0].options).toEqual({ left: "Tea", right: "Coffee" });

  // Alice already voted on top & low in Community; playing Today completes cleanly without double-counting.
  for (let index = 0; index < 3; index++)
    await t.mutation(db.answer, {
      day: nextDay,
      token: alice,
      index,
      agree: false,
      prediction: 50,
    });
  expect(await t.run((ctx) => ctx.db.get(top))).toMatchObject({
    yesCount: 1,
    noCount: 1,
    total: 2,
    featuredDay: nextDay,
  });

  // Day after next does not repeat graduated polls.
  const dayAfter = nextDay + 1;
  vi.setSystemTime(dayAfter * DAY);
  await t.mutation(db.enter, { token: alice, day: dayAfter });
  const nextBoard = await t.query(db.board, { token: alice, day: dayAfter });
  expect(nextBoard?.questions.map((q) => q.text)).toEqual(
    prompts(dayAfter).map((q) => q.text),
  );
});
it("serves invite preview hooks without leaking choices, random unvoted polls, and author featured status", async () => {
  const t = setup();
  const a = await join(t),
    b = await join(t);
  await finish(t, a, true);
  await finish(t, b, false);
  const invite = await t.mutation(db.share, { day, token: a.token });
  const preview = await t.query(db.invitePreview, { invite, day });
  expect(preview).toEqual({ avgScore: 100, rarestPct: null });
  expect(await t.query(db.invitePreview, { invite: "bad", day })).toBeNull();

  const customId = await t.mutation(db.submitQuestion, {
    token: a.token,
    text: "Surprise unvoted poll?",
  });
  const pick = await t.query(db.surprise, { token: b.token, seed: 0 });
  expect(pick?._id).toBe(customId);
  await t.mutation(db.vote, { token: b.token, id: customId, choice: "yes" });
  expect(await t.query(db.surprise, { token: b.token, seed: 0 })).toBeNull();

  const mine = await t.query(db.myPrompts, { ids: [customId, "invalid"] });
  expect(mine).toEqual([
    {
      id: customId,
      question: "Surprise unvoted poll?",
      featuredDay: undefined,
      total: 1,
    },
  ]);
});
it("reports daily streak, invite token, day number, and guess accuracy helpers", async () => {
  expect(dayNumber(LAUNCH_DAY)).toBe(1);
  expect(dayNumber(LAUNCH_DAY + 4)).toBe(5);
  expect(guessEmoji(95)).toBe("🟩");
  expect(guessEmoji(80)).toBe("🟨");
  expect(guessEmoji(40)).toBe("⬛");
  expect(guessEmoji(null)).toBe("⬜");
  expect(scoreRank(92)).toBe("telepathic");
  expect(scoreRank(80)).toBe("reads the room");
  expect(scoreRank(20)).toBe("from another planet");

  const t = setup();
  vi.useFakeTimers();
  vi.setSystemTime(day * DAY);
  const token = await t.action(db.session, {});
  await t.mutation(db.enter, { token, day });
  await finish(t, { token, day }, true);
  vi.setSystemTime((day + 1) * DAY);
  await t.mutation(db.enter, { token, day: day + 1 });
  await finish(t, { token, day: day + 1 }, false);
  const invite = await t.mutation(db.share, { token, day: day + 1 });
  const board = await t.query(db.board, { token, day: day + 1 });
  expect(board?.streak).toBe(2);
  expect(board?.invite).toBe(invite);
});
