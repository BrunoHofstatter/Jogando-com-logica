import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ROUTES } from "../../routes";
import MenuDialog from "../Components/MenuDialog";
import { BOMB_LEVELS, formatBombDuration, getBombLevel } from "../Logic/levelCatalog";
import { getSelectedBombLevel } from "../Logic/selectedLevel";
import styles from "../styles/Menu.module.css";

export default function RegrasPage() {
  const navigate = useNavigate();
  const [showRules, setShowRules] = useState(false);
  const level = getBombLevel(getSelectedBombLevel());
  return <div className={styles.regrasPage}>
    <section className={styles.boxRegras}><h1 className={styles.gameTitle}>Bomb Game</h1><img className={styles.preview} src={`${import.meta.env.BASE_URL}bombGameCaseComicLandscape.webp`} alt="Uma bomba com desafios para resolver em dupla" /></section>
    <section className={styles.botoes}>
      <button className={styles.playButton} onClick={() => navigate(`${ROUTES.BOMB_GAME_MP_LOBBY}?level=${level.id}`)}>Jogar</button>
      <button className={styles.levelsButton} onClick={() => navigate(ROUTES.BOMB_GAME_LEVELS)}>Nível {level.id} · {level.title} ≡</button>
      <p>Jogo online para 2 amigos. Cada um usa seu aparelho.</p>
      <div className={styles.bottomAuxButtons}><button onClick={() => setShowRules(true)}>Como jogar</button></div>
    </section>
    {showRules && <MenuDialog title="Como jogar" onClose={() => setShowRules(false)}>
      <ol className={styles.steps}>
        <li>📣 Chame um amigo: um cria a sala, o outro entra com o código.</li>
        <li>💣 Um fica com a <strong>Bomba</strong>, o outro com o <strong>Manual</strong>.</li>
        <li>💬 Ninguém vê tudo: conversem!</li>
        <li>⏱ Desarmem todos os módulos antes do tempo acabar.</li>
        <li>❤️ Errou? Vocês perdem um coração. Sem corações, a bomba explode.</li>
      </ol>
      <p>Escolham seus papéis e apertem <strong>Estou pronto!</strong> nos dois aparelhos para começar.</p>
      <h3>Níveis</h3>{BOMB_LEVELS.map((item) => <article className={styles.infoRow} key={item.id}><h3>Nível {item.id} · {item.title} · {formatBombDuration(item.durationSeconds)}</h3><p><strong>Bomba:</strong> {item.bomb}</p><p><strong>Manual:</strong> {item.manual}</p></article>)}
    </MenuDialog>}
  </div>;
}
