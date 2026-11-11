import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Bomb, BookOpen, Shuffle, ChevronDown, Heart, Lightbulb, LockKeyhole, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { ROUTES } from "../../routes";
import BombCaseLayout from "../Components/BombCaseLayout";
import { LanguageBombPanel, LanguageManualPanel } from "../Components/LanguageLevel";
import { NavigationBombPanel, NavigationManualPanel } from "../Components/NavigationLevel";
import { formatBombDuration, getBombLevel } from "../Logic/levelCatalog";
import { useBombGameMultiplayer } from "../Hooks/useBombGameMultiplayer";
import type { Operator } from "../Logic/level1";
import type { BombViewState, ManualViewState, RolePreference } from "../Logic/multiplayer/protocol";
import styles from "../styles/GamePage.module.css";
import { bombServerClock } from "../Logic/serverClock";

type GameApi = ReturnType<typeof useBombGameMultiplayer>;

export default function BombGamePage() {
  const navigate = useNavigate();
  const game = useBombGameMultiplayer();
  const [leaveOpen, setLeaveOpen] = useState(false);

  useEffect(() => {
    if (!game.roomCode) navigate(ROUTES.BOMB_GAME_MP_LOBBY, { replace: true });
  }, [game.roomCode, navigate]);

  const leaveRoom = () => {
    game.leaveRoom();
    navigate(ROUTES.BOMB_GAME_MP_LOBBY, { replace: true });
  };

  if (!game.roomCode || game.playerSeat === null) return <div className={styles.loading}>Carregando sala...</div>;

  const activeMatch = game.gameState && !["countdown", "replay_countdown", "won", "lost"].includes(game.gameState.phase);

  return <div className={styles.page}>
    {!activeMatch && <RoomBar game={game} onLeave={() => setLeaveOpen(true)} />}
    {game.connectionStatus === "connecting" && <div role="status" className={styles.sessionWarning}>Reconectando à sala... O tempo continua correndo.</div>}
    {game.connectionStatus === "disconnected" && <div role="alert" className={styles.sessionWarning}>Conexão interrompida. Esta partida não pode ser retomada. <button onClick={leaveRoom}>Sair</button></div>}
    {game.opponentDisconnected && <div role="alert" className={styles.sessionWarning}>Seu parceiro desconectou. O tempo continua correndo. <button onClick={leaveRoom}>Sair</button></div>}
    {!game.gameState ? <RoleSelection game={game} /> : game.gameState.phase === "countdown" ? <RoleCountdown state={game.gameState} /> : game.gameState.phase === "replay_countdown" ? <ReplayCountdown state={game.gameState} /> : ["won", "lost"].includes(game.gameState.phase) ? <ResultOverlay game={game} onReturn={leaveRoom} /> : <ActiveMatch game={game} onLeave={() => setLeaveOpen(true)} />}
    {leaveOpen && <ConfirmOverlay title="Sair da sala?" text="A sala será encerrada para os dois jogadores." confirm="Sair" onCancel={() => setLeaveOpen(false)} onConfirm={leaveRoom} />}
  </div>;
}

function RoomBar({ game, onLeave }: { game: GameApi; onLeave: () => void }) {
  const partner = game.players.find((player) => player.seat !== game.playerSeat);
  return <header className={styles.roomBar}><div><span>Sala {game.roomCode}</span><span>{partner ? `Parceiro: ${partner.name}` : "Aguardando parceiro"}</span>{game.opponentDisconnected && <span className={styles.connectionWarning}>Parceiro desconectado</span>}</div><button onClick={onLeave}>Sair da Sala</button></header>;
}

function MatchBar({ game, seconds, onLeave }: { game: GameApi; seconds: number; onLeave: () => void }) {
  const state = game.gameState!;
  const partner = game.players.find((player) => player.seat !== game.playerSeat);
  return <header className={styles.matchBar}>
    <div className={styles.matchRoom}><strong>Sala {game.roomCode}</strong><span>{partner ? `Parceiro: ${partner.name}` : "Aguardando parceiro"}</span></div>
    <div className={styles.hearts} role="img" aria-label={state.lives === 1 ? "1 coração restante" : `${state.lives} corações restantes`}>{[0, 1, 2].map((index) => <Heart key={index} fill={index < state.lives ? "currentColor" : "none"} />)}</div>
    <div className={styles.matchCenter}>{state.role === "bomb" ? `Nível ${game.levelId}` : formatTime(seconds)}</div>
    <div className={styles.assignedRole}>{state.role === "bomb" ? "Bomba" : "Manual"}</div>
    <button className={styles.matchLeave} onClick={onLeave}><span className={styles.leaveLong}>Sair da Sala</span><span className={styles.leaveShort}>Sair</span></button>
  </header>;
}

