import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

export interface SeatingProps {
  /** Names in clockwise seat order. */
  names: string[];
  /** Your seat, drawn nearest you at the bottom. */
  you: number;
  /** Words shown under a seat's name, e.g. "reading". */
  labels?: Record<number, string>;
  lit?: number[];
  sheets?: Record<number, "held" | "folded">;
  /** Sheets waiting for a seat, piled between it and the seat before it. */
  piles?: Record<number, number>;
  /** Read sheets in the middle of the table. */
  center?: number;
  away?: number[];
  /** Makes the pile in the middle a button. */
  onCenter?: () => void;
  centerLabel?: string;
}

/** Room each seat needs along the ring of chairs before the table stretches into a longer stadium shape. */
const SEAT_SPACING = 64;
const CHAIR_OFFSET = 22;
const NAME_OFFSET = 44;
/** Space above and below the table, and beside it for names. */
const MARGIN = 84;
const SIDE_MARGIN = 100;

/**
 * A stadium-shaped table: semicircles of radius r joined by straight sides of length `straight`.
 * Seats are spread evenly along the ring of chairs, clockwise from the bottom centre.
 */
function stadium(cx: number, cy: number, r: number, straight: number) {
  const h = straight / 2;
  const ring = r + CHAIR_OFFSET;
  const quarter = (Math.PI * ring) / 2;
  const perimeter = 4 * quarter + 2 * straight;
  /** Point `d` px outside the table edge (inside if negative) at fraction t of the way round, and the outward angle in degrees. */
  return (t: number, d: number): { x: number; y: number; angle: number } => {
    let s = (((t % 1) + 1) % 1) * perimeter;
    const arc = (centreY: number, from: number, length: number) => {
      const a = from + (length / ring) * (180 / Math.PI);
      const rad = (a * Math.PI) / 180;
      return { x: cx + (r + d) * Math.cos(rad), y: centreY + (r + d) * Math.sin(rad), angle: a };
    };
    if (s < quarter) return arc(cy + h, 90, s);
    s -= quarter;
    if (s < straight) return { x: cx - r - d, y: cy + h - s, angle: 180 };
    s -= straight;
    if (s < 2 * quarter) return arc(cy - h, 180, s);
    s -= 2 * quarter;
    if (s < straight) return { x: cx + r + d, y: cy - h + s, angle: 360 };
    return arc(cy + h, 0, s - straight);
  };
}

const CENTER_X = [-6, 5, -2, 7, -4, 2, 0, -7, 4];
const CENTER_Y = [3, -4, 6, 1, -6, 4, -2, 0, 5];
const CENTER_ROT = [-14, 9, -4, 18, -22, 6, 12, -9, 25];

export function Seating({ names, you, labels = {}, lit = [], sheets = {}, piles = {}, center = 0, away = [], onCenter, centerLabel }: SeatingProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const n = names.length;
  const r = size ? Math.max(Math.min(size.w / 2 - SIDE_MARGIN, size.h / 2 - MARGIN), 40) : 0;
  const straight = Math.max(0, (n * SEAT_SPACING - 2 * Math.PI * (r + CHAIR_OFFSET)) / 2);
  const height = size ? Math.max(size.h, 2 * r + straight + 2 * MARGIN) : 0;

  // A long table starts scrolled to your seat at the bottom.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && height > (size?.h ?? 0)) el.scrollTop = el.scrollHeight;
  }, [height > (size?.h ?? 0)]);

  if (!size) return <div className="seating" ref={ref} />;

  const cx = size.w / 2;
  const cy = height / 2;
  const place = stadium(cx, cy, r, straight);
  const rel = (seat: number) => (seat - you + n) % n;
  const point = (k: number, d: number) => place(k / n, d);
  const at = (x: number, y: number, rotate = 0): CSSProperties => ({
    left: x,
    top: y,
    transform: `translate(-50%, -50%) rotate(${rotate}deg)`,
  });

  return (
    <div className="seating" ref={ref}>
      <div className="seating-in" style={{ height }}>
        {names.map((_, seat) => {
          const { x, y, angle } = point(rel(seat), CHAIR_OFFSET);
          const classes = ["chair", seat === you && "you", lit.includes(seat) && "on"].filter(Boolean).join(" ");
          return <div key={`c${seat}`} className={classes} style={at(x, y, angle + 90)} />;
        })}
        <div className="tabletop" style={{ left: cx - r, top: cy - straight / 2 - r, width: 2 * r, height: 2 * r + straight, borderRadius: r }} />
        {names.map((_, seat) => {
          const count = piles[seat] ?? 0;
          if (!count) return null;
          const { x, y, angle } = point(rel(seat) - 0.5, -0.42 * r);
          return (
            <div key={`p${seat}`} className="heap" style={{ left: x - 9, top: y - 12 }}>
              {Array.from({ length: count }, (_, j) => (
                <i key={j} style={{ left: j * 3, top: -j * 2, transform: `rotate(${angle - 90 + [-8, 6, -2][j % 3]!}deg)` }} />
              ))}
            </div>
          );
        })}
        {Array.from({ length: center }, (_, j) => (
          <div
            key={`m${j}`}
            className="held"
            style={at(cx + CENTER_X[j % 9]!, cy + CENTER_Y[j % 9]! + (j / Math.max(n - 1, 1) - 0.5) * straight, CENTER_ROT[j % 9]!)}
          />
        ))}
        {onCenter && center > 0 && (
          <button
            className="pilebtn"
            aria-label={centerLabel}
            title={centerLabel}
            onClick={onCenter}
            style={{ left: cx, top: cy, width: 2 * r * 0.6, height: 2 * r * 0.6 + straight }}
          />
        )}
        {names.map((_, seat) => {
          const sheet = sheets[seat];
          if (!sheet) return null;
          const { x, y, angle } = point(rel(seat), -0.2 * r);
          return (
            <div
              key={`s${seat}`}
              className={sheet === "folded" ? "held folded" : "held"}
              style={at(x, y, angle - 90 + [-5, 4, -2][seat % 3]!)}
            />
          );
        })}
        {names.map((name, seat) => {
          const { angle } = point(rel(seat), 0);
          const rad = (angle * Math.PI) / 180;
          const { x, y } = point(rel(seat), NAME_OFFSET + 10 * Math.abs(Math.sin(rad)));
          const label = labels[seat];
          // Names grow away from the table: leftwards on the left side, rightwards on the right.
          const style = { left: x, top: y, transform: `translate(${-50 + 50 * Math.cos(rad)}%, -50%)` };
          return (
            <div key={`n${seat}`} className={away.includes(seat) ? "who2 away" : "who2"} style={style}>
              {name}
              {label && (
                <small>
                  <b>{label}</b>
                </small>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
