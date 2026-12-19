import type { View } from "@exquisite-fruit/core";

export type SoundName =
  | "penWrite"
  | "paperDrop"
  | "penTick"
  | "settle"
  | "unfold"
  | "flip"
  | "gather"
  | "riffle"
  | "door";

/** Everything the sound layer needs from one server update. */
export interface Snapshot {
  view: View;
  online: string[];
}

/**
 * Which sounds a view transition should play, derived purely from the diff.
 * `prev === null` is the first view after a connect or reconnect: a silent baseline.
 */
export function soundEvents(prev: Snapshot | null, next: Snapshot): SoundName[] {
  if (!prev || same(prev, next)) return [];
  const pv = prev.view;
  const nv = next.view;
  const sounds: SoundName[] = [];
  if (pv.phase === "lobby" && nv.phase === "lobby" && nv.players.length > pv.players.length) {
    sounds.push("penTick");
  }
  if (pv.phase === "writing" && nv.phase === "writing") {
    const seat = nv.seating.indexOf(nv.you);
    // A sheet that arrives while you're waiting goes straight in front of you rather than onto the pile.
    const arrived = !pv.task && !!nv.task;
    if (arrived || (nv.table[seat]?.pile ?? 0) > (pv.table[seat]?.pile ?? 0)) sounds.push("paperDrop");
    // Your task only moves on (or clears) when you submit.
    if (pv.task && (!nv.task || nv.task.step !== pv.task.step)) sounds.push("penWrite");
  }
  if (pv.phase === "writing" && nv.phase === "ready") sounds.push("settle");
  if (
    (pv.phase === "ready" && nv.phase === "reading") ||
    (pv.phase === "reading" && nv.phase === "reading" && pv.readerId !== nv.readerId)
  ) {
    sounds.push("unfold");
  }
  if (pv.phase === "reading" && nv.phase === "reading" && !pv.revealed && nv.revealed) sounds.push("flip");
  if (pv.phase === "reading" && nv.phase === "finished") sounds.push("gather");
  if (pv.phase === "finished" && nv.phase === "writing") sounds.push("riffle");
  return sounds;
}

// Views arrive as fresh objects on every state message, even for an identical
// rebroadcast, so equality has to be by value.
function same(a: Snapshot, b: Snapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const STORAGE_KEY = "exquisite-fruit:sound";
const MASTER = 0.2;
const OFFLINE_GRACE_MS = 5000;
/** Sounds that may not repeat more often than this. */
const MIN_INTERVAL: Partial<Record<SoundName, number>> = { penTick: 1000, door: 1000 };

/** Recorded takes per sound; one is picked at random on each play. */
const WRITING = ["penWrite", "penWrite2"];
const SHUFFLE = ["gather"];
const TAKES: Record<SoundName, string[]> = {
  penWrite: WRITING,
  paperDrop: ["paperDrop", "paperDrop2"],
  penTick: WRITING,
  settle: ["settle"],
  unfold: ["unfold", "unfold2"],
  flip: ["flip", "flip2"],
  gather: SHUFFLE,
  riffle: SHUFFLE,
  door: ["door"],
};

let stored: boolean | null = null;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let listening = false;
let busyUntil = 0;
const buffers = new Map<string, AudioBuffer>();
const lastPlayedAt = new Map<SoundName, number>();
const doorTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Players currently within the offline grace window, with a door sound pending. For tests. */
export function pendingDoors(): string[] {
  return [...doorTimers.keys()];
}

export function isMuted(): boolean {
  if (stored === null) {
    const saved = localStorage.getItem(STORAGE_KEY);
    stored = saved ? saved === "off" : matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return stored;
}

export function setMuted(muted: boolean): void {
  stored = muted;
  localStorage.setItem(STORAGE_KEY, muted ? "off" : "on");
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.01);
}

/** Creates or resumes the AudioContext on the first user gesture, then starts loading the recordings. */
export function initSound(): () => void {
  if (listening) return () => {};
  listening = true;
  const unlock = () => {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = isMuted() ? 0 : MASTER;
      master.connect(ctx.destination);
      loadSamples();
    } else if (ctx.state === "suspended") {
      void ctx.resume();
    }
  };
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("keydown", unlock, true);
  return () => {
    document.removeEventListener("pointerdown", unlock, true);
    document.removeEventListener("keydown", unlock, true);
    listening = false;
  };
}

function loadSamples(): void {
  const seen = new Set<string>();
  for (const takes of Object.values(TAKES)) {
    for (const take of takes) {
      if (seen.has(take)) continue;
      seen.add(take);
      fetch(`${import.meta.env.BASE_URL}sfx/${take}.m4a`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => ctx!.decodeAudioData(data))
        .then((buffer) => buffers.set(take, buffer))
        .catch(() => {
          // A missing or broken recording just means that take plays nothing.
        });
    }
  }
}

/**
 * Plays every sound the transition calls for and runs the offline-departure
 * timers. On a baseline (prev null) it records state only: nothing plays and no
 * departures are scheduled for people who were already offline.
 */
export function observeSound(prev: Snapshot | null, next: Snapshot): void {
  if (prev) {
    for (const id of prev.online) {
      if (!next.online.includes(id) && !doorTimers.has(id)) {
        doorTimers.set(
          id,
          setTimeout(() => {
            doorTimers.delete(id);
            play("door");
          }, OFFLINE_GRACE_MS),
        );
      }
    }
    for (const id of next.online) {
      const timer = doorTimers.get(id);
      if (timer) {
        clearTimeout(timer);
        doorTimers.delete(id);
      }
    }
    for (const sound of soundEvents(prev, next)) play(sound);
  }
}

function play(name: SoundName): void {
  if (isMuted() || !ctx || !master) return;
  const takes = TAKES[name].filter((take) => buffers.has(take));
  if (!takes.length) return;
  const now = performance.now();
  if (now - (lastPlayedAt.get(name) ?? -Infinity) < (MIN_INTERVAL[name] ?? 0)) return;
  if (ctx.currentTime < busyUntil) return;
  lastPlayedAt.set(name, now);
  const take = takes[Math.floor(Math.random() * takes.length)]!;
  const buffer = buffers.get(take)!;
  const t = ctx.currentTime + 0.01;
  busyUntil = t + buffer.duration;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(master);
  src.start(t);
}
