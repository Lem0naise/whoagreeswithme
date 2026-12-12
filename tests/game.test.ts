import { convexTest } from "convex-test";
import { expect, it, vi, afterEach } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { prompts, insight, verdict, DAY } from "../convex/game";
const modules = import.meta.glob("../convex/**/*.ts");
const db = api.referendums;
const setup = () => convexTest(schema, modules);
const day = Math.floor(Date.now() / DAY);
afterEach(() => vi.useRealTimers());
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
  for (let index = 0; index < 5; index++)
    await t.mutation(db.answer, {
      ...{ day, token: args.token },
      index,
      agree,
      prediction: 50,
    });
}
it("has five statements every day and accurate tie handling", () => {
  for (let i = 0; i < 365; i++)
    expect(new Set(prompts(day + i).map((p) => p.text)).size).toBe(5);
  expect(verdict(0, 0)).toBe("No votes");
  expect(verdict(1, 2)).toBe("Tie");
  expect(verdict(500, 1001)).toBe("Disagree");
});
it("suppresses small and noisy associations", () => {
  const bins = Array(32).fill(0);
  bins[0] = bins[17] = 40;
  expect(insight(bins)).toBeNull();
  bins[1] = bins[16] = 40;
  expect(insight(bins)).toBeNull();
  bins[0] = bins[17] = 160;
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
  expect(board?.friend).toEqual(Array(5).fill(true));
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
it("moderates, limits submissions, promotes at ten, preserves votes and stable links", async () => {
  const t = setup(),
    a = await join(t);
  const form = { token: a.token, text: "Toast should be burnt." };
  await t.mutation(db.submitQuestion, form);
  await expect(t.mutation(db.submitQuestion, form)).rejects.toThrow();
  const read = () =>
    t.query(db.community, { token: a.token, poll: "", before: Date.now() });
  expect((await read()).pending).toHaveLength(0);
  const id = await t.run(
    async (ctx) => (await ctx.db.query("inbox").first())!._id,
  );
  await t.mutation(internal.referendums.review, { id, accept: true });
  const q = (await read()).pending[0];
  for (let i = 0; i < 10; i++)
    await t.mutation(db.approveQuestion, {
      token: i ? (await join(t)).token : a.token,
      id: q._id,
      choice: "no",
    });
  const live = (await read()).live[0];
  expect(live.noCount).toBe(10);
  await expect(
    t.mutation(db.vote, { token: a.token, id: live._id, choice: "yes" }),
  ).rejects.toThrow();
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
  for (let index = 0; index < 5; index++)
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
it("expires old pending questions and blocks public links in submissions", async () => {
  const t = setup(),
    a = await join(t);
  await expect(
    t.mutation(db.submitQuestion, {
      token: a.token,
      text: "Go to https://example.com",
    }),
  ).rejects.toThrow();
  const id = await t.run((ctx) =>
    ctx.db.insert("questionSubmissions", {
      status: "pending",
      createdAt: Date.now() - 8 * DAY,
      text: "Old suggestion",
      yesCount: 0,
      noCount: 0,
    }),
  );
  await t.mutation(internal.referendums.maintainInternal, {});
  expect(await t.run((ctx) => ctx.db.get(id))).toBeNull();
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
  const last = (await t.query(db.board, a))!.answers[0];
  expect(last.yesCount).toBe(1);
  const archive = (term = "") =>
    t.query(db.archive, {
      term,
      popular: true,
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
it("preserves labels through moderation and promotion", async () => {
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
  const id = await t.run(
    async (ctx) => (await ctx.db.query("inbox").first())!._id,
  );
  await t.mutation(internal.referendums.review, { id, accept: true });
  const pending = (
    await t.query(db.community, { token, poll: "", before: Date.now() })
  ).pending[0];
  for (let i = 0; i < 10; i++)
    await t.mutation(db.approveQuestion, {
      token: await t.action(db.session, {}),
      id: pending._id,
      choice: "yes",
    });
  const live = (
    await t.query(db.community, { token, poll: "", before: Date.now() })
  ).live[0];
  expect(live.options).toEqual(options);
  expect(live.yesCount).toBe(10);
});
it("keeps two pick-one questions in each new round", () => {
  for (let i = 0; i < 100; i++) {
    const list = prompts(day + i);
    expect(list.filter((q) => q.options)).toHaveLength(2);
    expect(list[0].options).toBeUndefined();
    expect(list[4].options).toBeUndefined();
  }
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
