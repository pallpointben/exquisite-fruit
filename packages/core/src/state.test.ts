import { describe, expect, it } from "vitest";
import {
  apply,
  createRoom,
  passSlots,
  QUESTION_WORDS,
  writerSeat,
  WRITERS,
  type Action,
  type RoomState,
} from "./state.ts";
import { viewFor } from "./view.ts";

function ok(state: RoomState, action: Action): RoomState {
  const result = apply(state, action);
  if (!result.ok) throw new Error(`${action.type} failed: ${result.error}`);
  return result.state;
}

function err(state: RoomState, action: Action): string {
  const result = apply(state, action);
  if (result.ok) throw new Error(`${action.type} unexpectedly succeeded`);
  return result.error;
}

function lobby(n: number): { state: RoomState; ids: string[] } {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  let state = createRoom({ id: ids[0]!, name: "Player 0" });
  for (const id of ids.slice(1)) {
    state = ok(state, { type: "join", player: { id, name: `Player ${id.slice(1)}` } });
  }
  return { state, ids };
}

/** Word written by `playerId` in a given pass, so tests can trace who wrote what. */
function wordsFor(playerId: string, pass: number): string[] {
  return Array.from({ length: passSlots(pass).count }, (_, k) => `${playerId}.${pass}.${k}`);
}

function playThroughWriting(state: RoomState, seating: string[]): RoomState {
  for (const id of seating) {
    state = ok(state, { type: "submitAnswer", playerId: id, answer: `answer-${id}` });
  }
  for (let pass = 1; pass <= WRITERS; pass++) {
    for (const id of seating) {
      state = ok(state, { type: "submitWords", playerId: id, words: wordsFor(id, pass) });
    }
  }
  return state;
}

describe("passSlots", () => {
  it("covers every question cell exactly once, 3/2/.../2/1", () => {
    const counts: number[] = [];
    let expectedStart = 0;
    for (let pass = 1; pass <= WRITERS; pass++) {
      const { start, count } = passSlots(pass);
      expect(start).toBe(expectedStart);
      expectedStart += count;
      counts.push(count);
    }
    expect(expectedStart).toBe(QUESTION_WORDS);
    expect(counts).toEqual([3, 2, 2, 2, 2, 2, 1]);
  });
});

describe("lobby", () => {
  it("rejects empty and duplicate names", () => {
    const { state } = lobby(2);
    expect(err(state, { type: "join", player: { id: "x", name: "  " } })).toMatch(/required/);
    expect(err(state, { type: "join", player: { id: "x", name: "player 1" } })).toMatch(/taken/);
    expect(err(state, { type: "join", player: { id: "p1", name: "New" } })).toMatch(/Already/);
  });

  it("transfers host when the host leaves", () => {
    const { state } = lobby(3);
    const next = ok(state, { type: "leave", playerId: "p0" });
    expect(next.hostId).toBe("p1");
    expect(next.players.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("only lets the host start, with enough players and a valid seating", () => {
    const small = lobby(8);
    expect(err(small.state, { type: "start", playerId: "p0", seating: small.ids })).toMatch(/at least 9/);

    const { state, ids } = lobby(9);
    expect(err(state, { type: "start", playerId: "p1", seating: ids })).toMatch(/host/);
    expect(err(state, { type: "start", playerId: "p0", seating: ids.slice(1) })).toMatch(/Seating/);
    expect(err(state, { type: "start", playerId: "p0", seating: [...ids.slice(1), "p1"] })).toMatch(/Seating/);
    expect(ok(state, { type: "start", playerId: "p0", seating: ids }).game?.phase).toBe("answering");
  });

  it("does not allow joining or leaving mid-game", () => {
    const { state, ids } = lobby(9);
    const started = ok(state, { type: "start", playerId: "p0", seating: ids });
    expect(err(started, { type: "join", player: { id: "late", name: "Late" } })).toMatch(/in progress/);
    expect(err(started, { type: "leave", playerId: "p3" })).toMatch(/in progress/);
  });
});

describe("writing", () => {
  it("waits for every answer before the first pass", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids.slice(0, -1)) {
      s = ok(s, { type: "submitAnswer", playerId: id, answer: "Apricot" });
    }
    expect(s.game?.phase).toBe("answering");
    expect(viewFor(s, "p0")).toMatchObject({ phase: "answering", submitted: true, waitingOn: ["p8"] });
    expect(err(s, { type: "submitAnswer", playerId: "p0", answer: "Again" })).toMatch(/Already/);
    s = ok(s, { type: "submitAnswer", playerId: "p8", answer: "Apricot" });
    expect(s.game).toMatchObject({ phase: "writing", pass: 1 });
  });

  it("validates word count and one word per cell", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: "A" });
    expect(err(s, { type: "submitWords", playerId: "p0", words: ["a", "b"] })).toMatch(/Expected 3/);
    expect(err(s, { type: "submitWords", playerId: "p0", words: ["a", "b c", "d"] })).toMatch(/one word/);
    expect(err(s, { type: "submitWords", playerId: "p0", words: ["a", " ", "d"] })).toMatch(/one word/);
    s = ok(s, { type: "submitWords", playerId: "p0", words: [" What", "soft ", "fruit"] });
    expect(s.game?.sheets[8]?.words).toEqual(["What", "soft", "fruit"]);
  });

  it("passes sheets clockwise, showing each writer only the answer and the last word", () => {
    const n = 10;
    const { state, ids } = lobby(n);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: `answer-${id}` });

    for (let pass = 1; pass <= WRITERS; pass++) {
      for (let seat = 0; seat < n; seat++) {
        const id = ids[seat]!;
        const author = ids[(seat - pass + n) % n]!;
        const previousWriter = ids[(seat - 1 + n) % n]!;
        const view = viewFor(s, id);
        if (view.phase !== "writing") throw new Error("expected writing");
        expect(view.task).toEqual({
          answer: `answer-${author}`,
          visibleWord: pass === 1 ? null : wordsFor(previousWriter, pass - 1).at(-1),
          wordCount: passSlots(pass).count,
        });
        s = ok(s, { type: "submitWords", playerId: id, words: wordsFor(id, pass) });
      }
    }
    expect(s.game?.phase).toBe("reading");

    const sheet = s.game!.sheets[0]!;
    const expected = Array.from({ length: WRITERS }, (_, i) => wordsFor(ids[i + 1]!, i + 1)).flat();
    expect(sheet.words).toEqual(expected);

    for (let cell = 0; cell < QUESTION_WORDS; cell++) {
      const writer = ids[writerSeat(s.game!, 0, cell)]!;
      expect(sheet.words[cell]!.startsWith(`${writer}.`)).toBe(true);
    }
  });
});

