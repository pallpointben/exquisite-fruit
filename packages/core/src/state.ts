export const MIN_PLAYERS = 9;
export const WRITERS = 7;
export const QUESTION_WORDS = 2 * WRITERS;

export interface Player {
  id: string;
  name: string;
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
  | { type: "start"; playerId: string; seating: string[] }
  | { type: "submitAnswer"; playerId: string; answer: string }
  | { type: "submitWords"; playerId: string; words: string[] }
  | { type: "reveal"; playerId: string }
  | { type: "next"; playerId: string };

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
      seating: [...game.seating],
      sheets: game.sheets.map((s) => ({ answer: s.answer, words: [...s.words] })),
    },
  };
}

export function apply(state: RoomState, action: Action): Result {
  const next = clone(state);
  switch (action.type) {
    case "join": {
      if (gameInProgress(next)) return fail("Game in progress");
      const name = action.player.name.trim();
      if (!name) return fail("Name is required");
      if (next.players.some((p) => p.id === action.player.id)) {
        return fail("Already joined");
      }
      if (next.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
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
      if (action.playerId !== next.hostId) return fail("Only the host can start");
      if (gameInProgress(next)) return fail("Game in progress");
      if (next.players.length < MIN_PLAYERS) {
        return fail(`Need at least ${MIN_PLAYERS} players`);
      }
      const ids = new Set(next.players.map((p) => p.id));
      const seating = action.seating;
      if (seating.length !== ids.size || new Set(seating).size !== ids.size ||
          !seating.every((id) => ids.has(id))) {
        return fail("Seating must include every player exactly once");
      }
      next.game = {
        phase: "answering",
        seating: [...seating],
        sheets: seating.map(() => ({ answer: null, words: [] })),
        pass: 0,
        firstReaderSeat: seating.indexOf(next.hostId),
        readerTurn: 0,
        revealed: false,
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
      if (game.seating[readerSeat(game)] !== action.playerId) {
        return fail("Not your turn");
      }
      if (game.revealed) return fail("Already revealed");
      game.revealed = true;
      return { ok: true, state: next };
    }

    case "next": {
      const game = next.game;
      if (game?.phase !== "reading") return fail("Not reading");
      if (game.seating[readerSeat(game)] !== action.playerId) {
        return fail("Not your turn");
      }
      if (!game.revealed) return fail("Reveal first");
      game.revealed = false;
      game.readerTurn += 1;
      if (game.readerTurn === game.seating.length) game.phase = "finished";
      return { ok: true, state: next };
    }
  }
}
