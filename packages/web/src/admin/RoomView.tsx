import { useState } from "react";
import { MIN_PLAYERS, type RoomState } from "@exquisite-fruit/core";
import type { RoomSnapshot } from "@exquisite-fruit/room";
import { nameLookup, phaseSummary, players, sheets, stateMachine, timeAgo, type AdminRoom, type PlayerInfo } from "./model.ts";
import { SeatingCircle } from "./SeatingCircle.tsx";
import { SheetCard } from "./SheetCard.tsx";

export function RoomView({ room, now }: { room: AdminRoom; now: number }) {
  const snapshot = room.snapshot;
  const state = snapshot?.state;
  const phase = phaseSummary(state);
  const [focus, setFocus] = useState<string | null>(null);

  return (
    <div className="room">
      <div className="room-header">
        <div>
          <div className="room-title">
            <span className="code code-lg">{room.code}</span>
            <span className={`badge badge-lg tone-${phase.tone}`}>{phase.label}</span>
          </div>
          <div className="muted">
            Created {new Date(room.createdAt).toLocaleString()} ({timeAgo(room.createdAt, now)})
          </div>
        </div>
        {state && snapshot && <Stats state={state} snapshot={snapshot} />}
      </div>

      {!snapshot ? (
        <div className="card empty-card">No data for this room.</div>
      ) : !state ? (
        <div className="card empty-card">Room created; nobody has joined yet.</div>
      ) : (
        <>
          <Progress state={state} players={players(state, snapshot)} />
          <div className="grid-2">
            <section className="card">
              <h3 className="card-title">Seating <span className="muted">clockwise</span></h3>
              <SeatingCircle state={state} players={players(state, snapshot)} focus={focus} onFocus={setFocus} />
            </section>
            <section className="card">
              <h3 className="card-title">Players</h3>
              <PlayerTable players={players(state, snapshot)} focus={focus} onFocus={setFocus} hasGame={!!state.game} />
              <Latecomers state={state} />
            </section>
          </div>
          {state.game && (
            <section>
              <div className="section-head">
                <h3>Sheets</h3>
                <span className="muted">
                  {focus
                    ? <>Highlighting <strong>{nameLookup(state)(focus)}</strong> · <button className="link" onClick={() => setFocus(null)}>clear</button></>
                    : "Click a player to highlight their words"}
                </span>
              </div>
              <div className="sheets">
                {sheets(state.game).map((sheet) => (
                  <SheetCard key={sheet.index} sheet={sheet} nameOf={nameLookup(state)} focus={focus} onFocus={setFocus} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
      <RawJson snapshot={snapshot} />
    </div>
  );
}

function Stats({ state, snapshot }: { state: RoomState; snapshot: RoomSnapshot }) {
  const total = state.players.length;
  const items = [
    { label: "Players", value: String(total), hint: total < MIN_PLAYERS ? `${MIN_PLAYERS - total} more needed` : undefined },
    { label: "Online", value: `${snapshot.online.length}/${total}` },
    { label: "Host", value: nameLookup(state)(state.hostId) },
  ];
  return (
    <dl className="stats">
      {items.map((item) => (
        <div key={item.label} className="stat">
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {item.hint && <div className="stat-hint">{item.hint}</div>}
        </div>
      ))}
    </dl>
  );
}

function Progress({ state, players }: { state: RoomState; players: PlayerInfo[] }) {
  const { groups, current } = stateMachine(state);
  const game = state.game;
  let index = 0;
  let detail: string | null = null;
  if (game?.phase === "answering" || game?.phase === "writing") {
    const waiting = players.filter((p) => p.status === "waiting").map((p) => p.name);
    detail = waiting.length ? `Waiting on ${waiting.join(", ")}` : null;
  } else if (game?.phase === "reading") {
    const step = groups[3]!.steps[game.readerTurn]!;
    detail = `${step.title} · ${game.revealed ? "revealed" : "not yet revealed"}`;
  } else if (!game) {
    detail = `${state.players.length} of ${MIN_PLAYERS} players needed`;
  }

  return (
    <section className="card">
      <h3 className="card-title">State machine</h3>
      <div className="stepper">
        {groups.map((group) => (
          <div key={group.label} className="step-group">
            <div className="step-group-label">{group.label}</div>
            <div className="step-row">
              {group.steps.map((step) => {
                const i = index++;
                const cls = i < current ? "done" : i === current ? "current" : "todo";
                return (
                  <div key={step.key} className={`step ${cls}`} title={step.title}>
                    {step.label}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {detail && <div className="step-detail">{detail}</div>}
    </section>
  );
}

const STATUS_LABEL: Record<PlayerInfo["status"], string> = {
  idle: "",
  waiting: "Waiting",
  submitted: "Submitted",
  reader: "Reader",
  guesser: "Guesser",
};

function PlayerTable({
  players,
  focus,
  onFocus,
  hasGame,
}: {
  players: PlayerInfo[];
  focus: string | null;
  onFocus: (id: string | null) => void;
  hasGame: boolean;
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>{hasGame ? "Seat" : "#"}</th>
          <th>Name</th>
          <th>Status</th>
          <th title="Session tokens issued">Sessions</th>
          <th>Id</th>
        </tr>
      </thead>
      <tbody>
        {players.map((p) => (
          <tr
            key={p.id}
            className={`clickable ${focus === p.id ? "focused" : ""}`}
            onClick={() => onFocus(focus === p.id ? null : p.id)}
          >
            <td className="num">{p.seat}</td>
            <td>
              <span className={`presence ${p.online ? "on" : "off"}`} title={p.online ? "Online" : "Offline"} />
              {p.name}
              {p.isHost && <span className="tag">host</span>}
            </td>
            <td>
              {p.status !== "idle" && <span className={`status status-${p.status}`}>{STATUS_LABEL[p.status]}</span>}
              {p.detail && <span className="muted status-detail">{p.detail}</span>}
            </td>
            <td className="num">{p.sessions}</td>
            <td><code className="id" title={p.id}>{p.id.slice(0, 8)}</code></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Latecomers({ state }: { state: RoomState }) {
  const game = state.game;
  if (!game) return null;
  const late = state.players.filter((p) => !game.seating.includes(p.id));
  if (!late.length) return null;
  return <p className="muted note">Joined after this game started: {late.map((p) => p.name).join(", ")}</p>;
}

function RawJson({ snapshot }: { snapshot: RoomSnapshot | null }) {
  const [copied, setCopied] = useState(false);
  const json = JSON.stringify(snapshot, null, 2);
  async function copy() {
    await navigator.clipboard.writeText(json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  }
  return (
    <details className="card raw">
      <summary>
        Raw snapshot
        <button className="btn btn-sm" onClick={(e) => { e.preventDefault(); void copy(); }}>
          {copied ? "Copied" : "Copy JSON"}
        </button>
      </summary>
      <pre>{json}</pre>
    </details>
  );
}
