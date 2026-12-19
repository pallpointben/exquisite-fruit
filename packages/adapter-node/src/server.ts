import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import type { ServerMessage } from "@exquisite-fruit/protocol";
import {
  Room,
  cryptoRandom,
  newRoomCode,
  parseRoomCode,
  type Archive,
  type BotBrain,
  type Connections,
  type RoomStore,
} from "@exquisite-fruit/room";

export interface Backend {
  store(code: string): RoomStore;
  archive?(code: string): Archive;
  list(): Promise<{ code: string; createdAt: number }[]>;
}

export interface ServerOptions {
  backend: Backend;
  /** Built frontend to serve; omit to serve the API only. */
  staticDir?: string;
  /** Exposes every room's hidden state; only for local development. */
  adminEnabled?: boolean;
  /** Path the app is served under, e.g. "/exquisite-fruit". Defaults to the site root. */
  basePath?: string;
  /** Plays for players replaced by bots; without it, replacing is disabled. */
  bots?: BotBrain;
  /** Request header holding the client's IP when behind a proxy that sets it (e.g. "fly-client-ip"). */
  clientIpHeader?: string;
  /** Rooms one IP may create per ROOM_WINDOW_MS. */
  roomsPerWindow?: number;
  /** Requests to the other room endpoints one IP may make per minute. */
  lookupsPerMinute?: number;
  /** Messages one WebSocket connection may send per MESSAGE_WINDOW_MS. */
  messagesPerWindow?: number;
}

const ROOM_WINDOW_MS = 10 * 60_000;
const MESSAGE_WINDOW_MS = 10_000;

/** Counts events per key over a sliding window. */
function windowCounter(limit: number, windowMs: number) {
  const events = new Map<string, number[]>();
  function sweep(now: number) {
    for (const [key, times] of events) {
      const recent = times.filter((t) => t > now - windowMs);
      if (recent.length) events.set(key, recent);
      else events.delete(key);
    }
  }
  return {
    full(key: string): boolean {
      sweep(Date.now());
      return (events.get(key)?.length ?? 0) >= limit;
    },
    record(key: string): void {
      events.set(key, [...(events.get(key) ?? []), Date.now()]);
    },
  };
}

const MAX_CREATE_ATTEMPTS = 10;
const MAX_BODY_BYTES = 1024;

/** The `token` string from a small JSON body, or null. */
async function readToken(req: IncomingMessage): Promise<string | null> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY_BYTES) return null;
  }
  try {
    const { token } = JSON.parse(body) as { token?: unknown };
    return typeof token === "string" && token ? token : null;
  } catch {
    return null;
  }
}
const HEARTBEAT_MS = 30_000;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Connections for one room. A room's sockets all live in this process. */
class SocketConnections implements Connections {
  private readonly sockets = new Map<string, { ws: WebSocket; playerId: string | null }>();

  add(connectionId: string, ws: WebSocket): void {
    this.sockets.set(connectionId, { ws, playerId: null });
  }

  remove(connectionId: string): void {
    this.sockets.delete(connectionId);
  }

  send(connectionId: string, message: ServerMessage): void {
    const socket = this.sockets.get(connectionId);
    if (socket?.ws.readyState === WebSocket.OPEN) socket.ws.send(JSON.stringify(message));
  }

  attach(connectionId: string, playerId: string): void {
    const socket = this.sockets.get(connectionId);
    if (socket) socket.playerId = playerId;
  }

  detach(connectionId: string): void {
    const socket = this.sockets.get(connectionId);
    if (socket) socket.playerId = null;
  }

  playerOf(connectionId: string): string | null {
    return this.sockets.get(connectionId)?.playerId ?? null;
  }

  attached(): { connectionId: string; playerId: string }[] {
    return [...this.sockets].flatMap(([connectionId, { ws, playerId }]) =>
      playerId && ws.readyState === WebSocket.OPEN ? [{ connectionId, playerId }] : [],
    );
  }
}

export interface AppServer {
  server: Server;
  /** Closes open sockets, then stops listening. */
  close(): Promise<void>;
}

