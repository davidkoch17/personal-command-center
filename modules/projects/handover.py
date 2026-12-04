"""Cross-project handover log — parse and append to each project's ``_handover.md``.

Every project folder ``1 - Projects/<N> - <Name>/`` carries a ``_handover.md``:
a short header, a ``---`` line, then one ``##`` entry per message, newest on
top::

    ## 2026-11-28 – K&E Mobility → Personal Admin (payment due)

    free Markdown body

The Claude projects write these files (see ``99 - System/SOPs/
Cross_Project_Protocol.md``); the dashboard reads them and can add one entry
on top. Writes follow the vault rules: re-read the file, insert only, save a
``.bak`` first, replace atomically, keep the file's line endings.
"""
from __future__ import annotations

import logging
import os
import re
import shutil
import tempfile
import threading
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from modules.projects import overview

logger = logging.getLogger(__name__)

HANDOVER_NAME = "_handover.md"
_HEADING_RE = re.compile(r"^##\s+(?!#)(.*?)\s*$")
_DATE_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})\s*[–—-]?\s*(.*)$")
_ARROW_RE = re.compile(r"^(.*?)\s*(?:→|->)\s*(.*)$")
_TOPIC_RE = re.compile(r"^(.*?)\s*\(([^()]*)\)\s*$")
# Payee IBANs and similar never belong in a handover (see the protocol).
_IBAN_RE = re.compile(r"\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b")
_WRITE_LOCK = threading.Lock()


class HandoverError(Exception):
    """A handover entry could not be added (empty text, sensitive data, ...)."""


def handover_path(project_id: str) -> Path:
    """Path of the project's ``_handover.md`` (may not exist)."""
    return overview.system_file(overview.project_dir(project_id), HANDOVER_NAME)


def _parse_heading(heading: str) -> dict[str, Any]:
    """``2026-11-28 – A → B (topic)`` → date, from, to, topic (each may be None)."""
    out: dict[str, Any] = {"date": None, "from": None, "to": None, "topic": None}
    rest = heading
    m = _DATE_RE.match(rest)
    if m:
        try:
            out["date"] = date.fromisoformat(m.group(1)).isoformat()
        except ValueError:
            pass
        rest = m.group(2)
    t = _TOPIC_RE.match(rest)
    if t:
        rest, out["topic"] = t.group(1), t.group(2).strip() or None
    a = _ARROW_RE.match(rest)
    if a:
        out["from"], out["to"] = a.group(1).strip() or None, a.group(2).strip() or None
    elif rest.strip():
        out["from"] = rest.strip()
    return out


def parse_handover(text: str) -> dict[str, Any]:
    """Split the file into its header (intro text) and entries, newest first as written."""
    lines = text.splitlines()
    header: list[str] = []
    entries: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    for n, line in enumerate(lines):
        m = _HEADING_RE.match(line)
        if m and line.startswith("## "):
            current = {"heading": m.group(1), "line": n, "body_lines": [], **_parse_heading(m.group(1))}
            entries.append(current)
        elif current is None:
            if not line.startswith("# "):
                header.append(line)
        else:
            current["body_lines"].append(line)
    for i, e in enumerate(entries):
        body = e.pop("body_lines")
        while body and body[-1].strip() in ("", "---"):  # separators between entries
            body.pop()
        e["body"] = "\n".join(body).strip("\n")
        e["index"] = i
        e["key"] = f"{e['date'] or ''}|{e['heading']}"
    intro = "\n".join(x for x in header if x.strip() != "---").strip()
    return {"intro": intro, "entries": entries}


def read_handover(project_id: str, limit: int | None = None) -> dict[str, Any]:
    """Parsed ``_handover.md`` of one project (empty if the file is missing)."""
    path = handover_path(project_id)
    text = overview._read_text(path) if path.exists() else ""
    data = parse_handover(text)
    if limit is not None:
        data["entries"] = data["entries"][:limit]
    data.update({"exists": path.exists(), "path": str(path), "vault_path": overview._vault_rel(path)})
    return data