describe("reading", () => {
  it("never has a guesser who saw the sheet", () => {
    for (let n = 9; n <= 13; n++) {
      const { state, ids } = lobby(n);
      let s = playThroughWriting(ok(state, { type: "start", playerId: "p0", seating: ids }), ids);
      for (let turn = 0; turn < n; turn++) {
        const current = viewFor(s, "p0");
        if (current.phase !== "reading") throw new Error("expected reading");
        const view = viewFor(s, current.readerId);
        if (view.phase !== "reading") throw new Error("expected reading");
        const authorSeat = ids.indexOf(view.sheet!.answer.replace("answer-", ""));
        const touched = new Set(Array.from({ length: WRITERS + 1 }, (_, k) => ids[(authorSeat + k) % n]));
        expect(touched.has(view.guesserId)).toBe(false);
        expect(touched.has(view.readerId)).toBe(true);
        s = ok(s, { type: "reveal", playerId: view.readerId });
        s = ok(s, { type: "next", playerId: view.readerId });
      }
    }
  });

  it("starts with the host, hides the sheet until revealed, then goes clockwise", () => {
    const { state, ids } = lobby(9);
    const seating = ["p3", "p4", "p5", "p6", "p7", "p8", "p0", "p1", "p2"];
    let s = playThroughWriting(ok(state, { type: "start", playerId: "p0", seating }), seating);

    const readerView = viewFor(s, "p0");
    expect(readerView).toMatchObject({ phase: "reading", readerId: "p0", guesserId: "p1", revealed: false });
    if (readerView.phase !== "reading") throw new Error("expected reading");
    // p0 sits at seat 6 and wrote the final word on the sheet started 7 seats earlier (seat 8, p2).
    expect(readerView.sheet).toMatchObject({ answer: "answer-p2" });
    expect(readerView.sheet?.words).toHaveLength(QUESTION_WORDS);
    expect(readerView.sheet?.words.at(-1)).toBe("p0.7.0");

    for (const id of ids.filter((id) => id !== "p0")) {
      expect(viewFor(s, id)).toMatchObject({ phase: "reading", sheet: null });
    }

    expect(err(s, { type: "next", playerId: "p0" })).toMatch(/Reveal first/);
    expect(err(s, { type: "reveal", playerId: "p1" })).toMatch(/turn/);
    s = ok(s, { type: "reveal", playerId: "p0" });
    expect(viewFor(s, "p1")).toMatchObject({ revealed: true, sheet: { answer: "answer-p2" } });

    s = ok(s, { type: "next", playerId: "p0" });
    expect(viewFor(s, "p5")).toMatchObject({ readerId: "p1", guesserId: "p2", revealed: false, sheet: null });
  });

  it("finishes after everyone reads, then allows joining and playing again", () => {
    const { state, ids } = lobby(9);
    let s = playThroughWriting(ok(state, { type: "start", playerId: "p0", seating: ids }), ids);
    for (const id of ids) {
      s = ok(s, { type: "reveal", playerId: id });
      s = ok(s, { type: "next", playerId: id });
    }
    expect(viewFor(s, "p4")).toMatchObject({ phase: "finished" });

    s = ok(s, { type: "join", player: { id: "p9", name: "Player 9" } });
    const seating = [...ids, "p9"].reverse();
    s = ok(s, { type: "start", playerId: "p0", seating });
    expect(s.game).toMatchObject({ phase: "answering", seating, pass: 0, readerTurn: 0 });
    expect(s.game?.sheets.every((sh) => sh.answer === null && sh.words.length === 0)).toBe(true);
  });
});
