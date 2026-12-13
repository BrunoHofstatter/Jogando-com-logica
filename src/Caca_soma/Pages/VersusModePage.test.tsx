// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import VersusModePage from './VersusModePage';

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  // With Math.random() === 0 the versus magic number for round k is 3k + 3.
  vi.spyOn(Math, 'random').mockReturnValue(0);
  localStorage.clear();
  localStorage.setItem('tutorial_cacasoma_v1_completed', 'true');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

const click = (node: Element) => act(() => (node as HTMLElement).click());
const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent === text);
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const cell = (number: number) => [...container.querySelectorAll('[data-target="tabuleiro"] > div:last-child > div')]
  .find(node => node.textContent === String(number))!;
const scores = () => [...container.querySelectorAll('[data-target="placar"] span')]
  .filter(node => node.previousElementSibling?.textContent === 'Pontos:')
  .map(node => node.textContent);

function playTurn(cells: [number, number]) {
  click(button('Começar')!);
  advance(2000); // Magic-number spin.
  advance(500); // Thinking time, so a correct answer records a positive time.
  click(cell(cells[0])); click(cell(cells[1]));
  click(container.querySelector('[data-target="numeroMagico"]')!); // Click outside the board submits.
}

it('ends the match at five points without crashing and restarts cleanly', () => {
  act(() => root.render(<MemoryRouter><VersusModePage /></MemoryRouter>));
  // Player 1 solves rounds 0, 2, 4, 6, 8 (targets 3, 9, 15, 21, 27); player 2 always misses.
  const solutions: [number, number][] = [[1, 2], [4, 5], [7, 8], [10, 11], [13, 14]];
  solutions.forEach((solution, index) => {
    playTurn(solution);
    playTurn([50, 51]);
    advance(2000); // Round scoring delay.
    expect(scores()).toEqual([String(index + 1), '0']);
  });

  expect(button('Jogar de novo')).toBeDefined();
  expect(button('Começar')).toBeUndefined();

  click(button('Jogar de novo')!);
  expect(scores()).toEqual(['0', '0']);
  expect(button('Jogar de novo')).toBeUndefined();
  expect(button('Começar')).toBeDefined();
});
