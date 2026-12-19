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

- A host starts a room by entering their name; the room and its code are
  created only when they click Join. They share the code. Players join by
  entering the code on the home page, then a display name; no accounts.
- Each person gets a handwriting when they join, the lowest-numbered one no one
  else in the room is using, and keeps it for as long as they stay. A
  handwriting is a font paired with a pen (12 × 8 = 96 distinct before any
  repeat); neighbouring numbers differ in both. The name form already shows the
  handwriting they will get. Bots are numbered separately and type, in a
  typeface paired with a ribbon ink.
- Games are often 20–25 people and may be bigger. The sign-up sheet scrolls
  inside the notepad, and the table view stretches from a round table into a
  stadium shape that scrolls once seats get crowded.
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

## Writing phase (all sheets in parallel, passed asynchronously)

1. **Answer:** every player writes an answer (free text) on their own sheet,
   giving N sheets.
2. **7 passes:** each pass moves a sheet one seat clockwise. The holder sees
   only the answer and the most recently written word, then writes:
   - Pass 1: 3 words — row 1 (both cells) and the left cell of row 2.
   - Passes 2–6: 2 words — the right cell of the current row and the left cell
     of the next row.
   - Pass 7: 1 word — the right cell of row 7.

   Each cell holds one word: spaces cannot be typed. The first word of the
   question must be a question word (What, Which, Who, Whom, Whose, Where,
   When, Why or How) and is capitalised; bots always use What or Which. The
   last word always ends with a single question mark, which is already
   written on the sheet.
3. Passing is asynchronous: a sheet goes to the next player as soon as it is
   written on, and waits face down in a pile until they get to it. Each player
   writes their own answer first, then works through sheets in the order they
   were passed. One exception: no one writes the first words of any question
   until every answer has been written. Everyone can see how many sheets are waiting between each pair
   of players.
4. When every sheet is complete, the game waits on a "writing done" screen
   showing who will read each sheet, until the host taps **Start reading**.

## Reading phase (one reader at a time, clockwise)

Each player is the last writer on exactly one sheet.

1. Whoever tapped Start reading (the host) reads first. The current reader sees their full question on screen
   and reads it aloud on the call.
2. The player seated clockwise of the reader (who has never seen that sheet)
   guesses aloud.
3. The reader clicks **Reveal**: the full sheet (question + answer) is shown to
   everyone and stays visible.
4. The reader clicks **Next**: the turn passes clockwise to the next reader.
5. After the last reader, the game ends.

## After the game

- The game-over screen shows the table with every read sheet in the middle.
  Tapping the pile shows every sheet unfolded, small enough that several fit
  on screen, in reading order and scrolling for the rest. Each word is
  labelled with who wrote it. They stay available until a new game starts.
- **Play again** starts a new game with the same room and players, with a fresh
  seating shuffle.
- Past games are not kept.

## Disconnects

- Each player gets a session token per room, stored in the browser. Loading
  the site always opens the home screen, which offers a rejoin button for each
  room where the browser's token still belongs to a player and the game is not
  over. Rejoining restores their seat and current view. Leaving the room clears
  the token.
- Disconnected players are shown as offline to everyone. The game waits for
  them where their input is needed (sheets pile up for them while writing, or
  their reading turn).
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
- A bot takes over the player's seat and sheets. Its answer is drawn at random
  from a bank of about 1,800 well-known things: Wikidata (CC0) labels kept only
  if they're common in recent Google Books or widely read on Wikipedia, plus
  hand-picked everyday animals and famous movies, books, people, video games
  and characters. Its words and
  guesses come from an AI model (Claude Haiku), falling back to random words
  if the model is unavailable. Bots start questions with What or Which.
- Abuse limits on the model: the API key stays on the server. What players
  wrote reaches the model only as quoted data, and capped in length (answers 60
  characters, words 30). Only replies of plain words are used; anything else
  falls back to random words. The server makes at most 600 model calls an hour
  across all rooms (about 8 full bot games), then plays with random words. Each
  client can create at most 20 rooms per 10 minutes (failed attempts don't
  count) and look rooms up or connect at most 120 times a minute; each
  connection can send at most 30 messages per 10 seconds. Names are at most 30
  characters.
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

**Address:** the app is served at the root of `exquisite-fruit.pallpointben.com`.
The server and build also support serving under a path (`BASE_PATH`), unused in
production.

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

All visual design and style choices belong to the project owner. The approved
design is `design/mockup.html`: a round wooden table in a dim room, with only
the game sheet drawn as paper (the 7 × 2 grid plus answer row, folded and
creased), per-player handwriting fonts and pens (bots type), face-down
piles of waiting sheets beside your sheet, a spiral notepad lobby, and a table
view of chairs around the table. The game's styles live in
`packages/web/src/game.css` and load only on the game page.
Fonts are bundled with the game (`packages/web/src/fonts/`, Latin and Latin
Extended only, with each font's OFL or Apache licence); nothing loads from a
third-party font service.

## Header tools

Every screen's header has icon buttons for sound on/off, How to play (the
rules in brief) and Credits (the original game's creators, this version's
author, and every font, sound and data source with its licence). In a room
there is also a Table button showing the seating. The icons are hand-drawn
SVGs in `packages/web/src/Tools.tsx`.

## Sound

Each client derives sounds from consecutive state updates (`soundEvents` in
`packages/web/src/sound.ts`), so there are no sound messages in the protocol.
The first update after connecting is a silent baseline. One sound plays at a
time; master volume is 20%. Sound is on by default, off by default under
`prefers-reduced-motion`, and toggled with the sound button in every header
(remembered per browser). Audio unlocks on the first tap or key.

| Moment | Sound |
|---|---|
| Someone signs the lobby sheet | writing (at most once a second) |
| A sheet lands on your pile, or arrives while you wait | paper dropped |
| You hand your sheet on | writing |
| Everyone has finished writing | pencils set down on the table |
| The next reader unfolds a sheet (including the first) | slow unfold |
| Reveal to everyone | sheet flipped round to face the table |
| Every sheet has been read; a new game starts | papers shuffled together |
| Someone has been offline for 5 s (cancelled if they return) | heavy door closing |

Clips are short public-domain recordings (Wikimedia Commons public domain or
Freesound CC0), several takes per sound where available, picked at random.
Sources and edits are listed in `packages/web/public/sfx/LICENSES.md`.
