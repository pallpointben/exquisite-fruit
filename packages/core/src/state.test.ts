import { describe, expect, it } from "vitest";
import {
  apply,
  createRoom,
  nextHand,
  passSlots,
  QUESTION_WORDS,
  writerSeat,
  WRITERS,
  type Action,
  type RoomState,
} from "./state.ts";
import { actingHostId } from "./state.ts";
import { viewFor } from "./view.ts";

function ok(state: RoomState, action: Action, online?: string[]): RoomState {
  const result = apply(state, action, online);
  if (!result.ok) throw new Error(`${action.type} failed: ${result.error}`);
  return result.state;
}

function err(state: RoomState, action: Action, online?: string[]): string {
  const result = apply(state, action, online);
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
  return Array.from({ length: passSlots(pass).count }, (_, k) => (pass === 1 && k === 0 ? "What" : `${playerId}.${pass}.${k}`));
}

/** Writes every pass in lockstep, then the host (p0) starts reading. */
function writePasses(state: RoomState, seating: string[]): RoomState {
  for (let pass = 1; pass <= WRITERS; pass++) {
    for (const id of seating) {
      state = ok(state, { type: "submitWords", playerId: id, words: wordsFor(id, pass) });
    }
  }
  expect(state.game?.phase).toBe("ready");
  return ok(state, { type: "startReading", playerId: "p0" });
}

function playThroughWriting(state: RoomState, seating: string[]): RoomState {
  for (const id of seating) {
    state = ok(state, { type: "submitAnswer", playerId: id, answer: `answer-${id}` });
  }
  return writePasses(state, seating);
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
    expect(ok(state, { type: "start", playerId: "p0", seating: ids }).game?.phase).toBe("writing");
  });

  it("does not allow joining or leaving mid-game", () => {
    const { state, ids } = lobby(9);
    const started = ok(state, { type: "start", playerId: "p0", seating: ids });
    expect(err(started, { type: "join", player: { id: "late", name: "Late" } })).toMatch(/in progress/);
    expect(err(started, { type: "leave", playerId: "p3" })).toMatch(/in progress/);
  });
});

describe("hands", () => {
  it("gives each person a handwriting that stays put when others leave", () => {
    let { state } = lobby(3);
    expect(state.players.map((p) => p.hand)).toEqual([0, 1, 2]);
    state = ok(state, { type: "leave", playerId: "p1" });
    expect(state.players.map((p) => p.hand)).toEqual([0, 2]);
    state = ok(state, { type: "join", player: { id: "p9", name: "Late" } });
    expect(state.players.map((p) => p.hand)).toEqual([0, 2, 1]);
    expect(nextHand(lobby(30).state.players)).toBe(30);
    expect(nextHand(lobby(30).state.players, true)).toBe(0);
  });
});

