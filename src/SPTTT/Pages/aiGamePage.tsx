import { useLocation, useNavigate } from "react-router-dom";
import SPTTT from "../Components/SPTTT";
import { useState, useEffect } from "react";
import { useDifficultyLock } from "../../Shared/Hooks/useDifficultyLock";
import { ROUTES } from "../../routes";
import { createInitialState } from "../Logic/v2";
import type { SptttState } from "../Logic/v2";
import { formatAiDifficulty } from "../../analytics/events";
import { useBoardGameAnalytics } from "../../analytics/useBoardGameAnalytics";


export default function SPTTTAIPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const difficulty = Number(location.state?.difficulty || 1);
  const { unlockNext } = useDifficultyLock("spttt");

  const [gameState, setGameState] = useState<SptttState>(() =>
    createInitialState(),
  );

  useEffect(() => {
    setGameState(createInitialState());
  }, [difficulty]);

  useBoardGameAnalytics({
    context: {
      gameId: "super_jogo_da_velha",
      gameMode: "ai",
      usageContext: "standard",
      playerSlotCount: 1,
      difficulty: formatAiDifficulty(difficulty),
    },
    isReady: true,
    status: gameState.status,
    winner: gameState.winner,
    perspective: "X",
    isDraw: gameState.winner === "tie",
  });


  const handleUnlock = () => {
    unlockNext(difficulty);
  };

  const handleMenu = () => {
    navigate(ROUTES.SPTTT_RULES);
  };

  const handleNextLevel = () => {
    navigate(ROUTES.SPTTT_AI, { state: { difficulty: difficulty + 1 }, replace: true });
  };

  const showNextLevel = difficulty < 4;


  return (
    <div className="spttt-page">
      <SPTTT
        gameState={gameState}
        onGameStateChange={setGameState}
        isAiMode={true}
        difficulty={difficulty as 1 | 2 | 3 | 4}
        onUnlockNext={handleUnlock}
        onMenu={handleMenu}
        onNextLevel={handleNextLevel}
        showNextLevel={showNextLevel}
      />
    </div>
  );
}
