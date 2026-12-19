import type { ReactNode } from "react";
import { QUESTION_WORDS } from "@exquisite-fruit/core";
import { scribble } from "./hands.ts";

export interface Cell {
  content?: ReactNode;
  /** Writer name shown in the corner once the sheet is unfolded. */
  by?: string;
  you?: boolean;
  input?: boolean;
}

/** Hands of the writers whose words are on a folded row, for the marks showing through. */
export interface FoldedRow {
  hands: [string, string];
  seed: string;
}

export function Grid({
  cells,
  answer,
  folded = [],
  answerFolded,
  creased = false,
}: {
  cells: Cell[];
  answer?: Cell;
  /** Rows folded over from the top. */
  folded?: FoldedRow[];
  /** Hand of the answer writer, when the answer row is folded under. */
  answerFolded?: { hand: string; seed: string };
  creased?: boolean;
}) {
  const first = folded.length * 2;
  return (
    <div className="paper">
      <div className={creased ? "grid creased" : "grid"}>
        {folded.map((row, r) => (
          <div key={`f${r}`} className={r === folded.length - 1 ? "flap last" : "flap"}>
            <span className={row.hands[0]} style={{ left: "24%" }}>{scribble(`${row.seed}a`, 3 + (r % 3))}</span>
            <span className={row.hands[1]} style={{ left: "68%" }}>{scribble(`${row.seed}b`, 5 - (r % 2))}</span>
          </div>
        ))}
        {Array.from({ length: QUESTION_WORDS - first }, (_, k) => {
          const i = first + k;
          return <CellView key={i} cell={cells[i] ?? {}} side={i % 2 ? "r" : "l"} />;
        })}
        {answerFolded ? (
          <div className="flap last answer">
            <span className={answerFolded.hand} style={{ left: "34%", top: "-3px" }}>
              {scribble(answerFolded.seed, 5)} {scribble(`${answerFolded.seed}2`, 6)}
            </span>
          </div>
        ) : (
          <CellView cell={answer ?? {}} side="ans" />
        )}
      </div>
    </div>
  );
}

function CellView({ cell, side }: { cell: Cell; side: "l" | "r" | "ans" }) {
  const classes = ["c", side, cell.you && "you", cell.input && "input"].filter(Boolean).join(" ");
  return (
    <div className={classes}>
      {cell.input && side !== "ans" && <span className="tag">you</span>}
      {cell.by && <span className="by">{cell.by}</span>}
      {cell.content}
    </div>
  );
}

export function Pile({ count, side }: { count: number; side: "in" | "out" }) {
  const sign = side === "in" ? -1 : 1;
  const layers = Array.from({ length: Math.min(count, 3) }, (_, j) => j).reverse();
  return (
    <div className={`pile ${side}`}>
      {layers.map((j) => (
        <div
          key={j}
          className="ps"
          style={{
            transformOrigin: side === "in" ? "left top" : "right top",
            transform: `translate(${6 * j}px, ${18 + 8 * j}px) rotate(${sign * (3.5 + 3 * j)}deg) scale(.82)`,
          }}
        />
      ))}
    </div>
  );
}
