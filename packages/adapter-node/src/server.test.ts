import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { RoomState } from "@exquisite-fruit/core";
import type { ServerMessage } from "@exquisite-fruit/protocol";
import { MemoryStore } from "@exquisite-fruit/room";
import { Bot, type BotSocket } from "@exquisite-fruit/simulate/bot";
import { overNetwork } from "@exquisite-fruit/simulate/transports";
import { createAppServer, type AppServer, type Backend, type ServerOptions } from "./server.ts";

class MemoryBackend implements Backend {
  readonly stores = new Map<string, MemoryStore>();
  readonly archived: { code: string; state: RoomState }[] = [];

  store(code: string) {
    let store = this.stores.get(code);
    if (!store) this.stores.set(code, (store = new MemoryStore()));
    return store;
  }

  archive(code: string) {
    return { gameFinished: async (state: RoomState) => void this.archived.push({ code, state }) };
  }

  async list() {
    const codes = [];
    for (const [code, store] of this.stores) if (await store.load()) codes.push({ code, createdAt: 0 });
    return codes;
  }
}

let backend: MemoryBackend;
let app: AppServer;
let base: string;
let staticDir: string;

async function start(options: Partial<ServerOptions> = {}) {
  app = createAppServer({ backend, staticDir, ...options });
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}

beforeEach(async () => {
  backend = new MemoryBackend();
  staticDir = await mkdtemp(join(tmpdir(), "ef-static-"));
  await mkdir(join(staticDir, "assets"));
  await writeFile(join(staticDir, "index.html"), "<p>home</p>");
  await writeFile(join(staticDir, "assets", "app.js"), "console.log(1)");
});

afterEach(async () => {
  await app?.close();
  await rm(staticDir, { recursive: true, force: true });
});

function firstMessage(url: string): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("error", () => reject(new Error("WebSocket error")));
    ws.addEventListener("message", (event) => {
      resolve(JSON.parse(String(event.data)));
      ws.close();
    });
    ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "resume", token: "nope" })));
  });
}

describe("HTTP", () => {
  beforeEach(() => start());

  it("creates rooms and reports whether a code exists", async () => {
    const created = await fetch(`${base}/api/rooms`, { method: "POST" });
    const { code } = (await created.json()) as { code: string };
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);

    expect(await (await fetch(`${base}/api/rooms/${code.toLowerCase()}`)).json()).toEqual({ code, hand: 0 });
    expect((await fetch(`${base}/api/rooms/ZZZZZ`)).status).toBe(404);
    expect((await fetch(`${base}/api/rooms/not-a-code`)).status).toBe(404);
    // Looking up unknown codes must not create rooms.
    expect(await backend.list()).toEqual([{ code, createdAt: 0 }]);
  });

  it("serves the built frontend without exposing other files", async () => {
    expect(await (await fetch(`${base}/`)).text()).toBe("<p>home</p>");
    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.headers.get("content-type")).toContain("text/javascript");
    expect(asset.headers.get("cache-control")).toContain("immutable");
    expect((await fetch(`${base}/ABCDE`)).status).toBe(404);
    expect((await fetch(`${base}/%2e%2e/%2e%2e/etc/passwd`)).status).toBe(404);
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
  });

  it("ignores the root directory without a base path", async () => {
    expect(await (await fetch(`${base}/`)).text()).toBe("<p>home</p>");
  });

  it("reports whether a session token belongs to a member of a room", async () => {
    const state: RoomState = { hostId: "p0", players: [{ id: "p0", name: "Ann" }], game: null };
    await backend.store("ABCDE").save({ state, sessions: { tok: "p0" } });
    const check = async (code: string, body: string) =>
      ((await (await fetch(`${base}/api/rooms/${code}/membership`, { method: "POST", body })).json()) as {
        membership: string;
      }).membership;

    expect(await check("ABCDE", JSON.stringify({ token: "tok" }))).toBe("active");
    expect(await check("ABCDE", JSON.stringify({ token: "other" }))).toBe("none");
    expect(await check("ZZZZZ", JSON.stringify({ token: "tok" }))).toBe("none");
    expect(await check("ABCDE", "not json")).toBe("none");
    expect((await fetch(`${base}/api/rooms/ABCDE/membership`)).status).toBe(405);
    expect(await backend.list()).toEqual([{ code: "ABCDE", createdAt: 0 }]);
  });

  it("limits how many rooms one client can create", async () => {
    await app.close();
    await start({ roomsPerWindow: 2, clientIpHeader: "fly-client-ip" });
    const create = (ip: string) => fetch(`${base}/api/rooms`, { method: "POST", headers: { "fly-client-ip": ip } });
    expect((await create("1.1.1.1")).status).toBe(200);
    expect((await create("1.1.1.1")).status).toBe(200);
    expect((await create("1.1.1.1")).status).toBe(429);
    expect((await create("2.2.2.2")).status).toBe(200);
  });

  it("only counts rooms that were actually created", async () => {
    await app.close();
    await start({ roomsPerWindow: 1, clientIpHeader: "fly-client-ip" });
    const create = () => fetch(`${base}/api/rooms`, { method: "POST", headers: { "fly-client-ip": "1.1.1.1" } });
    // Every code is taken, so creation fails without using up this client's allowance.
    const taken = new MemoryStore();
    await taken.save({ state: null, sessions: {} });
    const store = backend.store.bind(backend);
    backend.store = () => taken;
    expect((await create()).status).toBe(503);
    backend.store = store;
    expect((await create()).status).toBe(200);
  });

  it("limits how often one client can look rooms up", async () => {
    await app.close();
    await start({ lookupsPerMinute: 2, clientIpHeader: "fly-client-ip" });
    const lookup = (ip: string) => fetch(`${base}/api/rooms/ZZZZZ`, { headers: { "fly-client-ip": ip } });
    expect((await lookup("1.1.1.1")).status).toBe(404);
    expect((await lookup("1.1.1.1")).status).toBe(404);
    expect((await lookup("1.1.1.1")).status).toBe(429);
    expect((await lookup("2.2.2.2")).status).toBe(404);
  });

  it("hides the admin API unless enabled", async () => {
    expect((await fetch(`${base}/api/admin/rooms`)).status).toBe(404);
  });
});

