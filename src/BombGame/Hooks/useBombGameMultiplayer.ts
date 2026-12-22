import { useEffect, useState } from "react";
import { type Socket } from "socket.io-client";
import { createReliableSocket, sendRoomRequest, cancelConnection, isRecovering } from "../../Shared/Multiplayer/connection";

import {
  clearActiveClassroomSession,
  getActiveClassroomSession,
  setActiveClassroomSession,
} from "../../Shared/Classrooms/activeClassroomSession";
import {
  getActivePlayerName,
  normalizePlayerName,
  setActivePlayerName,
} from "../../Shared/PlayerName/activePlayerName";
import { MultiplayerReliabilityTracker } from "../../analytics/MultiplayerReliabilityTracker";
import type { MultiplayerJoinType } from "../../analytics/events";
import type { BombGameIntent } from "../Logic/levels";
import type { BombLevelId } from "../Logic/levelCatalog";
import { bombServerClock } from "../Logic/serverClock";
import type {
  BombGameClientToServerEvents,
  BombGameServerToClientEvents,
  BombGameViewState,
  OpenRoomSummary,
  PlayerSeat,
  RolePreference,
  RoomPlayerInfo,
} from "../Logic/multiplayer/protocol";

export type BombConnectionStatus = "idle" | "connecting" | "waiting" | "room" | "playing" | "ended" | "disconnected";

interface Snapshot {
  hintsEnabled: boolean;
  levelId: BombLevelId;
  connectionStatus: BombConnectionStatus;
  roomCode: string | null;
  playerName: string;
  playerSeat: PlayerSeat | null;
  players: RoomPlayerInfo[];
  gameState: BombGameViewState | null;
  classroomCode: string | null;
  openClassroomRooms: OpenRoomSummary[];
  errorMessage: string | null;
  opponentDisconnected: boolean;
  orderingPending: boolean;
}

const DEFAULT_SNAPSHOT: Snapshot = {
  hintsEnabled: true,
  levelId: 1,
  connectionStatus: "idle",
  roomCode: null,
  playerName: getActivePlayerName(),
  playerSeat: null,
  players: [],
  gameState: null,
  classroomCode: getActiveClassroomSession()?.code ?? null,
  openClassroomRooms: [],
  errorMessage: null,
  opponentDisconnected: false,
  orderingPending: false,
};

let sharedSnapshot = DEFAULT_SNAPSHOT;
let socket: Socket<BombGameServerToClientEvents, BombGameClientToServerEvents> | null = null;
const reliabilityTracker = new MultiplayerReliabilityTracker();
let actionSequence = 0;
let lastOrderingClick: { value: number; at: number; progress: number } | null = null;
let clockInterval: ReturnType<typeof setInterval> | null = null;
const subscribers = new Set<(value: Snapshot) => void>();

function updateSnapshot(patch: Partial<Snapshot>): void {
  if (patch.gameState?.serverNow !== undefined) bombServerClock.observe(patch.gameState.serverNow);
  sharedSnapshot = { ...sharedSnapshot, ...patch };
  if (sharedSnapshot.roomCode && patch.connectionStatus !== "disconnected" && patch.connectionStatus !== "ended" && (isRecovering(socket) || socket?.connected === false)) sharedSnapshot.connectionStatus = "connecting";
  subscribers.forEach((listener) => listener(sharedSnapshot));
}

