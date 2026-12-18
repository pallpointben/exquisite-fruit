import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createRoom, type RoomState } from "@exquisite-fruit/core";
import { MongoRooms } from "./index.ts";

let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;
let rooms: MongoRooms;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = await MongoClient.connect(server.getUri());
}, 120_000);

afterAll(async () => {
  await client?.close();
  await server?.stop();
});

beforeEach(async () => {
  db = client.db(`test-${crypto.randomUUID()}`);
  rooms = new MongoRooms(db);
  await rooms.createIndexes();
});

function finishedState(): RoomState {
  const ids = Array.from({ length: 9 }, (_, i) => `p${i}`);
  return {
    hostId: "p0",
    players: ids.map((id) => ({ id, name: id.toUpperCase() })),
    game: {
      phase: "finished",
      seating: ids,
      sheets: ids.map((id) => ({ answer: `answer-${id}`, words: Array.from({ length: 14 }, (_, c) => `w${c}`) })),
      pass: 7,
      firstReaderSeat: 0,
      readerTurn: 9,
      revealed: false,
      guess: null,
    },
  };
}

describe("MongoRooms", () => {
  it("returns null for a room that was never saved", async () => {
    expect(await rooms.store("ABCDE").load()).toBeNull();
  });

  it("round-trips room state and sessions", async () => {
    const store = rooms.store("ABCDE");
    await store.save({ state: null, sessions: {} });
    expect(await store.load()).toEqual({ state: null, sessions: {} });

    const state = createRoom({ id: "p1", name: "Ann" });
    await store.save({ state, sessions: { "token-1": "p1" } });
    expect(await store.load()).toEqual({ state, sessions: { "token-1": "p1" } });
    expect(await rooms.store("OTHER").load()).toBeNull();
  });

  it("keeps the creation time across saves and lists newest first", async () => {
    await rooms.store("AAAAA").save({ state: null, sessions: {} });
    await new Promise((r) => setTimeout(r, 5));
    await rooms.store("BBBBB").save({ state: null, sessions: {} });
    const [before] = await db.collection("rooms").find({ _id: "AAAAA" as never }).toArray();
    await rooms.store("AAAAA").save({ state: createRoom({ id: "p1", name: "Ann" }), sessions: {} });
    const [after] = await db.collection("rooms").find({ _id: "AAAAA" as never }).toArray();

    expect(after!.createdAt).toEqual(before!.createdAt);
    expect(after!.updatedAt.getTime()).toBeGreaterThanOrEqual(before!.updatedAt.getTime());
    expect((await rooms.list()).map((r) => r.code)).toEqual(["BBBBB", "AAAAA"]);
  });

  it("archives a finished game with who wrote each word", async () => {
    await rooms.archive("ABCDE").gameFinished(finishedState());
    const games = await db.collection("games").find().toArray();
    expect(games).toHaveLength(1);
    const game = games[0]!;
    expect(game.roomCode).toBe("ABCDE");
    expect(game.players[0]).toEqual({ id: "p0", name: "P0" });
    // Sheet 0 starts with p0; pass 1 (cells 0-2) is p1, pass 2 (cells 3-4) is p2, pass 7 (cell 13) is p7.
    expect(game.sheets[0].answeredBy).toBe("p0");
    expect(game.sheets[0].words.slice(0, 5).map((w: { writtenBy: string }) => w.writtenBy)).toEqual([
      "p1",
      "p1",
      "p1",
      "p2",
      "p2",
    ]);
    expect(game.sheets[0].words[13].writtenBy).toBe("p7");
    expect(game.sheets[8].words[0].writtenBy).toBe("p0");
  });
});