function RoleSelection({ game }: { game: GameApi }) {
  const me = game.players.find((player) => player.seat === game.playerSeat);
  const level = getBombLevel(game.levelId);
  const options = [
    { value: "bomb" as const, label: "Bomba", Icon: Bomb, text: level.bomb },
    { value: "manual" as const, label: "Manual", Icon: BookOpen, text: level.manual },
    { value: "either" as const, label: "Tanto faz", Icon: Shuffle, text: "O jogo escolhe para você." },
  ];
  return <main className={styles.rolePage}><section className={styles.roleCard}>
    <h1>Nível {level.id} · {level.title}</h1>
    <div className={styles.summaryChips}><span>⏱ {formatBombDuration(level.durationSeconds)}</span><span>❤️ {level.lives} corações</span><span>{game.hintsEnabled ? "Com dicas para o Manual" : "Sem dicas"}</span></div>
    <p>Escolha seu papel</p>
    <div className={styles.roleButtons}>{options.map(({ value, label, Icon, text }) => <button key={value} aria-pressed={me?.preference === value} className={me?.preference === value ? styles.selectedButton : ""} onClick={() => game.setPreference(value)} disabled={Boolean(me?.ready) || ["connecting", "disconnected"].includes(game.connectionStatus)}><Icon aria-hidden="true" /><strong>{label}</strong><span>{text}</span></button>)}</div>
    <div className={styles.playerCards}>{game.players.map((player) => <article key={player.seat} className={player.ready ? styles.playerReady : ""}><strong>{player.seat === game.playerSeat ? "Você" : player.name}</strong><span>{preferenceLabel(player.preference)}</span><span>{player.ready ? "✓ Pronto" : "Escolhendo…"}</span></article>)}</div>
    <p>Se os dois escolherem o mesmo, o jogo sorteia.</p>
    <p>O jogo começa quando os dois apertam Estou pronto!</p>
    {me?.ready && <p role="status">Esperando seu amigo…</p>}
    <button className={styles.readyButton} disabled={["connecting", "disconnected"].includes(game.connectionStatus) || game.opponentDisconnected} onClick={() => game.setReady(!me?.ready)}>{me?.ready ? "Cancelar" : "Estou pronto!"}</button>
  </section></main>;
}

function RoleCountdown({ state }: { state: NonNullable<GameApi["gameState"]> }) {
  const seconds = useCountdown(state.countdownEndsAt);
  const level = getBombLevel(state.levelId);
  return <main className={styles.countdownPage}>{state.role === "manual" ? <BookOpen className={styles.countdownIcon} aria-hidden="true" /> : <Bomb className={styles.countdownIcon} aria-hidden="true" />}<p>{state.role === "manual" ? "Você é o Manual" : "Você está com a Bomba"}</p><span className={styles.roleReminder}>{state.role === "manual" ? level.manual : level.bomb}</span><strong>{seconds || 1}</strong></main>;
}

function ReplayCountdown({ state }: { state: NonNullable<GameApi["gameState"]> }) {
  const seconds = useCountdown(state.replayCountdownEndsAt);
  return <main className={styles.countdownPage}><p>Nova rodada em</p><strong>{seconds || 1}</strong></main>;
}

