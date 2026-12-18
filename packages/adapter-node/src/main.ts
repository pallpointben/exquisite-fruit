import { resolve } from "node:path";
import { MongoRooms } from "@exquisite-fruit/store-mongo";
import { createAppServer } from "./server.ts";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8787);
const adminEnabled = process.env.ADMIN_ENABLED === "true";

const { client, rooms } = await MongoRooms.connect(uri);
const app = createAppServer({
  backend: rooms,
  staticDir: resolve(import.meta.dirname, "../../web/dist"),
  adminEnabled,
  basePath: process.env.BASE_PATH,
  rootDir: resolve(import.meta.dirname, "../root"),
});

app.server.listen(port, () => {
  const path = process.env.BASE_PATH?.replace(/\/+$/, "") ?? "";
  console.log(`Listening on http://localhost:${port}${path}/${adminEnabled ? " (admin enabled)" : ""}`);
});

function shutdown() {
  app
    .close()
    .then(() => client.close())
    .finally(() => process.exit(0));
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
