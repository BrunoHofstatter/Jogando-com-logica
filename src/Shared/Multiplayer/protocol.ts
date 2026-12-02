export interface ReliableServerEvents {
  session_ready: (payload: { token: string; hasRoom: boolean }) => void;
  session_interrupted: (payload: { code: string }) => void;
  session_restored: () => void;
  operation_result: (payload: { requestId: string; ok: boolean }) => void;
}

export interface RoomRequest { requestId?: string }
