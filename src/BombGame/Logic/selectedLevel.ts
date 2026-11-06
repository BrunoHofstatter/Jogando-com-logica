import { isBombLevelId, type BombLevelId } from "./levelCatalog";

const KEY = "bombgame_selected_level_v1";

export function getSelectedBombLevel(): BombLevelId {
  try {
    const value = Number(localStorage.getItem(KEY));
    return isBombLevelId(value) ? value : 1;
  } catch { return 1; }
}

export function setSelectedBombLevel(id: BombLevelId): void {
  if (!isBombLevelId(id)) return;
  try { localStorage.setItem(KEY, String(id)); } catch { /* Play still works without storage. */ }
}
