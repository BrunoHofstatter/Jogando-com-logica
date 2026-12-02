import { randomUUID } from "node:crypto";
import type { Namespace, Socket } from "socket.io";
import { isBombPayload } from "./bombPayload.ts";

const GRACE_MS = 30_000;
type Reply = { event: string; payload: unknown };
type Session = {
  token: string;
  channel: string;
  socket: Socket;
  room: string | null;
  timer?: NodeJS.Timeout;
  expire?: () => void;
  replies: Map<string, Reply>;
  currentRequest?: string;
};
type Presence = (socket: Socket, connected: boolean) => boolean;
const registries = new WeakMap<Namespace, Map<string, Session>>();
const disposers = new WeakMap<Namespace, () => void>();

export function logLifecycle(event: string, namespace: string, detail?: string): void {
  console.info(JSON.stringify({ event, namespace, detail, at: new Date().toISOString() }));
}

export function playerChannel(socket: Socket): string {
  return (socket.data.session as Session).channel;
}

export function configureReliability(io: Namespace, presence: Presence, dispose: () => void, graceMs = GRACE_MS): void {
  const sessions = new Map<string, Session>();
  registries.set(io, sessions);
  disposers.set(io, dispose);
  io.use((socket, next) => {
    const supplied: unknown = socket.handshake.auth?.resumeToken;
    let session = typeof supplied === "string" ? sessions.get(supplied) : undefined;
    if (session?.socket.connected) return next(new Error("Session already connected"));
    if (!session) {
      if (sessions.size >= 2000) return next(new Error("Server capacity reached"));
      const token = randomUUID();
      session = { token, channel: `participant:${randomUUID()}`, socket, room: null, replies: new Map() };
      sessions.set(token, session);
    }
    clearTimeout(session.timer);
    session.socket = socket;
    socket.data.session = session;
    next();
  });
  io.on("connection", (socket) => {
    const session = socket.data.session as Session;
    socket.join(session.channel);
    const hadRoom = session.room !== null;
    socket.emit("session_ready", { token: session.token, hasRoom: hadRoom });
    if (session.room) io.to(session.room).emit("session_restored");
    if (hadRoom && !presence(socket, true)) {
      session.room = null;
      socket.emit("room_closed", { code: "", reason: "room_expired", message: "A sala não está mais disponível. Crie ou entre em uma sala novamente." });
    }
    if (session.room && [...sessions.values()].some(peer => peer.room === session.room && !peer.socket.connected)) io.to(session.room).emit("session_interrupted", { code: session.room });
    logLifecycle(hadRoom ? "session_resumed" : "connected", io.name);
    socket.onAnyOutgoing((event: string, payload: unknown) => {
      if (event === "room_created" || event === "room_joined") {
        const code = (payload as { code: string }).code;
        if (session.room && session.room !== code) socket.leave(session.room);
        session.room = code;
      }
      if (session.currentRequest && ["room_created", "room_joined", "multiplayer_error", "classroom_created", "classroom_create_failed"].includes(event)) {
        session.replies.set(session.currentRequest, { event, payload });
        if (session.replies.size > 32) session.replies.delete(session.replies.keys().next().value!);
      }
    });
    socket.on("disconnect", (reason) => {
      if (socket.data.shuttingDown) return;
      presence(socket, false);
      if (session.room) io.to(session.room).emit("session_interrupted", { code: session.room });
      logLifecycle("disconnected", io.name, reason);
      session.timer = setTimeout(() => {
        const room = session.room;
        sessions.delete(session.token);
        if (room) io.to(room).emit("session_restored");
        session.expire?.();
        if (room && [...sessions.values()].some(peer => peer.room === room && !peer.socket.connected)) io.to(room).emit("session_interrupted", { code: room });
        logLifecycle("session_expired", io.name);
      }, graceMs);
      session.timer.unref();
    });
  });
}

// One boundary for untrusted network packets. Domain rules still validate legal actions.
export function validPayload(event: string, payload: unknown): boolean {
  if (event === "sync_time") return typeof payload === "function";
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const p = payload as Record<string, unknown>;
  const string = (key: string, max = 100) => typeof p[key] === "string" && (p[key] as string).length <= max;
  if (p.requestId !== undefined && !string("requestId")) return false;
  if (p.classroomCode !== undefined && !string("classroomCode")) return false;
  switch (event) {
    case "create_room": return string("playerName") && (p.mode === undefined || p.mode === "1v1" || p.mode === "2v2") && (p.hintsEnabled === undefined || typeof p.hintsEnabled === "boolean");
    case "join_room": return string("code") && string("playerName");
    case "create_classroom": return true;
    case "list_managed_classrooms": return Array.isArray(p.managementTokens) && p.managementTokens.length <= 100 && p.managementTokens.every(t => typeof t === "string" && t.length <= 100);
    case "watch_classroom": case "unwatch_classroom": case "delete_classroom": return string("code") && string("managementToken");
    case "list_open_rooms": return string("classroomCode");
    case "update_room_settings": return string("code") && !!p.settingsPatch && typeof p.settingsPatch === "object" && !Array.isArray(p.settingsPatch);
    case "submit_answer_snapshot": case "press_stop": return string("code") && Array.isArray(p.answers) && p.answers.length <= 100 && p.answers.every(a => typeof a === "string" && a.length <= 200);
    case "remove_player": return string("code") && (string("playerId") || Number.isInteger(p.seat));
    case "submit_move": case "submit_action": return string("code") && !!p.intent && typeof p.intent === "object" && !Array.isArray(p.intent);
    case "set_ready": return string("code") && typeof p.ready === "boolean";
    case "set_role_preference": return string("code") && ["bomb", "manual", "either"].includes(p.preference as string);
    case "set_replay_vote": return string("code") && typeof p.wantsReplay === "boolean";
    case "join_classroom": case "leave_classroom": case "leave_room": case "request_rematch": case "start_match": return string("code");
    default: return false;
  }
}

