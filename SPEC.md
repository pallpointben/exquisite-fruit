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
- If the host disconnects, the game waits for the host to return.

## Technical design

**Stack:** TypeScript throughout. React + Vite frontend. Cloudflare Workers +
Durable Objects backend (one Durable Object per room), on the free plan. The
same Worker serves the built frontend as static assets.

**Room codes:** 5 characters from A–Z and 2–9, excluding I and O. A code is
claimed when the room is created (retrying on collision); connecting to an
unclaimed code is rejected.

**Portability:** game logic and room handling must not depend on Cloudflare, so
the backend can move to another platform (e.g. Node + MongoDB) by writing a
new adapter only.

| Layer | Responsibility | Platform-specific? |
|---|---|---|
| `core` | Pure game state machine: `(state, action) → state`, plus per-player views that only expose what that player may see. | No |
| `protocol` | Client ↔ server message types, shared with the frontend. | No |
| `room` | Handles a client message: authenticate session token, load state, apply action, save, send views. Talks to the platform only through two interfaces: `RoomStore` (load/save room state) and `Connections` (send to a player, list connected players). | No |
| `adapter-cloudflare` | Worker entry point and Durable Object implementing `RoomStore` (Durable Object storage) and `Connections` (hibernatable WebSockets). | Yes |
| `web` | React client. Renders server-sent views; holds no game authority. | No |
| `simulate` | Bot players for testing, in-process or against a running server. | No |

**Rules for the server:**
- The server is authoritative. Clients only ever receive their own view (e.g.
  the answer and one visible word), never the full game state.
- Room handling is stateless between messages: load → apply → save → send. A
  room may be evicted from memory at any time (Durable Object hibernation).

**Testing:** unit tests for `core` and `room` (with in-memory `RoomStore` and
`Connections`), plus a script that drives 9+ simulated players through a full
game.

## Visual design

All visual design and style choices belong to the project owner. v1 is
deliberately barebones: unstyled semantic HTML (forms, buttons, lists, a plain
table for the sheet), no CSS, no animation, no imagery, no UI libraries.

## Out of scope for v1

Timers, scoring, game history, host-controlled seating, answer themes or length
limits, removing players mid-game.
