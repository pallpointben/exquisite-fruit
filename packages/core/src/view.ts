import {
  actingHostId,
  guesserSeat,
  hasSubmitted,
  passSlots,
  readerSeat,
  seatOf,
  sheetHeldBy,
  sheetReadBy,
  waitingOn,
  type Player,
  type RoomState,
  type Sheet,
} from "./state.ts";

interface BaseView {
  you: string;
  /** Whoever may use host controls right now (see actingHostId). */
  hostId: string;
  players: Player[];
}

export interface WritingTask {
  answer: string;
  /** The single word left visible by the previous writer; null on pass 1. */
  visibleWord: string | null;
  wordCount: number;
}

export interface RevealedSheet {
  words: string[];
  /** null while hidden: a bot reader's question is shown to everyone before the reveal. */
  answer: string | null;
}

export type View = BaseView &
  (
    | { phase: "lobby" }
    | { phase: "answering"; seating: string[]; waitingOn: string[]; submitted: boolean }
    | {
        phase: "writing";
        seating: string[];
        waitingOn: string[];
        pass: number;
        /** null once you have submitted for this pass. */
        task: WritingTask | null;
      }
    | {
        phase: "reading";
        seating: string[];
        readerId: string;
        guesserId: string;
        revealed: boolean;
        /** Shown to the reader, and to everyone once revealed or when the reader is a bot. */
        sheet: RevealedSheet | null;
        /** A bot guesser's guess. */
        guess: string | null;
      }
    | { phase: "finished"; seating: string[] }
  );

function reveal(sheet: Sheet): RevealedSheet {
  return { words: [...sheet.words], answer: sheet.answer ?? "" };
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
    case "answering":
      return {
        ...base,
        phase: "answering",
        seating,
        waitingOn: waitingOn(game),
        submitted: seat < 0 || hasSubmitted(game, seat),
      };

    case "writing": {
      let task: WritingTask | null = null;
      if (seat >= 0 && !hasSubmitted(game, seat)) {
        const sheet = game.sheets[sheetHeldBy(game, seat)]!;
        const { start, count } = passSlots(game.pass);
        task = {
          answer: sheet.answer ?? "",
          visibleWord: start > 0 ? sheet.words[start - 1]! : null,
          wordCount: count,
        };
      }
      return { ...base, phase: "writing", seating, waitingOn: waitingOn(game), pass: game.pass, task };
    }

    case "reading": {
      const rSeat = readerSeat(game);
      const readerId = game.seating[rSeat]!;
      const readerIsBot = state.players.some((p) => p.id === readerId && p.bot);
      const full = reveal(game.sheets[sheetReadBy(game, rSeat)]!);
      let sheet: RevealedSheet | null = null;
      if (game.revealed || seat === rSeat) sheet = full;
      else if (readerIsBot) sheet = { words: full.words, answer: null };
      return {
        ...base,
        phase: "reading",
        seating,
        readerId,
        guesserId: game.seating[guesserSeat(game)]!,
        revealed: game.revealed,
        sheet,
        guess: game.guess ?? null,
      };
    }

    case "finished":
      return { ...base, phase: "finished", seating };
  }
}
