// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { prompts, DAY } from "../convex/game";
import App from "../src/App";
const choices: boolean[] = [];
const questions = prompts(Math.floor(Date.now() / DAY));
const guesses: number[] = [];
const enter = async () => {};
vi.mock("convex/react", () => ({
  useAction: () => async () => "session",
  useMutation: (ref: any) => {
    const name = getFunctionName(ref);
    if (name.endsWith(":answer"))
      return async ({ agree, prediction }: any) => {
        choices.push(agree);
        guesses.push(prediction);
      };
    if (name.endsWith(":share")) return async () => "invitation";
    return enter;
  },
  useQuery: (ref: any) =>
    /:(comeback|promoted)$/.test(getFunctionName(ref))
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
          questions,
          n: 1,
          results: questions.map((q, i) => ({
            ...q,
            n: 1,
            count: 1,
            agree: choices[i],
            guess: guesses[i],
            score: null,
          })),
          responses: [],
          duels: [],
        },
}));
it("plays the five, resets optional predictions and copies a challenge without leaking the session", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText } });
  const app = render(<App />);
  await screen.findByText(questions[0].text);
  fireEvent.click(screen.getByText("Pick 50%"));
  for (let i = 0; i < 5; i++) {
    await screen.findByText(questions[i].text);
    fireEvent.click(
      screen.getByRole("button", {
        name:
          i % 2
            ? (questions[i].options?.right ?? "Disagree")
            : (questions[i].options?.left ?? "Agree"),
      }),
    );
    if (i < 4)
      fireEvent.click(
        await screen.findByText(i === 2 ? "Two more to compare →" : "Next →"),
      );
  }
  fireEvent.click(await screen.findByText(/Create friend challenge/));
  fireEvent.click(await screen.findByText(/Share link/));
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("invite=invitation"),
    ),
  );
  expect(writeText).not.toHaveBeenCalledWith(
    expect.stringContaining("session"),
  );
  expect(guesses).toEqual([50, -1, -1, -1, -1]);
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
