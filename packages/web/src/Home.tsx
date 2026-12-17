import { useState, type FormEvent } from "react";
import { navigate } from "./navigation.ts";

export function Home() {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/rooms", { method: "POST" });
      if (!response.ok) throw new Error(await response.text());
      const { code } = (await response.json()) as { code: string };
      navigate(`/${code}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCreating(false);
    }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (trimmed) navigate(`/${trimmed}`);
  }

  return (
    <main>
      <h1>Exquisite Fruit</h1>
      <button onClick={create} disabled={creating}>Create room</button>
      <form onSubmit={join}>
        <label>
          Room code <input value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <button type="submit">Join</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
