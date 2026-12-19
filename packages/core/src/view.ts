import {
  actingHostId,
  availableStep,
  guesserSeat,
  passSlots,
  pileFor,
  readerSeat,
  seatOf,
  sheetAt,
  sheetReadBy,
  STEPS,
  stepsDone,
  writerSeat,
  type Game,
  type Player,
  type RoomState,
} from "./state.ts";

interface BaseView {
  you: string;
  /** Whoever may use host controls right now (see actingHostId). */
  hostId: string;
  players: Player[];
}

export interface WritingTask {
  /** 0 writes the answer on your own sheet; 1..WRITERS write question words. */
  step: number;
  /** null on step 0. */
  answer: string | null;
  answerBy: string | null;
  /** The single word left visible by the previous writer; null on steps 0 and 1. */
  visibleWord: string | null;
  visibleWordBy: string | null;
  /** Number of question words to write; 0 on step 0. */
  wordCount: number;
}

export interface SeatStatus {
  /** Has a sheet in front of them to write on. */
  writing: boolean;
  /** Sheets passed to this seat that it has not taken yet, besides the one in front of it. */
  pile: number;
  finished: boolean;
}

export interface RevealedSheet {
  words: string[];
  /** Player id of whoever wrote each word. */
  writers: string[];
  /** null while hidden: a bot reader's question is shown to everyone before the reveal. */
  answer: string | null;
  answerBy: string;
}

export type View = BaseView &
  (
    | { phase: "lobby" }
    | {
        phase: "writing";
        seating: string[];
        /** null while waiting for a sheet or once finished. */
        task: WritingTask | null;
        finished: boolean;
        /** Players who have not written their answer yet. No question is started until this is empty. */
        unanswered: string[];
        /** Indexed like seating. */
        table: SeatStatus[];
      }
    | {
        phase: "ready";
        seating: string[];
        /** Who will read first if the current host starts reading. */
        firstReaderId: string;
      }
    | {
        phase: "reading";
        seating: string[];
        firstReaderId: string;
        /** Number of readers who have finished. */
        turn: number;
        readerId: string;
        guesserId: string;
        revealed: boolean;
        /** Shown to the reader, and to everyone once revealed or when the reader is a bot. */
        sheet: RevealedSheet | null;
        /** A bot guesser's guess. */
        guess: string | null;
      }
    | {
        phase: "finished";
        seating: string[];
        /** Every sheet, in the order they were read. Each was read by its last writer to the next seat clockwise. */
        sheets: RevealedSheet[];
      }
  );

function reveal(game: Game, sheetIndex: number): RevealedSheet {
  const sheet = game.sheets[sheetIndex]!;
  return {
    words: [...sheet.words],
    writers: sheet.words.map((_, cell) => game.seating[writerSeat(game, sheetIndex, cell)]!),
    answer: sheet.answer ?? "",
    answerBy: game.seating[sheetIndex]!,
  };
}

function writingTask(game: Game, seat: number): WritingTask | null {
  const step = availableStep(game, seat);
  if (step === null) return null;
  if (step === 0) {
    return { step, answer: null, answerBy: null, visibleWord: null, visibleWordBy: null, wordCount: 0 };
  }
  const index = sheetAt(game, seat, step);
  const sheet = game.sheets[index]!;
  const { start, count } = passSlots(step);
  return {
    step,
    answer: sheet.answer ?? "",
    answerBy: game.seating[index]!,
    visibleWord: start > 0 ? sheet.words[start - 1]! : null,
    visibleWordBy: start > 0 ? game.seating[writerSeat(game, index, start - 1)]! : null,
    wordCount: count,
  };
}

/**
 * What a single player is allowed to see. Never includes other hidden sheet content.
 * `online` lists connected players and decides who acts as host.
 */
export function viewFor(state: RoomState, playerId: string, online?: readonly string[]): View {
  const base: BaseView = {
    you: playerId,
    hostId: actingHostId(state, online),
    players: state.players.map((p) => ({ ...p })),
  };
  const game = state.game;
  if (!game) return { ...base, phase: "lobby" };

  const seating = [...game.seating];
  const seat = seatOf(game, playerId);

  switch (game.phase) {
    case "writing":
      return {
        ...base,
        phase: "writing",
        seating,
        task: seat >= 0 ? writingTask(game, seat) : null,
        finished: seat < 0 || stepsDone(game, seat) === STEPS,
        unanswered: seating.filter((_, s) => game.sheets[s]!.answer === null),
        table: seating.map((_, s) => {
          const step = availableStep(game, s);
          return {
            writing: step !== null,
            // A sheet being written on was taken from the pile, unless it is the seat's own.
            pile: pileFor(game, s) - (step ? 1 : 0),
            finished: stepsDone(game, s) === STEPS,
          };
        }),
      };

    case "ready":
      return { ...base, phase: "ready", seating, firstReaderId: firstReader(state, base.hostId) };

    case "reading": {
      const rSeat = readerSeat(game);
      const readerId = game.seating[rSeat]!;
      const readerIsBot = state.players.some((p) => p.id === readerId && p.bot);
      const full = reveal(game, sheetReadBy(game, rSeat));
      let sheet: RevealedSheet | null = null;
      if (game.revealed || seat === rSeat) sheet = full;
      else if (readerIsBot) sheet = { ...full, answer: null };
      return {
        ...base,
        phase: "reading",
        seating,
        firstReaderId: game.seating[game.firstReaderSeat]!,
        turn: game.readerTurn,
        readerId,
        guesserId: game.seating[guesserSeat(game)]!,
        revealed: game.revealed,
        sheet,
        guess: game.guess ?? null,
      };
    }

    case "finished":
      return {
        ...base,
        phase: "finished",
        seating,
        sheets: seating.map((_, t) => reveal(game, sheetReadBy(game, game.firstReaderSeat + t))),
      };
  }
}

function firstReader(state: RoomState, hostId: string): string {
  return state.game!.seating.includes(hostId) ? hostId : state.game!.seating[0]!;
}