def latest(project_id: str) -> dict[str, Any] | None:
    """The newest entry's ``{date, key, heading}``, or None."""
    entries = read_handover(project_id, limit=1)["entries"]
    if not entries:
        return None
    e = entries[0]
    return {"date": e["date"], "key": e["key"], "heading": e["heading"]}


def inbox(to: str = "Personal Admin", days: int = 14, today: date | None = None) -> list[dict[str, Any]]:
    """Entries from every project whose heading is addressed ``→ <to>``, last ``days`` days."""
    ref = today or date.today()
    since = (ref - timedelta(days=days)).isoformat()
    want = to.strip().lower()
    found: list[dict[str, Any]] = []
    for pid, folder in overview._project_dirs():
        try:
            data = read_handover(pid)
        except Exception:  # one broken file must not hide the others
            logger.warning("could not read handover of %s", folder.name, exc_info=True)
            continue
        m = overview._FOLDER_RE.match(folder.name)
        for e in data["entries"]:
            if (e["to"] or "").lower() == want and e["date"] and e["date"] >= since:
                found.append({**e, "project_id": pid, "folder": folder.name,
                              "project_name": m.group(2) if m else folder.name})
    return sorted(found, key=lambda e: e["date"], reverse=True)


def _clean_name(value: str | None, field: str) -> str:
    text = " ".join((value or "").split()).replace("→", "-")
    if not text:
        raise HandoverError(f"{field} is empty")
    return text[:80]


def add_entry(
    project_id: str,
    text: str,
    to: str | None = None,
    sender: str = "David",
    topic: str | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Insert ``## <date> – <sender> → <to> (<topic>)`` + ``text`` above the newest entry.

    ``to`` defaults to this project's own name. The rest of the file is not
    touched; a missing file is created with the standard header.
    """
    body = (text or "").strip()
    if not body:
        raise HandoverError("note text is empty")
    if _IBAN_RE.search(body):
        raise HandoverError("looks like an IBAN — account numbers don't belong in a handover")
    ref = today or date.today()
    folder = overview.project_dir(project_id)
    m = overview._FOLDER_RE.match(folder.name)
    own = m.group(2) if m else folder.name
    heading = f"## {ref.isoformat()} – {_clean_name(sender, 'from')} → {_clean_name(to or own, 'to')}"
    if topic and topic.strip():
        heading += f" ({_clean_name(topic, 'topic')})"
    path = overview.system_file(folder, HANDOVER_NAME)

    with _WRITE_LOCK:
        if path.exists():
            current = overview._read_text(path)
        else:
            current = (
                f"# {own} – Handover log\n"
                f'Messages between the "{own}" Claude project and the other projects (Personal Admin is the hub). '
                "Newest entry on top. Heading: `## YYYY-MM-DD – From → To (topic)`.\n\n---\n"
            )
        nl = "\r\n" if "\r\n" in current else "\n"
        lines = current.splitlines(keepends=True)
        block = [f"{heading}{nl}", nl, *[f"{ln}{nl}" for ln in body.splitlines()], nl]
        first = next((i for i, ln in enumerate(lines) if ln.startswith("## ")), None)
        if first is None:
            if lines and not lines[-1].endswith(("\n", "\r")):
                lines[-1] += nl
            if lines and lines[-1].strip():
                lines.append(nl)
            lines.extend(block)
        else:
            lines[first:first] = block
        if path.exists():
            shutil.copy2(path, path.with_name(path.name + ".bak"))
        fd, tmp = tempfile.mkstemp(prefix=".handover-", suffix=".tmp", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
                fh.write("".join(lines))
            os.replace(tmp, path)
        except Exception:
            Path(tmp).unlink(missing_ok=True)
            raise
    logger.info("handover: added entry to %s", folder.name)
    return {"heading": heading[3:], **_parse_heading(heading[3:])}
