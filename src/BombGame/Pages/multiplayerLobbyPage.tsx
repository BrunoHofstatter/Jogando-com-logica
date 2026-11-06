import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ROUTES } from "../../routes";
import { useDelayedOnlineWaitHint } from "../../Shared/Hooks/useDelayedOnlineWaitHint";
import { useBombGameMultiplayer } from "../Hooks/useBombGameMultiplayer";
import { BOMB_LEVELS, getBombLevel, isBombLevelId } from "../Logic/levelCatalog";
import { getSelectedBombLevel, setSelectedBombLevel } from "../Logic/selectedLevel";
import MenuDialog from "../Components/MenuDialog";
import styles from "../styles/Menu.module.css";

export default function BombGameMultiplayerLobbyPage() {
  const navigate = useNavigate();
  const game = useBombGameMultiplayer();
  const [params, setParams] = useSearchParams();
  const requested = Number(params.get("level"));
  const levelId = isBombLevelId(requested) ? requested : getSelectedBombLevel();
  const level = getBombLevel(game.roomCode ? game.levelId : levelId);
  const [mode, setMode] = useState<"home" | "join" | "classroom">("home");
  const [creation, setCreation] = useState<{ classroomCode?: string } | null>(null);
  const [name, setName] = useState(game.playerName);
  const [code, setCode] = useState("");
  const [classroom, setClassroom] = useState("");
  const [hints, setHints] = useState(true);
  const [copied, setCopied] = useState("");
  const busy = game.connectionStatus === "connecting";
  const waiting = game.connectionStatus === "waiting" && Boolean(game.roomCode);
  const disconnected = game.connectionStatus === "disconnected" && Boolean(game.roomCode);
  const showWaitHint = useDelayedOnlineWaitHint(busy);
  useEffect(() => setName(game.playerName), [game.playerName]);
  useEffect(() => { setSelectedBombLevel(levelId); }, [levelId]);
  useEffect(() => {
    if (game.roomCode && game.players.length === 2 && ["room", "playing", "ended"].includes(game.connectionStatus)) navigate(ROUTES.BOMB_GAME_MP_GAME, { replace: true });
  }, [game.connectionStatus, game.players.length, game.roomCode, navigate]);
  const leave = () => { game.leaveRoom(); setMode("home"); setCode(""); };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(game.roomCode!); setCopied("Código copiado!"); }
    catch { setCopied("Não deu para copiar. Digite o código acima."); }
  };
  return <main className={styles.page}>
    <section className={styles.previewColumn}><h1 className={styles.title}>Bomb Game Online</h1><img className={styles.preview} src={`${import.meta.env.BASE_URL}bombGameCaseComicLandscape.webp`} alt="Uma bomba com desafios" /><span className={styles.chip}>Nível {level.id} · {level.title}</span></section>
    <section className={styles.panel}><div className={styles.card}>
      {!waiting && !disconnected && <>
        <label className={styles.nameRow}>Seu nome<input value={name} maxLength={20} disabled={busy} onChange={(e) => setName(e.target.value)} placeholder="Digite seu nome" /></label>
        {!game.classroomCode && <div className={styles.actions}><button className={styles.primaryButton} disabled={busy} onClick={() => setCreation({})}>Criar Sala</button><button disabled={busy} onClick={() => setMode(mode === "join" ? "home" : "join")}>Entrar com código</button><button disabled={busy} onClick={() => setMode(mode === "classroom" ? "home" : "classroom")}>Entrar em Turma</button></div>}
        {mode === "join" && !game.classroomCode && <div className={styles.subcard}><label>Código da sala<input value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD" /></label><button disabled={busy} onClick={() => game.joinRoom(code, name)}>Entrar</button></div>}
        {mode === "classroom" && !game.classroomCode && <div className={styles.subcard}><label>Código da turma<input value={classroom} maxLength={4} onChange={(e) => setClassroom(e.target.value.toUpperCase())} placeholder="BKRM" /></label><button disabled={busy} onClick={() => game.joinClassroom(classroom)}>Entrar na turma</button></div>}
        {game.classroomCode && <div className={styles.subcard}><div className={styles.classroomHeader}><h3>Turma {game.classroomCode}</h3><button onClick={game.leaveClassroom}>Trocar turma</button></div><button className={styles.primaryButton} disabled={busy} onClick={() => setCreation({ classroomCode: game.classroomCode ?? undefined })}>Criar Sala para a Turma</button><div className={styles.roomList}>{game.openClassroomRooms.length === 0 ? <p>Nenhuma sala aberta. Crie a primeira!</p> : game.openClassroomRooms.map((room) => <article key={room.code} className={styles.openRoom}><div><span>Sala de {room.hostName}</span><span>Nível {room.levelId} · {getBombLevel(room.levelId).title}</span><span>{room.hintsEnabled ? "Com dicas para o Manual" : "Sem dicas"}</span></div><button disabled={busy} onClick={() => game.joinRoom(room.code, name, "classroom_room")}>Entrar</button></article>)}</div><button onClick={game.leaveClassroom}>Jogar sem turma</button></div>}
        <button onClick={() => navigate(ROUTES.BOMB_GAME_RULES)}>Voltar</button>
      </>}
      {waiting && <div className={styles.roomHero}><h2>Chame seu amigo!</h2><div className={styles.codeBox}>{game.roomCode}</div><button onClick={copyCode}>Copiar código</button>{copied && <p role="status">{copied}</p>}<p>Mostre este código para seu amigo digitar.</p><div className={styles.chips}><span className={styles.chip}>Nível {level.id} · {level.title}</span><span className={styles.chip}>{game.hintsEnabled ? "Com dicas para o Manual" : "Sem dicas"}</span></div><p role="status">Esperando seu amigo entrar…</p><button onClick={leave}>Cancelar sala</button></div>}
      {disconnected && <div className={styles.subcard}><h2>A sala fechou</h2><p>{game.errorMessage ?? "A conexão caiu. Crie outra sala para jogar."}</p><button onClick={leave}>Voltar</button></div>}
      {showWaitHint && <p role="status">Aguarde um pouco. Isso pode levar até 30 segundos.</p>}
      {game.errorMessage && !disconnected && <p role="alert" className={styles.error}>{game.errorMessage}</p>}
    </div></section>
    {creation && <MenuDialog title="Criar sala" onClose={() => setCreation(null)}>
      <h3>Qual nível?</h3><div className={styles.creationLevels}>{BOMB_LEVELS.map((item) => <button key={item.id} aria-pressed={item.id === levelId} onClick={() => { setSelectedBombLevel(item.id); setParams((current) => { current.set("level", String(item.id)); return current; }, { replace: true }); }}><span>Nível {item.id}</span><span>{item.title}</span></button>)}</div>
      <h3>Dicas para o Manual</h3><div className={styles.toggleRow}><button aria-pressed={hints} onClick={() => setHints(true)}>Com dicas</button><button aria-pressed={!hints} onClick={() => setHints(false)}>Sem dicas</button></div><p>O Manual recebe uma ajuda quando vocês erram.</p>{levelId === 3 && <p>Neste nível, as dicas ainda não mudam o jogo.</p>}
      <button className={styles.primaryButton} disabled={busy} onClick={() => { game.createRoom(name, hints, creation.classroomCode, levelId); setCreation(null); }}>Criar sala</button><button onClick={() => setCreation(null)}>Cancelar</button>
    </MenuDialog>}
  </main>;
}
