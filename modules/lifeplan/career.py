"""Career ladders, locations and moves for Lebensplan v2 (port of M4 + M6).

- ``LADDERS`` / ``LOCATIONS`` / :func:`career_at` come from M6 (years in a
  track, up to two moves, a ceiling).
- ``PATHS`` / :func:`compare_paths` come from M4 (four fixed paths by age,
  odds per stage, "stop here" stall test).

Pure functions, no I/O. Amounts in today's money, EUR per year.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional

from modules.lifeplan.tax import net, net_de, net_uk

START_AGE = 26          # David's real start: Analyst 1 at 26
END_AGE = 75

# Ladder rung: (years in track, title, base, bonus, carry per year, hours/week)
Rung = tuple[int, str, float, float, float, int]

LADDERS: dict[str, list[Rung]] = {
    "ib": [
        (0, "IB Analyst", 85_000, 40_000, 0, 75), (1, "IB Analyst", 90_000, 50_000, 0, 75),
        (2, "IB Analyst", 95_000, 60_000, 0, 75), (3, "IB Associate", 120_000, 70_000, 0, 70),
        (4, "IB Associate", 130_000, 90_000, 0, 70), (5, "IB Associate", 140_000, 110_000, 0, 70),
        (6, "IB VP", 170_000, 130_000, 0, 65), (7, "IB VP", 180_000, 160_000, 0, 65),
        (8, "IB VP", 190_000, 190_000, 0, 65), (9, "IB Director", 230_000, 270_000, 0, 60),
        (12, "IB MD", 300_000, 450_000, 0, 60), (17, "IB Senior MD", 350_000, 650_000, 0, 60),
    ],
    "pe": [
        (0, "PE Associate", 110_000, 55_000, 0, 65), (2, "PE Senior Associate", 130_000, 80_000, 0, 65),
        (4, "PE VP", 160_000, 110_000, 50_000, 60), (7, "PE Principal", 200_000, 150_000, 150_000, 60),
        (11, "PE Partner", 300_000, 250_000, 500_000, 55),
    ],
    "corp": [
        (0, "Corporate M&A manager", 115_000, 25_000, 0, 50),
        (3, "Senior manager", 135_000, 35_000, 0, 50),
        (7, "Head of M&A", 180_000, 70_000, 0, 50),
    ],
}

TRACKS = {"ib": "Investment banking", "pe": "Private equity", "corp": "Corporate M&A / family office"}

LOCATIONS: dict[str, dict[str, Any]] = {
    "de": {"name": "Germany (Frankfurt/Munich)", "short": "Germany", "mult": 1.0, "extra": 0.0},
    "uk": {"name": "London", "short": "London", "mult": 1.2, "extra": 18_000.0},
    "ch": {"name": "Zurich", "short": "Zurich", "mult": 1.1, "extra": 15_000.0},
    "ae": {"name": "Dubai", "short": "Dubai", "mult": 1.0, "extra": 20_000.0},
}

CEILINGS = {"md": "to the top (MD / Partner)", "dir": "stall at Director / Principal", "vp": "stall at VP"}


@dataclass
class CareerYear:
    title: str
    gross: float
    carry: float          # expected carry earned this year (before haircut / delay)
    hours: int
    loc: str
    track: str


def _rung(track: str, years: int, ceiling: str) -> Rung:
    ladder = LADDERS[track]
    cur = ladder[0]
    for rung in ladder:
        if years >= rung[0]:
            cur = rung
    title = cur[1]
    if track == "ib" and ceiling == "dir" and "MD" in title:
        cur = next(r for r in ladder if r[1] == "IB Director")
    if track == "ib" and ceiling == "vp" and ("MD" in title or "Director" in title):
        cur = [r for r in ladder if r[1] == "IB VP"][-1]
    if track == "pe" and ceiling != "md" and cur[1] == "PE Partner":
        cur = next(r for r in ladder if r[1] == "PE Principal")
    return cur


def career_at(age: int, plan: dict[str, Any]) -> CareerYear:
    """Role and pay at ``age`` for a career plan (M6 ``careerAt``).

    ``plan`` keys: ``moves`` (list of up to two dicts with ``on``, ``age``,
    ``track``, ``loc``, ``level``), ``ceiling``.
    """
    track, loc, start, lvl, moved = "ib", "de", START_AGE, 0, False
    for mv in plan.get("moves", [])[:2]:
        if mv.get("on") and age >= mv["age"]:
            track, loc, start, lvl, moved = mv["track"], mv["loc"], mv["age"], mv["level"], True
    years = int(age - start + lvl) if moved else age - START_AGE
    rung = _rung(track, years, plan.get("ceiling", "md"))
    mult = LOCATIONS[loc]["mult"]
    title = rung[1] + (f" ({LOCATIONS[loc]['name']})" if loc != "de" else "")
    return CareerYear(title, (rung[2] + rung[3]) * mult, rung[4] * mult, rung[5], loc, track)


def career_series(plan: dict[str, Any], end_age: float = 55) -> list[dict[str, Any]]:
    """Yearly gross, net, expected carry and hours from 26 to 75 (no carry payout logic)."""
    out = []
    for age in range(START_AGE, END_AGE + 1):
        if age > end_age:
            out.append({"age": age, "title": "", "gross": 0.0, "net": 0.0, "carry": 0.0,
                        "hours": 0, "loc": "de", "track": ""})
            continue
        c = career_at(age, plan)
        out.append({"age": age, "title": c.title, "gross": c.gross, "net": net(c.gross, c.loc),
                    "carry": c.carry, "hours": c.hours, "loc": c.loc, "track": c.track})
    return out


# --------------------------------------------------------------------------- M4 paths
# Stage: (name, from age, base, bonus, carry per year, hours, odds from previous stage)
Stage = tuple[str, int, float, float, float, int, float]

PATHS: dict[str, dict[str, Any]] = {
    "ib": {"name": "Banking to MD (Frankfurt, elite boutique)", "tax": "de", "stages": [
        ("Analyst 1", 26, 85_000, 40_000, 0, 75, 1), ("Analyst 2", 27, 90_000, 50_000, 0, 75, 1),
        ("Analyst 3", 28, 95_000, 60_000, 0, 75, 0.9), ("Associate 1", 29, 120_000, 70_000, 0, 70, 0.85),
        ("Associate 2", 30, 130_000, 90_000, 0, 70, 1), ("Associate 3", 31, 140_000, 110_000, 0, 70, 1),
        ("VP 1", 32, 170_000, 130_000, 0, 65, 0.85), ("VP 2", 33, 180_000, 160_000, 0, 65, 1),
        ("VP 3", 34, 190_000, 190_000, 0, 65, 1), ("Director", 35, 230_000, 270_000, 0, 60, 0.85),
        ("MD", 38, 300_000, 450_000, 0, 60, 0.35), ("Senior MD", 43, 350_000, 650_000, 0, 60, 0.6)]},
    "pe": {"name": "Banking, then private equity in Germany (from 28)", "tax": "de", "stages": [
        ("Analyst 1", 26, 85_000, 40_000, 0, 75, 1), ("Analyst 2", 27, 90_000, 50_000, 0, 75, 1),
        ("PE Associate", 28, 110_000, 55_000, 0, 65, 0.5), ("PE Senior Associate", 30, 130_000, 80_000, 0, 65, 0.8),
        ("PE Vice President", 32, 160_000, 110_000, 50_000, 60, 0.7),
        ("PE Principal / Director", 35, 200_000, 150_000, 150_000, 60, 0.6),
        ("PE Partner", 39, 300_000, 250_000, 500_000, 55, 0.35)]},
    "lon": {"name": "Banking, then private equity in London (from 28)", "tax": "uk", "stages": [
        ("Analyst 1", 26, 85_000, 40_000, 0, 75, 1), ("Analyst 2", 27, 90_000, 50_000, 0, 75, 1),
        ("PE Associate (London)", 28, 140_000, 110_000, 0, 70, 0.35),
        ("PE Senior Associate", 30, 170_000, 150_000, 0, 70, 0.8),
        ("PE Vice President", 32, 210_000, 200_000, 100_000, 65, 0.7),
        ("PE Principal", 35, 260_000, 260_000, 250_000, 60, 0.6),
        ("PE Partner", 39, 400_000, 400_000, 1_000_000, 55, 0.35)]},
    "corp": {"name": "Banking to Associate, then corporate M&A / family office (from 31)", "tax": "de", "stages": [
        ("Analyst 1", 26, 85_000, 40_000, 0, 75, 1), ("Analyst 2", 27, 90_000, 50_000, 0, 75, 1),
        ("Analyst 3", 28, 95_000, 60_000, 0, 75, 0.9), ("Associate 1", 29, 120_000, 70_000, 0, 70, 0.85),
        ("Associate 2", 30, 130_000, 90_000, 0, 70, 1),
        ("Corp. M&A / family office manager", 31, 115_000, 25_000, 0, 50, 0.8),
        ("Senior manager / investment director", 34, 135_000, 35_000, 0, 50, 0.8),
        ("Head of M&A / CIO family office", 38, 180_000, 70_000, 0, 50, 0.5)]},
}


def _stage_at(path: str, age: int, stop: int) -> Optional[Stage]:
    cur = None
    for i, s in enumerate(PATHS[path]["stages"]):
        if age >= s[1] and i <= stop:
            cur = s
    return cur


def simulate_path(path: str, p: dict[str, Any], stop: int = 99) -> dict[str, Any]:
    """M4 ``sim(path)``: one fixed career path, salary only.

    ``p`` keys: nw0, ret, spend0, creep, london_extra, carry_haircut,
    carry_delay, carry_tax, dream, wr, wtax, end_age (percent values as %).
    """
    spec = PATHS[path]
    nw = p["nw0"]
    spend = p["spend0"]
    base_net: Optional[float] = None
    free_age = lean_age = dream_age = None
    carry_q: list[tuple[int, float]] = []
    rows, hours = [], []
    sum_gross = 0.0
    wr = p["wr"] / 100 * (1 - p["wtax"] / 100)
    for age in range(START_AGE, END_AGE + 1):
        st = _stage_at(path, age, stop) if age <= p["end_age"] else None
        g = st[2] + st[3] if st else 0.0
        cash = (net_uk(g) if spec["tax"] == "uk" else net_de(g)) if st else 0.0
        if st and st[4]:
            carry_q.append((age + int(p["carry_delay"]), st[4] * p["carry_haircut"] / 100))
        carry = sum(c for a, c in carry_q if a == age) * (1 - p["carry_tax"] / 100)
        income = cash + carry
        if base_net is None:
            base_net = income
        if st:
            spend = max(spend, p["spend0"] + max(0.0, income - base_net) * p["creep"] / 100)
        sp = spend + (p["london_extra"] if spec["tax"] == "uk" and st else 0.0)
        nw = nw * (1 + p["ret"] / 100) + income - sp
        if free_age is None and nw * wr >= spend:
            free_age = age
        if lean_age is None and nw * wr >= p["spend0"]:
            lean_age = age
        if dream_age is None and nw >= p["dream"]:
            dream_age = age
        if st and age <= 40:
            sum_gross += g
            hours.append(st[5])
        rows.append({"age": age, "stage": st[0] if st else "no salary", "gross": g,
                     "net": income, "carry": carry, "spending": sp, "net_worth": nw})
    stages = spec["stages"]
    odds = 1.0
    for i, s in enumerate(stages):
        if i <= stop:
            odds *= s[6]
    top = stages[min(stop, len(stages) - 1)][0]
    return {"key": path, "name": spec["name"], "rows": rows, "free_age": free_age,
            "lean_age": lean_age, "dream_age": dream_age, "sum_gross_to_40": sum_gross,
            "avg_hours": sum(hours) / len(hours) if hours else 0.0, "odds": odds, "top_stage": top}


def path_stages(path: str) -> list[dict[str, Any]]:
    """Stage table of an M4 path with net cash per year."""
    spec = PATHS[path]
    out = []
    for s in spec["stages"]:
        g = s[2] + s[3]
        n = net_uk(g) if spec["tax"] == "uk" else net_de(g)
        out.append({"name": s[0], "age": s[1], "base": s[2], "bonus": s[3], "carry": s[4],
                    "hours": s[5], "odds": s[6], "net": n})
    return out


def compare_paths(p: dict[str, Any], stops: dict[str, int] | None = None) -> list[dict[str, Any]]:
    """All four M4 paths side by side."""
    stops = stops or {}
    return [simulate_path(k, p, int(stops.get(k, 99))) for k in PATHS]
