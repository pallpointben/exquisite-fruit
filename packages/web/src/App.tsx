import { useEffect, useState } from "react";
import { Home } from "./Home.tsx";
import { RoomPage } from "./RoomPage.tsx";
import { apiUrl } from "./api.ts";

const CURRENT_ROOM_KEY = "exquisite-fruit:room";
const ROOM_PARAM = "room";

function takeRoomParam(): string | null {
  const url = new URL(location.href);
  const code = url.searchParams.get(ROOM_PARAM)?.trim();
  if (url.searchParams.has(ROOM_PARAM)) {
    url.searchParams.delete(ROOM_PARAM);
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return code || null;
}

const linkCode = takeRoomParam();

export function App() {
  const [checkingLink, setCheckingLink] = useState(linkCode !== null);
  const [code, setCode] = useState(() => localStorage.getItem(CURRENT_ROOM_KEY));

  function enter(code: string) {
    localStorage.setItem(CURRENT_ROOM_KEY, code);
    setCode(code);
  }

  function exit() {
    localStorage.removeItem(CURRENT_ROOM_KEY);
    setCode(null);
  }

  useEffect(() => {
    if (!linkCode) return;
    let cancelled = false;
    fetch(apiUrl(`/rooms/${encodeURIComponent(linkCode)}`))
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        const { code } = (await response.json()) as { code: string };
        enter(code);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCheckingLink(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (checkingLink) return null;
  return code ? <RoomPage key={code} code={code} onExit={exit} /> : <Home onEnter={enter} />;
}
