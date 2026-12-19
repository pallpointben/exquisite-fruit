import { afterEach, describe, expect, it, vi } from "vitest";
import { humanPaced, randomBrain, type BotBrain } from "./bots.ts";

afterEach(() => void vi.useRealTimers());

describe("humanPaced", () => {
  const instant: BotBrain = { answer: async () => "Kazoo", words: async () => ["what"], guess: async () => "Jazz" };

  it("waits a few seconds before deciding", async () => {
    vi.useFakeTimers();
    let answer: string | null = null;
    void humanPaced(instant, () => 0).answer().then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(2_900);
    expect(answer).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(answer).toBe("Kazoo");
  });

  it("does not add delay on top of a slow brain", async () => {
    vi.useFakeTimers();
    const slow: BotBrain = { ...instant, guess: () => new Promise((r) => setTimeout(() => r("Saturn"), 20_000)) };
    let guess: string | null = null;
    void humanPaced(slow, () => 1).guess([]).then((g) => (guess = g));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(guess).toBe("Saturn");
  });
});

describe("randomBrain", () => {
  it("starts every question with What or Which", async () => {
    for (let i = 0; i < 20; i++) {
      const [first] = await randomBrain.words({ answer: "Kiwi", visibleWord: null, start: 0, count: 3, final: false });
      expect(["What", "Which"]).toContain(first);
    }
  });
});
