"""Knowledge base parser — Datenvertrag D (``<project>/3 - Knowledge/``).

Chat-Claude writes the folder; the dashboard only reads it. Layout::

    3 - Knowledge/
      _where_we_stand.md          synthesis + "what to do next"
      _changelog.md               "- YYYY-MM-DD: text", newest on top
      Topics/<Title>.md           one note per topic / sub-topic
      Hypotheses/<ID> <Title>.md  equity research only (for now)
      Visuals/*.png               key charts referenced by topics
      Data/<name>.chart.json      chart specs referenced by v2 deep notes
      Data/<name>.scenario.json   scenario specs (what-if) referenced by deep notes

v2 "deep" notes (``format: deep``) keep every ``## `` section in file order
(``sections``) so the dashboard can render them generically; v1 notes are
parsed exactly as before.

Everything is tolerant: a broken note becomes an entry in ``warnings`` and the
rest still loads. ``[[links]]`` resolve across every project that has a
``3 - Knowledge`` folder (a Learning topic may link to an Equity Research one).
Nothing in this module ever writes into the vault.
"""
from __future__ import annotations

import logging
import re
import threading
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable

import yaml

from modules.projects import overview

logger = logging.getLogger(__name__)

KNOWLEDGE_DIR_NAME = "3 - Knowledge"
TOPICS_DIR = "Topics"
HYPOTHESES_DIR = "Hypotheses"
WHERE_FILE = "_where_we_stand.md"
CHANGELOG_FILE = "_changelog.md"
READING_LIST_REL = "1 - Reading/Reading_List.md"

LATEST_LIMIT = 6
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}
DATA_EXTS = {".json"}
DATA_DIR = "Data"
READING_LIMIT = 3
HYPOTHESIS_STATUSES = ("proposed", "open", "supported", "weakened", "rejected")

_LINK_RE = re.compile(r"\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|[^\]]*)?\]\]")
_BULLET_RE = re.compile(r"^\s*[-*]\s+(.*)$")
_CHANGELOG_RE = re.compile(r"^\s*[-*]\s+(\d{4}-\d{2}-\d{2})\s*:\s*(.*)$")
_NEXT_RE = re.compile(r"^\s*[-*]\s+\[([^\]]+)\]\s*(.*)$")
_NEXT_TOPIC_RE = re.compile(r"\s*·\s*\[\[([^\]]+)\]\]\s*$")
_READING_RE = re.compile(r"^\s*[-*]\s+\[ \]\s+\*\*(.+?)\*\*\s*(?:[—–-]\s*(.*))?$")
_FENCE_RE = re.compile(r"^\s*(```|~~~)")
_BLOCK_REF_RE = re.compile(r"^\s*(?:```|~~~)\s*(chart|scenario)\b(.*)$")
_URL_RE = re.compile(r"^https?://", re.IGNORECASE)


def _default_watchlist() -> list[str]:
    """Tickers of the one watchlist (``Watchlist.md``); empty if it can't be read."""
    try:
        from modules.finance.watchlist import parse_watchlist_md

        return [str(t).upper() for t in parse_watchlist_md().get("tickers", [])]
    except Exception:  # noqa: BLE001 — the knowledge view must never fail on this
        logger.warning("could not read the watchlist for knowledge links", exc_info=True)
        return []


# Patched in tests (never point tests at the real vault / watchlist).
WATCHLIST_PROVIDER: Callable[[], list[str]] = _default_watchlist


# --------------------------------------------------------------------------- #
# Locating folders
# --------------------------------------------------------------------------- #
def knowledge_dir(project_id: str) -> Path:
    """``<project folder>/3 - Knowledge`` (may not exist). Raises FileNotFoundError
    if the project itself is unknown."""
    return overview.project_dir(project_id) / KNOWLEDGE_DIR_NAME


def _knowledge_projects() -> list[tuple[str, Path, Path]]:
    """``[(project_id, project_folder, knowledge_folder)]`` for every project that has one."""
    out = []
    for pid, folder in overview._project_dirs():  # noqa: SLF001 — shared resolver
        kdir = folder / KNOWLEDGE_DIR_NAME
        if kdir.is_dir():
            out.append((pid, folder, kdir))
    return out


def _display_name(folder: Path) -> str:
    """``"2 - Equity Research"`` → ``"Equity Research"``."""
    m = re.match(r"^\d+\s+-\s+(.+)$", folder.name)
    return m.group(1) if m else folder.name


# --------------------------------------------------------------------------- #
# Markdown helpers
# --------------------------------------------------------------------------- #
def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig")


