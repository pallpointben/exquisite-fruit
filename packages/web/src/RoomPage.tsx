import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cellPass, MAX_ANSWER_LENGTH, MAX_NAME_LENGTH, MAX_WORD_LENGTH, MIN_PLAYERS, passSlots, QUESTION_STARTERS, WRITERS, type RevealedSheet, type View } from "@exquisite-fruit/core";
import type { ClientMessage } from "@exquisite-fruit/protocol";
import { apiUrl } from "./api.ts";
import { handClasses, handOf } from "./hands.ts";
import { Grid, Pile, type Cell, type FoldedRow } from "./Paper.tsx";
import { Seating, type SeatingProps } from "./Seating.tsx";
import { initSound, observeSound, type Snapshot } from "./sound.ts";
import { IconButton, icons, Tools } from "./Tools.tsx";
import { countEvent } from "./analytics.ts";
import { useRoom } from "./useRoom.ts";

type Send = (message: ClientMessage) => void;
type GameView = Exclude<View, { phase: "lobby" }>;
type Phase<P extends View["phase"]> = Extract<View, { phase: P }>;

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const numberWord = (n: number) => NUMBERS[n] ?? String(n);
const ordinal = (n: number) => ORDINALS[n - 1] ?? `${n}th`;

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Counts each game once, from the host's browser. */
function countGame(prev: View | undefined, next: View): void {
  if (!prev || next.hostId !== next.you) return;
  if (prev.phase !== "writing" && next.phase === "writing") countEvent("game-started");
  if (prev.phase === "reading" && next.phase === "finished") countEvent("game-finished");
}

export function RoomPage({ code, joinAs, onExit }: { code: string; joinAs?: string; onExit: () => void }) {
  const room = useRoom(code, joinAs);

  useEffect(() => initSound(), []);

  const prevSnap = useRef<Snapshot | null>(null);
  const freshConnection = useRef(true);
  useEffect(() => {
    if (room.connected) freshConnection.current = true;
  }, [room.connected]);
  useEffect(() => {
    const view = room.view;
    if (!view) return;
    const snap: Snapshot = { view, online: room.online };
    // The first view after a connect or reconnect is a silent baseline.
    if (freshConnection.current) freshConnection.current = false;
    else {
      observeSound(prevSnap.current, snap);
      countGame(prevSnap.current?.view, view);
    }
    prevSnap.current = snap;
    // online always arrives together with the view it belongs to.
  }, [room.view]);

  useEffect(() => {
    if (room.left) onExit();
  }, [room.left, onExit]);

  const status = room.error ?? (!room.connected ? (room.view ? "Reconnecting…" : "Connecting…") : null);
  const notice = status && (
    <p role={room.error ? "alert" : "status"} className="small alert">
      {status}
    </p>
  );

  if (room.roomNotFound) {
    return (
      <main className="screen">
        <div className="meta">
          <span>Room {code}</span>
          <Tools />
        </div>
        <p className="note">There is no room {code}.</p>
        <div className="spacer" />
        <div className="below">
          <button className="act primary" onClick={onExit}>Home</button>
        </div>
      </main>
    );
  }
  if (room.needsName) return <JoinRoom code={code} notice={notice} send={room.send} onCancel={onExit} />;
  if (!room.view) {
    return (
      <main className="screen">
        <div className="meta">
          <span>Room {code}</span>
          <Tools />
        </div>
        {notice}
      </main>
    );
  }
  if (room.view.phase === "lobby") {
    return <Lobby code={code} view={room.view} online={room.online} notice={notice} send={room.send} />;
  }
  return <Game code={code} view={room.view} online={room.online} notice={notice} send={room.send} />;
}

function Screen({ overview = false, children }: { overview?: boolean; children: ReactNode }) {
  return <main className={overview ? "screen overview" : "screen"}>{children}</main>;
}

