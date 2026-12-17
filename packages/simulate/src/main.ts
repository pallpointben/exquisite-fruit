import { parseArgs } from "node:util";
import { MIN_PLAYERS } from "@exquisite-fruit/core";
import { Bot, type BotSocket } from "./bot.ts";
import { inProcess, overNetwork } from "./transports.ts";

const { values } = parseArgs({
  options: {
    players: { type: "string", default: String(MIN_PLAYERS) },
    url: { type: "string" },
    timeout: { type: "string", default: "30" },
  },
});

const count = Number(values.players);
let connect: () => Promise<BotSocket>;
if (values.url) {
  const network = await overNetwork(values.url);
  console.log(`Room ${network.code} on ${values.url}`);
  connect = network.connect;
} else {
  connect = await inProcess();
}

const timeout = setTimeout(() => {
  console.error(`Timed out after ${values.timeout}s`);
  process.exit(1);
}, Number(values.timeout) * 1000);

// The host joins first so it is guaranteed to be the host.
const host = new Bot("Bot 1", await connect(), count);
host.join();
await host.welcomed;
const others: Bot[] = [];
for (let i = 2; i <= count; i++) others.push(new Bot(`Bot ${i}`, await connect(), null));
for (const bot of others) bot.join();

const bots = [host, ...others];
await Promise.all(bots.map((bot) => bot.done));
clearTimeout(timeout);

for (const q of host.revealed.values()) {
  console.log(`${q.reader}: ${q.question}\n  → ${q.answer}`);
}
console.log(`\nFinished: ${count} players, ${host.revealed.size} sheets read.`);
for (const bot of bots) bot.close();