function ActiveMatch({ game, onLeave }: { game: GameApi; onLeave: () => void }) {
  const state = game.gameState!;
  const seconds = useCountdown(state.timerEndsAt);
  const previousLives = useRef(state.lives);
  const [heartLost, setHeartLost] = useState(false);
  useEffect(() => {
    if (state.lives >= previousLives.current) { previousLives.current = state.lives; return; }
    previousLives.current = state.lives;
    setHeartLost(true);
    const timer = window.setTimeout(() => setHeartLost(false), 1400);
    return () => clearTimeout(timer);
  }, [state.lives]);

  return <div className={`${styles.activeMatch} ${state.role === "bomb" ? styles.bombMatch : ""}`}>
    <MatchBar game={game} seconds={seconds} onLeave={onLeave} />
    <div role="status" aria-live="polite" aria-atomic="true" className={heartLost ? styles.heartNotice : styles.srOnly}>{heartLost ? "Coração perdido! Confira a resposta com seu parceiro." : ""}</div>
    {state.levelId === 2
      ? state.role === "bomb" ? <LanguageBombPanel key={state.roundId} state={state} seconds={seconds} submit={game.submit} disconnected={game.connectionStatus === "disconnected"} /> : <LanguageManualPanel key={state.roundId} state={state} />
      : state.levelId === 3
      ? state.role === "bomb"
        ? <NavigationBombPanel key={state.roundId} state={state} seconds={seconds} submit={game.submit} disconnected={game.connectionStatus === "disconnected"} />
        : <NavigationManualPanel key={state.roundId} state={state} submit={game.submit} disconnected={game.connectionStatus === "disconnected"} />
      : state.role === "bomb" ? <BombPanel key={state.roundId} state={state} seconds={seconds} submit={game.submit} disconnected={game.connectionStatus === "disconnected"} orderingPending={game.orderingPending} /> : <ManualPanel state={state} />}
  </div>;
}

export function BombPanel({ state, seconds, submit, disconnected = false, orderingPending = false }: { state: BombViewState; seconds: number; submit: GameApi["submit"]; disconnected?: boolean; orderingPending?: boolean }) {
  const completed = (section: 1 | 2 | 3) => state.completedSections.includes(section);
  const disabled = disconnected || state.phase !== "playing";
  return <BombCaseLayout completedSections={state.completedSections} time={formatTime(seconds)} urgent={seconds <= 30}>
    <Section module="01" title="Sequência" tone="red" done={completed(1)} mistake={state.mistake?.section === 1}>
      <p className={styles.sectionInstruction}>Selecione na ordem indicada pelo manual.</p>
      <div className={styles.numberGrid}>{state.orderingNumbers.map((number) => {
        const selected = state.orderingProgress.includes(number);
        const wrong = state.mistake?.section === 1 && state.mistake.value === number;
        return <button key={number} aria-pressed={selected} aria-invalid={wrong} disabled={disabled || orderingPending || completed(1) || selected} className={`${selected ? styles.numberSelected : ""} ${wrong ? styles.wrongControl : ""}`} onClick={() => submit({ type: "select_ordering_number", value: number, revision: state.orderingRevision })}>{number}</button>;
      })}</div>
    </Section>
    <Section module="02" title="Código" tone="yellow" done={completed(2)} mistake={state.mistake?.section === 2}>
      <div className={styles.equationGrid}>{state.numericTargets.map((target, row) => <NumericEquation key={target} row={row as 0 | 1 | 2} target={target} answer={state.numericAnswers[row]} eventId={state.eventId} mistakeRow={state.mistake?.section === 2 ? state.mistake.row : null} disabled={disabled} submit={submit} />)}</div>
    </Section>
    <Section module="03" title="Operadores" tone="blue" done={completed(3)} mistake={state.mistake?.section === 3}>
      <div className={styles.equationGrid}>{state.operatorEquations.map((equation, row) => <OperatorEquation key={`${equation.left}-${equation.right}`} row={row as 0 | 1 | 2} equation={equation} answer={state.operatorAnswers[row]} eventId={state.eventId} mistakeRow={state.mistake?.section === 3 ? state.mistake.row : null} disabled={disabled} submit={submit} />)}</div>
    </Section>
  </BombCaseLayout>;
}

