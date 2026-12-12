// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { prompts, DAY } from "../convex/game";
import App from "../src/App";
const choices: boolean[] = [];
const questions = prompts(Math.floor(Date.now() / DAY));
const guesses: number[] = [];
const enter = async () => {};
const removeSpy = vi.fn(async () => {});
let adminAuthed = false;
afterEach(() => {
  history.replaceState({}, "", "/");
  localStorage.removeItem("review.session");
  adminAuthed = false;
  removeSpy.mockClear();
});
vi.mock("convex/react", () => ({
  useAction: (ref: any) => {
    const name = getFunctionName(ref);
    if (name.endsWith(":adminLogin"))
      return async ({ password }: { password: string }) => {
        if (password !== "secret") throw new Error("Wrong password.");
        adminAuthed = true;
        return "admin-token";
      };
    return async () => "session";
  },
  useMutation: (ref: any) => {
    const name = getFunctionName(ref);
    if (name.endsWith(":answer"))
      return async ({ agree, prediction }: any) => {
        choices.push(agree);
        guesses.push(prediction);
      };
    if (name.endsWith(":share")) return async () => "invitation";
    if (name.endsWith(":removePoll")) return removeSpy;
    return enter;
  },
  usePaginatedQuery: () => ({
    results: [
      {
        _id: "poll1",
        question: "Bad poll question",
        source: "community",
        status: "active",
        closesAt: Date.now() + DAY,
        createdAt: Date.now(),
        yesCount: 2,
        noCount: 1,
      },
    ],
    status: "Exhausted",
    loadMore: () => {},
  }),
  useQuery: (ref: any, args: any) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    if (name.endsWith(":reviewSession")) return adminAuthed;
    if (name.endsWith(":myPrompts")) return [];
    return /:(comeback|promoted|surprise)$/.test(name)
      ? null
      : {
          answers: choices.map((x, i) => ({
            id: String(i),
            question: questions[i].text,
            options: questions[i].options,
            yesCount: Number(x),
            noCount: Number(!x),
          })),
          choices,
          predictions: guesses,
          questions,
          n: 1,
          streak: 2,
          invite: null,
          results: questions.map((q, i) => ({
            ...q,
            n: 1,
            count: 1,
            agree: choices[i],
            guess: guesses[i],
            score: guesses[i] >= 0 ? 92 : null,
          })),
          responses: [],
          duels: [],
        };
  },
}));
it("plays today’s three with post-vote split guesses, consistent mascots, prompt encouragement and safe sharing", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText } });
  const app = render(<App />);
  await screen.findByText(questions[0].text);
  for (let i = 0; i < 3; i++) {
    await screen.findByText(questions[i].text);
    const leftBtn = screen.getByRole("button", {
      name: questions[i].options?.left ?? "Agree",
    });
    const rightBtn = screen.getByRole("button", {
      name: questions[i].options?.right ?? "Disagree",
    });
    expect(leftBtn.querySelector("img")?.getAttribute("src")).toBe(
      "/assets/pip.svg",
    );
    expect(rightBtn.querySelector("img")?.getAttribute("src")).toBe(
      "/assets/moss.svg",
    );
    fireEvent.click(i % 2 ? rightBtn : leftBtn);
    await screen.findByText("what did everyone else say?");
    fireEvent.click(
      screen.getByRole("button", { name: i === 0 ? /Lock in guess/ : "Skip" }),
    );
    if (i === 0)
      expect(
        await screen.findByLabelText(/Your guess: 50%/),
      ).toBeTruthy();
    fireEvent.click(
      await screen.findByText(i === 2 ? "See summary →" : "Next →"),
    );
  }
  await screen.findByText("got any good questions?");
  const drawer = (await screen.findByText(/See today’s 3 answers/)).closest(
    "details",
  );
  expect(drawer?.hasAttribute("open")).toBe(false);
  fireEvent.click(await screen.findByText(/Challenge a friend/));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("invite=invitation"),
    );
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("🌱 🐱 🌱"));
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("🟩 ⬜ ⬜ · 92/100 (telepathic)"),
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("🔥 2 day streak"),
    );
  });
  expect(writeText).not.toHaveBeenCalledWith(
    expect.stringContaining("session"),
  );
  expect(guesses).toEqual([50, -1, -1]);
  app.unmount();
});

it("remembers the notebook theme after reopening", async () => {
  localStorage.removeItem("journal.theme");
  const first = render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Use light theme" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  first.unmount();
  const next = render(<App />);
  expect(screen.getByRole("button", { name: "Use dark theme" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Use dark theme" }));
  expect(localStorage.getItem("journal.theme")).toBe("dark");
  next.unmount();
});

it("unlocks the review page with password and removes a poll", async () => {
  history.replaceState({}, "", "/review");
  const app = render(<App />);
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Unlock/ }));
  await screen.findByText("Bad poll question");
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
  await waitFor(() =>
    expect(removeSpy).toHaveBeenCalledWith({
      adminToken: "admin-token",
      id: "poll1",
    }),
  );
  app.unmount();
});
