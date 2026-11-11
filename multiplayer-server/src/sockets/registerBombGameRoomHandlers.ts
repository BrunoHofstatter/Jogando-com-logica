import { configureReliability, disposeRoom, playerChannel, safeHandlers } from "./reliability.ts";
import type { Namespace, Socket } from "socket.io";
import { randomUUID } from "node:crypto";
import { isBombPayload } from "./bombPayload.ts";

import type { BombRole } from "../../../src/BombGame/Logic/level1.ts";
import { applyBombLevelIntent, createBombLevel, type BombLevelState } from "../../../src/BombGame/Logic/levels.ts";
import { getBombLevel, isBombLevelId } from "../../../src/BombGame/Logic/levelCatalog.ts";
import { projectBombLevel } from "../../../src/BombGame/Logic/levelViews.ts";
import type {
  BombGameClientToServerEvents,
  BombGameServerToClientEvents,
  BombGameViewState,
  ClassroomCode,
  OpenRoomSummary,
  PlayerSeat,
  RolePreference,
  RoomPlayerInfo,
} from "../../../src/BombGame/Logic/multiplayer/protocol.ts";
import { assignBombRoles, updateReplayVotes } from "../../../src/BombGame/Logic/roomRules.ts";
import type { ClassroomStore } from "../classrooms/classroomStore.ts";
import type { ClassroomMonitor } from "../classrooms/classroomMonitor.ts";
import { generateRoomCode } from "../rooms/roomCode.ts";
import { WAITING_ROOM_TTL_MS } from "../rooms/roomTypes.ts";

type BombNamespace = Namespace<BombGameClientToServerEvents, BombGameServerToClientEvents>;
type BombSocket = Socket<BombGameClientToServerEvents, BombGameServerToClientEvents>;

interface Player {
  socketId: string;
  seat: PlayerSeat;
  name: string;
  connected: boolean;
  preference: RolePreference;
  role: BombRole | null;
  ready: boolean;
}

interface Room {
  code: string;
  players: [Player | null, Player | null];
  visibility: "private" | "classroom";
  classroomCode: ClassroomCode | null;
  hintsEnabled: boolean;
  phase: "role_selection" | "countdown" | "playing" | "won" | "lost" | "replay_countdown";
  lives: number;
  level: BombLevelState;
  roundId: string;
  countdownEndsAt: number | null;
  timerEndsAt: number | null;
  replayCountdownEndsAt: number | null;
  resultReason: "completed" | "lives" | "time" | null;
  createdAt: number;
  replayVotes: Set<PlayerSeat>;
  processedActionIds: Set<string>;
  lastOrderingMistake: { value: number; at: number; progress: number } | null;
  waitingTimeout: NodeJS.Timeout | null;
  countdownTimeout: NodeJS.Timeout | null;
  roundTimeout: NodeJS.Timeout | null;
  replayTimeout: NodeJS.Timeout | null;
  closeTimeout: NodeJS.Timeout | null;
}

const COUNTDOWN_MS = 3_000;
const REPLAY_COUNTDOWN_MS = 3_000;

