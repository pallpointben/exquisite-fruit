import { DurableObject } from "cloudflare:workers";
import { Room, type Connections, type Random, type RoomSnapshot, type StoredRoom } from "@exquisite-fruit/room";
import type { ServerMessage } from "@exquisite-fruit/protocol";

// Excludes 0/O and 1/I to avoid misreading codes.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const STORAGE_KEY = "room";
const MAX_CREATE_ATTEMPTS = 10;

function randomIndex(max: number): number {
  // Rejection sampling avoids modulo bias.
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0]! >= limit);
  return buf[0]! % max;
}

const random: Random = {
  id: () => crypto.randomUUID(),
  shuffle: (items) => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  },
};

function newRoomCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)]).join("");
}

interface Attachment {
  connectionId: string;
  playerId: string | null;
}

/** Connections backed by hibernatable WebSockets; attachments survive eviction. */
class SocketConnections implements Connections {
  private readonly ctx: DurableObjectState;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
  }

  private open(): { ws: WebSocket; attachment: Attachment }[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN)
      .map((ws) => ({ ws, attachment: ws.deserializeAttachment() as Attachment }));
  }

  private find(connectionId: string) {
    return this.open().find((s) => s.attachment.connectionId === connectionId);
  }

  send(connectionId: string, message: ServerMessage): void {
    this.find(connectionId)?.ws.send(JSON.stringify(message));
  }

  attach(connectionId: string, playerId: string): void {
    this.find(connectionId)?.ws.serializeAttachment({ connectionId, playerId } satisfies Attachment);
  }

  detach(connectionId: string): void {
    this.find(connectionId)?.ws.serializeAttachment({ connectionId, playerId: null } satisfies Attachment);
  }

  playerOf(connectionId: string): string | null {
    return this.find(connectionId)?.attachment.playerId ?? null;
  }

  attached(): { connectionId: string; playerId: string }[] {
    return this.open().flatMap(({ attachment: { connectionId, playerId } }) =>
      playerId ? [{ connectionId, playerId }] : [],
    );
  }
}

export class RoomObject extends DurableObject<Env> {
  private readonly room: Room;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.room = new Room({
      store: {
        load: async () => (await ctx.storage.get<StoredRoom>(STORAGE_KEY)) ?? null,
        save: (room) => ctx.storage.put(STORAGE_KEY, room),
      },
      connections: new SocketConnections(ctx),
      random,
    });
  }

  /** RPC: claims this room code. Returns false if already taken. */
  create(): Promise<boolean> {
    return this.room.create();
  }

  /** RPC */
  exists(): Promise<boolean> {
    return this.room.exists();
  }

  /** RPC: admin view only. */
  snapshot(): Promise<RoomSnapshot | null> {
    return this.room.snapshot();
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connectionId: crypto.randomUUID(), playerId: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { connectionId } = ws.deserializeAttachment() as Attachment;
    if (typeof message !== "string") {
      ws.send(JSON.stringify({ type: "error", message: "Malformed message" } satisfies ServerMessage));
      return;
    }
    await this.room.handleMessage(connectionId, message);
  }

  override async webSocketClose(): Promise<void> {
    await this.room.handleClose();
  }

  override async webSocketError(): Promise<void> {
    await this.room.handleClose();
  }
}

/** Records every created room code, since Durable Objects cannot be listed. */
export class RegistryObject extends DurableObject<Env> {
  async add(code: string): Promise<void> {
    await this.ctx.storage.put(`room:${code}`, Date.now());
  }

  async list(): Promise<{ code: string; createdAt: number }[]> {
    const entries = await this.ctx.storage.list<number>({ prefix: "room:" });
    return [...entries].map(([key, createdAt]) => ({ code: key.slice("room:".length), createdAt }));
  }
}

function registry(env: Env) {
  return env.REGISTRY.getByName("registry");
}

async function adminRooms(env: Env): Promise<Response> {
  const rooms = await registry(env).list();
  rooms.sort((a, b) => b.createdAt - a.createdAt);
  const snapshots = await Promise.all(
    rooms.map(async (r) => ({ ...r, snapshot: await env.ROOMS.getByName(r.code).snapshot() })),
  );
  return Response.json(snapshots);
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
        const code = newRoomCode();
        if (await env.ROOMS.getByName(code).create()) {
          await registry(env).add(code);
          return Response.json({ code });
        }
      }
      return new Response("Could not allocate a room code", { status: 503 });
    }

    if (url.pathname === "/api/admin/rooms") {
      // Exposes every hidden answer; only enabled for local development.
      if (env.ADMIN_ENABLED !== "true") return new Response("Not found", { status: 404 });
      return adminRooms(env);
    }

    const match = url.pathname.match(/^\/api\/rooms\/([^/]+)(\/ws)?$/);
    if (match) {
      const code = match[1]!.toUpperCase();
      if (!CODE_PATTERN.test(code)) return new Response("Room not found", { status: 404 });
      const room = env.ROOMS.getByName(code);
      if (match[2]) return room.fetch(request);
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      return (await room.exists()) ? Response.json({ code }) : new Response("Room not found", { status: 404 });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
