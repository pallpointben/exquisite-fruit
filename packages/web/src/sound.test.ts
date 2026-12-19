import { afterEach, describe, expect, it, vi } from "vitest";
import type { View } from "@exquisite-fruit/core";
import { observeSound, pendingDoors, soundEvents, type Snapshot } from "./sound.ts";

const base = {
  you: "p1",
  hostId: "p1",
  players: [{ id: "p1", name: "Ann" }, { id: "p2", name: "Ben" }, { id: "p3", name: "Cy" }],
};

const task = { step: 1, answer: "an apple", answerBy: "p3", visibleWord: null, visibleWordBy: null, wordCount: 2 };

const lobby: View = { ...base, phase: "lobby" };

function writing(over: Partial<Extract<View, { phase: "writing" }>> = {}): View {
  return {
    ...base,
    phase: "writing",
    seating: ["p1", "p2", "p3"],
    task,
    finished: false,
    unanswered: [],
    table: [
      { writing: true, pile: 0, finished: false },
      { writing: true, pile: 0, finished: false },
      { writing: true, pile: 0, finished: false },
    ],
    ...over,
  };
}

const ready: View = { ...base, phase: "ready", seating: ["p1", "p2", "p3"], firstReaderId: "p1" };

function reading(over: Partial<Extract<View, { phase: "reading" }>> = {}): View {
  return {
    ...base,
    phase: "reading",
    seating: ["p1", "p2", "p3"],
    firstReaderId: "p1",
    turn: 0,
    readerId: "p1",
    guesserId: "p2",
    revealed: false,
    sheet: null,
    guess: null,
    ...over,
  };
}

const finished: View = { ...base, phase: "finished", seating: ["p1", "p2", "p3"], sheets: [] };

function snap(view: View, online: string[] = ["p1", "p2", "p3"]): Snapshot {
  return { view, online };
}

describe("soundEvents", () => {
  it("plays nothing on the first view", () => {
    expect(soundEvents(null, snap(lobby))).toEqual([]);
  });

  it("plays nothing on an identical rebroadcast", () => {
    expect(soundEvents(snap(lobby), snap(lobby))).toEqual([]);
  });

  it("plays a pen tick when someone joins the lobby", () => {
    const joined: View = { ...base, phase: "lobby", players: [...base.players, { id: "p4", name: "Dee" }] };
    expect(soundEvents(snap(lobby), snap(joined))).toEqual(["penTick"]);
  });

  it("stays silent when the lobby list changes without growing", () => {
    const renamed: View = { ...base, phase: "lobby", players: [{ id: "p1", name: "Anna" }, ...base.players.slice(1)] };
    expect(soundEvents(snap(lobby), snap(renamed))).toEqual([]);
  });

  it("plays a paper drop when a sheet lands on your pile", () => {
    const after = writing({ table: [{ writing: true, pile: 1, finished: false }, { writing: true, pile: 0, finished: false }, { writing: true, pile: 0, finished: false }] });
    expect(soundEvents(snap(writing()), snap(after))).toEqual(["paperDrop"]);
  });

  it("stays silent when another seat's pile grows", () => {
    const after = writing({ table: [{ writing: true, pile: 0, finished: false }, { writing: true, pile: 2, finished: false }, { writing: true, pile: 0, finished: false }] });
    expect(soundEvents(snap(writing()), snap(after))).toEqual([]);
  });

  it("plays a pen scratch when you submit and your task clears", () => {
    expect(soundEvents(snap(writing()), snap(writing({ task: null })))).toEqual(["penWrite"]);
  });

  it("plays a pen scratch when your task advances to the next sheet", () => {
    const next = { ...task, step: 2, answerBy: "p2" };
    expect(soundEvents(snap(writing()), snap(writing({ task: next })))).toEqual(["penWrite"]);
  });

  it("plays a paper drop when a sheet arrives while you're waiting", () => {
    expect(soundEvents(snap(writing({ task: null })), snap(writing()))).toEqual(["paperDrop"]);
  });

  it("stays silent while you wait with no task", () => {
    expect(soundEvents(snap(writing({ task: null })), snap(writing({ task: null })))).toEqual([]);
  });

  it("plays papers settling when writing becomes ready", () => {
    expect(soundEvents(snap(writing({ task: null })), snap(ready))).toEqual(["settle"]);
  });

  it("plays an unfold when reading begins", () => {
    expect(soundEvents(snap(ready), snap(reading()))).toEqual(["unfold"]);
  });

  it("plays an unfold for each next reader", () => {
    const next = reading({ turn: 1, readerId: "p2", guesserId: "p3" });
    expect(soundEvents(snap(reading()), snap(next))).toEqual(["unfold"]);
  });

  it("plays a quiet flip on reveal", () => {
    expect(soundEvents(snap(reading()), snap(reading({ revealed: true })))).toEqual(["flip"]);
  });

  it("stays silent for a guess alone", () => {
    expect(soundEvents(snap(reading()), snap(reading({ guess: "a pear" })))).toEqual([]);
  });

  it("stays silent while the same reader is still up", () => {
    expect(soundEvents(snap(reading()), snap(reading({ sheet: null })))).toEqual([]);
  });

  it("plays gather at game over", () => {
    expect(soundEvents(snap(reading({ revealed: true })), snap(finished))).toEqual(["gather"]);
  });

  it("plays a riffle when a new game starts", () => {
    expect(soundEvents(snap(finished), snap(writing()))).toEqual(["riffle"]);
  });

  it("stays silent on a transition with no sound", () => {
    expect(soundEvents(snap(lobby), snap(writing()))).toEqual([]);
  });
});

describe("observeSound departures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const id of pendingDoors()) vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  function stubBrowser() {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
  }

  it("schedules a door only after five seconds offline", () => {
    stubBrowser();
    vi.useFakeTimers();
    observeSound(snap(reading()), snap(reading(), ["p1", "p3"]));
    expect(pendingDoors()).toEqual(["p2"]);
    vi.advanceTimersByTime(4999);
    expect(pendingDoors()).toEqual(["p2"]);
    vi.advanceTimersByTime(1);
    expect(pendingDoors()).toEqual([]);
  });

  it("cancels the door when the player comes back within the window", () => {
    stubBrowser();
    vi.useFakeTimers();
    observeSound(snap(reading()), snap(reading(), ["p1", "p3"]));
    observeSound(snap(reading(), ["p1", "p3"]), snap(reading()));
    vi.advanceTimersByTime(10_000);
    expect(pendingDoors()).toEqual([]);
  });

  it("schedules nothing on a baseline", () => {
    stubBrowser();
    vi.useFakeTimers();
    observeSound(null, snap(reading(), ["p1"]));
    vi.advanceTimersByTime(10_000);
    expect(pendingDoors()).toEqual([]);
  });
});
