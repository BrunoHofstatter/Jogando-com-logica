import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "../styles/Menu.module.css";

export default function MenuDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>("button, input")?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className={styles.modalOverlay} onClick={onClose}><section ref={dialog} className={styles.levelInfoModal} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
    if (event.key === "Tab") {
      const controls = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]');
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }}><button className={styles.closeButton} aria-label="Fechar" onClick={onClose}>×</button><h2 id={titleId}>{title}</h2>{children}</section></div>;
}
