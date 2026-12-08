"""Net pay by country for the Lebensplan v2 career model (port of M4 / M6).

All functions take gross pay in EUR per year and return net pay in EUR per
year. Approximations for planning, not tax advice. No I/O.
"""
from __future__ import annotations

import math

from modules.lifeplan.model import income_tax_2026

# Germany 2026
DE_SOCIAL_RATE = 0.106          # pension 9.3% + unemployment 1.3%
DE_BBG = 101_400.0              # contribution ceiling pension / unemployment
DE_PKV_OWN = 5_500.0            # private health insurance, own share per year
DE_PKV_DEDUCTIBLE = 4_500.0     # deductible part of the PKV premium
DE_WERBUNGSKOSTEN = 1_230.0
DE_SOLI_THRESHOLD = 20_350.0

# UK 2026/27
EUR_PER_GBP = 1.17
UK_ALLOWANCE = 12_570.0
UK_TAPER_FROM = 100_000.0
UK_BANDS = ((50_270.0, 0.20), (125_140.0, 0.40), (math.inf, 0.45))
UK_NI_MAIN, UK_NI_UPPER = 0.08, 0.02

# Carry tax by location
CARRY_TAX = {"de": 0.285, "uk": 0.326, "ch": 0.285, "ae": 0.0}

# Zurich approximation (M6): average income tax rate by taxable income
CH_RATE_POINTS = (
    (0.0, 0.0), (100_000.0, 0.11), (200_000.0, 0.19), (300_000.0, 0.235),
    (500_000.0, 0.28), (1_000_000.0, 0.315), (3_000_000.0, 0.34),
)


def income_tax_de(zve: float) -> float:
    """§32a EStG 2026 on taxable income, floored to full euros (as in M4)."""
    return income_tax_2026(math.floor(max(0.0, zve)))


def soli_de(tax: float) -> float:
    """Solidarity surcharge with the 2026 exemption zone."""
    return max(0.0, min(0.055 * tax, 0.119 * (tax - DE_SOLI_THRESHOLD)))


def net_de(gross: float) -> float:
    """Germany: income tax, soli, pension/unemployment to the cap, PKV own share."""
    if not gross:
        return 0.0
    social = DE_SOCIAL_RATE * min(gross, DE_BBG)
    tax = income_tax_de(gross - social - DE_PKV_DEDUCTIBLE - DE_WERBUNGSKOSTEN)
    return gross - social - DE_PKV_OWN - tax - soli_de(tax)


def net_uk(gross: float) -> float:
    """UK 2026/27: bands, personal allowance taper, National Insurance."""
    if not gross:
        return 0.0
    p = gross / EUR_PER_GBP
    allowance = UK_ALLOWANCE
    if p > UK_TAPER_FROM:
        allowance = max(0.0, UK_ALLOWANCE - (p - UK_TAPER_FROM) / 2)
    tax, prev = 0.0, 0.0
    for limit, rate in ((allowance, 0.0),) + UK_BANDS:
        if p > prev:
            tax += (min(p, limit) - prev) * rate
        prev = max(prev, limit)
    ni = max(0.0, min(p, 50_270.0) - UK_ALLOWANCE) * UK_NI_MAIN + max(0.0, p - 50_270.0) * UK_NI_UPPER
    return (p - tax - ni) * EUR_PER_GBP


def net_ch(gross: float) -> float:
    """Zurich approximation from M6: social ~12%, interpolated average tax rate."""
    if not gross:
        return 0.0
    social = 0.064 * gross + 0.06 * min(gross, 300_000.0)
    taxable = max(0.0, gross - social - 5_000.0)
    rate = CH_RATE_POINTS[-1][1]
    for (a, ra), (b, rb) in zip(CH_RATE_POINTS, CH_RATE_POINTS[1:]):
        if taxable <= b:
            rate = ra + (rb - ra) * (taxable - a) / (b - a)
            break
    return gross - social - taxable * rate


def net_ae(gross: float) -> float:
    """Dubai: no income tax for employees."""
    return float(gross or 0.0)


def net(gross: float, loc: str) -> float:
    """Net pay for a location code: ``de`` | ``uk`` | ``ch`` | ``ae``."""
    if not gross:
        return 0.0
    return {"uk": net_uk, "ch": net_ch, "ae": net_ae}.get(loc, net_de)(gross)


def carry_tax(loc: str) -> float:
    """Tax rate on carry for a location (Germany if unknown)."""
    return CARRY_TAX.get(loc, CARRY_TAX["de"])