describe("writing", () => {
  it("lets each seat write as soon as the previous seat passes it a sheet", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    const view = (id: string) => {
      const v = viewFor(s, id);
      if (v.phase !== "writing") throw new Error("expected writing");
      return v;
    };
    expect(view("p1").task).toEqual({
      step: 0, answer: null, answerBy: null, visibleWord: null, visibleWordBy: null, wordCount: 0,
    });
    expect(err(s, { type: "submitWords", playerId: "p1", words: ["a", "b", "c"] })).toMatch(/No sheet/);

    s = ok(s, { type: "submitAnswer", playerId: "p1", answer: "Apricot" });
    expect(err(s, { type: "submitAnswer", playerId: "p1", answer: "Again" })).toMatch(/Already/);
    // p1 waits for p0's sheet; p2 has p1's sheet waiting under their own blank one.
    expect(view("p1")).toMatchObject({ task: null, finished: false });
    expect(view("p1").table[2]).toEqual({ writing: true, pile: 1, finished: false });

    s = ok(s, { type: "submitAnswer", playerId: "p2", answer: "Plum" });
    // No one starts a question until every answer is written.
    expect(view("p2")).toMatchObject({ task: null, finished: false });
    expect(err(s, { type: "submitWords", playerId: "p2", words: ["a", "b", "c"] })).toMatch(/No sheet/);
    for (const id of ["p0", "p3", "p4", "p5", "p6", "p7"]) s = ok(s, { type: "submitAnswer", playerId: id, answer: "Kiwi" });
    expect(view("p2").task).toBeNull();
    s = ok(s, { type: "submitAnswer", playerId: "p8", answer: "Lime" });
    expect(view("p2").task).toMatchObject({ step: 1, answer: "Apricot", answerBy: "p1", wordCount: 3 });
    s = ok(s, { type: "submitWords", playerId: "p2", words: ["What", "soft", "fruit"] });
    // p3 is writing on p2's sheet with p1's sheet waiting at pass 2.
    expect(view("p3").table[3]).toEqual({ writing: true, pile: 1, finished: false });
    expect(view("p3").task).toMatchObject({ step: 1, answer: "Plum", answerBy: "p2" });
    s = ok(s, { type: "submitWords", playerId: "p3", words: ["Which", "b", "c"] });
    expect(view("p3").task).toMatchObject({
      step: 2, answer: "Apricot", visibleWord: "fruit", visibleWordBy: "p2", wordCount: 2,
    });
    expect(s.game?.phase).toBe("writing");
  });

  it("capitalises the question and ends it with one question mark", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: "Kiwi" });
    for (let pass = 1; pass <= WRITERS; pass++) {
      for (const id of ids) {
        const words = pass === 1 ? ["what", "is", "a"] : pass === WRITERS ? ["fruit??"] : ["x", "y"];
        s = ok(s, { type: "submitWords", playerId: id, words });
      }
    }
    expect(s.game!.sheets[0]!.words[0]).toBe("What");
    expect(s.game!.sheets[0]!.words.at(-1)).toBe("fruit?");
  });

  it("starts every question with a question word", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: "Kiwi" });
    expect(err(s, { type: "submitWords", playerId: "p0", words: ["Is", "it", "soft"] })).toMatch(/must start with What/);
    s = ok(s, { type: "submitWords", playerId: "p0", words: ["WHERE", "is", "it"] });
    expect(s.game!.sheets.find((sh) => sh.words.length)!.words[0]).toBe("Where");
  });

  it("limits how long names can be", () => {
    const state = createRoom({ id: "p0", name: "Host" });
    expect(err(state, { type: "join", player: { id: "p1", name: "x".repeat(31) } })).toMatch(/at most 30/);
    ok(state, { type: "join", player: { id: "p1", name: "x".repeat(30) } });
  });

  it("limits how long answers and words can be", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    expect(err(s, { type: "submitAnswer", playerId: "p0", answer: "x".repeat(61) })).toMatch(/at most 60/);
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: "Kiwi" });
    expect(err(s, { type: "submitWords", playerId: "p1", words: ["a", "b", "x".repeat(31)] })).toMatch(/at most 30/);
  });

  it("rejects a last word that is only a question mark", () => {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: "Kiwi" });
    for (let pass = 1; pass < WRITERS; pass++) {
      for (const id of ids) s = ok(s, { type: "submitWords", playerId: id, words: wordsFor(id, pass) });
    }
    expect(err(s, { type: "submitWords", playerId: "p0", words: ["?"] })).toMatch(/one word/);
  });

  it("waits in the ready phase until the host starts reading", () => {
    const { state, ids } = lobby(9);
    const seating = ["p3", "p4", "p5", "p6", "p7", "p8", "p0", "p1", "p2"];
    let s = ok(state, { type: "start", playerId: "p0", seating });
    for (const id of seating) s = ok(s, { type: "submitAnswer", playerId: id, answer: `answer-${id}` });
    for (let pass = 1; pass <= WRITERS; pass++) {
      for (const id of seating) s = ok(s, { type: "submitWords", playerId: id, words: wordsFor(id, pass) });
    }
    expect(s.game?.phase).toBe("ready");
    expect(viewFor(s, "p5")).toMatchObject({ phase: "ready", firstReaderId: "p0" });
    expect(err(s, { type: "reveal", playerId: "p0" })).toMatch(/Not reading/);
    expect(err(s, { type: "startReading", playerId: "p5" })).toMatch(/host/);
    const online = ids.filter((id) => id !== "p0");
    expect(viewFor(s, "p5", online)).toMatchObject({ firstReaderId: "p1" });
    const started = ok(s, { type: "startReading", playerId: "p1" }, online);
    expect(viewFor(started, "p5", online)).toMatchObject({ phase: "reading", readerId: "p1", firstReaderId: "p1", turn: 0 });
    expect(started.hostId).toBe("p1");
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
          step: pass,
          answer: `answer-${author}`,
          answerBy: author,
          visibleWord: pass === 1 ? null : wordsFor(previousWriter, pass - 1).at(-1),
          visibleWordBy: pass === 1 ? null : previousWriter,
          wordCount: passSlots(pass).count,
        });
        s = ok(s, { type: "submitWords", playerId: id, words: wordsFor(id, pass) });
      }
    }
    expect(s.game?.phase).toBe("ready");

    const sheet = s.game!.sheets[0]!;
    const expected = Array.from({ length: WRITERS }, (_, i) => wordsFor(ids[i + 1]!, i + 1)).flat();
    expected[QUESTION_WORDS - 1] += "?";
    expect(sheet.words).toEqual(expected);

    expect(ids[writerSeat(s.game!, 0, 0)]).toBe(ids[1]);
    for (let cell = 1; cell < QUESTION_WORDS; cell++) {
      const writer = ids[writerSeat(s.game!, 0, cell)]!;
      expect(sheet.words[cell]!.toLowerCase().startsWith(`${writer}.`)).toBe(true);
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
        const authorSeat = ids.indexOf(view.sheet!.answer!.replace("answer-", ""));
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
    expect(readerView.sheet?.words.at(-1)).toBe("p0.7.0?");
    expect(readerView.sheet?.writers).toEqual(["p3", "p3", "p3", "p4", "p4", "p5", "p5", "p6", "p6", "p7", "p7", "p8", "p8", "p0"]);
    expect(readerView.sheet?.answerBy).toBe("p2");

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
    const finished = viewFor(s, "p4");
    if (finished.phase !== "finished") throw new Error("expected finished");
    // Sheets come in reading order: each one's last writer read it, starting with the host.
    expect(finished.sheets.map((sheet) => sheet.writers.at(-1))).toEqual(ids);
    expect(finished.sheets.every((sheet) => sheet.words.length === QUESTION_WORDS && sheet.answer)).toBe(true);

    s = ok(s, { type: "join", player: { id: "p9", name: "Player 9" } });
    const seating = [...ids, "p9"].reverse();
    s = ok(s, { type: "start", playerId: "p0", seating });
    expect(s.game).toMatchObject({ phase: "writing", seating, readerTurn: 0 });
    expect(s.game?.sheets.every((sh) => sh.answer === null && sh.words.length === 0)).toBe(true);
  });
});

