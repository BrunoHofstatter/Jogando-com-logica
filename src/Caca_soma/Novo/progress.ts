// Prototype progress is stored separately so the current game's saves stay untouched.
const STORAGE_KEY = 'cacasoma_novo_progress';

export interface NovoProgress { bestStars: number; bestTime: number }
type ProgressMap = Record<string, NovoProgress>;

const read = (): ProgressMap => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const getNovoProgress = (levelId: string): NovoProgress | undefined => read()[levelId];

export const saveNovoResult = (levelId: string, stars: number, time: number) => {
  const all = read();
  const current = all[levelId];
  all[levelId] = {
    bestStars: Math.max(current?.bestStars ?? 0, stars),
    bestTime: Math.min(current?.bestTime ?? Infinity, time),
  };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch { /* storage unavailable */ }
};