export function NumericEquation({ row, target, answer, eventId, mistakeRow, disabled, submit }: { row: 0 | 1 | 2; target: string; answer: number | null; eventId: number; mistakeRow: number | null; disabled: boolean; submit: GameApi["submit"] }) {
  const feedbackId = useId();
  const [value, setValue] = useState(answer === null ? "" : String(answer));
  const [pending, setPending] = useState(false);
  const timeout = useRef<number | null>(null);
  const clearPending = () => { if (timeout.current) window.clearTimeout(timeout.current); timeout.current = null; setPending(false); };
  useEffect(() => () => { if (timeout.current) window.clearTimeout(timeout.current); }, []);
  useEffect(() => { if (disabled || answer !== null) clearPending(); if (answer !== null) setValue(String(answer)); }, [answer, disabled]);
  useEffect(() => { if (mistakeRow === row) { clearPending(); setValue(""); } }, [eventId, mistakeRow, row]);
  const change = (nextValue: string) => {
    clearPending();
    setValue(nextValue);
    if (!disabled && /^-?\d+$/.test(nextValue)) {
      setPending(true);
      timeout.current = window.setTimeout(() => { setPending(false); submit({ type: "submit_numeric_answer", row, value: Number(nextValue) }); }, 2000);
    }
  };
  return <label className={`${styles.equation} ${answer !== null ? styles.equationSolved : ""} ${pending ? styles.pendingControl : ""} ${mistakeRow === row ? styles.wrongControl : ""}`}><span className={styles.rowLight} aria-hidden="true" /><span>{target} =</span><input aria-label={`Resposta para ${target}`} aria-invalid={mistakeRow === row} aria-describedby={feedbackId} inputMode="numeric" value={value} disabled={disabled || answer !== null} onChange={(event) => change(event.target.value)} /><span id={feedbackId} role="status" className={styles.srOnly}>{pending ? "A resposta será enviada em dois segundos sem digitar." : mistakeRow === row ? "Resposta incorreta. Confira com seu parceiro e tente novamente." : answer !== null ? "Resposta correta." : ""}</span></label>;
}

export function OperatorEquation({ row, equation, answer, eventId, mistakeRow, disabled, submit }: { row: 0 | 1 | 2; equation: BombViewState["operatorEquations"][number]; answer: Operator | null; eventId: number; mistakeRow: number | null; disabled: boolean; submit: GameApi["submit"] }) {
  const feedbackId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<Operator | null>(answer);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const timeout = useRef<number | null>(null);
  const clearPending = () => { if (timeout.current) window.clearTimeout(timeout.current); timeout.current = null; setPending(false); };
  useEffect(() => () => { if (timeout.current) window.clearTimeout(timeout.current); }, []);
  useEffect(() => { if (disabled || answer !== null) { clearPending(); setOpen(false); } if (answer !== null) setSelected(answer); }, [answer, disabled]);
  useEffect(() => { if (mistakeRow === row) { clearPending(); setSelected(null); setOpen(false); } }, [eventId, mistakeRow, row]);
  const choose = (operator: Operator) => {
    if (disabled || answer !== null) return;
    clearPending(); setSelected(operator); setOpen(false); setPending(true);
    trigger.current?.focus();
    timeout.current = window.setTimeout(() => { setPending(false); submit({ type: "select_operator", row, value: operator }); }, 2000);
  };
  const toggle = () => {
    if (!open) { clearPending(); setOpen(true); }
    else { setOpen(false); if (selected) choose(selected); }
  };
  return <div className={`${styles.equation} ${styles.operatorEquation} ${answer !== null ? styles.equationSolved : ""} ${pending ? styles.pendingControl : ""} ${mistakeRow === row ? styles.wrongControl : ""}`}><span className={styles.rowLight} aria-hidden="true" /><span>{equation.left}</span><div className={styles.operatorSelect}><button ref={trigger} aria-label={`Escolher operador entre ${equation.left} e ${equation.right}${selected ? `: ${displayOperator(selected)}` : ""}`} aria-invalid={mistakeRow === row} aria-describedby={feedbackId} aria-expanded={open} disabled={disabled || answer !== null} onClick={toggle}>{selected ? displayOperator(selected) : <ChevronDown />}</button>{open && <div className={styles.operatorMenu}>{(["+", "-", "*"] as Operator[]).map((operator) => <button key={operator} onClick={() => choose(operator)}>{displayOperator(operator)}</button>)}</div>}</div><span>{equation.right} = {equation.result}</span><span id={feedbackId} role="status" className={styles.srOnly}>{pending ? "O operador será enviado em dois segundos." : mistakeRow === row ? "Operador incorreto. Confira com seu parceiro e tente novamente." : answer !== null ? "Operador correto." : ""}</span></div>;
}

export function ManualPanel({ state }: { state: ManualViewState }) {
  const highlighted = state.hintsEnabled ? getHintLetters(state) : [];
  return <main className={styles.manual}>
    <h1>Manual do Nível 1</h1>
    <section className={styles.manualInstruction}><h2>Números com borda vermelha</h2><p>Clique nos números do <strong>menor para o maior</strong>.</p></section>
    <section className={styles.codeTable}><h2>Código das letras</h2><div>{state.calculations.map(({ letter, expression }) => <article key={letter} className={highlighted.includes(letter) ? styles.highlightedCalculation : ""}><strong>{letter}</strong><span>=</span><span>{expression}</span></article>)}</div></section>
    {state.hintsEnabled && state.mistake && <div role="status" className={styles.hint}><Lightbulb aria-hidden="true" /><span>{state.mistake.section === 1 ? "Confiram qual é o próximo número maior." : "Confiram novamente as contas destacadas."}</span></div>}
  </main>;
}

