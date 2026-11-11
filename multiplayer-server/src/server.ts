import http from "node:http";

import express from "express";
import { logLifecycle, shutdownReliability } from "./sockets/reliability.ts";
import { Server, type Namespace } from "socket.io";

import type {
  CacaSomaClientToServerEvents,
  CacaSomaServerToClientEvents,
} from "../../src/Caca_soma/Logic/multiplayer/protocol.ts";
import type {
  CrownChaseClientToServerEvents,
  CrownChaseServerToClientEvents,
} from "../../src/CrownChase/Logic/multiplayer/protocol.ts";
import type {
  MathWarClientToServerEvents,
  MathWarServerToClientEvents,
} from "../../src/MathWar/Logic/multiplayer/protocol.ts";
import type {
  StopClientToServerEvents,
  StopServerToClientEvents,
} from "../../src/Stop/Logic/multiplayer/protocol.ts";
import type {
  SptttClientToServerEvents,
  SptttServerToClientEvents,
} from "../../src/SPTTT/Logic/multiplayer/protocol.ts";
import type {
  BombGameClientToServerEvents,
  BombGameServerToClientEvents,
} from "../../src/BombGame/Logic/multiplayer/protocol.ts";
import { registerRoomHandlers } from "./sockets/registerRoomHandlers.ts";
import { registerCacaSomaRoomHandlers } from "./sockets/registerCacaSomaRoomHandlers.ts";
import { registerMathWarRoomHandlers } from "./sockets/registerMathWarRoomHandlers.ts";
import { registerStopRoomHandlers } from "./sockets/registerStopRoomHandlers.ts";
import { registerSptttRoomHandlers } from "./sockets/registerSptttRoomHandlers.ts";
import { registerBombGameRoomHandlers } from "./sockets/registerBombGameRoomHandlers.ts";
import { createClassroomStore } from "./classrooms/classroomStore.ts";
import {
  createClassroomMonitor,
  getClassroomMonitorChannel,
} from "./classrooms/classroomMonitor.ts";

export function createMultiplayerServer({ disconnectGraceMs = 30_000 }: { disconnectGraceMs?: number } = {}) {
  const app = express();
  const httpServer = http.createServer(app);
  const allowedOrigins = resolveAllowedOrigins(process.env.CLIENT_ORIGINS);
  const io = new Server(httpServer, {
    maxHttpBufferSize: 64 * 1024,
    cors: {
      origin: allowedOrigins.length === 0 ? true : allowedOrigins,
      methods: ["GET", "POST"],
    },
  });

  app.get("/health", (_request, response) => {
    response.json({
      ok: true,
      service: "jogando-com-logica-multiplayer",
      timestamp: new Date().toISOString(),
    });
  });

  const crownChaseNamespace = io.of("/") as Namespace<
    CrownChaseClientToServerEvents,
    CrownChaseServerToClientEvents
  >;
  const cacaSomaNamespace = io.of("/caca-soma") as Namespace<
    CacaSomaClientToServerEvents,
    CacaSomaServerToClientEvents
  >;
  const mathWarNamespace = io.of("/math-war") as Namespace<
    MathWarClientToServerEvents,
    MathWarServerToClientEvents
  >;
  const stopNamespace = io.of("/stop") as Namespace<
    StopClientToServerEvents,
    StopServerToClientEvents
  >;
  const sptttNamespace = io.of("/spttt") as Namespace<
    SptttClientToServerEvents,
    SptttServerToClientEvents
  >;
  const bombGameNamespace = io.of("/bomb-game") as Namespace<
    BombGameClientToServerEvents,
    BombGameServerToClientEvents
  >;

  const classroomStore = createClassroomStore((classroomCode) => {
    const payload = {
      classroomCode,
      message: "Essa turma não está mais disponível.",
    };

    crownChaseNamespace.to(getClassroomChannel(classroomCode)).emit("classroom_unavailable", payload);
    const monitorChannel = getClassroomMonitorChannel(classroomCode);
    crownChaseNamespace.to(monitorChannel).emit("classroom_unavailable", payload);
    crownChaseNamespace.in(monitorChannel).socketsLeave(monitorChannel);
    sptttNamespace.to(getClassroomChannel(classroomCode)).emit("classroom_unavailable", payload);
    mathWarNamespace.to(getClassroomChannel(classroomCode)).emit("classroom_unavailable", payload);
    cacaSomaNamespace.to(getClassroomChannel(classroomCode)).emit("classroom_unavailable", payload);
    stopNamespace.to(getClassroomChannel(classroomCode)).emit("classroom_unavailable", payload);
    bombGameNamespace.to(getClassroomChannel(classroomCode)).emit("classroom_unavailable", payload);
  });

  const classroomMonitor = createClassroomMonitor((payload) => {
    crownChaseNamespace
      .to(getClassroomMonitorChannel(payload.classroomCode))
      .emit("classroom_monitor_updated", payload);
  });

  registerRoomHandlers(crownChaseNamespace, classroomStore, classroomMonitor, disconnectGraceMs);
  registerCacaSomaRoomHandlers(cacaSomaNamespace, classroomStore, classroomMonitor, disconnectGraceMs);
  registerMathWarRoomHandlers(mathWarNamespace, classroomStore, classroomMonitor, disconnectGraceMs);
  registerStopRoomHandlers(stopNamespace, classroomStore, classroomMonitor, disconnectGraceMs);
  registerSptttRoomHandlers(sptttNamespace, classroomStore, classroomMonitor, disconnectGraceMs);
  registerBombGameRoomHandlers(bombGameNamespace, classroomStore, classroomMonitor, disconnectGraceMs);

  let stopping = false;
  const close = async () => {
    if (stopping) return;
    stopping = true;
    logLifecycle("server_stopping", "/");
    for (const namespace of [crownChaseNamespace, mathWarNamespace, sptttNamespace, cacaSomaNamespace, stopNamespace, bombGameNamespace]) {
      namespace.emit("room_closed", { code: "", reason: "room_expired", message: "O servidor está reiniciando. Entre em uma nova sala em instantes." });
      shutdownReliability(namespace);
    }
    classroomStore.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    // Socket disconnects during close must not leave recovery timers behind.
    for (const namespace of [crownChaseNamespace, mathWarNamespace, sptttNamespace, cacaSomaNamespace, stopNamespace, bombGameNamespace]) shutdownReliability(namespace);
  };

  return {
    app,
    httpServer,
    io,
    close,
  };
}

function resolveAllowedOrigins(rawValue: string | undefined): string[] {
  if (!rawValue) {
    return [];
  }

  return rawValue
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function getClassroomChannel(classroomCode: string): string {
  return `classroom:${classroomCode}`;
}
