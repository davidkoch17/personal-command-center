import { useEffect, useState } from "react";
import type { V2Inputs } from "@/hooks/useLifeplan";
import { NumField } from "../controls";
import { Card, Toggle } from "./common";

/** Defaults mirror modules/lifeplan/partner.py PARTNER_DEFAULTS. */
const DEFAULTS = {
  on: true,
  together: 28,
  married: 30,
  gross: 60000,
  growth: 3,
  stop_age: null as number | null,
  kids: [31, 33] as (number | null)[],
  pt_share: 60,
  pt_until: 10,
  cost: 1800,
  kid_cost: 0,
};

/** Age field that may be empty (empty = no child). Commits on blur / Enter. */
function OptionalAge({
  value,
  onChange,
  label,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value == null ? "" : String(value));
  }, [value, focused]);
  const commit = () => {
    const t = text.trim();
    if (t === "") {
      if (value != null) onChange(null);
      return;
    }
    const n = Math.round(Number(t.replace(",", ".")));
    if (Number.isFinite(n) && n > 0 && n !== value) onChange(n);
    else setText(value == null ? "" : String(value));
  };
  return (
    <div className="relative">
      <input
        aria-label={label}
        inputMode="numeric"
        placeholder="none"
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="h-8 w-full rounded-sm border border-border bg-bg px-2 pr-6 text-right font-mono text-xs text-text placeholder:text-text-disabled focus-visible:border-border-focus focus-visible:outline-none"
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-text-label">
        y
      </span>
    </div>
  );
}

/** Partner income dials (plan.partner). Ages are David's age. */
export function PartnerCard({
  v2,
  setV2,
}: {
  v2: V2Inputs;
  setV2: (path: (string | number)[], value: unknown) => void;
}) {
  const pp = { ...DEFAULTS, ...(v2.plan?.partner ?? {}) };
  const set = (k: string) => (v: unknown) => setV2(["plan", "partner", k], v);
  const kids: (number | null)[] = [pp.kids?.[0] ?? null, pp.kids?.[1] ?? null];
  const setKid = (i: number) => (v: number | null) => {
    const next = [...kids];
    next[i] = v;
    setV2(["plan", "partner", "kids"], next);
  };
  const endAge = v2.plan?.end_age ?? 55;
  const stopAge = pp.stop_age ?? endAge;
  const off = !pp.on;
  return (
    <Card title="Partner">
      <Toggle
        label="Partner income in the plan"
        checked={!!pp.on}
        onChange={set("on")}
      />
      <div className={off ? "pointer-events-none opacity-50" : undefined}>
        <NumField
          label="Shared budget from age"
          hint="your age"
          kind="age"
          value={pp.together}
          onChange={set("together")}
        />
        <NumField
          label="Married from age"
          hint="splitting"
          kind="age"
          value={pp.married}
          onChange={set("married")}
        />
        <NumField
          label="Her gross salary per year at start"
          kind="eur"
          value={pp.gross}
          onChange={set("gross")}
        />
        <NumField
          label="Raise per year"
          hint="today's money"
          kind="pts"
          value={pp.growth}
          onChange={set("growth")}
        />
        <NumField
          label="She stops working at"
          hint={
            pp.stop_age == null ? (
              "same as you"
            ) : (
              <button
                type="button"
                className="underline decoration-dotted"
                onClick={() => set("stop_age")(null)}
              >
                same as you
              </button>
            )
          }
          kind="age"
          value={stopAge}
          onChange={set("stop_age")}
        />
        <label className="grid grid-cols-[1fr_52px_52px] items-center gap-1.5 py-0.5">
          <span className="text-xs text-text-secondary">
            Children at your age
            <span className="ml-1 text-[10px] text-text-label">
              empty = none
            </span>
          </span>
          <OptionalAge
            label="First child at age"
            value={kids[0]}
            onChange={setKid(0)}
          />
          <OptionalAge
            label="Second child at age"
            value={kids[1]}
            onChange={setKid(1)}
          />
        </label>
        <NumField
          label="Part time after parental leave"
          kind="pts"
          value={pp.pt_share}
          onChange={set("pt_share")}
        />
        <NumField
          label="Part time until the youngest is"
          kind="age"
          value={pp.pt_until}
          onChange={set("pt_until")}
        />
        <NumField
          label="Her extra living cost per month"
          kind="eur"
          value={pp.cost}
          onChange={set("cost")}
        />
        <NumField
          label="Cost per child per month"
          hint="0 = like today's plan"
          kind="eur"
          value={pp.kid_cost}
          onChange={set("kid_cost")}
        />
        <p className="mt-2 border-t border-border pt-2 text-[10px] leading-snug text-text-label">
          Net pay for Germany with statutory health insurance; splitting from
          the wedding while you live in Germany, else her net at your location.
          Parental leave year: no salary and no Elterngeld (household income
          above EUR 175k). Child benefit EUR 259 a month per child up to 17.
          "Free" counts her living cost as household spending.
        </p>
      </div>
    </Card>
  );
}
