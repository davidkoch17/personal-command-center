"""Dream-life configurator for Lebensplan v2 (port of ``calc()`` from M1).

target = one-off purchases + (running costs + car value loss) x 12
         / (withdrawal rate x (1 - withdrawal tax)) + reserve

Fields that have an Excel cell come from ``LifePlanInputs`` (house price,
car prices, monthly lines, buffer, withdrawal rate/tax, reserve months); the
rest (second-home location, Steinway, kids/school, car switches) live in
``lifeplan_v2.json``. :func:`dream_params` joins the two. No I/O.
"""
from __future__ import annotations

from typing import Any

from modules.lifeplan.inputs import LifePlanInputs

HOUSE_PURCHASE_COSTS = 0.09
HOUSE_UPKEEP = 0.008            # of the price, per year
STEINWAY_CARE = 40.0            # per month
SCHOOL_INTL, SCHOOL_PUBLIC, CHILD_EXTRAS = 2000.0, 300.0, 300.0
GROSS_TO_NET = 0.55

SECOND_HOMES: dict[str, dict[str, Any]] = {
    "none": {"name": "No second home", "pc": 0, "up": 0, "price": 0},
    "rent": {"name": "Rent holidays instead", "pc": 0, "up": 0, "price": 0},
    "costa": {"name": "Costa del Sol (Spain)", "pc": 9, "up": 1.5, "price": 2_000_000},
    "tenerife": {"name": "Tenerife (Spain)", "pc": 8.5, "up": 1.5, "price": 1_850_000},
    "algarve": {"name": "Algarve (Portugal)", "pc": 9.8, "up": 1.3, "price": 1_900_000},
    "mallorca": {"name": "Mallorca (Spain)", "pc": 12.5, "up": 1.5, "price": 1_900_000},
    "capetown": {"name": "Cape Town (South Africa)", "pc": 12, "up": 1.9, "price": 1_086_957},
}

# (on-key, price-key, running per month, value loss % per year)
CAR_SPECS = (("car1", "car1p", 600.0, 12.0), ("car2", "car2p", 900.0, 7.0), ("car3", "car3p", 250.0, 0.0))

PRESETS: dict[str, dict[str, Any]] = {
    "lean": {"label": "Lean", "house": 2_000_000, "loc": "rent", "rentyr": 20000, "sh": 0, "stein": False, "steinp": 175000,
             "car1": True, "car1p": 70000, "car2": False, "car2p": 180000, "car3": True, "car3p": 40000, "kids": 2,
             "school": "public", "help": 900, "groc": 1200, "dine": 700, "travel": 2500, "leis": 1000, "ins": 2200,
             "other": 700, "buf": 10, "wr": 3.5, "tax": 20, "res": 6},
    "base": {"label": "November plan", "house": 3_000_000, "loc": "capetown", "rentyr": 0, "sh": 1_086_957, "stein": False,
             "steinp": 175000, "car1": True, "car1p": 85000, "car2": True, "car2p": 180000, "car3": True, "car3p": 70000,
             "kids": 2, "school": "intl", "help": 1500, "groc": 1500, "dine": 1000, "travel": 3500, "leis": 1500,
             "ins": 2200, "other": 800, "buf": 10, "wr": 3.5, "tax": 20, "res": 6},
    "mine": {"label": "Your picture 08.12.", "house": 3_000_000, "loc": "capetown", "rentyr": 0, "sh": 1_086_957, "stein": True,
             "steinp": 175000, "car1": True, "car1p": 85000, "car2": True, "car2p": 180000, "car3": True, "car3p": 70000,
             "kids": 2, "school": "intl", "help": 1500, "groc": 1500, "dine": 1000, "travel": 3500, "leis": 1500,
             "ins": 2200, "other": 800, "buf": 10, "wr": 3.5, "tax": 20, "res": 6},
    "full": {"label": "Full", "house": 4_000_000, "loc": "costa", "rentyr": 0, "sh": 2_000_000, "stein": True, "steinp": 200000,
             "car1": True, "car1p": 100000, "car2": True, "car2p": 230000, "car3": True, "car3p": 100000, "kids": 2,
             "school": "intl", "help": 2000, "groc": 1800, "dine": 1500, "travel": 4500, "leis": 2000, "ins": 2200,
             "other": 1000, "buf": 10, "wr": 3.5, "tax": 20, "res": 6},
}

# M1 key -> path in LifePlanInputs (and a factor: Excel stores fractions)
EXCEL_KEYS: dict[str, tuple[tuple[str, ...], float]] = {
    "house": (("one_off", "house_munich", "price"), 1),
    "car1p": (("one_off", "main_car", "price"), 1),
    "car2p": (("one_off", "sports_car", "price"), 1),
    "car3p": (("one_off", "fun_car", "price"), 1),
    "help": (("running", "household_help"), 1),
    "groc": (("running", "groceries"), 1),
    "dine": (("running", "dining"), 1),
    "travel": (("running", "travel"), 1),
    "leis": (("running", "leisure"), 1),
    "ins": (("running", "insurance"), 1),
    "other": (("running", "misc"), 1),
    "buf": (("running", "buffer"), 100),
    "wr": (("assumptions", "withdrawal_rate"), 100),
    "tax": (("assumptions", "withdrawal_tax"), 100),
    "res": (("assumptions", "reserve_months"), 1),
}
V2_KEYS = ("loc", "sh", "rentyr", "stein", "steinp", "car1", "car2", "car3", "kids", "school")


