import { useCallback, useEffect, useRef, useState } from 'react';
import type { NovoLevel } from './levels';
import { acceptsCount, chooseTarget, selectionCounts } from './logic';

export type NovoPhase = 'idle' | 'rolling' | 'playing' | 'wrong' | 'correct' | 'complete' | 'unavailable';

export interface NovoAttempt {
  round: number;
  target: number;
  values: number[];
  sum: number;
  correct: boolean;
  time: number;
}

const ROLL_MS = 1500;
const WRONG_MS = 1600;
const CORRECT_MS = 1300;

const initialState = () => ({
  phase: 'idle' as NovoPhase,
  round: 1,
  target: 0,
  rollFrom: [0, 0] as [number, number],
  selected: [] as number[], // Tile indices; repeated values are distinct tiles
  used: [] as number[],
  attempts: [] as NovoAttempt[],
  totalTime: 0,
  lastSum: 0,
});

export function useNovoLevelGame(level: NovoLevel) {
  const [game, setGame] = useState(initialState);
  const [liveTime, setLiveTime] = useState(0);
  const [rolling, setRolling] = useState(0);
  const startedAt = useRef<number | null>(null);
  const maxSelect = Math.max(...selectionCounts(level.selection));

  const nextTarget = useCallback((round: number, used: number[]) => {
    const remaining = level.numbers.filter((_, index) => !used.includes(index));
    return chooseTarget(level.rounds[round - 1], remaining, level.selection);
  }, [level]);

  // Only the playing phase counts toward the solving time.
  useEffect(() => {
    if (game.phase !== 'playing') return;
    startedAt.current = performance.now();
    const interval = window.setInterval(() => {
      if (startedAt.current !== null) setLiveTime((performance.now() - startedAt.current) / 1000);
    }, 100);
    return () => { window.clearInterval(interval); };
  }, [game.phase]);

  useEffect(() => {
    if (game.phase !== 'rolling') return;
    const [min, max] = game.rollFrom;
    const interval = window.setInterval(() => setRolling(min + Math.floor(Math.random() * (max - min + 1))), 60);
    const timeout = window.setTimeout(() => setGame(current => ({ ...current, phase: 'playing' })), ROLL_MS);
    return () => { window.clearInterval(interval); window.clearTimeout(timeout); };
  }, [game.phase, game.rollFrom]);

  // A wrong answer keeps the same target; the selection clears for another try.
  useEffect(() => {
    if (game.phase !== 'wrong') return;
    const timeout = window.setTimeout(() => setGame(current => ({ ...current, phase: 'playing', selected: [] })), WRONG_MS);
    return () => window.clearTimeout(timeout);
  }, [game.phase]);

  useEffect(() => {
    if (game.phase !== 'correct') return;
    const timeout = window.setTimeout(() => {
      if (game.round >= level.rounds.length) {
        setGame(current => ({ ...current, phase: 'complete', selected: [] }));
        return;
      }
      const choice = nextTarget(game.round + 1, game.used);
      setGame(current => ({ ...current, round: current.round + 1, selected: [],
        target: choice?.target ?? 0, rollFrom: choice?.rollFrom ?? [0, 0],
        phase: choice ? 'rolling' : 'unavailable' }));
    }, CORRECT_MS);
    return () => window.clearTimeout(timeout);
  }, [game.phase, game.round, game.used, level.rounds.length, nextTarget]);

  const start = () => {
    if (game.phase !== 'idle') return;
    const choice = nextTarget(1, []);
    setRolling(choice?.rollFrom[0] ?? 0);
    setGame(current => ({ ...current, target: choice?.target ?? 0, rollFrom: choice?.rollFrom ?? [0, 0],
      phase: choice ? 'rolling' : 'unavailable' }));
  };

  const toggle = (index: number) => {
    if (game.phase !== 'playing' || game.used.includes(index)) return;
    setGame(current => ({ ...current, selected: current.selected.includes(index)
      ? current.selected.filter(value => value !== index)
      : current.selected.length < maxSelect ? [...current.selected, index] : current.selected }));
  };

  const canSubmit = game.phase === 'playing' && acceptsCount(level.selection, game.selected.length);

  const submit = () => {
    if (!canSubmit || startedAt.current === null) return;
    const time = (performance.now() - startedAt.current) / 1000;
    startedAt.current = null;
    const values = game.selected.map(index => level.numbers[index]);
    const sum = values.reduce((total, value) => total + value, 0);
    const correct = sum === game.target;
    setLiveTime(0);
    setGame(current => ({ ...current, phase: correct ? 'correct' : 'wrong', lastSum: sum,
      totalTime: current.totalTime + time,
      used: correct ? [...current.used, ...current.selected] : current.used,
      attempts: [...current.attempts, { round: current.round, target: current.target, values, sum, correct, time }] }));
  };

  const restart = () => {
    startedAt.current = null;
    setLiveTime(0);
    setGame(initialState());
  };

  return { game, liveTime, rolling, canSubmit, maxSelect, start, toggle, submit, restart };
}
