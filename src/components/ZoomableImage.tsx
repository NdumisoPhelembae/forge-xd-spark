import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus, X } from "lucide-react";

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const STEP = 1.5;

/**
 * An image people can click to open full screen and zoom: scroll, pinch the
 * buttons or double click to zoom, drag to move around, Esc or click outside to
 * close. Built from the viewer on Ndumiso's portfolio (9 December 2026).
 */
export function ZoomableImage({
  src,
  alt,
  width,
  height,
  className = "",
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open full size: ${alt}`}
        className="block w-full cursor-zoom-in"
      >
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          className={`${className} transition-opacity duration-200 hover:opacity-85`}
        />
      </button>
      {open && (
        <ImageViewer
          src={src}
          alt={alt}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

function ImageViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const zoomRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const [zoom, setZoom] = useState(1);

  /** Keep the image from being dragged past its own edges. */
  const clamp = useCallback(() => {
    const overlay = overlayRef.current;
    const img = contentRef.current?.firstElementChild as HTMLElement | null;
    if (!overlay || !img) return;
    const z = zoomRef.current;
    const maxX = Math.max(0, (img.offsetWidth * z - overlay.clientWidth) / 2);
    const maxY = Math.max(0, (img.offsetHeight * z - overlay.clientHeight) / 2);
    offsetRef.current = {
      x: Math.min(maxX, Math.max(-maxX, offsetRef.current.x)),
      y: Math.min(maxY, Math.max(-maxY, offsetRef.current.y)),
    };
  }, []);

  const apply = useCallback(() => {
    const el = contentRef.current;
    if (el) {
      const { x, y } = offsetRef.current;
      el.style.transform = `translate(${x}px, ${y}px) scale(${zoomRef.current})`;
    }
    setZoom(zoomRef.current);
  }, []);

  /** Zoom to `next`, keeping the point under (clientX, clientY) where it is. */
  const zoomTo = useCallback(
    (next: number, clientX?: number, clientY?: number) => {
      const overlay = overlayRef.current;
      if (!overlay) return;
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      if (z <= MIN_ZOOM + 0.001) {
        zoomRef.current = MIN_ZOOM;
        offsetRef.current = { x: 0, y: 0 };
      } else {
        const rect = overlay.getBoundingClientRect();
        const px = (clientX ?? rect.left + rect.width / 2) - (rect.left + rect.width / 2);
        const py = (clientY ?? rect.top + rect.height / 2) - (rect.top + rect.height / 2);
        const k = z / zoomRef.current;
        offsetRef.current = {
          x: px - (px - offsetRef.current.x) * k,
          y: py - (py - offsetRef.current.y) * k,
        };
        zoomRef.current = z;
        clamp();
      }
      apply();
    },
    [apply, clamp],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "+" || e.key === "=") zoomTo(zoomRef.current * STEP);
      if (e.key === "-") zoomTo(zoomRef.current / STEP);
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose, zoomTo]);

  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      zoomTo(zoomRef.current * Math.exp(-dy * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomTo]);

  const onPointerDown = (e: React.PointerEvent) => {
    movedRef.current = false;
    if (zoomRef.current <= MIN_ZOOM || (e.target as HTMLElement).closest("button")) return;
    dragRef.current = { x: e.clientX - offsetRef.current.x, y: e.clientY - offsetRef.current.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const x = e.clientX - drag.x;
    const y = e.clientY - drag.y;
    if (Math.abs(x - offsetRef.current.x) > 2 || Math.abs(y - offsetRef.current.y) > 2) {
      movedRef.current = true;
    }
    offsetRef.current = { x, y };
    clamp();
    apply();
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  };

  const controlClass =
    "flex h-11 w-11 items-center justify-center border border-primary-foreground/30 bg-brand-ink/80 text-primary-foreground transition-colors hover:border-brand-orange disabled:opacity-40";

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={(e) => {
        if (movedRef.current) {
          movedRef.current = false;
          return;
        }
        if (e.target === e.currentTarget) onClose();
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        zoomTo(zoomRef.current > MIN_ZOOM ? MIN_ZOOM : 2.5, e.clientX, e.clientY);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      className={`fixed inset-0 z-[100] flex touch-none items-center justify-center overflow-hidden bg-black/90 ${
        zoom > MIN_ZOOM ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-out"
      }`}
    >
      <div
        ref={contentRef}
        className="flex items-center justify-center"
        style={{ willChange: "transform" }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="max-h-[86vh] max-w-[92vw] select-none bg-white object-contain"
        />
      </div>

      <div className="absolute right-4 top-4 flex gap-2">
        <button
          type="button"
          onClick={() => zoomTo(zoomRef.current / STEP)}
          disabled={zoom <= MIN_ZOOM}
          aria-label="Zoom out"
          className={controlClass}
        >
          <Minus size={18} aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => zoomTo(zoomRef.current * STEP)}
          disabled={zoom >= MAX_ZOOM}
          aria-label="Zoom in"
          className={controlClass}
        >
          <Plus size={18} aria-hidden />
        </button>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className={controlClass}
        >
          <X size={18} aria-hidden />
        </button>
      </div>

      <p className="type-small pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap bg-black/80 px-3 py-1.5 text-primary-foreground/70">
        Scroll or use + and − to zoom. Drag to move. Esc to close.
      </p>
    </div>
  );
}