function getServerUrl(): string | null {
  const value = import.meta.env.VITE_MULTIPLAYER_SERVER_URL;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function ensureSocket(): typeof socket {
  const serverUrl = getServerUrl();
  if (!serverUrl) {
    reliabilityTracker.failConnection("server_unavailable");
    updateSnapshot({ connectionStatus: "disconnected", errorMessage: "O servidor online ainda não foi configurado." });
    return null;
  }
  if (socket) return socket;

    socket = createReliableSocket(`${serverUrl.replace(/\/$/, "")}/bomb-game`, {
      pending: () => updateSnapshot({ connectionStatus: "connecting", errorMessage: sharedSnapshot.roomCode ? "Reconectando à sala... Aguarde alguns instantes." : null }),
      failed: (message) => { reliabilityTracker.failConnection("network_error"); updateSnapshot({ connectionStatus: "disconnected", errorMessage: message }); },
      hasRoom: () => sharedSnapshot.roomCode !== null,
      idle: () => updateSnapshot({ connectionStatus: "idle" }),
    });
  socket.on("connect", () => {
    const syncClock = () => {
      const activeSocket = socket;
      const sent = performance.now();
      activeSocket?.emit("sync_time", (serverNow) => {
        if (socket === activeSocket && activeSocket?.connected) bombServerClock.synchronize(serverNow, sent);
      });
    };
    syncClock();
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = setInterval(syncClock, 30_000);

    const classroom = getActiveClassroomSession();
    if (classroom) socket?.emit("join_classroom", { code: classroom.code });
  });
  socket.on("disconnect", (reason) => {
    reliabilityTracker.disconnected(reason, sharedSnapshot.connectionStatus);
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = null;

    updateSnapshot({ orderingPending: false });
  });

  socket.on("room_created", (payload) => {
    reliabilityTracker.roomCreated();
    updateSnapshot({
      hintsEnabled: payload.hintsEnabled,
      levelId: payload.levelId ?? 1,
      roomCode: payload.code,
      playerSeat: payload.seat,
      players: payload.players,
      gameState: payload.state,
      connectionStatus: "waiting",
      errorMessage: null,
      opponentDisconnected: false,
    });
  });
  socket.on("room_joined", (payload) => {
    reliabilityTracker.joinSucceeded();
    updateSnapshot({
      hintsEnabled: payload.hintsEnabled,
      levelId: payload.levelId ?? 1,
      roomCode: payload.code,
      playerSeat: payload.seat,
      players: payload.players,
      gameState: payload.state,
      connectionStatus: "room",
      errorMessage: null,
      opponentDisconnected: false,
    });
  });
  socket.on("state_updated", ({ players, state, levelId, hintsEnabled }) => updateSnapshot({
    orderingPending: false,
    hintsEnabled,
    levelId: levelId ?? 1,
    players,
    gameState: state,
    connectionStatus: resolveStatus(players, state),
    errorMessage: null,
    opponentDisconnected: players.some((player) => !player.connected),
  }));
  socket.on("opponent_left", ({ message }) => updateSnapshot({ opponentDisconnected: true, errorMessage: message }));
  socket.on("room_closed", ({ message }) => {
    socket?.disconnect();
    socket = null;
    updateSnapshot({ ...DEFAULT_SNAPSHOT, playerName: getActivePlayerName(), classroomCode: getActiveClassroomSession()?.code ?? null, errorMessage: message });
  });
  socket.on("multiplayer_error", ({ code, message }) => {
    reliabilityTracker.failServer(code);
    updateSnapshot({ errorMessage: message });
  });
  socket.on("classroom_joined", ({ classroomCode, expiresAt, openRooms }) => {
    setActiveClassroomSession({ code: classroomCode, expiresAt });
    updateSnapshot({ classroomCode, openClassroomRooms: openRooms, errorMessage: null });
  });
  socket.on("classroom_rooms_updated", ({ classroomCode, openRooms }) => {
    if (sharedSnapshot.classroomCode === classroomCode) updateSnapshot({ openClassroomRooms: openRooms });
  });
  socket.on("classroom_unavailable", ({ classroomCode, message }) => {
    if (sharedSnapshot.classroomCode !== classroomCode) return;
    clearActiveClassroomSession();
    updateSnapshot({ classroomCode: null, openClassroomRooms: [], errorMessage: message });
  });
  socket.connect();
  return socket;
}

function resolveStatus(players: RoomPlayerInfo[], state: BombGameViewState | null): BombConnectionStatus {
  if (players.length < 2) return "waiting";
  if (!state) return "room";
  if (["won", "lost", "replay_countdown"].includes(state.phase)) return "ended";
  return "playing";
}

export function useBombGameMultiplayer() {
  const [snapshot, setSnapshot] = useState(sharedSnapshot);
  useEffect(() => {
    const savedName = getActivePlayerName();
    const classroom = getActiveClassroomSession();
    updateSnapshot({ playerName: savedName, classroomCode: classroom?.code ?? null });
    setSnapshot(sharedSnapshot);
    subscribers.add(setSnapshot);
    ensureSocket();
    return () => { subscribers.delete(setSnapshot); };
  }, []);

  const createRoom = (playerName: string, hintsEnabled: boolean, classroomCode?: string, levelId: BombLevelId = 1) => {
    const name = normalizePlayerName(playerName);
    if (name.length < 2) return updateSnapshot({ errorMessage: "Digite um nome com pelo menos 2 letras." });
    reliabilityTracker.startRoomCreation(
      "bomb_game",
      classroomCode ? "classroom_room" : "private_code",
    );
    setActivePlayerName(name);
    updateSnapshot({ playerName: name, roomCode: null, playerSeat: null, players: [], gameState: null, connectionStatus: "connecting", errorMessage: null, opponentDisconnected: false });
    sendRoomRequest(ensureSocket(), "create_room", { playerName: name, hintsEnabled, classroomCode, levelId });
  };

  const joinRoom = (
    code: string,
    playerName: string,
    joinType: MultiplayerJoinType = "private_code",
  ) => {
    const name = normalizePlayerName(playerName);
    const normalizedCode = code.trim().toUpperCase();
    if (name.length < 2) return updateSnapshot({ errorMessage: "Digite um nome com pelo menos 2 letras." });
    if (normalizedCode.length !== 4) return updateSnapshot({ errorMessage: "Digite um código de sala com 4 caracteres." });
    reliabilityTracker.startJoin("bomb_game", joinType);
    setActivePlayerName(name);
    updateSnapshot({ playerName: name, roomCode: null, playerSeat: null, players: [], gameState: null, connectionStatus: "connecting", errorMessage: null, opponentDisconnected: false });
    const activeSocket = ensureSocket();
    if (!activeSocket) {
      reliabilityTracker.failConnection("server_unavailable");
      return;
    }
    sendRoomRequest(activeSocket, "join_room", { code: normalizedCode, playerName: name });
  };

  const joinClassroom = (code: string) => {
    const normalizedCode = code.trim().toUpperCase();
    if (normalizedCode.length !== 4) return updateSnapshot({ errorMessage: "Digite um código de turma com 4 letras." });
    ensureSocket()?.emit("join_classroom", { code: normalizedCode });
  };

  const leaveClassroom = () => {
    if (socket && sharedSnapshot.classroomCode) socket.emit("leave_classroom", { code: sharedSnapshot.classroomCode });
    clearActiveClassroomSession();
    updateSnapshot({ classroomCode: null, openClassroomRooms: [], errorMessage: null });
  };

  return {
    ...snapshot,
    createRoom,
    joinRoom,
    joinClassroom,
    leaveClassroom,
    setPreference: (preference: RolePreference) => { if (sharedSnapshot.roomCode && socket?.connected && !["connecting", "disconnected"].includes(sharedSnapshot.connectionStatus)) socket.emit("set_role_preference", { code: sharedSnapshot.roomCode, preference }); },
    setReady: (ready: boolean) => { if (sharedSnapshot.roomCode && socket?.connected && !["connecting", "disconnected"].includes(sharedSnapshot.connectionStatus)) socket.emit("set_ready", { code: sharedSnapshot.roomCode, ready }); },
    submit: (intent: BombGameIntent) => {
      if (!sharedSnapshot.roomCode || !socket?.connected || ["connecting", "disconnected"].includes(sharedSnapshot.connectionStatus)) return;
      if (intent.type === "select_ordering_number") {
        const now = performance.now();
        const state = sharedSnapshot.gameState;
        if (state?.levelId !== 1 || state.role !== "bomb") return;
        const progress = state.orderingProgress.length;
        if (sharedSnapshot.orderingPending || (lastOrderingClick?.value === intent.value && lastOrderingClick.progress === progress && now - lastOrderingClick.at < 650)) return;
        lastOrderingClick = { value: intent.value, at: now, progress };
        updateSnapshot({ orderingPending: true });
      }
      socket.emit("submit_action", { code: sharedSnapshot.roomCode, roundId: sharedSnapshot.gameState?.roundId, actionId: `${Date.now()}-${actionSequence += 1}`, intent });
    },
    setReplayVote: (wantsReplay: boolean) => { if (sharedSnapshot.roomCode && socket?.connected && !["connecting", "disconnected"].includes(sharedSnapshot.connectionStatus)) socket.emit("set_replay_vote", { code: sharedSnapshot.roomCode, wantsReplay }); },
    clearError: () => updateSnapshot({ errorMessage: null }),
    leaveRoom: () => {
      leaveBombGameRoom();
      // The lobby still shows the classroom, so its room list needs a live connection.
      if (sharedSnapshot.classroomCode) ensureSocket();
    },
  };
}

export function hasActiveBombGameSession(): boolean { return socket !== null || Boolean(sharedSnapshot.roomCode); }

export function leaveBombGameRoom(): void {
  bombServerClock.reset();
  lastOrderingClick = null;
  reliabilityTracker.reset();
  if (sharedSnapshot.roomCode) socket?.emit("leave_room", { code: sharedSnapshot.roomCode });
  cancelConnection(socket);
  socket = null;
  updateSnapshot({ ...DEFAULT_SNAPSHOT, playerName: getActivePlayerName(), classroomCode: getActiveClassroomSession()?.code ?? null });
}