describe("acting host", () => {
  it("passes host controls clockwise while the host is offline, and keeps them once used", () => {
    const { state, ids } = lobby(9);
    const allBut = (...out: string[]) => ids.filter((id) => !out.includes(id));
    expect(actingHostId(state, allBut("p0"))).toBe("p1");
    expect(actingHostId(state, allBut("p0", "p1"))).toBe("p2");
    expect(viewFor(state, "p5", allBut("p0")).hostId).toBe("p1");
    expect(err(state, { type: "start", playerId: "p1", seating: ids }, allBut("p2"))).toMatch(/host/);
    expect(err(state, { type: "start", playerId: "p2", seating: ids }, allBut("p0"))).toMatch(/host/);

    const s = ok(state, { type: "start", playerId: "p1", seating: ids }, allBut("p0"));
    expect(s.hostId).toBe("p1");
    expect(actingHostId(s, ids)).toBe("p1");
  });

  it("follows seating order during a game", () => {
    const { state } = lobby(9);
    const seating = ["p3", "p0", "p8", "p1", "p2", "p4", "p5", "p6", "p7"];
    const s = ok(state, { type: "start", playerId: "p0", seating });
    expect(actingHostId(s, seating.filter((id) => id !== "p0" && id !== "p8"))).toBe("p1");
  });
});

