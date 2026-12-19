import {
  WRITERS,
  passSlots,
  guesserSeat,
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
  /** Position of the first word to write in the question, from 0 (the question's first word). */
  start: number;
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
    case "writing": {
      const view = viewFor(state, botId);
      if (view.phase !== "writing" || !view.task) return null;
      const { step, answer, visibleWord, wordCount } = view.task;
      if (step === 0) {
        return {
          key: `answer:${botId}`,
          run: async (brain) => ({ type: "submitAnswer", playerId: botId, answer: await brain.answer() }),
        };
      }
      const task = { answer: answer ?? "", visibleWord, start: passSlots(step).start, count: wordCount, final: step === WRITERS };
      return {
        key: `words:${botId}:${step}`,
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

    case "ready":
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
  words: async ({ start, count, final }) =>
    Array.from({ length: count }, (_, i) =>
      start === 0 && i === 0 ? pick(["What", "Which"]) : final && i === count - 1 ? `${pick(WORDS)}?` : pick(WORDS),
    ),
  guess: async () => pick(ANSWERS),
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Makes each decision take at least a few seconds, like a person thinking and typing. Slow brains are not slowed further. */
export function humanPaced(brain: BotBrain, random: () => number = Math.random): BotBrain {
  async function think<T>(work: Promise<T>, minSeconds: number, maxSeconds: number): Promise<T> {
    const [result] = await Promise.all([work, sleep((minSeconds + random() * (maxSeconds - minSeconds)) * 1000)]);
    return result;
  }
  return {
    answer: () => think(brain.answer(), 3, 7),
    words: (task) => think(brain.words(task), 3 + task.count, 6 + 2 * task.count),
    guess: (question) => think(brain.guess(question), 4, 9),
  };
}