describe("WebSocket", () => {
  it("tells clients of unknown rooms that the room was not found", async () => {
    await start();
    expect(await firstMessage(`${base.replace("http", "ws")}/api/rooms/ZZZZZ/ws`)).toEqual({ type: "roomNotFound" });
  });

  it("limits how many messages one connection can send", async () => {
    await start({ messagesPerWindow: 3 });
    const { code } = (await (await fetch(`${base}/api/rooms`, { method: "POST" })).json()) as { code: string };
    const replies = await new Promise<ServerMessage[]>((resolve, reject) => {
      const ws = new WebSocket(`${base.replace("http", "ws")}/api/rooms/${code}/ws`);
      const got: ServerMessage[] = [];
      ws.addEventListener("error", () => reject(new Error("WebSocket error")));
      ws.addEventListener("open", () => {
        for (let i = 0; i < 4; i++) ws.send("not json");
      });
      ws.addEventListener("message", (event) => {
        got.push(JSON.parse(String(event.data)));
        if (got.length === 4) {
          ws.close();
          resolve(got);
        }
      });
    });
    expect(replies.filter((m) => m.type === "error" && m.message === "Too many messages. Slow down.")).toHaveLength(1);
  });

  it("plays a full game, archives it once, and shows it in the admin API", async () => {
    await start({ adminEnabled: true });
    const { code, connect } = await overNetwork(base);
    const sockets: BotSocket[] = [];
    const connectTracked = async () => {
      const socket = await connect();
      sockets.push(socket);
      return socket;
    };

    const host = new Bot("Bot 1", await connectTracked(), 9);
    host.join();
    await host.welcomed;
    const bots = [host];
    for (let i = 2; i <= 9; i++) bots.push(new Bot(`Bot ${i}`, await connectTracked(), null));
    for (const bot of bots.slice(1)) bot.join();
    await Promise.all(bots.map((b) => b.done));

    expect(host.revealed.size).toBe(9);
    expect(backend.archived).toHaveLength(1);
    expect(backend.archived[0]!.code).toBe(code);

    const admin = (await (await fetch(`${base}/api/admin/rooms`)).json()) as {
      code: string;
      snapshot: { state: RoomState; online: string[] };
    }[];
    expect(admin).toHaveLength(1);
    expect(admin[0]!.snapshot.state.game?.phase).toBe("finished");
    expect(admin[0]!.snapshot.online).toHaveLength(9);
    for (const socket of sockets) socket.close();
  }, 30_000);
});

describe("under a base path", () => {
  const path = "/exquisite-fruit";

  it("serves the app only under the path", async () => {
    await start({ basePath: path });
    expect(await (await fetch(`${base}${path}/`)).text()).toBe("<p>home</p>");
    expect((await fetch(`${base}${path}/assets/app.js`)).status).toBe(200);
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/assets/app.js`)).status).toBe(404);
    expect((await fetch(`${base}/api/rooms`, { method: "POST" })).status).toBe(404);
    expect((await fetch(`${base}${path}-other/`)).status).toBe(404);
    expect((await fetch(`${base}/healthz`)).status).toBe(200);

    const redirect = await fetch(`${base}${path}?room=ABCDE`, { redirect: "manual" });
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get("location")).toBe(`${path}/?room=ABCDE`);
  });

  it("plays a full game through the prefixed API", async () => {
    await start({ basePath: `${path}/` });
    const { code, connect } = await overNetwork(`${base}${path}`);
    expect((await fetch(`${base}${path}/api/rooms/${code}`)).status).toBe(200);
    const sockets: BotSocket[] = [];
    const host = new Bot("Bot 1", await connect().then((s) => (sockets.push(s), s)), 9);
    host.join();
    await host.welcomed;
    const bots = [host];
    for (let i = 2; i <= 9; i++) bots.push(new Bot(`Bot ${i}`, await connect().then((s) => (sockets.push(s), s)), null));
    for (const bot of bots.slice(1)) bot.join();
    await Promise.all(bots.map((b) => b.done));
    expect(backend.archived).toHaveLength(1);
    for (const socket of sockets) socket.close();
  }, 30_000);

  it("rejects WebSockets outside the path", async () => {
    await start({ basePath: path });
    const { code } = (await (await fetch(`${base}${path}/api/rooms`, { method: "POST" })).json()) as { code: string };
    const error = await new Promise((resolve) => {
      const ws = new WebSocket(`${base.replace("http", "ws")}/api/rooms/${code}/ws`);
      ws.addEventListener("error", () => resolve("error"));
      ws.addEventListener("open", () => resolve("open"));
    });
    expect(error).toBe("error");
  });
});
