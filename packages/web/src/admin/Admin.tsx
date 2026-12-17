import { useEffect, useState } from "react";
import {
  guesserSeat,
  hasSubmitted,
  QUESTION_WORDS,
  readerSeat,
  sheetHeldBy,
  sheetReadBy,
  WRITERS,
  writerSeat,
  type Game,
  type RoomState,
} from "@exquisite-fruit/core";
import type { RoomSnapshot } from "@exquisite-fruit/room";

interface AdminRoom {
  code: string;
  createdAt: number;
  snapshot: RoomSnapshot | null;
}

const POLL_MS = 1000;

export function Admin() {
  const [rooms, setRooms] = useState<AdminRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      try {
        const response = await fetch("/api/admin/rooms");
        if (response.status === 404) throw new Error("Admin is disabled. Run the server with pnpm dev:server.");
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
        const data = (await response.json()) as AdminRoom[];
        if (!cancelled) {
          setRooms(data);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    }
    void poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <main>
      <h1>Admin</h1>
      {error && <p role="alert">{error}</p>}
      {rooms?.length === 0 && <p>No rooms.</p>}
      {rooms?.map((room) => <RoomAdmin key={room.code} room={room} />)}
    </main>
  );
}

function RoomAdmin({ room }: { room: AdminRoom }) {
  const snapshot = room.snapshot;
  const state = snapshot?.state;
  return (
    <section>
      <h2>Room {room.code}</h2>
      <p>Created {new Date(room.createdAt).toLocaleString()}</p>
      {!snapshot ? (
        <p>No data.</p>
      ) : !state ? (
        <p>Created; nobody has joined.</p>
      ) : (
        <>
          <StateMachine state={state} />
          <Players state={state} snapshot={snapshot} />
          {state.game && <Sheets state={state} game={state.game} />}
        </>
      )}
      <details>
        <summary>Raw snapshot</summary>
        <pre>{JSON.stringify(snapshot, null, 2)}</pre>
      </details>
    </section>
  );
}

function nameLookup(state: RoomState) {
  return (id: string | undefined) => state.players.find((p) => p.id === id)?.name ?? "?";
}

function StateMachine({ state }: { state: RoomState }) {
  const game = state.game;
  const nameOf = nameLookup(state);
  const n = game?.seating.length ?? 0;

  const steps: string[] = [
    "Lobby",
    "Answering",
    ...Array.from({ length: WRITERS }, (_, i) => `Writing pass ${i + 1}`),
  ];
  if (game) {
    for (let turn = 0; turn < n; turn++) {
      const reader = (game.firstReaderSeat + turn) % n;
      steps.push(`Reading turn ${turn + 1}: ${nameOf(game.seating[reader])} reads to ${nameOf(game.seating[(reader + 1) % n])}`);
    }
  } else {
    steps.push("Reading (one turn per player)");
  }
  steps.push("Finished");

  let current = 0;
  let detail = "";
  if (game) {
    switch (game.phase) {
      case "answering":
      case "writing": {
        current = game.phase === "answering" ? 1 : 1 + game.pass;
        const waiting = game.seating.filter((_, seat) => !hasSubmitted(game, seat));
        detail = `waiting on ${waiting.map(nameOf).join(", ") || "nobody"}`;
        break;
      }
      case "reading":
        current = 2 + WRITERS + game.readerTurn;
        detail = game.revealed ? "revealed" : "not revealed";
        break;
      case "finished":
        current = steps.length - 1;
        break;
    }
  }

  return (
    <>
      <h3>State machine</h3>
      <ol>
        {steps.map((step, i) => (
          <li key={i}>
            {step}
            {i === current && ` ← current${detail ? ` (${detail})` : ""}`}
          </li>
        ))}
      </ol>
    </>
  );
}

function playerStatus(game: Game, seat: number, nameOf: (id: string | undefined) => string): string {
  switch (game.phase) {
    case "answering":
      return hasSubmitted(game, seat) ? "answered" : "writing answer";
    case "writing": {
      const author = nameOf(game.seating[sheetHeldBy(game, seat)]);
      return `holding ${author}'s sheet, ${hasSubmitted(game, seat) ? "submitted" : "writing"}`;
    }
    case "reading":
      if (seat === readerSeat(game)) return "reader";
      if (seat === guesserSeat(game)) return "guesser";
      return "";
    case "finished":
      return "";
  }
}

function Players({ state, snapshot }: { state: RoomState; snapshot: RoomSnapshot }) {
  const game = state.game;
  const nameOf = nameLookup(state);
  const order = game ? game.seating : state.players.map((p) => p.id);
  return (
    <>
      <h3>Players</h3>
      <table>
        <thead>
          <tr>
            <th>{game ? "Seat" : "#"}</th>
            <th>Name</th>
            <th>Id</th>
            <th>Host</th>
            <th>Online</th>
            <th>Sessions</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {order.map((id, i) => (
            <tr key={id}>
              <td>{i}</td>
              <td>{nameOf(id)}</td>
              <td>{id}</td>
              <td>{id === state.hostId ? "yes" : ""}</td>
              <td>{snapshot.online.includes(id) ? "yes" : "no"}</td>
              <td>{snapshot.sessionsPerPlayer[id] ?? 0}</td>
              <td>{game ? playerStatus(game, i, nameOf) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {state.players.some((p) => game && !game.seating.includes(p.id)) && (
        <p>
          Joined after this game:{" "}
          {state.players.filter((p) => !game!.seating.includes(p.id)).map((p) => p.name).join(", ")}
        </p>
      )}
    </>
  );
}

function Sheets({ state, game }: { state: RoomState; game: Game }) {
  const nameOf = nameLookup(state);
  const n = game.seating.length;
  const reading = game.phase === "reading" ? sheetReadBy(game, readerSeat(game)) : -1;

  return (
    <>
      <h3>Sheets</h3>
      {game.sheets.map((sheet, i) => {
        const reader = (i + WRITERS) % n;
        const notes = [
          game.phase === "answering" || game.phase === "writing"
            ? `held by ${nameOf(game.seating[(i + game.pass) % n])}`
            : null,
          `read by ${nameOf(game.seating[reader])} to ${nameOf(game.seating[(reader + 1) % n])}`,
          i === reading ? "being read now" : null,
        ].filter(Boolean);
        const rows = Array.from({ length: QUESTION_WORDS / 2 }, (_, r) => [2 * r, 2 * r + 1]);
        return (
          <div key={i}>
            <h4>
              Sheet {i}: started by {nameOf(game.seating[i])} ({notes.join("; ")})
            </h4>
            <table>
              <tbody>
                {rows.map((cells, r) => (
                  <tr key={r}>
                    {cells.map((cell) => (
                      <td key={cell}>
                        {sheet.words[cell] !== undefined &&
                          `${sheet.words[cell]} (${nameOf(game.seating[writerSeat(game, i, cell)])})`}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td colSpan={2}>{sheet.answer ?? "(no answer yet)"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}
