import { parseArgs } from "node:util";
import { MIN_PLAYERS } from "@exquisite-fruit/core";
import { Bot, type BotSocket } from "./bot.ts";
import { inProcess, overNetwork } from "./transports.ts";

const { values } = parseArgs({
  options: {
    players: { type: "string", default: String(MIN_PLAYERS) },
    url: { type: "string" },
    /** Join an existing room (with --url) as non-host bots, e.g. alongside a human host. */
    room: { type: "string" },
    timeout: { type: "string", default: "30" },
  },
});

const count = Number(values.players);
let connect: () => Promise<BotSocket>;
if (values.url) {
  const network = await overNetwork(values.url, values.room);
  console.log(`Room ${network.code} on ${values.url}`);
  connect = network.connect;
} else {
  connect = await inProcess();
}

const timeout = setTimeout(() => {
  console.error(`Timed out after ${values.timeout}s`);
  process.exit(1);
}, Number(values.timeout) * 1000);

// Unless joining an existing room, the host joins first so it is guaranteed to be the host.
const bots: Bot[] = [];
if (!values.room) {
  const host = new Bot("Bot 1", await connect(), count);
  host.join();
  await host.welcomed;
  bots.push(host);
}
for (let i = bots.length + 1; i <= count; i++) bots.push(new Bot(`Bot ${i}`, await connect(), null));
for (const bot of bots.slice(values.room ? 0 : 1)) bot.join();
const observer = bots[0]!;
await Promise.all(bots.map((bot) => bot.done));
clearTimeout(timeout);

for (const q of observer.revealed.values()) {
  console.log(`${q.reader}: ${q.question}\n  → ${q.answer}`);
}
console.log(`\nFinished: ${count} bots, ${observer.revealed.size} sheets read.`);
for (const bot of bots) bot.close();
