import { useEffect, useState } from "react";
import { type Socket } from "socket.io-client";
import { createReliableSocket, sendRoomRequest, cancelConnection, isRecovering } from "../../Shared/Multiplayer/connection";

import type {
  CacaSomaClientToServerEvents,
  CacaSomaOpenRoomSummary,
  CacaSomaRoomSeat,
  CacaSomaRoomSettings,
  CacaSomaServerToClientEvents,
  MultiplayerConnectionStatus,
  PlayerIntent,
  RoomPlayerInfo,
} from "../Logic/multiplayer/protocol";
import type { CacaSomaMatchState } from "../Logic/v2";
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

type MultiplayerSnapshot = {
  connectionStatus: MultiplayerConnectionStatus;
  roomCode: string | null;
  playerName: string;
  playerSeat: CacaSomaRoomSeat | null;
  settings: CacaSomaRoomSettings | null;
  players: RoomPlayerInfo[];
  gameState: CacaSomaMatchState | null;
  errorMessage: string | null;
  playerLeftSeat: CacaSomaRoomSeat | null;
  roomInterrupted: boolean;
  rematchRequestedBy: CacaSomaRoomSeat | null;
  rematchPending: boolean;
  classroomCode: string | null;
  openClassroomRooms: CacaSomaOpenRoomSummary[];
  serverTimeOffsetMs: number;
};

type LeaveRoomOptions = {
  preserveName?: boolean;
};

const SESSION_STORAGE_KEY = "cacasoma_multiplayer_session_v1";

const DEFAULT_SETTINGS: CacaSomaRoomSettings = {
  mode: "2v2",
  difficultyId: "medium",
  targetScore: 3,
};

const DEFAULT_SNAPSHOT: MultiplayerSnapshot = {
  connectionStatus: "idle",
  roomCode: null,
  playerName: getActivePlayerName(),
  playerSeat: null,
  settings: null,
  players: [],
  gameState: null,
  errorMessage: null,
  playerLeftSeat: null,
  roomInterrupted: false,
  rematchRequestedBy: null,
  rematchPending: false,
  classroomCode: null,
  openClassroomRooms: [],
  serverTimeOffsetMs: 0,
};

let socket: Socket<
  CacaSomaServerToClientEvents,
  CacaSomaClientToServerEvents
> | null = null;
const reliabilityTracker = new MultiplayerReliabilityTracker();
let sharedSnapshot = loadSnapshot();
const subscribers = new Set<(snapshot: MultiplayerSnapshot) => void>();

function loadSnapshot(): MultiplayerSnapshot {
  if (typeof window === "undefined") {
    return DEFAULT_SNAPSHOT;
  }

  try {
    const rawValue = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!rawValue) {
      return DEFAULT_SNAPSHOT;
    }

    const parsed = JSON.parse(rawValue) as Partial<MultiplayerSnapshot>;
    const nextSnapshot: MultiplayerSnapshot = {
      ...DEFAULT_SNAPSHOT,
      ...parsed,
      playerName: parsed.playerName || getActivePlayerName(),
      classroomCode: null,
      settings: parsed.settings ? { ...DEFAULT_SETTINGS, ...parsed.settings } : null,
      players: Array.isArray(parsed.players) ? normalizePlayers(parsed.players) : [],
      openClassroomRooms: [],
    };

    if (nextSnapshot.roomCode && nextSnapshot.connectionStatus !== "waiting") {
      nextSnapshot.connectionStatus = nextSnapshot.gameState?.status === "ended"
        ? "ended"
        : "disconnected";
    }

    return nextSnapshot;
  } catch {
    return DEFAULT_SNAPSHOT;
  }
}

function persistSnapshot(): void {
  if (typeof window === "undefined") {
    return;
  }

  try { window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sharedSnapshot)); }
  catch { /* The live in-memory session does not require persistence. */ }
}

