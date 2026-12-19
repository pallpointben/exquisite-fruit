import { describe, expect, it } from "vitest";
import { passSlots, WRITERS } from "@exquisite-fruit/core";
import type { ClientMessage, ServerMessage } from "@exquisite-fruit/protocol";
import { MemoryConnections, MemoryStore } from "./memory.ts";
import { Room, type Random } from "./room.ts";
import type { BotBrain } from "./bots.ts";

const testBrain: BotBrain = {
  answer: async () => "Robot",
  words: async ({ start, count, final }) =>
    Array.from({ length: count }, (_, i) => (start === 0 && i === 0 ? "What" : final && i === count - 1 ? "beep?" : "beep")),
  guess: async (question) => `guess-${question.length}`,
};

async function setup(bots: BotBrain | null = testBrain) {
  const store = new MemoryStore();
  const connections = new MemoryConnections();
  let counter = 0;
  const random: Random = {
    id: () => `id${counter++}`,
    shuffle: (items) => [...items].reverse(),
  };
  const room = new Room({ store, connections, random, bots: bots ?? undefined });
  await room.create();
  const send = (connectionId: string, message: ClientMessage) =>
    room.handleMessage(connectionId, JSON.stringify(message));
  const inbox = (connectionId: string) => connections.inbox.get(connectionId)!;
  const last = (connectionId: string) => inbox(connectionId).at(-1)!;
  const lastState = (connectionId: string) => {
    const msg = inbox(connectionId).findLast((m) => m.type === "state");
    if (msg?.type !== "state") throw new Error(`no state for ${connectionId}`);
    return msg;
  };
  const welcome = (connectionId: string) => {
    const msg = inbox(connectionId).find((m) => m.type === "welcome");
    if (msg?.type !== "welcome") throw new Error(`no welcome for ${connectionId}`);
    return msg;
  };
  return { store, connections, random, room, send, inbox, last, lastState, welcome };
}

async function joinAll(t: Awaited<ReturnType<typeof setup>>, n: number): Promise<string[]> {
  const conns = Array.from({ length: n }, (_, i) => `c${i}`);
  for (const [i, c] of conns.entries()) {
    t.connections.connect(c);
    await t.send(c, { type: "join", name: `Player ${i}` });
  }
  return conns;
}