def dream_params(v1: LifePlanInputs, extras: dict[str, Any]) -> dict[str, Any]:
    """M1 parameter set: Excel-backed values from ``v1`` + v2 extras."""
    data = v1.model_dump()
    p: dict[str, Any] = {}
    for key, (path, factor) in EXCEL_KEYS.items():
        val: Any = data
        for k in path:
            val = val[k]
        p[key] = float(val) * factor
    for key in V2_KEYS:
        p[key] = extras.get(key, PRESETS["mine"][key])
    return p


def preset_split(name: str) -> dict[str, Any]:
    """A preset split into ``v1`` paths (dotted, Excel units) and ``v2`` extras."""
    pr = PRESETS[name]
    v1 = {".".join(path): pr[key] / factor for key, (path, factor) in EXCEL_KEYS.items()}
    return {"v1": v1, "v2": {k: pr[k] for k in V2_KEYS}}


def calc(p: dict[str, Any]) -> dict[str, Any]:
    """M1 ``calc``: one-off total, running costs, portfolio needed, target."""
    loc = SECOND_HOMES.get(p["loc"], SECOND_HOMES["none"])
    owns_second = p["loc"] not in ("none", "rent")
    house_all = p["house"] * (1 + HOUSE_PURCHASE_COSTS)
    sh_all = p["sh"] * (1 + loc["pc"] / 100) if owns_second else 0.0
    cars_all = car_run = car_dep = 0.0
    for on, price_key, run, dep in CAR_SPECS:
        if p[on]:
            cars_all += p[price_key]
            car_run += run
            car_dep += p[price_key] * dep / 100 / 12
    stein = p["steinp"] if p["stein"] else 0.0
    one_off = house_all + sh_all + cars_all + stein
    house_up = p["house"] * HOUSE_UPKEEP / 12
    if p["loc"] == "none":
        sh_up = 0.0
    elif p["loc"] == "rent":
        sh_up = p["rentyr"] / 12
    else:
        sh_up = p["sh"] * loc["up"] / 100 / 12
    kids = int(p["kids"])
    school = kids * (SCHOOL_INTL if p["school"] == "intl" else SCHOOL_PUBLIC) + (CHILD_EXTRAS * kids if kids > 0 else 0)
    lines = [
        ("Main home upkeep, energy, tax, insurance", house_up),
        ("Second home: " + ("holiday rentals" if p["loc"] == "rent" else "upkeep, taxes, management"), sh_up),
        ("Household help, cleaning, garden", p["help"]),
        ("Cars: insurance, tax, service, fuel", car_run),
        ("Groceries and household", p["groc"]),
        ("Eating out", p["dine"]),
        ("Children: school, hobbies, clothes", school),
        ("Travel", p["travel"]),
        ("Sport, clubs, hobbies", p["leis"]),
        ("Health insurance family, disability cover", p["ins"]),
        ("Clothes, phone, subscriptions, gifts", p["other"]),
        ("Piano: tuning, care", STEINWAY_CARE if p["stein"] else 0.0),
    ]
    sub = sum(v for _, v in lines)
    buf = sub * p["buf"] / 100
    run = sub + buf
    denom = (p["wr"] / 100) * (1 - p["tax"] / 100)
    need = (run + car_dep) * 12 / denom if denom else float("inf")
    reserve = (run + car_dep) * p["res"]
    target = one_off + need + reserve
    return {
        "house_all": house_all, "second_home_all": sh_all, "cars_all": cars_all, "steinway": stein,
        "one_off": one_off, "lines": [{"label": n, "monthly": v} for n, v in lines],
        "subtotal": sub, "buffer": buf, "running": run, "car_value_loss": car_dep, "portfolio_needed": need,
        "reserve": reserve, "target": target, "gross_to_live": (run + car_dep) * 12 / GROSS_TO_NET,
        "per_1k_month": 12000 / denom if denom else None,
    }


DREAM_LEVERS: list[tuple[str, Any]] = [
    ("Main home EUR 1.000.000 cheaper", lambda d: d.update(house=d["house"] - 1_000_000)),
    ("No second home (rent holidays at EUR 20.000 a year)", lambda d: d.update(loc="rent", rentyr=20000)),
    ("Steinway on/off", lambda d: d.update(stein=not d["stein"])),
    ("Without the sports car", lambda d: d.update(car2=False)),
    ("Public school instead of international", lambda d: d.update(school="public")),
    ("Eating out EUR 500 a month less", lambda d: d.update(dine=max(0, d["dine"] - 500))),
    ("Travel EUR 1.000 a month less", lambda d: d.update(travel=max(0, d["travel"] - 1000))),
    ("Withdrawal rate 4.0%", lambda d: d.update(wr=4.0)),
    ("Withdrawal rate 3.0%", lambda d: d.update(wr=3.0)),
]


def dream_panel(p: dict[str, Any]) -> dict[str, Any]:
    """Calc + levers + presets side by side."""
    r = calc(p)
    levers = []
    for name, fn in DREAM_LEVERS:
        d = dict(p)
        fn(d)
        t = calc(d)["target"]
        levers.append({"label": name, "delta": t - r["target"], "target": t})
    presets = [{"key": k, "label": v["label"], **{x: calc(v)[x] for x in ("one_off", "running", "target")}}
               for k, v in PRESETS.items()]
    return {"params": p, "result": r, "levers": levers, "presets": presets}
