// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import GameButton from './GameButton';

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const pressEnter = () => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
const render = (props: Partial<Parameters<typeof GameButton>[0]>) => act(() => root.render(
  <GameButton clicar={false} jogar={false} gameOver={false} onStartGame={() => {}} {...props} />,
));

it('shows the start, submit, and waiting states', () => {
  render({ clicar: true });
  expect(container.textContent).toBe('Começar');
  render({ jogar: true, onSubmit: () => {} });
  expect(container.textContent).toBe('Enviar');
  render({});
  expect(container.textContent).toBe('Aguardando');
  expect(container.querySelector('button')!.disabled).toBe(true);
});

it('submits on Enter only while playing and stops listening once the game is over', () => {
  const submit = vi.fn();
  render({ clicar: true, onSubmit: submit });
  pressEnter();
  expect(submit).not.toHaveBeenCalled();

  render({ jogar: true, onSubmit: submit });
  pressEnter();
  expect(submit).toHaveBeenCalledTimes(1);

  render({ jogar: true, onSubmit: submit, gameOver: true });
  expect(container.innerHTML).toBe('');
  pressEnter();
  expect(submit).toHaveBeenCalledTimes(1);

  render({ jogar: true, onSubmit: submit });
  pressEnter();
  expect(submit).toHaveBeenCalledTimes(2);
});
