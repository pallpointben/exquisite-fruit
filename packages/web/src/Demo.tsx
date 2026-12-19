import { useEffect, useState } from "react";
import { MIN_PLAYERS, passSlots, WRITERS } from "@exquisite-fruit/core";
import { Grid, type Cell, type FoldedRow } from "./Paper.tsx";
import { Seating, type SeatingProps } from "./Seating.tsx";
import { handClasses } from "./hands.ts";

/** A finished sheet: each word with the hand of the player who wrote it. */
export const EXAMPLE: [string, number][] = [
  ["What", 0], ["soft", 0], ["fruit", 0], ["with", 2], ["fuzzy", 2], ["fruit", 1], ["grown", 1],
  ["in", 3], ["pie", 3], ["or", 4], ["glazes", 4], ["or", 6], ["brandy", 6], ["fruit?", 5],
];
export const EXAMPLE_ANSWER: [string, number] = ["Apricot", 5];

export const word = (text: string, hand: number): Cell => ({ content: <span className={`h ${handClasses(hand)}`}>{text}</span> });

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Steps through frames on a loop, or stays on `still` when motion is reduced. */
function useFrame(durations: number[], still: number): number {
  const [frame, setFrame] = useState(() => (reducedMotion() ? still : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    const timer = setTimeout(() => setFrame((f) => (f + 1) % durations.length), durations[frame]);
    return () => clearTimeout(timer);
  }, [frame, durations]);
  return frame;
}

// Frame 0: the answer. Frames 1–7: each pass, as its writer sees the sheet. Last frame: unfolded.
const SHEET_DURATIONS = [1600, ...Array<number>(WRITERS).fill(1500), 4000];

export function SheetDemo() {
  const frame = useFrame(SHEET_DURATIONS, WRITERS + 1);
  let cells: Cell[] = [];
  let folded: FoldedRow[] = [];
  let caption = "Unfolded";
  if (frame === 0) caption = "Answer";
  else if (frame <= WRITERS) {
    const { start, count } = passSlots(frame);
    folded = Array.from({ length: frame >= 2 ? frame - 1 : 0 }, (_, r) => ({
      hands: [handClasses(EXAMPLE[2 * r]![1]), handClasses(EXAMPLE[2 * r + 1]![1])],
      seed: `demo${r}`,
    }));
    if (start > 0) cells[start - 1] = word(...EXAMPLE[start - 1]!);
    for (let k = start; k < start + count; k++) cells[k] = { ...word(...EXAMPLE[k]!), you: true };
    caption = `Pass ${frame} of ${WRITERS}`;
  } else cells = EXAMPLE.map(([text, hand]) => word(text, hand));
  return (
    <figure className="demo">
      <div className="found" aria-hidden="true">
        <Grid cells={cells} folded={folded} answer={word(...EXAMPLE_ANSWER)} />
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

const NAMES = ["You", "Ava", "Raj", "Kim", "Leo", "Mia", "Sam", "Zoe", "Ben", "Ivy", "Max"].slice(0, MIN_PLAYERS);
const n = NAMES.length;
const everySeat = <T,>(value: T): Record<number, T> => Object.fromEntries(NAMES.map((_, seat) => [seat, value]));

const TABLE_FRAMES: { caption: string; props: Partial<SeatingProps>; ms: number }[] = [
  { caption: "Everyone writes on a sheet", props: { sheets: everySeat("held" as const) }, ms: 1800 },
  { caption: "Sheets pass clockwise", props: { piles: everySeat(1) }, ms: 1400 },
  { caption: "Everyone writes on a sheet", props: { sheets: everySeat("held" as const) }, ms: 1400 },
  { caption: "Sheets pass clockwise", props: { piles: everySeat(1) }, ms: 1400 },
  { caption: "All sheets finished", props: { sheets: everySeat("folded" as const), labels: { 0: "reads first" }, lit: [0] }, ms: 2000 },
  ...[0, 1, 2].map((t) => ({
    caption: "Reading aloud",
    props: {
      sheets: Object.fromEntries(
        Array.from({ length: n - t }, (_, k) => [(t + k) % n, k === 0 ? ("held" as const) : ("folded" as const)]),
      ),
      labels: { [t]: "reading", [(t + 1) % n]: "guessing" },
      lit: [t, (t + 1) % n],
      center: t,
    },
    ms: 1800,
  })),
];
const TABLE_DURATIONS = TABLE_FRAMES.map((f) => f.ms);

export function TableDemo() {
  const frame = useFrame(TABLE_DURATIONS, 5);
  const { caption, props } = TABLE_FRAMES[frame]!;
  return (
    <figure className="demo">
      <div aria-hidden="true">
        <Seating names={NAMES} you={0} {...props} />
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
