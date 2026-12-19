export const MIN_PLAYERS = 9;
export const WRITERS = 7;
export const QUESTION_WORDS = 2 * WRITERS;

export interface Player {
  id: string;
  name: string;
  /** Set when the host replaced this player with a bot mid-game. */
  bot?: boolean;
  /** Which handwriting this player uses; people and bots are numbered separately. Fixed when they join. */
  hand?: number;
}

/** The lowest handwriting number no one of the same kind (person or bot) present is using. */
export function nextHand(players: readonly Player[], bot = false): number {
  const used = new Set(players.filter((p) => !!p.bot === bot).map((p) => p.hand));
  let hand = 0;
  while (used.has(hand)) hand++;
  return hand;
}

export interface Sheet {
  answer: string | null;
  words: string[];
}

export interface Game {
  /** "ready": every sheet is complete and the host has not started reading yet. */
  phase: "writing" | "ready" | "reading" | "finished";
  /** Player ids in clockwise order. sheets[i] belongs to seating[i]. */
  seating: string[];
  sheets: Sheet[];
  /** Set when reading starts: the seat of whoever started it. */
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
  | { type: "startReading"; playerId: string }
  | { type: "replaceWithBot"; playerId: string; targetId: string }
  | { type: "guess"; playerId: string; guess: string };

export const MAX_GUESS_LENGTH = 100;
export const MAX_ANSWER_LENGTH = 60;
export const MAX_WORD_LENGTH = 30;
export const MAX_NAME_LENGTH = 30;
/** The question's first word must be one of these. */
export const QUESTION_STARTERS = ["What", "Which", "Who", "Whom", "Whose", "Where", "When", "Why", "How"];

export type Result =
  | { ok: true; state: RoomState }
  | { ok: false; error: string };

export function createRoom(host: Player): RoomState {
  return { hostId: host.id, players: [{ ...host, hand: nextHand([]) }], game: null };
}

/** Which word slots on a sheet are written during a given pass. */
export function passSlots(pass: number): { start: number; count: number } {
  if (pass === 1) return { start: 0, count: 3 };
  if (pass === WRITERS) return { start: QUESTION_WORDS - 1, count: 1 };
  return { start: 2 * pass - 1, count: 2 };
}

/** The pass in which a word cell is written. */
export function cellPass(cell: number): number {
  return cell < 3 ? 1 : Math.floor((cell + 1) / 2);
}

/** Seat that wrote a given word cell of a sheet. */
export function writerSeat(game: Game, sheetIndex: number, cell: number): number {
  return mod(sheetIndex + cellPass(cell), game.seating.length);
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function seatOf(game: Game, playerId: string): number {
  return game.seating.indexOf(playerId);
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

/**
 * Sheets are passed asynchronously. Each seat has WRITERS + 1 steps, in order:
 * step 0 writes the answer on its own sheet, and step k (pass k) writes on the
 * sheet k seats counter-clockwise, once that sheet has finished step k - 1.
 */
export const STEPS = WRITERS + 1;

/** Steps completed on a sheet: the answer, then one per pass. */
export function sheetProgress(sheet: Sheet): number {
  if (sheet.answer === null) return 0;
  const n = sheet.words.length;
  if (n === 0) return 1;
  if (n === QUESTION_WORDS) return STEPS;
  return 1 + Math.floor((n - 1) / 2);
}

/** Sheet a seat writes on at a given step. */
export function sheetAt(game: Game, seat: number, step: number): number {
  return mod(seat - step, game.seating.length);
}

/** Number of steps a seat has completed. */
export function stepsDone(game: Game, seat: number): number {
  let step = 0;
  while (step < STEPS && sheetProgress(game.sheets[sheetAt(game, seat, step)]!) > step) step++;
  return step;
}

/** The step a seat can do now, or null if it is waiting for a sheet or finished. */
export function availableStep(game: Game, seat: number): number | null {
  if (game.phase !== "writing") return null;
  const step = stepsDone(game, seat);
  if (step === STEPS) return null;
  // Everyone writes an answer before anyone starts a question.
  if (step === 1 && game.sheets.some((s) => s.answer === null)) return null;
  return sheetProgress(game.sheets[sheetAt(game, seat, step)]!) === step ? step : null;
}

/** Sheets passed to a seat that it has not written on yet, including one it could write on now. */
export function pileFor(game: Game, seat: number): number {
  const n = game.seating.length;
  const previous = Math.min(stepsDone(game, mod(seat - 1, n)), WRITERS);
  return Math.max(previous - Math.max(stepsDone(game, seat), 1) + 1, 0);
}

function allSheetsComplete(game: Game): boolean {
  return game.sheets.every((s) => sheetProgress(s) === STEPS);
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
      if (name.length > MAX_NAME_LENGTH) return fail(`Names can be at most ${MAX_NAME_LENGTH} characters`);
      if (next.players.some((p) => p.id === action.player.id)) {
        return fail("Already joined");
      }
      if (next.players.some((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase())) {
        return fail("Name already taken");
      }
      next.players.push({ id: action.player.id, name, hand: nextHand(next.players) });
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
          next.players.push({ id: bot.id, name: bot.name, bot: true, hand: nextHand(next.players, true) });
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
        phase: "writing",
        seating: [...seating],
        sheets: seating.map(() => ({ answer: null, words: [] })),
        firstReaderSeat: 0,
        readerTurn: 0,
        revealed: false,
        guess: null,
      };
      return { ok: true, state: next };
    }

    case "submitAnswer": {
      const game = next.game;
      if (game?.phase !== "writing") return fail("Not accepting answers");
      const seat = seatOf(game, action.playerId);
      if (seat < 0) return fail("Not in this game");
      if (availableStep(game, seat) !== 0) return fail("Already submitted");
      const answer = action.answer.trim();
      if (!answer) return fail("Answer is required");
      if (answer.length > MAX_ANSWER_LENGTH) return fail(`Answers can be at most ${MAX_ANSWER_LENGTH} characters`);
      game.sheets[seat]!.answer = answer;
      return { ok: true, state: next };
    }

    case "submitWords": {
      const game = next.game;
      if (game?.phase !== "writing") return fail("Not accepting words");
      const seat = seatOf(game, action.playerId);
      if (seat < 0) return fail("Not in this game");
      const step = availableStep(game, seat);
      if (step === null || step === 0) return fail("No sheet to write on");
      const { count } = passSlots(step);
      const words = action.words.map((w) => w.trim());
      if (words.length !== count) return fail(`Expected ${count} words`);
      // The question starts with a capital letter and ends with exactly one question mark.
      if (step === 1) words[0] = words[0]!.charAt(0).toUpperCase() + words[0]!.slice(1);
      if (step === WRITERS) words[count - 1] = words[count - 1]!.replace(/\?+$/, "");
      if (words.some((w) => !w || /\s/.test(w))) {
        return fail("Each cell must contain exactly one word");
      }
      if (words.some((w) => w.length > MAX_WORD_LENGTH)) return fail(`Words can be at most ${MAX_WORD_LENGTH} characters`);
      if (step === 1) {
        const starter = QUESTION_STARTERS.find((q) => q.toLowerCase() === words[0]!.toLowerCase());
        if (!starter) return fail(`The question must start with ${QUESTION_STARTERS.join(", ")}`);
        words[0] = starter;
      }
      if (step === WRITERS) words[count - 1] += "?";
      game.sheets[sheetAt(game, seat, step)]!.words.push(...words);
      if (allSheetsComplete(game)) game.phase = "ready";
      return { ok: true, state: next };
    }

    case "startReading": {
      const game = next.game;
      if (game?.phase !== "ready") return fail("Not ready to read");
      if (!claimHost(next, action.playerId, online)) return fail("Only the host can start reading");
      game.phase = "reading";
      game.firstReaderSeat = Math.max(seatOf(game, next.hostId), 0);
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
      target.hand = nextHand(next.players, true);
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
