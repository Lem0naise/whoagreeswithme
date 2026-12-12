import { Sketch, Mascot, Pair } from "./Sketch";
import { useEffect, useState } from "react";
import {
  usePaginatedQuery,
  useAction,
  useMutation,
  useQuery,
} from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "../convex/_generated/api";
import {
  DAY,
  dayNumber,
  guessEmoji,
  guessTier,
  scoreRank,
} from "../convex/game";
type Options = { left: string; right: string };
const standard = { left: "Agree", right: "Disagree" };
function pick(q: { options?: Options }, left: boolean) {
  return (q.options ?? standard)[left ? "left" : "right"];
}
const db = api.referendums;
const date = (day: number) =>
  new Date(day * DAY).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const pct = (n: number, d: number) =>
  d ? Math.round((n * 100) / d) + "%" : "—";
function readRoute() {
  const q = new URLSearchParams(location.search);
  const poll = q.get("poll") || "";
  const invite = q.get("invite") || undefined;
  const page = poll
    ? "Community"
    : location.pathname === "/review"
      ? "Review"
      : q.get("page") || "Daily";
  return { q, poll, invite, page };
}
const today = () => Math.floor(Date.now() / DAY);
const message = (e: unknown) =>
  e instanceof ConvexError
    ? String(e.data)
    : "Connection failed. Please try again.";
