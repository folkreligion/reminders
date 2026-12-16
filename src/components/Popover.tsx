"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A menu or picker that opens next to its button but always stays inside the
 * window: it moves left or right to fit, opens upward when there's more room
 * above, and scrolls when it's taller than the space. Drawn on top of
 * everything, so a dialog's edges can't cut it off.
 */
export function Popover({
  anchor,
  onClose,
  width,
  align = "start",
  className = "",
  children,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  /** Pixels; never wider than the window. */
  width: number;
  /** Line up with the button's left ("start") or right ("end") edge, when it fits. */
  align?: "start" | "end";
  className?: string;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const m = 8;
      const w = Math.min(width, vw - m * 2);
      const want = align === "end" ? r.right - w : r.left;
      const left = Math.max(m, Math.min(want, vw - w - m));
      const below = vh - r.bottom - m;
      const above = r.top - m;
      const h = box.current?.scrollHeight ?? 320;
      if (below >= Math.min(h, 240) || below >= above) setPos({ left, top: r.bottom + 4, maxHeight: below - 4, width: w });
      else setPos({ left, bottom: vh - r.top + 4, maxHeight: above - 4, width: w });
    };
    place();
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [anchor, width, align]);
  return createPortal(
    <>
      <span className="fixed inset-0 z-[70]" onClick={onClose} />
      <div
        ref={box}
        className={`fixed z-[71] overflow-y-auto rounded-2xl bg-white shadow-xl ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10 ${className}`}
        style={pos ? { left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight, width: pos.width } : { visibility: "hidden", left: 0, top: 0, width }}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
