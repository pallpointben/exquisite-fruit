import { randomUUID } from "node:crypto";
import type { ServerMessage } from "@exquisite-fruit/protocol";
import { MemoryStore, Room, type Connections } from "@exquisite-fruit/room";
import type { BotSocket } from "./bot.ts";

/** Runs a Room in this process, delivering messages asynchronously like a network would. */
export async function inProcess(): Promise<() => Promise<BotSocket>> {
  const handlers = new Map<string, (message: ServerMessage) => void>();
  const players = new Map<string, string | null>();

  const connections: Connections = {
    send: (id, message) => {
      const handler = handlers.get(id);
      if (handler) setImmediate(() => handler(message));
    },
    attach: (id, playerId) => void players.set(id, playerId),
    detach: (id) => void players.set(id, null),
    playerOf: (id) => players.get(id) ?? null,
    attached: () =>
      [...players]
        .filter((entry): entry is [string, string] => entry[1] !== null && handlers.has(entry[0]))
        .map(([connectionId, playerId]) => ({ connectionId, playerId })),
  };
  const room = new Room({
    store: new MemoryStore(),
    connections,
    random: {
      id: randomUUID,
      shuffle: (items) => [...items].sort(() => Math.random() - 0.5),
    },
  });

  await room.create();

  return async () => {
    const id = randomUUID();
    players.set(id, null);
    return {
      send: (message) => void room.handleMessage(id, JSON.stringify(message)),
      onMessage: (handler) => void handlers.set(id, handler),
      close: () => {
        handlers.delete(id);
        players.delete(id);
        void room.handleClose();
      },
    };
  };
}

/** Resolves an API path against a server URL, which may include a base path. */
function apiUrl(baseUrl: string, path: string): URL {
  return new URL(`api${path}`, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
}

async function createRoom(baseUrl: string): Promise<string> {
  const response = await fetch(apiUrl(baseUrl, "/rooms"), { method: "POST" });
  if (!response.ok) throw new Error(`Creating room failed: ${response.status}`);
  return ((await response.json()) as { code: string }).code;
}

/** Connects to a running server: creates a room unless given one, then opens one WebSocket per bot. */
export async function overNetwork(
  baseUrl: string,
  existingCode?: string,
): Promise<{ code: string; connect: () => Promise<BotSocket> }> {
  const code = existingCode ?? (await createRoom(baseUrl));
  const wsUrl = apiUrl(baseUrl, `/rooms/${code}/ws`);
  wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";

  const connect = () =>
    new Promise<BotSocket>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.addEventListener("error", () => reject(new Error(`WebSocket error connecting to ${wsUrl}`)));
      ws.addEventListener("open", () =>
        resolve({
          send: (message) => ws.send(JSON.stringify(message)),
          onMessage: (handler) =>
            ws.addEventListener("message", (event) => handler(JSON.parse(String(event.data)))),
          close: () => ws.close(),
        }),
      );
    });
  return { code, connect };
}
