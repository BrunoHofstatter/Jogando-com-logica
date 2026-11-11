import { afterEach, describe, expect, it } from "vitest";
import { io, type Socket } from "socket.io-client";
import type { AddressInfo } from "node:net";
import { createMultiplayerServer } from "../server.ts";

type Server = ReturnType<typeof createMultiplayerServer>;
const servers: Server[] = [];
const clients: Socket[] = [];
function next<T = Record<string, unknown>>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, listener); reject(new Error(`Timed out: ${event}`)); }, 3000);
    const listener = (value: T) => { clearTimeout(timer); resolve(value); };
    socket.once(event, listener);
  });
}
async function start(disconnectGraceMs?: number) {
  const server = createMultiplayerServer({ disconnectGraceMs }); servers.push(server);
  await new Promise<void>(resolve => server.httpServer.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}` };
}
async function connect(url: string, resumeToken?: string, transport = "websocket") {
  const socket = io(url, { autoConnect: false, forceNew: true, transports: [transport], auth: { resumeToken } });
  clients.push(socket);
  const ready = next<{ token: string; hasRoom: boolean }>(socket, "session_ready"); socket.connect();
  return { socket, session: await ready };
}
afterEach(async () => {
  clients.splice(0).forEach(client => client.disconnect());
  await Promise.all(servers.splice(0).map(server => server.close()));
});

describe.each(["", "/math-war", "/spttt", "/caca-soma", "/stop", "/bomb-game"])("reliable namespace %s", namespace => {
  it("rejects malformed packets, deduplicates creation, resumes a refreshed participant, and clears closed channels", async () => {
    const { server, url } = await start();
    const { socket: host, session } = await connect(url + namespace);
    const rejected = next<{ code: string }>(host, "multiplayer_error");
    host.emit("join_room", null);
    expect((await rejected).code).toMatch(/server_error|invalid_payload/);
    const created = next<{ code: string }>(host, "room_created");
    const request = { playerName: "Ana", hintsEnabled: true, requestId: "same-create" };
    host.emit("create_room", request); const room = await created;
    const duplicate = next<{ code: string }>(host, "room_created");
    host.emit("create_room", request); expect((await duplicate).code).toBe(room.code);
    const { socket: guest } = await connect(url + namespace);
    const joined = next<{ code: string }>(guest, "room_joined");
    guest.emit("join_room", { code: room.code, playerName: "Bruno", requestId: "same-join" }); await joined;
    const duplicateJoin = next<{ code: string }>(guest, "room_joined");
    guest.emit("join_room", { code: room.code, playerName: "Bruno", requestId: "same-join" });
    expect((await duplicateJoin).code).toBe(room.code);
    const interrupted = next(guest, "session_interrupted");
    host.disconnect(); await interrupted;
    // A new browser socket uses only the unguessable token, never a player/room code as identity.
    const fresh = io(url + namespace, { autoConnect: false, forceNew: true, transports: ["websocket"], auth: { resumeToken: session.token } }); clients.push(fresh);
    const resumed = next<{ code: string; players?: { connected: boolean }[]; state?: { players?: { connected: boolean }[] } }>(fresh, "room_joined");
    fresh.connect(); const snapshot = await resumed;
    expect(snapshot.code).toBe(room.code);
    expect((snapshot.players ?? snapshot.state?.players)?.every(player => player.connected)).toBe(true);
    const left = next(guest, namespace === "/bomb-game" ? "room_closed" : namespace === "/caca-soma" ? "room_closed" : namespace === "/stop" ? "room_closed" : "opponent_left");
    fresh.emit("leave_room", { code: room.code }); await left;
    // Join/list processing remains responsive and the old game channel has no subscribers.
    expect(server.io.of(namespace || "/").adapter.rooms.has(room.code)).toBe(false);
  });

  it("expires a missing host and refuses to restore the expired token", async () => {
    const { url } = await start(40);
    const { socket: host, session } = await connect(url + namespace);
    const created = next<{ code: string }>(host, "room_created"); host.emit("create_room", { playerName: "Ana", hintsEnabled: true }); const room = await created;
    const { socket: guest } = await connect(url + namespace);
    const joined = next(guest, "room_joined"); guest.emit("join_room", { code: room.code, playerName: "Bruno" }); await joined;
    const closed = next(guest, "room_closed"); host.disconnect(); await closed;
    const renewed = await connect(url + namespace, session.token);
    expect(renewed.session.hasRoom).toBe(false); expect(renewed.session.token).not.toBe(session.token);
  });
});

it("supports HTTP polling when WebSockets are unavailable", async () => {
  const { url } = await start();
  const { socket } = await connect(url, undefined, "polling");
  const created = next<{ code: string }>(socket, "room_created");
  socket.emit("create_room", { playerName: "Ana", requestId: "polling" });
  expect((await created).code).toHaveLength(4);
});

it("deduplicates teacher classroom creation and preserves the management credential", async () => {
  const { url } = await start(); const { socket } = await connect(url);
  const first = next<{ classroom: { code: string; managementToken: string } }>(socket, "classroom_created");
  socket.emit("create_classroom", { requestId: "classroom-request" }); const original = await first;
  const repeated = next(socket, "classroom_created"); socket.emit("create_classroom", { requestId: "classroom-request" });
  expect(await repeated).toEqual(original);
});

it.each(["/stop", "/caca-soma"])("detaches a removed participant from recovery in %s", async namespace => {
  const { url } = await start(); const { socket: host } = await connect(url + namespace);
  const created = next<{ code: string }>(host, "room_created"); host.emit("create_room", { playerName: "Ana" }); const room = await created;
  const { socket: guest, session } = await connect(url + namespace);
  const joined = next<{ seat?: number; playerId?: string }>(guest, "room_joined"); guest.emit("join_room", { code: room.code, playerName: "Bruno" }); const player = await joined;
  const removed = next(guest, "player_removed"); host.emit("remove_player", { code: room.code, seat: player.seat, playerId: player.playerId }); await removed;
  guest.disconnect(); const returning = await connect(url + namespace, session.token);
  expect(returning.session.hasRoom).toBe(false);
});

it("does not share rooms or management state between server instances", async () => {
  const first = await start(); const second = await start();
  const { socket: host } = await connect(first.url);
  const created = next<{ code: string }>(host, "room_created"); host.emit("create_room", { playerName: "Ana" });
  const room = await created;
  const { socket: outsider } = await connect(second.url);
  const rejected = next<{ code: string }>(outsider, "multiplayer_error"); outsider.emit("join_room", { code: room.code, playerName: "Bruno" });
  expect((await rejected).code).toBe("room_not_found");
});
