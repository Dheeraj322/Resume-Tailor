// Open / download a compiled PDF, working in BOTH contexts:
//  • Browser (dev / self-hosted): open a new tab / trigger a blob download.
//  • Desktop app (Tauri webview): the webview can't open tabs or download, so
//    ask the backend to open it in the OS viewer / save it to Downloads.
//
// The mode is detected once via /api/health (cached for the session).
import { api } from "./client";

let _desktop: boolean | null = null;

async function isDesktop(): Promise<boolean> {
  if (_desktop === null) {
    try {
      _desktop = (await api.health()).desktop === true;
    } catch {
      _desktop = false;
    }
  }
  return _desktop;
}

/** Open the application's PDF for viewing. */
export async function openPdf(appId: number): Promise<void> {
  if (await isDesktop()) {
    await api.openApplicationPdf(appId); // opens in the OS default PDF viewer
    return;
  }
  window.open(api.pdfUrl(appId), "_blank", "noreferrer");
}

/**
 * Save the application's PDF.
 * Desktop: copies into ~/Downloads and returns the saved path. If a file with
 *   the same name already exists, asks the user before overwriting; returns
 *   null if they cancel.
 * Browser: triggers a normal file download and returns the filename.
 */
export async function downloadPdf(
  appId: number,
  filename: string,
  // Async confirmation for the "file already exists" case. Components pass an
  // in-app dialog (useConfirm); defaults to window.confirm for the browser.
  confirmOverwrite: (message: string) => Promise<boolean> = async (m) =>
    window.confirm(m),
): Promise<string | null> {
  if (await isDesktop()) {
    let res = await api.saveApplicationPdf(appId);
    if (res.exists && !res.saved) {
      const name = res.path.split(/[/\\]/).pop() || "This résumé";
      const keep = await confirmOverwrite(
        `“${name}” already exists in your Downloads folder.\n\nDo you still want to save it? This will replace the existing file.`,
      );
      if (!keep) return null;
      res = await api.saveApplicationPdf(appId, true);
    }
    return res.path;
  }
  const res = await fetch(api.pdfUrl(appId));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return filename;
}
