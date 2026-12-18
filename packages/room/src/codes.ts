import type { Random } from "./room.ts";

// Excludes 0/O and 1/I to avoid misreading codes.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

function randomIndex(max: number): number {
  // Rejection sampling avoids modulo bias.
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0]! >= limit);
  return buf[0]! % max;
}

export const cryptoRandom: Random = {
  id: () => crypto.randomUUID(),
  shuffle: (items) => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  },
};

export function newRoomCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)]).join("");
}

/** Returns the normalized code, or null if it can never be a valid room code. */
export function parseRoomCode(input: string): string | null {
  const code = input.toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}
