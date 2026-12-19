import { useEffect, useState } from "react";
import { Home } from "./Home.tsx";
import { NewRoom, RoomPage } from "./RoomPage.tsx";
import { apiUrl } from "./api.ts";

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
// Earlier versions reopened the last room on load; a fresh load now always starts at Home.
localStorage.removeItem("exquisite-fruit:room");

export function App() {
  const [checkingLink, setCheckingLink] = useState(linkCode !== null);
  const [page, setPage] = useState<{ code: string; joinAs?: string } | "new" | null>(null);
  const enter = (code: string, joinAs?: string) => setPage({ code, joinAs });
  const exit = () => setPage(null);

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
  if (page === "new") return <NewRoom onEnter={enter} onCancel={exit} />;
  if (page) return <RoomPage key={page.code} code={page.code} joinAs={page.joinAs} onExit={exit} />;
  return <Home onEnter={enter} onStart={() => setPage("new")} />;
}
