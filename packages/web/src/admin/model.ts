import {
  availableStep,
  guesserSeat,
  passSlots,
  pileFor,
  readerSeat,
  sheetAt,
  sheetProgress,
  sheetReadBy,
  STEPS,
  stepsDone,
  WRITERS,
  writerSeat,
  type Game,
  type RoomState,
} from "@exquisite-fruit/core";
import type { RoomSnapshot } from "@exquisite-fruit/room";

export interface AdminRoom {
  code: string;
  createdAt: number;
  snapshot: RoomSnapshot | null;
}

export type PlayerStatus = "idle" | "waiting" | "submitted" | "reader" | "guesser";

export interface PlayerInfo {
  id: string;
  name: string;
  /** Seat in the current game, or join order in the lobby. */
  seat: number;
  isHost: boolean;
  online: boolean;
  sessions: number;
  status: PlayerStatus;
  detail: string;
  /** Index of the sheet this player is writing on now. */
  holding: number | null;
}

export type Tone = "neutral" | "active" | "reading" | "done" | "empty";

export interface PhaseSummary {
  label: string;
  tone: Tone;
}

export function phaseSummary(state: RoomState | null | undefined): PhaseSummary {
  const game = state?.game;
  if (!state) return { label: "Empty", tone: "empty" };
  if (!game) return { label: "Lobby", tone: "neutral" };
  switch (game.phase) {
    case "writing": {
      const done = game.sheets.reduce((sum, sheet) => sum + sheetProgress(sheet), 0);
      return { label: `Writing ${Math.floor((100 * done) / (STEPS * game.sheets.length))}%`, tone: "active" };
    }
    case "ready":
      return { label: "Ready to read", tone: "active" };
    case "reading":
      return { label: `Reading ${game.readerTurn + 1}/${game.seating.length}`, tone: "reading" };
    case "finished":
      return { label: "Finished", tone: "done" };
  }
}

export function players(state: RoomState, snapshot: RoomSnapshot): PlayerInfo[] {
  const game = state.game;
  const seated = game ? game.seating : state.players.map((p) => p.id);
  const nameOf = nameLookup(state);
  return seated.map((id, seat) => {
    let status: PlayerStatus = "idle";
    let detail = "";
    let holding: number | null = null;
    if (game?.phase === "writing") {
      const step = availableStep(game, seat);
      const pile = pileFor(game, seat) - (step ? 1 : 0);
      const piled = pile > 0 ? ` · ${pile} more waiting` : "";
      if (step === 0) {
        holding = seat;
        status = "waiting";
        detail = `Writing answer${piled}`;
      } else if (step !== null) {
        holding = sheetAt(game, seat, step);
        status = "waiting";
        detail = `Pass ${step} on ${nameOf(game.seating[holding])}'s sheet${piled}`;
      } else {
        status = "submitted";
        detail = stepsDone(game, seat) === STEPS ? "Finished writing" : "Waiting for a sheet";
      }
    } else if (game?.phase === "ready") {
      status = "submitted";
      detail = "Finished writing";
    } else if (game?.phase === "reading") {
      if (seat === readerSeat(game)) {
        status = "reader";
        detail = `Reading to ${nameOf(game.seating[guesserSeat(game)])}`;
      } else if (seat === guesserSeat(game)) {
        status = "guesser";
        detail = "Guessing";
      }
    }
    return {
      id,
      name: nameOf(id),
      seat,
      isHost: id === state.hostId,
      online: snapshot.online.includes(id),
      sessions: snapshot.sessionsPerPlayer[id] ?? 0,
      status,
      detail,
      holding,
    };
  });
}

export function nameLookup(state: RoomState) {
  return (id: string | undefined) => state.players.find((p) => p.id === id)?.name ?? "?";
}

export interface Step {
  key: string;
  label: string;
  title: string;
}

export interface StepGroup {
  label: string;
  steps: Step[];
}

