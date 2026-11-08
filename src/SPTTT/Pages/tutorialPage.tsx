import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Lightbulb } from "lucide-react";
import SPTTT from "../Components/SPTTT";
import { hasActiveSPTTTMultiplayerSession } from "../Hooks/useSPTTTMultiplayer";
import { SPTTTTutorialController } from "../Tutorial/SPTTTTutorialController";
import { getAvailableMoves } from "../Logic/v2";
import { clearReturn, readReturn, saveReturn } from "../Tutorial/navigation";
import TutorialConnection, { type PointerLink } from "../Tutorial/TutorialConnection";
import { ROUTES } from "../../routes";
import styles from "../Tutorial/tutorial.module.css";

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
  const target = active && (s.hint || stage === 2) ? controller.target() : null;
  const left = stage % 2 === 1;
  const receiving = s.board.currentPlayer === "X" && phase === "observation";
  const titles = ["", "Você é X", "Sua jogada", "Sua vez", "Mande O", "Livre escolha", "Para vencer", "Super Jogo da Velha"];
  const instructions = ["", "Complete uma linha de três X.", "Esta casa escolhe onde O joga.", "Jogue no tabuleiro destacado.", "Mande O para o tabuleiro marcado.", "Jogue em qualquer tabuleiro aberto.", "Conquiste três tabuleiros em linha.", "Agora é sua vez!"];
  const copy = phase === "demonstration" ? "Vez de O."
    : phase === "observation" ? s.message
    : instructions[stage];
  const secondary = stage === 5 && (active || receiving) ? "Vencidos e empatados ficam fechados."
    : stage === 1 && active && touch ? "Toque para ver. Toque de novo para jogar." : null;
  const links: PointerLink[] = [];
  if (phase !== "feedback" && phase !== "completed") {
    if (s.connection) links.push({ from: cellSelector(s.connection.boardIndex, s.connection.cellIndex), to: boardSelector(s.connection.cellIndex), kind: "sending" });
    else if (target) links.push({ from: '[data-tutorial-popup="instruction"]', to: cellSelector(target.boardIndex, target.cellIndex), kind: "hint" });
    else if (stage === 4) links.push({ from: '[data-tutorial-popup="instruction"]', to: boardSelector(1) });
    else if (s.board.activeBoard !== null) links.push({ from: '[data-tutorial-popup="instruction"]', to: boardSelector(s.board.activeBoard) });
    if (stage === 5 && active) links.push({ from: '[data-tutorial-popup="secondary"]', to: boardSelector(4) });
  }

  useEffect(() => {
    saveReturn(destination, location.key);
    const visibility = () => controller.setVisible(document.visibilityState !== "hidden");
    visibility(); controller.start(); document.addEventListener("visibilitychange", visibility);
    return () => { document.removeEventListener("visibilitychange", visibility); controller.dispose(); clearReturn(); };
  }, [controller, destination, location.key]);
  useEffect(() => {
    if (active) {
      const move = s.hint || stage === 2 ? controller.target() : getAvailableMoves(s.board)[0];
      if (move) scene.current?.querySelector<HTMLElement>(cellSelector(move.boardIndex, move.cellIndex))?.focus({ preventScroll: true });
    } else if (phase === "observation" || phase === "completed") heading.current?.focus({ preventScroll: true });
  }, [controller, stage, phase, active, s.hint, s.board]);
  const leave = () => {
    clearReturn();
    navigate(destination.destination, { replace: true, state: destination.difficulty ? { difficulty: destination.difficulty } : undefined });
  };
  const canContinue = phase === "observation" && stage !== 1 && stage !== 6;
  return <div className={styles.page}>
    <div className={styles.toolbar}><span>Tutorial</span>{phase !== "completed" && <button onClick={() => { controller.skip(); leave(); }}>Pular</button>}</div>
    {active && <button className={styles.hintButton} onClick={controller.hint}><Lightbulb aria-hidden="true" />Dica</button>}
    <div className={`${styles.scene} ${phase === "feedback" ? styles.feedbackPhase : ""}`} ref={scene} data-stage={stage} data-phase={phase}>
      <section data-tutorial-popup="instruction" className={`${styles.popup} ${left ? styles.left : styles.right}`} aria-live="polite" aria-atomic="true">
        <h1 tabIndex={-1} ref={heading}>{titles[stage]}</h1>
        <p>{phase === "feedback" ? instructions[stage] : copy}</p>
        {canContinue && <button onClick={controller.continue}>{receiving ? "Minha vez" : "Continuar"}</button>}
        {phase === "completed" && <div className={styles.actions}><button onClick={leave}>Jogar</button><button onClick={controller.start}>Repetir tutorial</button></div>}
      </section>
      {secondary && <div data-tutorial-popup="secondary" className={`${styles.popup} ${styles.secondary} ${left ? styles.right : styles.left}`}><p>{secondary}</p></div>}
      <div className={styles.practiceBoard}>
        <SPTTT gameState={s.board} interactionLocked={!active} practice={{ onAttempt: controller.attempt, target, revision: s.revision,
          destination: s.connection?.cellIndex ?? (stage === 4 && active ? 1 : null),
          overlay: phase === "feedback" ? <div className={styles.boardFeedback} role="status" aria-live="assertive" data-tutorial-popup="feedback"><p>{s.message}</p></div> : undefined }} />
      </div>
      <TutorialConnection scene={scene} links={links} revision={s.revision} />
    </div>
  </div>;
}
