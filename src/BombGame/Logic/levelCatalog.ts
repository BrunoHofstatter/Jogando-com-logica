export type BombLevelId = 1 | 2 | 3;

export const BOMB_LEVELS = [
  { id: 1, title: "Números", durationSeconds: 180, lives: 3, sections: 3, bomb: "Coloque os números em ordem e descubra os códigos.", manual: "Faça as contas e diga as respostas." },
  { id: 2, title: "Linguagem", durationSeconds: 240, lives: 3, sections: 4, bomb: "Encontre palavras, escolha símbolos e escreva respostas.", manual: "Leia as pistas e ajude a decifrar as mensagens." },
  { id: 3, title: "Navegação", durationSeconds: 252, lives: 3, sections: 2, bomb: "Siga caminhos e leve a energia até a saída.", manual: "Compare os mapas e calcule a energia do caminho." },
] as const;

export function isBombLevelId(value: unknown): value is BombLevelId { return value === 1 || value === 2 || value === 3; }
export function getBombLevel(id: BombLevelId) { return BOMB_LEVELS.find((level) => level.id === id)!; }

export function formatBombDuration(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; }
