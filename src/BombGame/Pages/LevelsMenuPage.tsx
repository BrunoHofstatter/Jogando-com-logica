import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ROUTES } from "../../routes";
import MenuDialog from "../Components/MenuDialog";
import { BOMB_LEVELS, formatBombDuration, getBombLevel, type BombLevelId } from "../Logic/levelCatalog";
import { getSelectedBombLevel, setSelectedBombLevel } from "../Logic/selectedLevel";
import styles from "../styles/Menu.module.css";

export default function LevelsMenuPage() {
  const navigate = useNavigate();
  const [previewId, setPreviewId] = useState<BombLevelId | null>(null);
  const selected = getSelectedBombLevel();
  const level = previewId ? getBombLevel(previewId) : null;
  const choose = (play: boolean) => {
    if (!level) return;
    setSelectedBombLevel(level.id);
    navigate(play ? `${ROUTES.BOMB_GAME_MP_LOBBY}?level=${level.id}` : ROUTES.BOMB_GAME_RULES);
  };
  return <main className={styles.gamePageContainer}><h1 className={styles.gameTitle}>Níveis</h1>
    <div className={styles.levelsScrollWrapper}><div className={styles.levelsGrid}>{BOMB_LEVELS.map((item) => <button key={item.id} aria-pressed={selected === item.id} className={styles.levelButton} onClick={() => setPreviewId(item.id)}><span className={styles.levelNumber}>{item.id}</span><span aria-hidden="true">{item.id === 1 ? "🔢" : item.id === 2 ? "🔤" : "🧭"}</span><span>{item.title}</span>{selected === item.id && <small>✓ Escolhido</small>}</button>)}</div></div>
    <footer className={styles.bottomFooter}><button onClick={() => navigate(ROUTES.BOMB_GAME_RULES)}>Voltar</button></footer>
    {level && <MenuDialog title={`Nível ${level.id} – ${level.title}`} onClose={() => setPreviewId(null)}><div className={styles.infoRow}><p>⏱ {formatBombDuration(level.durationSeconds)}</p><p>❤️ {level.lives} corações</p><p>💣 {level.sections} módulos</p></div><p><strong>Bomba:</strong> {level.bomb}</p><p><strong>Manual:</strong> {level.manual}</p><button className={styles.primaryButton} onClick={() => choose(true)}>JOGAR</button><button onClick={() => choose(false)}>Escolher</button></MenuDialog>}
  </main>;
}
