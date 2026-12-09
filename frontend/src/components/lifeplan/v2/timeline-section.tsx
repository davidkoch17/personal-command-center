import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AXIS_PROPS,
  CHART_COLORS,
  CHART_SERIES,
  GRID_PROPS,
} from "@/components/charts/theme";
import { CockpitTooltip } from "@/components/charts/cockpit-tooltip";
import type { V2Result } from "@/hooks/useLifeplan";
import { NumField } from "../controls";
import { axisM, eurE, eurM } from "../format";
import {
  Card,
  DataTable,
  DetailsLink,
  Toggle,
  ageText,
  type V2SectionProps,
} from "./common";
import { PartnerCard } from "./partner-card";

const pts = (v: number) => (Math.round(v * 100) / 100).toLocaleString("de-DE");

const SHORT: Record<string, string> = {
  k100: "100k",
  k500: "500k",
  m1: "1m",
  free_today: "Free",
  free_then: "Free (then)",
  free_partner: "Free (she works)",
  house: "House",
  dream: "Dream",
};

/** Net worth line with milestone markers, ages 26-60 (or to 75). */
export function TimelineChart({
  result,
  toAge = 60,
  height = 340,
}: {
  result: V2Result;
  toAge?: number;
  height?: number;
}) {
  const rows = result.timeline.rows.filter((r) => r.age <= toAge);
  const showLiquid = result.timeline.purchases_on;
  // one marker per age; milestones hit in the same year share a label
  const marks: { key: string; age: number; label: string }[] = [];
  for (const m of result.timeline.milestones) {
    if (m.age == null || m.age > toAge) continue;
    const same = marks.find((x) => x.age === m.age);
    if (same) same.label += ` + ${SHORT[m.key] ?? m.key}`;
    else marks.push({ key: m.key, age: m.age, label: SHORT[m.key] ?? m.key });
  }
  marks.sort((a, b) => a.age - b.age);
  const target = result.timeline.params.dream as number;
  const maxNw = Math.max(...rows.map((r) => r.net_worth));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart
        data={rows}
        margin={{ top: 24, right: 16, left: 4, bottom: 0 }}
      >
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="age"
          type="number"
          domain={[26, toAge]}
          allowDecimals={false}
          tickCount={Math.floor((toAge - 26) / 2) + 1}
          {...AXIS_PROPS}
        />
        <YAxis tickFormatter={axisM} width={56} {...AXIS_PROPS} />
        <ReferenceLine y={0} stroke={CHART_COLORS.axis} strokeOpacity={0.5} />
        {target <= maxNw * 1.05 && (
          <ReferenceLine
            y={target}
            stroke={CHART_COLORS.success}
            strokeDasharray="6 4"
            label={{
              value: `dream target ${axisM(target)}`,
              position: "insideTopLeft",
              fill: CHART_COLORS.success,
              fontSize: 11,
            }}
          />
        )}
        <Tooltip
          content={<CockpitTooltip valueFormatter={eurE} />}
          labelFormatter={(a) => `Age ${a} (${2001 + Number(a)})`}
        />
        <Legend wrapperStyle={{ fontSize: 11, color: CHART_COLORS.axis }} />
        <Line
          dataKey="net_worth"
          name="Net worth"
          stroke={CHART_COLORS.accent}
          strokeWidth={2.5}
          dot={false}
          isAnimationActive={false}
        />
        {showLiquid && (
          <Line
            dataKey="liquid"
            name="Liquid (portfolio + cash)"
            stroke={CHART_SERIES[4]}
            strokeWidth={1.5}
            dot={false}
            isAnimationActive={false}
          />
        )}
        {marks.map((m, i) => {
          const row = rows.find((r) => r.age === m.age);
          if (!row) return null;
          return (
            <ReferenceDot
              key={m.key}
              x={m.age}
              y={row.net_worth}
              r={4}
              fill={CHART_COLORS.warning}
              stroke="none"
              label={(props: { viewBox?: { x?: number; y?: number } }) => {
                // stagger labels upwards (like the M6 page) so close milestones don't overlap
                const x = (props.viewBox?.x ?? 0) + 4;
                const y = props.viewBox?.y ?? 0;
                const lift = 14 + (i % 3) * 13;
                return (
                  <g>
                    <line
                      x1={x}
                      x2={x}
                      y1={y - 5}
                      y2={y - lift + 3}
                      stroke={CHART_COLORS.warning}
                      strokeWidth={1}
                    />
                    <text
                      x={x - 8}
                      y={y - lift}
                      fill={CHART_COLORS.warning}
                      fontSize={10}
                    >
                      {m.label}
                    </text>
                  </g>
                );
              }}
            />
          );
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Section 6: combined timeline and milestones (M6). */
export function TimelineSection({
  v2,
  setV2,
  pages,
  result,
}: V2SectionProps & { result: V2Result }) {
  const p = v2.plan;
  const tp = result.timeline.params;
  const setP = (k: string) => (v: unknown) => setV2(["plan", k], v);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Everything on one timeline: start values, career series, side
          business, company purchase, spending with lifestyle creep (spending =
          max(previous, today's spending - cut + creep x (net pay - starting net
          pay))), extra living cost by location, return after inflation.
        </p>
        <DetailsLink pages={pages} page="M6" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Spending and money">
            <NumField
              label="Cut per month from now"
              kind="eur"
              value={p.cut}
              onChange={setP("cut")}
            />
            <NumField
              label="Share of each raise into lifestyle"
              kind="pts"
              value={p.creep}
              onChange={setP("creep")}
            />
            <NumField
              label="Return after inflation"
              kind="pts"
              value={p.ret}
              onChange={setP("ret")}
            />
            <NumField
              label="Stop working at"
              kind="age"
              value={p.end_age}
              onChange={setP("end_age")}
            />
            <Toggle
              label="Buy the dream purchases at the Excel ages"
              hint="houses, cars, mortgage"
              checked={!!p.purchases}
              onChange={setP("purchases")}
            />
            <div className="mt-2 space-y-0.5 border-t border-border pt-2 text-[11px] text-text-label">
              <div className="flex justify-between">
                <span>Start net worth / spending</span>
                <span className="font-mono">
                  {eurE(tp.nw0)} / {eurE(tp.spend0)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Withdrawal rate / tax (Dream life)</span>
                <span className="font-mono">
                  {pts(tp.wr)} % / {pts(tp.wtax)} %
                </span>
              </div>
              <div className="flex justify-between">
                <span>Grünwald house price</span>
                <span className="font-mono">{eurM(tp.house_price)}</span>
              </div>
              <div className="flex justify-between">
                <span>Dream target</span>
                <span className="font-mono">{eurM(tp.dream)}</span>
              </div>
              <div className="flex justify-between">
                <span>Car now</span>
                <span className="font-mono">
                  {tp.car?.on ? eurE(tp.car.price) : "off"}
                </span>
              </div>
            </div>
          </Card>
          <PartnerCard v2={v2} setV2={setV2} />
        </div>
        <div className="space-y-4">
          <Card title="Net worth over age">
            <TimelineChart result={result} />
          </Card>
          <Card title="Milestones">
            <DataTable
              head={["Milestone", "Age", "Year"]}
              right={[1, 2]}
              rows={result.timeline.milestones.map((m) => [
                m.label,
                <b key="a">{ageText(m.age)}</b>,
                m.year ?? "–",
              ])}
            />
          </Card>
        </div>
      </div>
      <details className="panel">
        <summary className="cursor-pointer text-[11px] font-medium tracking-wider text-text-label">
          Year by year
        </summary>
        <DataTable
          className="mt-2"
          head={[
            "Age",
            "Year",
            "Role",
            "Gross",
            "Partner gross",
            "Partner net",
            "Net income",
            "Spending",
            "Net worth",
            "Events",
          ]}
          right={[3, 4, 5, 6, 7, 8]}
          rows={result.timeline.rows
            .filter((r) => r.age <= 60)
            .map((r) => [
              r.age,
              r.year,
              r.title || "–",
              eurE(r.gross),
              r.partner_gross ? eurE(r.partner_gross) : "–",
              r.partner_net ? eurE(r.partner_net) : "–",
              eurE(r.income),
              eurE(r.spending),
              <span key="n" className={r.warning ? "text-danger" : ""}>
                {eurM(r.net_worth)}
              </span>,
              [r.note, r.warning].filter(Boolean).join(", "),
            ])}
        />
      </details>
    </div>
  );
}
