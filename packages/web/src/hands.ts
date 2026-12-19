import type { Player } from "@exquisite-fruit/core";

// A hand is a font paired with a pen. Pairing them this way gives FONTS × PENS distinct hands
// before any repeat, and players numbered next to each other differ in both font and pen.
const FONTS = 12;
const PENS = 8;
const BOT_FONTS = 6;
const BOT_INKS = 4;

function pair(n: number, fonts: number, pens: number): [number, number] {
  const font = n % fonts;
  return [font, (font + Math.floor(n / fonts)) % pens];
}

/** CSS classes for handwriting number `n`: people write by hand, bots type. */
export function handClasses(n: number, bot = false): string {
  if (bot) {
    const [font, ink] = pair(n, BOT_FONTS, BOT_INKS);
    return `bf-${font} bi-${ink}`;
  }
  const [font, pen] = pair(n, FONTS, PENS);
  return `hf-${font} hp-${pen}`;
}

export function handOf(players: Player[], id: string): string {
  const player = players.find((p) => p.id === id);
  if (!player) return handClasses(0);
  // Rooms saved before hands were stored fall back to joining order.
  const fallback = players.filter((p) => !!p.bot === !!player.bot).indexOf(player);
  return handClasses(player.hand ?? fallback, player.bot);
}

/** Illegible marks standing in for writing seen through the back of a folded row. */
export function scribble(seed: string, length: number): string {
  const letters = "mnvwrlqu";
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let out = "";
  for (let i = 0; i < length; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    out += letters[(h >>> 0) % letters.length];
  }
  return out;
}
