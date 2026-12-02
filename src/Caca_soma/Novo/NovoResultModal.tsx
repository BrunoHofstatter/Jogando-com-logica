import { useEffect, useRef, useState } from 'react';
import styles from './NovoResultModal.module.css';
import type { NovoAttempt } from './useNovoLevelGame';
import { displaySeconds } from './logic';

interface Props {
  levelName: string;
  attempts: NovoAttempt[];
  totalTime: number;
  stars: number;
  hasNextLevel: boolean;
  onRetry: () => void;
  onNextLevel: () => void;
  onMenu: () => void;
}

function NovoResultModal({ levelName, attempts, totalTime, stars, hasNextLevel, onRetry, onNextLevel, onMenu }: Props) {
  const [showDetails, setShowDetails] = useState(false);
  const modal = useRef<HTMLDivElement>(null);
  const mistakes = attempts.filter(attempt => !attempt.correct).length;
  const rounds = [...new Set(attempts.map(attempt => attempt.round))];
  useEffect(() => { if (!showDetails) modal.current?.focus(); }, [showDetails]);

  return (
    <div className={styles.modalOverlay}>
      <div ref={modal} tabIndex={-1} className={styles.levelResultModal} role="dialog" aria-modal="true"
        aria-hidden={showDetails || undefined} inert={showDetails} aria-labelledby="novo-result-title">
        <div id="novo-result-title" className={styles.levelTitle}>Nível {levelName} concluído!</div>
        <div className={styles.starsContainer} aria-label={stars + ' estrelas'}>
          {[1, 2, 3].map(star => <span key={star} aria-hidden="true"
            className={star <= stars ? styles.starFilled : styles.starEmpty}>★</span>)}
        </div>
        <div className={styles.resultStats}>
          <p className={styles.statLine}>Tempo: {displaySeconds(totalTime)}s</p>
          <p className={styles.statLine}>Erros: {mistakes}</p>
        </div>
        <div className={styles.detailsButtonWrapper}>
          <button type="button" className={styles.detailsToggle} onClick={() => setShowDetails(true)}>
            Ver detalhes das rodadas
          </button>
        </div>
        <div className={styles.resultActions}>
          <button type="button" onClick={onMenu} className={styles.actionBtn}>Menu</button>
          <button type="button" onClick={onRetry} className={styles.actionBtn}>Tentar novamente</button>
          {hasNextLevel && <button type="button" onClick={onNextLevel}
            className={[styles.actionBtn, styles.primaryBtn].join(' ')}>Próximo nível</button>}
        </div>
      </div>
      {showDetails && <div className={styles.detailsBackdrop} onClick={() => setShowDetails(false)}>
        <section className={styles.detailsDialog} role="dialog" aria-modal="true" aria-labelledby="novo-details-title"
          onClick={event => event.stopPropagation()}
          onKeyDown={event => { if (event.key === 'Escape') setShowDetails(false); }}>
          <header className={styles.detailsHeader}>
            <h2 id="novo-details-title">Detalhes das rodadas</h2>
            <button type="button" className={styles.detailsClose} aria-label="Fechar detalhes" autoFocus
              onClick={() => setShowDetails(false)}>×</button>
          </header>
          <div className={styles.roundDetails}>
            {rounds.map(round => {
              const roundAttempts = attempts.filter(attempt => attempt.round === round);
              const errors = roundAttempts.filter(attempt => !attempt.correct).length;
              const time = roundAttempts.reduce((total, attempt) => total + attempt.time, 0);
              return <details key={round} className={styles.roundDetail}>
                <summary>Rodada {round} · {displaySeconds(time)}s · {errors} {errors === 1 ? 'erro' : 'erros'}</summary>
                {roundAttempts.map((attempt, index) => (
                  <div key={index} className={[styles.detailItem, attempt.correct ? styles.detailCorrect : styles.detailIncorrect].join(' ')}>
                    <span className={styles.detailInfo}>
                      Tentativa {index + 1}: {attempt.values.join(' + ')} = {attempt.sum}
                      {' · '}Mágico: {attempt.target}{' · '}{displaySeconds(attempt.time)}s
                    </span>
                    <span aria-label={attempt.correct ? 'Correta' : 'Incorreta'}>{attempt.correct ? '✓' : '✗'}</span>
                  </div>
                ))}
              </details>;
            })}
          </div>
        </section>
      </div>}
    </div>
  );
}

export default NovoResultModal;
