import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { expect, it, vi } from "vitest";
import { createMultiplayerServer } from "../server.ts";
import type { LanguageBombViewState, LanguageManualViewState, RoomPayload, StatePayload } from "../../../src/BombGame/Logic/multiplayer/protocol.ts";
import { readSegment, type LanguageIntent } from "../../../src/BombGame/Logic/language.ts";

function next<T>(socket: Socket, event: string, matches: (value: T) => boolean = () => true): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.off(event, listener); reject(new Error(`Timed out: ${event}`)); }, 8000);
    const listener = (value: T) => { if (!matches(value)) return; clearTimeout(timeout); socket.off(event, listener); resolve(value); };
    socket.on(event, listener);
  });
}
const sync = (socket: Socket) => new Promise<number>((resolve) => socket.emit("sync_time", resolve));

it("plays Language with authoritative roles, round tokens, duplicate protection, win, loss and fresh replay", async () => {
  const server = createMultiplayerServer();
  await new Promise<void>(resolve => server.httpServer.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}/bomb-game`;
  const bomb = io(url, { forceNew: true, transports: ["websocket"] }), manual = io(url, { forceNew: true, transports: ["websocket"] });
  let code: string | null = null; let state: LanguageBombViewState; let manualState: LanguageManualViewState; let sequence = 0;
  bomb.on("state_updated", (p: StatePayload) => { if (p.state) state = p.state as LanguageBombViewState; });
  manual.on("state_updated", (p: StatePayload) => { if (p.state) manualState = p.state as LanguageManualViewState; });
  try {
    await Promise.all([next(bomb, "connect"), next(manual, "connect")]);
    const created = next<RoomPayload>(bomb, "room_created"); bomb.emit("create_room", { playerName: "Bomba", levelId: 2, hintsEnabled: true }); code = (await created).code;
    const joined = next<RoomPayload>(manual, "room_joined"); manual.emit("join_room", { code, playerName: "Manual" }); await joined;
    const start = async () => {
      const playing = next<StatePayload>(bomb, "state_updated", p => p.state?.phase === "playing");
      const manualPlaying = next<StatePayload>(manual, "state_updated", p => p.state?.phase === "playing");
      bomb.emit("set_role_preference", { code, preference: "bomb" }); manual.emit("set_role_preference", { code, preference: "manual" });
      bomb.emit("set_ready", { code, ready: true }); manual.emit("set_ready", { code, ready: true }); await Promise.all([playing, manualPlaying]);
    };
    const send = async (intent: LanguageIntent) => {
      const event = state.eventId; const updated = next<StatePayload>(bomb, "state_updated", p => (p.state?.eventId ?? 0) > event);
      bomb.emit("submit_action", { code, roundId: state.roundId, actionId: `action-${sequence++}`, intent }); await updated;
    };
    const replay = async () => {
      const oldRound = state.roundId, oldGrid = state.grid.join("");
      const reset = next<StatePayload>(bomb, "state_updated", p => p.state === null && p.players.every(player => !player.ready));
      bomb.emit("set_replay_vote", { code, wantsReplay: true }); manual.emit("set_replay_vote", { code, wantsReplay: true }); await reset; await start();
      expect(state.roundId).not.toBe(oldRound); expect(state.grid.join("")).not.toBe(oldGrid); expect(state.completedSections).toEqual([]); expect(state.iconRevision).toBe(0); expect(state.lives).toBe(3);
      bomb.emit("submit_action", { code, roundId: oldRound, actionId: "old-round", intent: { type: "language_submit_symbol_answer", value: 3 } }); await sync(bomb); expect(state.lives).toBe(3);
    };
    await start();
    expect(state!.levelId).toBe(2); expect(state!.timerEndsAt! - state!.serverNow!).toBeGreaterThan(239000);
    expect(state!).not.toHaveProperty("placements"); expect(manualState!).not.toHaveProperty("grid");
    const wrong = { type: "language_submit_symbol_answer", value: 3 };
    bomb.emit("submit_action", { code, actionId: "missing-round", intent: wrong }); await sync(bomb); expect(state!.lives).toBe(3);
    manual.emit("submit_action", { code, roundId: state!.roundId, actionId: "wrong-role", intent: wrong }); await sync(manual); await sync(bomb); expect(state!.lives).toBe(3);
    const duplicate = { code, roundId: state!.roundId, actionId: "duplicate", intent: wrong };
    const mistake = next<StatePayload>(bomb, "state_updated", p => p.state?.lives === 2); bomb.emit("submit_action", duplicate); bomb.emit("submit_action", duplicate); await mistake; await sync(bomb); expect(state!.lives).toBe(2);
    await send({ type: "language_submit_symbol_answer", value: 4 });
    let selection: { start: number; end: number } | null = null;
    for (let i = 0; i < 42; i++) for (const step of [1, 7]) { const end = i + 3 * step; if ((step === 7 || Math.floor(i / 7) === Math.floor(end / 7)) && readSegment(state!.grid, 7, i, end) === "SOMA") selection = { start: i, end }; }
    expect(selection).not.toBeNull(); await send({ type: "language_select_word", ...selection! });
    for (const icon of ["heart", "x", "flag", "music"] as const) await send({ type: "language_select_icon", icon, revision: state!.iconRevision });
    await send({ type: "language_submit_spelled", row: 0, value: "cinquenta e nove" }); await send({ type: "language_submit_spelled", row: 1, value: "setenta e cinco" });
    expect(state!.phase).toBe("won"); expect(state!.completedSections).toHaveLength(4);
    await replay();
    for (let i = 0; i < 3; i++) await send({ type: "language_submit_symbol_answer", value: 3 });
    expect(state!.phase).toBe("lost"); expect(state!.lives).toBe(0); expect(state!.resultReason).toBe("lives"); await replay();
  } finally {
    vi.restoreAllMocks();
    if (code && bomb.connected) { const closed = next(bomb, "room_closed"); bomb.emit("leave_room", { code }); await closed; }
    bomb.disconnect(); manual.disconnect(); await new Promise<void>(resolve => server.io.close(() => resolve())); server.httpServer.close();
  }
}, 40000);
