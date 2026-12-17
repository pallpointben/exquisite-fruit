import { Home } from "./Home.tsx";
import { RoomPage } from "./RoomPage.tsx";
import { usePathname } from "./navigation.ts";

export function App() {
  const code = usePathname().slice(1).toUpperCase();
  return code ? <RoomPage key={code} code={code} /> : <Home />;
}
