import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { MAX_GUESS_LENGTH } from "@exquisite-fruit/core";
import { randomBrain, type BotBrain, type WordsTask } from "@exquisite-fruit/room";

export const DEFAULT_MODEL = "claude-haiku-5-5";

const SYSTEM = `You are a player in Exquisite Fruit, a party word game played by friends.
Each player secretly writes an answer at the top of a sheet. The sheets are passed around, and
each player adds a few words to a question whose answer is the one on the sheet, seeing only the
answer and the single word written just before theirs. At the end, one player reads the finished
question aloud and another tries to guess the answer.
Good contributions continue naturally from the previous word and hint at the answer without
naming it. Playful is better than literal.`;

// Nudges bots toward varied answers instead of the same favourite every time.
const ANSWER_TOPICS = ["an animal", "a food", "a famous place", "a musical instrument", "a sport",
  "a household object", "a job", "something in space", "a holiday", "a mythical creature",
  "a vehicle", "a piece of clothing", "a plant", "a weather event", "a board game"];

export interface ClaudeBrainOptions {
  client?: Anthropic;
  model?: string;
}

/** A bot that plays with Claude, falling back to random words if a request fails. */
export function claudeBrain({ client = new Anthropic({ timeout: 20_000 }), model = DEFAULT_MODEL }: ClaudeBrainOptions = {}): BotBrain {
  async function ask<T extends z.ZodType>(schema: T, prompt: string): Promise<z.infer<T>> {
    const response = await client.messages.parse({
      model,
      max_tokens: 2000,
      system: SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(schema) },
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal") throw new Error("Claude declined the request");
    if (!response.parsed_output) throw new Error(`No usable output (stop reason ${response.stop_reason})`);
    return response.parsed_output;
  }

  const brain: BotBrain = {
    async answer() {
      const topic = ANSWER_TOPICS[Math.floor(Math.random() * ANSWER_TOPICS.length)]!;
      const { answer } = await ask(
        z.object({ answer: z.string() }),
        `Write the secret answer for your sheet: ${topic}, in one to three words. Pick something specific and fun to describe.`,
      );
      return short(answer, 60);
    },

    async words(task) {
      const { words } = await ask(z.object({ words: z.array(z.string()) }), wordsPrompt(task));
      // Each cell holds one word, so split anything the model joined with spaces.
      const cleaned = words.flatMap((w) => w.trim().split(/\s+/)).filter(Boolean);
      if (cleaned.length < task.count) throw new Error(`Expected ${task.count} words, got ${cleaned.length}`);
      return cleaned.slice(0, task.count);
    },

    async guess(question) {
      const { guess } = await ask(
        z.object({ guess: z.string() }),
        `Another player just read you this question aloud: "${question.join(" ")}"\nWhat is your best guess at the answer? Reply with one to three words.`,
      );
      return short(guess, MAX_GUESS_LENGTH);
    },
  };
  return withFallback(brain);
}

function wordsPrompt({ answer, visibleWord, count, final }: WordsTask): string {
  const plural = count === 1 ? "word" : "words";
  const start = visibleWord
    ? `The word just before yours is "${visibleWord}". Continue the question from it.`
    : "You are starting the question.";
  const end = final
    ? " Your last word ends the question, so finish it with a question mark."
    : " The question continues after you, so don't finish it.";
  return `The answer on this sheet is "${answer}". ${start} Write exactly ${count} ${plural}, each a single word with no spaces.${end}`;
}

function short(text: string, max: number): string {
  const trimmed = text.trim().slice(0, max);
  if (!trimmed) throw new Error("Empty response");
  return trimmed;
}

function withFallback(brain: BotBrain): BotBrain {
  const fallback = <A extends unknown[], R>(name: keyof BotBrain, run: (...args: A) => Promise<R>, backup: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await run(...args);
      } catch (error) {
        console.error(`Claude bot ${name} failed; using random words`, error);
        return backup(...args);
      }
    };
  return {
    answer: fallback("answer", brain.answer, randomBrain.answer),
    words: fallback("words", brain.words, randomBrain.words),
    guess: fallback("guess", brain.guess, randomBrain.guess),
  };
}
