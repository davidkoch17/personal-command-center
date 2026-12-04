"""Where a project's system files live (03.12.2026).

Each project folder keeps its admin files (``_overview.md``, ``_handover.md``,
``_roadmap.json``, ``_agents.json``, ``README.md``, ``Project_Log.md``,
``CLAUDE.md``, ``_claude_project_instructions.md``) in a ``99 - System``
subfolder instead of the project's top level. Lookups prefer the subfolder and
fall back to the old top-level location, so half-migrated folders still work.
"""
from __future__ import annotations

from pathlib import Path

SYSTEM_DIR_NAME = "99 - System"


def system_file(folder: Path, name: str) -> Path:
    """Path of a project system file: ``<folder>/99 - System/<name>`` if present,
    else the legacy ``<folder>/<name>`` if present, else the new location when the
    project already has a ``99 - System`` folder (otherwise the legacy one)."""
    new = folder / SYSTEM_DIR_NAME / name
    if new.exists():
        return new
    old = folder / name
    if old.exists():
        return old
    return new if (folder / SYSTEM_DIR_NAME).is_dir() else old
