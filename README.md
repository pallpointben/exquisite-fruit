# Exquisite Fruit

A browser version of [Exquisite Fruit](https://tmcaylifeasapuzzle.wordpress.com/2014/05/16/curriculum-vitae-exquisite-fruit/)
for friends playing together over a voice or video call. Each player writes an
answer, then sheets pass around the table and everyone adds a word or two to a
question they can barely see. At the end, each question is read aloud and the
next player guesses the answer.

![A sheet mid-game: the previous word shows through the fold while you write the next two](docs/screenshot.png)

Played at [exquisite-fruit.pallpointben.com](https://exquisite-fruit.pallpointben.com).
The full rules and technical design are in [SPEC.md](SPEC.md).

## Requirements

- Node 22.18 or later (`.node-version`)
- pnpm 10
- A MongoDB connection string (a free Atlas M0 cluster works)

## Setup

```sh
pnpm install
```

Create a `.env` file in the repository root:

```sh
MONGODB_URI=mongodb+srv://...
# Optional: bots use Claude Haiku when a key is set, random words otherwise.
ANTHROPIC_API_KEY=...
```

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Required. The only data store. |
| `ANTHROPIC_API_KEY` | Lets bots write and guess with Claude. |
| `BOTS` | `claude` or `random` to force a bot brain. `claude` uses any credential the Anthropic SDK finds. |
| `PORT` | Server port. Defaults to 8787. |
| `BASE_PATH` | Serve the app under a path instead of the root. Set for both build and server. |
| `ADMIN_ENABLED` | `true` turns on the admin view. Set automatically by `pnpm dev:server`. |

## Development

Run the server and the Vite dev server in two terminals:

```sh
pnpm dev:server   # API + WebSockets on :8787, reloads on change
pnpm dev:web      # frontend, proxies /api to :8787
```

The admin view (`admin.html`) lists live rooms for debugging. It is only
served when `ADMIN_ENABLED=true`.

To play a full game alone, simulate players:

```sh
pnpm simulate                                    # 9 bots, in-process
pnpm simulate --url http://localhost:8787        # against a running server
pnpm simulate --url http://localhost:8787 --room CODE --players 8   # join your room
```

## Tests

```sh
pnpm test        # vitest, including MongoDB tests against an in-memory server
pnpm typecheck
```

## Packages

| Package | Responsibility |
|---|---|
| `core` | Pure game state machine and per-player views |
| `protocol` | Client ↔ server message types |
| `room` | Loads, applies and saves room state; sends views |
| `store-mongo` | MongoDB room store and finished-game archive |
| `adapter-node` | Node HTTP + WebSocket server; serves the built frontend |
| `bot-claude` | Bot players backed by Claude |
| `web` | React client |
| `simulate` | Simulated players for testing |

`core`, `protocol` and `room` don't depend on any hosting platform or database.

## Production

```sh
pnpm build
pnpm start
```

The app is deployed to Fly.io as a single Machine. Room connections live in
one process, so it must never run more than one instance:

```sh
fly secrets import < .env.production   # once
fly deploy --ha=false
```