describe("bots", () => {
  function midGame() {
    const { state, ids } = lobby(9);
    let s = ok(state, { type: "start", playerId: "p0", seating: ids });
    for (const id of ids) s = ok(s, { type: "submitAnswer", playerId: id, answer: `answer-${id}` });
    return { s, ids, allBut: (...out: string[]) => ids.filter((id) => !out.includes(id)) };
  }

  it("lets the acting host replace offline players only", () => {
    const { s, allBut } = midGame();
    const replace = (playerId: string, targetId: string) => ({ type: "replaceWithBot" as const, playerId, targetId });
    expect(err(s, replace("p0", "p4"), allBut())).toMatch(/offline/);
    expect(err(s, replace("p0", "p4"))).toMatch(/offline/);
    expect(err(s, replace("p1", "p4"), allBut("p4"))).toMatch(/host/);
    expect(err(s, replace("p0", "p9"), allBut("p4"))).toMatch(/Not in this game/);
    expect(err(lobby(9).state, replace("p0", "p4"), ["p0"])).toMatch(/No game/);

    const replaced = ok(s, replace("p0", "p4"), allBut("p4"));
    expect(replaced.players.find((p) => p.id === "p4")?.bot).toBe(true);
    expect(err(replaced, replace("p0", "p4"), allBut("p4"))).toMatch(/Already a bot/);

    // An offline host can be replaced by whoever is acting host, who then keeps the role.
    const hostReplaced = ok(s, replace("p1", "p0"), allBut("p0"));
    expect(hostReplaced.hostId).toBe("p1");
    expect(err(hostReplaced, replace("p1", "p1"), allBut("p0"))).toMatch(/yourself/);
  });

  it("shows a bot reader's question to everyone and lets the host run the turn", () => {
    let { s, ids, allBut } = midGame();
    s = writePasses(s, ids);
    s = ok(s, { type: "replaceWithBot", playerId: "p1", targetId: "p0" }, allBut("p0"));
    const online = allBut("p0");
    expect(s.players.find((p) => p.id === "p0")).toMatchObject({ bot: true, hand: 0 });

    // p0 reads first (the original host) and is now a bot; p1 holds host controls.
    const view = viewFor(s, "p5", online);
    if (view.phase !== "reading") throw new Error("expected reading");
    expect(view.readerId).toBe("p0");
    expect(view.sheet?.words).toHaveLength(QUESTION_WORDS);
    expect(view.sheet?.answer).toBeNull();

    expect(err(s, { type: "reveal", playerId: "p5" }, online)).toMatch(/turn/);
    s = ok(s, { type: "reveal", playerId: "p1" }, online);
    expect(viewFor(s, "p5", online)).toMatchObject({ revealed: true, sheet: { answer: expect.any(String) } });
    s = ok(s, { type: "next", playerId: "p1" }, online);
    expect(viewFor(s, "p5", online)).toMatchObject({ readerId: "p1", guesserId: "p2" });
  });

  it("accepts one guess from a bot guesser per turn", () => {
    let { s, ids, allBut } = midGame();
    s = writePasses(s, ids);
    expect(err(s, { type: "guess", playerId: "p1", guess: "x" })).toMatch(/bot guesser/);
    s = ok(s, { type: "replaceWithBot", playerId: "p0", targetId: "p1" }, allBut("p1"));
    expect(err(s, { type: "guess", playerId: "p2", guess: "x" })).toMatch(/bot guesser/);
    s = ok(s, { type: "guess", playerId: "p1", guess: "  Apricot " });
    expect(viewFor(s, "p5")).toMatchObject({ guess: "Apricot" });
    expect(err(s, { type: "guess", playerId: "p1", guess: "again" })).toMatch(/Already/);
    s = ok(s, { type: "reveal", playerId: "p0" });
    s = ok(s, { type: "next", playerId: "p0" });
    expect(viewFor(s, "p5")).toMatchObject({ guess: null });
  });

  it("drops bots when the next game starts and frees their names", () => {
    let { s, ids, allBut } = midGame();
    s = writePasses(s, ids);
    s = ok(s, { type: "replaceWithBot", playerId: "p0", targetId: "p4" }, allBut("p4"));
    for (const id of ids) {
      const actor = id === "p4" ? "p0" : id;
      s = ok(s, { type: "reveal", playerId: actor }, allBut("p4"));
      s = ok(s, { type: "next", playerId: actor }, allBut("p4"));
    }
    s = ok(s, { type: "join", player: { id: "p4b", name: "Player 4" } });
    const humans = [...allBut("p4"), "p4b"];
    s = ok(s, { type: "start", playerId: "p0", seating: humans });
    expect(s.players.map((p) => p.id)).toEqual(humans);
    expect(err(s, { type: "start", playerId: "p0", seating: ids })).toMatch(/Game in progress/);
  });
});

