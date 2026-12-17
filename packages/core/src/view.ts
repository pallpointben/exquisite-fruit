import {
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
  answer: string;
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
        /** Shown to the reader, and to everyone once revealed. */
        sheet: RevealedSheet | null;
      }
    | { phase: "finished"; seating: string[] }
  );

function reveal(sheet: Sheet): RevealedSheet {
  return { words: [...sheet.words], answer: sheet.answer ?? "" };
}

/** What a single player is allowed to see. Never includes other hidden sheet content. */
export function viewFor(state: RoomState, playerId: string): View {
  const base: BaseView = {
    you: playerId,
    hostId: state.hostId,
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
      const isReader = seat === rSeat;
      const sheet = game.revealed || isReader ? reveal(game.sheets[sheetReadBy(game, rSeat)]!) : null;
      return {
        ...base,
        phase: "reading",
        seating,
        readerId: game.seating[rSeat]!,
        guesserId: game.seating[guesserSeat(game)]!,
        revealed: game.revealed,
        sheet,
      };
    }

    case "finished":
      return { ...base, phase: "finished", seating };
  }
}
