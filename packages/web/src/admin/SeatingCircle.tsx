import type { RoomState } from "@exquisite-fruit/core";
import type { PlayerInfo } from "./model.ts";

const SIZE = 340;
const CENTER = SIZE / 2;
const RADIUS = 118;
const NODE = 17;

function position(seat: number, n: number, radius = RADIUS) {
  // Seat 0 at the top, increasing clockwise.
  const angle = (seat / n) * 2 * Math.PI - Math.PI / 2;
  return { x: CENTER + radius * Math.cos(angle), y: CENTER + radius * Math.sin(angle), angle };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const letters = parts.length > 1 ? parts[0]![0]! + parts.at(-1)![0]! : name.slice(0, 2);
  return letters.toUpperCase();
}

export function SeatingCircle({
  state,
  players,
  focus,
  onFocus,
}: {
  state: RoomState;
  players: PlayerInfo[];
  focus: string | null;
  onFocus: (id: string | null) => void;
}) {
  const n = players.length;
  if (n === 0) return null;
  const reader = players.find((p) => p.status === "reader");
  const guesser = players.find((p) => p.status === "guesser");

  return (
    <div className="seating">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="Seating circle">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-head" />
          </marker>
          <marker id="arrow-accent" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-head-accent" />
          </marker>
        </defs>

        <circle cx={CENTER} cy={CENTER} r={RADIUS} className="ring" />
        {players.map((p) => {
          // Small clockwise arrow between each pair of adjacent seats.
          const a = position(p.seat + 0.42, n);
          const b = position(p.seat + 0.58, n);
          return <path key={`a${p.id}`} d={`M ${a.x} ${a.y} A ${RADIUS} ${RADIUS} 0 0 1 ${b.x} ${b.y}`} className="ring-arrow" markerEnd="url(#arrow)" />;
        })}

        {reader && guesser && (() => {
          const a = position(reader.seat, n, RADIUS - NODE - 6);
          const b = position(guesser.seat, n, RADIUS - NODE - 6);
          return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="read-line" markerEnd="url(#arrow-accent)" />;
        })()}

        {players.map((p) => {
          const { x, y, angle } = position(p.seat, n);
          const label = position(p.seat, n, RADIUS + NODE + 16);
          const anchor = Math.abs(Math.cos(angle)) < 0.3 ? "middle" : Math.cos(angle) > 0 ? "start" : "end";
          const dim = focus !== null && focus !== p.id;
          return (
            <g
              key={p.id}
              className={`seat seat-${p.status} ${p.online ? "" : "offline"} ${focus === p.id ? "focused" : ""} ${dim ? "dim" : ""}`}
              onClick={() => onFocus(focus === p.id ? null : p.id)}
            >
              <title>{`${p.name}${p.isHost ? " (host)" : ""} · seat ${p.seat}${p.online ? "" : " · offline"}${p.detail ? ` · ${p.detail}` : ""}`}</title>
              <circle cx={x} cy={y} r={NODE} className="seat-node" />
              <text x={x} y={y} className="seat-initials" dominantBaseline="central" textAnchor="middle">
                {initials(p.name)}
              </text>
              <circle cx={x + NODE * 0.72} cy={y - NODE * 0.72} r={4.5} className={`seat-presence ${p.online ? "on" : "off"}`} />
              {p.isHost && (
                <text x={x - NODE * 0.8} y={y - NODE * 0.75} className="seat-host" textAnchor="middle" dominantBaseline="central">★</text>
              )}
              <text x={label.x} y={label.y} className="seat-label" textAnchor={anchor} dominantBaseline="central">
                {p.name}
              </text>
            </g>
          );
        })}

        <text x={CENTER} y={CENTER - 8} className="center-label" textAnchor="middle">
          {state.game ? `${n} seats` : `${n} joined`}
        </text>
        <text x={CENTER} y={CENTER + 12} className="center-sub" textAnchor="middle">
          {reader && guesser ? `${reader.name} → ${guesser.name}` : state.game ? "clockwise" : "not seated yet"}
        </text>
      </svg>
      <div className="legend">
        <span><i className="dot dot-waiting" /> waiting</span>
        <span><i className="dot dot-submitted" /> submitted</span>
        <span><i className="dot dot-reader" /> reader</span>
        <span><i className="dot dot-guesser" /> guesser</span>
        <span><i className="dot dot-offline" /> offline</span>
      </div>
    </div>
  );
}