export function safeHandlers<S extends Socket>(socket: S): S["on"] {
  let windowStarted = Date.now();
  let count = 0;
  const register = socket.on.bind(socket) as (event: string, listener: (...args: unknown[]) => void) => S;
  const on = (event: string, listener: (...args: unknown[]) => void) => {
    const session = socket.data.session as Session;
    if (event === "disconnect") { session.expire = () => listener("transport close"); return socket; }
    if (event === "error") return register(event, listener);
    return register(event, (...args: unknown[]) => {
      const payload = args[0];
      const fail = (message: string) => socket.emit("multiplayer_error", { code: "server_error", message });
      if (Date.now() - windowStarted > 10_000) { count = 0; windowStarted = Date.now(); }
      const request = (payload as { requestId?: unknown } | null)?.requestId;
      const validRequest = request === undefined || (typeof request === "string" && request.length > 0 && request.length <= 100);
      const valid = validRequest && (socket.nsp.name === "/bomb-game" ? isBombPayload(event, payload) : validPayload(event, payload));
      if (++count > 300 || !valid) {
        fail("Não foi possível entender essa ação. Aguarde um instante e tente novamente.");
        logLifecycle("packet_rejected", socket.nsp.name, event);
        if (typeof request === "string") socket.emit("operation_result", { requestId: request, ok: false });
        return;
      }
      const p = payload as Record<string, unknown>;
      const requestId = typeof p?.requestId === "string" ? p.requestId : undefined;
      const cached = requestId ? session.replies.get(requestId) : undefined;
      if (cached) {
        socket.emit(cached.event, cached.payload);
        socket.emit("operation_result", { requestId, ok: cached.event !== "multiplayer_error" && cached.event !== "classroom_create_failed" });
        return;
      }
      const peers = registries.get(socket.nsp);
      if (!["create_room", "join_room", "leave_room"].includes(event) && session.room && [...(peers?.values() ?? [])].some(peer => peer.room === session.room && !peer.socket.connected)) return;
      session.currentRequest = requestId;
      try {
        if (event === "join_room" && session.room === (p.code as string).trim().toUpperCase()) {
          socket.emit("multiplayer_error", { code: "room_not_joinable", message: "Você já está nesta sala." });
        } else listener(...args);
        if (event === "leave_room" && session.room === (p.code as string).trim().toUpperCase()) detachParticipant(socket.nsp, session.channel, session.room);
        if (requestId) {
          const ok = !["multiplayer_error", "classroom_create_failed"].includes(session.replies.get(requestId)?.event ?? "");
          socket.emit("operation_result", { requestId, ok });
          logLifecycle("operation_completed", socket.nsp.name, `${event}:${ok ? "ok" : "failed"}`);
        }
      } catch {
        fail("Não foi possível concluir essa ação. Tente novamente.");
        if (requestId) socket.emit("operation_result", { requestId, ok: false });
        logLifecycle("handler_failed", socket.nsp.name, event);
      } finally { session.currentRequest = undefined; }
    });
  };
  return on as S["on"];
}

export function disposeRoom(io: Namespace, room: { code: string }): void {
  for (const value of Object.values(room)) if (value && typeof value === "object" && "hasRef" in value && "refresh" in value) clearTimeout(value as NodeJS.Timeout);
  io.in(room.code).socketsLeave(room.code);
  for (const session of registries.get(io)?.values() ?? []) if (session.room === room.code) {
    session.room = null;
    for (const [requestId, reply] of session.replies) {
      if ((reply.payload as { code?: string })?.code === room.code) session.replies.set(requestId, {
        event: "multiplayer_error", payload: { code: "room_not_found", message: "Essa sala já foi encerrada." },
      });
    }
  }
  logLifecycle("room_closed", io.name);
}

export function detachParticipant(io: Namespace, channel: string, code: string): void {
  io.in(channel).socketsLeave(code);
  for (const session of registries.get(io)?.values() ?? []) if (session.channel === channel && session.room === code) {
    session.room = null;
    for (const [requestId, reply] of session.replies) if ((reply.payload as { code?: string })?.code === code) {
      session.replies.set(requestId, { event: "multiplayer_error", payload: { code: "room_not_found", message: "Você saiu dessa sala." } });
    }
  }
}

export function shutdownReliability(io: Namespace): void {
  for (const session of registries.get(io)?.values() ?? []) {
    clearTimeout(session.timer);
    session.socket.data.shuttingDown = true;
  }
  registries.get(io)?.clear();
  disposers.get(io)?.();
}