def split_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    """Return ``(frontmatter, body)``. Raises ``ValueError`` on broken YAML."""
    lines = text.splitlines()
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                try:
                    meta = yaml.safe_load("\n".join(lines[1:i])) or {}
                except yaml.YAMLError as exc:
                    raise ValueError(f"unparseable frontmatter: {exc.__class__.__name__}") from exc
                if not isinstance(meta, dict):
                    raise ValueError("frontmatter is not a mapping")
                return meta, "\n".join(lines[i + 1:])
        raise ValueError("frontmatter is not closed")
    return {}, text


def split_sections(body: str, level: int = 2) -> tuple[str, dict[str, str]]:
    """Split a body at ``## `` (or ``# ``) headings.

    Returns ``(preamble, {lower-case heading: text})``. A heading of another level
    stays part of the current section's text.
    """
    marker = "#" * level + " "
    preamble: list[str] = []
    sections: dict[str, list[str]] = {}
    current: list[str] = preamble
    for line in body.splitlines():
        if line.startswith(marker):
            key = line[len(marker):].strip().lower()
            current = sections.setdefault(key, [])
            continue
        current.append(line)
    return "\n".join(preamble).strip(), {k: "\n".join(v).strip() for k, v in sections.items()}


def _bullets(text: str) -> list[str]:
    """Top-level bullet lines of a section (continuation lines are appended)."""
    out: list[str] = []
    for line in (text or "").splitlines():
        m = _BULLET_RE.match(line)
        if m and not line.startswith(("  ", "\t")):
            out.append(m.group(1).strip())
        elif out and line.strip() and line.startswith(("  ", "\t")):
            out[-1] += " " + line.strip()
    return out


def _paragraphs(text: str) -> list[str]:
    return [p.strip() for p in re.split(r"\n\s*\n", text or "") if p.strip()]


def link_target(raw: Any) -> str | None:
    """``"[[Power and grid]]"`` / ``"[[x|label]]"`` / ``"Power and grid"`` → ``"Power and grid"``."""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    m = _LINK_RE.search(s)
    return (m.group(1) if m else s).strip() or None


def _link_list(raw: Any) -> list[str]:
    if raw is None:
        return []
    items = raw if isinstance(raw, list) else [raw]
    out: list[str] = []
    for item in items:
        t = link_target(item)
        if t and t not in out:
            out.append(t)
    return out


def _iso(value: Any) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    s = str(value).strip()
    try:
        return date.fromisoformat(s[:10]).isoformat()
    except ValueError:
        return None


def _str(value: Any) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    return s or None


def _tickers(raw: Any) -> list[str]:
    items = raw if isinstance(raw, list) else ([raw] if raw else [])
    out: list[str] = []
    for t in items:
        s = str(t).strip().upper()
        if s and s not in out:
            out.append(s)
    return out


def _is_empty_view(text: str) -> bool:
    t = (text or "").strip()
    return not t or t.lstrip("_*").lower().startswith("not written yet")


# --------------------------------------------------------------------------- #
# Notes
# --------------------------------------------------------------------------- #
def _file_entry(s: Any, vault_root: Path) -> dict[str, Any] | None:
    """One ``sources`` / ``models`` / ``reading`` entry: a vault path or a web url."""
    if isinstance(s, str):
        s = {"url": s} if _URL_RE.match(s.strip()) else {"path": s}
    if not isinstance(s, dict):
        return None
    url = _str(s.get("url"))
    path = _str(s.get("path"))
    if url and _URL_RE.match(url):
        host = re.sub(r"^https?://(www\.)?", "", url, flags=re.IGNORECASE).split("/", 1)[0]
        return {
            "path": None,
            "url": url,
            "label": _str(s.get("label")) or host,
            "name": host,
            "folder": None,
            "exists": True,
            "kind": "web",
        }
    if not path:
        return None
    path = path.replace("\\", "/")
    parts = path.rsplit("/", 2)
    ext = Path(path).suffix.lower().lstrip(".")
    return {
        "path": path,
        "url": None,
        "label": _str(s.get("label")) or path.rsplit("/", 1)[-1],
        "name": path.rsplit("/", 1)[-1],
        "folder": parts[-2] if len(parts) >= 2 else None,
        "exists": (vault_root / path).exists(),
        "kind": _str(s.get("kind")) or ext or "file",
    }


def _sources(raw: Any, vault_root: Path) -> list[dict[str, Any]]:
    """``sources`` / ``models`` frontmatter list: ``path`` (vault-relative) or ``url`` entries."""
    out: list[dict[str, Any]] = []
    for s in raw if isinstance(raw, list) else []:
        e = _file_entry(s, vault_root)
        if e:
            out.append(e)
    return out


