import { useEffect, useState, type FormEvent } from "react";
import { MIN_PLAYERS, WRITERS, type View } from "@exquisite-fruit/core";
import type { ClientMessage } from "@exquisite-fruit/protocol";
import { AnswerForm, RevealedSheetTable, WritingForm } from "./Sheet.tsx";
import { useRoom } from "./useRoom.ts";

type Send = (message: ClientMessage) => void;

export function RoomPage({ code, onExit }: { code: string; onExit: () => void }) {
  const room = useRoom(code);

  useEffect(() => {
    if (room.left) onExit();
  }, [room.left, onExit]);

  if (room.roomNotFound) {
    return (
      <main>
        <p>Room {code} not found.</p>
        <button onClick={onExit}>Home</button>
      </main>
    );
  }

  return (
    <main>
      <p>Room code: {code}</p>
      {!room.connected && <p>{room.view ? "Reconnecting…" : "Connecting…"}</p>}
      {room.error && <p role="alert">{room.error}</p>}
      {room.needsName ? (
        <JoinForm send={room.send} onCancel={onExit} />
      ) : (
        room.view && <Game view={room.view} online={room.online} send={room.send} />
      )}
    </main>
  );
}

function JoinForm({ send, onCancel }: { send: Send; onCancel: () => void }) {
  const [name, setName] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    send({ type: "join", name });
  }
  return (
    <form onSubmit={submit}>
      <label>
        Your name <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="submit">Join</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </form>
  );
}

function Game({ view, online, send }: { view: View; online: string[]; send: Send }) {
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? "Unknown";
  const names = (ids: string[]) => ids.map(nameOf).join(", ");
  const isHost = view.you === view.hostId;
  const isBot = (id: string) => view.players.some((p) => p.id === id && p.bot);
  const humans = view.players.filter((p) => !p.bot).length;
  const missing = MIN_PLAYERS - humans;
  const startButtons = (label: string) => (
    <>
      <button onClick={() => send({ type: "start" })} disabled={missing > 0}>
        {label}
      </button>
      {missing > 0 && (
        <button onClick={() => send({ type: "start", fillWithBots: true })}>
          Start with {missing} {missing === 1 ? "bot" : "bots"}
        </button>
      )}
    </>
  );
  const order = view.phase === "lobby" ? view.players.map((p) => p.id) : view.seating;
  const inGame = view.phase === "answering" || view.phase === "writing" || view.phase === "reading";
  const replace = (id: string) => {
    if (confirm(`Replace ${nameOf(id)} with a bot? They will be out of this game for good.`)) {
      send({ type: "replaceWithBot", playerId: id });
    }
  };

  return (
    <>
      <h2>{view.phase === "lobby" ? "Players" : "Seating (clockwise)"}</h2>
      <ol>
        {order.map((id) => (
          <li key={id}>
            {nameOf(id)}
            {id === view.hostId && " (host)"}
            {id === view.you && " (you)"}
            {isBot(id) ? " (bot)" : !online.includes(id) && " (offline)"}
            {isHost && inGame && !isBot(id) && !online.includes(id) && id !== view.you && (
              <button onClick={() => replace(id)}>Replace with bot</button>
            )}
          </li>
        ))}
      </ol>

      {view.phase === "lobby" && (
        <section>
          <p>{view.players.length} joined. At least {MIN_PLAYERS} players are needed to start.</p>
          {isHost && startButtons("Start game")}
          <button onClick={() => send({ type: "leave" })}>Leave room</button>
        </section>
      )}

      {view.phase === "answering" && (
        <section>
          <h2>Write an answer</h2>
          {view.submitted ? (
            <p>Waiting for: {names(view.waitingOn)}</p>
          ) : (
            <AnswerForm onSubmit={(answer) => send({ type: "submitAnswer", answer })} />
          )}
        </section>
      )}

      {view.phase === "writing" && (
        <section>
          <h2>Pass {view.pass} of {WRITERS}</h2>
          {view.task ? (
            <WritingForm
              key={view.pass}
              pass={view.pass}
              task={view.task}
              onSubmit={(words) => send({ type: "submitWords", words })}
            />
          ) : (
            <p>Waiting for: {names(view.waitingOn)}</p>
          )}
        </section>
      )}

      {view.phase === "reading" && (
        <section>
          <h2>Reading</h2>
          {view.readerId === view.you ? (
            <p>Read this question aloud to {nameOf(view.guesserId)}.</p>
          ) : isBot(view.readerId) ? (
            <p>{nameOf(view.readerId)} is a bot, so its question for {nameOf(view.guesserId)} is shown to everyone.</p>
          ) : view.guesserId === view.you ? (
            <p>{nameOf(view.readerId)} is reading a question to you. Guess the answer aloud.</p>
          ) : (
            <p>{nameOf(view.readerId)} is reading a question to {nameOf(view.guesserId)}.</p>
          )}
          {view.sheet && <RevealedSheetTable sheet={view.sheet} showAnswer={view.revealed || view.readerId === view.you} />}
          {view.guess && <p>{nameOf(view.guesserId)} guesses: {view.guess}</p>}
          {(view.readerId === view.you || (isBot(view.readerId) && isHost)) &&
            (view.revealed ? (
              <button onClick={() => send({ type: "next" })}>Next</button>
            ) : (
              <button onClick={() => send({ type: "reveal" })}>Reveal</button>
            ))}
        </section>
      )}

      {view.phase === "finished" && (
        <section>
          <h2>Game over</h2>
          {isHost && startButtons("Play again")}
          <button onClick={() => send({ type: "leave" })}>Leave room</button>
        </section>
      )}
    </>
  );
}
