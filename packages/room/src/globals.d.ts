// The room layer stays platform-neutral; these globals exist in Node, browsers and Workers.
declare const crypto: {
  getRandomValues<T extends Uint32Array>(array: T): T;
  randomUUID(): string;
};
declare const console: { error(...data: unknown[]): void };
declare function setTimeout(callback: () => void, ms: number): unknown;
