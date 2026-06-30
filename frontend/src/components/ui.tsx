import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

// ─── BUTTON ────────────────────────────────────────────────────────────────
type Variant = "primary" | "ghost" | "outline" | "danger";
export function Button({
  variant = "outline",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-[var(--radius)] px-4 py-2 text-sm font-medium transition-all duration-150 focus-ring disabled:opacity-40 disabled:cursor-not-allowed active:translate-y-px";
  const variants: Record<Variant, string> = {
    primary:
      "bg-ink text-paper hover:bg-accent hover:text-white shadow-[2px_2px_0_var(--color-line-strong)] hover:shadow-[3px_3px_0_var(--color-accent-deep)]",
    danger: "bg-accent text-white hover:bg-accent-deep",
    outline: "border border-line-strong bg-panel text-ink hover:border-ink hover:bg-paper-deep",
    ghost: "text-ink-soft hover:text-ink hover:bg-paper-deep",
  };
  return (
    <button type="button" className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

// ─── LABEL + FIELDS ──────────────────────────────────────────────────────────
export function Label({ children }: { children: ReactNode }) {
  return <span className="label block mb-1.5">{children}</span>;
}

const fieldClass =
  "w-full rounded-[var(--radius)] border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus-ring transition-colors hover:border-line-strong";

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${fieldClass} ${props.className ?? ""}`} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${fieldClass} resize-y leading-relaxed ${props.className ?? ""}`} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <Label>{label}</Label>
      {children}
    </label>
  );
}

// ─── TAG / CHIP ───────────────────────────────────────────────────────────────
export function Tag({
  children,
  tone = "neutral",
  onRemove,
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "pine";
  onRemove?: () => void;
}) {
  const tones = {
    neutral: "bg-paper-deep text-ink-soft border-line",
    accent: "bg-accent-wash text-accent-deep border-accent/30",
    pine: "bg-pine-wash text-pine border-pine/20",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs ${tones[tone]}`}
    >
      {children}
      {onRemove && (
        <button onClick={onRemove} className="hover:text-accent leading-none" aria-label="remove">
          ×
        </button>
      )}
    </span>
  );
}

// ─── MODAL ────────────────────────────────────────────────────────────────────
export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  // Portal to <body> so the overlay's `fixed` positioning is relative to the
  // viewport — not to a transformed ancestor. (The `.rise` animation uses
  // `both` fill-mode, leaving a lingering transform that would otherwise become
  // the containing block and shrink the overlay to the panel's box.)
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={`card flex max-h-[90vh] w-full ${wide ? "max-w-3xl" : "max-w-xl"} flex-col shadow-[6px_6px_0_var(--color-line-strong)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between hairline px-5 py-3.5">
          <h3 className="font-display text-lg">{title}</h3>
          <button onClick={onClose} className="text-ink-faint hover:text-accent text-xl leading-none">
            ×
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ─── CONFIRM DIALOG ─────────────────────────────────────────────────────────
// In-app confirmation (replaces window.confirm, which is unreliable inside the
// desktop webview). useConfirm() returns an async fn resolving to true/false.
type ConfirmOpts = {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

const ConfirmCtx = createContext<(opts: ConfirmOpts) => Promise<boolean>>(
  async () => false,
);

export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    opts: ConfirmOpts;
    resolve: (v: boolean) => void;
  } | null>(null);

  const confirm = useCallback(
    (opts: ConfirmOpts) =>
      new Promise<boolean>((resolve) => setState({ opts, resolve })),
    [],
  );

  const settle = (value: boolean) => {
    state?.resolve(value);
    setState(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => settle(false)}
        title={state?.opts.title ?? "Please confirm"}
      >
        {state && (
          <div className="flex flex-col gap-5">
            <p className="whitespace-pre-line text-ink-soft">{state.opts.message}</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => settle(false)}>
                {state.opts.cancelLabel ?? "Cancel"}
              </Button>
              <Button
                variant={state.opts.danger ? "danger" : "primary"}
                onClick={() => settle(true)}
              >
                {state.opts.confirmLabel ?? "Confirm"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </ConfirmCtx.Provider>
  );
}

// ─── SPINNER ──────────────────────────────────────────────────────────────────
export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-ink-soft">
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
      {label && <span className="text-sm">{label}</span>}
    </span>
  );
}

// ─── EMPTY STATE ────────────────────────────────────────────────────────────
export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="card flex flex-col items-center gap-1 px-6 py-12 text-center">
      <p className="font-display text-lg text-ink-soft">{title}</p>
      {hint && <p className="text-sm text-ink-faint">{hint}</p>}
    </div>
  );
}

// ─── TOAST ────────────────────────────────────────────────────────────────────
type Toast = { id: number; msg: string; tone: "ok" | "err" };
const ToastCtx = createContext<(msg: string, tone?: "ok" | "err") => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rise card px-4 py-3 text-sm shadow-[4px_4px_0_var(--color-line-strong)] ${
              t.tone === "err" ? "border-accent text-accent-deep" : "border-pine text-pine"
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
