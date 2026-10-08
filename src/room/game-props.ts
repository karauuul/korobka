import type { RoomView, UserId } from '../shared/protocol.ts';
export type GameProps<V, A> = { view: V; room: RoomView; me: UserId; send: (a: A) => Promise<{ ok: true } | { ok: false; code: string }>; backToRoom: () => void };
