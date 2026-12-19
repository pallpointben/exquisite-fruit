import { Tools } from "./Tools.tsx";
import { useEffect, useState, type FormEvent } from "react";
import { apiUrl } from "./api.ts";
import { activeRooms } from "./useRoom.ts";
import { Grid } from "./Paper.tsx";
import { handClasses } from "./hands.ts";
import { EXAMPLE, EXAMPLE_ANSWER, word } from "./Demo.tsx";

export function Home({ onEnter, onStart }: { onEnter: (code: string) => void; onStart: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejoinable, setRejoinable] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void activeRooms().then((codes) => {
      if (!cancelled) setRejoinable(codes.sort());
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function enterFrom(request: Promise<Response>) {
    setBusy(true);
    setError(null);
    try {
      const response = await request;
      if (!response.ok) throw new Error(await response.text());
      const { code } = (await response.json()) as { code: string };
      onEnter(code);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    const trimmed = code.trim();
    if (trimmed) void enterFrom(fetch(apiUrl(`/rooms/${encodeURIComponent(trimmed)}`)));
  }

  return (
    <main className="screen">
      <div className="meta">
        <b>Exquisite Fruit</b>
        <Tools />
      </div>
      <p className="intro">
        Write a question together, one word each, with the sheet folded so you only see the word before yours. Then
        read it out to someone who never saw it.
      </p>
      <div className="found" aria-hidden="true">
        <Grid cells={EXAMPLE.map(([text, hand]) => word(text, hand))} answer={word(...EXAMPLE_ANSWER)} />
      </div>
      <div className="spacer" />
      <div className="below">
        {error && <p role="alert" className="small">{error}</p>}
        {rejoinable.map((room) => (
          <button key={room} className="act primary" onClick={() => onEnter(room)}>
            Rejoin room {room}
          </button>
        ))}
        <button className="act primary" onClick={onStart} disabled={busy}>
          Start a room
        </button>
        <form className="joinrow" onSubmit={join}>
          <label>
            <span className="small">Room code</span>
            <input className={`h ${handClasses(1)}`} value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
          </label>
          <button className="act" type="submit" disabled={busy}>Join</button>
        </form>
      </div>
    </main>
  );
}
