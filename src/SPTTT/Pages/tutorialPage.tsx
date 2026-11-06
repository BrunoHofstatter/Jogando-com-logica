import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import SPTTT from "../Components/SPTTT";
import { hasActiveSPTTTMultiplayerSession } from "../Hooks/useSPTTTMultiplayer";
import { SPTTTTutorialController } from "../Tutorial/SPTTTTutorialController";
import { boardNames, cellNames } from "../Tutorial/lesson";
import { clearReturn, readReturn, saveReturn } from "../Tutorial/navigation";
import TutorialConnection from "../Tutorial/TutorialConnection";
import { ROUTES } from "../../routes";
import styles from "../Tutorial/tutorial.module.css";

export default function SPTTTTutorialPage() {
  if (hasActiveSPTTTMultiplayerSession()) return <Navigate to={ROUTES.SPTTT_MP_LOBBY} replace />;
  return <PracticeLesson />;
}

function PracticeLesson() {
  const location = useLocation(), navigate = useNavigate();
  const [destination] = useState(() => readReturn(location.state, location.key));
  const [controller] = useState(() => new SPTTTTutorialController());
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const scene = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const { stage, phase } = s;
  const active = phase === "active";
  const target = active && (s.hint || stage === 1 || stage === 2) ? controller.target() : null;
  const titles = ["", "Conquiste um tabuleiro", "Sua jogada escolhe o próximo tabuleiro", "Agora O escolhe onde você joga", "Escolha para onde mandar O", "Um tabuleiro já terminou", "Vença no tabuleiro grande", "Vamos jogar?"];
  const instructions = ["", "Você é X. Complete uma linha com três X no tabuleiro destacado.", "Jogue na casa de cima, à direita, dentro do tabuleiro central. Veja para onde O vai!", "O mandou você para cá. Jogue em uma casa vazia do tabuleiro destacado.", "Mande O para o tabuleiro de cima, no meio.", "Escolha qualquer tabuleiro aberto e coloque seu X. Os tabuleiros vencidos ou empatados ficam fechados.", "Você já conquistou dois tabuleiros. Conquiste o terceiro para completar três X no tabuleiro grande!", "Agora é sua vez de jogar Super Jogo da Velha!"];

  useEffect(() => {
    saveReturn(destination, location.key);
    const visibility = () => controller.setVisible(document.visibilityState !== "hidden");
    visibility(); controller.start(); document.addEventListener("visibilitychange", visibility);
    return () => { document.removeEventListener("visibilitychange", visibility); controller.dispose(); clearReturn(); };
  }, [controller, destination, location.key]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [stage, phase]);
  const leave = () => {
    clearReturn();
    navigate(destination.destination, { replace: true, state: destination.difficulty ? { difficulty: destination.difficulty } : undefined });
  };
  const canContinue = phase === "observation" && stage !== 1 && stage !== 6;
  return <div className={styles.page}>
    <div className={styles.toolbar}><span>Tutorial</span>{phase !== "completed" && <button onClick={() => { controller.skip(); leave(); }}>Pular</button>}</div>
    <div className={styles.scene} ref={scene} data-stage={stage} data-phase={phase}>
      <div className={styles.board}>
        <SPTTT gameState={s.board} interactionLocked={!active} practice={{ onAttempt: controller.attempt, target, revision: s.revision,
          destination: s.connection?.cellIndex ?? (stage === 4 && active ? 1 : null) }} />
        <TutorialConnection scene={scene} connection={s.connection} revision={s.revision} />
      </div>
      <section className={styles.panel} aria-labelledby="spttt-lesson-heading">
        {stage !== 3 && stage < 7 && <span className={styles.exercise}>Exercício de prática</span>}
        <h1 id="spttt-lesson-heading" tabIndex={-1} ref={heading}>{titles[stage]}</h1>
        <div aria-live="polite" aria-atomic="true">
          <p>{s.message || (phase === "demonstration" ? "Agora é a vez de O. Observe a jogada." : instructions[stage])}</p>
          {s.connection && <p className={styles.mapping}>Casa {cellNames[s.connection.cellIndex]}<br />↓<br />Tabuleiro {boardNames[s.connection.cellIndex]}</p>}
          {active && s.hint && target && <p className={styles.help}>Dica: casa {cellNames[target.cellIndex]} do tabuleiro {boardNames[target.boardIndex]}. Ela está marcada em dourado.</p>}
        </div>
        {active && stage === 1 && <p className={styles.touchHelp}>No celular: toque uma vez para ver a jogada e outra vez na mesma casa para confirmar.</p>}
        <div className={styles.actions}>
          {active && <button onClick={controller.hint}>Dica</button>}
          {canContinue && <button onClick={controller.continue}>{s.board.currentPlayer === "X" ? "Minha vez" : "Continuar"}</button>}
          {phase === "completed" && <><button onClick={leave}>Jogar</button><button onClick={controller.start}>Repetir tutorial</button></>}
        </div>
      </section>
    </div>
  </div>;
}