def _reading(raw: Any, vault_root: Path) -> list[dict[str, Any]]:
    """``reading`` list (max 3): a source entry plus ``minutes`` and ``why``."""
    out: list[dict[str, Any]] = []
    for s in raw if isinstance(raw, list) else []:
        e = _file_entry(s, vault_root)
        if not e:
            continue
        minutes = s.get("minutes") if isinstance(s, dict) else None
        try:
            e["minutes"] = int(minutes) if minutes is not None and str(minutes).strip() else None
        except (TypeError, ValueError):
            e["minutes"] = None
        e["why"] = _str(s.get("why")) if isinstance(s, dict) else None
        out.append(e)
    return out[:READING_LIMIT]


def _slug(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "section"


def split_sections_ordered(body: str) -> list[dict[str, str]]:
    """Every ``## `` section in file order: ``[{title, slug, md}]``.

    Lines inside fenced code blocks are never treated as headings, and the
    section text (tables, fences) is passed through untouched. Slugs are unique.
    """
    out: list[dict[str, str]] = []
    current: list[str] | None = None
    in_fence = False
    seen: dict[str, int] = {}
    for line in body.splitlines():
        if _FENCE_RE.match(line):
            in_fence = not in_fence
        if not in_fence and line.startswith("## "):
            title = line[3:].strip()
            slug = _slug(title)
            n = seen.get(slug, 0)
            seen[slug] = n + 1
            current = []
            out.append({"title": title, "slug": slug if n == 0 else f"{slug}-{n + 1}", "md": current})  # type: ignore[dict-item]
            continue
        if current is not None:
            current.append(line)
    return [{**s, "md": "\n".join(s["md"]).strip()} for s in out]  # type: ignore[arg-type]


def block_refs(md: str) -> list[tuple[str, str]]:
    """``[(kind, path)]`` of every ```chart / ```scenario block in a markdown text.

    The path is the first non-empty line inside the fence (or a ``path="..."``
    attribute on the opening line)."""
    refs: list[tuple[str, str]] = []
    lines = (md or "").splitlines()
    i = 0
    while i < len(lines):
        m = _BLOCK_REF_RE.match(lines[i])
        if not m:
            i += 1
            continue
        kind, rest = m.group(1), m.group(2)
        attr = re.search(r'path\s*=\s*"([^"]+)"', rest)
        path = attr.group(1) if attr else None
        i += 1
        while i < len(lines) and not _FENCE_RE.match(lines[i]):
            if path is None and lines[i].strip():
                path = lines[i].strip()
            i += 1
        i += 1  # closing fence
        if path:
            refs.append((kind, path.replace("\\", "/")))
    return refs


_SENTENCE_END_RE = re.compile(r"(?<=[.!?])\s+(?=[\"'(*_\[]*[A-Z0-9])")


def short_summary(note: dict[str, Any], sentences: int = 3) -> str | None:
    """First ``sentences`` sentences of a deep note's ``Short version`` section as one
    line of inline markdown; falls back to the takeaway (``None`` if neither exists)."""
    md = next(
        (s["md"] for s in note.get("sections", []) if s["title"].strip().lower().rstrip("?.:!") == "short version"),
        "",
    )
    text = " ".join(ln.strip() for ln in md.splitlines() if ln.strip() and not ln.lstrip().startswith(("```", "|", "#")))
    if not text:
        return note.get("takeaway") or note.get("intro")
    parts = _SENTENCE_END_RE.split(text)
    return " ".join(parts[:sentences]).strip()


def _deep_fields(meta: dict[str, Any], body: str, ctx: "_Ctx") -> dict[str, Any]:
    """Fields every note gets; ``sections`` is filled only for ``format: deep``."""
    deep = (_str(meta.get("format")) or "").lower() == "deep"
    rm = meta.get("read_minutes")
    try:
        read_minutes = int(rm) if rm is not None and str(rm).strip() else None
    except (TypeError, ValueError):
        read_minutes = None
    return {
        "format": "deep" if deep else "v1",
        "sections": split_sections_ordered(body) if deep else [],
        "read_minutes": read_minutes,
        "models": _sources(meta.get("models"), ctx.vault_root),
        "reading": _reading(meta.get("reading"), ctx.vault_root),
    }


def _base_note(meta: dict[str, Any], body: str, file: Path, kind: str, ctx: "_Ctx") -> dict[str, Any]:
    preamble, sections = split_sections(body)
    intro = " ".join(
        ln.lstrip("> ").strip() for ln in preamble.splitlines() if ln.startswith(">")
    ).strip()
    view = sections.get("my view", "")
    title = _str(meta.get("title")) or file.stem
    return {
        "kind": kind,
        "title": title,
        "file": file.name,
        "vault_path": ctx.vault_rel(file),
        "project_id": ctx.project_id,
        "area": _str(meta.get("area")) or ctx.area,
        "status": (_str(meta.get("status")) or "").lower() or None,
        "updated": _iso(meta.get("updated")),
        "tickers": _tickers(meta.get("tickers")),
        "sources": _sources(meta.get("sources"), ctx.vault_root),
        "intro": intro or None,
        "my_view_md": "" if _is_empty_view(view) else view,
        "my_view_empty": _is_empty_view(view),
        **_deep_fields(meta, body, ctx),
        "_sections": sections,
    }


def parse_topic(text: str, file: Path, ctx: "_Ctx") -> dict[str, Any]:
    """One ``Topics/<Title>.md`` note. Raises ``ValueError`` if it can't be read."""
    meta, body = split_frontmatter(text)
    note = _base_note(meta, body, file, "topic", ctx)
    sec = note.pop("_sections")
    parent = link_target(meta.get("parent"))
    kv = _str(meta.get("key_visual"))
    note.update(
        {
            "parent": parent,
            "role": "hub" if not parent else "sub",
            "takeaway": _str(meta.get("takeaway")) or note["intro"],
            "pinned": bool(meta.get("pinned")),
            "archived": note["status"] == "archived",
            "related": _link_list(meta.get("related")),
            "key_visual": kv.replace("\\", "/") if kv else None,
            "key_visual_exists": bool(kv) and (ctx.kdir / kv).is_file(),
            "key_points": _bullets(sec.get("key points", "")),
            "details_md": sec.get("details", ""),
            "open_questions": _bullets(sec.get("open questions", "")),
            "open_questions_md": sec.get("open questions", ""),
        }
    )
    return note


def parse_hypothesis(text: str, file: Path, ctx: "_Ctx") -> dict[str, Any]:
    """One ``Hypotheses/<ID> <Title>.md`` note. Raises ``ValueError`` if it can't be read."""
    meta, body = split_frontmatter(text)
    note = _base_note(meta, body, file, "hypothesis", ctx)
    sec = note.pop("_sections")
    status = note["status"] or "proposed"
    origin = (_str(meta.get("origin")) or "").lower() or None
    note.update(
        {
            "id": _str(meta.get("id")) or file.stem.split(" ", 1)[0],
            "status": status if status in HYPOTHESIS_STATUSES else "open",
            "origin": origin,
            "proposed": status == "proposed" or origin == "claude-proposed",
            "links": _link_list(meta.get("links")),
            "statement_md": sec.get("statement", ""),
            "evidence_for": _bullets(sec.get("evidence for", "")),
            "evidence_against": _bullets(sec.get("evidence against", "")),
            "confirm_refute_md": sec.get("what would confirm or refute it", ""),
            "probability": _str(meta.get("probability")),
            "kill_criteria": [str(k).strip() for k in (meta.get("kill_criteria") or []) if str(k).strip()]
            if isinstance(meta.get("kill_criteria"), list) else [],
            "pinned": False,
            "archived": False,
        }
    )
    return note


def parse_where_we_stand(text: str) -> dict[str, Any]:
    """``_where_we_stand.md`` → paragraphs + "what to do next" lines."""
    meta, body = split_frontmatter(text)
    _, sections = split_sections(body, level=1)
    nxt: list[dict[str, Any]] = []
    for line in (sections.get("what to do next") or "").splitlines():
        m = _NEXT_RE.match(line)
        if not m:
            continue
        rest = m.group(2).strip()
        topic = None
        tm = _NEXT_TOPIC_RE.search(rest)
        if tm:
            topic = link_target(tm.group(1))
            rest = rest[: tm.start()].rstrip()
        nxt.append({"tag": m.group(1).strip(), "text": rest, "topic": topic})
    return {
        "updated": _iso(meta.get("updated")),
        "paragraphs_md": _paragraphs(sections.get("where we stand", "")),
        "next": nxt,
    }


def parse_changelog(text: str) -> list[dict[str, str]]:
    """``- YYYY-MM-DD: text`` lines, newest on top (file order kept)."""
    out = []
    for line in (text or "").splitlines():
        m = _CHANGELOG_RE.match(line)
        if m:
            out.append({"date": m.group(1), "text": m.group(2).strip()})
    return out


def parse_reading_now(text: str) -> list[dict[str, Any]]:
    """Unchecked ``- [ ] **Title** — Author`` bullets under ``## Reading now``."""
    _, sections = split_sections(text or "")
    out = []
    for line in (sections.get("reading now") or "").splitlines():
        m = _READING_RE.match(line)
        if m:
            out.append({"title": m.group(1).strip(), "author": (m.group(2) or "").strip() or None, "topics": []})
    return out


# --------------------------------------------------------------------------- #
# Loading a whole folder
# --------------------------------------------------------------------------- #
@dataclass
class _Ctx:
    project_id: str
    folder: Path
    kdir: Path
    area: str
    vault_root: Path

    def vault_rel(self, p: Path) -> str | None:
        try:
            return p.relative_to(self.vault_root).as_posix()
        except ValueError:
            return None


def _area_slug(folder: Path) -> str:
    return _display_name(folder).strip().lower().replace(" ", "-")


def _load_folder(pid: str, folder: Path, kdir: Path) -> dict[str, Any]:
    """Parse every note of one knowledge folder (no cross-project resolution yet)."""
    warnings: list[str] = []
    where_text = ""
    where_path = kdir / WHERE_FILE
    if where_path.is_file():
        try:
            where_text = _read(where_path)
        except OSError as exc:
            warnings.append(f"{WHERE_FILE}: could not read ({exc.__class__.__name__})")
    area = _area_slug(folder)
    try:
        area = _str(split_frontmatter(where_text)[0].get("area")) or area
    except ValueError:
        pass
    ctx = _Ctx(pid, folder, kdir, area, overview.VAULT_ROOT)

    def notes(sub: str, parser: Callable[[str, Path, _Ctx], dict[str, Any]]) -> list[dict[str, Any]]:
        out = []
        d = kdir / sub
        if not d.is_dir():
            return out
        for f in sorted(d.glob("*.md")):
            try:
                out.append(parser(_read(f), f, ctx))
            except (OSError, ValueError, UnicodeDecodeError) as exc:
                warnings.append(f"{sub}/{f.name}: {exc}")
        return out

    where = {"updated": None, "paragraphs_md": [], "next": []}
    if where_text:
        try:
            where = parse_where_we_stand(where_text)
        except ValueError as exc:
            warnings.append(f"{WHERE_FILE}: {exc}")
    changelog: list[dict[str, str]] = []
    cl_path = kdir / CHANGELOG_FILE
    if cl_path.is_file():
        try:
            changelog = parse_changelog(_read(cl_path))
        except OSError as exc:
            warnings.append(f"{CHANGELOG_FILE}: could not read ({exc.__class__.__name__})")
    return {
        "project_id": pid,
        "folder": folder,
        "name": _display_name(folder),
        "area": area,
        "topics": notes(TOPICS_DIR, parse_topic),
        "hypotheses": notes(HYPOTHESES_DIR, parse_hypothesis),
        "where": where,
        "changelog": changelog,
        "warnings": warnings,
    }


def _signature(paths: list[Path]) -> tuple:
    """Cheap change detector: (path, mtime, size) of every file that feeds the view."""
    sig = []
    for p in paths:
        try:
            for f in sorted(p.rglob("*")) if p.is_dir() else [p]:
                if "!old" in f.parts:
                    continue
                st = f.stat()
                sig.append((str(f), st.st_mtime_ns, st.st_size))
        except OSError:
            sig.append((str(p), None, None))
    return tuple(sig)


_CACHE: dict[str, tuple[tuple, dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()


def _ref(note: dict[str, Any]) -> dict[str, Any]:
    return {
        "title": note["title"],
        "kind": note["kind"],
        "project_id": note["project_id"],
        "id": note.get("id"),
        "archived": note.get("archived", False),
    }


def _index(folders: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Lower-case title / file stem / hypothesis id → reference, across all projects."""
    idx: dict[str, dict[str, Any]] = {}
    for f in folders:
        for note in f["topics"] + f["hypotheses"]:
            ref = _ref(note)
            keys = [note["title"], Path(note["file"]).stem]
            if note["kind"] == "hypothesis" and note.get("id"):
                keys.append(note["id"])
            for k in keys:
                idx.setdefault(k.strip().lower(), ref)
    return idx


def read_knowledge(project_id: str) -> dict[str, Any]:
    """The full knowledge view of one project (see the API docstring). Never raises
    for content problems; raises ``FileNotFoundError`` only for an unknown project."""
    kdir = knowledge_dir(project_id)
    if not kdir.is_dir():
        return {"exists": False}
    pid = str(int(re.match(r"\s*(\d+)", kdir.parent.name).group(1)))  # type: ignore[union-attr]
    all_projects = _knowledge_projects()
    reading = kdir.parent / READING_LIST_REL
    sig = _signature([k for _, _, k in all_projects] + [reading])
    with _CACHE_LOCK:
        hit = _CACHE.get(pid)
    if hit and hit[0] == sig:
        result = hit[1]
    else:
        folders = [_load_folder(p, f, k) for p, f, k in all_projects]
        result = _build(pid, folders, reading)
        with _CACHE_LOCK:
            _CACHE[pid] = (sig, result)
    # Watchlist membership is cheap and changes independently of the vault folder.
    return _with_watchlist(result)


def clear_cache() -> None:
    with _CACHE_LOCK:
        _CACHE.clear()


def _with_watchlist(result: dict[str, Any]) -> dict[str, Any]:
    if "watchlist_links" not in result:
        return result
    on = set(WATCHLIST_PROVIDER())
    out = dict(result)
    out["watchlist_links"] = sorted(
        ({**w, "on_watchlist": w["ticker"] in on} for w in result["watchlist_links"]),
        key=lambda w: (not w["on_watchlist"], -(len(w["topics"]) + len(w["hypotheses"])), w["ticker"]),
    )
    graph = dict(result["graph"])
    graph["nodes"] = [
        {**n, "on_watchlist": n["ticker"] in on} if n["kind"] == "ticker" else n for n in graph["nodes"]
    ]
    out["graph"] = graph
    return out


def _clean(note: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in note.items() if not k.startswith("_")}


def _build(pid: str, folders: list[dict[str, Any]], reading_path: Path) -> dict[str, Any]:
    me = next(f for f in folders if f["project_id"] == pid)
    idx = _index(folders)
    warnings = list(me["warnings"])
    is_learning = me["area"] == "learning"

    def resolve(target: str | None, where: str) -> dict[str, Any] | None:
        if not target:
            return None
        ref = idx.get(target.strip().lower())
        if ref is None:
            warnings.append(f"{where}: unresolved link [[{target}]]")
        return ref

    topics = [_clean(t) for t in me["topics"]]
    hyps = [_clean(h) for h in me["hypotheses"]]
    by_title = {n["title"]: n for n in topics + hyps}

    # --- resolve links -----------------------------------------------------------
    for t in topics:
        where = f"Topics/{t['file']}"
        pref = resolve(t["parent"], where)
        t["parent_ref"] = pref
        if pref is None and t["parent"]:
            t["role"] = "hub"  # dangling parent: still show the note, as a hub
        t["related_refs"] = [r for r in (resolve(x, where) for x in t["related"]) if r]
        t["children"] = []
        t["hypothesis_refs"] = []
    for h in hyps:
        h["link_refs"] = [r for r in (resolve(x, f"Hypotheses/{h['file']}") for x in h["links"]) if r]
    for t in topics:
        pref = t["parent_ref"]
        if pref and pref["project_id"] == pid and pref["title"] in by_title:
            by_title[pref["title"]].setdefault("children", []).append(_ref(t))
    for h in hyps:
        for r in h["link_refs"]:
            tgt = by_title.get(r["title"]) if r["project_id"] == pid else None
            if tgt is not None and tgt["kind"] == "topic":
                tgt["hypothesis_refs"].append(_ref(h))
    # wikilinks inside body text (key points, where-we-stand) are only checked
    for t in topics:
        for text in t["key_points"] + [t["details_md"], t["open_questions_md"]]:
            for m in _LINK_RE.finditer(text or ""):
                resolve(m.group(1).strip(), f"Topics/{t['file']}")

    # deep notes: wikilinks in every section, and chart / scenario references
    kdir = me["folder"] / KNOWLEDGE_DIR_NAME
    for n in topics + hyps:
        where = f"{'Topics' if n['kind'] == 'topic' else 'Hypotheses'}/{n['file']}"
        for sec in n.get("sections", []):
            for m in _LINK_RE.finditer(sec["md"]):
                resolve(m.group(1).strip(), where)
            for kind, rel in block_refs(sec["md"]):
                problem = _data_ref_problem(kdir, rel)
                if problem:
                    warnings.append(f"{where}: {kind} {rel}: {problem}")
                elif kind == "scenario":
                    warnings.extend(f"{where}: {w}" for w in _scenario_problems(kdir, rel))

    # --- where we stand + changelog ---------------------------------------------
    where = dict(me["where"])
    for para in where["paragraphs_md"]:
        for m in _LINK_RE.finditer(para):
            resolve(m.group(1).strip(), WHERE_FILE)
    where["next"] = [{**n, "topic_ref": resolve(n["topic"], WHERE_FILE)} for n in where["next"]]
    changelog = me["changelog"]
    last_update = changelog[0]["date"] if changelog else None
    changed = [
        n["title"] for n in topics + hyps
        if last_update and n["updated"] == last_update and not n.get("archived")
    ]
    for n in topics + hyps:
        n["new"] = n["title"] in changed

    # --- latest + default selection ---------------------------------------------
    live = [n for n in topics + hyps if not n.get("archived")]
    latest_sorted = sorted(live, key=lambda n: n["title"].lower())
    latest_sorted.sort(key=lambda n: n["updated"] or "", reverse=True)
    latest = [
        {**_ref(n), "updated": n["updated"], "new": n["new"],
         "key_points": (n.get("key_points") or n.get("evidence_for") or [])[:3],
         "format": n.get("format", "v1"),
         "summary": short_summary(n) if n.get("format") == "deep" else None}
        for n in latest_sorted[:LATEST_LIMIT]
    ]
    pinned_hub = next((t for t in topics if t["pinned"] and t["role"] == "hub" and not t["archived"]), None)
    default = pinned_hub or (latest_sorted[0] if latest_sorted else None)
    archive = [_ref(t) for t in topics if t["archived"]]

    result: dict[str, Any] = {
        "exists": True,
        "project_id": pid,
        "name": me["name"],
        "area": me["area"],
        "last_update": last_update,
        "changed_titles": changed,
        "changelog": changelog,
        "where_we_stand": where,
        "topics": topics,
        "hypotheses": hyps,
        "latest": latest,
        "archive": archive,
        "default_topic": default["title"] if default else None,
        "graph": _graph(me, topics, hyps, is_learning),
        "warnings": warnings,
    }
    if is_learning:
        result["reading_now"] = _reading_now(reading_path, topics, warnings)
    else:
        result["watchlist_links"] = _watchlist_links(topics, hyps)
    return result


def _reading_now(path: Path, topics: list[dict[str, Any]], warnings: list[str]) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    try:
        items = parse_reading_now(_read(path))
    except OSError as exc:
        warnings.append(f"{READING_LIST_REL}: could not read ({exc.__class__.__name__})")
        return []
    for it in items:
        needle = it["title"].lower()
        for t in topics:
            hay = " ".join(t["key_points"] + [t["details_md"], t.get("takeaway") or ""]).lower()
            if needle in hay:
                it["topics"].append(t["title"])
    return items


def _watchlist_links(topics: list[dict[str, Any]], hyps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    links: dict[str, dict[str, Any]] = {}
    for n in topics + hyps:
        if n.get("archived"):
            continue
        for tk in n["tickers"]:
            w = links.setdefault(tk, {"ticker": tk, "topics": [], "hypotheses": []})
            if n["kind"] == "topic":
                w["topics"].append(n["title"])
            else:
                w["hypotheses"].append({"id": n["id"], "title": n["title"]})
    return list(links.values())


def _graph(me: dict[str, Any], topics: list[dict[str, Any]], hyps: list[dict[str, Any]],
           is_learning: bool) -> dict[str, Any]:
    """Nodes + edges for the map. Node ids: ``root``, ``t:<title>``, ``h:<title>``,
    ``x:<title>`` (a note in another project), ``k:<ticker>``."""
    nodes: list[dict[str, Any]] = [{"id": "root", "kind": "root", "label": me["name"]}]
    edges: list[dict[str, Any]] = []
    seen_pairs: set[tuple[str, str, str]] = set()
    pid = me["project_id"]

    def add_edge(a: str, b: str, kind: str) -> None:
        # one line per pair: tree edges are added first and win over cross-links
        key = (min(a, b), max(a, b), "ticker" if kind == "ticker" else "x")
        if a == b or key in seen_pairs:
            return
        seen_pairs.add(key)
        edges.append({"id": f"e{len(edges)}", "source": a, "target": b, "kind": kind})

    external: dict[str, dict[str, Any]] = {}

    def node_id(ref: dict[str, Any]) -> str:
        if ref["project_id"] != pid:
            nid = f"x:{ref['title']}"
            external.setdefault(nid, {"id": nid, "kind": "external", "label": ref["title"],
                                      "title": ref["title"], "project_id": ref["project_id"],
                                      "ref_kind": ref["kind"]})
            return nid
        return ("h:" if ref["kind"] == "hypothesis" else "t:") + ref["title"]

    for t in topics:
        role = "archived" if t["archived"] else t["role"]
        nodes.append({"id": f"t:{t['title']}", "kind": "topic", "role": role, "label": t["title"],
                      "title": t["title"], "area": t["area"], "new": t["new"], "pinned": t["pinned"],
                      "deep": t.get("format") == "deep", "takeaway": t.get("takeaway")})
        if t["archived"]:
            pass  # archived notes hang off the map only through their related links
        elif t["parent_ref"] and t["role"] == "sub":
            add_edge(node_id(t["parent_ref"]), f"t:{t['title']}", "tree")
        else:
            add_edge("root", f"t:{t['title']}", "tree")
    for t in topics:
        for r in t["related_refs"]:
            kind = "cross" if r["project_id"] != pid else ("archive" if t["archived"] or r["archived"] else "related")
            add_edge(f"t:{t['title']}", node_id(r), kind)
    for h in hyps:
        label = f"{h['id']} {h['title']}" if h.get("id") else h["title"]
        nodes.append({"id": f"h:{h['title']}", "kind": "hypothesis", "label": label, "title": h["title"],
                      "hyp_id": h.get("id"), "status": h["status"], "proposed": h["proposed"], "new": h["new"]})
        for r in h["link_refs"]:
            add_edge(f"h:{h['title']}", node_id(r), "hypothesis")
    if not is_learning:
        tickers: dict[str, None] = {}
        for n in topics + hyps:
            if n.get("archived"):
                continue
            for tk in n["tickers"]:
                tickers.setdefault(tk, None)
                add_edge(("h:" if n["kind"] == "hypothesis" else "t:") + n["title"], f"k:{tk}", "ticker")
        for tk in tickers:
            nodes.append({"id": f"k:{tk}", "kind": "ticker", "label": tk, "ticker": tk, "on_watchlist": False})
    nodes.extend(external.values())
    return {"nodes": nodes, "edges": edges}


# --------------------------------------------------------------------------- #
# Visuals
# --------------------------------------------------------------------------- #
class VisualPathError(ValueError):
    """The requested visual path is not allowed (traversal, absolute, not an image)."""


def visual_path(project_id: str, rel: str) -> Path:
    """Resolve ``rel`` inside the project's ``3 - Knowledge`` folder.

    Raises ``VisualPathError`` for absolute paths, ``..``, or non-image files and
    ``FileNotFoundError`` when the file (or the folder) does not exist.
    """
    kdir = knowledge_dir(project_id)
    raw = (rel or "").strip().replace("\\", "/")
    if not raw or raw.startswith("/") or re.match(r"^[a-zA-Z]:", raw) or Path(raw).is_absolute():
        raise VisualPathError("path must be relative to 3 - Knowledge")
    parts = raw.split("/")
    if any(p in ("..", "") for p in parts):
        raise VisualPathError("path may not contain '..' or empty parts")
    if Path(raw).suffix.lower() not in IMAGE_EXTS:
        raise VisualPathError("not an image file")
    target = (kdir / raw).resolve()
    if not target.is_relative_to(kdir.resolve()):
        raise VisualPathError("path escapes 3 - Knowledge")
    if not target.is_file():
        raise FileNotFoundError(f"no visual {raw}")
    return target


# --------------------------------------------------------------------------- #
# Data (chart / scenario JSON specs)
# --------------------------------------------------------------------------- #
def _checked_rel(rel: str, allowed: set[str], what: str) -> str:
    """Normalise ``rel`` and reject absolute paths, ``..``, empty parts and other extensions."""
    raw = (rel or "").strip().replace("\\", "/")
    if not raw or raw.startswith("/") or re.match(r"^[a-zA-Z]:", raw) or Path(raw).is_absolute():
        raise VisualPathError("path must be relative to 3 - Knowledge")
    if any(p in ("..", "") for p in raw.split("/")):
        raise VisualPathError("path may not contain '..' or empty parts")
    if Path(raw).suffix.lower() not in allowed:
        raise VisualPathError(f"not {what}")
    return raw


def _data_ref_problem(kdir: Path, rel: str) -> str | None:
    """Why a ```chart / ```scenario reference is unusable, or ``None`` if it is fine."""
    try:
        raw = _checked_rel(rel, DATA_EXTS, "a .json file")
    except VisualPathError as exc:
        return str(exc)
    if raw.split("/", 1)[0] != DATA_DIR:
        return f"must be inside {DATA_DIR}/"
    if not (kdir / raw).is_file():
        return "file not found"
    return None


def _scenario_problems(kdir: Path, rel: str) -> list[str]:
    """Problems inside a scenario spec: invalid JSON or a missing per-scenario chart."""
    import json

    try:
        spec = json.loads(_read(kdir / rel))
    except (OSError, ValueError) as exc:
        return [f"scenario {rel}: invalid JSON ({exc.__class__.__name__})"]
    out = []
    scenarios = spec.get("scenarios") if isinstance(spec, dict) else None
    if not isinstance(scenarios, list) or not scenarios:
        return [f"scenario {rel}: no scenarios"]
    for sc in scenarios:
        chart = sc.get("chart") if isinstance(sc, dict) else None
        if chart:
            problem = _data_ref_problem(kdir, str(chart))
            if problem:
                out.append(f"scenario {rel}: chart {chart}: {problem}")
    return out


def data_path(project_id: str, rel: str) -> Path:
    """Resolve a chart / scenario spec inside the project's ``3 - Knowledge`` folder.

    Same rules as :func:`visual_path`, but only ``.json`` files. Raises
    ``VisualPathError`` or ``FileNotFoundError``.
    """
    kdir = knowledge_dir(project_id)
    raw = _checked_rel(rel, DATA_EXTS, "a .json file")
    target = (kdir / raw).resolve()
    if not target.is_relative_to(kdir.resolve()):
        raise VisualPathError("path escapes 3 - Knowledge")
    if not target.is_file():
        raise FileNotFoundError(f"no data file {raw}")
    return target


def read_data(project_id: str, rel: str) -> Any:
    """Parsed JSON of a chart / scenario spec. Raises ``ValueError`` on invalid JSON."""
    import json

    target = data_path(project_id, rel)
    try:
        return json.loads(_read(target))
    except json.JSONDecodeError as exc:
        raise ValueError(f"invalid JSON in {rel}: line {exc.lineno}") from exc
