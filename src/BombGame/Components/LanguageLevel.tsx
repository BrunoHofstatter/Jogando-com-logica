import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import BombCaseLayout from "./BombCaseLayout";
import { LanguageIcon } from "./LanguageIcons";
import { languageLabels } from "./languageLabels";
import { LockKeyhole } from "lucide-react";
import { segmentCells, type LanguageIntent, type LanguageSectionId } from "../Logic/language";
import type { LanguageBombViewState, LanguageManualViewState } from "../Logic/multiplayer/protocol";
import styles from "../styles/LanguageLevel.module.css";
type Submit = (intent: LanguageIntent) => void;
const titles = ["Mensagem secreta", "Caça-palavras", "Ordem alfabética", "Por extenso"];
export function LanguageBombPanel({ state, seconds, submit, disconnected }: { state: LanguageBombViewState; seconds: number; submit: Submit; disconnected: boolean }) {
  const [start, setStart] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [pendingRevision, setPendingRevision] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const disabled = disconnected || state.phase !== "playing";
  useEffect(() => { if (state.mistake?.section === 2) { setStart(null); setHover(null); } }, [state.eventId, state.mistake]);
  const tap = (cell: number) => {
    if (disabled || state.completedSections.includes(2)) return;
    if (start === cell) { setStart(null); setHover(null); }
    else if (start === null || !segmentCells(7, start, cell).length) { setStart(cell); setHover(cell); }
    else { submit({ type: "language_select_word", start, end: cell }); setStart(null); setHover(null); }
  };
  const preview = state.foundWord ? segmentCells(7, state.foundWord.start, state.foundWord.end) : start === null ? [] : segmentCells(7, start, hover ?? start);
  const module = (section: LanguageSectionId, children: ReactNode) => <section className={`${styles.module} ${styles[`section${section}`]} ${state.completedSections.includes(section) ? styles.done : ""} ${state.mistake?.section === section ? styles.wrong : ""}`}><h2 key={state.mistake?.section === section ? state.eventId : "idle"} className={state.mistake?.section === section ? styles.mistakeFlash : ""}><span>Módulo 0{section} · {titles[section - 1]}</span><span className={styles.light} aria-label={state.completedSections.includes(section) ? "Módulo concluído e bloqueado" : "Módulo pendente"}>{state.completedSections.includes(section) ? <LockKeyhole aria-hidden="true" /> : "○"}</span></h2>{children}</section>;
  return <BombCaseLayout levelId={2} sectionCount={4} completedSections={state.completedSections} time={`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`} urgent={seconds <= 30} moduleClassName={styles.modules}>
    {module(1, <><p>Descubra a mensagem com o manual e digite a resposta.</p><div className={styles.symbols}>{state.symbolSentence.map(id => <LanguageIcon key={id} id={id} />)}</div><AnswerField state={state} section={1} disabled={disabled} submit={submit} /></>)}
    {module(2, <><p>Toque na primeira e na última letra da palavra certa.</p><div className={styles.grid} ref={grid} role="group" aria-label="Caça-palavras">{state.grid.map((letter, cell) => <button key={cell} aria-label={`Linha ${Math.floor(cell / 7) + 1}, coluna ${cell % 7 + 1}: ${letter}`} aria-pressed={preview.includes(cell)} className={`${preview.includes(cell) ? styles.selected : ""} ${state.mistake?.section === 2 && state.wrongWordCells?.includes(cell) ? styles.wrong : ""}`} disabled={disabled || state.completedSections.includes(2)} onMouseEnter={() => setHover(cell)} onFocus={() => setHover(cell)} onClick={() => tap(cell)} onKeyDown={event => {
      const next = event.key === "ArrowUp" ? cell - 7 : event.key === "ArrowDown" ? cell + 7 : event.key === "ArrowLeft" && cell % 7 > 0 ? cell - 1 : event.key === "ArrowRight" && cell % 7 < 6 ? cell + 1 : null;
      if (next !== null && next >= 0 && next < 42) { event.preventDefault(); grid.current?.querySelectorAll("button")[next]?.focus(); }
    }}>{letter}</button>)}</div><p role="status">{state.notice ? "Isso não é uma das palavras escondidas." : state.mistake?.section === 2 ? "Palavra incorreta. Confira com o manual." : state.foundWord ? "✓ Palavra encontrada" : start !== null ? "Selecione a última letra." : " "}</p></>)}
    {module(3, <><p>Clique nas palavras em ordem alfabética.</p><div className={styles.icons}>{state.iconOrder.map(icon => {
      const at = state.iconProgress.indexOf(icon);
      return <button key={icon} aria-label={languageLabels[icon]} disabled={disabled || at >= 0 || pendingRevision === state.iconRevision || state.completedSections.includes(3)} onClick={() => { setPendingRevision(state.iconRevision); submit({ type: "language_select_icon", icon, revision: state.iconRevision }); }}><LanguageIcon id={icon} />{at >= 0 && <span className={styles.badge}>{at + 1} ✓</span>}</button>;
    })}</div>{state.mistake?.section === 3 && <p role="status">Ordem incorreta. Continue de onde parou.</p>}</>)}
    {module(4, <><p>Escreva o resultado das contas por extenso:</p><div className={styles.answers}>{([0, 1] as const).map(row => <AnswerField key={row} state={state} section={4} row={row} disabled={disabled} submit={submit} />)}</div></>)}
  </BombCaseLayout>;
}
function AnswerField({ state, section, row = 0, disabled, submit }: { state: LanguageBombViewState; section: 1 | 4; row?: 0 | 1; disabled: boolean; submit: Submit }) {
  const [value, setValue] = useState(""); const [digitError, setDigitError] = useState(false); const id = useId();
  const answer = section === 1 ? state.symbolAnswer : state.spelledAnswers[row];
  const wrong = state.mistake?.section === section && (section === 1 || state.mistake.row === row);
  useEffect(() => { if (wrong) setValue(""); }, [state.eventId, wrong]);
  const locked = disabled || answer !== null;
  return <form className={`${styles.answer} ${answer !== null ? styles.done : ""}`} onSubmit={event => { event.preventDefault(); if (locked || !value.trim()) return; if (section === 4 && /[0-9]/.test(value)) { setDigitError(true); return; } if (section === 1 && !/^\d{1,3}$/.test(value)) return; submit(section === 1 ? { type: "language_submit_symbol_answer", value: Number(value) } : { type: "language_submit_spelled", row, value }); }}>
    <label htmlFor={id}>{section === 1 ? "Resposta da mensagem" : `${row + 1}ª conta`}</label><div className={styles.inputRow}><input id={id} aria-describedby={`${id}-feedback`} aria-invalid={wrong || digitError} inputMode={section === 1 ? "numeric" : "text"} maxLength={section === 1 ? 3 : 60} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={locked} value={answer ?? value} onFocus={event => event.currentTarget.scrollIntoView?.({ block: "nearest" })} onChange={event => { setValue(section === 1 ? event.target.value.replace(/\D/g, "") : event.target.value); setDigitError(false); }} /><button disabled={locked || !value.trim()}>{answer !== null ? "✓" : "Confirmar"}</button></div>
    <p id={`${id}-feedback`} role="status">{digitError ? "Escreva com letras, não com números." : wrong ? "Resposta incorreta. Confira com o manual." : answer !== null ? "✓ Confirmado e bloqueado" : " "}</p>
  </form>;
}
const hints = ["Dica: leia as palavras na mesma ordem dos símbolos da bomba.", "Dica: qual palavra combina com o sinal +? As outras palavras são armadilhas.", "Dica: compare a primeira letra de cada palavra. A, B, C…", "Dica: escreva primeiro a dezena, depois 'e', depois a unidade. Ex.: 21 = vinte e um."];
export function LanguageManualPanel({ state }: { state: LanguageManualViewState }) {
  const card = (section: LanguageSectionId, children: ReactNode) => <section className={`${styles.manualCard} ${state.hintsEnabled && state.mistake?.section === section ? styles.highlight : ""}`}><h2>Seção {section} — {titles[section - 1]}</h2>{children}{state.hintsEnabled && state.mistake?.section === section && <p key={state.eventId} role="status">{hints[section - 1]}</p>}</section>;
  return <main className={styles.manual}><h1>Manual · Linguagem</h1><div className={styles.manualCards}>
    {card(1, <ul>{state.symbolKey.map(({ symbol, word }) => <li key={symbol}><LanguageIcon id={symbol} /><span>{languageLabels[symbol]} = {word}</span></li>)}</ul>)}
    {card(2, <><p>Ache a palavra no caça-palavras: o nome da operação que usa o sinal de +.</p><strong className={styles.plus}>+</strong></>)}
    {card(3, <ul>{state.iconKey.map(({ icon, word }) => <li key={icon}><LanguageIcon id={icon} /><span>{word}</span></li>)}</ul>)}
    {card(4, <><p>Contas para escrever por extenso:</p>{state.spelledCalculations.map((expression, row) => <p key={expression}>{row + 1}ª conta: {expression} = ?</p>)}</>)}
  </div></main>;
}
