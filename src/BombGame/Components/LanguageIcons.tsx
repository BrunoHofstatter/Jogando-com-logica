import type { IconId, SymbolId } from "../Logic/language";
import { languageLabels } from "./languageLabels";
export function LanguageIcon({ id }: { id: IconId | SymbolId }) {
  const paths = { heart: "M12 21 3 12C-3 4 7-1 12 6C17-1 27 4 21 12Z", x: "M4 4 20 20M20 4 4 20", flag: "M5 22V3H20L17 8 20 13H5", music: "M9 18V5L21 2V15M9 5 21 2", star: "M12 2 15 8 22 9 17 14 18 22 12 18 6 22 7 14 2 9 9 8Z", square: "M3 3H21V21H3Z", triangle: "M12 2 23 22H1Z" };
  return <svg viewBox="0 0 24 24" role="img" aria-label={languageLabels[id]} fill={id === "x" || id === "music" ? "none" : "currentColor"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">{id === "circle" ? <circle cx="12" cy="12" r="9" /> : <path d={paths[id]} />}{id === "music" && <><ellipse cx="6" cy="19" rx="3" ry="2" fill="currentColor" /><ellipse cx="18" cy="16" rx="3" ry="2" fill="currentColor" /></>}</svg>;
}
