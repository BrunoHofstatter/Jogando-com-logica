import { TutorialSession } from "../../Shared/Tutorial/TutorialSession";
import { applyMove, createInitialState, type MoveIntent, type SptttState } from "../Logic/v2";
import { fixture, objective, opponentMove, SPTTT_TUTORIAL } from "./lesson";

type Phase = "active" | "observation" | "feedback" | "demonstration" | "completed" | "cancelled";
export interface Snapshot {
  stage: number;
  phase: Phase;
  board: SptttState;
  message: string;
  attempts: number;
  hint: number;
  spawned: MoveIntent | null;
  connection: MoveIntent | null;
  revision: number;
}

/** Exercises use production moves; the only opponent actions are authored legal moves. */
export class SPTTTTutorialController {
  private session = new TutorialSession(SPTTT_TUTORIAL);
  private token: object = {};
  private listeners = new Set<() => void>();
  private snapshot: Snapshot = { stage: 1, phase: "cancelled", board: fixture(1), message: "", attempts: 0, hint: 0, spawned: null, connection: null, revision: 0 };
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
    this.publish({ stage: 1, phase: "active", board: fixture(1), message: "", attempts: 0, hint: 0, spawned: null, connection: null });
  };
  setVisible = (visible: boolean) => this.session.setPaused(!visible);
  dispose = () => { this.session.cancel(); this.publish({ phase: "cancelled" }); };
  skip = () => { this.session.finish(this.token, "dismissed"); this.publish({ phase: "cancelled" }); };
  hint = () => {
    if (this.snapshot.phase === "active" && objective(this.snapshot.stage) && this.session.current(this.token))
      this.publish({ hint: Math.min(2, this.snapshot.hint + 1) });
  };
  target = (): MoveIntent | null => objective(this.snapshot.stage);

  private newExercise(stage: number) {
    this.enter({ stage, board: fixture(stage), phase: stage === 4 ? "demonstration" : "active", message: "", attempts: 0, hint: 0, spawned: null, connection: null });
    if (stage === 4) this.session.wait(this.token, 1800, () => {
      const intent = { boardIndex: 6, cellIndex: 0 };
      const result = applyMove(this.snapshot.board, intent);
      if (result.ok) this.enter({ board: result.state, phase: "observation", connection: intent, spawned: intent,
        message: "Este tabuleiro **já foi conquistado**. Agora você joga em **qualquer** tabuleiro aberto." });
    });
  }
  continue = () => {
    if (this.snapshot.stage === 4 && this.snapshot.phase === "observation" && this.snapshot.board.currentPlayer === "X")
      this.enter({ phase: "active", message: "", connection: null, spawned: null });
  };

  private demonstrateReply() {
    this.enter({ phase: "demonstration", message: "Vez de O.", connection: null });
    this.session.wait(this.token, 300, () => {
      const intent = opponentMove(this.snapshot.board);
      const result = applyMove(this.snapshot.board, intent);
      if (!result.ok) throw new Error("Illegal authored tutorial move");
      this.enter({ board: result.state, phase: "observation", connection: intent, spawned: intent, message: "Agora O manda você para cá." });
      this.session.wait(this.token, 1500, () => this.enter({ phase: "active", connection: null, spawned: null, message: "Jogue no tabuleiro destacado." }));
    });
  }

  attempt = (intent: MoveIntent) => {
    const s = this.snapshot;
    if (s.phase !== "active" || !this.session.current(this.token)) return;
    const result = applyMove(s.board, intent);
    const goal = objective(s.stage);
    const accepted = result.ok && (!goal || goal.boardIndex === intent.boardIndex && goal.cellIndex === intent.cellIndex);
    if (!accepted) {
      const message = result.ok
        ? s.stage === 3 ? "Essa casa manda O para outro tabuleiro." : "Tente completar a linha de X."
        : result.reason === "out_of_bounds" ? "Escolha uma casa do tabuleiro."
        : s.board.boardWinners[intent.boardIndex] ? "Este tabuleiro já terminou."
        : s.board.activeBoard !== null && intent.boardIndex !== s.board.activeBoard ? s.stage === 3 ? "Você joga no tabuleiro de baixo." : "Jogue no tabuleiro destacado."
        : "Casa ocupada.";
      const attempts = s.attempts + 1;
      this.enter({ phase: "feedback", board: result.ok ? result.state : s.board, message, attempts, hint: goal ? Math.max(s.hint, attempts >= 3 ? 2 : attempts >= 2 ? 1 : 0) : 0, connection: result.ok ? intent : null });
      this.session.wait(this.token, 2600, () => this.enter({ phase: "active", board: s.board, message: "", connection: null }));
      return;
    }
    const message = s.stage === 1 ? "Tabuleiro conquistado!"
      : s.stage === 5 ? "Você venceu!"
      : s.stage === 3 ? "Isso! O vai jogar ali."
      : s.stage === 2 && s.board.turnCount === 0 ? "O joga no tabuleiro do **mesmo lugar**."
      : "Boa jogada!";
    this.enter({ board: result.state, phase: "observation", message, hint: 0, spawned: null, connection: s.stage === 1 || s.stage === 5 ? null : intent });
    if (s.stage === 1) this.session.wait(this.token, 4000, () => this.newExercise(2));
    else if (s.stage === 2 && s.board.turnCount === 0) this.session.wait(this.token, 2500, () => this.demonstrateReply());
    else if (s.stage === 2) this.session.wait(this.token, 1000, () => this.newExercise(3));
    else if (s.stage === 3) this.session.wait(this.token, 2000, () => this.newExercise(4));
    else if (s.stage === 4) this.session.wait(this.token, 1500, () => this.newExercise(5));
    else if (s.stage === 5) this.session.wait(this.token, 4000, () => {
      if (this.session.finish(this.token, "completed")) this.publish({ stage: 6, phase: "completed", board: createInitialState(), connection: null, message: "" });
    });
  };
}