function Notepad({ children }: { children: ReactNode }) {
  return (
    <div className="padwrap">
      <div className="notepad">
        <div className="coils">
          {Array.from({ length: 15 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        {children}
      </div>
      <svg className="pen" viewBox="0 0 230 26" aria-hidden="true">
        <defs>
          <linearGradient id="barrel" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3b4558" />
            <stop offset=".35" stopColor="#1d2433" />
            <stop offset="1" stopColor="#0f141e" />
          </linearGradient>
          <linearGradient id="metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#eef0f2" />
            <stop offset=".5" stopColor="#a7adb5" />
            <stop offset="1" stopColor="#6f757d" />
          </linearGradient>
        </defs>
        <path d="M2 13 L26 7 L26 19 Z" fill="url(#metal)" />
        <rect x="24" y="6" width="34" height="14" rx="3" fill="url(#metal)" />
        <rect x="54" y="4" width="160" height="18" rx="8" fill="url(#barrel)" />
        <rect x="196" y="4.5" width="30" height="17" rx="8" fill="url(#metal)" />
        <rect x="140" y="1" width="80" height="5" rx="2.5" fill="url(#metal)" />
      </svg>
    </div>
  );
}

function Invite({ code }: { code: string }) {
  const link = `${location.host}${import.meta.env.BASE_URL}?room=${code}`;
  const [copied, setCopied] = useState(false);
  function copy() {
    void navigator.clipboard?.writeText(`${location.protocol}//${link}`).then(() => setCopied(true));
  }
  return (
    <div className="inv">
      Invite <span>{link}</span>
      <button className="mini" type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

/** Asks for a name, then creates a room with this person as host. */
export function NewRoom({ onEnter, onCancel }: { onEnter: (code: string, name: string) => void; onCancel: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function join(name: string) {
    if (!name.trim()) return setError("Name is required");
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(apiUrl("/rooms"), { method: "POST" });
      if (!response.ok) throw new Error(await response.text());
      const { code } = (await response.json()) as { code: string };
      countEvent("room-created");
      onEnter(code, name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  const notice = error && <p role="alert" className="small alert">{error}</p>;
  return <JoinScreen code={null} hand={handClasses(0)} notice={notice} busy={busy} onJoin={join} onCancel={onCancel} />;
}

function JoinRoom({ code, notice, send, onCancel }: { code: string; notice: ReactNode; send: Send; onCancel: () => void }) {
  const [hand, setHand] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl(`/rooms/${encodeURIComponent(code)}`))
      .then((response) => (response.ok ? (response.json() as Promise<{ hand: number }>) : null))
      .then((body) => !cancelled && setHand(body?.hand ?? 0))
      .catch(() => !cancelled && setHand(0));
    return () => {
      cancelled = true;
    };
  }, [code]);
  if (hand === null) return null;
  return (
    <JoinScreen code={code} hand={handClasses(hand)} notice={notice} onJoin={(name) => send({ type: "join", name })} onCancel={onCancel} />
  );
}

function JoinScreen({ code, hand, notice, busy = false, onJoin, onCancel }: {
  code: string | null;
  hand: string;
  notice: ReactNode;
  busy?: boolean;
  onJoin: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    onJoin(name);
  }
  return (
    <Screen>
      <form onSubmit={submit} style={{ display: "contents" }}>
        <div className="meta">
          <span>{code ? `Room ${code}` : "New room"}</span>
          <Tools />
        </div>
        {notice}
        <p className="note">Write your name to join.</p>
        <Notepad>
          {code && <Invite code={code} />}
          <ol className="signup">
            <li>
              <input className={`h ${hand}`} aria-label="Your name" maxLength={MAX_NAME_LENGTH} value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" />
            </li>
            {Array.from({ length: MIN_PLAYERS - 1 }, (_, i) => (
              <li key={i} />
            ))}
          </ol>
        </Notepad>
        <div className="spacer" />
        <div className="below">
          <button className="act primary" type="submit" disabled={busy}>Join</button>
          <button className="act" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </Screen>
  );
}

function StartButtons({ view, send, label }: { view: View; send: Send; label: string }) {
  const missing = MIN_PLAYERS - view.players.filter((p) => !p.bot).length;
  return (
    <>
      <button className={missing > 0 ? "act" : "act primary"} onClick={() => send({ type: "start" })} disabled={missing > 0}>
        {label}
      </button>
      {missing > 0 && (
        <button className="act primary" onClick={() => send({ type: "start", fillWithBots: true })}>
          {label === "Start game" ? "Start" : label} with {missing} {missing === 1 ? "bot" : "bots"}
        </button>
      )}
    </>
  );
}

function Lobby({ code, view, online, notice, send }: { code: string; view: Phase<"lobby">; online: string[]; notice: ReactNode; send: Send }) {
  const isHost = view.you === view.hostId;
  const hostName = view.players.find((p) => p.id === view.hostId)?.name ?? "the host";
  const missing = MIN_PLAYERS - view.players.length;
  const needed =
    missing <= 0
      ? ""
      : `${capitalize(numberWord(missing))} more ${missing === 1 ? "person is" : "people are"} needed, or ${isHost ? "fill" : `${hostName} can fill`} the open seats with bots.`;
  const message = isHost ? needed : `Waiting for ${hostName} to start.${needed && ` ${needed}`}`;
  const lines = Math.max(MIN_PLAYERS, view.players.length);

  return (
    <Screen>
      <div className="meta">
        <span>Room {code}</span>
        <Tools>
          <span>{missing > 0 ? `${view.players.length} of ${MIN_PLAYERS} needed` : `${view.players.length} at the table`}</span>
        </Tools>
      </div>
      {notice}
      {message && <p className="note">{message}</p>}
      <Notepad>
        <Invite code={code} />
        <ol className="signup">
          {Array.from({ length: lines }, (_, i) => {
            const p = view.players[i];
            if (!p) return <li key={i} />;
            const away = !p.bot && !online.includes(p.id);
            const notes = [p.id === view.you && "you", p.id === view.hostId && "host", away && "away"].filter(Boolean);
            return (
              <li key={p.id} className={away ? "away" : undefined}>
                <span className={`h ${handOf(view.players, p.id)}`}>{p.name}</span>
                {notes.length > 0 && <span className="note2">{notes.join(", ")}</span>}
              </li>
            );
          })}
        </ol>
      </Notepad>
      <div className="spacer" />
      <div className="below">
        {isHost && <StartButtons view={view} send={send} label="Start game" />}
        <button className="mini" style={{ alignSelf: "flex-start" }} onClick={() => send({ type: "leave" })}>Leave room</button>
      </div>
    </Screen>
  );
}

interface Ctx {
  code: string;
  view: GameView;
  send: Send;
  n: number;
  me: number;
  isHost: boolean;
  nameOf: (id: string) => string;
  nameAt: (seat: number) => string;
  hand: (id: string) => string;
  isBot: (id: string) => boolean;
  openTable: () => void;
}

function Game({ code, view, online, notice, send }: { code: string; view: GameView; online: string[]; notice: ReactNode; send: Send }) {
  const [tableOpen, setTableOpen] = useState(false);
  const n = view.seating.length;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? "Someone";
  const isBot = (id: string) => view.players.some((p) => p.id === id && p.bot);
  const ctx: Ctx = {
    code,
    view,
    send,
    n,
    me: Math.max(view.seating.indexOf(view.you), 0),
    isHost: view.you === view.hostId,
    nameOf,
    nameAt: (seat) => nameOf(view.seating[((seat % n) + n) % n]!),
    hand: (id) => handOf(view.players, id),
    isBot,
    openTable: () => setTableOpen(true),
  };
  const away = view.seating.filter((id) => !isBot(id) && !online.includes(id));

  return (
    <>
      <GameScreen ctx={ctx} notice={notice} away={away} />
      {tableOpen && <TableModal ctx={ctx} away={away} onClose={() => setTableOpen(false)} />}
    </>
  );
}

function GameScreen({ ctx, notice, away }: { ctx: Ctx; notice: ReactNode; away: string[] }) {
  const { view } = ctx;
  switch (view.phase) {
    case "writing":
      return view.task ? (
        <Writing key={`${view.task.step}:${view.task.answerBy}`} ctx={ctx} view={view} notice={notice} />
      ) : (
        <Waiting ctx={ctx} view={view} notice={notice} />
      );
    case "ready":
      return <Ready ctx={ctx} view={view} notice={notice} away={away} />;
    case "reading":
      return <Reading ctx={ctx} view={view} notice={notice} away={away} />;
    case "finished":
      return <Finished ctx={ctx} view={view} notice={notice} away={away} />;
  }
}

/** What the table looks like right now, for the Table modal and the overview screens. */
function tableProps(ctx: Ctx, away: string[]): SeatingProps {
  const { view, n, me, nameAt } = ctx;
  const seatOf = (id: string) => view.seating.indexOf(id);
  const props: SeatingProps = {
    names: view.seating.map((_, seat) => nameAt(seat)),
    you: me,
    away: away.map(seatOf),
  };
  switch (view.phase) {
    case "writing": {
      const sheets: SeatingProps["sheets"] = {};
      const piles: SeatingProps["piles"] = {};
      view.table.forEach((s, seat) => {
        if (s.writing) sheets[seat] = "held";
        if (s.pile) piles[seat] = s.pile;
      });
      return { ...props, sheets, piles };
    }
    case "ready": {
      const first = seatOf(view.firstReaderId);
      const sheets = Object.fromEntries(view.seating.map((_, seat) => [seat, "folded" as const]));
      return { ...props, sheets, labels: { [first]: "reads first" }, lit: [first] };
    }
    case "reading": {
      const first = seatOf(view.firstReaderId);
      const reader = seatOf(view.readerId);
      const guesser = seatOf(view.guesserId);
      const sheets: SeatingProps["sheets"] = {};
      for (let t = view.turn; t < n; t++) {
        sheets[(first + t) % n] = t === view.turn ? "held" : "folded";
      }
      if (view.revealed) delete sheets[reader];
      return {
        ...props,
        sheets,
        center: view.turn + (view.revealed ? 1 : 0),
        labels: { [reader]: "reading", [guesser]: "guessing" },
        lit: [reader, guesser],
      };
    }
    case "finished":
      return { ...props, center: n };
  }
}

function Meta({ ctx, extra }: { ctx: Ctx; extra?: string }) {
  return (
    <div className="meta">
      <span>
        Room {ctx.code}
        {extra && ` · ${extra}`}
      </span>
      <Tools>
        <button className="mini" type="button" onClick={ctx.openTable}>Table</button>
      </Tools>
    </div>
  );
}

function TableModal({ ctx, away, onClose }: { ctx: Ctx; away: string[]; onClose: () => void }) {
  const { view, isHost, nameOf, send } = ctx;
  const replace = (id: string) => {
    if (confirm(`Replace ${nameOf(id)} with a bot? They will be out of this game for good.`)) {
      send({ type: "replaceWithBot", playerId: id });
    }
  };
  const replaceable = isHost && view.phase !== "finished" ? away.filter((id) => id !== view.you) : [];
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="modal" role="dialog" aria-label="Table">
        <div className="meta">
          <span>Table</span>
          <button className="mini" onClick={onClose}>Close</button>
        </div>
        <Seating {...tableProps(ctx, away)} />
        {replaceable.map((id) => (
          <div key={id} className="replace">
            <span>{nameOf(id)} is away.</span>
            <button className="mini" onClick={() => replace(id)}>Replace with a bot</button>
          </div>
        ))}
      </div>
    </>
  );
}

const outgoing = (ctx: Ctx, view: Phase<"writing">) => view.table[(ctx.me + 1) % ctx.n]!.pile;

function Writing({ ctx, view, notice }: { ctx: Ctx; view: Phase<"writing">; notice: ReactNode }) {
  const task = view.task!;
  const { me, n, nameAt, hand, send } = ctx;
  const [words, setWords] = useState<string[]>(() => Array(task.wordCount).fill(""));
  const [answer, setAnswer] = useState("");
  const wordInputs = useRef<(HTMLInputElement | null)[]>([]);
  const mine = hand(view.you);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (task.step === 0) send({ type: "submitAnswer", answer });
    else if (!badStart) send({ type: "submitWords", words });
  }

  const cells: Cell[] = [];
  let folded: FoldedRow[] = [];
  let badStart = false;
  let answerCell: Cell;
  if (task.step === 0) {
    answerCell = {
      you: true,
      input: true,
      content: <input className={`h ${mine}`} aria-label="Answer" maxLength={MAX_ANSWER_LENGTH} value={answer} onChange={(e) => setAnswer(e.target.value)} autoFocus autoComplete="off" />,
    };
  } else {
    const { start, count } = passSlots(task.step);
    const sheetSeat = view.seating.indexOf(task.answerBy!);
    const writerHand = (cell: number) => hand(view.seating[(sheetSeat + cellPass(cell)) % n]!);
    const foldedRows = task.step >= 2 ? task.step - 1 : 0;
    folded = Array.from({ length: foldedRows }, (_, r) => ({
      hands: [writerHand(2 * r), writerHand(2 * r + 1)],
      seed: `${task.answerBy}${r}`,
    }));
    if (task.visibleWord !== null) {
      cells[start - 1] = { content: <span className={`h ${hand(task.visibleWordBy!)}`}>{task.visibleWord}</span> };
    }
    const first = task.step === 1;
    const last = task.step === WRITERS;
    badStart = first && !QUESTION_STARTERS.some((q) => q.toLowerCase() === words[0]!.toLowerCase());
    // Words are single, the question starts with a capital, and its question mark is already written.
    const tidy = (value: string, k: number) => {
      let word = value.replace(/\s/g, "");
      if (first && k === 0) word = word.charAt(0).toUpperCase() + word.slice(1);
      if (last && k === count - 1) word = word.replace(/\?/g, "");
      return word;
    };
    for (let k = 0; k < count; k++) {
      const input = (
        <input
          className={`h ${mine}`}
          aria-label={`Word ${k + 1} of ${count}`}
          maxLength={MAX_WORD_LENGTH}
          value={words[k]}
          ref={(el) => {
            wordInputs.current[k] = el;
          }}
          onChange={(e) => {
            const value = e.target.value;
            setWords((prev) => prev.map((w, j) => (j === k ? tidy(value, k) : w)));
            if (/\s/.test(value) && k < count - 1) wordInputs.current[k + 1]?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && words[k] === "" && k > 0) {
              e.preventDefault();
              const prev = wordInputs.current[k - 1];
              prev?.focus();
              prev?.setSelectionRange(prev.value.length, prev.value.length);
            } else if (e.key === "Enter") {
              const empty = words.findIndex((w) => w === "");
              if (empty !== -1) {
                e.preventDefault();
                wordInputs.current[empty]?.focus();
              }
            }
          }}
          autoFocus={k === 0}
          autoComplete="off"
          autoCapitalize={first && k === 0 ? "sentences" : "off"}
          list={first && k === 0 ? "starters" : undefined}
        />
      );
      cells[start + k] = {
        you: true,
        input: true,
        content:
          last && k === count - 1 ? (
            <label className="qmark">
              {input}
              <span className={`h ${mine}`}>?</span>
            </label>
          ) : (
            input
          ),
      };
    }
    answerCell = { content: <span className={`h ${hand(task.answerBy!)}`}>{task.answer}</span> };
  }

  const label =
    task.step === 0 ? `Pass to ${nameAt(me + 1)}` : task.step === WRITERS ? "Finish the question" : `Fold and pass to ${nameAt(me + 1)}`;

  return (
    <Screen>
      <form onSubmit={submit} style={{ display: "contents" }}>
        <Meta ctx={ctx} extra={task.step === 0 ? "Your answer" : `Pass ${task.step} of ${WRITERS}`} />
        {notice}
        {task.step === 0 && <p className="note">Write an answer on your sheet. The others will write a question for it, one word each.</p>}
        {task.step === 1 && (
          <>
            <p className="note">Start the question with {QUESTION_STARTERS.slice(0, -1).join(", ")} or {QUESTION_STARTERS.at(-1)}.</p>
            <datalist id="starters">
              {QUESTION_STARTERS.map((q) => (
                <option key={q} value={q} />
              ))}
            </datalist>
          </>
        )}
        <div className="deskrow">
          <Pile side="out" count={outgoing(ctx, view)} />
          <Pile side="in" count={view.table[me]!.pile} />
          <Grid cells={cells} folded={folded} answer={answerCell} />
        </div>
        <div className="spacer" />
        <div className="below">
          <button className="act primary" type="submit" disabled={badStart}>{label}</button>
        </div>
      </form>
    </Screen>
  );
}

function Waiting({ ctx, view, notice }: { ctx: Ctx; view: Phase<"writing">; notice: ReactNode }) {
  return (
    <Screen>
      <Meta ctx={ctx} />
      {notice}
      <div className="deskrow">
        <Pile side="out" count={outgoing(ctx, view)} />
        <div className="slot">
          <p className="waitmsg">
            {view.finished
              ? "You've written on every sheet that comes to you. Waiting for the others to finish."
              : view.unanswered.length
                ? `Waiting for ${listNames(view.unanswered.map(ctx.nameOf))} to write ${view.unanswered.length === 1 ? "an answer" : "their answers"}. Questions start once every answer is written.`
                : `Waiting for ${ctx.nameAt(ctx.me - 1)} to pass you a sheet.`}
          </p>
        </div>
      </div>
    </Screen>
  );
}

const HOW_READING_WORKS =
  "Each sheet sits folded in front of whoever wrote its last word. That person reads it aloud to the player on their left, who hasn't seen it, and they guess the answer.";

function Ready({ ctx, view, notice, away }: { ctx: Ctx; view: Phase<"ready">; notice: ReactNode; away: string[] }) {
  const { me, n, nameAt, nameOf, isHost, send } = ctx;
  const place = (me - view.seating.indexOf(view.firstReaderId) + n) % n;
  return (
    <Screen overview>
      <div className="meta">
        <span>Room {ctx.code}</span>
        <Tools>
          <span>All {n} sheets finished</span>
        </Tools>
      </div>
      {notice}
      <p className="lead">Every question is written. Now they get read aloud.</p>
      <p className="note" style={{ marginBottom: 6 }}>
        {HOW_READING_WORKS} {view.firstReaderId === view.you ? "You go" : `${nameOf(view.firstReaderId)} goes`} first, then it goes
        clockwise.
      </p>
      <Seating {...tableProps(ctx, away)} />
      <div className="spacer" />
      <div className="below">
        <p className="print">
          You read {ordinal(place + 1)}, to {nameAt(me + 1)}.
        </p>
        {isHost ? (
          <button className="act primary" onClick={() => send({ type: "startReading" })}>Start reading</button>
        ) : (
          <p className="small" style={{ margin: 0 }}>
            Waiting for {nameOf(view.hostId)} to start the reading.
          </p>
        )}
      </div>
    </Screen>
  );
}

function Guess({ ctx, view }: { ctx: Ctx; view: Phase<"reading"> }) {
  if (!view.guess) return null;
  return (
    <p className="print guess">
      <span className="small">{ctx.nameOf(view.guesserId)} guessed</span>{" "}
      <span className={`h ${ctx.hand(view.guesserId)}`}>{view.guess}</span>
    </p>
  );
}

function Reading({ ctx, view, notice, away }: { ctx: Ctx; view: Phase<"reading">; notice: ReactNode; away: string[] }) {
  const { n, nameOf, nameAt, hand, isBot, isHost, send } = ctx;
  const sheetLabel = `Sheet ${view.turn + 1} of ${n}`;
  const isReader = view.readerId === view.you;
  const isGuesser = view.guesserId === view.you;
  const runsTurn = isReader || (isBot(view.readerId) && isHost);
  const reader = nameOf(view.readerId);
  const guesser = nameOf(view.guesserId);

  if (view.sheet) {
    const sheet = view.sheet;
    const cells: Cell[] = sheet.words.map((word, i) => ({
      content: <span className={`h ${hand(sheet.writers[i]!)}`}>{word}</span>,
      by: view.revealed ? nameOf(sheet.writers[i]!) : undefined,
      you: isReader && !view.revealed && sheet.writers[i] === view.you,
    }));
    const showAnswer = view.revealed && sheet.answer !== null;
    const last = view.turn === n - 1;
    const nextSeat = view.seating.indexOf(view.readerId) + 1;
    return (
      <Screen>
        <Meta ctx={ctx} extra={sheetLabel} />
        {notice}
        {!view.revealed && (
          <p className="lead" style={{ marginTop: 0 }}>
            {isReader
              ? `Your turn. Read this aloud to ${guesser}.`
              : isGuesser
                ? `${reader} is reading you a question.`
                : `${reader} is reading a question to ${guesser}.`}
          </p>
        )}
        <Grid
          creased
          cells={cells}
          answer={showAnswer ? { content: <span className={`h ${hand(sheet.answerBy)}`}>{sheet.answer}</span>, by: nameOf(sheet.answerBy) } : undefined}
          answerFolded={showAnswer ? undefined : { hand: hand(sheet.answerBy), seed: sheet.answerBy }}
        />
        <div className="spacer" />
        <div className="below">
          {!view.revealed && (
            <p className="small" style={{ margin: 0 }}>
              The answer is folded under. {runsTurn ? `Reveal it once ${guesser} has guessed.` : `It gets revealed once ${guesser} has guessed.`}
            </p>
          )}
          <Guess ctx={ctx} view={view} />
          {view.revealed && (
            <p className="small" style={{ margin: 0 }}>
              {last ? "That was the last sheet." : `Next, ${nameAt(nextSeat)} reads to ${nameAt(nextSeat + 1)}.`}
            </p>
          )}
          {runsTurn &&
            (view.revealed ? (
              <button className="act primary" onClick={() => send({ type: "next" })}>
                {last ? "Finish the game" : `Next reader: ${nameAt(nextSeat)}`}
              </button>
            ) : (
              <button className="act primary" onClick={() => send({ type: "reveal" })}>Reveal to everyone</button>
            ))}
        </div>
      </Screen>
    );
  }

  const read = view.turn;
  const first = view.seating.indexOf(view.firstReaderId);
  const unread = Array.from({ length: n - read - 1 }, (_, i) => view.seating[(first + read + 1 + i) % n]!);
  const unreadNames = listNames(unread.map((id) => (id === view.you ? "you" : nameOf(id))));
  const status = [
    read > 0 &&
      `${capitalize(numberWord(read))} ${read === 1 ? "sheet has" : "sheets have"} been read; ${read === 1 ? "it's" : "they're"} in the middle.`,
    unread.length > 0 && `${capitalize(unreadNames)} still ${unread.length === 1 && unread[0] !== view.you ? "has theirs" : "have theirs"}.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Screen overview>
      <div className="meta">
        <span>
          Room {ctx.code} · {sheetLabel}
        </span>
        <Tools />
      </div>
      {notice}
      <p className="lead">{isGuesser ? `${reader} is reading you a question.` : `${reader} is reading a question to ${guesser}.`}</p>
      <p className="note" style={{ marginBottom: 6 }}>
        {isGuesser ? "Listen, then guess the answer out loud. You haven't seen this sheet." : status}
      </p>
      <Seating {...tableProps(ctx, away)} />
      <div className="spacer" />
      <div className="below">
        <Guess ctx={ctx} view={view} />
      </div>
    </Screen>
  );
}

/** A finished sheet unfolded: every word and the answer, each with who wrote it. */
function OpenSheet({ ctx, sheet }: { ctx: Ctx; sheet: RevealedSheet }) {
  const { hand, nameOf } = ctx;
  return (
    <Grid
      creased
      cells={sheet.words.map((word, i) => ({
        content: <span className={`h ${hand(sheet.writers[i]!)}`}>{word}</span>,
        by: nameOf(sheet.writers[i]!),
      }))}
      answer={{ content: <span className={`h ${hand(sheet.answerBy)}`}>{sheet.answer}</span>, by: nameOf(sheet.answerBy) }}
    />
  );
}

function LookBack({ ctx, view, onClose }: { ctx: Ctx; view: Phase<"finished">; onClose: () => void }) {
  const { n, nameOf } = ctx;
  const name = (id: string) => (id === view.you ? "you" : nameOf(id));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <Screen>
      <div className="meta">
        <span>
          Room {ctx.code} · All {n} sheets
        </span>
        <Tools>
          <button className="mini" type="button" onClick={onClose}>Back to the table</button>
        </Tools>
      </div>
      <div className="lookback">
        {view.sheets.map((sheet) => {
          const readerId = sheet.writers.at(-1)!;
          const guesserId = view.seating[(view.seating.indexOf(readerId) + 1) % n]!;
          return (
            <figure key={sheet.answerBy}>
              <figcaption>
                {capitalize(name(readerId))} read to {name(guesserId)}
              </figcaption>
              <OpenSheet ctx={ctx} sheet={sheet} />
            </figure>
          );
        })}
      </div>
    </Screen>
  );
}

function Finished({ ctx, view, notice, away }: { ctx: Ctx; view: Phase<"finished">; notice: ReactNode; away: string[] }) {
  const { isHost, nameOf, send } = ctx;
  const [looking, setLooking] = useState(false);
  if (looking) return <LookBack ctx={ctx} view={view} onClose={() => setLooking(false)} />;
  return (
    <Screen overview>
      <div className="meta">
        <span>Room {ctx.code}</span>
        <Tools>
          <span>All {ctx.n} sheets read</span>
        </Tools>
      </div>
      {notice}
      <p className="lead">Every question has been read.</p>
      <p className="note" style={{ marginBottom: 6 }}>Tap the pile in the middle to look back through the sheets.</p>
      <Seating {...tableProps(ctx, away)} onCenter={() => setLooking(true)} centerLabel="Look back through the sheets" />
      <div className="spacer" />
      <div className="below">
        {isHost ? (
          <StartButtons view={view} send={send} label="Play again" />
        ) : (
          <p className="small" style={{ margin: 0 }}>
            Waiting for {nameOf(view.hostId)} to start another game.
          </p>
        )}
        <button className="mini" style={{ alignSelf: "flex-start" }} onClick={() => send({ type: "leave" })}>Leave room</button>
      </div>
    </Screen>
  );
}
