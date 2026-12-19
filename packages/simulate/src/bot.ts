import type { ClientMessage, ServerMessage } from "@exquisite-fruit/protocol";

export interface BotSocket {
  send(message: ClientMessage): void;
  onMessage(handler: (message: ServerMessage) => void): void;
  close(): void;
}

export interface RevealedQuestion {
  reader: string;
  question: string;
  answer: string;
}

const WORDS = ["what", "fruit", "soft", "with", "fuzzy", "grown", "in", "pie", "or", "brandy",
  "which", "small", "round", "tree", "sweet", "orange", "found", "near", "the", "a"];
const ANSWERS = ["Apricot", "Banana", "Lighthouse", "Jazz", "Mount Everest", "Penguin",
  "Velcro", "Saturn", "Bagpipes", "Origami", "Tango", "Kazoo", "Quicksand"];

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

/** A simulated player that reacts to server state until the game finishes. */
export class Bot {
  readonly done: Promise<void>;
  readonly welcomed: Promise<void>;
  private resolveWelcomed!: () => void;
  readonly revealed = new Map<string, RevealedQuestion>();
  playerId: string | null = null;
  private readonly acted = new Set<string>();
  readonly name: string;
  private readonly socket: BotSocket;
  /** Set on the host bot: start once this many players have joined. */
  private readonly startAt: number | null;

  constructor(name: string, socket: BotSocket, startAt: number | null) {
    this.name = name;
    this.socket = socket;
    this.startAt = startAt;
    this.welcomed = new Promise((resolve) => (this.resolveWelcomed = resolve));
    this.done = new Promise((resolve, reject) => {
      socket.onMessage((message) => {
        try {
          if (this.handle(message)) resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  join(): void {
    this.socket.send({ type: "join", name: this.name });
  }

  /** Send at most once per key, since stale state broadcasts can repeat a prompt. */
  private once(key: string, message: ClientMessage): void {
    if (this.acted.has(key)) return;
    this.acted.add(key);
    this.socket.send(message);
  }

  /** Returns true when the game has finished. */
  private handle(message: ServerMessage): boolean {
    switch (message.type) {
      case "welcome":
        this.playerId = message.playerId;
        this.resolveWelcomed();
        return false;
      case "error":
      case "sessionNotFound":
      case "roomNotFound":
      case "left":
        throw new Error(`${this.name} received ${JSON.stringify(message)}`);
      case "state":
        break;
    }
    const view = message.view;
    const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? id;

    switch (view.phase) {
      case "lobby":
        if (this.startAt !== null && view.players.length >= this.startAt) {
          this.once("start", { type: "start" });
        }
        return false;
      case "writing":
        if (view.task?.step === 0) {
          this.once("answer", { type: "submitAnswer", answer: pick(ANSWERS) });
        } else if (view.task) {
          const words = Array.from({ length: view.task.wordCount }, (_, k) => (view.task!.step === 1 && k === 0 ? "What" : pick(WORDS)));
          this.once(`pass${view.task.step}`, { type: "submitWords", words });
        }
        return false;
      case "ready":
        if (view.hostId === view.you) this.once("startReading", { type: "startReading" });
        return false;
      case "reading":
        if (view.revealed && view.sheet) {
          this.revealed.set(view.readerId, {
            reader: nameOf(view.readerId),
            question: view.sheet.words.join(" "),
            answer: view.sheet.answer ?? "",
          });
        }
        if (view.readerId === view.you) {
          if (!view.revealed) this.once(`reveal:${view.readerId}`, { type: "reveal" });
          else this.once(`next:${view.readerId}`, { type: "next" });
        }
        return false;
      case "finished":
        return true;
    }
  }

  close(): void {
    this.socket.close();
  }
}
