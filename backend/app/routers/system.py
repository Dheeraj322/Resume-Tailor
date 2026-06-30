"""Local-machine helpers (the backend runs on the user's own computer).

A browser can't hand back an absolute filesystem path from a file input, so for
folder selection we shell out to the OS's native "choose folder" dialog. This is
intentionally local-only — it pops a window on whatever machine runs the backend.
Supports macOS (osascript), Windows (PowerShell), and Linux (zenity/kdialog).
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/system", tags=["system"])

_PROMPT = "Select the upload folder"


def open_path(path: str) -> None:
    """Open a file or folder with the OS default handler (on this machine).

    Like the folder picker below, this is intentionally local-only — it acts on
    whatever machine runs the backend (the user's own computer in the desktop
    app)."""
    if sys.platform == "darwin":
        subprocess.run(["open", path], check=True, capture_output=True, timeout=30)
    elif sys.platform == "win32":
        os.startfile(path)  # type: ignore[attr-defined]  # noqa: S606
    else:
        subprocess.run(["xdg-open", path], check=True, capture_output=True, timeout=30)


def _run(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=300)


def _pick_macos() -> str | None:
    """Open the macOS folder picker; return POSIX path, or None if cancelled."""
    script = (
        'try\n'
        f'  set f to choose folder with prompt "{_PROMPT}"\n'
        '  return POSIX path of f\n'
        'on error number -128\n'         # user pressed Cancel
        '  return ""\n'
        'end try'
    )
    out = _run(["osascript", "-e", script])
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip() or "folder picker failed")
    return out.stdout.strip() or None


def _pick_windows() -> str | None:
    """Open the Windows folder picker; return path, or None if cancelled."""
    # FolderBrowserDialog requires a single-threaded apartment (-STA).
    script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "$d = New-Object System.Windows.Forms.FolderBrowserDialog;"
        f'$d.Description = "{_PROMPT}";'
        "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK)"
        " { [Console]::Out.Write($d.SelectedPath) }"
    )
    exe = shutil.which("powershell") or shutil.which("pwsh")
    if not exe:
        raise RuntimeError("PowerShell not found")
    out = _run([exe, "-NoProfile", "-STA", "-Command", script])
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip() or "folder picker failed")
    return out.stdout.strip() or None


def _pick_linux() -> str | None:
    """Open a Linux folder picker via zenity or kdialog; None if cancelled."""
    if shutil.which("zenity"):
        out = _run(["zenity", "--file-selection", "--directory", f"--title={_PROMPT}"])
        # zenity: exit 0 = picked, 1 = cancelled, others = error.
        if out.returncode == 0:
            return out.stdout.strip() or None
        if out.returncode == 1:
            return None
        raise RuntimeError(out.stderr.strip() or "folder picker failed")
    if shutil.which("kdialog"):
        out = _run(["kdialog", "--getexistingdirectory", ".", "--title", _PROMPT])
        if out.returncode == 0:
            return out.stdout.strip() or None
        if out.returncode == 1:
            return None
        raise RuntimeError(out.stderr.strip() or "folder picker failed")
    raise RuntimeError("No folder picker found — install 'zenity' or 'kdialog'")


_PICKERS = {"darwin": _pick_macos, "win32": _pick_windows, "linux": _pick_linux}


@router.post("/pick-folder")
def pick_folder():
    """Pop a native folder picker and return the chosen absolute path.

    Returns ``{"path": "..."}`` on selection, ``{"path": null}`` if cancelled.
    """
    picker = _PICKERS.get(sys.platform)
    if picker is None:
        raise HTTPException(
            501,
            f"Native folder picker isn't available on this platform ({sys.platform}); "
            "type the path instead.",
        )
    try:
        return {"path": picker()}
    except (subprocess.TimeoutExpired, RuntimeError, OSError) as e:
        raise HTTPException(500, f"Could not open folder picker: {e}")
