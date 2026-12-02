import type { ReliableServerEvents } from "../../../Shared/Multiplayer/protocol";
import type {
  CacaSomaEvent,
  CacaSomaMatchState,
  DifficultyId,
} from "../v2";
import type {
  ClassroomCode,
  ClassroomUnavailablePayload,
} from "../../../CrownChase/Logic/multiplayer/protocol";

export type CacaSomaRoomCode = string;

export type CacaSomaRoomSeat = 0 | 1 | 2 | 3;

export type CacaSomaRoomMode = "1v1" | "2v2";

export type MultiplayerConnectionStatus =
  | "idle"
  | "connecting"
  | "waiting"
  | "playing"
  | "ended"
  | "disconnected";

export type MultiplayerErrorCode =
  | "invalid_name"
  | "invalid_settings"
  | "room_not_found"
  | "room_full"
  | "room_not_joinable"
  | "classroom_not_found"
  | "host_only"
  | "not_enough_players"
  | "illegal_move"
  | "cooldown_active"
  | "round_expired"
  | "unauthorized"
  | "server_error";

export interface CacaSomaRoomSettings {
  mode: CacaSomaRoomMode;
  difficultyId: DifficultyId;
  targetScore: 2 | 3 | 4 | 5;
}

export interface RoomPlayerInfo {
  seat: CacaSomaRoomSeat;
  team: 0 | 1;
  playerIndex: 0 | 1;
  name: string;
  connected: boolean;
  isHost: boolean;
}

export interface CreateRoomPayload {
  requestId?: string;
  playerName: string;
  mode?: CacaSomaRoomMode;
  classroomCode?: ClassroomCode;
}

export interface JoinRoomPayload {
  requestId?: string;
  code: CacaSomaRoomCode;
  playerName: string;
}

export interface UpdateRoomSettingsPayload {
  code: CacaSomaRoomCode;
  settingsPatch: Partial<CacaSomaRoomSettings>;
}

export interface StartMatchPayload {
  code: CacaSomaRoomCode;
}

export type PlayerIntent =
  | {
      type: "set_player_selection";
      cellIds: readonly number[];
    }
  | {
      type: "set_player_ready";
      ready: boolean;
    };

export interface SubmitActionPayload {
  code: CacaSomaRoomCode;
  intent: PlayerIntent;
}

export interface RequestRematchPayload {
  code: CacaSomaRoomCode;
}

export interface LeaveRoomPayload {
  code: CacaSomaRoomCode;
}

export interface RemovePlayerPayload {
  code: CacaSomaRoomCode;
  seat: CacaSomaRoomSeat;
}

export interface CacaSomaOpenRoomSummary {
  code: CacaSomaRoomCode;
  hostName: string;
  mode: CacaSomaRoomMode;
  playerCount: number;
  capacity: 2 | 4;
  difficultyId: DifficultyId;
  targetScore: 2 | 3 | 4 | 5;
}

export interface JoinClassroomPayload {
  code: ClassroomCode;
}

export interface LeaveClassroomPayload {
  code: ClassroomCode;
}

export interface ListOpenRoomsPayload {
  classroomCode: ClassroomCode;
}

export interface CacaSomaClassroomRoomsPayload {
  classroomCode: ClassroomCode;
  expiresAt?: number;
  openRooms: CacaSomaOpenRoomSummary[];
}

export interface RoomCreatedPayload {
  code: CacaSomaRoomCode;
  seat: CacaSomaRoomSeat;
  settings: CacaSomaRoomSettings;
  state: CacaSomaMatchState | null;
  players: RoomPlayerInfo[];
  serverNowMs: number;
}

export interface RoomJoinedPayload {
  code: CacaSomaRoomCode;
  seat: CacaSomaRoomSeat;
  settings: CacaSomaRoomSettings;
  state: CacaSomaMatchState | null;
  players: RoomPlayerInfo[];
  serverNowMs: number;
}

export interface RoomUpdatedPayload {
  code: CacaSomaRoomCode;
  settings: CacaSomaRoomSettings;
  state: CacaSomaMatchState | null;
  players: RoomPlayerInfo[];
  serverNowMs: number;
}

export interface RoomReadyPayload {
  code: CacaSomaRoomCode;
  settings: CacaSomaRoomSettings;
  state: CacaSomaMatchState;
  players: RoomPlayerInfo[];
  serverNowMs: number;
}

export interface StateUpdatedPayload {
  code: CacaSomaRoomCode;
  state: CacaSomaMatchState;
  events: CacaSomaEvent[];
  serverNowMs: number;
}

export interface RematchRequestedPayload {
  code: CacaSomaRoomCode;
  requestedBy: CacaSomaRoomSeat;
}

export interface RematchStartedPayload {
  code: CacaSomaRoomCode;
  state: CacaSomaMatchState;
  serverNowMs: number;
}

export interface PlayerLeftPayload {
  code: CacaSomaRoomCode;
  seat: CacaSomaRoomSeat;
  reason: "disconnect" | "leave_room";
  message: string;
}

export interface RoomClosedPayload {
  code: CacaSomaRoomCode;
  reason: "player_left" | "room_expired";
  message: string;
}

export interface PlayerRemovedPayload {
  code: CacaSomaRoomCode;
  message: string;
}

export interface MultiplayerErrorPayload {
  code: MultiplayerErrorCode;
  message: string;
}

export interface CacaSomaClientToServerEvents {
  create_room: (payload: CreateRoomPayload) => void;
  join_room: (payload: JoinRoomPayload) => void;
  update_room_settings: (payload: UpdateRoomSettingsPayload) => void;
  start_match: (payload: StartMatchPayload) => void;
  submit_action: (payload: SubmitActionPayload) => void;
  request_rematch: (payload: RequestRematchPayload) => void;
  remove_player: (payload: RemovePlayerPayload) => void;
  leave_room: (payload: LeaveRoomPayload) => void;
  join_classroom: (payload: JoinClassroomPayload) => void;
  leave_classroom: (payload: LeaveClassroomPayload) => void;
  list_open_rooms: (payload: ListOpenRoomsPayload) => void;
}

export interface CacaSomaServerToClientEvents extends ReliableServerEvents {
  room_created: (payload: RoomCreatedPayload) => void;
  room_joined: (payload: RoomJoinedPayload) => void;
  room_updated: (payload: RoomUpdatedPayload) => void;
  room_ready: (payload: RoomReadyPayload) => void;
  state_updated: (payload: StateUpdatedPayload) => void;
  rematch_requested: (payload: RematchRequestedPayload) => void;
  rematch_started: (payload: RematchStartedPayload) => void;
  player_left: (payload: PlayerLeftPayload) => void;
  player_removed: (payload: PlayerRemovedPayload) => void;
  room_closed: (payload: RoomClosedPayload) => void;
  multiplayer_error: (payload: MultiplayerErrorPayload) => void;
  classroom_joined: (payload: CacaSomaClassroomRoomsPayload) => void;
  classroom_rooms_updated: (payload: CacaSomaClassroomRoomsPayload) => void;
  classroom_unavailable: (payload: ClassroomUnavailablePayload) => void;
}

export type { ClassroomCode };
