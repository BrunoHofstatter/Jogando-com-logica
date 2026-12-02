import { useEffect, useRef, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '../../routes';
import { getNextNovoLevel, getNovoLevel, type NovoLevel } from './levels';
import { calculateNovoStars, displaySeconds, selectionCounts, selectionLabel } from './logic';
import { saveNovoResult } from './progress';
import { useNovoLevelGame } from './useNovoLevelGame';
import NovoResultModal from './NovoResultModal';
import styles from './novoGame.module.css';

function NovoLevelGamePage() {
  const { levelId } = useParams<{ levelId: string }>();
  const navigate = useNavigate();
  const level = getNovoLevel(levelId);
  useEffect(() => {
    if (!level) navigate(ROUTES.CACA_SOMA_NOVO, { replace: true });
  }, [level, navigate]);
  // A new key gives every level visit a fresh session.
  return level ? <NovoLevelSession key={level.id} level={level} /> : null;
}

function NovoLevelSession({ level }: { level: NovoLevel }) {
  const navigate = useNavigate();
  const { game, liveTime, rolling, canSubmit, maxSelect, start, toggle, submit, restart } = useNovoLevelGame(level);
  const saved = useRef(false);
  const completed = game.phase === 'complete';
  const stars = calculateNovoStars(level, completed, game.totalTime);
  const nextLevel = getNextNovoLevel(level.id);
  const optionalFrom = Math.min(...selectionCounts(level.selection));
  const showTarget = game.phase !== 'idle' && game.phase !== 'unavailable';

  useEffect(() => {
    if (!completed || saved.current) return;
    saved.current = true;
    saveNovoResult(level.id, stars, game.totalTime);
  }, [completed, stars, game.totalTime, level.id]);

  // Enter starts the level or confirms a complete selection on computers.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.repeat || completed || game.phase === 'unavailable') return;
      // Keyboard users can still toggle a focused tile with Enter.
      if (event.target instanceof HTMLElement && event.target.closest('[data-tile]')) return;
      event.preventDefault();
      if (game.phase === 'idle') start();
      else submit();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [game.phase, completed, start, submit]);

  const handleRetry = () => { saved.current = false; restart(); };
  const rows = Math.ceil(level.numbers.length / level.columns);

  return (
    <div className={styles.page} style={{ '--cols': level.columns, '--rows': rows } as CSSProperties}>
      <header className={styles.top}>
        <h1 className={styles.levelName}>Nível {level.name}</h1>
        <div className={styles.statusRow}>
          <ol className={styles.dots} aria-label="Rodadas">
            {level.rounds.map((_, index) => {
              const done = index < game.round - 1 || (index === game.round - 1 && (game.phase === 'correct' || completed));
              const status = done ? 'done' : index === game.round - 1 && game.phase !== 'idle' ? 'current' : 'pending';
              return <li key={index} className={styles.dot} data-status={status}
                aria-label={`Rodada ${index + 1}${done ? ', concluída' : status === 'current' ? ', atual' : ''}`}>
                {done ? '✓' : index + 1}
              </li>;
            })}
          </ol>
          <span className={styles.timer} aria-label="Tempo total">⏱ {displaySeconds(game.totalTime + liveTime)}s</span>
        </div>
      </header>

      <section className={styles.targetCard} aria-live="polite">
        <span className={styles.targetLabel}>Número Mágico</span>
        <span className={styles.targetValue} data-rolling={game.phase === 'rolling' || undefined}>
          {showTarget ? (game.phase === 'rolling' ? rolling : game.target) : '?'}
        </span>
        <span className={styles.rule}>Escolha <strong>{selectionLabel(level.selection)}</strong></span>
      </section>

      <section className={styles.boardArea}>
        <div className={styles.board} role="group" aria-label="Números">
          {level.numbers.map((value, index) => {
            const used = game.used.includes(index);
            const selected = game.selected.includes(index);
            const state = selected && game.phase === 'correct' ? 'success'
              : selected && game.phase === 'wrong' ? 'error'
              : used ? 'used' : selected ? 'selected' : 'default';
            return <button key={index} type="button" className={styles.tile} data-state={state} data-tile
              aria-pressed={selected} aria-label={`Número ${value}${used ? ', já usado' : ''}`}
              disabled={game.phase !== 'playing' || used} onClick={() => toggle(index)}>{value}</button>;
          })}
        </div>
        {game.phase === 'wrong' && (
          <div className={styles.boardOverlay}>
            <div className={styles.wrongCard} role="status">
              <strong>Quase!</strong>
              <span>Sua soma deu <b className={styles.sumText}>{game.lastSum}</b></span>
              <span>O Número Mágico é <b className={styles.targetText}>{game.target}</b></span>
            </div>
          </div>
        )}
        {game.phase === 'correct' && game.round < level.rounds.length && (
          <div className={styles.boardOverlay}>
            <div className={styles.correctCard} role="status"><strong>Acertou!</strong></div>
          </div>
        )}
      </section>

      <footer className={styles.actions}>
        <div className={styles.tray} aria-label="Números escolhidos">
          {Array.from({ length: maxSelect }, (_, slot) => {
            const index = game.selected[slot];
            return <span key={slot} className={styles.slotGroup}>
              {slot > 0 && <span className={styles.plus} aria-hidden="true">+</span>}
              <span className={styles.slot} data-filled={index !== undefined || undefined}
                data-optional={slot >= optionalFrom || undefined}>
                {index !== undefined ? level.numbers[index] : ''}
              </span>
            </span>;
          })}
        </div>
        {game.phase === 'idle' ? (
          <button type="button" className={styles.mainButton} onClick={start}>Começar</button>
        ) : (
          <button type="button" className={styles.mainButton} disabled={!canSubmit} onClick={submit}>Confirmar</button>
        )}
      </footer>

      {game.phase === 'unavailable' && (
        <div className={styles.noticeOverlay}>
          <div className={styles.notice} role="alert">
            Não há números suficientes para continuar.
            <button type="button" className={styles.mainButton} onClick={handleRetry}>Tentar novamente</button>
          </div>
        </div>
      )}
      {completed && (
        <NovoResultModal levelName={level.name} attempts={game.attempts} totalTime={game.totalTime} stars={stars}
          hasNextLevel={Boolean(nextLevel)} onRetry={handleRetry} onMenu={() => navigate(ROUTES.CACA_SOMA_NOVO)}
          onNextLevel={() => nextLevel && navigate(`${ROUTES.CACA_SOMA_NOVO}/${nextLevel.id}`)} />
      )}
    </div>
  );
}

export default NovoLevelGamePage;
