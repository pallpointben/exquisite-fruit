import { apply, createRoom, MAX_NAME_LENGTH, MIN_PLAYERS, nextHand, viewFor, type Action, type Player, type RoomState } from "@exquisite-fruit/core";
import { parseClientMessage, type ClientMessage, type ServerMessage } from "@exquisite-fruit/protocol";
import { nextBotMove, type BotBrain } from "./bots.ts";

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
  /** Plays for players the host replaced with bots. Without it, players cannot be replaced. */
  bots?: BotBrain;
}

/**
 * Handles client messages for one room. Holds no game state between calls:
 * every message loads from the store, applies, saves, then broadcasts.
 */
export class Room {
  private queue: Promise<void> = Promise.resolve();
  private readonly deps: RoomDeps;
  /** Keys of bot moves being worked on, so each is only requested once. */
  private readonly botMoves = new Set<string>();
  private readonly pendingBotMoves = new Set<Promise<void>>();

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

  /** Whether `token` belongs to a player in this room, and if so whether their game is over. */
  membership(token: string): Promise<"active" | "finished" | "none"> {
    let result: "active" | "finished" | "none" = "none";
    return this.serialize(async () => {
      const room = await this.deps.store.load();
      if (!room?.state || !Object.hasOwn(room.sessions, token)) return;
      result = room.state.game?.phase === "finished" ? "finished" : "active";
    }).then(() => result);
  }

  /** The handwriting the next person to join will get. */
  nextHand(): Promise<number> {
    let hand = 0;
    return this.serialize(async () => {
      hand = nextHand((await this.deps.store.load())?.state?.players ?? []);
    }).then(() => hand);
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

  /** Resolves once no bot moves are in progress. For tests. */
  async settled(): Promise<void> {
    while (this.pendingBotMoves.size > 0) await Promise.allSettled([...this.pendingBotMoves]);
    await this.queue;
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
    const wantsBots = message.type === "replaceWithBot" || (message.type === "start" && message.fillWithBots);
    if (wantsBots && !this.deps.bots) {
      connections.send(connectionId, { type: "error", message: "Bots are not available" });
      return;
    }
    const action = this.toAction(message, playerId, room.state);
    const result = apply(room.state, action, this.online());
    if (!result.ok) {
      connections.send(connectionId, { type: "error", message: result.error });
      return;
    }
    const previous = room.state;
    room.state = result.state;

    // A player who leaves, or is replaced by a bot, loses their seat for good.
    const removed = message.type === "leave" ? playerId : message.type === "replaceWithBot" ? message.playerId : null;
    if (removed) {
      for (const [token, id] of Object.entries(room.sessions)) {
        if (id === removed) delete room.sessions[token];
      }
    }
    await this.deps.store.save(room);
    if (removed) {
      for (const c of connections.attached()) {
        if (c.playerId !== removed) continue;
        connections.detach(c.connectionId);
        connections.send(c.connectionId, { type: "left" });
      }
    }
    await this.afterChange(previous, result.state);
  }

  private async afterChange(previous: RoomState | null, state: RoomState): Promise<void> {
    this.broadcast(state);
    if (previous?.game?.phase !== "finished" && state.game?.phase === "finished") {
      // Archiving is best effort; a failure must not affect the game.
      await this.deps.archive?.gameFinished(state).catch((error) => console.error("Archive failed", error));
    }
    this.driveBots(state);
  }

  /** Starts any moves bots owe. Each result is applied later, like a message from that bot. */
  private driveBots(state: RoomState): void {
    const brain = this.deps.bots;
    if (!brain) return;
    for (const player of state.players) {
      if (!player.bot) continue;
      const move = nextBotMove(state, player.id);
      if (!move || this.botMoves.has(move.key)) continue;
      this.botMoves.add(move.key);
      const pending: Promise<void> = move
        .run(brain)
        .then((action) => this.serialize(() => this.applyBotAction(action)))
        .catch((error) => console.error("Bot move failed", error))
        .finally(() => {
          this.botMoves.delete(move.key);
          this.pendingBotMoves.delete(pending);
        });
      this.pendingBotMoves.add(pending);
    }
  }

  private async applyBotAction(action: Action): Promise<void> {
    const room = await this.deps.store.load();
    if (!room?.state) return;
    const result = apply(room.state, action, this.online());
    // The game may have moved on while the bot was thinking.
    if (!result.ok) return;
    const previous = room.state;
    room.state = result.state;
    await this.deps.store.save(room);
    await this.afterChange(previous, result.state);
  }

  private online(): string[] {
    return [...new Set(this.deps.connections.attached().map((c) => c.playerId))];
  }

  private toAction(
    message: Exclude<ClientMessage, { type: "join" | "resume" }>,
    playerId: string,
    state: RoomState,
  ): Action {
    switch (message.type) {
      case "start": {
        const { random } = this.deps;
        const humans = random.shuffle(state.players.filter((p) => !p.bot).map((p) => p.id));
        const bots = message.fillWithBots ? fillerBots(state, MIN_PLAYERS - humans.length, random) : [];
        // Humans sit together; the bots take the remaining seats.
        return { type: "start", playerId, seating: [...humans, ...bots.map((b) => b.id)], bots };
      }
      case "replaceWithBot":
        return { type: "replaceWithBot", playerId, targetId: message.playerId };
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
      const error = !name.trim()
        ? "Name is required"
        : name.trim().length > MAX_NAME_LENGTH
          ? `Names can be at most ${MAX_NAME_LENGTH} characters`
          : null;
      if (error) {
        connections.send(connectionId, { type: "error", message: error });
        return;
      }
      state = createRoom({ id: player.id, name: name.trim() });
    }
    const token = random.id();
    await this.deps.store.save({ state, sessions: { ...room.sessions, [token]: player.id } });
    connections.attach(connectionId, player.id);
    connections.send(connectionId, { type: "welcome", playerId: player.id, token });
    await this.afterChange(room.state, state);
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
    // Bot moves are not persisted, so a restarted server resumes them here.
    this.driveBots(room.state);
  }

  private broadcast(state: RoomState): void {
    const { connections } = this.deps;
    const online = this.online();
    for (const { connectionId, playerId } of connections.attached()) {
      connections.send(connectionId, { type: "state", view: viewFor(state, playerId, online), online });
    }
  }
}

/** Bots named "Bot 1", "Bot 2", … skipping names people already use. */
function fillerBots(state: RoomState, count: number, random: Random): Player[] {
  const taken = new Set(state.players.filter((p) => !p.bot).map((p) => p.name.toLowerCase()));
  const bots: Player[] = [];
  for (let n = 1; bots.length < count; n++) {
    const name = `Bot ${n}`;
    if (!taken.has(name.toLowerCase())) bots.push({ id: random.id(), name, bot: true });
  }
  return random.shuffle(bots);
}
