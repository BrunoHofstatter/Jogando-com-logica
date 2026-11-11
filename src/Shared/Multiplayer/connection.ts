import { io, type Socket } from "socket.io-client";

const STARTUP_MS = 120_000;
const RECOVERY_MS = 30_000;
const RETRY_MS = 5_000;
interface Callbacks {
  pending: () => void;
  failed: (message: string) => void;
  hasRoom: () => boolean;
  idle: () => void;
}
interface Connection {
  request: (event: string, payload: object) => void;
  cancel: () => void;
  recovering: () => boolean;
}
const connections = new WeakMap<Socket, Connection>();
function readToken(key: string): string | undefined {
  try { return window.sessionStorage.getItem(key) ?? undefined; } catch { return undefined; }
}
function storeToken(key: string, token?: string): void {
  try {
    if (token) window.sessionStorage.setItem(key, token);
    else window.sessionStorage.removeItem(key);
  } catch { /* Recovery within this page still works without browser storage. */ }
}

export function createReliableSocket(url: string, callbacks: Callbacks): Socket {
  const key = `multiplayer_resume:${url}`;
  const socket = io(url, {
    autoConnect: false,
    forceNew: true,
    transports: ["polling", "websocket"],
    tryAllTransports: true,
    timeout: 20_000,
    reconnectionDelayMax: 5_000,
    auth: { resumeToken: readToken(key) },
  });
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setInterval> | undefined;
  let connectRetry: ReturnType<typeof setTimeout> | undefined;
  let pending: { event: string; payload: object } | undefined;
  let ready = false;
  let cancelled = false;
  let recovering = false;
  const clear = () => { clearTimeout(deadline); clearInterval(retry); clearTimeout(connectRetry); deadline = undefined; retry = undefined; connectRetry = undefined; };
  const fail = (message: string) => {
    clear(); pending = undefined; ready = false; cancelled = true;
    socket.disconnect();
    callbacks.failed(message);
  };
  const begin = (duration: number) => {
    if (deadline) return;
    if (!ready) callbacks.pending();
    deadline = setTimeout(() => fail("Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente."), duration);
  };
  const flush = () => { if (ready && socket.connected && pending) socket.emit(pending.event, pending.payload); };
  socket.on("connect", () => { ready = false; });
  socket.on("session_ready", ({ token, hasRoom }: { token: string; hasRoom: boolean }) => {
    if (cancelled) return;
    socket.auth = { resumeToken: token };
    storeToken(key, token);
    ready = true;
    recovering = false;
    if (callbacks.hasRoom() && !hasRoom && !pending) {
      fail("A sala não está mais disponível. Crie ou entre em uma sala novamente.");
      return;
    }
    if (!pending) { clear(); if (!hasRoom) callbacks.idle(); }
    flush();
  });
  for (const event of ["room_created", "room_joined", "classroom_created", "classroom_create_failed"]) socket.on(event, () => { pending = undefined; clear(); });
  socket.on("operation_result", ({ requestId, ok }: { requestId: string; ok: boolean }) => {
    if ((pending?.payload as { requestId?: string })?.requestId === requestId) {
      pending = undefined; clear();
      if (!ok && !callbacks.hasRoom()) callbacks.idle();
    }
  });
  socket.on("session_interrupted", () => {
    if (callbacks.hasRoom()) {
      recovering = true;
      callbacks.pending();
      // Timed games continue on the server while a participant reconnects.
      if (!deadline) deadline = setTimeout(() => fail("Um jogador não conseguiu voltar à sala. Entre em uma nova sala."), RECOVERY_MS + 2_000);
    }
  });
  socket.on("session_restored", () => { recovering = false; if (!pending) clear(); });
  socket.on("disconnect", (reason) => {
    ready = false;
    recovering = callbacks.hasRoom();
    if (reason !== "io client disconnect" && !cancelled) begin(callbacks.hasRoom() ? RECOVERY_MS : STARTUP_MS);
  });
  socket.on("connect_error", (error: Error) => {
    if (error.message === "Invalid namespace") fail("O servidor online precisa ser atualizado para este jogo.");
    else if (!cancelled) {
      begin(callbacks.hasRoom() ? RECOVERY_MS : STARTUP_MS);
      // Namespace middleware errors do not trigger Socket.IO's transport reconnect loop.
      if (!socket.active && !connectRetry) connectRetry = setTimeout(() => { connectRetry = undefined; if (!cancelled) socket.connect(); }, RETRY_MS);
    }
  });
  socket.on("room_closed", () => { recovering = false; pending = undefined; clear(); });
  connections.set(socket, {
    recovering: () => recovering,
    request(event, payload) {
      if (pending) return;
      cancelled = false;
      const suppliedId = (payload as { requestId?: string }).requestId;
      pending = { event, payload: { ...payload, requestId: suppliedId ?? crypto.randomUUID() } };
      begin(STARTUP_MS);
      retry = setInterval(flush, RETRY_MS);
      if (!socket.connected) socket.connect();
      flush();
    },
    cancel() {
      cancelled = true;
      clear(); pending = undefined;
      storeToken(key);
      socket.disconnect();
    },
  });
  // Establish a connection on lobby entry, before the first room request.
  begin(STARTUP_MS);
  return socket;
}

export function sendRoomRequest(socket: Socket | null, event: "create_room" | "join_room", payload: object): void {
  if (socket) connections.get(socket)?.request(event, payload);
}

export function cancelConnection(socket: Socket | null): void {
  if (socket) connections.get(socket)?.cancel();
}

export function sendClassroomRequest(socket: Socket | null, payload: { requestId: string }): void {
  if (socket) connections.get(socket)?.request("create_classroom", payload);
}

export function isRecovering(socket: Socket | null): boolean {
  return socket ? connections.get(socket)?.recovering() ?? false : false;
}