export function createAppServer({
  backend,
  staticDir,
  adminEnabled = false,
  basePath = "/",
  bots,
  clientIpHeader,
  roomsPerWindow = 20,
  lookupsPerMinute = 120,
  messagesPerWindow = 30,
}: ServerOptions): AppServer {
  const base = basePath.replace(/\/+$/, "");

  const roomsCreated = windowCounter(roomsPerWindow, ROOM_WINDOW_MS);
  const lookups = windowCounter(lookupsPerMinute, 60_000);
  function clientIp(req: IncomingMessage): string {
    const header = clientIpHeader && req.headers[clientIpHeader];
    return (typeof header === "string" && header) || req.socket.remoteAddress || "unknown";
  }
  /** Records a lookup for this client; false once it has made too many recently. */
  function allowLookup(req: IncomingMessage): boolean {
    const ip = clientIp(req);
    if (lookups.full(ip)) return false;
    lookups.record(ip);
    return true;
  }

  /** The path within the app, or null if the request is outside basePath. */
  function appPath(path: string): string | null {
    if (!base) return path;
    return path.startsWith(`${base}/`) ? path.slice(base.length) : null;
  }

  // Room holds no game state, so keeping one per code ever seen costs little.
  const rooms = new Map<string, { room: Room; connections: SocketConnections }>();

  function roomFor(code: string) {
    let entry = rooms.get(code);
    if (!entry) {
      const connections = new SocketConnections();
      const room = new Room({
        store: backend.store(code),
        archive: backend.archive?.(code),
        connections,
        random: cryptoRandom,
        bots,
      });
      entry = { room, connections };
      rooms.set(code, entry);
    }
    return entry;
  }

  async function existingRoom(code: string) {
    if (rooms.has(code) || (await backend.store(code).load())) return roomFor(code);
    return null;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") return text(res, 200, "ok");
    if (base && url.pathname === base) {
      res.writeHead(301, { Location: `${base}/${url.search}` });
      res.end();
      return;
    }

    const path = appPath(url.pathname);
    if (path === null) return text(res, 404, "Not found");

    if (path === "/api/rooms" && req.method === "POST") {
      const ip = clientIp(req);
      if (roomsCreated.full(ip)) return text(res, 429, "Too many new rooms from here. Try again in a few minutes.");
      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
        const code = newRoomCode();
        if (await roomFor(code).room.create()) {
          roomsCreated.record(ip);
          return json(res, 200, { code });
        }
      }
      return text(res, 503, "Could not allocate a room code");
    }

    if (path === "/api/admin/rooms") {
      if (!adminEnabled) return text(res, 404, "Not found");
      const list = await backend.list();
      const snapshots = await Promise.all(
        list.map(async (r) => ({ ...r, snapshot: await roomFor(r.code).room.snapshot() })),
      );
      return json(res, 200, snapshots);
    }

    const membership = path.match(/^\/api\/rooms\/([^/]+)\/membership$/);
    const roomInfo = path.match(/^\/api\/rooms\/([^/]+)(\/ws)?$/);
    if ((membership || roomInfo) && !allowLookup(req)) return text(res, 429, "Too many requests. Try again in a minute.");
    if (membership) {
      if (req.method !== "POST") return text(res, 405, "Method not allowed");
      const code = parseRoomCode(membership[1]!);
      const token = await readToken(req);
      const entry = code && token ? await existingRoom(code) : null;
      return json(res, 200, { membership: entry ? await entry.room.membership(token!) : "none" });
    }

    if (roomInfo) {
      const code = parseRoomCode(roomInfo[1]!);
      if (!code) return text(res, 404, "Room not found");
      if (roomInfo[2]) return text(res, 426, "Expected WebSocket");
      if (req.method !== "GET") return text(res, 405, "Method not allowed");
      const entry = await existingRoom(code);
      return entry ? json(res, 200, { code, hand: await entry.room.nextHand() }) : text(res, 404, "Room not found");
    }

    if (staticDir && (req.method === "GET" || req.method === "HEAD") && !path.startsWith("/api/")) {
      if (await serveFile(staticDir, rootFile(path), req, res)) return;
    }
    text(res, 404, "Not found");
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) text(res, 500, "Internal error");
      else res.end();
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const alive = new WeakSet<WebSocket>();

  server.on("upgrade", (req, socket, head) => {
    const path = appPath(new URL(req.url ?? "/", "http://localhost").pathname);
    const match = path?.match(/^\/api\/rooms\/([^/]+)\/ws$/);
    const code = match && parseRoomCode(match[1]!);
    if (!code) {
      socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
      return;
    }
    if (!allowLookup(req)) {
      socket.end("HTTP/1.1 429 Too Many Requests\r\n\r\n");
      return;
    }
    existingRoom(code).then(
      (entry) =>
        wss.handleUpgrade(req, socket, head, (ws) => {
          if (entry) return accept(ws, entry.room, entry.connections);
          ws.send(JSON.stringify({ type: "roomNotFound" } satisfies ServerMessage));
          ws.close();
        }),
      (error) => {
        console.error(error);
        socket.end("HTTP/1.1 500 Internal Server Error\r\n\r\n");
      },
    );
  });

  function accept(ws: WebSocket, room: Room, connections: SocketConnections): void {
    const connectionId = crypto.randomUUID();
    connections.add(connectionId, ws);
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    const sent: number[] = [];
    ws.on("message", (data, isBinary) => {
      const now = Date.now();
      while (sent.length && sent[0]! <= now - MESSAGE_WINDOW_MS) sent.shift();
      if (sent.length >= messagesPerWindow) {
        connections.send(connectionId, { type: "error", message: "Too many messages. Slow down." });
        return;
      }
      sent.push(now);
      if (isBinary) {
        connections.send(connectionId, { type: "error", message: "Malformed message" });
        return;
      }
      room.handleMessage(connectionId, data.toString()).catch((error) => console.error(error));
    });
    ws.on("close", () => {
      connections.remove(connectionId);
      room.handleClose().catch((error) => console.error(error));
    });
    ws.on("error", (error) => console.error(error));
  }

  // Detects connections that died without a close frame, so presence stays accurate.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);

  return {
    server,
    close: () =>
      new Promise((resolve, reject) => {
        clearInterval(heartbeat);
        for (const ws of wss.clients) ws.terminate();
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

function rootFile(path: string): string {
  return path === "/" ? "/index.html" : path;
}

async function serveFile(root: string, path: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return false;
  }
  const base = resolve(root);
  const file = resolve(join(base, decoded));
  if (!file.startsWith(base + sep)) return false;
  try {
    if (!(await stat(file)).isFile()) return false;
  } catch {
    return false;
  }
  const body = await readFile(file);
  res.writeHead(200, {
    "Content-Type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
    "Content-Length": body.length,
    // Vite fingerprints everything under /assets/.
    "Cache-Control": decoded.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : body);
  return true;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function text(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}
