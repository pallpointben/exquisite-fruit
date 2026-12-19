declare global {
  interface Window {
    goatcounter?: { count?: (vars: { path: string; title?: string; event?: boolean }) => void };
  }
}

/** Counts a GoatCounter event. Does nothing when the counter is blocked or hasn't loaded yet. */
export function countEvent(name: string): void {
  window.goatcounter?.count?.({ path: name, title: name, event: true });
}