function notifySubscribers(): void {
  persistSnapshot();
  subscribers.forEach((listener) => listener(sharedSnapshot));
}

function updateSnapshot(patch: Partial<MultiplayerSnapshot>): void {
  sharedSnapshot = {
    ...sharedSnapshot,
    ...patch,
    players: patch.players ? normalizePlayers(patch.players) : sharedSnapshot.players,
  };
  if (sharedSnapshot.roomCode && patch.connectionStatus !== "disconnected" && patch.connectionStatus !== "ended" && (isRecovering(socket) || socket?.connected === false)) sharedSnapshot.connectionStatus = "connecting";
  notifySubscribers();
}

function getServerTimePatch(serverNowMs: number): Partial<Pick<MultiplayerSnapshot, "serverTimeOffsetMs">> {
  if (!Number.isFinite(serverNowMs)) {
    return {};
  }

  return {
    serverTimeOffsetMs: serverNowMs - Date.now(),
  };
}

function replaceSnapshot(nextSnapshot: MultiplayerSnapshot): void {
  sharedSnapshot = {
    ...nextSnapshot,
    players: normalizePlayers(nextSnapshot.players),
  };
  notifySubscribers();
}

function normalizePlayers(players: RoomPlayerInfo[]): RoomPlayerInfo[] {
  return [...players].sort((left, right) => left.seat - right.seat);
}

function getServerUrl(): string | null {
  const serverUrl = import.meta.env.VITE_MULTIPLAYER_SERVER_URL;
  return typeof serverUrl === "string" && serverUrl.trim().length > 0
    ? serverUrl
    : null;
}

function getNamespaceUrl(serverUrl: string): string {
  return `${serverUrl.replace(/\/$/, "")}/caca-soma`;
}

function getConnectionStatusFromState(
  state: CacaSomaMatchState | null,
): MultiplayerConnectionStatus {
  if (!state) {
    return "waiting"; // Only called for room payloads; the lobby has no match state yet.
  }

  return state.status === "ended" ? "ended" : "playing";
}

function ensureSocket(): Socket<
  CacaSomaServerToClientEvents,
  CacaSomaClientToServerEvents
