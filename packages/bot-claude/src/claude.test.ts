import { describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { claudeBrain } from "./index.ts";

function stubClient(...replies: { parsed_output: unknown; stop_reason?: string }[]) {
  const parse = vi.fn();
  for (const reply of replies) parse.mockResolvedValueOnce({ stop_reason: "end_turn", ...reply });
  return { client: { messages: { parse } } as unknown as Anthropic, parse };
}

const task = { answer: "Apricot", visibleWord: "soft", count: 2, final: false };

describe("claudeBrain", () => {
  it("asks Haiku for words and splits multi-word cells", async () => {
    const { client, parse } = stubClient({ parsed_output: { words: ["fuzzy orange", "fruit"] } });
    expect(await claudeBrain({ client }).words(task)).toEqual(["fuzzy", "orange"]);
    const request = parse.mock.calls[0]![0];
    expect(request.model).toBe("claude-haiku-5-5");
    expect(request.messages[0].content).toContain('"Apricot"');
    expect(request.messages[0].content).toContain('"soft"');
  });

  it("falls back to random words on refusals, short replies and errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { client, parse } = stubClient(
      { parsed_output: null, stop_reason: "refusal" },
      { parsed_output: { words: ["one"] } },
    );
    parse.mockRejectedValueOnce(new Error("network"));
    const brain = claudeBrain({ client });
    for (let i = 0; i < 3; i++) {
      const words = await brain.words({ ...task, final: true });
      expect(words).toHaveLength(2);
      expect(words[1]).toMatch(/\?$/);
    }
  });

  it("trims guesses and answers", async () => {
    const { client } = stubClient({ parsed_output: { guess: "  Peach " } }, { parsed_output: { answer: " Kazoo" } });
    const brain = claudeBrain({ client });
    expect(await brain.guess(["what", "fruit?"])).toBe("Peach");
    expect(await brain.answer()).toBe("Kazoo");
  });
});
