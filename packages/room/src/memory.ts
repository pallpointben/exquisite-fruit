import type { ServerMessage } from "@exquisite-fruit/protocol";
import type { Connections, RoomStore, StoredRoom } from "./room.ts";

/** In-memory implementations for tests and local simulation. */

export class MemoryStore implements RoomStore {
  private data: string | null = null;

  async load(): Promise<StoredRoom | null> {
    return this.data === null ? null : JSON.parse(this.data);
  }

  async save(room: StoredRoom): Promise<void> {
    this.data = JSON.stringify(room);
  }
}

export class MemoryConnections implements Connections {
  private readonly open = new Map<string, string | null>();
  readonly inbox = new Map<string, ServerMessage[]>();

  connect(connectionId: string): void {
    this.open.set(connectionId, null);
    this.inbox.set(connectionId, []);
  }

  disconnect(connectionId: string): void {
    this.open.delete(connectionId);
  }

  send(connectionId: string, message: ServerMessage): void {
    if (this.open.has(connectionId)) this.inbox.get(connectionId)!.push(message);
  }

  attach(connectionId: string, playerId: string): void {
    if (this.open.has(connectionId)) this.open.set(connectionId, playerId);
  }

  detach(connectionId: string): void {
    if (this.open.has(connectionId)) this.open.set(connectionId, null);
  }

  playerOf(connectionId: string): string | null {
    return this.open.get(connectionId) ?? null;
  }

  attached(): { connectionId: string; playerId: string }[] {
    return [...this.open]
      .filter((entry): entry is [string, string] => entry[1] !== null)
      .map(([connectionId, playerId]) => ({ connectionId, playerId }));
  }
}
