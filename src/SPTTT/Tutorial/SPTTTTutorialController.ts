import { TutorialSession } from "../../Shared/Tutorial/TutorialSession";
import { applyMove, createInitialState, getAvailableMoves, type MoveIntent, type SptttState } from "../Logic/v2";
import { boardNames, fixture, objective, SPTTT_TUTORIAL } from "./lesson";

type Phase = "active" | "observation" | "feedback" | "demonstration" | "completed" | "cancelled";
export interface Snapshot {
  stage: number;
  phase: Phase;
  board: SptttState;
  message: string;
  attempts: number;
  hint: boolean;
  connection: MoveIntent | null;
  revision: number;
}

/** Exercises use production moves; the only opponent actions are authored legal moves. */
export class SPTTTTutorialController {
  private session = new TutorialSession(SPTTT_TUTORIAL);
  private token: object = {};
  private listeners = new Set<() => void>();
  private snapshot: Snapshot = { stage: 1, phase: "cancelled", board: fixture(1), message: "", attempts: 0, hint: false, connection: null, revision: 0 };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  private publish(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change, revision: this.snapshot.revision + 1 };
    this.listeners.forEach(listener => listener());
  }
  private enter(change: Partial<Snapshot>) {
    const token = this.session.enter(this.token, String(change.stage ?? this.snapshot.stage), change.phase === "active" ? "active" : "resolving");
    if (!token) return false;
    this.token = token;
    this.publish(change);
    return true;
  }
  start = () => {
    this.token = this.session.start("1");
    this.publish({ stage: 1, phase: "active", board: fixture(1), message: "", attempts: 0, hint: false, connection: null });
  };
  setVisible = (visible: boolean) => this.session.setPaused(!visible);
  dispose = () => { this.session.cancel(); this.publish({ phase: "cancelled" }); };
  skip = () => { this.session.finish(this.token, "dismissed"); this.publish({ phase: "cancelled" }); };
  hint = () => { if (this.snapshot.phase === "active") this.publish({ hint: true }); };
  target = (): MoveIntent | null => objective(this.snapshot.stage) ?? getAvailableMoves(this.snapshot.board)[0] ?? null;

  private newExercise(stage: number) {
    this.enter({ stage, board: fixture(stage), phase: stage === 5 ? "demonstration" : "active", message: "", attempts: 0, hint: false, connection: null });
    if (stage === 5) this.session.wait(this.token, 1800, () => {
      const intent = { boardIndex: 6, cellIndex: 0 };
      const result = applyMove(this.snapshot.board, intent);
      if (result.ok) this.enter({ board: result.state, phase: "observation", connection: intent,
        message: "O mandou você para um tabuleiro que já terminou. Agora você pode escolher qualquer tabuleiro aberto! Os empatados também ficam fechados." });
    });
  }
  continue = () => {
    const { stage, phase } = this.snapshot;
    if (phase !== "observation") return;
    if (stage === 2) {
      this.enter({ stage: 3, phase: "demonstration", message: "Agora é a vez de O. Observe a jogada.", connection: null, hint: false, attempts: 0 });
      this.session.wait(this.token, 1800, () => {
        const intent = { boardIndex: 2, cellIndex: 6 };
        const result = applyMove(this.snapshot.board, intent);
        if (result.ok) this.enter({ board: result.state, phase: "observation", connection: intent, message: "O jogou na casa de baixo, à esquerda, e mandou você para o tabuleiro de baixo, à esquerda." });
      });
    } else if ((stage === 3 || stage === 5) && this.snapshot.board.currentPlayer === "X") {
      this.enter({ phase: "active", message: "", connection: null });
    } else if (stage === 3) this.newExercise(4);
    else if (stage === 4) this.newExercise(5);
    else if (stage === 5) this.newExercise(6);
  };

  attempt = (intent: MoveIntent) => {
    const s = this.snapshot;
    if (s.phase !== "active" || !this.session.current(this.token)) return;
    const result = applyMove(s.board, intent);
    const goal = objective(s.stage);
    const accepted = result.ok && (!goal || goal.boardIndex === intent.boardIndex && goal.cellIndex === intent.cellIndex);
    if (!accepted) {
      const message = result.ok
        ? s.stage === 2 || s.stage === 4 ? "Essa jogada manda O para outro tabuleiro. Tente de novo." : "Essa jogada é permitida. Tente completar a linha com três X."
        : result.reason === "out_of_bounds" ? "Escolha uma casa do tabuleiro."
        : s.board.boardWinners[intent.boardIndex] ? "Este tabuleiro já terminou. Escolha um tabuleiro aberto."
        : s.board.activeBoard !== null && intent.boardIndex !== s.board.activeBoard ? "Nesta vez, jogue no tabuleiro destacado."
        : "Esta casa já está ocupada. Escolha uma casa vazia.";
      const attempts = s.attempts + 1;
      this.enter({ phase: "feedback", board: result.ok ? result.state : s.board, message, attempts, hint: s.hint || attempts >= 2, connection: null });
      this.session.wait(this.token, 2600, () => this.enter({ phase: "active", board: s.board, message: "" }));
      return;
    }
    const message = s.stage === 1 ? "Você conquistou este tabuleiro! Três símbolos iguais em linha, coluna ou diagonal conquistam um tabuleiro."
      : s.stage === 6 ? "Você venceu! Três tabuleiros conquistados em linha, coluna ou diagonal vencem a partida."
      : result.state.activeBoard === null ? "O pode escolher qualquer tabuleiro aberto."
      : `Sua jogada mandou O para o tabuleiro ${boardNames[result.state.activeBoard]}.`;
    this.enter({ board: result.state, phase: "observation", message, hint: false, connection: s.stage === 1 || s.stage === 6 ? null : intent });
    if (s.stage === 1) this.session.wait(this.token, 4000, () => this.newExercise(2));
    if (s.stage === 6) this.session.wait(this.token, 4000, () => {
      if (this.session.finish(this.token, "completed")) this.publish({ stage: 7, phase: "completed", board: createInitialState(), connection: null, message: "" });
    });
  };
}
