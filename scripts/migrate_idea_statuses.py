"""One-off: rewrite old idea statuses in ``8 - Ideas/<idea>/MASTER.md`` frontmatter.

exploring -> validating, parked -> paused, killed -> closed. Dry run by default;
``--apply`` copies each changed MASTER.md to the idea's ``!old/`` first and
changes only the ``status`` line (atomic write).

    python scripts/migrate_idea_statuses.py            # show what would change
    python scripts/migrate_idea_statuses.py --apply    # write
"""
from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from modules.projects import ideas_hub  # noqa: E402

logger = logging.getLogger("migrate_idea_statuses")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="write the changes (default: dry run)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    changes = ideas_hub.migrate_statuses(apply=args.apply)
    verb = "changed" if args.apply else "would change"
    for c in changes:
        logger.info("%s: %s -> %s (%s)", c["folder"], c["old"], c["new"], verb)
    logger.info("%d MASTER.md file(s) %s%s", len(changes), verb, "" if args.apply else " (dry run, use --apply)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
