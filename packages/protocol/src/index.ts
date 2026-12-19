import type { View } from "@exquisite-fruit/core";

export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "resume"; token: string }
  | { type: "leave" }
  /** With fillWithBots, bots fill the table up to the minimum when there are not enough players. */
  | { type: "start"; fillWithBots?: boolean }
  | { type: "submitAnswer"; answer: string }
  | { type: "submitWords"; words: string[] }
  | { type: "reveal" }
  | { type: "next" }
  /** Host only: once every sheet is complete, begins reading with the host reading first. */
  | { type: "startReading" }
  /** Host only: permanently replaces an offline player with a bot for the rest of the game. */
  | { type: "replaceWithBot"; playerId: string };

export type ServerMessage =
  /** Sent after join/resume. The client stores the token to resume later. */
  | { type: "welcome"; playerId: string; token: string }
  | { type: "state"; view: View; online: string[] }
  | { type: "left" }
  /** The client's stored token is unknown; it should discard it and join again. */
  | { type: "sessionNotFound" }
  /** No room exists with this code. */
  | { type: "roomNotFound" }
  | { type: "error"; message: string };

export const MAX_MESSAGE_LENGTH = 10_000;

function isString(v: unknown): v is string {
  return typeof v === "string";
}

/** Validates untrusted input from a client. Returns null if malformed. */
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > MAX_MESSAGE_LENGTH) return null;
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof msg !== "object" || msg === null) return null;
  const m = msg as Record<string, unknown>;
  switch (m.type) {
    case "join":
      return isString(m.name) ? { type: "join", name: m.name } : null;
    case "resume":
      return isString(m.token) ? { type: "resume", token: m.token } : null;
    case "submitAnswer":
      return isString(m.answer) ? { type: "submitAnswer", answer: m.answer } : null;
    case "submitWords":
      return Array.isArray(m.words) && m.words.every(isString)
        ? { type: "submitWords", words: m.words }
        : null;
    case "replaceWithBot":
      return isString(m.playerId) ? { type: "replaceWithBot", playerId: m.playerId } : null;
    case "start":
      return m.fillWithBots === true ? { type: "start", fillWithBots: true } : { type: "start" };
    case "leave":
    case "reveal":
    case "next":
    case "startReading":
      return { type: m.type };
    default:
      return null;
  }
}
