import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./icons.tsx";

/** Closing goes through the native dialog, which gives focus back to whatever opened it. */
export const closeModal = (inside: Element) => inside.closest("dialog")?.close();

/** Gives the keyboard a place again when the button that was pressed is gone after the next paint. */
export const refocus = (selector: string) => requestAnimationFrame(() => { if (document.activeElement === document.body) document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }); });

export function Modal({ title, name, onClose, children }: { title: string; name?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="modal">
        <header>
          <h2 id={id} className={name ? "name" : undefined}>{title}</h2>
          <button className="btn icon-only" aria-label="Close" onClick={(e) => closeModal(e.currentTarget)}><Icon name="close" /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
