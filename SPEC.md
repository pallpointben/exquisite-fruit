# Exquisite Fruit — v1 Spec

A browser version of [Exquisite Fruit](https://tmcaylifeasapuzzle.wordpress.com/2014/05/16/curriculum-vitae-exquisite-fruit/)
for friends playing together over a voice/video call.

## The paper

Each sheet is a grid of 7 rows × 2 cells for the question, plus a full-width
answer row at the bottom. One word per cell (14 question words total).

```
| What   | soft   |
| fruit  | with   |
| fuzzy  | fruit  |
| grown  | in     |
| pie    | or     |
| glazes | or     |
| brandy | fruit? |
| Apricot         |
```

## Room

- A host creates a room and shares its code. Players join by entering the code
  on the home page, then a display name; no accounts.
- A link of the form `/?room=CODE` opens the name form for that room if it
  exists; the code is ignored otherwise. Visiting the link does not join the
  room — the player still enters a name and clicks Join. The code is removed
  from the address bar once read. Paths like `/CODE` are not routes.
- The host can start once **at least 9 players** have joined. (Each sheet has 1
  answer writer + 7 question writers, and the guesser must be someone who never
  saw the sheet.)
- On start, players are randomly shuffled into a circle, and the seating order
  is shown to everyone. Seating is a distinct step so host-controlled seating
  can be added later.

## Writing phase (all sheets in parallel)

1. **Answer:** every player writes an answer (free text) on their own sheet,
   giving N sheets.
2. **7 passes:** each pass moves every sheet one seat clockwise. The holder sees
   only the answer and the most recently written word, then writes:
   - Pass 1: 3 words — row 1 (both cells) and the left cell of row 2.
   - Passes 2–6: 2 words — the right cell of the current row and the left cell
     of the next row.
   - Pass 7: 1 word — the right cell of row 7.
3. A pass completes only when every player has submitted.

## Reading phase (one reader at a time, clockwise)

Each player is the last writer on exactly one sheet.

1. The host reads first. The current reader sees their full question on screen
   and reads it aloud on the call.
2. The player seated clockwise of the reader (who has never seen that sheet)
   guesses aloud.
3. The reader clicks **Reveal**: the full sheet (question + answer) is shown to
   everyone and stays visible.
4. The reader clicks **Next**: the turn passes clockwise to the next reader.
5. After the last reader, the game ends.

## After the game

- **Play again** starts a new game with the same room and players, with a fresh
  seating shuffle.
- Past games are not kept.

## Disconnects

- Each player gets a session token stored in the browser, along with their
  current room code. Refreshing or reopening the site restores their seat and
  current view. Leaving the room clears both.
- Disconnected players are shown as offline to everyone. The game waits for
  them where their input is needed (a writing pass, or their reading turn).
- While the host is offline, host controls pass to the next online player
  clockwise. That player becomes the host for good the first time they use a
  host control; if the host returns first, they keep the role.

## Bots

- When fewer than 9 people are in the room, the host can start with bots
  filling the remaining seats (named Bot 1, Bot 2, …). The humans sit next to
  each other in a random order. Play again offers the same choice.
- During a game, the host can replace any offline player with a bot. The
  replaced player is out of that game for good (their session ends); they can
  join again as a new player once it is over.
- Bots only play the game they were added to; they are removed when the next
  game starts.
- A bot takes over the player's seat and sheets: it writes their answer and
  words, played by an AI model (Claude Haiku), and writes random words if the
  model is unavailable.
- When a bot is the reader, its question is shown to everyone (the answer stays
  hidden until revealed) and the host clicks Reveal and Next for it.
- When a bot is the guesser, its guess is shown to everyone before the reveal.

## Technical design

**Stack:** TypeScript throughout. React + Vite frontend. A single Node server
(HTTP + WebSockets) that also serves the built frontend, hosted on Fly.io's
Free plan as one always-on Machine (the smallest size fits in the monthly
allowance). MongoDB Atlas (free M0 cluster) is the only data store.

**Persistence:** every room change is saved to Atlas before it is sent to
players, so a server restart loses nothing; players reconnect and resume with
their session tokens. Rooms are kept indefinitely (`rooms` collection, keyed by
room code). Each finished game is also recorded in a `games` collection with
seating, player names, every answer, and who wrote each word, for future
history or stats features. There is no history UI in v1.

**Single instance:** a room's open connections live in one server process, so
the server must run as exactly one instance (`fly deploy --ha=false`).

**Address:** the app is served at `stuff.pallpointben.com/exquisite-fruit/`
(`BASE_PATH`); paths in this spec are relative to that. The domain's root shows
a public-domain photo of apricots. Local development serves the app at `/`.

**Room codes:** 5 characters from A–Z and 2–9, excluding I and O. A code is
claimed when the room is created (retrying on collision); connecting to an
unclaimed code is rejected.

**Portability:** game logic and room handling must not depend on a hosting
platform or database, so either can change by writing a new adapter or store.

| Layer | Responsibility | Platform-specific? |
|---|---|---|
| `core` | Pure game state machine: `(state, action) → state`, plus per-player views that only expose what that player may see. | No |
| `protocol` | Client ↔ server message types, shared with the frontend. | No |
| `room` | Handles a client message: authenticate session token, load state, apply action, save, send views. Talks to the platform only through interfaces: `RoomStore` (load/save room state), `Connections` (send to a player, list connected players), and optionally `Archive` (record finished games). | No |
| `store-mongo` | `RoomStore` and `Archive` (finished games) backed by MongoDB. | Yes |
| `adapter-node` | Node HTTP + WebSocket server implementing `Connections`, serving the API and the built frontend. | Yes |
| `web` | React client. Renders server-sent views; holds no game authority. | No |
| `simulate` | Bot players for testing, in-process or against a running server. | No |

**Rules for the server:**
- The server is authoritative. Clients only ever receive their own view (e.g.
  the answer and one visible word), never the full game state.
- Room handling is stateless between messages: load → apply → save → send. The
  server process may restart at any time (deploys, host maintenance).

**Testing:** unit tests for `core` and `room` (with in-memory `RoomStore` and
`Connections`), `store-mongo` against an in-memory MongoDB, and `adapter-node`
over real HTTP and WebSockets, plus a script that drives 9+ simulated players
through a full game.

## Visual design

All visual design and style choices belong to the project owner. v1 is
deliberately barebones: unstyled semantic HTML (forms, buttons, lists, a plain
table for the sheet), no CSS, no animation, no imagery, no UI libraries.

## Out of scope for v1

Timers, scoring, game history, host-controlled seating, answer themes or length
limits.
