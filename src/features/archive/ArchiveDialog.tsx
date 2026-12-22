import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function ArchiveDialog({
  title,
  close,
  children,
  cinematic = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  cinematic?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    // A scrollable long title can otherwise become the first focus target.
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={cinematic ? "cinematic-detail" : undefined}
      onCancel={close}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const { left, right, top, bottom } =
          e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < left ||
          e.clientX > right ||
          e.clientY < top ||
          e.clientY > bottom
        )
          close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button ref={closeButton} aria-label="Close dialog" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
