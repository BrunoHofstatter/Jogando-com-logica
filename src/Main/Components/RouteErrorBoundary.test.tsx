// @vitest-environment jsdom
import { act, lazy, Suspense } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RouteErrorBoundary from './RouteErrorBoundary';

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React and the boundary log caught errors.
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

const OfflinePage = lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/Page-abc.js')));
function BrokenPage(): never { throw new Error('boom'); }

async function render(resetKey: string, page: React.ReactNode) {
  await act(async () => root.render(
    <RouteErrorBoundary resetKey={resetKey}><Suspense fallback={null}>{page}</Suspense></RouteErrorBoundary>,
  ));
}

it('shows a connection message with a retry button when a route chunk fails to load', async () => {
  await render('/stop/regras', <OfflinePage />);
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(container.textContent).toContain('Ops! A página não abriu.');
  expect(container.textContent).toContain('Parece que a internet caiu.');
  expect(container.querySelector('button')!.textContent).toBe('Tentar de novo');
});

it('uses a generic message for other render errors', async () => {
  await render('/jogos', <BrokenPage />);
  expect(container.textContent).toContain('Algo deu errado ao abrir esta página.');
  expect(container.textContent).not.toContain('internet');
});

it('keeps the message when navigating from a working route to a failing one', async () => {
  await render('/', <p>Início</p>);
  await render('/jogos', <BrokenPage />);
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  const caught = vi.mocked(console.error).mock.calls.filter(([message]) => message === 'Route failed to render');
  expect(caught).toHaveLength(1);
});

it('shows the connection message for any failure while the device is offline', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await render('/jogos', <BrokenPage />);
  expect(container.textContent).toContain('Parece que a internet caiu.');
});

it('recovers when the player navigates to another route', async () => {
  await render('/stop/regras', <OfflinePage />);
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  await render('/', <p>Início</p>);
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.textContent).toBe('Início');
});
