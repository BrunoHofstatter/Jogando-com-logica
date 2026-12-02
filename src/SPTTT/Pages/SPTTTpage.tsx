import SPTTT from "../Components/SPTTT";
import { useState } from "react";
import { createInitialState } from "../Logic/v2";
import type { SptttState } from "../Logic/v2";
import { useBoardGameAnalytics } from "../../analytics/useBoardGameAnalytics";

export default function SPTTTPage() {
  const [gameState, setGameState] = useState<SptttState>(() =>
    createInitialState(),
  );

  useBoardGameAnalytics({
    context: {
      gameId: "super_jogo_da_velha",
      gameMode: "local_multiplayer",
      usageContext: "standard",
      playerSlotCount: 2,
    },
    isReady: true,
    status: gameState.status,
    winner: gameState.winner,
    isDraw: gameState.winner === "tie",
  });
  return (
    <div className="spttt-page">
      <SPTTT gameState={gameState} onGameStateChange={setGameState} />
    </div>
  );
}