> | null {
  const serverUrl = getServerUrl();

  if (!serverUrl) {
    reliabilityTracker.failConnection("server_unavailable");
    updateSnapshot({
      connectionStatus: "disconnected",
      errorMessage: "O servidor online ainda não foi configurado.",
    });
    return null;
  }

  if (!socket) {
    socket = createReliableSocket(getNamespaceUrl(serverUrl), {
      pending: () => updateSnapshot({ connectionStatus: "connecting", errorMessage: sharedSnapshot.roomCode ? "Reconectando à sala... Aguarde alguns instantes." : null }),
      failed: (message) => { reliabilityTracker.failConnection("network_error"); updateSnapshot({ connectionStatus: "disconnected", errorMessage: message }); },
      hasRoom: () => sharedSnapshot.roomCode !== null,
      idle: () => updateSnapshot({ connectionStatus: "idle" }),
    });

    socket.on("connect", () => {
      const classroom = getActiveClassroomSession();
      if (classroom) {
        socket?.emit("join_classroom", { code: classroom.code });
      }
    });

    socket.on("disconnect", (reason) => {
      reliabilityTracker.disconnected(reason, sharedSnapshot.connectionStatus);

    });


    socket.on("room_created", (payload) => {
      reliabilityTracker.roomCreated();
      updateSnapshot({
        ...getServerTimePatch(payload.serverNowMs),
        roomCode: payload.code,
        playerSeat: payload.seat,
        settings: payload.settings,
        players: payload.players,
        gameState: payload.state,
        connectionStatus: getConnectionStatusFromState(payload.state),
        playerLeftSeat: null,
        roomInterrupted: false,
        errorMessage: null,
        rematchPending: false,
        rematchRequestedBy: null,
      });
    });

    socket.on("room_joined", (payload) => {
      reliabilityTracker.joinSucceeded();
      updateSnapshot({
        ...getServerTimePatch(payload.serverNowMs),
        roomCode: payload.code,
        playerSeat: payload.seat,
        settings: payload.settings,
        players: payload.players,
        gameState: payload.state,
        connectionStatus: getConnectionStatusFromState(payload.state),
        playerLeftSeat: null,
        roomInterrupted: false,
        errorMessage: null,
        rematchPending: false,
        rematchRequestedBy: null,
      });
    });

    socket.on("room_updated", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        ...getServerTimePatch(payload.serverNowMs),
        roomCode: payload.code,
        settings: payload.settings,
        players: payload.players,
        gameState: payload.state,
        connectionStatus: getConnectionStatusFromState(payload.state),
        errorMessage: null,
      });
    });

    socket.on("room_ready", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        ...getServerTimePatch(payload.serverNowMs),
        roomCode: payload.code,
        settings: payload.settings,
        players: payload.players,
        gameState: payload.state,
        connectionStatus: getConnectionStatusFromState(payload.state),
        playerLeftSeat: null,
        roomInterrupted: false,
        errorMessage: null,
        rematchPending: false,
        rematchRequestedBy: null,
      });
    });

    socket.on("state_updated", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        ...getServerTimePatch(payload.serverNowMs),
        roomCode: payload.code,
        gameState: payload.state,
        connectionStatus: getConnectionStatusFromState(payload.state),
        errorMessage: null,
        playerLeftSeat: null,
        roomInterrupted: false,
      });
    });

    socket.on("rematch_requested", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        rematchRequestedBy: payload.requestedBy,
        rematchPending: sharedSnapshot.playerSeat === payload.requestedBy,
        errorMessage: null,
      });
    });

    socket.on("rematch_started", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        ...getServerTimePatch(payload.serverNowMs),
        roomCode: payload.code,
        gameState: payload.state,
        connectionStatus: getConnectionStatusFromState(payload.state),
        errorMessage: null,
        playerLeftSeat: null,
        roomInterrupted: false,
        rematchPending: false,
        rematchRequestedBy: null,
      });
    });

    socket.on("player_left", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        connectionStatus: "disconnected",
        errorMessage: payload.message,
        playerLeftSeat: payload.seat,
        roomInterrupted: true,
      });
    });

    socket.on("player_removed", (payload) => {
      if (payload.code && sharedSnapshot.roomCode && payload.code !== sharedSnapshot.roomCode) return;
      updateSnapshot({
        roomCode: payload.code,
        playerSeat: null,
        players: [],
        gameState: null,
        connectionStatus: "disconnected",
        errorMessage: payload.message,
        roomInterrupted: true,
      });
    });

    socket.on("room_closed", (payload) => {
      updateSnapshot({
        connectionStatus: "disconnected",
        errorMessage: payload.message,
        roomInterrupted: true,
      });
    });

    socket.on("multiplayer_error", (payload) => {
      reliabilityTracker.failServer(payload.code);
      if (payload.code === "classroom_not_found") {
        clearActiveClassroomSession();
        updateSnapshot({ classroomCode: null, openClassroomRooms: [] });
      }
      const wasJoiningRoom =
        sharedSnapshot.connectionStatus === "connecting"
        && sharedSnapshot.playerSeat === null;

      updateSnapshot({
        roomCode: wasJoiningRoom ? null : sharedSnapshot.roomCode,
        connectionStatus: wasJoiningRoom ? "idle" : sharedSnapshot.connectionStatus,
        errorMessage: payload.message,
      });
    });

    socket.on("classroom_joined", (payload) => {
      if (payload.expiresAt) {
        setActiveClassroomSession({
          code: payload.classroomCode,
          expiresAt: payload.expiresAt,
        });
      }
      updateSnapshot({
        classroomCode: payload.classroomCode,
        openClassroomRooms: payload.openRooms,
        errorMessage: null,
      });
    });

    socket.on("classroom_rooms_updated", (payload) => {
      if (payload.classroomCode !== sharedSnapshot.classroomCode) {
        return;
      }

      updateSnapshot({
        openClassroomRooms: payload.openRooms,
        errorMessage: null,
      });
    });

    socket.on("classroom_unavailable", (payload) => {
      if (payload.classroomCode !== sharedSnapshot.classroomCode) {
        return;
      }

      updateSnapshot({
        classroomCode: null,
        openClassroomRooms: [],
        errorMessage: payload.message,
      });
      clearActiveClassroomSession();
    });
  }

  if (!socket.connected) {
    socket.connect();
  }

  return socket;
}

