"use client";

import { formatUsdc } from "../../lib/usdc";
import { useId, useState } from "react";

type Receipt = { createdAt: string; userYieldUsedUsdc: string };

const day = 86_400_000;
const dateLabel = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function dailyYield(receipts: Receipt[]) {
  const amounts = new Map<number, number>();
  for (const receipt of receipts) {
    const time = Date.parse(receipt.createdAt);
    const amount = Number(receipt.userYieldUsedUsdc);
    if (!Number.isFinite(time) || !Number.isFinite(amount) || amount <= 0)
      continue;
    const utcDay = Math.floor(time / day);
    amounts.set(utcDay, (amounts.get(utcDay) ?? 0) + amount);
  }
  return [...amounts].sort(([left], [right]) => left - right);
}

export default function YieldChart({
  receipts,
  status,
}: {
  receipts: Receipt[];
  status: "loading" | "unavailable" | "ready";
}) {
  const id = useId();
  const [hoveredDate, setHoveredDate] = useState<number | null>(null);
  const daily = dailyYield(receipts);
  if (status === "unavailable" || !daily.length) {
    return (
      <p className="yield-chart-empty" role="status">
        {status === "loading"
          ? "Loading yield history…"
          : status === "unavailable"
            ? "Yield history is unavailable."
            : "No yield applied in recent receipts."}
      </p>
    );
  }

  const firstDay = daily[0][0];
  const lastDay = daily[daily.length - 1][0];
  const total = daily.reduce((sum, [, amount]) => sum + amount, 0);
  const firstDate = dateLabel.format(firstDay * day);
  const lastDate = dateLabel.format(lastDay * day);
  const baseline = 75;
  let accumulated = 0;
  const points = daily.map(([date, amount]) => {
    accumulated += amount;
    return {
      date,
      amount,
      total: accumulated,
      x:
        firstDay === lastDay
          ? 120
          : 12 + ((date - firstDay) / (lastDay - firstDay)) * 216,
      y: baseline - (accumulated / total) * 59,
    };
  });

  const first = points[0];
  const last = points[points.length - 1];
  const activePoint =
    points.find((p) => p.date === hoveredDate) ?? last;
  const stroke =
    `M${first.x} ${baseline}` + points.map(({ x, y }) => `H${x}V${y}`).join("");
  const fill = `${stroke}V${baseline}Z`;

  return (
    <figure className="yield-chart" onMouseLeave={() => setHoveredDate(null)}>
      <figcaption id={`${id}-caption`}>
        Cumulative yield from recent receipts
      </figcaption>
      <svg
        viewBox="0 0 240 82"
        role="img"
        aria-labelledby={`${id}-caption ${id}-summary`}
      >
        <title id={`${id}-summary`}>
          {`${formatUsdc(total)} USDC applied to inference. ${firstDate}${firstDay === lastDay ? "" : ` to ${lastDate}`}, UTC.`}
        </title>
        <defs>
          <pattern
            id={`${id}-dots`}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="2" cy="2" r="1" fill="var(--lime)" opacity="0.7" />
          </pattern>
        </defs>
        <path className="yield-chart-baseline" d={`M0 ${baseline}H240`} />
        {firstDay === lastDay ? (
          <rect
            x="102"
            y={first.y}
            width="36"
            height={baseline - first.y}
            fill={`url(#${id}-dots)`}
          />
        ) : (
          <path d={fill} fill={`url(#${id}-dots)`} />
        )}
        <path className="yield-chart-line" d={stroke} />
        {points.map((point) => {
          const isActive = point.date === activePoint.date;
          return (
            <g key={point.date}>
              <circle
                cx={point.x}
                cy={point.y}
                r={isActive ? 5 : 3}
                fill={isActive ? "#ffffff" : "var(--lime)"}
                stroke="#00393e"
                strokeWidth="1.2"
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setHoveredDate(point.date)}
                onFocus={() => setHoveredDate(point.date)}
                tabIndex={0}
              >
                <title>{`${dateLabel.format(point.date * day)}: +${formatUsdc(point.amount)} USDC (${formatUsdc(point.total)} USDC cumulative)`}</title>
              </circle>
              <circle
                cx={point.x}
                cy={point.y}
                r={12}
                fill="transparent"
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setHoveredDate(point.date)}
              />
            </g>
          );
        })}
      </svg>
      <div className="yield-tooltip" role="status" aria-live="polite">
        <strong>{dateLabel.format(activePoint.date * day)}</strong>
        <span>
          +{formatUsdc(activePoint.amount)} USDC · Total {formatUsdc(activePoint.total)} USDC
        </span>
      </div>
      <div className="yield-chart-dates" aria-hidden="true">
        <time>{firstDate}</time>
        {firstDay !== lastDay && <time>{lastDate}</time>}
      </div>
      <details className="yield-chart-values">
        <summary>Daily values</summary>
        <dl>
          {points.map(({ date, amount }) => (
            <div key={date}>
              <dt>{dateLabel.format(date * day)}</dt>
              <dd>{formatUsdc(amount)} USDC</dd>
            </div>
          ))}
        </dl>
      </details>
    </figure>
  );
}
