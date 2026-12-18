import {
  WRITERS,
  guesserSeat,
  hasSubmitted,
  readerSeat,
  seatOf,
  sheetReadBy,
  viewFor,
  type Action,
  type RoomState,
} from "@exquisite-fruit/core";

export interface WordsTask {
  answer: string;
  /** The previous writer's last word; null when starting the question. */
  visibleWord: string | null;
  count: number;
  /** True when these words end the question. */
  final: boolean;
}

/** Decides what a bot writes. Implementations may be slow (e.g. call an AI model). */
export interface BotBrain {
  answer(): Promise<string>;
  words(task: WordsTask): Promise<string[]>;
  guess(question: string[]): Promise<string>;
}

export interface BotMove {
  /** Identifies this move so it is only worked on once at a time. */
  key: string;
  run(brain: BotBrain): Promise<Action>;
}

/** The input a bot owes right now, if any. */
export function nextBotMove(state: RoomState, botId: string): BotMove | null {
  const game = state.game;
  if (!game) return null;
  const seat = seatOf(game, botId);
  if (seat < 0) return null;

  switch (game.phase) {
    case "answering":
      if (hasSubmitted(game, seat)) return null;
      return {
        key: `answer:${botId}`,
        run: async (brain) => ({ type: "submitAnswer", playerId: botId, answer: await brain.answer() }),
      };

    case "writing": {
      const view = viewFor(state, botId);
      if (view.phase !== "writing" || !view.task) return null;
      const { answer, visibleWord, wordCount } = view.task;
      const task = { answer, visibleWord, count: wordCount, final: game.pass === WRITERS };
      return {
        key: `words:${botId}:${game.pass}`,
        run: async (brain) => ({ type: "submitWords", playerId: botId, words: await brain.words(task) }),
      };
    }

    case "reading": {
      if (game.revealed || game.guess !== null || guesserSeat(game) !== seat) return null;
      const question = [...game.sheets[sheetReadBy(game, readerSeat(game))]!.words];
      return {
        key: `guess:${botId}:${game.readerTurn}`,
        run: async (brain) => ({ type: "guess", playerId: botId, guess: await brain.guess(question) }),
      };
    }

    case "finished":
      return null;
  }
}

const WORDS = ["what", "fruit", "soft", "with", "fuzzy", "grown", "in", "pie", "or", "brandy",
  "which", "small", "round", "tree", "sweet", "orange", "found", "near", "the", "a"];
const ANSWERS = ["Apricot", "Banana", "Lighthouse", "Jazz", "Penguin", "Velcro", "Saturn", "Kazoo"];

function pick(items: readonly string[]): string {
  return items[Math.floor(Math.random() * items.length)]!;
}

/** Writes random words. Used when no AI model is configured, and as its fallback. */
export const randomBrain: BotBrain = {
  answer: async () => pick(ANSWERS),
  words: async ({ count, final }) =>
    Array.from({ length: count }, (_, i) => (final && i === count - 1 ? `${pick(WORDS)}?` : pick(WORDS))),
  guess: async () => pick(ANSWERS),
};
