import { useState, type FormEvent, type ReactNode } from "react";
import { passSlots, QUESTION_WORDS, type RevealedSheet, type WritingTask } from "@exquisite-fruit/core";

function SheetTable({ cells, answer }: { cells: ReactNode[]; answer: ReactNode }) {
  const rows = Array.from({ length: QUESTION_WORDS / 2 }, (_, r) => [cells[2 * r], cells[2 * r + 1]]);
  return (
    <table>
      <tbody>
        {rows.map(([left, right], r) => (
          <tr key={r}>
            <td>{left}</td>
            <td>{right}</td>
          </tr>
        ))}
        <tr>
          <td colSpan={2}>{answer}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function RevealedSheetTable({ sheet, showAnswer }: { sheet: RevealedSheet; showAnswer: boolean }) {
  return <SheetTable cells={sheet.words} answer={showAnswer ? sheet.answer : null} />;
}

export function AnswerForm({ onSubmit }: { onSubmit: (answer: string) => void }) {
  const [answer, setAnswer] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(answer);
  }
  return (
    <form onSubmit={submit}>
      <label>
        Answer <input value={answer} onChange={(e) => setAnswer(e.target.value)} />
      </label>
      <button type="submit">Submit</button>
    </form>
  );
}

export function WritingForm({
  pass,
  task,
  onSubmit,
}: {
  pass: number;
  task: WritingTask;
  onSubmit: (words: string[]) => void;
}) {
  const { start, count } = passSlots(pass);
  const [words, setWords] = useState<string[]>(() => Array(count).fill(""));

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(words);
  }

  const cells: ReactNode[] = Array.from({ length: QUESTION_WORDS }, (_, i) => {
    if (i === start - 1) return task.visibleWord;
    const k = i - start;
    if (k < 0 || k >= count) return null;
    return (
      <input
        aria-label={`Word ${k + 1} of ${count}`}
        value={words[k]}
        onChange={(e) => setWords((prev) => prev.map((w, j) => (j === k ? e.target.value : w)))}
      />
    );
  });

  return (
    <form onSubmit={submit}>
      <p>Write {count === 1 ? "the final word" : `the next ${count} words`} of a question whose answer is below. One word per cell.</p>
      <SheetTable cells={cells} answer={task.answer} />
      <button type="submit">Submit</button>
    </form>
  );
}
