import { Sketch, Player, Pair } from "./Sketch";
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
import { DAY, topics } from "../convex/game";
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
const clock = (ms: number) =>
  new Date(Math.max(0, ms)).toISOString().slice(11, 19);
const params = new URLSearchParams(location.search);
const invite = params.get("invite") || undefined;
const poll = params.get("poll") || "";
const page = poll ? "Community" : params.get("page") || "Daily";
const today = () => Math.floor(Date.now() / DAY);
const message = (e: unknown) =>
  e instanceof ConvexError
    ? String(e.data)
    : "Connection failed. Please try again.";
let creating: Promise<string> | undefined;
function Share({ url, text }: { url: string; text: string }) {
  const [status, set] = useState("");
  return (
    <>
      <button
        className="primary"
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
  common?: number,
) {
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
  c.font = "700 70px Caveat";
  c.fillText("who agrees with me?", 540, 175);
  c.fillStyle = "#fff1df";
  c.font = '88px "Patrick Hand"';
  c.fillText(
    common === undefined ? "how alike are we?" : common * 20 + "% compatible",
    540,
    340,
  );
  art.forEach((img, i) => c.drawImage(img, 245 + i * 340, 375, 250, 204));
  c.fillStyle = "#edabb2";
  c.fillText("♡", 540, 508);
  choices.forEach((v, i) => {
    c.fillStyle = v ? "#b7dba8" : "#edabb2";
    c.beginPath();
    c.arc(200 + i * 170, 705, 65, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#33273c";
    c.font = '44px "Patrick Hand"';
    c.fillText(pick(questions[i], v), 200 + i * 170, 720, 115);
  });
  c.fillStyle = "#ffefdd";
  c.font = '42px "Patrick Hand"';
  c.fillText("my five · " + date(day), 540, 870);
  c.fillText(location.host, 540, 958);
  const a = document.createElement("a");
  a.download = "daily-five-" + day + ".png";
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
  const [link, setLink] = useState(""),
    [error, setError] = useState("");
  const common = data.friend?.filter((v, i) => v === data.choices[i]).length;
  const duel = data.duels;
  const scores = data.results.flatMap((r) =>
    r.score === null ? [] : [r.score],
  );
  const rare = data.results.reduce((a, b) => (a.count < b.count ? a : b));
  return (
    <main>
      <Pair />
      <p className="label">today’s five · {date(day)}</p>
      <h1>
        {common !== undefined
          ? "You agree on " + common + " of 5."
          : data.n < 2
            ? "that’s all five!"
            : data.results.filter((r) => r.count * 2 > r.n).length +
              "/5 with the majority"}
      </h1>
      {data.myCode && <small>Friend code · {data.myCode}</small>}
      <p>
        {data.n} finished · {day === today() ? "live" : "final"}
      </p>
      {duel.length > 0 && (
        <p>
          Prediction duel · You{" "}
          {Math.round(duel.reduce((n, x) => n + x.mine, 0) / duel.length)} vs
          friend{" "}
          {Math.round(duel.reduce((n, x) => n + x.theirs, 0) / duel.length)} out
          of 100 on {duel.length} shared guesses
        </p>
      )}
      {scores.length > 0 && (
        <p>
          Prediction score ·{" "}
          {Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}/100
          across {scores.length} guesses
        </p>
      )}
      {data.n >= 5 && (
        <p>
          Rarest pick · {pct(rare.count, rare.n)} picked “
          {pick(rare, rare.agree)}” · {rare.text}
        </p>
      )}
      <section className="panel accent">
        <p>
          Friends see your picks and scores after playing. Link lasts 30 days.
        </p>
        {link ? (
          <Share
            text="I played the daily five. How many will we agree on?"
            url={link}
          />
        ) : (
          <button
            className="primary"
            onClick={async () => {
              try {
                setLink(
                  location.origin +
                    "/?day=" +
                    day +
                    "&invite=" +
                    (await share({ token, day })),
                );
              } catch (e) {
                setError(message(e));
              }
            }}
          >
            Create friend challenge ↗
          </button>
        )}{" "}
        <button
          onClick={() =>
            download(day, data.choices, data.questions, common).catch(() =>
              setError("Couldn’t save your card. Please try again."),
            )
          }
        >
          Save my card ↓
        </button>
        {error && <p role="alert">{error}</p>}
        {data.shared && (
          <p>
            Friend matches ·{" "}
            {data.responses.length
              ? data.responses
                  .map((n) => n.name + " · " + n.score * 20 + "%")
                  .join(" · ")
              : "Waiting for friends"}
          </p>
        )}
      </section>
      {data.results.map((r, i) => (
        <article key={i}>
          <h3>{r.text}</h3>
          <p>
            You · {pick(r, r.agree)}{" "}
            {data.friend && " / Friend · " + pick(r, data.friend[i])}
          </p>
          <Bar
            yes={r.agree ? r.count : r.n - r.count}
            n={r.n}
            options={r.options}
          />
          {r.guess >= 0 && (
            <p>
              Guess · {r.guess}% {pick(r, true)} ·{" "}
              {r.score === null ? "Waiting for more players" : r.score + "/100"}
            </p>
          )}
        </article>
      ))}
      <Comeback token={token} />
      <a href={day === today() ? "?page=Profile" : "/"}>
        {day === today() ? "See my opinion profile" : "Play today’s five"} →
      </a>
    </main>
  );
}
function Daily({ token, now }: { token: string; now: number }) {
  const day = invite ? Number(params.get("day")) : Math.floor(now / DAY);
  const enter = useMutation(db.enter),
    answer = useMutation(db.answer);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [guess, setGuess] = useState<number | null>(null);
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
  if (!data) return <main>Dealing today’s five…</main>;
  const i = data.choices.length;
  if (i === 5) return <Summary {...{ token, day, data }} />;
  const question = data.questions[i];
  const left = pick(question, true),
    right = pick(question, false);
  const mascot = (day + i * 2 + Math.floor(i / 3)) % 6;
  const last = data.answers[i - 1];
  const revealing = !!last && reveal === i - 1;
  const progress = revealing ? i - 1 : i;

  async function vote(agree: boolean) {
    setBusy(true);
    setError("");
    try {
      await answer({ token, day, index: i, agree, prediction: guess ?? -1 });
      show(i);
      setGuess(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="daily">
      <div className="dateline">
        {invite ? "friend challenge" : "today’s five"} <span>·</span>{" "}
        {date(day)}
      </div>
      <div className="track" aria-label={`question ${progress + 1} of 5`}>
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
          {i === 3 && !invite ? (
            <>
              <h2>your three picks</h2>
              {data.answers.map((a, j) => {
                const n = a.yesCount + a.noCount;
                const matches = data.choices[j] ? a.yesCount : a.noCount;
                return (
                  <article key={a.id}>
                    <a href={"?poll=" + a.id}>{a.question}</a>
                    <div className="row">
                      <strong>{pick(a, data.choices[j])}</strong>
                      <small>
                        {n > 1
                          ? pct(matches, n) + " picked this"
                          : "First vote"}
                      </small>
                    </div>
                  </article>
                );
              })}
              <div className="checkpoint">
                <a href="?page=Explore">Explore polls</a>
                <button className="primary" onClick={() => show(-1)}>
                  Two more to compare →
                </button>
              </div>
            </>
          ) : (
            <>
              <small>All votes · {last.yesCount + last.noCount}</small>
              <h1>{last.question}</h1>
              <Bar
                yes={last.yesCount}
                n={last.yesCount + last.noCount}
                options={last.options}
              />
              <div className="checkpoint">
                <a href={"?poll=" + last.id}>View poll</a>
                <button className="primary" onClick={() => show(-1)}>
                  Next →
                </button>
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="card" key={i}>
          <div className="tape" aria-hidden="true" />
          <div className="topic">
            <Sketch name={question.topic} />
            {question.topic}
          </div>
          <h1 aria-live="polite">{question.text}</h1>
          <div className="actions">
            <button disabled={busy} className="lime" onClick={() => vote(true)}>
              <Player index={mascot} />
              {left}
            </button>
            <button
              disabled={busy}
              className="purple"
              onClick={() => vote(false)}
            >
              <Player index={(mascot + 1) % 6} />
              {right}
            </button>
          </div>
          <details key={i + "guess"}>
            <summary>
              {guess === null ? "Predict the split" : guess + "% " + left}
            </summary>
            <p>How many will pick “{left}”?</p>
            <div className="row">
              <input
                aria-label={"Percent picking " + left}
                type="range"
                value={guess ?? 50}
                onChange={(e) => setGuess(+e.target.value)}
              />
              <button onClick={() => setGuess(guess === null ? 50 : null)}>
                {guess === null ? "Pick 50%" : "Skip"}
              </button>
            </div>
          </details>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
      <p className="timer">
        {day === today()
          ? "refreshes in " + clock((day + 1) * DAY - now)
          : "Catch-up game · unranked"}
      </p>
      {!invite && <Comeback token={token} />}
    </main>
  );
}
function Bar({
  yes,
  n,
  options = standard,
}: {
  yes: number;
  n: number;
  options?: Options;
}) {
  return n ? (
    <>
      <div className="bar">
        <div style={{ width: (100 * yes) / n + "%" }} />
      </div>
      <div className="row">
        <span>
          {options.left} {pct(yes, n)} ({yes})
        </span>
        <span>
          {options.right} {pct(n - yes, n)} ({n - yes})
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
  const friends = new Map<string, number[]>();
  profile?.matches.forEach((m) =>
    friends.set(m.name, [...(friends.get(m.name) || []), m.score]),
  );
  const ranking = Array.from(friends, ([name, values]) => ({
    name,
    games: values.length,
    score: values.reduce((a, b) => a + b, 0) / (5 * values.length),
  })).sort((a, b) => b.score - a.score);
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
      <p>Last 90 rounds · ties and solo votes excluded.</p>
      {rare && (
        <p>
          Rarest opinion · {pct(rare.count, rare.n)} picked “
          {pick(rare, rare.agree)}” · {rare.text}
        </p>
      )}
      <section className="panel accent">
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
        <h2>{pct(majority, decided.length)} with the majority</h2>
        <p>
          Prediction score ·{" "}
          {scores.length
            ? Math.round(scores.reduce((a, b) => a + b) / scores.length) +
              "/100"
            : "No scored guesses yet"}
        </p>
      </section>
      {topics.map((t) => {
        const items = decided.filter((r) => r.topic === t);
        return (
          <article className="row" key={t}>
            {t}
            <strong>
              {pct(items.filter((r) => r.count * 2 > r.n).length, items.length)}
            </strong>
          </article>
        );
      })}
      <h2>Friend compatibility</h2>
      <p>Last 300 matches · nicknames stay here.</p>
      {ranking.length ? (
        ranking.map((f) => (
          <article key={f.name} className="row">
            <FriendName name={f.name} />
            <strong style={{ whiteSpace: "nowrap" }}>
              {f.games} × 5 · {pct(f.score, 1)} match
            </strong>
          </article>
        ))
      ) : (
        <p>Share a round to compare.</p>
      )}
      <h2>dear diary…</h2>
      {days.map((d) => (
        <article key={d.day}>
          <strong>{date(d.day)}</strong>
          {d.results.map((r) => (
            <p key={r.text}>
              {r.text} · {pick(r, r.agree)} · {pct(r.count, r.n)} matched
            </p>
          ))}
        </article>
      ))}
      <a href="/">Today's five →</a>
    </main>
  );
}
function Trends() {
  const rows = useQuery(db.trends, {});
  const [key, set] = useState("");
  const selected = rows?.find((r) => r.text === key) ?? rows?.[0];
  if (!selected) return null;
  return (
    <section className="panel">
      <h2>Opinion over time</h2>
      <select
        style={{ maxWidth: "100%" }}
        aria-label="Statement trend"
        value={selected.text}
        onChange={(e) => set(e.target.value)}
      >
        {rows?.map((r) => (
          <option key={r.text}>{r.text}</option>
        ))}
      </select>

      {selected.points.map((p) => (
        <div key={p.day}>
          <strong>{date(p.day)}</strong>
          <Bar yes={p.yes} n={p.n} options={selected.options} />
        </div>
      ))}
    </section>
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
        {a.topic ?? "Community"} · {n} {n === 1 ? "vote" : "votes"}
        {n > 0 &&
          " · " +
            (a.yesCount === a.noCount
              ? "Tie"
              : pick(a, a.yesCount > a.noCount) + " leads")}
      </small>
      <h3>
        <a href={"?poll=" + a._id}>{a.question}</a>
      </h3>
      <Bar yes={a.yesCount} n={n} options={labels} />
      {a.mine ? (
        <p className="mine">You picked {pick(a, a.mine === "yes")}</p>
      ) : (
        <div className="actions">
          <button className="lime" disabled={busy} onClick={() => cast("yes")}>
            {labels.left}
          </button>
          <button className="purple" disabled={busy} onClick={() => cast("no")}>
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
function Explore({ token }: { token: string }) {
  const [term, set] = useState(""),
    [popular, sort] = useState(true),
    [daily, toggle] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(
    db.archive,
    { token, term, popular },
    { initialNumItems: 12 },
  );
  return (
    <main>
      <h1>explore</h1>
      <div className="tabs">
        <button aria-pressed={!daily} onClick={() => toggle(false)}>
          All polls
        </button>
        <button aria-pressed={daily} onClick={() => toggle(true)}>
          Daily results
        </button>
      </div>
      {daily ? (
        <DailyArchive />
      ) : (
        <>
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
              <button aria-pressed={popular} onClick={() => sort(true)}>
                Most votes
              </button>
              <button aria-pressed={!popular} onClick={() => sort(false)}>
                Latest
              </button>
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
        </>
      )}
    </main>
  );
}

function DailyArchive() {
  const [before, set] = useState(today());
  const rows = useQuery(db.explore, { before });
  const [sort, choose] = useState(false);
  const [topic, select] = useState("All");
  return (
    <section>
      <small>Finished rounds only · scores freeze at midnight UTC</small>
      <Trends />
      <select
        aria-label="Filter results by category"
        value={topic}
        onChange={(e) => select(e.target.value)}
      >
        {["All", ...topics].map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>{" "}
      <button onClick={() => choose(!sort)}>
        {sort ? "Show in order" : "Most divisive first"}
      </button>
      {rows?.length === 0 && (
        <p>No older games yet. Results appear after midnight UTC.</p>
      )}
      {rows?.map((r) => (
        <section key={r.day}>
          <h2>
            {date(r.day)} · {r.n} players
          </h2>
          {r.insight && (
            <aside className="panel accent">
              Players who agreed with “{r.questions[0].text}” were{" "}
              {Math.abs(r.insight.difference)} percentage points{" "}
              {r.insight.difference > 0 ? "more" : "less"} likely to agree with
              “{r.questions[4].text}” than those who disagreed.{" "}
              <p>
                {r.insight.x}/{r.insight.a} vs {r.insight.y}/{r.insight.b} ·
                approximate 99% margin ±{r.insight.margin} points. Association
                only.
              </p>
            </aside>
          )}
          {r.questions
            .map((q, i) => ({ ...q, yes: r.yes[i], guess: r.guesses[i] }))
            .filter((q) => topic === "All" || topic === q.topic)
            .sort((a, b) =>
              sort ? Math.abs(a.yes - r.n / 2) - Math.abs(b.yes - r.n / 2) : 0,
            )
            .map((q) => (
              <article key={q.text}>
                <h3>{q.text}</h3>
                <Bar yes={q.yes} n={r.n} options={q.options} />
                {q.guess !== null && (
                  <p>
                    Average guess · {q.guess}% {pick(q, true)} (
                    {Math.abs(q.guess - Math.round((100 * q.yes) / r.n))} points
                    off)
                  </p>
                )}
              </article>
            ))}
        </section>
      ))}
      {rows?.length === 7 && (
        <button onClick={() => set(rows[6].day)}>Older games →</button>
      )}{" "}
      {before !== today() && (
        <button onClick={() => set(today())}>Latest</button>
      )}
    </section>
  );
}
function Community({ token }: { token: string }) {
  const before = Number.MAX_SAFE_INTEGER;
  const [custom, toggle] = useState(false),
    [left, setLeft] = useState(""),
    [right, setRight] = useState(""),
    [text, set] = useState(""),
    [status, notify] = useState("");
  const data = useQuery(db.community, { token, poll, before });
  const submit = useMutation(db.submitQuestion),
    approve = useMutation(db.approveQuestion);
  async function run(fn: () => Promise<unknown>, msg = "") {
    try {
      await fn();
      notify(msg);
      if (msg) {
        set("");
        setLeft("");
        setRight("");
        toggle(false);
      }
    } catch (e) {
      notify(message(e));
    }
  }
  return (
    <main>
      <h1>{poll ? "poll" : "community"}</h1>
      {status && (
        <p role="status" className="notice">
          {status}
        </p>
      )}
      {data?.live.length === 0 && (
        <p>
          {poll ? "Poll unavailable." : "No live polls yet. Suggest one below."}
        </p>
      )}
      {data?.live.map((a) => (
        <section key={a._id}>
          <PollRow a={a} token={token} />
          <Share text={a.question} url={location.origin + "/?poll=" + a._id} />
        </section>
      ))}
      {poll ? (
        <p>
          <a href="?page=Explore">All polls →</a>
        </p>
      ) : (
        <>
          {!!data?.pending.length && (
            <>
              <h2>Up next</h2>
              <small>10 votes in 7 days to feature</small>
            </>
          )}
          {data?.pending.map((a) => (
            <article key={a._id}>
              <h3>{a.text}</h3>
              {a.yesCount + a.noCount}/10 ·{" "}
              {a.mine ? (
                "Voted"
              ) : (
                <div className="actions">
                  {(["yes", "no"] as const).map((choice) => (
                    <button
                      key={choice}
                      className={choice === "yes" ? "lime" : "purple"}
                      onClick={() =>
                        run(() => approve({ token, id: a._id, choice }))
                      }
                    >
                      {pick(a, choice === "yes")}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () =>
                  submit({
                    token,
                    text,
                    options: custom ? { left, right } : undefined,
                  }),
                "Sent for review.",
              );
            }}
          >
            <h2>ask a question</h2>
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
            <button className="primary">Submit for review</button>
          </form>
        </>
      )}
    </main>
  );
}
export default function App() {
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
        {["✧", "✦", "✧", "✧", "✦", "✧", "✧", "✦"].map((v, i) => (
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
          <Sketch name={light ? "Lifestyle" : "sun"} />
        </button>
      </header>
      {error ? (
        <main role="alert">
          {error} <a href="/">Retry</a>
        </main>
      ) : !token ? (
        <main>Getting ready…</main>
      ) : page === "Community" ? (
        <Community token={token} />
      ) : page === "Profile" ? (
        <Profile token={token} />
      ) : page === "Explore" ? (
        <Explore token={token} key={Math.floor(now / DAY)} />
      ) : (
        <Daily key={Math.floor(now / DAY)} {...{ token, now }} />
      )}
      <footer className={page === "Daily" ? "" : "topnav"}>
        <nav>
          {["Daily", "Profile", "Explore", "Community"].map((x, i) => (
            <a
              key={x}
              href={x === "Daily" ? "/" : "?page=" + x}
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