describe("Room", () => {
  it("can only be created once", async () => {
    const t = await setup();
    expect(await t.room.exists()).toBe(true);
    expect(await t.room.create()).toBe(false);
  });

  it("snapshots state without exposing session tokens", async () => {
    const t = await setup();
    await joinAll(t, 2);
    const { token, playerId } = t.welcome("c1");
    t.connections.connect("c1b");
    await t.send("c1b", { type: "resume", token });
    t.connections.disconnect("c0");

    const snapshot = await t.room.snapshot();
    expect(snapshot?.state?.players).toHaveLength(2);
    expect(snapshot?.sessionsPerPlayer).toEqual({ [t.welcome("c0").playerId]: 1, [playerId]: 1 });
    expect(snapshot?.online).toEqual([playerId]);
    expect(JSON.stringify(snapshot)).not.toContain(token);
  });

  it("knows which session tokens belong to members", async () => {
    const t = await setup();
    await joinAll(t, 3);
    const { token } = t.welcome("c2");
    expect(await t.room.membership(token)).toBe("active");
    expect(await t.room.membership("unknown")).toBe("none");
    await t.send("c2", { type: "leave" });
    expect(await t.room.membership(token)).toBe("none");
  });

  it("does not exist until created", async () => {
    const room = new Room({ store: new MemoryStore(), connections: new MemoryConnections(), random: { id: () => "x", shuffle: (a) => [...a] } });
    expect(await room.exists()).toBe(false);
  });

  it("rejects joining or resuming a room that was never created", async () => {
    const connections = new MemoryConnections();
    const room = new Room({ store: new MemoryStore(), connections, random: { id: () => "x", shuffle: (a) => [...a] } });
    connections.connect("c0");
    await room.handleMessage("c0", JSON.stringify({ type: "join", name: "A" }));
    await room.handleMessage("c0", JSON.stringify({ type: "resume", token: "t" }));
    expect(connections.inbox.get("c0")).toEqual([{ type: "roomNotFound" }, { type: "roomNotFound" }]);
  });

  it("makes the first joiner the host and broadcasts state to everyone", async () => {
    const t = await setup();
    const conns = await joinAll(t, 3);
    const host = t.welcome("c0").playerId;
    for (const c of conns) {
      const state = t.lastState(c);
      expect(state.view).toMatchObject({ phase: "lobby", hostId: host, you: t.welcome(c).playerId });
      expect(state.view.players).toHaveLength(3);
      expect(state.online).toHaveLength(3);
    }
  });

  it("refuses overly long names, including the host's", async () => {
    const t = await setup();
    t.connections.connect("c0");
    await t.send("c0", { type: "join", name: "x".repeat(31) });
    expect(t.last("c0")).toEqual({ type: "error", message: "Names can be at most 30 characters" });
    await t.send("c0", { type: "join", name: "Host" });
    t.connections.connect("c1");
    await t.send("c1", { type: "join", name: "y".repeat(31) });
    expect(t.last("c1")).toEqual({ type: "error", message: "Names can be at most 30 characters" });
  });

  it("rejects malformed messages and actions before joining", async () => {
    const t = await setup();
    t.connections.connect("c0");
    await t.room.handleMessage("c0", "not json");
    expect(t.last("c0")).toEqual({ type: "error", message: "Malformed message" });
    await t.room.handleMessage("c0", JSON.stringify({ type: "submitWords", words: [1] }));
    expect(t.last("c0")).toEqual({ type: "error", message: "Malformed message" });
    await t.send("c0", { type: "start" });
    expect(t.last("c0")).toEqual({ type: "error", message: "Join first" });
  });

  it("sends errors only to the offending connection", async () => {
    const t = await setup();
    await joinAll(t, 2);
    const before = t.inbox("c0").length;
    t.connections.connect("c2");
    await t.send("c2", { type: "join", name: "player 1" });
    expect(t.last("c2")).toEqual({ type: "error", message: "Name already taken" });
    expect(t.inbox("c0")).toHaveLength(before);
  });

  it("resumes a session on a new connection and tracks who is online", async () => {
    const t = await setup();
    await joinAll(t, 3);
    const { token, playerId } = t.welcome("c1");

    t.connections.disconnect("c1");
    await t.room.handleClose();
    expect(t.lastState("c0").online).not.toContain(playerId);

    t.connections.connect("c1b");
    await t.send("c1b", { type: "resume", token });
    expect(t.welcome("c1b")).toEqual({ type: "welcome", playerId, token });
    expect(t.lastState("c1b").view.you).toBe(playerId);
    expect(t.lastState("c0").online).toContain(playerId);
  });

  it("tells clients with an unknown token to join again", async () => {
    const t = await setup();
    await joinAll(t, 1);
    t.connections.connect("cx");
    await t.send("cx", { type: "resume", token: "bogus" });
    expect(t.last("cx")).toEqual({ type: "sessionNotFound" });
    await t.send("cx", { type: "resume", token: "__proto__" });
    expect(t.last("cx")).toEqual({ type: "sessionNotFound" });
  });

  it("forgets the session when a player leaves", async () => {
    const t = await setup();
    await joinAll(t, 3);
    const { token, playerId } = t.welcome("c2");
    await t.send("c2", { type: "leave" });
    expect(t.last("c2")).toEqual({ type: "left" });
    expect(t.lastState("c0").view.players.map((p) => p.id)).not.toContain(playerId);

    await t.send("c2", { type: "start" });
    expect(t.last("c2")).toEqual({ type: "error", message: "Join first" });
    t.connections.connect("c2b");
    await t.send("c2b", { type: "resume", token });
    expect(t.last("c2b")).toEqual({ type: "sessionNotFound" });
  });

  it("plays a full game, surviving a restart, without leaking hidden sheets", async () => {
    const t = await setup();
    const conns = await joinAll(t, 9);
    const answers = new Map(conns.map((c, i) => [c, `Answer number ${i}`]));
    await t.send("c0", { type: "start" });

    const firstState = t.lastState("c0").view;
    if (firstState.phase !== "writing") throw new Error("expected writing");
    const ids = conns.map((c) => t.welcome(c).playerId);
    expect(firstState.seating).toEqual([...ids].reverse());

    for (const c of conns) await t.send(c, { type: "submitAnswer", answer: answers.get(c)! });

    // Each writer's messages may contain only the answer on the sheet they hold.
    const room2 = new Room({ store: t.store, connections: t.connections, random: t.random });
    for (let pass = 1; pass <= WRITERS; pass++) {
      for (const c of conns) {
        const view = t.lastState(c).view;
        if (view.phase !== "writing" || !view.task) throw new Error(`expected task for ${c}`);
        const serialized = JSON.stringify(t.lastState(c));
        const visibleAnswers = [...answers.values()].filter((a) => serialized.includes(a));
        expect(visibleAnswers).toEqual([view.task.answer]);

        const words = Array.from({ length: passSlots(pass).count }, (_, k) => (pass === 1 && k === 0 ? "What" : `w${pass}${k}`));
        // Alternate between Room instances to prove no state lives in memory.
        await (pass % 2 ? t.room : room2).handleMessage(c, JSON.stringify({ type: "submitWords", words }));
      }
    }

    expect(t.lastState("c3").view).toMatchObject({ phase: "ready", firstReaderId: ids[0] });
    await t.send("c3", { type: "startReading" });
    expect(t.last("c3")).toMatchObject({ type: "error", message: expect.stringMatching(/host/) });
    await t.send("c0", { type: "startReading" });

    const currentReader = () => {
      const view = t.lastState("c0").view;
      if (view.phase !== "reading") throw new Error("expected reading");
      return conns.find((c) => t.welcome(c).playerId === view.readerId)!;
    };
    expect(currentReader()).toBe("c0");

    for (let turn = 0; turn < conns.length; turn++) {
      const readerConn = currentReader();
      for (const c of conns) {
        const view = t.lastState(c).view;
        if (view.phase !== "reading") throw new Error("expected reading");
        expect(view.sheet === null).toBe(c !== readerConn);
      }
      await t.send(readerConn, { type: "reveal" });
      await t.send(readerConn, { type: "next" });
    }
    expect(t.lastState("c5").view.phase).toBe("finished");
    expect(await t.room.membership(t.welcome("c5").token)).toBe("finished");

    await t.send("c0", { type: "start" });
    expect(t.lastState("c5").view.phase).toBe("writing");
  });

  it("replaces an offline player with a bot that plays the rest of the game", async () => {
    const t = await setup();
    const conns = await joinAll(t, 9);
    const ids = conns.map((c) => t.welcome(c).playerId);
    await t.send("c0", { type: "start" });
    const botId = ids[4]!;
    const { token } = t.welcome("c4");
    t.connections.disconnect("c4");
    await t.room.handleClose();

    await t.send("c1", { type: "replaceWithBot", playerId: botId });
    expect(t.last("c1")).toMatchObject({ type: "error", message: expect.stringMatching(/host/) });
    await t.send("c0", { type: "replaceWithBot", playerId: botId });
    expect(t.lastState("c0").view.players.find((p) => p.id === botId)?.bot).toBe(true);

    // The replaced player's session is gone.
    t.connections.connect("c4b");
    await t.send("c4b", { type: "resume", token });
    expect(t.last("c4b")).toEqual({ type: "sessionNotFound" });
    t.connections.disconnect("c4b");

    const humans = conns.filter((c) => c !== "c4");
    for (const c of humans) await t.send(c, { type: "submitAnswer", answer: `answer-${c}` });
    await t.room.settled();
    for (let pass = 1; pass <= WRITERS; pass++) {
      expect(t.lastState("c0").view).toMatchObject({ phase: "writing" });
      for (const c of humans) {
        await t.send(c, { type: "submitWords", words: Array.from({ length: passSlots(pass).count }, (_, k) => (pass === 1 && k === 0 ? "What" : "w")) });
      }
      await t.room.settled();
    }
    await t.send("c0", { type: "startReading" });

    let sawBotReader = false;
    let sawGuess = false;
    for (let turn = 0; turn < 9; turn++) {
      await t.room.settled();
      const view = t.lastState("c0").view;
      if (view.phase !== "reading") throw new Error(`expected reading, got ${view.phase}`);
      if (view.guesserId === botId) {
        expect(view.guess).toBe("guess-14");
        sawGuess = true;
      }
      let actor = conns[ids.indexOf(view.readerId)]!;
      if (view.readerId === botId) {
        sawBotReader = true;
        const seen = t.lastState("c7").view;
        expect(seen).toMatchObject({ sheet: { answer: null } });
        if (seen.phase === "reading") expect(seen.sheet?.words).toHaveLength(14);
        actor = "c0";
      }
      await t.send(actor, { type: "reveal" });
      await t.send(actor, { type: "next" });
    }
    expect(sawBotReader && sawGuess).toBe(true);
    expect(t.lastState("c0").view.phase).toBe("finished");
  });

  it("refuses replacements when no bot brain is configured", async () => {
    const t = await setup(null);
    const conns = await joinAll(t, 9);
    await t.send("c0", { type: "start" });
    t.connections.disconnect("c4");
    await t.send("c0", { type: "replaceWithBot", playerId: t.welcome(conns[4]!).playerId });
    expect(t.last("c0")).toMatchObject({ type: "error", message: "Bots are not available" });
  });

  it("fills the table with bots that sit together and play a full game", async () => {
    const t = await setup();
    const conns = await joinAll(t, 3);
    const ids = conns.map((c) => t.welcome(c).playerId);
    await t.send("c1", { type: "start", fillWithBots: true });
    expect(t.last("c1")).toMatchObject({ type: "error", message: expect.stringMatching(/host/) });
    await t.send("c0", { type: "start", fillWithBots: true });

    const view = t.lastState("c0").view;
    if (view.phase !== "writing") throw new Error(`expected writing, got ${view.phase}`);
    expect(view.seating).toHaveLength(9);
    expect(view.players.filter((p) => p.bot).map((p) => p.name).sort()).toEqual(
      ["Bot 1", "Bot 2", "Bot 3", "Bot 4", "Bot 5", "Bot 6"],
    );
    const humanSeats = ids.map((id) => view.seating.indexOf(id)).sort((a, b) => a - b);
    expect(humanSeats).toEqual([0, 1, 2]);

    for (const c of conns) await t.send(c, { type: "submitAnswer", answer: `answer-${c}` });
    await t.room.settled();
    for (let pass = 1; pass <= WRITERS; pass++) {
      for (const c of conns) {
        await t.send(c, { type: "submitWords", words: Array.from({ length: passSlots(pass).count }, (_, k) => (pass === 1 && k === 0 ? "What" : "w")) });
      }
      await t.room.settled();
    }
    await t.send("c0", { type: "startReading" });
    for (let turn = 0; turn < 9; turn++) {
      await t.room.settled();
      const reading = t.lastState("c0").view;
      if (reading.phase !== "reading") throw new Error(`expected reading, got ${reading.phase}`);
      const reader = ids.indexOf(reading.readerId);
      const actor = reader >= 0 ? conns[reader]! : "c0";
      await t.send(actor, { type: "reveal" });
      await t.send(actor, { type: "next" });
    }
    expect(t.lastState("c2").view.phase).toBe("finished");
  });

  it("refuses to fill with bots when no bot brain is configured", async () => {
    const t = await setup(null);
    await joinAll(t, 3);
    await t.send("c0", { type: "start", fillWithBots: true });
    expect(t.last("c0")).toMatchObject({ type: "error", message: "Bots are not available" });
  });
});