let creating: Promise<string> | undefined;
function getSavedPrompts(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem("my.prompts") || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function savePromptId(id: string) {
  try {
    const next = [id, ...getSavedPrompts().filter((x) => x !== id)].slice(0, 20);
    localStorage.setItem("my.prompts", JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
}
function FeaturedBanner() {
  const [ids] = useState(getSavedPrompts);
  const rows = useQuery(db.myPrompts, ids.length ? { ids } : "skip");
  const featured = rows?.filter((r) => r.featuredDay !== undefined) ?? [];
  if (!featured.length) return null;
  const top = featured[0];
  return (
    <section className="panel spotlight">
      <p className="label">★ your question made Today!</p>
      <p>
        <a href={"/?poll=" + top.id}>“{top.question}”</a> · {top.total}{" "}
        {top.total === 1 ? "vote" : "votes"}
      </p>
    </section>
  );
}
function Share({
  url,
  text,
  primary = true,
}: {
  url: string;
  text: string;
  primary?: boolean;
}) {
  const [status, set] = useState("");
  return (
    <>
      <button
        className={primary ? "primary" : undefined}
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ text, url });
            else {
              await navigator.clipboard.writeText(text + " " + url);
              set("Copied!");
            }
          } catch (e) {
            if (!(e instanceof Error && e.name === "AbortError")) set(url);
          }
        }}
      >
        {status === "Copied!" ? status : "Share link ↗"}
      </button>
      {status === url && (
        <input readOnly onFocus={(e) => e.target.select()} value={url} />
      )}
    </>
  );
}
async function download(
  day: number,
  choices: boolean[],
  questions: Board["questions"],
  opts: {
    common?: number;
    scores?: (number | null)[];
    avgScore?: number | null;
    streak?: number;
    rarest?: string;
  } = {},
) {
  const { common, scores, avgScore, streak, rarest } = opts;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1080;
  const c = canvas.getContext("2d")!;
  const art = await Promise.all(
    ["pip", "moss"].map(async (name) => {
      const img = new Image();
      img.src = "/assets/" + name + ".svg";
      await img.decode();
      return img;
    }),
  );
  await document.fonts.ready;
  c.fillStyle = "#271f2d";
  c.fillRect(0, 0, 1080, 1080);
  c.fillStyle = "#3a2e42";
  c.fillRect(54, 54, 972, 972);
  c.fillStyle = "#514057";
  for (let y = 100; y < 1020; y += 54) c.fillRect(54, y, 972, 1);
  c.textAlign = "center";
  c.fillStyle = "#ffda90";
  c.font = "700 66px Caveat";
  c.fillText("who agrees with me?", 540, 150);
  c.fillStyle = "#cbb7cf";
  c.font = '34px "Patrick Hand"';
  c.fillText(
    `day #${dayNumber(day)}${streak && streak >= 2 ? `  ·  ${streak} day streak` : `  ·  ${date(day)}`}`,
    540,
    208,
  );
  if (common !== undefined) {
    c.fillStyle = "#fff1df";
    c.font = '86px "Patrick Hand"';
    c.fillText(
      Math.round((common * 100) / choices.length) + "% compatible",
      540,
      322,
    );
  } else if (avgScore != null) {
    c.fillStyle = "#fff1df";
    c.font = '94px "Patrick Hand"';
    c.fillText(avgScore + "/100", 540, 314);
    c.fillStyle = "#bae0b4";
    c.font = "700 48px Caveat";
    c.fillText(scoreRank(avgScore), 540, 368);
  } else {
    c.fillStyle = "#fff1df";
    c.font = '84px "Patrick Hand"';
    c.fillText("how alike are we?", 540, 326);
  }
  art.forEach((img, i) => c.drawImage(img, 245 + i * 340, 400, 240, 196));
  c.fillStyle = "#edabb2";
  c.font = '76px "Patrick Hand"';
  c.fillText("♡", 540, 526);
  const step = choices.length <= 3 ? 250 : 170;
  const startX = 540 - ((choices.length - 1) * step) / 2;
  const tierColor = {
    hit: "#9ad69c",
    close: "#f6d48c",
    miss: "#756280",
    none: "",
  };
  choices.forEach((v, i) => {
    const x = startX + i * step;
    c.fillStyle = v ? "#b7dba8" : "#edabb2";
    c.beginPath();
    c.arc(x, 712, 62, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#33273c";
    c.font = '42px "Patrick Hand"';
    c.fillText(pick(questions[i], v), x, 726, 110);
    const tier = guessTier(scores?.[i] ?? null);
    if (tier !== "none") {
      c.fillStyle = tierColor[tier];
      c.beginPath();
      c.roundRect(x - 16, 792, 32, 32, 7);
      c.fill();
    }
  });
  c.fillStyle = "#ffefdd";
  c.font = '38px "Patrick Hand"';
  c.fillText(rarest || "can you beat my score?", 540, 892, 860);
  c.fillStyle = "#cbb7cf";
  c.font = '36px "Patrick Hand"';
  c.fillText(location.host || "whoagreeswith.me", 540, 964);
  const a = document.createElement("a");
  a.download = `whoagreeswithme-day-${dayNumber(day)}.png`;
  a.href = canvas.toDataURL();
  a.click();
}
type Board = NonNullable<FunctionReturnType<typeof db.board>>;
function Summary({
  data,
  day,
  token,
}: {
  data: Board;
  day: number;
  token: string;
}) {
  const share = useMutation(db.share);
  const [link, setLink] = useState(() =>
    data.invite
      ? location.origin + "/?day=" + day + "&invite=" + data.invite
      : "",
  );
  const [shareStatus, setShareStatus] = useState("");
  const [shareFallback, setShareFallback] = useState("");
  const [error, setError] = useState("");
  const total = data.questions.length;
  const common = data.friend?.filter((v, i) => v === data.choices[i]).length;
  const duel = data.duels;
  const streak = data.streak ?? 0;
  const scores = data.results.flatMap((r) =>
    r.score === null ? [] : [r.score],
  );
  const rare = data.results.reduce((a, b) => (a.count < b.count ? a : b));
  const avgScore = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : null;
  const rank = avgScore !== null ? scoreRank(avgScore) : null;
  const num = dayNumber(day);
  const grid = data.choices.map((c) => (c ? "🌱" : "🐱")).join(" ");
  const accuracyGrid = data.results.map((r) => guessEmoji(r.score)).join(" ");
  const shareText = [
    `whoagreeswith.me #${num}`,
    grid,
    avgScore !== null && rank
      ? `${accuracyGrid} · ${avgScore}/100 (${rank})`
      : null,
    streak >= 2 ? `🔥 ${streak} day streak` : null,
    "how alike are we?",
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
  const splitItem = data.friend
    ? data.results.find((r, i) => data.friend![i] !== r.agree)
    : undefined;
  const rarestText =
    data.n >= 5
      ? `Rarest take · ${pct(rare.count, rare.n)} picked “${pick(rare, rare.agree)}”`
      : "";

  async function onShare() {
    setError("");
    setShareFallback("");
    try {
      const url =
        link ||
        location.origin +
          "/?day=" +
          day +
          "&invite=" +
          (await share({ token, day }));
      if (!link) setLink(url);
      if (navigator.share) {
        try {
          await navigator.share({ text: shareText, url });
          setShareStatus("Shared!");
          return;
        } catch (e) {
          if (e instanceof Error && e.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(shareText + "\n" + url);
        setShareStatus("Copied!");
      } catch {
        setShareFallback(url);
      }
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <main className="summary">
      <section className="panel scorecard">
        <Pair />
        <p className="score-meta">
          <span>day #{num}</span>
          {streak >= 2 && (
            <span className="streak-pill">🔥 {streak} day streak</span>
          )}
          {data.n >= 2 && <span>{data.n} players</span>}
          {data.myCode && <span>{data.myCode}</span>}
        </p>
        <h1>
          {common !== undefined
            ? "You agree on " + common + " of " + total + "."
            : data.n < 2
              ? "all done!"
              : data.results.filter((r) => r.count * 2 > r.n).length +
                "/" +
                total +
                " with the majority"}
        </h1>
        {avgScore !== null && rank && (
          <div className="score-hero">
            <strong className="score-value">{avgScore}/100</strong>
            <span className="rank-pill">{rank}</span>
          </div>
        )}
        <div
          className="tile-strip"
          aria-label={
            avgScore !== null
              ? `Today’s picks and guess accuracy (${avgScore}/100)`
              : "Today’s picks"
          }
        >
          {data.results.map((r, i) => {
            const tier = guessTier(r.score);
            return (
              <div
                key={i}
                className={"tile " + (r.agree ? "yes" : "no")}
                title={
                  r.score !== null
                    ? `${pick(r, r.agree)} · guess ${r.guess}%`
                    : pick(r, r.agree)
                }
              >
                <span className="tile-pick">{pick(r, r.agree)}</span>
                {tier !== "none" && (
                  <span
                    className={"tier-dot " + tier}
                    aria-label={
                      tier === "hit"
                        ? "Spot-on guess"
                        : tier === "close"
                          ? "Close guess"
                          : "Way off guess"
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
        {data.friend && (
          <p className="split-callout">
            {splitItem
              ? `You split on “${splitItem.text}”`
              : `Same answers on all ${total}.`}
          </p>
        )}
        {duel.length > 0 && (
          <p className="muted-line">
            Room-reading duel · You{" "}
            {Math.round(duel.reduce((n, x) => n + x.mine, 0) / duel.length)} vs
            friend{" "}
            {Math.round(duel.reduce((n, x) => n + x.theirs, 0) / duel.length)}
          </p>
        )}
        {rarestText && <p className="muted-line">{rarestText}</p>}
        <div className="review-actions">
          <button className="primary" onClick={onShare}>
            {shareStatus === "Copied!"
              ? "Copied! Share again ↗"
              : shareStatus === "Shared!"
                ? "Shared! Send again ↗"
                : "Challenge a friend ↗"}
          </button>
          <button
            onClick={() =>
              download(day, data.choices, data.questions, {
                common,
                scores: data.results.map((r) => r.score),
                avgScore,
                streak,
                rarest: rarestText || undefined,
              }).catch(() =>
                setError("Couldn’t save your card. Please try again."),
              )
            }
          >
            Save card ↓
          </button>
        </div>
        {shareFallback && (
          <input
            className="share-fallback"
            readOnly
            onFocus={(e) => e.target.select()}
            value={shareFallback}
          />
        )}
        {error && <p role="alert">{error}</p>}
        {data.shared && (
          <p className="muted-line">
            {data.responses.length
              ? data.responses
                  .map((n) => n.name + " · " + pct(n.score, n.total))
                  .join(" · ")
              : "Waiting for friends…"}
          </p>
        )}
      </section>
      <details className="answers-drawer">
        <summary className="answers-toggle">
          <span>See today’s {total} answers</span>
          <span className="drawer-chevron" aria-hidden="true">
            ▾
          </span>
        </summary>
        <div className="answers-list">
          {data.results.map((r, i) => (
            <article key={i}>
              <h3>{r.text}</h3>
              <p className="muted-line">
                You: {pick(r, r.agree)}
                {data.friend && " · Friend: " + pick(r, data.friend[i])}
                {r.guess >= 0 && ` · Guess ${r.guess}%`}
              </p>
              <Bar
                yes={r.agree ? r.count : r.n - r.count}
                n={r.n}
                options={r.options}
                guess={r.guess >= 0 ? r.guess : undefined}
              />
            </article>
          ))}
        </div>
      </details>
      <FeaturedBanner />
      <AskForm
        token={token}
        heading="got any good questions?"
        hint="Drop a few into the community pile — they go live straight away."
      />
      <Comeback token={token} />
      <p>
        <a href={day === today() ? "/?page=Profile" : "/"}>
          {day === today() ? "My journal" : "Play today"} →
        </a>
      </p>
    </main>
  );
}
function Daily({
  token,
  now,
  invite,
  dayParam,
}: {
  token: string;
  now: number;
  invite?: string;
  dayParam: string | null;
}) {
  const day = invite ? Number(dayParam) : Math.floor(now / DAY);
  const enter = useMutation(db.enter),
    answer = useMutation(db.answer);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [picked, setPicked] = useState<boolean | null>(null),
    [guess, setGuess] = useState(50);
  const [reveal, show] = useState(-1);
  const [accepted, accept] = useState(!invite);
  const valid = Number.isInteger(day) && day > 0 && day <= today();
  const data = useQuery(
    db.board,
    valid && accepted ? { token, day, invite } : "skip",
  );
  useEffect(() => {
    if (valid && accepted)
      void enter({ token, day, invite }).catch((e) => setError(message(e)));
  }, [token, day, valid, enter, accepted]);
  if (!valid || (error && !data))
    return (
      <main>
        <p role="alert">{error || "Invalid challenge."}</p>
        <a href="/">Play today →</a>
      </main>
    );
  if (!accepted)
    return (
      <main>
        <p className="label">Friend challenge · {date(day)}</p>
        <Pair />
        <h1>how many will you agree on?</h1>
        <p>
          Your friend sees your match and player code. Existing picks carry
          over.
        </p>
        <button className="primary" onClick={() => accept(true)}>
          Compare with my friend →
        </button>{" "}
        <a href="/">Play solo</a>
      </main>
    );
  if (!data) return <main>Getting today’s questions…</main>;
  const i = data.choices.length;
  const total = data.questions.length;
  const last = data.answers[i - 1];
  const lastGuess = data.predictions?.[i - 1] ?? -1;
  const lastN = last ? last.yesCount + last.noCount : 0;
  const revealing = !!last && reveal === i - 1;
  if (i === total && !revealing) return <Summary {...{ token, day, data }} />;
  const question = data.questions[i];
  const left = question ? pick(question, true) : "",
    right = question ? pick(question, false) : "";
  const progress = revealing ? i - 1 : i;

  async function commit(agree: boolean, prediction: number) {
    setBusy(true);
    setError("");
    try {
      await answer({ token, day, index: i, agree, prediction });
      setPicked(null);
      setGuess(50);
      show(i);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="daily">
      <div className="track" aria-label={`question ${progress + 1} of ${total}`}>
        {data.questions.map((_, j) => (
          <div
            key={j}
            className={
              !revealing && progress === j
                ? "current"
                : j >= i
                  ? ""
                  : data.choices[j]
                    ? "lime"
                    : "purple"
            }
          >
            {!revealing && progress === j ? j + 1 : j < i ? "●" : ""}
          </div>
        ))}
      </div>
      {revealing ? (
        <section className="card reveal" aria-live="polite">
          <div className="tape" aria-hidden="true" />
          <small>
            {lastN} {lastN === 1 ? "vote" : "votes"}
          </small>
          <h1>{last.question}</h1>
          <Bar
            yes={last.yesCount}
            n={lastN}
            options={last.options}
            guess={lastGuess >= 0 ? lastGuess : undefined}
          />
          {lastGuess >= 0 && (
            <p className="muted-line">
              Your guess · {lastGuess}% {pick(last, true)}
            </p>
          )}
          <div className="checkpoint">
            <a href={"/?poll=" + last.id}>View poll</a>
            <button className="primary" onClick={() => show(-1)}>
              {i === total ? "See summary →" : "Next →"}
            </button>
          </div>
        </section>
      ) : picked !== null ? (
        <section className="card guess-card" key={i + "-guess"} aria-live="polite">
          <div className="tape" aria-hidden="true" />
          <div className="topic picked-badge">
            <Mascot cat={!picked} />
            you picked {picked ? left : right}
          </div>
          <h1>what did everyone else say?</h1>
          <div className="guess-box">
            <Bar yes={guess} n={100} options={{ left, right }} counts={false} />
            <input
              aria-label={"Percent picking " + left}
              type="range"
              min={0}
              max={100}
              value={guess}
              onChange={(e) => setGuess(+e.target.value)}
            />
          </div>
          <div className="checkpoint">
            <button
              disabled={busy}
              onClick={() => void commit(picked, -1)}
            >
              Skip
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void commit(picked, guess)}
            >
              Lock in guess →
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
      ) : (
        <section className="card" key={i}>
          <div className="tape" aria-hidden="true" />
          <h1 aria-live="polite">{question.text}</h1>
          <div className="actions">
            <button
              disabled={busy}
              className="lime"
              onClick={() => setPicked(true)}
            >
              <Mascot />
              {left}
            </button>
            <button
              disabled={busy}
              className="purple"
              onClick={() => setPicked(false)}
            >
              <Mascot cat />
              {right}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
      {day !== today() && <p className="timer">Catch-up game · unranked</p>}
    </main>
  );
}
function Bar({
  yes,
  n,
  options = standard,
  counts = true,
  guess,
}: {
  yes: number;
  n: number;
  options?: Options;
  counts?: boolean;
  guess?: number;
}) {
  return n ? (
    <>
      <div className="bar-wrap">
        <div className="bar">
          <div style={{ width: (100 * yes) / n + "%" }} />
        </div>
        {guess !== undefined && (
          <span
            className="guess-mark"
            style={{ left: `${guess}%` }}
            title={`Your guess: ${guess}% ${options.left}`}
            aria-label={`Your guess: ${guess}% ${options.left}`}
          />
        )}
      </div>
      <div className="row">
        <span>
          {options.left} {pct(yes, n)}
          {counts && ` (${yes})`}
        </span>
        <span>
          {options.right} {pct(n - yes, n)}
          {counts && ` (${n - yes})`}
        </span>
      </div>
    </>
  ) : (
    <p>No votes yet</p>
  );
}
function FriendName({ name }: { name: string }) {
  const [label, set] = useState(() => localStorage.getItem(name) || "");
  return (
    <input
      aria-label={"Private nickname for " + name}
      placeholder={name}
      maxLength={30}
      value={label}
      onChange={(e) => {
        set(e.target.value);
        localStorage.setItem(name, e.target.value);
      }}
    />
  );
}
function Profile({ token }: { token: string }) {
  const profile = useQuery(db.profile, { token });
  const days = profile?.days;
  if (!days) return <main>Loading profile…</main>;
  const friends = new Map<
    string,
    { matched: number; total: number; games: number }
  >();
  profile?.matches.forEach((m) => {
    const prev = friends.get(m.name) ?? { matched: 0, total: 0, games: 0 };
    friends.set(m.name, {
      matched: prev.matched + m.score,
      total: prev.total + m.total,
      games: prev.games + 1,
    });
  });
  const ranking = Array.from(friends, ([name, stats]) => ({
    name,
    ...stats,
    ratio: stats.total ? stats.matched / stats.total : 0,
  })).sort((a, b) => b.ratio - a.ratio);
  const all = days.flatMap((d) => d.results),
    decided = all.filter((r) => r.n >= 2 && r.count * 2 !== r.n);
  const rare = all
    .filter((r) => r.n >= 5)
    .sort((a, b) => a.count / a.n - b.count / b.n)[0];
  const majority = decided.filter((r) => r.count * 2 > r.n).length;
  let streak = 0,
    best = 0,
    run = 0;
  days.forEach(({ day }, i) => {
    run = i && days[i - 1].day === day + 1 ? run + 1 : 1;
    best = Math.max(run, best);
    if (days[0].day >= today() - 1 && days[0].day - day === i) streak++;
  });
  const scores = all.flatMap((r) => (r.score === null ? [] : [r.score]));
  return (
    <main>
      <p className="label">my journal</p>
      <h1 className="stamp">
        {decided.length < 5
          ? "still figuring you out…"
          : majority / decided.length < 0.4
            ? "proudly difficult"
            : majority / decided.length > 0.7
              ? "surprisingly normal"
              : "impossible to predict"}
      </h1>
      {rare && (
        <p className="muted-line">
          Rarest · {pct(rare.count, rare.n)} picked “{pick(rare, rare.agree)}” ·{" "}
          {rare.text}
        </p>
      )}
      <section className="panel">
        <div className="row">
          <strong>{all.length} opinions</strong>
          <strong>{streak} day streak</strong>
          <strong>Best {best}</strong>
        </div>
        <div className="week">
          {Array.from({ length: 7 }, (_, i) => today() - 6 + i).map((d) => (
            <span title={date(d)} key={d}>
              {days.some((item) => item.day === d) ? "✓" : "·"}
            </span>
          ))}
        </div>
        {decided.length > 0 && (
          <h2>{pct(majority, decided.length)} with the majority</h2>
        )}
        {scores.length > 0 && (
          <p className="muted-line">
            Prediction score ·{" "}
            {Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}/100
          </p>
        )}
      </section>
      <FeaturedBanner />
      <h2>friends</h2>
      {ranking.length ? (
        ranking.map((f) => (
          <article key={f.name} className="row">
            <FriendName name={f.name} />
            <strong style={{ whiteSpace: "nowrap" }}>
              {f.games} {f.games === 1 ? "game" : "games"} ·{" "}
              {pct(f.matched, f.total)}
            </strong>
          </article>
        ))
      ) : (
        <p className="muted-line">Share today’s link to compare.</p>
      )}
      {days.length > 0 && <h2>past days</h2>}
      {days.map((d) => (
        <article key={d.day}>
          <strong>{date(d.day)}</strong>
          {d.results.map((r) => (
            <p className="muted-line" key={r.text}>
              {r.text} · {pick(r, r.agree)} ({pct(r.count, r.n)})
            </p>
          ))}
        </article>
      ))}
      <p>
        <a href="/">Play today →</a>
      </p>
    </main>
  );
}
type Poll = FunctionReturnType<typeof db.archive>["page"][number];
function PollRow({ a, token }: { a: Poll; token: string }) {
  const vote = useMutation(db.vote);
  const [error, set] = useState(""),
    [busy, lock] = useState(false);
  const n = a.yesCount + a.noCount;
  const labels = a.options ?? standard;
  async function cast(choice: "yes" | "no") {
    lock(true);
    set("");
    try {
      await vote({ token, id: a._id, choice });
    } catch (e) {
      set(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <article className="poll">
      <small>
        {n} {n === 1 ? "vote" : "votes"}
      </small>
      <h3>
        <a href={"/?poll=" + a._id}>{a.question}</a>
      </h3>
      <Bar yes={a.yesCount} n={n} options={labels} />
      {a.mine ? (
        <p className={a.mine === "yes" ? "mine yes" : "mine no"}>
          <Mascot cat={a.mine === "no"} />
          You picked {pick(a, a.mine === "yes")}
        </p>
      ) : (
        <div className="actions">
          <button className="lime" disabled={busy} onClick={() => cast("yes")}>
            <Mascot />
            {labels.left}
          </button>
          <button className="purple" disabled={busy} onClick={() => cast("no")}>
            <Mascot cat />
            {labels.right}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}
function Comeback({ token }: { token: string }) {
  const a = useQuery(db.comeback, { token }),
    featured = useQuery(db.promoted, { token });
  if (!a && !featured) return null;
  return (
    <section className="returning">
      {a && (
        <>
          <h2>back in the spotlight</h2>
          <PollRow a={a} token={token} />
        </>
      )}
      {featured && (
        <>
          <h2>community pick</h2>
          <PollRow a={featured} token={token} />
        </>
      )}
    </section>
  );
}
type ExploreSort = "popular" | "latest" | "agree" | "disagree" | "divisive";
const exploreSorts: { id: ExploreSort; label: string }[] = [
  { id: "popular", label: "Most votes" },
  { id: "latest", label: "Latest" },
  { id: "agree", label: "Highest agree" },
  { id: "disagree", label: "Highest disagree" },
  { id: "divisive", label: "Most divisive" },
];
function Explore({ token }: { token: string }) {
  const [term, set] = useState(""),
    [sort, setSort] = useState<ExploreSort>("popular"),
    [surprise, setSurprise] = useState<{
      seed: number;
      excludeId?: Poll["_id"];
    } | null>(null);
  const randomPoll = useQuery(
    db.surprise,
    surprise ? { token, seed: surprise.seed, excludeId: surprise.excludeId } : "skip",
  );
  const { results, status, loadMore } = usePaginatedQuery(
    db.archive,
    { token, term, sort },
    { initialNumItems: 12 },
  );
  const roll = (excludeId?: Poll["_id"]) =>
    setSurprise({ seed: Math.floor(Math.random() * 100000), excludeId });
  return (
    <main>
      <div className="row">
        <h1>explore</h1>
        <button onClick={() => roll(randomPoll?._id)}>Surprise me</button>
      </div>
      {surprise && (
        <section className="panel">
          {randomPoll === undefined ? (
            <p className="muted-line">Finding an unvoted poll…</p>
          ) : randomPoll === null ? (
            <p className="muted-line">You’ve voted on everything here!</p>
          ) : (
            <PollRow a={randomPoll} token={token} />
          )}
          <div className="review-actions">
            {randomPoll && (
              <button
                className="primary"
                onClick={() => roll(randomPoll._id)}
              >
                Next unvoted →
              </button>
            )}
            <button onClick={() => setSurprise(null)}>Close</button>
          </div>
        </section>
      )}
      <input
        type="search"
        aria-label="Search all polls"
        placeholder="Search all polls…"
        maxLength={80}
        value={term}
        onChange={(e) => set(e.target.value)}
      />
      {!term.trim() && (
        <div className="tabs">
          {exploreSorts.map((s) => (
            <button
              key={s.id}
              aria-pressed={sort === s.id}
              onClick={() => setSort(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      {results.map((a) => (
        <PollRow key={a._id} a={a} token={token} />
      ))}
      {status === "Exhausted" && !results.length && <p>No polls found.</p>}
      {status === "CanLoadMore" ? (
        <button onClick={() => loadMore(12)}>More polls ↓</button>
      ) : (
        status.startsWith("Loading") && <p>Loading…</p>
      )}
    </main>
  );
}
function AskForm({
  token,
  heading,
  hint,
}: {
  token: string;
  heading: string;
  hint?: string;
}) {
  const [custom, toggle] = useState(false),
    [left, setLeft] = useState(""),
    [right, setRight] = useState(""),
    [text, set] = useState(""),
    [busy, setBusy] = useState(false),
    [posted, setPosted] = useState(0),
    [lastId, setLastId] = useState(""),
    [error, setError] = useState("");
  const submit = useMutation(db.submitQuestion);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const id = await submit({
        token,
        text,
        options: custom ? { left, right } : undefined,
      });
      savePromptId(id);
      set("");
      setLeft("");
      setRight("");
      toggle(false);
      setLastId(id);
      setPosted((n) => n + 1);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel ask-form" onSubmit={onSubmit}>
      <h2>{heading}</h2>
      {hint && <p className="muted-line">{hint}</p>}
      <input
        aria-label="Your question"
        required
        minLength={8}
        maxLength={160}
        value={text}
        placeholder={
          custom
            ? "How do you like your pizza?"
            : "Cold pizza beats hot pizza."
        }
        onChange={(e) => set(e.target.value)}
      />
      <label className="custom">
        <input
          type="checkbox"
          checked={custom}
          onChange={(e) => toggle(e.target.checked)}
        />{" "}
        Custom answers
      </label>
      {custom && (
        <div className="row">
          <input
            required
            aria-label="First answer"
            placeholder="Cold"
            maxLength={18}
            value={left}
            onChange={(e) => setLeft(e.target.value)}
          />
          <input
            required
            aria-label="Second answer"
            placeholder="Hot"
            maxLength={18}
            value={right}
            onChange={(e) => setRight(e.target.value)}
          />
        </div>
      )}
      <div className="review-actions">
        <button className="primary" disabled={busy}>
          {busy ? "Posting…" : "Go live →"}
        </button>
        {posted > 0 && (
          <span className="muted-line">
            {posted === 1 ? "Live! Got another?" : `${posted} live! Keep going`}{" "}
            {lastId && <a href={"/?poll=" + lastId}>View ↗</a>}
          </span>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
function Community({ token, poll }: { token: string; poll: string }) {
  const data = useQuery(db.community, { token, poll });
  return (
    <main>
      {!poll && <h1>community</h1>}
      {!poll && <AskForm token={token} heading="ask a question" />}
      {data?.live.length === 0 && (
        <p>
          {poll ? "Poll unavailable." : "No live polls right now. Ask one above."}
        </p>
      )}
      {data?.live.map((a) => (
        <section className="community-poll" key={a._id}>
          <PollRow a={a} token={token} />
          <Share
            primary={false}
            text={a.question}
            url={location.origin + "/?poll=" + a._id}
          />
        </section>
      ))}
      {poll && (
        <p>
          <a href="/?page=Explore">All polls →</a>
        </p>
      )}
    </main>
  );
}
function ReviewDashboard({
  adminToken,
  onLogout,
}: {
  adminToken: string;
  onLogout: () => void;
}) {
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<"community" | "live" | "all">(
    "community",
  );
  const [confirmId, setConfirmId] = useState("");
  const [error, setError] = useState("");
  const removePoll = useMutation(db.removePoll);
  const { results, status, loadMore } = usePaginatedQuery(
    db.reviewList,
    { adminToken, term, filter },
    { initialNumItems: 20 },
  );
  return (
    <main>
      <div className="row">
        <h1>review</h1>
        <button onClick={onLogout}>Log out</button>
      </div>
      <input
        type="search"
        aria-label="Search polls"
        placeholder="Search polls…"
        maxLength={80}
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      <div className="tabs">
        {(
          [
            ["community", "Community"],
            ["live", "Live"],
            ["all", "All"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {results.map((a) => {
        const n = a.yesCount + a.noCount;
        const labels = a.options ?? standard;
        return (
          <article className="poll" key={a._id}>
            <small>
              {a.source === "daily" ? "Daily" : "Community"} ·{" "}
              {a.status === "active" && a.closesAt > Date.now()
                ? "Live"
                : "Archive"}{" "}
              · {n} {n === 1 ? "vote" : "votes"} ·{" "}
              {new Date(a.createdAt).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
              })}
            </small>
            <h3>
              <a href={"/?poll=" + a._id}>{a.question}</a>
            </h3>
            <Bar yes={a.yesCount} n={n} options={labels} />
            {confirmId === a._id ? (
              <div className="review-actions">
                <button
                  className="danger"
                  onClick={async () => {
                    setError("");
                    try {
                      await removePoll({ adminToken, id: a._id });
                      setConfirmId("");
                    } catch (e) {
                      setError(message(e));
                    }
                  }}
                >
                  Confirm remove
                </button>
                <button onClick={() => setConfirmId("")}>Cancel</button>
              </div>
            ) : (
              <button onClick={() => setConfirmId(a._id)}>Remove</button>
            )}
          </article>
        );
      })}
      {status === "Exhausted" && !results.length && <p>No polls here.</p>}
      {status === "CanLoadMore" ? (
        <button onClick={() => loadMore(20)}>More polls ↓</button>
      ) : (
        status.startsWith("Loading") && <p>Loading…</p>
      )}
    </main>
  );
}
function Review() {
  const key = "review.session";
  const [adminToken, setAdminToken] = useState(() => {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const login = useAction(db.adminLogin);
  const logoutMut = useMutation(db.adminLogout);
  const valid = useQuery(
    db.reviewSession,
    adminToken ? { adminToken } : "skip",
  );
  useEffect(() => {
    if (adminToken && valid === false) {
      setAdminToken("");
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore storage failures */
      }
    }
  }, [adminToken, valid]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const next = await login({ password });
      try {
        localStorage.setItem(key, next);
      } catch {
        /* ignore storage failures */
      }
      setAdminToken(next);
      setPassword("");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    const t = adminToken;
    setAdminToken("");
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore storage failures */
    }
    if (t) await logoutMut({ adminToken: t }).catch(() => {});
  }

  if (adminToken && valid === undefined) return <main>Checking access…</main>;
  if (adminToken && valid)
    return <ReviewDashboard adminToken={adminToken} onLogout={logout} />;
  return (
    <main>
      <h1>review</h1>
      <form className="panel" onSubmit={onSubmit}>
        <label htmlFor="review-pw">Password</label>
        <input
          id="review-pw"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="primary" disabled={busy}>
          {busy ? "Checking…" : "Unlock →"}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
export default function App() {
  const { q, poll, invite, page } = readRoute();
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem("journal.theme") === "light";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    try {
      localStorage.setItem("journal.theme", light ? "light" : "dark");
    } catch {
      /* Session error is displayed below. */
    }
  }, [light]);
  const create = useAction(db.session);
  const [token, set] = useState(""),
    [error, report] = useState(""),
    [now, tick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    async function start() {
      try {
        const key = "daily.session";
        const t =
          localStorage.getItem(key) || (await (creating ??= create({})));
        localStorage.setItem(key, t);
        set(t);
      } catch (e) {
        report(message(e));
      }
    }
    void start();
  }, [create]);
  return (
    <>
      <div className="stars" aria-hidden="true">
        {["✧", "✦", "✧", "✧", "✦"].map((v, i) => (
          <i key={i}>{v}</i>
        ))}
      </div>
      <header>
        <a className="brand" href="/" aria-label="whoagreeswith.me">
          who agrees with <span>me?</span>
        </a>
        <button
          className="theme"
          aria-label={light ? "Use dark theme" : "Use light theme"}
          onClick={() => setLight(!light)}
        >
          <Sketch name={light ? "moon" : "sun"} />
        </button>
      </header>
      {page === "Review" ? (
        <Review />
      ) : error ? (
        <main role="alert">
          {error} <a href="/">Retry</a>
        </main>
      ) : !token ? (
        <main>Getting ready…</main>
      ) : page === "Community" ? (
        <Community token={token} poll={poll} />
      ) : page === "Profile" ? (
        <Profile token={token} />
      ) : page === "Explore" ? (
        <Explore token={token} key={Math.floor(now / DAY)} />
      ) : (
        <Daily
          key={Math.floor(now / DAY)}
          token={token}
          now={now}
          invite={invite}
          dayParam={q.get("day")}
        />
      )}
      <footer className="site-nav">
        <nav aria-label="Main navigation">
          {["Daily", "Profile", "Explore", "Community"].map((x, i) => (
            <a
              key={x}
              href={x === "Daily" ? "/" : "/?page=" + x}
              aria-current={page === x ? "page" : undefined}
            >
              <Sketch name={x} />
              {["today", "my journal", "explore", "community"][i]}
            </a>
          ))}
        </nav>
      </footer>
    </>
  );
}
