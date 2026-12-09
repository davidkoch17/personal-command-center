"""Read/write ``focus.json`` (the focus statements shown on top of /today).

File shape::

    {"updated": "YYYY-MM-DD",
     "focus": [{"id", "title", "statement", "link_label", "link"}]}

``link`` is a file name relative to the life-plan folder (the file's own
folder). Writes follow the vault rules: read fresh, back up to
``focus.backup.json``, set ``updated``, write atomically (temp + replace).
Unknown keys (file and item level) are kept.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import threading
from datetime import date
from pathlib import Path
from typing import Any

from core.config import FOCUS_FILE, VAULT_PATH, get_logger

logger = get_logger(__name__)

MAX_ITEMS = 3
_LOCK = threading.Lock()
_ITEM_FIELDS = ("id", "title", "statement", "link_label", "link")


class FocusError(ValueError):
    """Invalid focus list (shown to the user as a 400)."""


def _path() -> Path:
    return Path(FOCUS_FILE)


def _backup_path(path: Path) -> Path:
    return path.with_name(path.stem + ".backup.json")


def _read_doc(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"updated": None, "focus": []}
    with path.open("r", encoding="utf-8-sig") as fh:
        doc = json.load(fh)
    if not isinstance(doc, dict):
        raise FocusError(f"{path.name} does not contain a JSON object")
    if not isinstance(doc.get("focus"), list):
        doc["focus"] = []
    return doc


def link_files() -> list[str]:
    """Files in the life-plan folder a focus item can link to (no hidden/backup/!old)."""
    folder = _path().parent
    if not folder.is_dir():
        return []
    out = []
    for p in sorted(folder.iterdir()):
        if not p.is_file() or p.name.startswith((".", "~")) or p.name.startswith("focus"):
            continue
        out.append(p.name)
    return out


def _vault_rel(link: str) -> str | None:
    """Vault-relative path of a link (for ``POST /api/system/open``)."""
    if not link:
        return None
    target = _path().parent / link
    try:
        return target.relative_to(VAULT_PATH).as_posix()
    except ValueError:
        return str(target)


def load() -> dict[str, Any]:
    """The file plus derived fields (never stored): ``open_path`` per item, ``files``."""
    doc = _read_doc(_path())
    items = []
    for raw in doc["focus"]:
        if not isinstance(raw, dict):
            continue
        item = dict(raw)
        item["open_path"] = _vault_rel(str(item.get("link") or ""))
        items.append(item)
    return {"updated": doc.get("updated"), "focus": items, "files": link_files(), "max_items": MAX_ITEMS}


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s or "focus"


def _clean_items(items: list[dict[str, Any]], old: list[Any]) -> list[dict[str, Any]]:
    if len(items) > MAX_ITEMS:
        raise FocusError(f"At most {MAX_ITEMS} focus items")
    old_by_id = {o.get("id"): o for o in old if isinstance(o, dict)}
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw in items:
        statement = str(raw.get("statement") or "").strip()
        title = str(raw.get("title") or "").strip()
        if not statement:
            raise FocusError("Every focus item needs a statement")
        link = str(raw.get("link") or "").strip()
        if link and ("/" in link or "\\" in link or ".." in link):
            raise FocusError("link must be a file name inside the life-plan folder")
        item_id = str(raw.get("id") or "").strip() or _slug(title or statement[:20])
        base, n = item_id, 2
        while item_id in seen:
            item_id, n = f"{base}-{n}", n + 1
        seen.add(item_id)
        # Keep unknown keys from the stored item with the same id.
        item = {k: v for k, v in old_by_id.get(item_id, {}).items() if k not in _ITEM_FIELDS}
        item.update({
            "id": item_id,
            "title": title,
            "statement": statement,
            "link_label": str(raw.get("link_label") or "").strip(),
            "link": link,
        })
        out.append(item)
    return out


def save(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Replace the focus list (read fresh → .backup → updated → atomic write)."""
    path = _path()
    with _LOCK:
        doc = _read_doc(path)
        doc["focus"] = _clean_items(items, doc["focus"])
        doc["updated"] = date.today().isoformat()
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists():
            shutil.copy2(path, _backup_path(path))
        text = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
        fd, tmp = tempfile.mkstemp(prefix=".focus-", suffix=".tmp", dir=path.parent)
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
                fh.write(text)
            os.replace(tmp, path)
        except Exception:
            Path(tmp).unlink(missing_ok=True)
            raise
    logger.info("focus.json saved (%d items)", len(doc["focus"]))
    return load()