export function registerBombGameRoomHandlers(
  io: BombNamespace,
  classroomStore: ClassroomStore,
  classroomMonitor: ClassroomMonitor,
  disconnectGraceMs = 30_000,
): void {
  const activeClassroomMonitor = classroomMonitor;
  const rooms = new Map<string, Room>();
  classroomMonitor.registerProvider("bomb_game", (classroomCode) =>
    [...rooms.values()]
      .filter((room) => room.visibility === "classroom" && room.classroomCode === classroomCode)
      .map((room) => ({
        code: room.code,
        game: "bomb_game",
        status: room.phase === "role_selection"
          ? "waiting"
          : room.phase === "won" || room.phase === "lost"
            ? "ended"
            : "playing",
        players: playersFor(room).map(({ name, connected }) => ({ name, connected })),
        capacity: 2,
        createdAt: room.createdAt,
      })),
  );

  configureReliability(io, (socket, connected) => {
    const found = findBySocket(playerChannel(socket));
    if (!found) return false;
    found.player.connected = connected;
    if (connected) { socket.join(found.room.code); socket.emit("room_joined", roomPayload(found.room, found.player.seat)); }
    broadcast(io, found.room);
    broadcastClassroomRooms(io, found.room.classroomCode);
    return true;
  }, () => { for (const room of rooms.values()) { disposeRoom(io, room); } rooms.clear(); }, disconnectGraceMs);

  io.on("connection", (socket) => {
    const on = safeHandlers(socket);
    socket.use(([event, payload], next) => {
      if (!isBombPayload(event, payload)) {
        emitError(socket, "invalid_payload", "Não foi possível entender essa ação.");
        return next(new Error("Invalid Bomb Game payload"));
      }
      next();
    });
    on("error", () => { /* Malformed packets are reported by middleware. */ });
    on("sync_time", (reply) => reply(Date.now()));
    on("create_room", ({ playerName, hintsEnabled = true, classroomCode, levelId = 1 }) => {
      if (!isBombLevelId(levelId)) return emitError(socket, "invalid_level", "Esse nível ainda não está disponível.");
      const name = normalizeName(playerName);
      if (!name) return emitError(socket, "invalid_name", "Digite um nome com pelo menos 2 letras.");
      const normalizedClassroomCode = classroomCode ? normalizeClassroomCode(classroomCode) : null;
      if (classroomCode && (!normalizedClassroomCode || !classroomStore.getClassroom(normalizedClassroomCode))) {
        return emitError(socket, "classroom_not_found", "Turma não encontrada.");
      }

      leaveExistingRoom(io, socket);
      const code = generateRoomCode(new Set(rooms.keys()));
      const room: Room = {
        code,
        players: [createPlayer(playerChannel(socket), 0, name), null],
        visibility: normalizedClassroomCode ? "classroom" : "private",
        classroomCode: normalizedClassroomCode,
        hintsEnabled: Boolean(hintsEnabled),
        phase: "role_selection",
        lives: getBombLevel(levelId).lives,
        level: createBombLevel(levelId),
        roundId: randomUUID(),
        countdownEndsAt: null,
        timerEndsAt: null,
        replayCountdownEndsAt: null,
        resultReason: null,
        createdAt: Date.now(),
        replayVotes: new Set(),
        processedActionIds: new Set(),
        lastOrderingMistake: null,
        waitingTimeout: null,
        countdownTimeout: null,
        roundTimeout: null,
        replayTimeout: null,
        closeTimeout: null,
      };
      rooms.set(code, room);
      socket.join(code);
      room.waitingTimeout = setTimeout(() => closeRoom(io, room, "A sala expirou porque ninguém entrou a tempo."), WAITING_ROOM_TTL_MS);
      socket.emit("room_created", roomPayload(room, 0));
      broadcastClassroomRooms(io, room.classroomCode);
    });

    on("join_room", ({ code: rawCode, playerName }) => {
      const code = rawCode.trim().toUpperCase();
      const name = normalizeName(playerName);
      if (!name) return emitError(socket, "invalid_name", "Digite um nome com pelo menos 2 letras.");
      const room = rooms.get(code);
      if (!room) return emitError(socket, "room_not_found", "Sala não encontrada.");
      if (room.phase !== "role_selection" || room.players[1]) return emitError(socket, "room_full", "Essa sala não está disponível.");
      leaveExistingRoom(io, socket);
      room.players[1] = createPlayer(playerChannel(socket), 1, name);
      if (room.waitingTimeout) clearTimeout(room.waitingTimeout);
      room.waitingTimeout = null;
      socket.join(code);
      socket.emit("room_joined", roomPayload(room, 1));
      broadcast(io, room);
      broadcastClassroomRooms(io, room.classroomCode);
    });

    on("join_classroom", ({ code }) => {
      const normalizedCode = normalizeClassroomCode(code);
      const classroom = normalizedCode ? classroomStore.getClassroom(normalizedCode) : undefined;
      if (!normalizedCode || !classroom) return emitError(socket, "classroom_not_found", "Turma não encontrada.");
      socket.join(classroomChannel(normalizedCode));
      socket.emit("classroom_joined", { classroomCode: normalizedCode, expiresAt: classroom.expiresAt, openRooms: getOpenClassroomRooms(normalizedCode) });
    });

    on("leave_classroom", ({ code }) => {
      const normalizedCode = normalizeClassroomCode(code);
      if (normalizedCode) socket.leave(classroomChannel(normalizedCode));
    });

    on("list_open_rooms", ({ classroomCode }) => {
      const normalizedCode = normalizeClassroomCode(classroomCode);
      if (!normalizedCode || !classroomStore.getClassroom(normalizedCode)) return emitError(socket, "classroom_not_found", "Turma não encontrada.");
      socket.join(classroomChannel(normalizedCode));
      socket.emit("classroom_rooms_updated", { classroomCode: normalizedCode, openRooms: getOpenClassroomRooms(normalizedCode) });
    });

    on("set_role_preference", ({ code, preference }) => {
      const found = authorizedRoom(socket, code);
      if (!found || found.room.phase !== "role_selection" || !["bomb", "manual", "either"].includes(preference)) return;
      found.player.preference = preference;
      found.player.ready = false;
      broadcast(io, found.room);
    });

    on("set_ready", ({ code, ready }) => {
      const found = authorizedRoom(socket, code);
      if (!found || found.room.phase !== "role_selection" || !found.room.players[0] || !found.room.players[1]) return;
      found.player.ready = Boolean(ready);
      if (found.room.players.every((player) => player?.ready)) startRoleCountdown(io, found.room);
      else broadcast(io, found.room);
    });

    on("submit_action", ({ code, actionId, roundId, intent }) => {
      const found = authorizedRoom(socket, code);
      if (!found || found.room.phase !== "playing" || !found.player.role) return;
      if (found.room.timerEndsAt !== null && Date.now() >= found.room.timerEndsAt) {
        endRound(io, found.room, "lost", "time");
        return;
      }
      // Old Level 1 clients can still play; all other levels require a round token.
      if ((roundId !== undefined || found.room.level.id !== 1) && roundId !== found.room.roundId) return;
      if (typeof actionId !== "string" || !actionId || actionId.length > 100) return;
      const actionKey = `${found.player.seat}:${actionId}`;
      if (found.room.processedActionIds.has(actionKey)) return;
      // Treat a rapid repeat of the same wrong button as one attempt, including legacy clients.
      const previousMistake = found.room.lastOrderingMistake;
      if (found.room.level.id === 1 && intent?.type === "select_ordering_number" &&
          previousMistake?.value === intent.value && previousMistake.progress === found.room.level.state.orderingProgress.length && Date.now() - previousMistake.at < 600) {
        socket.emit("state_updated", statePayload(found.room, found.player.seat));
        return;
      }
      const result = applyBombLevelIntent(found.room.level, found.player.role, intent);
      if (!result.accepted) {
        socket.emit("state_updated", statePayload(found.room, found.player.seat));
        return;
      }
      found.room.processedActionIds.add(actionKey);
      if (result.mistake) {
        if (intent.type === "select_ordering_number" && found.room.level.id === 1) found.room.lastOrderingMistake = { value: intent.value, at: Date.now(), progress: found.room.level.state.orderingProgress.length };
        found.room.lives -= 1;
        if (found.room.lives === 0) endRound(io, found.room, "lost", "lives");
      }
      if (result.completed) endRound(io, found.room, "won", "completed");
      if (found.room.phase === "playing") broadcast(io, found.room);
    });

    on("set_replay_vote", ({ code, wantsReplay }) => {
      const found = authorizedRoom(socket, code);
      if (!found || !["won", "lost"].includes(found.room.phase)) return;
      found.room.replayVotes = new Set(updateReplayVotes([...found.room.replayVotes], found.player.seat, wantsReplay));
      if (found.room.replayVotes.size === 2) startReplayCountdown(io, found.room);
      else broadcast(io, found.room);
    });

    on("leave_room", ({ code }) => {
      const found = authorizedRoom(socket, code);
      if (found) closeRoom(io, found.room, "Seu parceiro saiu da sala.");
    });

    on("disconnect", () => {
      const found = findBySocket(playerChannel(socket));
      if (found) closeRoom(io, found.room, "A sala foi encerrada porque um jogador não voltou.");
    });
  });

function startRoleCountdown(io: BombNamespace, room: Room): void {
  assignRoles(room);
  room.phase = "countdown";
  room.countdownEndsAt = Date.now() + COUNTDOWN_MS;
  broadcast(io, room);
  room.countdownTimeout = setTimeout(() => {
    if (!rooms.has(room.code) || room.phase !== "countdown") return;
    room.phase = "playing";
    room.countdownEndsAt = null;
    const duration = getBombLevel(room.level.id).durationSeconds * 1000;
    room.timerEndsAt = Date.now() + duration;
    broadcast(io, room);
    room.roundTimeout = setTimeout(() => endRound(io, room, "lost", "time"), duration);
  }, COUNTDOWN_MS);
}

function startReplayCountdown(io: BombNamespace, room: Room): void {
  room.phase = "replay_countdown";
  room.replayCountdownEndsAt = Date.now() + REPLAY_COUNTDOWN_MS;
  broadcast(io, room);
  room.replayTimeout = setTimeout(() => {
    if (!rooms.has(room.code) || room.phase !== "replay_countdown") return;
    room.phase = "role_selection";
    room.lives = getBombLevel(room.level.id).lives;
    room.level = createBombLevel(room.level.id);
    room.roundId = randomUUID();
    room.countdownEndsAt = null;
    room.timerEndsAt = null;
    room.replayCountdownEndsAt = null;
    room.resultReason = null;
    room.replayVotes.clear();
    room.processedActionIds.clear();
    room.lastOrderingMistake = null;
    room.players.forEach((player) => { if (player) { player.ready = false; player.role = null; } });
    broadcast(io, room);
  }, REPLAY_COUNTDOWN_MS);
}

function assignRoles(room: Room): void {
  const first = room.players[0]!;
  const second = room.players[1]!;
  [first.role, second.role] = assignBombRoles(first.preference, second.preference);
}

function endRound(io: BombNamespace, room: Room, phase: "won" | "lost", reason: Room["resultReason"]): void {
  if (room.phase !== "playing") return;
  room.phase = phase;
  room.resultReason = reason;
  room.timerEndsAt = null;
  if (room.roundTimeout) clearTimeout(room.roundTimeout);
  room.roundTimeout = null;
  broadcast(io, room);
}

function broadcast(io: BombNamespace, room: Room): void {
  room.players.forEach((player) => {
    if (player?.connected) io.to(player.socketId).emit("state_updated", statePayload(room, player.seat));
  });
  activeClassroomMonitor.notifyClassroomChanged(room.classroomCode);
}

function viewFor(room: Room, seat: PlayerSeat): BombGameViewState | null {
  const role = room.players[seat]?.role;
  if (!role) return null;
  const shared = {
    serverNow: Date.now(),
    roundId: room.roundId,
    phase: room.phase,
    lives: room.lives,
    hintsEnabled: room.hintsEnabled,
    countdownEndsAt: room.countdownEndsAt,
    timerEndsAt: room.timerEndsAt,
    replayCountdownEndsAt: room.replayCountdownEndsAt,
    replayVotes: [...room.replayVotes],
    completedSections: room.level.state.completedSections,
    eventId: room.level.state.lastEventId,
    mistake: room.level.state.lastMistake,
    resultReason: room.resultReason,
  };
  return projectBombLevel(room.level, role, shared);
}

function getOpenClassroomRooms(classroomCode: ClassroomCode): OpenRoomSummary[] {
  return [...rooms.values()]
    .filter((room) => room.visibility === "classroom" && room.classroomCode === classroomCode && room.phase === "role_selection" && room.players[0]?.connected && !room.players[1])
    .map((room) => ({ code: room.code, hostName: room.players[0]?.name ?? "", levelId: room.level.id, hintsEnabled: room.hintsEnabled }))
    .sort((left, right) => left.hostName.localeCompare(right.hostName));
}

function broadcastClassroomRooms(io: BombNamespace, classroomCode: ClassroomCode | null): void {
  if (!classroomCode) return;
  io.to(classroomChannel(classroomCode)).emit("classroom_rooms_updated", { classroomCode, openRooms: getOpenClassroomRooms(classroomCode) });
  activeClassroomMonitor.notifyClassroomChanged(classroomCode);
}

function roomPayload(room: Room, seat: PlayerSeat) { return { code: room.code, hintsEnabled: room.hintsEnabled, levelId: room.level.id, seat, players: playersFor(room), state: viewFor(room, seat) }; }
function statePayload(room: Room, seat: PlayerSeat) { return { code: room.code, hintsEnabled: room.hintsEnabled, levelId: room.level.id, players: playersFor(room), state: viewFor(room, seat) }; }
function playersFor(room: Room): RoomPlayerInfo[] { return room.players.filter((player): player is Player => Boolean(player)).map(({ seat, name, connected, preference, role, ready }) => ({ seat, name, connected, preference, role, ready })); }
function createPlayer(socketId: string, seat: PlayerSeat, name: string): Player { return { socketId, seat, name, connected: true, preference: "either", role: null, ready: false }; }
function normalizeName(value: string): string | null { const name = value.trim().slice(0, 20); return name.length >= 2 ? name : null; }
function normalizeClassroomCode(value: string): ClassroomCode | null { const code = value.trim().toUpperCase(); return /^[A-HJ-KM-NP-Z]{4}$/.test(code) ? code : null; }
function classroomChannel(code: ClassroomCode): string { return `classroom:${code}`; }
function authorizedRoom(socket: BombSocket, rawCode: string) { const room = rooms.get(rawCode.trim().toUpperCase()); const player = room?.players.find((item) => item?.socketId === playerChannel(socket)); return room && player ? { room, player } : null; }
function findBySocket(socketId: string) { for (const room of rooms.values()) { const player = room.players.find((item) => item?.socketId === socketId); if (player) return { room, player }; } return null; }
function leaveExistingRoom(io: BombNamespace, socket: BombSocket): void { const found = findBySocket(playerChannel(socket)); if (found) closeRoom(io, found.room, "A sala foi encerrada."); }
function closeRoom(io: BombNamespace, room: Room, message: string): void { if (!rooms.has(room.code)) return; [room.waitingTimeout, room.countdownTimeout, room.roundTimeout, room.replayTimeout, room.closeTimeout].forEach((timer) => { if (timer) clearTimeout(timer); }); io.to(room.code).emit("room_closed", { code: room.code, message }); disposeRoom(io, room); rooms.delete(room.code); broadcastClassroomRooms(io, room.classroomCode); }
function emitError(socket: BombSocket, code: string, message: string): void { socket.emit("multiplayer_error", { code, message }); }

}