/** Every state the game passes through, grouped by phase, plus the index of the current one. */
export function stateMachine(state: RoomState): { groups: StepGroup[]; current: number } {
  const game = state.game;
  const nameOf = nameLookup(state);
  const n = game?.seating.length ?? 0;
  const readingSteps: Step[] = game
    ? Array.from({ length: n }, (_, turn) => {
        const reader = (game.firstReaderSeat + turn) % n;
        const title = `${nameOf(game.seating[reader])} reads to ${nameOf(game.seating[(reader + 1) % n])}`;
        return { key: `r${turn}`, label: String(turn + 1), title };
      })
    : [{ key: "r", label: "…", title: "One turn per player" }];

  const groups: StepGroup[] = [
    { label: "Lobby", steps: [{ key: "lobby", label: "Lobby", title: "Waiting for players" }] },
    { label: "Answers", steps: [{ key: "answering", label: "Answers", title: "Everyone writes an answer" }] },
    {
      label: "Slowest sheet's pass",
      steps: Array.from({ length: WRITERS }, (_, i) => ({
        key: `p${i + 1}`,
        label: String(i + 1),
        title: `Pass ${i + 1}: ${passSlots(i + 1).count} word${passSlots(i + 1).count === 1 ? "" : "s"}`,
      })),
    },
    { label: "Ready", steps: [{ key: "ready", label: "Ready", title: "Waiting for the host to start reading" }] },
    { label: "Reading turns", steps: readingSteps },
    { label: "Finished", steps: [{ key: "finished", label: "Done", title: "Game over" }] },
  ];

  let current = 0;
  if (game) {
    switch (game.phase) {
      case "writing":
        current = 1 + Math.min(...game.sheets.map(sheetProgress));
        break;
      case "ready":
        current = 2 + WRITERS;
        break;
      case "reading":
        current = 3 + WRITERS + game.readerTurn;
        break;
      case "finished":
        current = 3 + WRITERS + readingSteps.length;
        break;
    }
  }
  return { groups, current };
}

export interface SheetCell {
  word: string | undefined;
  writerId: string;
  /** Hidden from the current holder because the paper is folded over it. */
  folded: boolean;
  /** The one word the current holder can see. */
  visible: boolean;
  /** Cells the next writer will fill in. */
  pending: boolean;
}

export interface SheetInfo {
  index: number;
  authorId: string;
  answer: string | null;
  /** Whoever is writing on it now; null while it waits in a pile. */
  holderId: string | null;
  readerId: string;
  guesserId: string;
  beingRead: boolean;
  revealed: boolean;
  cells: SheetCell[];
}

export function sheets(game: Game): SheetInfo[] {
  const n = game.seating.length;
  const writing = game.phase === "writing";
  const current = game.phase === "reading" ? sheetReadBy(game, readerSeat(game)) : -1;

  return game.sheets.map((sheet, i) => {
    const reader = (i + WRITERS) % n;
    const progress = sheetProgress(sheet);
    const slots = writing && progress > 0 && progress < STEPS ? passSlots(progress) : null;
    const nextSeat = (i + progress) % n;
    const held = writing && progress < STEPS && availableStep(game, nextSeat) === progress;
    const cells: SheetCell[] = Array.from({ length: 2 * WRITERS }, (_, cell) => ({
      word: sheet.words[cell],
      writerId: game.seating[writerSeat(game, i, cell)]!,
      folded: !!slots && cell < slots.start - 1,
      visible: !!slots && cell === slots.start - 1,
      pending: !!slots && cell >= slots.start && cell < slots.start + slots.count && sheet.words[cell] === undefined,
    }));
    return {
      index: i,
      authorId: game.seating[i]!,
      answer: sheet.answer,
      holderId: held ? game.seating[nextSeat]! : null,
      readerId: game.seating[reader]!,
      guesserId: game.seating[(reader + 1) % n]!,
      beingRead: i === current,
      revealed: i === current && game.revealed,
      cells,
    };
  });
}

export function timeAgo(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
