import { useEffect, useState } from "react";
import { phaseSummary, timeAgo, type AdminRoom } from "./model.ts";
import { RoomView } from "./RoomView.tsx";
import { apiUrl } from "../api.ts";

const POLL_MS = 1000;
const SELECTED_KEY = "exquisite-fruit:admin:selected";

export function Admin() {
  const [rooms, setRooms] = useState<AdminRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem(SELECTED_KEY));
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    async function poll() {
      try {
        const response = await fetch(apiUrl("/admin/rooms"));
        if (response.status === 404) throw new Error("disabled");
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
        const data = (await response.json()) as AdminRoom[];
        if (cancelled) return;
        setRooms(data);
        setError(null);
        setUpdatedAt(Date.now());
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    }
    void poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [paused]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  function select(code: string) {
    localStorage.setItem(SELECTED_KEY, code);
    setSelected(code);
  }

  const visible = (rooms ?? []).filter((r) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    const names = r.snapshot?.state?.players.map((p) => p.name.toLowerCase()) ?? [];
    return r.code.toLowerCase().includes(q) || names.some((n) => n.includes(q));
  });
  const current = rooms?.find((r) => r.code === selected) ?? rooms?.[0] ?? null;
  const stale = updatedAt !== null && now - updatedAt > 5000;

  return (
    <div className="admin">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>◆</span> Exquisite Fruit <span className="muted">admin</span>
        </div>
        <div className="topbar-right">
          <span className={`live ${paused ? "paused" : error || stale ? "error" : "ok"}`}>
            <span className="live-dot" />
            {paused ? "Paused" : error ? "Disconnected" : "Live"}
            {updatedAt && <span className="muted"> · updated {timeAgo(updatedAt, now)}</span>}
          </span>
          <button className="btn" onClick={() => setPaused((p) => !p)}>
            {paused ? "Resume" : "Pause"}
          </button>
        </div>
      </header>

      {error === "disabled" ? (
        <div className="empty-state">
          <h2>Admin is disabled</h2>
          <p>
            The admin API is only available in local development. Start the server with <code>pnpm dev:server</code>,
            which sets <code>ADMIN_ENABLED=true</code>.
          </p>
        </div>
      ) : (
        <div className="layout">
          <aside className="sidebar">
            <input
              className="search"
              placeholder="Filter by code or player"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <div className="sidebar-count muted">
              {rooms ? `${visible.length} of ${rooms.length} rooms` : "Loading…"}
            </div>
            <nav className="room-list">
              {visible.map((room) => {
                const state = room.snapshot?.state;
                const phase = phaseSummary(state);
                const total = state?.players.length ?? 0;
                const online = room.snapshot?.online.length ?? 0;
                return (
                  <button
                    key={room.code}
                    className={`room-item ${room.code === current?.code ? "selected" : ""}`}
                    onClick={() => select(room.code)}
                  >
                    <span className="room-item-top">
                      <span className="code">{room.code}</span>
                      <span className={`badge tone-${phase.tone}`}>{phase.label}</span>
                    </span>
                    <span className="room-item-meta muted">
                      <span className={online > 0 ? "online-count" : ""}>{online}</span>/{total} online ·{" "}
                      {timeAgo(room.createdAt, now)}
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>
          <main className="content">
            {error && error !== "disabled" && <div className="banner">Polling failed: {error}</div>}
            {current ? (
              <RoomView key={current.code} room={current} now={now} />
            ) : (
              rooms && (
                <div className="empty-state">
                  <h2>No rooms yet</h2>
                  <p>Create a room from the game to see it here.</p>
                </div>
              )
            )}
          </main>
        </div>
      )}
    </div>
  );
}
