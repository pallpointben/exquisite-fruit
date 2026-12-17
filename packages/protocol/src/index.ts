import type { View } from "@exquisite-fruit/core";

export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "resume"; token: string }
  | { type: "leave" }
  | { type: "start" }
  | { type: "submitAnswer"; answer: string }
  | { type: "submitWords"; words: string[] }
  | { type: "reveal" }
  | { type: "next" };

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
    case "leave":
    case "start":
    case "reveal":
    case "next":
      return { type: m.type };
    default:
      return null;
  }
}
