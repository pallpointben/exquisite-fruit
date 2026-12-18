import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "@exquisite-fruit/core";
import type { ClientMessage, ServerMessage } from "@exquisite-fruit/protocol";
import { apiUrl } from "./api.ts";

export interface RoomConnection {
  connected: boolean;
  view: View | null;
  online: string[];
  /** No stored session for this room; the player must enter a name to join. */
  needsName: boolean;
  roomNotFound: boolean;
  left: boolean;
  error: string | null;
  send(message: ClientMessage): void;
}

const MAX_RETRY_DELAY_MS = 10_000;

function tokenKey(code: string): string {
  return `exquisite-fruit:token:${code}`;
}

export function useRoom(code: string): RoomConnection {
  const [connected, setConnected] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [online, setOnline] = useState<string[]>([]);
  const [needsName, setNeedsName] = useState(false);
  const [roomNotFound, setRoomNotFound] = useState(false);
  const [left, setLeft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let stopped = false;
    let retryDelay = 500;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    function connect() {
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${location.host}${apiUrl(`/rooms/${encodeURIComponent(code)}/ws`)}`);
      socket.current = ws;

      ws.onopen = () => {
        retryDelay = 500;
        setConnected(true);
        const token = localStorage.getItem(tokenKey(code));
        if (token) ws.send(JSON.stringify({ type: "resume", token } satisfies ClientMessage));
        else setNeedsName(true);
      };

      ws.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        switch (message.type) {
          case "welcome":
            localStorage.setItem(tokenKey(code), message.token);
            setNeedsName(false);
            break;
          case "state":
            setView(message.view);
            setOnline(message.online);
            break;
          case "sessionNotFound":
            localStorage.removeItem(tokenKey(code));
            setNeedsName(true);
            break;
          case "roomNotFound":
            stopped = true;
            setRoomNotFound(true);
            ws.close();
            break;
          case "left":
            stopped = true;
            localStorage.removeItem(tokenKey(code));
            setLeft(true);
            ws.close();
            break;
          case "error":
            setError(message.message);
            break;
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (stopped) return;
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY_MS);
      };
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      socket.current?.close();
      socket.current = null;
    };
  }, [code]);

  const send = useCallback((message: ClientMessage) => {
    const ws = socket.current;
    if (ws?.readyState !== WebSocket.OPEN) {
      setError("Not connected");
      return;
    }
    setError(null);
    ws.send(JSON.stringify(message));
  }, []);

  return { connected, view, online, needsName, roomNotFound, left, error, send };
}
