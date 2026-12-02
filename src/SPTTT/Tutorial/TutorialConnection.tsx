import { useId, useLayoutEffect, useState, type RefObject } from "react";
import { arrowPath, type Rect } from "./pointerGeometry";
import styles from "./tutorial.module.css";

export interface PointerLink { from: string; to: string; kind?: "hint" | "sending" }
interface Drawing { width: number; height: number; stroke: number; paths: Array<{ d: string; kind?: PointerLink["kind"] }> }

/** Match the SVG viewBox to the scene, keeping arrowheads round at every aspect ratio. */
export default function TutorialConnection({ scene, links, revision }: {
  scene: RefObject<HTMLDivElement | null>; links: PointerLink[]; revision: number;
}) {
  const id = useId().replace(/:/g, "");
  const [drawing, setDrawing] = useState<Drawing>({ width: 1, height: 1, stroke: 1, paths: [] });
  const key = JSON.stringify(links);
  useLayoutEffect(() => {
    const host = scene.current;
    if (!host) return;
    const connections = JSON.parse(key) as PointerLink[];
    let frame: number | undefined;
    let last = "";
    const measure = () => {
      frame = undefined;
      const bounds = host.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const board = host.querySelector('[data-target="bigboard"]')?.getBoundingClientRect();
      const stroke = (board?.width ?? Math.min(bounds.width, bounds.height)) * .005;
      const local = (r: DOMRect): Rect => ({ left: r.left - bounds.left, top: r.top - bounds.top, width: r.width, height: r.height });
      const paths: Drawing["paths"] = [];
      for (const link of connections) {
        const from = host.querySelector(link.from)?.getBoundingClientRect(), to = host.querySelector(link.to)?.getBoundingClientRect();
        if (!from || !to) continue;
        const d = arrowPath(local(from), local(to), stroke * 1.5);
        if (d) paths.push({ d, kind: link.kind });
      }
      const next = { width: bounds.width, height: bounds.height, stroke, paths };
      const serialized = JSON.stringify(next);
      if (serialized !== last) { last = serialized; setDrawing(next); }
      // Follow the normal game's pulse/hover transforms without changing its CSS.
      if (connections.length && document.visibilityState !== "hidden" && host.getAnimations?.({ subtree: true }).some(a => a.playState === "running")) frame = requestAnimationFrame(measure);
    };
    const refresh = () => { if (frame !== undefined) cancelAnimationFrame(frame); measure(); };
    refresh();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
    observer?.observe(host);
    connections.forEach(link => [link.from, link.to].forEach(selector => { const node = host.querySelector(selector); if (node) observer?.observe(node); }));
    window.addEventListener("resize", refresh);
    document.addEventListener("visibilitychange", refresh);
    host.addEventListener("animationstart", refresh);
    host.addEventListener("transitionrun", refresh);
    return () => {
      observer?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
      window.removeEventListener("resize", refresh);
      document.removeEventListener("visibilitychange", refresh);
      host.removeEventListener("animationstart", refresh);
      host.removeEventListener("transitionrun", refresh);
    };
  }, [scene, key, revision]);
  return <svg className={styles.connection} viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden="true" data-tutorial-pointers>
    <defs><marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3.5" markerHeight="3.5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#92400e" /></marker></defs>
    {drawing.paths.map((path, index) => <g key={index} data-pointer-kind={path.kind ?? "instruction"}>
      <path d={path.d} fill="none" stroke="#fffbeb" strokeWidth={drawing.stroke * 1.8} strokeLinecap="round" strokeLinejoin="round" />
      <path d={path.d} fill="none" stroke="#92400e" strokeWidth={drawing.stroke} strokeLinecap="round" strokeLinejoin="round" markerEnd={`url(#${id})`} />
    </g>)}
  </svg>;
}
