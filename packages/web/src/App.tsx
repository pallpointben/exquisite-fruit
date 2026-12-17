import { useState } from "react";
import { Home } from "./Home.tsx";
import { RoomPage } from "./RoomPage.tsx";

const CURRENT_ROOM_KEY = "exquisite-fruit:room";

export function App() {
  const [code, setCode] = useState(() => localStorage.getItem(CURRENT_ROOM_KEY));

  function enter(code: string) {
    localStorage.setItem(CURRENT_ROOM_KEY, code);
    setCode(code);
  }

  function exit() {
    localStorage.removeItem(CURRENT_ROOM_KEY);
    setCode(null);
  }

  return code ? <RoomPage key={code} code={code} onExit={exit} /> : <Home onEnter={enter} />;
}
