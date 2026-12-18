export const MIN_PLAYERS = 9;
export const WRITERS = 7;
export const QUESTION_WORDS = 2 * WRITERS;

export interface Player {
  id: string;
  name: string;
  /** Set when the host replaced this player with a bot mid-game. */
  bot?: boolean;
}

export interface Sheet {
  answer: string | null;
  words: string[];
}

export interface Game {
  phase: "answering" | "writing" | "reading" | "finished";
  /** Player ids in clockwise order. sheets[i] belongs to seating[i]. */
  seating: string[];
  sheets: Sheet[];
  /** 0 while answering, 1..WRITERS while writing. */
  pass: number;
  firstReaderSeat: number;
  /** Number of readers who have finished their turn. */
  readerTurn: number;
  revealed: boolean;
  /** A bot guesser's guess for the current reading turn. */
  guess: string | null;
}

export interface RoomState {
  hostId: string;
  players: Player[];
  /** null in the lobby before the first game. */
  game: Game | null;
}

export type Action =
  | { type: "join"; player: Player }
  | { type: "leave"; playerId: string }
  /** `bots` fill the table up to MIN_PLAYERS when there are not enough people. */
  | { type: "start"; playerId: string; seating: string[]; bots?: Player[] }
  | { type: "submitAnswer"; playerId: string; answer: string }
  | { type: "submitWords"; playerId: string; words: string[] }
  | { type: "reveal"; playerId: string }
  | { type: "next"; playerId: string }
  | { type: "replaceWithBot"; playerId: string; targetId: string }
  | { type: "guess"; playerId: string; guess: string };

export const MAX_GUESS_LENGTH = 100;

export type Result =
  | { ok: true; state: RoomState }
  | { ok: false; error: string };

export function createRoom(host: Player): RoomState {
  return { hostId: host.id, players: [host], game: null };
}

/** Which word slots on a sheet are written during a given pass. */
export function passSlots(pass: number): { start: number; count: number } {
  if (pass === 1) return { start: 0, count: 3 };
  if (pass === WRITERS) return { start: QUESTION_WORDS - 1, count: 1 };
  return { start: 2 * pass - 1, count: 2 };
}

