# whoagreeswith.me

Simple, shareable live referendum app using React + Convex.

## Features

- Live referendum board with a max of 5 active questions.
- One-vote-per-user check using a loose identity key (local fingerprint + public IP when available).
- Users can submit referendum ideas.
- Any submitted idea moves to the queue once it gets 10 approvals.
- Referendums auto-close after 24 hours and move to history.
- Clean homepage UI with a green/red vote bar and a 50% marker.

## Stack

- Frontend: Vite + React + TypeScript
- Backend: Convex (queries, mutations, cron maintenance)

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Initialize Convex and generate backend types:

   ```bash
   npx convex dev
   ```

   Keep this running in one terminal while developing.

3. In another terminal, start the app:

   ```bash
   npm run dev:web
   ```

   Or run both together:

   ```bash
   npm run dev
   ```

## Notes

- Vote-limit enforcement is intentionally lightweight (not anti-fraud grade).
- Cron maintenance runs every minute to:
  - close expired referendums,
  - promote approved questions into active referendum slots.