describe("filling with bots", () => {
  const bot = (n: number) => ({ id: `b${n}`, name: `Bot ${n}` });
  const bots = Array.from({ length: 6 }, (_, i) => bot(i + 1));

  it("fills the table to the minimum with humans seated together", () => {
    const { state, ids } = lobby(3);
    const seating = ["b1", "b2", ...ids, "b3", "b4", "b5", "b6"];
    const s = ok(state, { type: "start", playerId: "p0", seating, bots });
    expect(s.players).toHaveLength(9);
    expect(s.players.filter((p) => p.bot).map((p) => p.id)).toEqual(bots.map((b) => b.id));
    expect(s.game?.seating).toEqual(seating);
    // Wrapping around the end of the seating still counts as together.
    ok(state, { type: "start", playerId: "p0", seating: ["p1", "p2", "b1", "b2", "b3", "b4", "b5", "b6", "p0"], bots });
  });

  it("rejects the wrong number of bots, split humans and clashing names", () => {
    const { state, ids } = lobby(3);
    expect(err(state, { type: "start", playerId: "p0", seating: [...ids, "b1", "b2", "b3", "b4", "b5"], bots: bots.slice(0, 5) })).toMatch(/up to 9/);
    expect(err(state, { type: "start", playerId: "p0", seating: ["p0", "b1", "p1", "p2", "b2", "b3", "b4", "b5", "b6"], bots })).toMatch(/next to each other/);
    const clash = [{ id: "b1", name: "player 1" }, ...bots.slice(1)];
    expect(err(state, { type: "start", playerId: "p0", seating: [...ids, ...clash.map((b) => b.id)], bots: clash })).toMatch(/unique/);
    expect(err(lobby(9).state, { type: "start", playerId: "p0", seating: [], bots: [bot(1)] })).toMatch(/up to 9/);
  });

  it("removes filler bots when the next game starts", () => {
    const { state, ids } = lobby(3);
    const seating = [...ids, ...bots.map((b) => b.id)];
    let s = ok(state, { type: "start", playerId: "p0", seating, bots });
    for (const id of seating) s = ok(s, { type: "submitAnswer", playerId: id, answer: "a" });
    s = writePasses(s, seating);
    for (const id of seating) {
      const actor = id.startsWith("b") ? "p0" : id;
      s = ok(s, { type: "reveal", playerId: actor });
      s = ok(s, { type: "next", playerId: actor });
    }
    expect(err(s, { type: "start", playerId: "p0", seating: ids })).toMatch(/at least 9/);
    const again = [...bots].reverse().map((b) => ({ ...b, id: `${b.id}x` }));
    s = ok(s, { type: "start", playerId: "p0", seating: [...ids, ...again.map((b) => b.id)], bots: again });
    expect(s.players.filter((p) => p.bot).map((p) => p.id)).toEqual(again.map((b) => b.id));
    expect(s.players.filter((p) => p.bot).map((p) => p.hand)).toEqual(again.map((_, i) => i));
  });
});
