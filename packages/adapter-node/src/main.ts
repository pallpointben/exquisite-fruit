import { resolve } from "node:path";
import { claudeBrain } from "@exquisite-fruit/bot-claude";
import { humanPaced, randomBrain } from "@exquisite-fruit/room";
import { MongoRooms } from "@exquisite-fruit/store-mongo";
import { createAppServer } from "./server.ts";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8787);
const adminEnabled = process.env.ADMIN_ENABLED === "true";
// BOTS=claude uses any Anthropic credential the SDK finds (e.g. `ant auth login`).
const useClaude = process.env.BOTS === "claude" || (process.env.BOTS !== "random" && !!process.env.ANTHROPIC_API_KEY);
const bots = humanPaced(useClaude ? claudeBrain() : randomBrain);

const { client, rooms } = await MongoRooms.connect(uri);
const app = createAppServer({
  backend: rooms,
  staticDir: resolve(import.meta.dirname, "../../web/dist"),
  adminEnabled,
  basePath: process.env.BASE_PATH,
  bots,
  // Fly's proxy sets this header; elsewhere it could be forged, so it's only trusted on Fly.
  clientIpHeader: process.env.FLY_APP_NAME ? "fly-client-ip" : undefined,
});

app.server.listen(port, () => {
  const path = process.env.BASE_PATH?.replace(/\/+$/, "") ?? "";
  console.log(`Listening on http://localhost:${port}${path}/${adminEnabled ? " (admin enabled)" : ""}`);
  console.log(useClaude ? "Bots play with Claude" : "Bots write random words (set ANTHROPIC_API_KEY for Claude)");
});

function shutdown() {
  app
    .close()
    .then(() => client.close())
    .finally(() => process.exit(0));
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