function ResultOverlay({ game, onReturn }: { game: GameApi; onReturn: () => void }) {
  const state = game.gameState!;
  const localVote = game.playerSeat !== null && state.replayVotes.includes(game.playerSeat);
  return <main className={styles.resultPage}><section className={styles.resultCard}>
    <h1>{state.phase === "won" ? "Bomba desarmada!" : "A bomba explodiu!"}</h1>
    <p>{state.resultReason === "time" ? "O tempo acabou." : state.resultReason === "lives" ? "Os corações acabaram." : "Vocês resolveram todas as seções!"}</p>
    <div className={styles.voteList}>{game.players.map((player) => <div key={player.seat}><span>{player.name}</span><span className={state.replayVotes.includes(player.seat) ? styles.voteYes : styles.voteWaiting}>{state.replayVotes.includes(player.seat) ? "Quer jogar novamente ✓" : "Ainda não decidiu"}</span></div>)}</div>
    <p role="status">{localVote ? "Esperando seu amigo…" : state.replayVotes.length > 0 ? "Seu amigo quer jogar de novo!" : "Querem tentar outra vez?"}</p>
    <div className={styles.resultActions}><button disabled={["connecting", "disconnected"].includes(game.connectionStatus) || game.opponentDisconnected} className={localVote ? styles.cancelReplayButton : styles.replayButton} onClick={() => game.setReplayVote(!localVote)}>{localVote ? "Cancelar" : "Jogar de novo"}</button><button className={styles.lobbyButton} onClick={onReturn}>Sair</button></div>
  </section></main>;
}

function Section({ module, title, tone, done, mistake, children }: { module: string; title: string; tone: "red" | "yellow" | "blue"; done: boolean; mistake: boolean; children: ReactNode }) {
  const toneClass = { red: styles.sectionRed, yellow: styles.sectionYellow, blue: styles.sectionBlue }[tone];
  return <section className={`${styles.bombSection} ${toneClass} ${done ? styles.completed : ""} ${mistake ? styles.mistakeSection : ""}`}><h2><span><small>Módulo {module}</small>{title}</span><span className={styles.statusLight} role="img" aria-label={done ? "Módulo concluído" : "Módulo pendente"}>{done && <LockKeyhole aria-hidden="true" />}</span></h2><div className={styles.moduleBody}>{children}</div></section>;
}

export function ConfirmOverlay({ title, text, confirm, onCancel, onConfirm }: { title: string; text: string; confirm: string; onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className={styles.modalOverlay}><section ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} className={styles.confirmCard} onKeyDown={(event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
    if (event.key === "Tab") {
      const buttons = dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!buttons?.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }}><button className={styles.closeModal} aria-label="Fechar" onClick={onCancel}><X /></button><h2 id={titleId}>{title}</h2><p id={descriptionId}>{text}</p><div><button onClick={onCancel}>Cancelar</button><button className={styles.dangerButton} onClick={onConfirm}>{confirm}</button></div></section></div>;
}

function useCountdown(endsAt: number | null): number {
  const [now, setNow] = useState(() => bombServerClock.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(bombServerClock.now()), 200); return () => clearInterval(timer); }, []);
  return Math.max(0, Math.ceil(((endsAt ?? now) - now) / 1000));
}

function getHintLetters(state: ManualViewState): string[] {
  if (!state.mistake || state.mistake.section === 1) return [];
  const row = state.mistake.row ?? 0;
  if (state.mistake.section === 2) return [["A", "B"], ["B", "C"], ["C", "A"]][row] ?? [];
  return [["A"], ["C"], ["D"]][row] ?? [];
}

function preferenceLabel(preference: RolePreference): string { return preference === "bomb" ? "Bomba" : preference === "manual" ? "Manual" : "Tanto faz"; }
function displayOperator(operator: Operator): string { return operator === "*" ? "×" : operator === "-" ? "−" : "+"; }
function formatTime(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; }
