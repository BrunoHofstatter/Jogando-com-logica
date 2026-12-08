import { Link } from 'react-router-dom';
import { ROUTES } from '../../routes';
import { novoLevels, type NovoLevel } from './levels';
import { selectionLabel } from './logic';
import { getNovoProgress } from './progress';
import styles from './novoSelect.module.css';

const sections = [
  { title: 'Níveis', levels: novoLevels.filter(level => !level.example) },
  { title: 'Exemplos anteriores', levels: novoLevels.filter(level => level.example) },
];

function LevelCard({ level }: { level: NovoLevel }) {
  const stars = getNovoProgress(level.id)?.bestStars ?? 0;
  return (
    <Link to={`${ROUTES.CACA_SOMA_NOVO}/${level.id}`} className={styles.card}>
      <span className={styles.cardName}>{level.name}</span>
      <span className={styles.cardInfo}>{level.numbers.length} números · {level.rounds.length} rodadas</span>
      <span className={styles.cardInfo}>Escolha {selectionLabel(level.selection)}</span>
      <span className={styles.stars} aria-label={`${stars} de 3 estrelas`}>
        {[1, 2, 3].map(star => <span key={star} aria-hidden="true" data-on={star <= stars || undefined}>★</span>)}
      </span>
    </Link>
  );
}

// Hidden test menu: reachable only by typing the URL while the rework is in progress.
function NovoLevelSelectPage() {
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Caça Soma</h1>
      <p className={styles.badge}>Nova versão · teste</p>
      {sections.map(section => section.levels.length > 0 && (
        <section key={section.title} className={styles.section} aria-label={section.title}>
          <h2 className={styles.sectionTitle}>{section.title}</h2>
          <div className={styles.grid}>
            {section.levels.map(level => <LevelCard key={level.id} level={level} />)}
          </div>
        </section>
      ))}
    </main>
  );
}

export default NovoLevelSelectPage;
