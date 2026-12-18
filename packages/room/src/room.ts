import { apply, createRoom, viewFor, type Action, type RoomState } from "@exquisite-fruit/core";
import { parseClientMessage, type ClientMessage, type ServerMessage } from "@exquisite-fruit/protocol";

export interface StoredRoom {
  /** null after the room is created but before anyone has joined. */
  state: RoomState | null;
  /** Session token → player id. */
  sessions: Record<string, string>;
}

/** Full room state for debugging. Session tokens are omitted. */
export interface RoomSnapshot {
  state: RoomState | null;
  sessionsPerPlayer: Record<string, number>;
  online: string[];
}

export interface RoomStore {
  load(): Promise<StoredRoom | null>;
  save(room: StoredRoom): Promise<void>;
}

/**
 * Open client connections for one room. Implementations must persist the
 * connection → player association across room eviction (e.g. socket attachments).
 */
export interface Connections {
  send(connectionId: string, message: ServerMessage): void;
  attach(connectionId: string, playerId: string): void;
  detach(connectionId: string): void;
  playerOf(connectionId: string): string | null;
  /** Currently open connections that have joined or resumed as a player. */
  attached(): { connectionId: string; playerId: string }[];
}

export interface Random {
  /** Unguessable id; used for session tokens. */
  id(): string;
  shuffle<T>(items: readonly T[]): T[];
}

/** Long-term record of finished games. */
export interface Archive {
  gameFinished(state: RoomState): Promise<void>;
}

export interface RoomDeps {
  store: RoomStore;
  connections: Connections;
  random: Random;
  archive?: Archive;
}

/**
 * Handles client messages for one room. Holds no game state between calls:
 * every message loads from the store, applies, saves, then broadcasts.
 */
export class Room {
  private queue: Promise<void> = Promise.resolve();
  private readonly deps: RoomDeps;

  constructor(deps: RoomDeps) {
    this.deps = deps;
  }

  /** Claims this room. Returns false if it already exists. */
  create(): Promise<boolean> {
    let created = false;
    return this.serialize(async () => {
      if (await this.deps.store.load()) return;
      await this.deps.store.save({ state: null, sessions: {} });
      created = true;
    }).then(() => created);
  }

  exists(): Promise<boolean> {
    let found = false;
    return this.serialize(async () => {
      found = (await this.deps.store.load()) !== null;
    }).then(() => found);
  }

  snapshot(): Promise<RoomSnapshot | null> {
    let snapshot: RoomSnapshot | null = null;
    return this.serialize(async () => {
      const room = await this.deps.store.load();
      if (!room) return;
      const sessionsPerPlayer: Record<string, number> = {};
      for (const playerId of Object.values(room.sessions)) {
        sessionsPerPlayer[playerId] = (sessionsPerPlayer[playerId] ?? 0) + 1;
      }
      const online = [...new Set(this.deps.connections.attached().map((c) => c.playerId))];
      snapshot = { state: room.state, sessionsPerPlayer, online };
    }).then(() => snapshot);
  }

  handleMessage(connectionId: string, raw: string): Promise<void> {
    return this.serialize(() => this.process(connectionId, raw));
  }

  /** Call after a connection has closed, so others see the updated online list. */
  handleClose(): Promise<void> {
    return this.serialize(async () => {
      const room = await this.deps.store.load();
      if (room?.state) this.broadcast(room.state);
    });
  }

  private serialize(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => {});
    return run;
  }

  private async process(connectionId: string, raw: string): Promise<void> {
    const { connections } = this.deps;
    const message = parseClientMessage(raw);
    if (!message) {
      connections.send(connectionId, { type: "error", message: "Malformed message" });
      return;
    }
    const room = await this.deps.store.load();

    if (message.type === "join") return this.join(connectionId, message.name, room);
    if (message.type === "resume") return this.resume(connectionId, message.token, room);

    const playerId = connections.playerOf(connectionId);
    if (!room?.state || !playerId) {
      connections.send(connectionId, { type: "error", message: "Join first" });
      return;
    }
    const action = this.toAction(message, playerId, room.state);
    const result = apply(room.state, action);
    if (!result.ok) {
      connections.send(connectionId, { type: "error", message: result.error });
      return;
    }
    const finished = room.state.game?.phase !== "finished" && result.state.game?.phase === "finished";
    room.state = result.state;

    if (message.type === "leave") {
      for (const [token, id] of Object.entries(room.sessions)) {
        if (id === playerId) delete room.sessions[token];
      }
      await this.deps.store.save(room);
      for (const c of connections.attached()) {
        if (c.playerId !== playerId) continue;
        connections.detach(c.connectionId);
        connections.send(c.connectionId, { type: "left" });
      }
    } else {
      await this.deps.store.save(room);
    }
    this.broadcast(result.state);
    if (finished) {
      // Archiving is best effort; a failure must not affect the game.
      await this.deps.archive?.gameFinished(result.state).catch((error) => console.error("Archive failed", error));
    }
  }

  private toAction(
    message: Exclude<ClientMessage, { type: "join" | "resume" }>,
    playerId: string,
    state: RoomState,
  ): Action {
    switch (message.type) {
      case "start":
        return {
          type: "start",
          playerId,
          seating: this.deps.random.shuffle(state.players.map((p) => p.id)),
        };
      case "submitAnswer":
        return { type: "submitAnswer", playerId, answer: message.answer };
      case "submitWords":
        return { type: "submitWords", playerId, words: message.words };
      default:
        return { type: message.type, playerId };
    }
  }

  private async join(connectionId: string, name: string, room: StoredRoom | null): Promise<void> {
    const { connections, random } = this.deps;
    if (connections.playerOf(connectionId)) {
      connections.send(connectionId, { type: "error", message: "Already joined" });
      return;
    }
    if (!room) {
      connections.send(connectionId, { type: "roomNotFound" });
      return;
    }
    const player = { id: random.id(), name };
    let state: RoomState;
    if (room.state) {
      const result = apply(room.state, { type: "join", player });
      if (!result.ok) {
        connections.send(connectionId, { type: "error", message: result.error });
        return;
      }
      state = result.state;
    } else {
      if (!name.trim()) {
        connections.send(connectionId, { type: "error", message: "Name is required" });
        return;
      }
      state = createRoom({ id: player.id, name: name.trim() });
    }
    const token = random.id();
    await this.deps.store.save({ state, sessions: { ...room.sessions, [token]: player.id } });
    connections.attach(connectionId, player.id);
    connections.send(connectionId, { type: "welcome", playerId: player.id, token });
    this.broadcast(state);
  }

  private async resume(connectionId: string, token: string, room: StoredRoom | null): Promise<void> {
    const { connections } = this.deps;
    if (!room) {
      connections.send(connectionId, { type: "roomNotFound" });
      return;
    }
    const playerId = Object.hasOwn(room.sessions, token) ? room.sessions[token] : undefined;
    if (!room.state || !playerId) {
      connections.send(connectionId, { type: "sessionNotFound" });
      return;
    }
    connections.attach(connectionId, playerId);
    connections.send(connectionId, { type: "welcome", playerId, token });
    this.broadcast(room.state);
  }

  private broadcast(state: RoomState): void {
    const { connections } = this.deps;
    const attached = connections.attached();
    const online = [...new Set(attached.map((c) => c.playerId))];
    for (const { connectionId, playerId } of attached) {
      connections.send(connectionId, { type: "state", view: viewFor(state, playerId), online });
    }
  }
}
