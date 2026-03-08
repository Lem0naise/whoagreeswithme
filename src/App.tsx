import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return (hash >>> 0).toString(36);
}

function getOrCreateLocalIdentity(): string {
  const keyName = "whoagreeswithme_local_identity";
  const existing = localStorage.getItem(keyName);
  if (existing) return existing;
  const fingerprint = [
    window.location.hostname,
    navigator.userAgent,
    navigator.language,
    String(new Date().getTimezoneOffset()),
    Math.random().toString(36).slice(2),
  ].join("|");
  const identity = `id_${hashString(fingerprint)}`;
  localStorage.setItem(keyName, identity);
  return identity;
}

function buildVoterKey() {
  const identity = getOrCreateLocalIdentity();
  const ip = localStorage.getItem("whoagreeswithme_public_ip") ?? "noip";
  return `vk_${hashString(`${identity}|${ip}|${window.location.hostname}`)}`;
}

function fmtTime(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return `${h}h ${m}m`;
}

function fmtDate(ts: number) {
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function useTickingNow(intervalMs = 10000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function useColorScheme() {
  const [dark, setDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return dark;
}

type ActiveItem = {
  _id: string;
  question: string;
  closesAt: number;
  yesCount: number;
  noCount: number;
  total: number;
  yesPct: number;
  hasVoted: boolean;
  userChoice: "yes" | "no" | null;
};

function ReferendumSlide({
  item,
  now,
  debugMode,
  pollIndex,
  onVote,
  onClose,
}: {
  item: ActiveItem;
  now: number;
  debugMode: boolean;
  pollIndex: number;
  onVote: (id: string, choice: "yes" | "no") => void;
  onClose: (id: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const hasVoted = !debugMode && item.hasVoted;
  const { yesPct, total, userChoice } = item;

  const majorityText = (() => {
    if (!hasVoted || userChoice === null) return null;
    const agreedPct = Math.round(userChoice === "yes" ? yesPct : 100 - yesPct);
    const position = agreedPct >= 50 ? "Majority" : "Minority";
    return { agreedPct, position };
  })();

  const handleShare = async () => {
    const base = "https://whoagreeswith.me";
    const url = pollIndex > 0 ? `${base}?poll=${pollIndex}` : base;
    if (navigator.share) {
      try {
        await navigator.share({ title: "whoagreeswith.me", text: item.question, url });
      } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div className="referendum-slide">
      <div className="slide-inner">
        <p className="slide-eyebrow">
          Closes in {fmtTime(item.closesAt - now)}
        </p>

        <h2 className="slide-question">{item.question}</h2>

        {!hasVoted && (
          <>
            <p className="pre-vote-nudge">
              {total > 0
                ? `${total.toLocaleString()} ${total === 1 ? "person has" : "people have"} weighed in. See where you stand.`
                : "Be the first to weigh in."}
            </p>
            <div className="slide-actions">
              <button type="button" className="vote-btn agree-btn" onClick={() => onVote(item._id, "yes")}>
                Agree
              </button>
              <button type="button" className="vote-btn disagree-btn" onClick={() => onVote(item._id, "no")}>
                Disagree
              </button>
            </div>
          </>
        )}

        {hasVoted && majorityText && (
          <div className="post-vote-block">
            <div className="result-bar-wrap">
              <div className="result-bar">
                <div className="result-yes" style={{ width: `${yesPct}%` }} />
                <div className="result-no" style={{ width: `${100 - yesPct}%` }} />
              </div>
              <div className="result-threshold" />
              <div className="result-bar-labels">
                <span className="yes-label">Agree {Math.round(yesPct)}%</span>
                <span className="no-label">{Math.round(100 - yesPct)}% Disagree</span>
              </div>
            </div>

            <p className="result-verdict">
              You are in the{" "}
              <span className={majorityText.position === "Majority" ? "verdict-majority" : "verdict-minority"}>
                {majorityText.position}
              </span>
              .{" "}
              <span className="verdict-pct">{majorityText.agreedPct}% agree with you.</span>
            </p>

            <button type="button" className="share-btn" onClick={handleShare}>
              {copied ? "Link copied" : "Challenge a friend to disagree"}
            </button>
          </div>
        )}

        {debugMode && (
          <div className="debug-bar">
            <span className="debug-label">debug</span>
            <button type="button" className="debug-close-btn" onClick={() => onClose(item._id)}>
              Close poll
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [voterKey, setVoterKey] = useState(() => buildVoterKey());
  const [debugMode, setDebugMode] = useState(() => localStorage.getItem("whoagreeswithme_debug_votes") === "on");
  const [newQuestion, setNewQuestion] = useState("");
  const [submitState, setSubmitState] = useState<"idle" | "ok" | "err">("idle");
  const [submitMsg, setSubmitMsg] = useState("");
  const [activeIdx, setActiveIdx] = useState(() => {
    const param = new URLSearchParams(window.location.search).get("poll");
    const n = param !== null ? parseInt(param, 10) : NaN;
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  const [historySearch, setHistorySearch] = useState("");
  const [manualDark, setManualDark] = useState<boolean | null>(null);
  const sysDark = useColorScheme();
  const isDark = manualDark !== null ? manualDark : sysDark;

  const tickNow = useTickingNow();
  const historyRef = useRef<HTMLElement>(null);

  const homepageData = useQuery(api.referendums.getHomepageData, { voterKey });
  const seedStarterReferendums = useMutation(api.referendums.seedStarterReferendums);
  const vote = useMutation(api.referendums.vote);
  const submitQuestion = useMutation(api.referendums.submitQuestion);
  const setDebugModeMutation = useMutation(api.referendums.setDebugMode);
  const closeReferendum = useMutation(api.referendums.closeReferendum);
  const approveQuestion = useMutation(api.referendums.approveQuestion);

  const now = homepageData?.now ?? tickNow;

  useEffect(() => { void seedStarterReferendums(); }, [seedStarterReferendums]);

  useEffect(() => {
    let alive = true;
    const fetchIp = async () => {
      try {
        const r = await fetch("https://api64.ipify.org?format=json");
        const d: { ip?: string } = await r.json();
        if (!alive || !d.ip) return;
        localStorage.setItem("whoagreeswithme_public_ip", d.ip);
        setVoterKey(buildVoterKey());
      } catch { setVoterKey(buildVoterKey()); }
    };
    void fetchIp();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    localStorage.setItem("whoagreeswithme_debug_votes", debugMode ? "on" : "off");
    void setDebugModeMutation({ enabled: debugMode });
  }, [debugMode, setDebugModeMutation]);

  // Apply theme class to root
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  }, [isDark]);

  const activeWithStats: ActiveItem[] = useMemo(() => {
    if (!homepageData) return [];
    return homepageData.active.map((item) => {
      const total = item.yesCount + item.noCount;
      const yesPct = total === 0 ? 50 : (item.yesCount / total) * 100;
      return { ...item, total, yesPct };
    });
  }, [homepageData]);

  useEffect(() => {
    if (activeIdx >= activeWithStats.length && activeWithStats.length > 0) {
      setActiveIdx(activeWithStats.length - 1);
    }
  }, [activeWithStats.length, activeIdx]);

  // Keep URL in sync with active poll index
  useEffect(() => {
    const url = new URL(window.location.href);
    if (activeIdx === 0) {
      url.searchParams.delete("poll");
    } else {
      url.searchParams.set("poll", String(activeIdx));
    }
    window.history.replaceState(null, "", url.toString());
  }, [activeIdx]);

  const filteredHistory = useMemo(() => {
    if (!homepageData) return [];
    const q = historySearch.trim().toLowerCase();
    if (!q) return homepageData.historic;
    return homepageData.historic.filter((item) =>
      item.question.toLowerCase().includes(q)
    );
  }, [homepageData, historySearch]);

  const handleVote = async (referendumId: string, choice: "yes" | "no") => {
    const effectiveVoterKey = debugMode
      ? `${voterKey}_dbg_${Date.now()}_${Math.random().toString(36).slice(2)}`
      : voterKey;
    try {
      await vote({ referendumId: referendumId as never, choice, voterKey: effectiveVoterKey });
    } catch (err) { console.error(err); }
  };

  const handleSubmitQuestion = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await submitQuestion({ text: newQuestion });
      setNewQuestion("");
      setSubmitState("ok");
      setSubmitMsg("Submitted. It needs 10 approvals to go live.");
      setTimeout(() => setSubmitState("idle"), 4000);
    } catch (err) {
      setSubmitState("err");
      setSubmitMsg(err instanceof Error ? err.message : "Could not submit question.");
      setTimeout(() => setSubmitState("idle"), 4000);
    }
  };

  const handleCloseReferendum = async (referendumId: string) => {
    try {
      await closeReferendum({ referendumId: referendumId as never });
    } catch (err) { console.error(err); }
  };

  const handleApproveQuestion = async (questionId: string) => {
    const effectiveVoterKey = debugMode
      ? `${voterKey}_dbg_${Date.now()}_${Math.random().toString(36).slice(2)}`
      : voterKey;
    try {
      await approveQuestion({
        questionId: questionId as never,
        voterKey: effectiveVoterKey,
        debug: debugMode || undefined,
      });
    } catch (err) { console.error(err); }
  };

  const scrollToHistory = () => {
    historyRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  if (!homepageData) {
    return (
      <div className="loading-screen">
        <div className="loading-wordmark">whoagreeswith.me</div>
        <div className="loading-dot-row">
          <span /><span /><span />
        </div>
      </div>
    );
  }

  const currentItem = activeWithStats[activeIdx] ?? null;

  return (
    <>
      <div className="hero-viewport">
        <nav className="top-nav">
          <span className="wordmark">whoagreeswith.me</span>
          <div className="nav-right">
            <button type="button" className="nav-ghost-btn" onClick={scrollToHistory}>
              Past results
            </button>
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setManualDark(!isDark)}
              aria-label="Toggle colour scheme"
            >
              {isDark ? "Light" : "Dark"}
            </button>
            <label className="debug-toggle">
              <input type="checkbox" checked={debugMode} onChange={(e) => setDebugMode(e.target.checked)} />
              <span>Debug</span>
            </label>
          </div>
        </nav>

        <div className="hero-body">
          <div className="referendum-area">
            {activeWithStats.length === 0 ? (
              <div className="empty-state">
                <p className="empty-title">No live referendums right now.</p>
                <p className="empty-sub">Ask something below to get started.</p>
              </div>
            ) : (
              <>
                {activeWithStats.length > 1 && (
                  <div className="dot-nav">
                    {activeWithStats.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        className={`dot${i === activeIdx ? " active" : ""}`}
                        onClick={() => setActiveIdx(i)}
                        aria-label={`Referendum ${i + 1}`}
                      />
                    ))}
                  </div>
                )}
                <div className="slide-nav-row">
                  {activeWithStats.length > 1 ? (
                    <button
                      type="button"
                      className="slide-arrow-btn"
                      onClick={() => setActiveIdx((i) => (i - 1 + activeWithStats.length) % activeWithStats.length)}
                      aria-label="Previous poll"
                    >
                      ‹
                    </button>
                  ) : (
                    <span className="slide-arrow-spacer" />
                  )}
                  {currentItem && (
                    <ReferendumSlide
                      key={currentItem._id}
                      item={currentItem}
                      now={now}
                      debugMode={debugMode}
                      pollIndex={activeIdx}
                      onVote={handleVote}
                      onClose={handleCloseReferendum}
                    />
                  )}
                  {activeWithStats.length > 1 ? (
                    <button
                      type="button"
                      className="slide-arrow-btn"
                      onClick={() => setActiveIdx((i) => (i + 1) % activeWithStats.length)}
                      aria-label="Next poll"
                    >
                      ›
                    </button>
                  ) : (
                    <span className="slide-arrow-spacer" />
                  )}
                </div>
              </>
            )}
          </div>

          {homepageData.upcoming.length > 0 && (
            <aside className="queue-panel">
              <h3 className="queue-heading">Up next</h3>
              <p className="queue-sub">
                {homepageData.approvalsToPromote} approvals needed to go live
              </p>
              <ul className="queue-list">
                {homepageData.upcoming.map((item) => {
                  const pct = Math.round((item.approvalCount / homepageData.approvalsToPromote) * 100);
                  const canApprove = !item.approvedByMe || debugMode;
                  return (
                    <li key={item._id} className="queue-item">
                      <p className="queue-item-text">{item.text}</p>
                      <div className="queue-item-footer">
                        <div className="queue-progress-wrap">
                          <div className="queue-progress-bar">
                            <div className="queue-progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="queue-count">
                            {item.approvalCount}/{homepageData.approvalsToPromote}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`queue-approve-btn${item.approvedByMe && !debugMode ? " approved" : ""}`}
                          disabled={!canApprove}
                          onClick={() => handleApproveQuestion(item._id)}
                        >
                          {item.approvedByMe && !debugMode ? "Approved" : "Approve"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </aside>
          )}
        </div>

        <div className="submit-dock">
          <form className="submit-form" onSubmit={handleSubmitQuestion}>
            <input
              className="submit-input"
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="Ask the world a question..."
              maxLength={180}
              required
            />
            <button type="submit" className="submit-btn">Ask</button>
          </form>
          {submitState !== "idle" && (
            <p className={`submit-feedback ${submitState}`}>{submitMsg}</p>
          )}
        </div>
      </div>

      <section className="history-section" ref={historyRef}>
        <div className="history-header">
          <h2 className="history-heading">Past referendums</h2>
          <input
            className="history-search"
            type="search"
            placeholder="Search past referendums..."
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
          />
        </div>

        {filteredHistory.length === 0 ? (
          <p className="history-empty">
            {historySearch ? "No results match your search." : "No past referendums yet."}
          </p>
        ) : (
          <div className="history-grid">
            {filteredHistory.map((item) => {
              const total = item.yesCount + item.noCount;
              const yesPct = total === 0 ? 0 : Math.round((item.yesCount / total) * 100);
              const resolved = yesPct >= 50 ? "yes" : "no";
              return (
                <div key={item._id} className={`history-card resolved-${resolved}`}>
                  <div className="history-card-top">
                    <span className={`history-verdict verdict-${resolved}`}>
                      {resolved === "yes" ? "Agreed" : "Disagreed"}
                    </span>
                    <span className="history-date">{fmtDate(item.closesAt)}</span>
                  </div>
                  <p className="history-question">{item.question}</p>
                  <div className="history-bar">
                    <div className="history-yes" style={{ width: `${yesPct}%` }} />
                    <div className="history-no" style={{ width: `${100 - yesPct}%` }} />
                  </div>
                  <p className="history-stats">
                    {yesPct}% agree &middot; {total.toLocaleString()} votes
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
