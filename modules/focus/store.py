"""Read/write ``focus.json`` (the focus statements shown on top of /today).

File shape::

    {"updated": "YYYY-MM-DD",
     "focus": [{"id", "title", "statement", "link_label", "link",
                "links": [{"label", "to"}], "links_auto_group"}]}

``links[].to`` is a dashboard route (starts with ``/``) or a file name in the
life-plan folder (the file's own folder). ``links_auto_group`` appends one link
per project whose ``_overview.md`` has that ``group`` (the ideas folder left
out, it has its own ``/ideas`` link). The old single ``link`` / ``link_label``
(a life-plan file) is the fallback when ``links`` is missing. Writes follow the vault rules: read fresh, back up to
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

from core.config import FOCUS_FILE, IDEAS_PATH, PROJECT_GROUPS, VAULT_PATH, get_logger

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


def _resolve_link(label: str, to: str) -> dict[str, Any]:
    """One displayed link: ``kind`` route (navigate in-app) or file (open in the OS)."""
    if to.startswith("/"):
        return {"label": label or to, "to": to, "kind": "route", "open_path": None}
    return {"label": label or to, "to": to, "kind": "file", "open_path": _vault_rel(to)}


def _auto_group_links(group: str, taken: set[str]) -> list[dict[str, Any]]:
    """One route link per project of ``group`` (not the ideas folder, not already linked)."""
    from modules.projects import overview  # local import: keeps this module light

    out = []
    try:
        projects = overview.projects_in_group(group)
    except Exception:  # a broken overview must not take down the header
        logger.warning("could not list projects of group %r", group, exc_info=True)
        return out
    for p in projects:
        to = f"/projects/{p['id']}"
        if p["folder"] == IDEAS_PATH.name or to in taken:
            continue
        taken.add(to)
        out.append({**_resolve_link(p["name"], to), "auto": True})
    return out


def resolved_links(item: dict[str, Any]) -> list[dict[str, Any]]:
    """Links shown under a focus statement: ``links`` (or the legacy ``link``),
    then the projects of ``links_auto_group``."""
    out: list[dict[str, Any]] = []
    links = item.get("links")
    if isinstance(links, list):
        for raw in links:
            if not isinstance(raw, dict):
                continue
            to = str(raw.get("to") or "").strip()
            if to:
                out.append(_resolve_link(str(raw.get("label") or "").strip(), to))
    elif item.get("link"):
        out.append(_resolve_link(str(item.get("link_label") or "").strip(), str(item["link"]).strip()))
    group = str(item.get("links_auto_group") or "").strip()
    if group:
        out.extend(_auto_group_links(group, {l["to"] for l in out}))
    return out


def load() -> dict[str, Any]:
    """The file plus derived fields (never stored): ``open_path`` and
    ``resolved_links`` per item, ``files``."""
    doc = _read_doc(_path())
    items = []
    for raw in doc["focus"]:
        if not isinstance(raw, dict):
            continue
        item = dict(raw)
        item["open_path"] = _vault_rel(str(item.get("link") or ""))
        item["resolved_links"] = resolved_links(item)
        items.append(item)
    return {
        "updated": doc.get("updated"),
        "focus": items,
        "files": link_files(),
        "groups": list(PROJECT_GROUPS),
        "max_items": MAX_ITEMS,
    }


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s or "focus"


def _clean_links(raw: Any) -> list[dict[str, Any]]:
    """``links`` from the editor: rows without a target are dropped; a target is a
    route (``/...``) or a plain file name in the life-plan folder."""
    if not isinstance(raw, list):
        raise FocusError("links must be a list")
    out = []
    for row in raw:
        if not isinstance(row, dict):
            continue
        to = str(row.get("to") or "").strip()
        label = str(row.get("label") or "").strip()
        if not to:
            continue
        if not to.startswith("/") and ("/" in to or "\\" in to or ".." in to):
            raise FocusError("a link target is a dashboard route (/...) or a file name in the life-plan folder")
        keep = {k: v for k, v in row.items() if k not in ("label", "to")}
        out.append({**keep, "label": label, "to": to})
    return out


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
        # links / links_auto_group: absent = keep the stored value; null/"" = remove.
        if "links" in raw:
            if raw["links"] is None:
                item.pop("links", None)
            else:
                item["links"] = _clean_links(raw["links"])
        if "links_auto_group" in raw:
            group = str(raw["links_auto_group"] or "").strip()
            if group:
                item["links_auto_group"] = group
            else:
                item.pop("links_auto_group", None)
        for derived in ("open_path", "resolved_links"):
            item.pop(derived, None)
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
