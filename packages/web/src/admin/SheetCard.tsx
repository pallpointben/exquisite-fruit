import type { SheetInfo } from "./model.ts";

export function SheetCard({
  sheet,
  nameOf,
  focus,
  onFocus,
}: {
  sheet: SheetInfo;
  nameOf: (id: string | undefined) => string;
  focus: string | null;
  onFocus: (id: string | null) => void;
}) {
  const rows = Array.from({ length: sheet.cells.length / 2 }, (_, r) => sheet.cells.slice(2 * r, 2 * r + 2));
  const involved = focus !== null && (sheet.authorId === focus || sheet.holderId === focus || sheet.cells.some((c) => c.writerId === focus && c.word !== undefined));
  const toggle = (id: string) => onFocus(focus === id ? null : id);
  const filled = sheet.cells.filter((c) => c.word !== undefined).length;

  return (
    <article className={`sheet ${sheet.beingRead ? "being-read" : ""} ${focus !== null && !involved ? "dim" : ""}`}>
      <header className="sheet-head">
        <div>
          <span className="sheet-num">#{sheet.index}</span>
          <span className="muted">by </span>
          <button className={`chip ${focus === sheet.authorId ? "chip-focus" : ""}`} onClick={() => toggle(sheet.authorId)}>
            {nameOf(sheet.authorId)}
          </button>
        </div>
        <span className="muted sheet-progress">{filled}/{sheet.cells.length}</span>
      </header>
      <div className="sheet-meta">
        {sheet.holderId && (
          <span>
            Held by{" "}
            <button className={`chip chip-holder ${focus === sheet.holderId ? "chip-focus" : ""}`} onClick={() => toggle(sheet.holderId!)}>
              {nameOf(sheet.holderId)}
            </button>
          </span>
        )}
        <span>
          Read by <button className="chip" onClick={() => toggle(sheet.readerId)}>{nameOf(sheet.readerId)}</button> to{" "}
          <button className="chip" onClick={() => toggle(sheet.guesserId)}>{nameOf(sheet.guesserId)}</button>
        </span>
        {sheet.beingRead && <span className={`badge ${sheet.revealed ? "tone-done" : "tone-reading"}`}>{sheet.revealed ? "Revealed" : "Being read"}</span>}
      </div>
      <div className="paper">
        {rows.map((row, r) => (
          <div key={r} className="paper-row">
            {row.map((cell, c) => {
              const mine = focus !== null && cell.writerId === focus;
              const cls = [
                "paper-cell",
                cell.word === undefined ? "blank" : "",
                cell.folded ? "folded" : "",
                cell.visible ? "visible" : "",
                cell.pending ? "pending" : "",
                mine ? "mine" : "",
              ].join(" ");
              return (
                <div
                  key={c}
                  className={cls}
                  title={`${cell.word === undefined ? "Unwritten" : `"${cell.word}"`} · ${cell.word === undefined ? "to be written" : "written"} by ${nameOf(cell.writerId)}${cell.folded ? " · folded away from holder" : ""}${cell.visible ? " · the only word the holder can see" : ""}`}
                >
                  <span className="word">{cell.word ?? (cell.pending ? "…" : "")}</span>
                  <span className="writer">{nameOf(cell.writerId)}</span>
                </div>
              );
            })}
          </div>
        ))}
        <div className="paper-answer">
          <span className="answer-label">Answer</span>
          {sheet.answer ?? <span className="muted">not written yet</span>}
        </div>
      </div>
    </article>
  );
}
