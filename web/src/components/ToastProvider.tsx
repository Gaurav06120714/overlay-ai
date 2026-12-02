"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

/**
 * Global toast system (#14 error / #15 success feedback).
 *
 * `useToast()` returns `{ success, error, info, show }`. Toasts stack, auto-dismiss,
 * and are colour-coded by variant. Announced to screen readers (role="status" for
 * info/success, role="alert" for errors) and honour prefers-reduced-motion.
 *
 * A module-level bridge (`emitToast`) lets non-React code — notably the `apiFetch`
 * wrapper — surface a toast without a hook, so a dropped network request shows a
 * single global "network error" message no matter which page fired it.
 */

export type ToastVariant = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  duration: number;
}

interface ToastApi {
  show: (message: string, variant?: ToastVariant, duration?: number) => void;
  success: (message: string, duration?: number) => void;
  error: (message: string, duration?: number) => void;
  info: (message: string, duration?: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

// Non-React bridge: apiFetch (and any plain module) can call emitToast().
// Wired to the live provider on mount; a no-op before the app has rendered.
let bridge: ((message: string, variant: ToastVariant, duration?: number) => void) | null = null;
export function emitToast(message: string, variant: ToastVariant = "info", duration?: number): void {
  bridge?.(message, variant, duration);
}

let nextId = 1;

// Dedicated semantic colours: the design's --success/--danger both map to the
// brand orange, which would make success and error toasts indistinguishable.
// Distinct green/red here is an accessibility requirement (never rely on the
// same colour to signal opposite outcomes); info stays on the neutral ink.
const VARIANT_STYLES: Record<ToastVariant, { bg: string; fg: string; icon: string }> = {
  success: { bg: "#15803d", fg: "#fff", icon: "✓" },
  error: { bg: "#dc2626", fg: "#fff", icon: "!" },
  info: { bg: "var(--ink, #1a1a1a)", fg: "#fff", icon: "i" },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const show = useCallback<ToastApi["show"]>((message, variant = "info", duration) => {
    if (!message) return;
    const ms = duration ?? (variant === "error" ? 6000 : 3500);
    const id = nextId++;
    setToasts((prev) => [...prev.slice(-3), { id, message, variant, duration: ms }]);
    timers.current.set(
      id,
      setTimeout(() => dismiss(id), ms),
    );
  }, [dismiss]);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (m, d) => show(m, "success", d),
      error: (m, d) => show(m, "error", d),
      info: (m, d) => show(m, "info", d),
    }),
    [show],
  );

  // Wire the non-React bridge and a global network-error listener.
  useEffect(() => {
    bridge = (message, variant, duration) => show(message, variant, duration);
    const onNetErr = () => show("Network error — please check your connection and try again.", "error");
    window.addEventListener("cv:network-error", onNetErr);
    return () => {
      bridge = null;
      window.removeEventListener("cv:network-error", onNetErr);
      timers.current.forEach((t) => clearTimeout(t));
      timers.current.clear();
    };
  }, [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        style={{
          position: "fixed",
          bottom: 24,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 1100,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          alignItems: "center",
          width: "max-content",
          maxWidth: "92vw",
          pointerEvents: "none",
        }}
      >
        {toasts.map((t) => {
          const s = VARIANT_STYLES[t.variant];
          return (
            <div
              key={t.id}
              role={t.variant === "error" ? "alert" : "status"}
              onClick={() => dismiss(t.id)}
              className="cv-toast"
              style={{
                background: s.bg,
                color: s.fg,
                padding: "12px 16px",
                borderRadius: 12,
                fontSize: 14,
                fontWeight: 600,
                boxShadow: "0 8px 30px rgba(0,0,0,.28)",
                maxWidth: "92vw",
                display: "flex",
                alignItems: "center",
                gap: 10,
                cursor: "pointer",
                pointerEvents: "auto",
                overflowWrap: "anywhere",
              }}
            >
              <span
                aria-hidden
                style={{
                  flex: "none",
                  width: 20,
                  height: 20,
                  borderRadius: "50%",
                  background: "rgba(255,255,255,.22)",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {s.icon}
              </span>
              <span>{t.message}</span>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within <ToastProvider>");
  }
  return ctx;
}
