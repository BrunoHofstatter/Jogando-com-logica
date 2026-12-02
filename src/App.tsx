import CheckpointLauncher from "./RubiksClass/Testing/CheckpointLauncher";
import { LessonEntry } from "./RubiksClass/Testing/LessonEntry";
import { lessonCheckpoints } from "./RubiksClass/Testing/registry";
import StopPage from "./Stop/Pages/StopGamePage";
import Home from "./Main/Pages/Home";
import Jogos from "./Main/Pages/Jogos";
import Sobre from "./Main/Pages/Sobre";
import Contato from "./Main/Pages/Contato";
import JogoStop from "./Stop/Pages/RegrasPage";
import Teste from "./Main/Pages/Teste";
import SPTTT from "./SPTTT/Pages/RegrasSPTTT";
import SPTTTTutorialPage from "./SPTTT/Pages/tutorialPage";
import SPTTTTutorialGate from "./SPTTT/Tutorial/TutorialGate";
import JogoSPTTT from "./SPTTT/Pages/SPTTTpage";
import SPTTTAIPage from "./SPTTT/Pages/aiGamePage";
import SPTTTMultiplayerGamePage from "./SPTTT/Pages/multiplayerGamePage";
import SPTTTMultiplayerLobbyPage from "./SPTTT/Pages/multiplayerLobbyPage";
import VersusModePage from "./Caca_soma/Pages/VersusModePage";
import LevelSelectionPage from "./Caca_soma/Pages/LevelSelectionPage";
import LevelGamePage from "./Caca_soma/Pages/LevelGamePage";
import CacaSomaMultiplayerLobbyPage from "./Caca_soma/Pages/multiplayerLobbyPage";
import CacaSomaMultiplayerGamePage from "./Caca_soma/Pages/multiplayerGamePage";
// import ResultsPage from "./Caca_soma/Pages/ResultsPage";
import "./App.css";
import BaseGame from "./AA_baseGame/Pages/baseGamePage";
import RotateDeviceOverlay from "./Main/Components/RotateDeviceOverlay";
import { Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import DamasRegras from "./AA_baseGame/Pages/regrasPage";
import CrownChasePage from "./CrownChase/Pages/baseGamePage";
import CrownChaseTutorialPage from "./CrownChase/Pages/tutorialPage";
import TutorialGate from "./CrownChase/Tutorial/TutorialGate";
import CrownChaseRegras from "./CrownChase/Pages/regrasPage";
import CrownChaseAIPage from "./CrownChase/Pages/aiGamePage";
import CrownChaseMultiplayerGamePage from "./CrownChase/Pages/multiplayerGamePage";
import CrownChaseMultiplayerLobbyPage from "./CrownChase/Pages/multiplayerLobbyPage";
import CacaSomaRegras from "./Caca_soma/Pages/Regras_CacaSoma";
// Hidden Caça Soma rework prototype; lazy so it stays out of the main bundle.
const CacaSomaNovoSelectPage = lazy(() => import("./Caca_soma/Novo/NovoLevelSelectPage"));
const CacaSomaNovoGamePage = lazy(() => import("./Caca_soma/Novo/NovoLevelGamePage"));
import ClassMenu from "./RubiksClass/Classes/ClassMenu";
import Dimensions from "./RubiksClass/Classes/oldClass1/old_class1.tsx";
import CubeTestPage from "./RubiksClass/Classes/Class1_dimensions/CubeTestPage";
import Class1Dimensions from "./RubiksClass/Classes/Class1_dimensions/Class1Dimensions";
import Class2FaceArea from "./RubiksClass/Classes/Class2_faceArea/Class2FaceArea";
import Class3TotalSquares from "./RubiksClass/Classes/Class3_totalSquares/Class3TotalSquares";
import CalculationDemoPage from "./Shared/Calculation/CalculationDemoPage";
import MathWarRegras from "./MathWar/Pages/regrasPage";
import MathWarTutorialPage from "./MathWar/Pages/tutorialPage";
import MathWarTutorialGate from "./MathWar/Tutorial/TutorialGate";
import MathWarPage from "./MathWar/Pages/baseGamePage";
import MathWarAIPage from "./MathWar/Pages/aiGamePage";
import MathWarMultiplayerGamePage from "./MathWar/Pages/multiplayerGamePage";
import MathWarMultiplayerLobbyPage from "./MathWar/Pages/multiplayerLobbyPage";
import Manual from "./Main/Pages/manual";
import ClassroomsPage from "./Main/Pages/classroomsPage";
import LevelsMenuPage from "./Stop/Pages/LevelsMenuPage";
import StopMultiplayerGamePage from "./Stop/Pages/multiplayerGamePage";
import StopMultiplayerLobbyPage from "./Stop/Pages/multiplayerLobbyPage";
import BombGameRulesPage from "./BombGame/Pages/RegrasPage";
import BombGameLevelsMenuPage from "./BombGame/Pages/LevelsMenuPage";
import BombGamePage from "./BombGame/Pages/BombGamePage";
import BombGameMultiplayerLobbyPage from "./BombGame/Pages/multiplayerLobbyPage";
import PuzzleWireRulesPage from "./PuzzleWire/Pages/RegrasPage";
import PuzzleWireLevelsMenuPage from "./PuzzleWire/Pages/LevelsMenuPage";
import PuzzleWirePage from "./PuzzleWire/Pages/PuzzleWirePage";
import HousesRulesPage from "./Houses/Pages/RegrasPage";
import HousesLevelsMenuPage from "./Houses/Pages/LevelsMenuPage";
import HousesPage from "./Houses/Pages/HousesPage";
import {
  hasActiveCacaSomaMultiplayerSession,
  leaveCacaSomaMultiplayerRoom,
} from "./Caca_soma/Hooks/useCacaSomaMultiplayer";
import {
  hasActiveCrownChaseMultiplayerSession,
  leaveCrownChaseMultiplayerRoom,
} from "./CrownChase/Hooks/useCrownChaseMultiplayer";
import {
  hasActiveMathWarMultiplayerSession,
  leaveMathWarMultiplayerRoom,
} from "./MathWar/Hooks/useMathWarMultiplayer";
import {
  hasActiveStopMultiplayerSession,
  leaveStopMultiplayerRoom,
} from "./Stop/Hooks/useStopMultiplayer";
import {
  hasActiveSPTTTMultiplayerSession,
  leaveSPTTTMultiplayerRoom,
} from "./SPTTT/Hooks/useSPTTTMultiplayer";
import {
  hasActiveBombGameSession,
  leaveBombGameRoom,
} from "./BombGame/Hooks/useBombGameMultiplayer";
import { ROUTES } from "./routes";
import PageViewTracker from "./analytics/PageViewTracker";

const HIDDEN_RETURN_ROUTES = new Set([
  ROUTES.HOME,
  ROUTES.GAMES,
  ROUTES.ABOUT,
  ROUTES.CONTACT,
  ROUTES.MANUAL,
  ROUTES.CLASS_1,
  ROUTES.CLASS_2,
  ROUTES.CLASS_3
]);

const SHOW_UNIVERSAL_RETURN_BUTTON = true;

const DEFAULT_CHROME_COLOR = "#68c2e0";

function getChromeColor(pathname: string): string {
  if (pathname.startsWith("/bombgame")) return "#21070b";
  if (pathname.startsWith("/caca-soma")) return "#efc9c9";
  if (pathname.startsWith("/caca-coroa")) return "#d9b6fe";
  if (pathname.startsWith("/guerra-matematica")) return "#adfad2";
  if (pathname.startsWith("/super-jogo-da-velha")) return "#c2e4fa";
  if (
    pathname.startsWith("/stop") ||
    pathname.startsWith("/puzzle-wire") ||
    pathname.startsWith("/houses")
  ) {
    return "#ffbaba";
  }
  if (pathname === ROUTES.CLASS_MENU) return "#d8b4ff";
  if (pathname.startsWith("/aulas/")) return "#e0f2fe";

  return DEFAULT_CHROME_COLOR;
}

const RETURN_ROUTE_MAP: Record<string, string> = {
  [ROUTES.TEST]: ROUTES.HOME,
  [ROUTES.CLASSROOMS]: ROUTES.MANUAL,
  [ROUTES.STOP_RULES]: ROUTES.GAMES,
  [ROUTES.STOP_GAME]: ROUTES.STOP_RULES,
  [ROUTES.STOP_LEVELS]: ROUTES.STOP_RULES,
  [ROUTES.STOP_MP_LOBBY]: ROUTES.STOP_RULES,
  [ROUTES.STOP_MP_GAME]: ROUTES.STOP_MP_LOBBY,
  [ROUTES.BOMB_GAME_RULES]: ROUTES.GAMES,
  [ROUTES.BOMB_GAME_MP_LOBBY]: ROUTES.BOMB_GAME_RULES,
  [ROUTES.BOMB_GAME_MP_GAME]: ROUTES.BOMB_GAME_MP_LOBBY,
  [ROUTES.BOMB_GAME_LEVELS]: ROUTES.BOMB_GAME_RULES,
  [ROUTES.PUZZLE_WIRE_RULES]: ROUTES.GAMES,
  [ROUTES.PUZZLE_WIRE_GAME]: ROUTES.PUZZLE_WIRE_RULES,
  [ROUTES.PUZZLE_WIRE_LEVELS]: ROUTES.PUZZLE_WIRE_RULES,
  [ROUTES.HOUSES_RULES]: ROUTES.GAMES,
  [ROUTES.HOUSES_GAME]: ROUTES.HOUSES_RULES,
  [ROUTES.HOUSES_LEVELS]: ROUTES.HOUSES_RULES,
  [ROUTES.SPTTT_TUTORIAL]: ROUTES.SPTTT_RULES,
  [ROUTES.SPTTT_RULES]: ROUTES.GAMES,
  [ROUTES.SPTTT_GAME]: ROUTES.SPTTT_RULES,
  [ROUTES.SPTTT_AI]: ROUTES.SPTTT_RULES,
  [ROUTES.SPTTT_MP_LOBBY]: ROUTES.SPTTT_RULES,
  [ROUTES.SPTTT_MP_GAME]: ROUTES.SPTTT_MP_LOBBY,
  [ROUTES.CACA_SOMA_RULES]: ROUTES.GAMES,
  [ROUTES.CACA_SOMA_GAME]: ROUTES.CACA_SOMA_RULES,
  [ROUTES.CACA_SOMA_MP_LOBBY]: ROUTES.CACA_SOMA_RULES,
  [ROUTES.CACA_SOMA_MP_GAME]: ROUTES.CACA_SOMA_MP_LOBBY,
  [ROUTES.CACA_SOMA_LEVELS]: ROUTES.CACA_SOMA_RULES,
  [ROUTES.CACA_SOMA_NOVO]: ROUTES.CACA_SOMA_RULES,
  [ROUTES.DAMAS_RULES_BASE]: ROUTES.GAMES,
  [ROUTES.BASE_GAME]: ROUTES.DAMAS_RULES_BASE,
  [ROUTES.CROWN_CHASE_RULES]: ROUTES.GAMES,
  [ROUTES.CROWN_CHASE_GAME]: ROUTES.CROWN_CHASE_RULES,
  [ROUTES.CROWN_CHASE_TUTORIAL]: ROUTES.CROWN_CHASE_RULES,
  [ROUTES.CROWN_CHASE_AI]: ROUTES.CROWN_CHASE_RULES,
  [ROUTES.CROWN_CHASE_MP_LOBBY]: ROUTES.CROWN_CHASE_RULES,
  [ROUTES.CROWN_CHASE_MP_GAME]: ROUTES.CROWN_CHASE_MP_LOBBY,
  [ROUTES.CLASS_MENU]: ROUTES.GAMES,
  [ROUTES.CLASS_TESTS]: ROUTES.CLASS_MENU,
  [ROUTES.CLASS_1_OLD]: ROUTES.CLASS_MENU,
  [ROUTES.CLASS_1]: ROUTES.CLASS_MENU,
  [ROUTES.CLASS_2]: ROUTES.CLASS_MENU,
  [ROUTES.CLASS_3]: ROUTES.CLASS_MENU,
  [ROUTES.CUBE_TEST]: ROUTES.CLASS_MENU,
  [ROUTES.CALCULATION_DEMO]: ROUTES.HOME,
  [ROUTES.MATH_WAR_TUTORIAL]: ROUTES.MATH_WAR_RULES,
  [ROUTES.MATH_WAR_RULES]: ROUTES.GAMES,
  [ROUTES.MATH_WAR_GAME]: ROUTES.MATH_WAR_RULES,
  [ROUTES.MATH_WAR_AI]: ROUTES.MATH_WAR_RULES,
  [ROUTES.MATH_WAR_MP_LOBBY]: ROUTES.MATH_WAR_RULES,
  [ROUTES.MATH_WAR_MP_GAME]: ROUTES.MATH_WAR_MP_LOBBY,
};

function getReturnRoute(pathname: string): string | null {
  if (HIDDEN_RETURN_ROUTES.has(pathname)) {
    return null;
  }

  if (pathname.startsWith(`${ROUTES.CACA_SOMA_LEVELS}/`)) {
    return ROUTES.CACA_SOMA_RULES;
  }

  if (pathname.startsWith(`${ROUTES.CACA_SOMA_NOVO}/`)) {
    return ROUTES.CACA_SOMA_NOVO;
  }

  return RETURN_ROUTE_MAP[pathname] ?? ROUTES.GAMES;
}

function HomeButton() {
  const navigate = useNavigate();
  const location = useLocation();

  // Don't show on homepage
  if (location.pathname === "/") return null;

  return (
    <button
      className="back-button"
      onClick={() => {
        navigate(ROUTES.HOME);
      }}
      aria-label="Ir para a página inicial"
      type="button"
    >
      <img
        src={`${import.meta.env.BASE_URL}homeButton.png`}
        className="homeButton"
        alt=""
      />
    </button>
  );
}

function ReturnButton() {
  const navigate = useNavigate();
  const location = useLocation();

  if (!SHOW_UNIVERSAL_RETURN_BUTTON) {
    return null;
  }

  const returnRoute = getReturnRoute(location.pathname);

  if (!returnRoute) {
    return null;
  }

  return (
    <button
      className="universal-return-button"
      onClick={() => {
        navigate(returnRoute);
      }}
      aria-label="Voltar"
      type="button"
    >
      <ArrowLeft className="universal-return-icon" aria-hidden="true" />
    </button>
  );
}

function App() {
  const location = useLocation();

  useEffect(() => {
    const chromeColor = getChromeColor(location.pathname);
    document.body.style.backgroundColor = chromeColor;

    let metaThemeColor = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (!metaThemeColor) {
      metaThemeColor = document.createElement("meta");
      metaThemeColor.name = "theme-color";
      document.head.appendChild(metaThemeColor);
    }
    metaThemeColor.content = chromeColor;
  }, [location.pathname]);

  useEffect(() => {
    const isCrownChaseOnlineRoute = location.pathname.startsWith(ROUTES.CROWN_CHASE_MP_LOBBY) || location.pathname === ROUTES.CROWN_CHASE_TUTORIAL;
    const isMathWarOnlineRoute = location.pathname.startsWith(ROUTES.MATH_WAR_MP_LOBBY) || location.pathname === ROUTES.MATH_WAR_TUTORIAL;
    const isStopOnlineRoute = location.pathname.startsWith(ROUTES.STOP_MP_LOBBY);
    const isSPTTTOnlineRoute = location.pathname.startsWith(ROUTES.SPTTT_MP_LOBBY) || location.pathname === ROUTES.SPTTT_TUTORIAL;
    const isCacaSomaOnlineRoute = location.pathname.startsWith(ROUTES.CACA_SOMA_MP_LOBBY);
    const isBombGameRoute = location.pathname.startsWith(ROUTES.BOMB_GAME_MP_LOBBY);

    if (!isCrownChaseOnlineRoute && hasActiveCrownChaseMultiplayerSession()) {
      leaveCrownChaseMultiplayerRoom({ preserveName: true });
    }

    if (!isMathWarOnlineRoute && hasActiveMathWarMultiplayerSession()) {
      leaveMathWarMultiplayerRoom({ preserveName: true });
    }

    if (!isStopOnlineRoute && hasActiveStopMultiplayerSession()) {
      leaveStopMultiplayerRoom({ preserveName: true });
    }

    if (!isSPTTTOnlineRoute && hasActiveSPTTTMultiplayerSession()) {
      leaveSPTTTMultiplayerRoom({ preserveName: true });
    }

    if (!isCacaSomaOnlineRoute && hasActiveCacaSomaMultiplayerSession()) {
      leaveCacaSomaMultiplayerRoom({ preserveName: true });
    }

    if (!isBombGameRoute && hasActiveBombGameSession()) {
      leaveBombGameRoom();
    }
  }, [location.pathname]);

  return (
    <main>
      <PageViewTracker />
      {location.pathname !== ROUTES.SPTTT_TUTORIAL && location.pathname !== ROUTES.CROWN_CHASE_TUTORIAL && location.pathname !== ROUTES.MATH_WAR_TUTORIAL && <RotateDeviceOverlay />}
      <ReturnButton />
      <HomeButton />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path={ROUTES.GAMES} element={<Jogos />} />
        <Route path={ROUTES.ABOUT} element={<Sobre />} />
        <Route path={ROUTES.CONTACT} element={<Contato />} />
        <Route path={ROUTES.STOP_RULES} element={<JogoStop />} />
        <Route path={ROUTES.STOP_GAME} element={<StopPage />} />
        <Route path={ROUTES.STOP_LEVELS} element={<LevelsMenuPage />} />
        <Route path={ROUTES.STOP_MP_LOBBY} element={<StopMultiplayerLobbyPage />} />
        <Route path={ROUTES.STOP_MP_GAME} element={<StopMultiplayerGamePage />} />
        <Route path={ROUTES.BOMB_GAME_RULES} element={<BombGameRulesPage />} />
        <Route path={ROUTES.BOMB_GAME_MP_LOBBY} element={<BombGameMultiplayerLobbyPage />} />
        <Route path={ROUTES.BOMB_GAME_MP_GAME} element={<BombGamePage />} />
        <Route path={ROUTES.BOMB_GAME_LEVELS} element={<BombGameLevelsMenuPage />} />
        <Route path={ROUTES.PUZZLE_WIRE_RULES} element={<PuzzleWireRulesPage />} />
        <Route path={ROUTES.PUZZLE_WIRE_GAME} element={<PuzzleWirePage />} />
        <Route path={ROUTES.PUZZLE_WIRE_LEVELS} element={<PuzzleWireLevelsMenuPage />} />
        <Route path={ROUTES.HOUSES_RULES} element={<HousesRulesPage />} />
        <Route path={ROUTES.HOUSES_GAME} element={<HousesPage />} />
        <Route path={ROUTES.HOUSES_LEVELS} element={<HousesLevelsMenuPage />} />
        <Route path={ROUTES.TEST} element={<Teste />} />
        <Route path={ROUTES.SPTTT_TUTORIAL} element={<SPTTTTutorialPage />} />
        <Route path={ROUTES.SPTTT_RULES} element={<SPTTT />} />
        <Route path={ROUTES.SPTTT_GAME} element={<SPTTTTutorialGate><JogoSPTTT /></SPTTTTutorialGate>} />
        <Route path={ROUTES.SPTTT_AI} element={<SPTTTTutorialGate><SPTTTAIPage /></SPTTTTutorialGate>} />
        <Route path={ROUTES.SPTTT_MP_LOBBY} element={<SPTTTTutorialGate><SPTTTMultiplayerLobbyPage /></SPTTTTutorialGate>} />
        <Route path={ROUTES.SPTTT_MP_GAME} element={<SPTTTMultiplayerGamePage />} />
        <Route path={ROUTES.CACA_SOMA_GAME} element={<VersusModePage />} />
        <Route path={ROUTES.CACA_SOMA_MP_LOBBY} element={<CacaSomaMultiplayerLobbyPage />} />
        <Route path={ROUTES.CACA_SOMA_MP_GAME} element={<CacaSomaMultiplayerGamePage />} />
        <Route path={ROUTES.CACA_SOMA_LEVELS} element={<LevelSelectionPage />} />
        <Route path={ROUTES.CACA_SOMA_LEVEL_DYNAMIC} element={<LevelGamePage />} />
        <Route path={ROUTES.CACA_SOMA_NOVO} element={<Suspense fallback={null}><CacaSomaNovoSelectPage /></Suspense>} />
        <Route path={ROUTES.CACA_SOMA_NOVO_LEVEL} element={<Suspense fallback={null}><CacaSomaNovoGamePage /></Suspense>} />
        <Route path={ROUTES.BASE_GAME} element={<BaseGame />} />
        <Route path={ROUTES.DAMAS_RULES_BASE} element={<DamasRegras />} />
        <Route path={ROUTES.CROWN_CHASE_TUTORIAL} element={<CrownChaseTutorialPage />} />
        <Route path={ROUTES.CROWN_CHASE_GAME} element={<TutorialGate><CrownChasePage /></TutorialGate>} />
        <Route path={ROUTES.CROWN_CHASE_RULES} element={<CrownChaseRegras />} />
        <Route path={ROUTES.CROWN_CHASE_AI} element={<TutorialGate><CrownChaseAIPage /></TutorialGate>} />
        <Route path={ROUTES.CROWN_CHASE_MP_LOBBY} element={<TutorialGate><CrownChaseMultiplayerLobbyPage /></TutorialGate>} />
        <Route path={ROUTES.CROWN_CHASE_MP_GAME} element={<CrownChaseMultiplayerGamePage />} />
        <Route path={ROUTES.CACA_SOMA_RULES} element={<CacaSomaRegras />} />
        <Route path={ROUTES.CLASS_TESTS} element={<CheckpointLauncher />} />
        <Route path={ROUTES.CLASS_1_OLD} element={<Dimensions />} />
        <Route path={ROUTES.CLASS_MENU} element={<ClassMenu />} />
        <Route path={ROUTES.MATH_WAR_TUTORIAL} element={<MathWarTutorialPage />} />
        <Route path={ROUTES.MATH_WAR_RULES} element={<MathWarRegras />} />
        <Route path={ROUTES.MATH_WAR_GAME} element={<MathWarTutorialGate><MathWarPage /></MathWarTutorialGate>} />
        <Route path={ROUTES.MATH_WAR_AI} element={<MathWarTutorialGate><MathWarAIPage /></MathWarTutorialGate>} />
        <Route path={ROUTES.MATH_WAR_MP_LOBBY} element={<MathWarTutorialGate><MathWarMultiplayerLobbyPage /></MathWarTutorialGate>} />
        <Route path={ROUTES.MATH_WAR_MP_GAME} element={<MathWarMultiplayerGamePage />} />
        <Route path={ROUTES.MANUAL} element={<Manual />} />
        <Route path={ROUTES.CLASSROOMS} element={<ClassroomsPage />} />
        <Route path={ROUTES.CUBE_TEST} element={<CubeTestPage />} />
        <Route path={ROUTES.CALCULATION_DEMO} element={<CalculationDemoPage />} />
        <Route path={ROUTES.CLASS_1} element={<LessonEntry checkpoints={lessonCheckpoints.class1}><Class1Dimensions /></LessonEntry>} />
        <Route path={ROUTES.CLASS_2} element={<LessonEntry checkpoints={lessonCheckpoints.class2}><Class2FaceArea /></LessonEntry>} />
        <Route path={ROUTES.CLASS_3} element={<LessonEntry checkpoints={lessonCheckpoints.class3}><Class3TotalSquares /></LessonEntry>} />
      </Routes>
    </main>
  );
}

export default App;
