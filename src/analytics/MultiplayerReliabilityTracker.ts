import {
  analytics,
  type GameId,
  type MultiplayerConnectionStage,
  type MultiplayerDisconnectErrorCode,
  type MultiplayerDisconnectParameters,
  type MultiplayerJoinErrorCode,
  type MultiplayerJoinResultParameters,
  type MultiplayerJoinType,
} from "./events";

type JoinResultSender = (parameters: MultiplayerJoinResultParameters) => boolean;
type DisconnectSender = (parameters: MultiplayerDisconnectParameters) => boolean;

interface RoomContext {
  gameId: GameId;
  joinType: MultiplayerJoinType;
}

interface PendingJoin extends RoomContext {
  startedAt: number;
}

const SERVER_JOIN_ERROR_CODES = new Set<MultiplayerJoinErrorCode>([
  "classroom_not_found",
  "invalid_name",
  "room_full",
  "room_not_found",
  "room_not_joinable",
]);

export class MultiplayerReliabilityTracker {
  private pendingJoin: PendingJoin | null = null;
  private pendingCreatedRoom: PendingJoin | null = null;
  private activeRoom: RoomContext | null = null;
  private confirmedRoom: RoomContext | null = null;

  constructor(
    private readonly sendJoinResult: JoinResultSender =
      analytics.multiplayerJoinResult,
    private readonly sendDisconnect: DisconnectSender =
      analytics.multiplayerDisconnected,
    private readonly now: () => number = Date.now,
    private readonly sendCreateResult: JoinResultSender = analytics.multiplayerRoomCreateResult,
  ) {}

  startJoin(gameId: GameId, joinType: MultiplayerJoinType): void {
    this.confirmedRoom = null;
    this.pendingCreatedRoom = null;
    this.activeRoom = null;
    this.pendingJoin = {
      gameId,
      joinType,
      startedAt: this.now(),
    };
  }

  startRoomCreation(gameId: GameId, joinType: MultiplayerJoinType): void {
    this.confirmedRoom = null;
    this.pendingJoin = null;
    this.activeRoom = null;
    this.pendingCreatedRoom = { gameId, joinType, startedAt: this.now() };
  }

  roomCreated(): boolean {
    if (!this.pendingCreatedRoom) {
      return false;
    }

    this.activeRoom = { gameId: this.pendingCreatedRoom.gameId, joinType: this.pendingCreatedRoom.joinType };
    this.confirmedRoom = this.activeRoom;
    this.finishCreation(true);
    this.pendingCreatedRoom = null;
    return true;
  }

  joinSucceeded(): boolean {
    if (!this.pendingJoin) {
      if (this.pendingCreatedRoom) return this.roomCreated();
      this.activeRoom = this.confirmedRoom;
      return false;
    }

    this.activeRoom = {
      gameId: this.pendingJoin.gameId,
      joinType: this.pendingJoin.joinType,
    };
    this.confirmedRoom = this.activeRoom;
    return this.finishJoin(true);
  }

  failConnection(errorCode: "network_error" | "server_unavailable"): boolean {
    return this.finishCreation(false, errorCode) || this.finishJoin(false, errorCode);
  }

  failServer(rawErrorCode: string): boolean {
    if (this.pendingCreatedRoom) {
      if (
        rawErrorCode === "classroom_not_found"
        && this.pendingCreatedRoom.joinType !== "classroom_room"
      ) {
        return false;
      }

      this.finishCreation(false, "server_error");
      return false;
    }

    if (!this.pendingJoin) {
      return false;
    }

    if (
      rawErrorCode === "classroom_not_found"
      && this.pendingJoin.joinType !== "classroom_room"
    ) {
      return false;
    }

    const errorCode = SERVER_JOIN_ERROR_CODES.has(
      rawErrorCode as MultiplayerJoinErrorCode,
    )
      ? (rawErrorCode as MultiplayerJoinErrorCode)
      : "server_error";

    return this.finishJoin(false, errorCode);
  }

  disconnected(socketReason: string, currentStatus: string): boolean {
    // A transport attempt can recover; only the connection controller finalizes a failure.
    const joinFailed = false;
    const activeRoom = this.activeRoom;
    this.activeRoom = null;

    if (
      socketReason === "io client disconnect"
      || currentStatus === "ended"
      || !activeRoom
    ) {
      return joinFailed;
    }

    return this.sendDisconnect({
      ...activeRoom,
      connectionStage: normalizeConnectionStage(currentStatus),
      errorCode: normalizeDisconnectErrorCode(socketReason),
    });
  }

  reset(): void {
    this.confirmedRoom = null;
    this.pendingJoin = null;
    this.pendingCreatedRoom = null;
    this.activeRoom = null;
  }

  private finishJoin(
    success: boolean,
    errorCode?: MultiplayerJoinErrorCode,
  ): boolean {
    if (!this.pendingJoin) {
      return false;
    }

    const pendingJoin = this.pendingJoin;
    this.pendingJoin = null;

    return this.sendJoinResult({
      gameId: pendingJoin.gameId,
      joinType: pendingJoin.joinType,
      success,
      waitMs: Math.max(0, Math.round(this.now() - pendingJoin.startedAt)),
      errorCode: success ? undefined : errorCode,
    });
  }

  private finishCreation(success: boolean, errorCode?: MultiplayerJoinErrorCode): boolean {
    const pending = this.pendingCreatedRoom;
    if (!pending) return false;
    this.pendingCreatedRoom = null;
    return this.sendCreateResult({ gameId: pending.gameId, joinType: pending.joinType, success, waitMs: Math.max(0, Math.round(this.now() - pending.startedAt)), errorCode });
  }
}

function normalizeConnectionStage(status: string): MultiplayerConnectionStage {
  return status === "playing" ? "playing" : "waiting";
}

function normalizeDisconnectErrorCode(
  socketReason: string,
): MultiplayerDisconnectErrorCode {
  switch (socketReason) {
    case "io server disconnect":
      return "server_disconnect";
    case "ping timeout":
      return "timeout";
    case "transport error":
      return "transport_error";
    default:
      return "network_error";
  }
}
