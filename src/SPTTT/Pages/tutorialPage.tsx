import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Lightbulb } from "lucide-react";
import SPTTT from "../Components/SPTTT";
import { hasActiveSPTTTMultiplayerSession } from "../Hooks/useSPTTTMultiplayer";
import { SPTTTTutorialController } from "../Tutorial/SPTTTTutorialController";
import { getAvailableMoves } from "../Logic/v2";
import { clearReturn, readReturn, saveReturn } from "../Tutorial/navigation";
import TutorialConnection, { type PointerLink } from "../Tutorial/TutorialConnection";
import { popupSides } from "../Tutorial/pointerGeometry";
import { ROUTES } from "../../routes";
import styles from "../Tutorial/tutorial.module.css";

const rich = (text: string) => text.split(/(\*\*.*?\*\*)/g).map((part, i) => part.startsWith("**") ? <strong key={i} className={styles.emphasis}>{part.slice(2, -2)}</strong> : part);
const cellSelector = (board: number, cell: number) => `[data-cell="${board}-${cell}"]`;
const boardSelector = (board: number) => `[data-target="smallboard-${board}"]`;

export default function SPTTTTutorialPage() {
  if (hasActiveSPTTTMultiplayerSession()) return <Navigate to={ROUTES.SPTTT_MP_LOBBY} replace />;
  return <PracticeLesson />;
}

function PracticeLesson() {
  const location = useLocation(), navigate = useNavigate();
  const [destination] = useState(() => readReturn(location.state, location.key));
  const [controller] = useState(() => new SPTTTTutorialController());
  const [touch] = useState(() => window.matchMedia?.("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const scene = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const { stage, phase } = s;
  const active = phase === "active";
  const target = active && s.hint >= (stage === 3 ? 2 : 1) ? controller.target() : null;
  const subject = stage === 1 ? 4 : s.connection?.cellIndex ?? (stage === 3 ? 1 : s.board.activeBoard ?? 4);
  const side = (other = false) => popupSides(subject, other).map(name => styles[name]).join(" ");
  const titles = ["", "Tabuleiro pequeno", "Mandar O", "Mande O", "Tabuleiro fechado", "Tabuleiro grande", "Super Jogo da Velha"];
  const instructions = ["", "Complete uma linha de **três X**.", "Cada casa manda O para o tabuleiro do **mesmo lugar**.", "Jogue **embaixo** para mandar O para o tabuleiro **marcado**.", "Jogue em **qualquer** tabuleiro aberto.", "Conquiste **três tabuleiros** em linha.", "Agora é sua vez de jogar!"];
  const copy = phase === "demonstration" ? "Vez de O."
    : phase === "observation" ? s.message
    : stage === 2 && s.board.turnCount > 0 ? "Jogue no tabuleiro destacado." : instructions[stage];
  const secondary = phase === "completed" ? "A primeira jogada pode ser em **qualquer** casa."
    : stage === 1 && phase === "observation" ? "Conquiste **três tabuleiros** em linha para vencer."
    : stage === 1 && active && touch ? "Toque para ver. Toque de novo para jogar."
    : stage === 2 && active && s.board.turnCount === 0 ? touch ? "Toque uma vez para ver." : "Passe o mouse numa casa para ver."
    : stage === 3 && active ? "Você joga aqui." : null;
  const links: PointerLink[] = [];
  if (phase !== "completed") {
    if (s.connection) links.push({ from: cellSelector(s.connection.boardIndex, s.connection.cellIndex), to: boardSelector(s.connection.cellIndex), kind: "sending" });
    else if (target && s.hint >= 2) links.push({ from: '[data-tutorial-popup="instruction"]', to: cellSelector(target.boardIndex, target.cellIndex), kind: "hint" });
    else if (stage === 3) links.push({ from: '[data-tutorial-popup="instruction"]', to: boardSelector(1) });
    else if (stage === 1 || s.board.activeBoard !== null) links.push({ from: '[data-tutorial-popup="instruction"]', to: boardSelector(subject) });
    if (stage === 3 && active) links.push({ from: '[data-tutorial-popup="secondary"]', to: boardSelector(7) });
  }

  useEffect(() => {
    saveReturn(destination, location.key);
    const visibility = () => controller.setVisible(document.visibilityState !== "hidden");
    visibility(); controller.start(); document.addEventListener("visibilitychange", visibility);
    return () => { document.removeEventListener("visibilitychange", visibility); controller.dispose(); clearReturn(); };
  }, [controller, destination, location.key]);
  useEffect(() => {
    if (active) {
      const move = target ?? getAvailableMoves(s.board)[0];
      if (move) scene.current?.querySelector<HTMLElement>(cellSelector(move.boardIndex, move.cellIndex))?.focus({ preventScroll: true });
    } else if (phase === "observation" || phase === "completed") heading.current?.focus({ preventScroll: true });
  }, [stage, phase, active, s.hint, s.board, target]);
  const leave = () => {
    clearReturn();
    navigate(destination.destination, { replace: true, state: destination.difficulty ? { difficulty: destination.difficulty } : undefined });
  };
  const canContinue = phase === "observation" && stage === 4 && s.board.currentPlayer === "X";
  return <div className={styles.page}>
    <div className={styles.toolbar}><span>Tutorial</span>{phase !== "completed" && <button onClick={() => { controller.skip(); leave(); }}>Pular</button>}</div>
    {active && [1, 3, 5].includes(stage) && <button className={styles.hintButton} onClick={controller.hint}><Lightbulb aria-hidden="true" />Dica</button>}
    <div className={`${styles.scene} ${phase === "feedback" ? styles.feedbackPhase : ""}`} ref={scene} data-stage={stage} data-phase={phase}>
      <section key={`${stage}:${phase}:${s.message}`} data-tutorial-popup="instruction" className={`${styles.popup} ${side()}`} aria-live="polite" aria-atomic="true">
        <h1 tabIndex={-1} ref={heading}>{titles[stage]}</h1>
        <p>{rich(phase === "feedback" ? instructions[stage] : copy)}</p>
        {active && s.hint > 0 && <p className={styles.help}>{rich(s.hint >= 2 ? "Jogue na casa dourada." : stage === 3 ? "Procure a casa no **mesmo lugar** do tabuleiro marcado." : "")}</p>}
        {canContinue && <button onClick={controller.continue}>Continuar</button>}
        {phase === "completed" && <div className={styles.actions}><button onClick={leave}>Jogar</button><button onClick={controller.start}>Repetir tutorial</button></div>}
      </section>
      {phase === "feedback" ? <div className={`${styles.boardFeedback} ${side(true)}`} data-feedback-placement="popup-area" role="status" aria-live="assertive" data-tutorial-popup="feedback"><p>{s.message}</p></div>
        : secondary && <div key={`${stage}:${phase}:secondary`} data-tutorial-popup="secondary" className={`${styles.popup} ${styles.secondary} ${side(true)}`}><p>{rich(secondary)}</p></div>}
      <div className={styles.practiceBoard}>
        <SPTTT gameState={s.board} interactionLocked={!active} practice={{ onAttempt: controller.attempt, target, revision: s.revision,
          spawned: s.spawned, destination: s.connection?.cellIndex ?? (stage === 3 && active ? 1 : null) }} />
      </div>
      <TutorialConnection scene={scene} links={links} revision={s.revision} />
    </div>
  </div>;
}
