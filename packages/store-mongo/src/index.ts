import { MongoClient, type Collection, type Db } from "mongodb";
import { writerSeat, type RoomState } from "@exquisite-fruit/core";
import type { Archive, RoomStore, StoredRoom } from "@exquisite-fruit/room";

interface RoomDoc extends StoredRoom {
  _id: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface GameDoc {
  roomCode: string;
  finishedAt: Date;
  /** In seating order, clockwise. */
  players: { id: string; name: string }[];
  sheets: {
    answer: string;
    answeredBy: string;
    words: { word: string; writtenBy: string }[];
  }[];
}

/** Rooms and finished games stored in MongoDB. Rooms are keyed by room code. */
export class MongoRooms {
  private readonly rooms: Collection<RoomDoc>;
  private readonly games: Collection<GameDoc>;

  constructor(db: Db) {
    this.rooms = db.collection<RoomDoc>("rooms");
    this.games = db.collection<GameDoc>("games");
  }

  static async connect(uri: string): Promise<{ client: MongoClient; rooms: MongoRooms }> {
    const client = new MongoClient(uri, { appName: "exquisite-fruit" });
    await client.connect();
    const rooms = new MongoRooms(client.db());
    await rooms.createIndexes();
    return { client, rooms };
  }

  async createIndexes(): Promise<void> {
    await this.rooms.createIndex({ createdAt: -1 });
    await this.games.createIndex({ "players.id": 1, finishedAt: -1 });
    await this.games.createIndex({ finishedAt: -1 });
  }

  store(code: string): RoomStore {
    return {
      load: async () => {
        const doc = await this.rooms.findOne({ _id: code });
        return doc && { state: doc.state, sessions: doc.sessions };
      },
      save: async ({ state, sessions }) => {
        const now = new Date();
        await this.rooms.updateOne(
          { _id: code },
          { $set: { state, sessions, updatedAt: now }, $setOnInsert: { createdAt: now } },
          { upsert: true },
        );
      },
    };
  }

  archive(code: string): Archive {
    return { gameFinished: async (state) => void (await this.games.insertOne(toGameDoc(code, state))) };
  }

  async list(): Promise<{ code: string; createdAt: number }[]> {
    const docs = await this.rooms
      .find({}, { projection: { createdAt: 1 } })
      .sort({ createdAt: -1 })
      .toArray();
    return docs.map((d) => ({ code: d._id, createdAt: d.createdAt.getTime() }));
  }
}

export function toGameDoc(roomCode: string, state: RoomState): GameDoc {
  const game = state.game!;
  const names = new Map(state.players.map((p) => [p.id, p.name]));
  return {
    roomCode,
    finishedAt: new Date(),
    players: game.seating.map((id) => ({ id, name: names.get(id) ?? "" })),
    sheets: game.sheets.map((sheet, i) => ({
      answer: sheet.answer ?? "",
      answeredBy: game.seating[i]!,
      words: sheet.words.map((word, cell) => ({ word, writtenBy: game.seating[writerSeat(game, i, cell)]! })),
    })),
  };
}
