import { useEffect, useRef, useState } from "react";
import { Spinner } from "./ui";

// Renders the real LaTeX-compiled PDF of the current library. `reloadKey` bumps
// whenever the library changes; we debounce, then fetch a fresh compile and show
// it in an iframe via an object URL (revoked on replace/unmount).
export default function PdfPreview({ reloadKey }: { reloadKey: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const resp = await fetch("/api/preview/pdf", { cache: "no-store" });
        if (!resp.ok) {
          let msg: string = `Preview failed (HTTP ${resp.status}).`;
          try {
            const data = await resp.json();
            const d = data?.detail ?? data;
            msg = d?.log_tail || d?.error || (typeof d === "string" ? d : msg);
          } catch {
            /* non-JSON error body */
          }
          if (!cancelled) {
            setError(msg);
            setUrl(null);
          }
          return;
        }
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objUrl);
          return;
        }
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = objUrl;
        setUrl(objUrl);
        setError(null);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Preview request failed.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 500); // debounce rapid successive saves

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reloadKey]);

  // Revoke the last object URL on unmount.
  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const frameH = "h-[calc(100vh-6.5rem)]";

  return (
    <div className="relative">
      {loading && (
        <div className="absolute right-3 top-3 z-10 rounded-[var(--radius)] border border-line bg-panel/95 px-2.5 py-1.5 shadow-sm">
          <Spinner label="Rendering…" />
        </div>
      )}

      {error ? (
        <div className={`card overflow-auto border-accent/40 bg-accent-wash p-3 ${frameH}`}>
          <div className="label mb-1 !text-accent-deep">LaTeX compile error</div>
          <pre className="whitespace-pre-wrap font-mono text-xs text-accent-deep">{error}</pre>
        </div>
      ) : url ? (
        <iframe
          title="resume pdf preview"
          src={`${url}#toolbar=0&navpanes=0&view=FitH`}
          className={`w-full rounded-[var(--radius)] bg-white ring-1 ring-line ${frameH}`}
        />
      ) : (
        <div className={`card flex items-center justify-center text-sm text-ink-faint ${frameH}`}>
          {loading ? "Compiling preview…" : "No preview yet."}
        </div>
      )}
    </div>
  );
}
