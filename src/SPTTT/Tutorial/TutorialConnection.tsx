import { useId, useLayoutEffect, useState, type RefObject } from "react";
import type { MoveIntent } from "../Logic/v2";
import styles from "./tutorial.module.css";

/** Connect actual cell/board rectangles, without assuming viewport geometry. */
export default function TutorialConnection({ scene, connection, revision }: {
  scene: RefObject<HTMLDivElement | null>; connection: MoveIntent | null; revision: number;
}) {
  const id = useId().replace(/:/g, "");
  const [line, setLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const boardIndex = connection?.boardIndex, cellIndex = connection?.cellIndex;
  useLayoutEffect(() => {
    const host = scene.current;
    if (!host || boardIndex === undefined || cellIndex === undefined) { setLine(null); return; }
    const measure = () => {
      const bounds = host.getBoundingClientRect();
      const from = host.querySelector(`[data-cell="${boardIndex}-${cellIndex}"]`)?.getBoundingClientRect();
      const to = host.querySelector(`[data-target="smallboard-${cellIndex}"]`)?.getBoundingClientRect();
      if (!bounds.width || !bounds.height || !from || !to) return;
      const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
      const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
      const dx = tx - sx, dy = ty - sy, length = Math.hypot(dx, dy);
      const inset = length ? Math.min(dx ? to.width * length / (2 * Math.abs(dx)) : Infinity, dy ? to.height * length / (2 * Math.abs(dy)) : Infinity) : 0;
      const scale = length ? Math.max(0, (length - inset) / length) : 0;
      setLine({ x1: (sx - bounds.left) / bounds.width * 100, y1: (sy - bounds.top) / bounds.height * 100,
        x2: (sx + dx * scale - bounds.left) / bounds.width * 100, y2: (sy + dy * scale - bounds.top) / bounds.height * 100 });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(host);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [scene, boardIndex, cellIndex, revision]);
  return <svg className={styles.connection} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#92400e" /></marker></defs>
    {line && <line {...line} stroke="#92400e" strokeWidth=".6" markerEnd={`url(#${id})`} />}
  </svg>;
}
