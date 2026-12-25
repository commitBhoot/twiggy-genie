import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./icons.tsx";

/** Closing goes through the native dialog, which gives focus back to whatever opened it. */
export const closeModal = (inside: Element) => inside.closest("dialog")?.close();

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="modal">
        <header>
          <h2 id={id}>{title}</h2>
          <button className="btn icon-only" aria-label="Close" onClick={(e) => closeModal(e.currentTarget)}><Icon name="close" /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
