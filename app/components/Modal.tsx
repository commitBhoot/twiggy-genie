import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./icons.tsx";

/** Closing goes through the native dialog, which gives focus back to whatever opened it. */
export const closeModal = (inside: Element) => inside.closest("dialog")?.close();

/** Gives the keyboard a place again when the button that was pressed is gone after one of the next paints; a slow device needs more than one. */
export const refocus = (selector: string, tries = 12) => requestAnimationFrame(() => {
  if (document.activeElement === document.body) document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  else if (tries) refocus(selector, tries - 1);
});

/** Brings a panel in from `from`. Not a CSS animation, because those stop when Windows has its animations off; this one is short and only a press starts it. */
export const enter = (element: Element, from: Keyframe, more: KeyframeAnimationOptions = {}) => element.animate([from, {}], { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards", ...more });

export function Modal({ title, name, onClose, children }: { title: string; name?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (dialog.open) return;
    dialog.showModal();
    enter(dialog, { opacity: 0, transform: "translateY(28px) scale(0.96)" });
    enter(dialog, { opacity: 0 }, { pseudoElement: "::backdrop" });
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