/** Seat that wrote a given word cell of a sheet. */
export function writerSeat(game: Game, sheetIndex: number, cell: number): number {
  const pass = cell < 3 ? 1 : Math.floor((cell + 1) / 2);
  return mod(sheetIndex + pass, game.seating.length);
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function seatOf(game: Game, playerId: string): number {
  return game.seating.indexOf(playerId);
}

/** Index of the sheet held by a seat during the current answering/writing pass. */
export function sheetHeldBy(game: Game, seat: number): number {
  return mod(seat - game.pass, game.seating.length);
}

export function readerSeat(game: Game): number {
  return mod(game.firstReaderSeat + game.readerTurn, game.seating.length);
}

/** The sheet a seat reads aloud: the one it wrote the final word on. */
export function sheetReadBy(game: Game, seat: number): number {
  return mod(seat - WRITERS, game.seating.length);
}

export function guesserSeat(game: Game): number {
  return mod(readerSeat(game) + 1, game.seating.length);
}

export function hasSubmitted(game: Game, seat: number): boolean {
  const sheet = game.sheets[sheetHeldBy(game, seat)]!;
  if (game.phase === "answering") return sheet.answer !== null;
  if (game.phase === "writing") {
    const { start, count } = passSlots(game.pass);
    return sheet.words.length >= start + count;
  }
  return true;
}

export function waitingOn(game: Game): string[] {
  return game.seating.filter((_, seat) => !hasSubmitted(game, seat));
}

/**
 * Who may use host controls: the host while online, otherwise the next online
 * human clockwise (in joining order outside a game). `online` defaults to every human.
 */
export function actingHostId(state: RoomState, online?: readonly string[]): string {
  const isOnline = (id: string) => {
    const player = state.players.find((p) => p.id === id);
    return !!player && !player.bot && (online ? online.includes(id) : true);
  };
  if (isOnline(state.hostId)) return state.hostId;
  const order = state.game?.seating ?? state.players.map((p) => p.id);
  const start = Math.max(order.indexOf(state.hostId), 0);
  for (let i = 1; i <= order.length; i++) {
    const id = order[(start + i) % order.length]!;
    if (isOnline(id)) return id;
  }
  return state.hostId;
}

/** Checks that the actor may use host controls; if so, they become the host. */
function claimHost(state: RoomState, actorId: string, online?: readonly string[]): boolean {
  if (actingHostId(state, online) !== actorId) return false;
  state.hostId = actorId;
  return true;
}

function isBot(state: RoomState, id: string): boolean {
  return state.players.some((p) => p.id === id && p.bot);
}

function fail(error: string): Result {
  return { ok: false, error };
}

function gameInProgress(state: RoomState): boolean {
  return state.game !== null && state.game.phase !== "finished";
}

function clone(state: RoomState): RoomState {
  const game = state.game;
  return {
    hostId: state.hostId,
    players: state.players.map((p) => ({ ...p })),
    game: game && {
      ...game,
      guess: game.guess ?? null,
      seating: [...game.seating],
      sheets: game.sheets.map((s) => ({ answer: s.answer, words: [...s.words] })),
    },
  };
}

/** `online` lists connected players; host controls pass to someone online when the host is not. */
export function apply(state: RoomState, action: Action, online?: readonly string[]): Result {
  const next = clone(state);
  switch (action.type) {
    case "join": {
      if (gameInProgress(next)) return fail("Game in progress");
      const name = action.player.name.trim();
      if (!name) return fail("Name is required");
      if (next.players.some((p) => p.id === action.player.id)) {
        return fail("Already joined");
      }
      if (next.players.some((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase())) {
        return fail("Name already taken");
      }
      next.players.push({ id: action.player.id, name });
      return { ok: true, state: next };
    }

    case "leave": {
      if (gameInProgress(next)) return fail("Game in progress");
      const remaining = next.players.filter((p) => p.id !== action.playerId);
      if (remaining.length === next.players.length) return fail("Not in room");
      next.players = remaining;
      if (next.hostId === action.playerId && remaining[0]) {
        next.hostId = remaining[0].id;
      }
      return { ok: true, state: next };
    }

    case "start": {
      if (gameInProgress(next)) return fail("Game in progress");
      if (!claimHost(next, action.playerId, online)) return fail("Only the host can start");
      // Bots only play the game they were added to.
      next.players = next.players.filter((p) => !p.bot);
      const humans = new Set(next.players.map((p) => p.id));
      const bots = action.bots ?? [];
      if (bots.length > 0) {
        if (humans.size + bots.length !== MIN_PLAYERS) {
          return fail(`Bots can only fill the table up to ${MIN_PLAYERS} players`);
        }
        const taken = new Set(next.players.map((p) => p.name.toLowerCase()));
        for (const bot of bots) {
          if (humans.has(bot.id) || taken.has(bot.name.toLowerCase())) return fail("Bot names must be unique");
          taken.add(bot.name.toLowerCase());
          next.players.push({ id: bot.id, name: bot.name, bot: true });
        }
      }
      if (next.players.length < MIN_PLAYERS) {
        return fail(`Need at least ${MIN_PLAYERS} players`);
      }
      const ids = new Set(next.players.map((p) => p.id));
      const seating = action.seating;
      if (seating.length !== ids.size || new Set(seating).size !== ids.size ||
          !seating.every((id) => ids.has(id))) {
        return fail("Seating must include every player exactly once");
      }
      if (bots.length > 0 && !humansAdjacent(seating, humans)) {
        return fail("Human players must sit next to each other");
      }
      next.game = {
        phase: "answering",
        seating: [...seating],
        sheets: seating.map(() => ({ answer: null, words: [] })),
        pass: 0,
        firstReaderSeat: seating.indexOf(next.hostId),
        readerTurn: 0,
        revealed: false,
        guess: null,
      };
      return { ok: true, state: next };
    }

    case "submitAnswer": {
      const game = next.game;
      if (game?.phase !== "answering") return fail("Not accepting answers");
      const seat = seatOf(game, action.playerId);
      if (seat < 0) return fail("Not in this game");
      if (hasSubmitted(game, seat)) return fail("Already submitted");
      const answer = action.answer.trim();
      if (!answer) return fail("Answer is required");
      game.sheets[sheetHeldBy(game, seat)]!.answer = answer;
      if (waitingOn(game).length === 0) {
        game.phase = "writing";
        game.pass = 1;
      }
      return { ok: true, state: next };
    }

    case "submitWords": {
      const game = next.game;
      if (game?.phase !== "writing") return fail("Not accepting words");
      const seat = seatOf(game, action.playerId);
      if (seat < 0) return fail("Not in this game");
      if (hasSubmitted(game, seat)) return fail("Already submitted");
      const { count } = passSlots(game.pass);
      const words = action.words.map((w) => w.trim());
      if (words.length !== count) return fail(`Expected ${count} words`);
      if (words.some((w) => !w || /\s/.test(w))) {
        return fail("Each cell must contain exactly one word");
      }
      game.sheets[sheetHeldBy(game, seat)]!.words.push(...words);
      if (waitingOn(game).length === 0) {
        if (game.pass === WRITERS) {
          game.phase = "reading";
        } else {
          game.pass += 1;
        }
      }
      return { ok: true, state: next };
    }

    case "reveal": {
      const game = next.game;
      if (game?.phase !== "reading") return fail("Not reading");
      if (!mayRead(next, game, action.playerId, online)) return fail("Not your turn");
      if (game.revealed) return fail("Already revealed");
      game.revealed = true;
      return { ok: true, state: next };
    }

    case "next": {
      const game = next.game;
      if (game?.phase !== "reading") return fail("Not reading");
      if (!mayRead(next, game, action.playerId, online)) return fail("Not your turn");
      if (!game.revealed) return fail("Reveal first");
      game.revealed = false;
      game.guess = null;
      game.readerTurn += 1;
      if (game.readerTurn === game.seating.length) game.phase = "finished";
      return { ok: true, state: next };
    }

    case "replaceWithBot": {
      const game = next.game;
      if (!game || !gameInProgress(next)) return fail("No game in progress");
      if (!claimHost(next, action.playerId, online)) return fail("Only the host can replace players");
      const target = next.players.find((p) => p.id === action.targetId);
      if (!target || seatOf(game, target.id) < 0) return fail("Not in this game");
      if (target.bot) return fail("Already a bot");
      if (target.id === action.playerId) return fail("You cannot replace yourself");
      if (!online || online.includes(target.id)) return fail("Only offline players can be replaced");
      target.bot = true;
      return { ok: true, state: next };
    }

    case "guess": {
      const game = next.game;
      if (game?.phase !== "reading") return fail("Not reading");
      if (game.seating[guesserSeat(game)] !== action.playerId || !isBot(next, action.playerId)) {
        return fail("Only a bot guesser submits guesses");
      }
      if (game.revealed || game.guess !== null) return fail("Already guessed");
      const guess = action.guess.trim().slice(0, MAX_GUESS_LENGTH);
      if (!guess) return fail("Guess is required");
      game.guess = guess;
      return { ok: true, state: next };
    }
  }
}

/** True if the humans occupy one unbroken run of seats around the table. */
function humansAdjacent(seating: string[], humans: Set<string>): boolean {
  const n = seating.length;
  let boundaries = 0;
  for (let i = 0; i < n; i++) {
    if (humans.has(seating[i]!) !== humans.has(seating[(i + 1) % n]!)) boundaries++;
  }
  return boundaries <= 2;
}

/** The reader acts on their own turn; a bot reader's turn is run by the acting host. */
function mayRead(state: RoomState, game: Game, actorId: string, online?: readonly string[]): boolean {
  const reader = game.seating[readerSeat(game)]!;
  if (reader === actorId) return true;
  return isBot(state, reader) && claimHost(state, actorId, online);
}
