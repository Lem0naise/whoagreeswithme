# whoagreeswith.me

Five daily opinions, optional predictions, and a friend challenge. React, TypeScript, Vite and Convex. The site is free and has no ads or accounts.

## Running locally

Use Node.js 22.24 or later in the 22.x line. The development dependencies also provide a local Node binary for npm scripts.

```sh
npm ci
npm run dev
```

Connect the Convex CLI to a development project when prompted. It populates the ignored .env.local with CONVEX_DEPLOYMENT and VITE_CONVEX_URL. Keep that file out of source control. For frontend-only work against an already updated backend use npm run dev:web.

```sh
npm test
npm run build
npm start
```

The optional local Node server runs on port 3000 and uses Sharp for social cards.

## Deploying to Cloudflare Workers

Use Node 22.24+, sign in with the Cloudflare CLI (`npx cf auth login`) and connect the Convex CLI to this project. Run `npm run deploy` to build against the production Convex URL, deploy the backend and publish the prebuilt Cloudflare Worker. This is a manual deployment from the working tree.

The Cloudflare Vite plugin is enabled by WORKER_BUILD=1. The Worker serves the Vite assets, adds per-link metadata and generates PNG cards using WebAssembly. It derives the image origin from the incoming request and omits the private invitation code. The custom hostname and workers.dev route are configured in cloudflare.config.ts. Use https://whoagreeswith.me for sharing so everyone plays on the same browser origin.

## How it works

- Midnight UTC starts a daily mix of three statements and two pick-one questions. The first visit saves the actual questions in the round so future edits preserve the archive. Refresh the bank before players tire of repeats. The first and fifth questions form one prespecified association test per day.
- A Convex action issues a random bearer token. Only its hash is stored in the player record. Keep the browser token private. Clearing local storage loses access to the profile. Legacy fingerprint votes remain in historical counts but cannot be reliably associated with these sessions.
- Each mutation checks the expected next index. Each answer counts immediately in the permanent poll, once per browser profile. The first vote stands on repeats. Three answers unlock a short recap. Completing five additionally records a daily score and enables friend comparison. A 32-bin histogram counts all possible answer patterns. The prediction score is 100 minus absolute percentage-point error, rounded to an integer. Scores include the player in the live denominator and require two finishers. Duels compare only questions both players predicted.
- A challenge link reveals the creator’s answers to anyone who finishes through it. Accepting shares a pair-specific pseudonym and match score with the creator. Recipients can compare after playing solo. After midnight they can join for 30 days without changing public results or streaks. Individual names stay in local storage. Profiles use the last 90 entered rounds and 300 recent matches.
- Explore searches permanent polls by question text. The Daily results tab shows frozen completed rounds. A difference in agreement rates needs at least 50 players per side, 10 per cell and a two-sided approximate 99% interval excluding zero. This is exploratory. Repeated days can still produce false positives. Trends use the last 90 rounds, require five responses per point and measure changing groups of respondents.
- Anonymous sessions discourage casual repeat voting. Users can obtain another session. There is a global ceiling of 600 new sessions per minute and one submission per session per hour. These limits cannot guarantee unique humans. Monitor the ceiling and database contention under traffic. The shared daily counters are potential hotspots.

## Moderating community statements

New suggestions go into the private inbox table after basic link and length checks. In the Convex dashboard, open the inbox and run the internal referendums:review function with the inbox document ID and accept set to true or false. Reject personal details, abuse, promotions, duplicates and ambiguous statements. Review pre-existing pending items separately before a public rollout. Approved suggestions enter a seven-day queue. Ten votes from either side qualify a statement for one of five 24-hour slots. Votes carry over. The minute cron ends homepage promotion, expires old pending suggestions and imports existing rounds and plays in bounded batches. Voting remains open. The busiest eligible older poll with at least three new archive votes today (UTC) returns to the homepage. Review custom answers alongside the question. Community links use permanent IDs. Old position-based links have no reliable mapping to a historical poll.

## Verification and limits

Vitest exercises the functions in convex-test, including 100 simulated players, plus an interface test in jsdom. This checks counting and behaviour. It cannot establish production throughput, social network caching, real mobile layout or native sharing. Before a large public campaign, run a staged load test on a disposable deployment and check response times, retries, session failures and cost. Test two real phones, a forwarded invite, midnight rollover and share previews.

Read LAUNCH.md for the first-week plan and metric definitions.
