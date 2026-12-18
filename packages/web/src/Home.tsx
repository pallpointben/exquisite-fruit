import { useState, type FormEvent } from "react";
import { apiUrl } from "./api.ts";
export function Home({ onEnter }: { onEnter: (code: string) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    <main>
      <h1>Exquisite Fruit</h1>
      <button onClick={() => enterFrom(fetch(apiUrl("/rooms"), { method: "POST" }))} disabled={busy}>
        Create room
      </button>
      <form onSubmit={join}>
        <label>
          Room code <input value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>Join</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