export function hasActiveCacaSomaMultiplayerSession(): boolean {
  return socket !== null || sharedSnapshot.roomCode !== null;
}

export function leaveCacaSomaMultiplayerRoom(
  options: LeaveRoomOptions = {},
): void {
  const { preserveName = true } = options;
  reliabilityTracker.reset();

  if (socket && sharedSnapshot.roomCode) {
    socket.emit("leave_room", { code: sharedSnapshot.roomCode });
  }

  if (socket) {
    cancelConnection(socket);
    socket = null;
  }

  replaceSnapshot({
    ...DEFAULT_SNAPSHOT,
    playerName: preserveName ? sharedSnapshot.playerName : "",
  });
}

export function useCacaSomaMultiplayer() {
  const [snapshot, setSnapshot] = useState<MultiplayerSnapshot>(sharedSnapshot);

  useEffect(() => {
    if (!sharedSnapshot.roomCode) {
      const savedName = getActivePlayerName();
      if (savedName && savedName !== sharedSnapshot.playerName) {
        updateSnapshot({ playerName: savedName });
      }
    }
    setSnapshot(sharedSnapshot);

    const listener = (nextSnapshot: MultiplayerSnapshot) => {
      setSnapshot(nextSnapshot);
    };

    subscribers.add(listener);
    ensureSocket();

    return () => {
      subscribers.delete(listener);
    };
  }, []);

  const createRoom = (
    playerName: string,
    mode: CacaSomaRoomSettings["mode"],
    classroomCode?: string,
  ) => {
    const normalizedName = normalizePlayerName(playerName);
    if (normalizedName.length < 2) {
      updateSnapshot({
        errorMessage: "Digite um nome com pelo menos 2 letras.",
      });
      return;
    }
    reliabilityTracker.startRoomCreation(
      "caca_soma",
      classroomCode ? "classroom_room" : "private_code",
    );
    setActivePlayerName(normalizedName);

    updateSnapshot({
      playerName: normalizedName,
      roomCode: null,
      playerSeat: null,
      settings: {
        ...DEFAULT_SETTINGS,
        mode,
      },
      players: [],
      gameState: null,
      connectionStatus: "connecting",
      errorMessage: null,
      playerLeftSeat: null,
      roomInterrupted: false,
      rematchPending: false,
      rematchRequestedBy: null,
    });

    const activeSocket = ensureSocket();
    sendRoomRequest(activeSocket, "create_room", {
      playerName: normalizedName,
      mode,
      classroomCode,
    });
  };

  const joinRoom = (
    code: string,
    playerName: string,
    joinType: MultiplayerJoinType = "private_code",
  ) => {
    const normalizedName = normalizePlayerName(playerName);
    const normalizedCode = code.trim().toUpperCase();

    if (normalizedName.length < 2) {
      updateSnapshot({
        errorMessage: "Digite um nome com pelo menos 2 letras.",
      });
      return;
    }

    if (normalizedCode.length !== 4) {
      updateSnapshot({
        errorMessage: "Digite um código de sala com 4 caracteres.",
      });
      return;
    }
    setActivePlayerName(normalizedName);
    reliabilityTracker.startJoin("caca_soma", joinType);

    updateSnapshot({
      playerName: normalizedName,
      roomCode: null,
      playerSeat: null,
      players: [],
      gameState: null,
      connectionStatus: "connecting",
      errorMessage: null,
      playerLeftSeat: null,
      roomInterrupted: false,
      rematchPending: false,
      rematchRequestedBy: null,
    });

    const activeSocket = ensureSocket();
    if (!activeSocket) {
      reliabilityTracker.failConnection("server_unavailable");
      return;
    }
    sendRoomRequest(activeSocket, "join_room", {
      code: normalizedCode,
      playerName: normalizedName,
    });
  };

  const submitAction = (intent: PlayerIntent) => {
    if (!socket?.connected || sharedSnapshot.connectionStatus === "connecting" || sharedSnapshot.connectionStatus === "disconnected") return;
    if (!sharedSnapshot.roomCode) {
      return;
    }

    const activeSocket = ensureSocket();
    activeSocket?.emit("submit_action", {
      code: sharedSnapshot.roomCode,
      intent,
    });
  };

  const updateRoomSettings = (settingsPatch: Partial<CacaSomaRoomSettings>) => {
    if (!socket?.connected || sharedSnapshot.connectionStatus === "connecting" || sharedSnapshot.connectionStatus === "disconnected") return;
    if (!sharedSnapshot.roomCode) {
      return;
    }

    const activeSocket = ensureSocket();
    activeSocket?.emit("update_room_settings", {
      code: sharedSnapshot.roomCode,
      settingsPatch,
    });
  };

  const startMatch = () => {
    if (!socket?.connected || sharedSnapshot.connectionStatus === "connecting" || sharedSnapshot.connectionStatus === "disconnected") return;
    if (!sharedSnapshot.roomCode) {
      return;
    }

    const activeSocket = ensureSocket();
    activeSocket?.emit("start_match", {
      code: sharedSnapshot.roomCode,
    });
  };

  const removePlayer = (seat: CacaSomaRoomSeat) => {
    if (!socket?.connected || sharedSnapshot.connectionStatus === "connecting" || sharedSnapshot.connectionStatus === "disconnected") return;
    if (!sharedSnapshot.roomCode) {
      return;
    }

    const activeSocket = ensureSocket();
    activeSocket?.emit("remove_player", {
      code: sharedSnapshot.roomCode,
      seat,
    });
  };

  const requestRematch = () => {
    if (!socket?.connected || sharedSnapshot.connectionStatus === "connecting" || sharedSnapshot.connectionStatus === "disconnected") return;
    if (!sharedSnapshot.roomCode) {
      return;
    }

    updateSnapshot({
      rematchPending: true,
      rematchRequestedBy: sharedSnapshot.playerSeat,
      errorMessage: null,
    });

    const activeSocket = ensureSocket();
    activeSocket?.emit("request_rematch", {
      code: sharedSnapshot.roomCode,
    });
  };

  const joinClassroom = (classroomCode: string) => {
    const normalizedCode = classroomCode.trim().toUpperCase();
    if (normalizedCode.length !== 4) {
      updateSnapshot({
        errorMessage: "Digite um código de turma com 4 letras.",
      });
      return;
    }

    updateSnapshot({
      errorMessage: null,
    });

    const activeSocket = ensureSocket();
    activeSocket?.emit("join_classroom", { code: normalizedCode });
  };

  const leaveClassroom = () => {
    if (socket && sharedSnapshot.classroomCode) {
      socket.emit("leave_classroom", { code: sharedSnapshot.classroomCode });
    }

    updateSnapshot({
      classroomCode: null,
      openClassroomRooms: [],
      errorMessage: null,
    });
    clearActiveClassroomSession();
  };

  return {
    ...snapshot,
    createRoom,
    joinRoom,
    updateRoomSettings,
    startMatch,
    removePlayer,
    submitAction,
    requestRematch,
    joinClassroom,
    leaveClassroom,
    leaveRoom: leaveCacaSomaMultiplayerRoom,
  };
}
