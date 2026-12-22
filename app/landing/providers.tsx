import { Terminal } from "./steps";
import { ink, paper, green } from "./print";
import { ArrowUpRight } from "lucide-react";

const providers = [
  ["BlockRun", "blockrun.png"],
  ["Venice AI", "venice.png"],
  ["LibertAI", "libertai.ico"],
];
export function Providers() {
  return (
    <section className="frame partners" id="providers">
      <div className="partner-copy">
        <h2>
          One model,
          <br />
          multiple providers.
        </h2>
        <p>
          Darcy compares routes for the same model within your spending limits.
        </p>
        <a href="/models">
          Explore providers <ArrowUpRight />
        </a>
      </div>
      <svg
        viewBox="0 0 638 325"
        className="diagram"
        role="img"
        aria-label="An API request routed between BlockRun, Venice AI and LibertAI"
      >
        <g transform="translate(208 167)">
          <ellipse rx="135" ry="56" fill="url(#shade)" />
          {Array.from({ length: 19 }, (_, i) => (
            <ellipse
              key={i}
              rx={80 + i * 12}
              ry={32 + i * 6}
              stroke={i % 2 ? ink : "#4baf42"}
              fill="none"
              strokeDasharray={i % 3 ? "1 5" : "2 5"}
              strokeWidth={i % 3 ? 2 : 4}
              opacity={0.9 - i * 0.04}
              className={i % 3 === 0 ? "bits" : undefined}
            />
          ))}
          {[-134, -108, 102, 130].map((y, i) => (
            <text y={y} key={i} fill="#63b600" fontSize="13">
              {"· % + > # / + = › ".repeat(2)}
            </text>
          ))}
        </g>
        {providers.map(([name, file], i) => {
          const y = 73 + 82 * i;
          const route =
            "M281 " +
            (153 + i * 9) +
            " C410 " +
            (153 + i * 9) +
            " 381 " +
            y +
            " 480 " +
            y;
          return (
            <g key={name}>
              <path
                d={route}
                stroke={ink}
                strokeDasharray="2 2"
                strokeWidth="4"
                fill="none"
              />
              <circle
                cx="480"
                cy={y}
                r="5"
                stroke={ink}
                strokeWidth="3"
                fill={paper}
              />
              <g
                className="chosen offer"
                data-default={i === 1}
                style={{ animationDelay: [-6, 0, -3][i] + "s" }}
              >
                <path
                  d={route}
                  fill="none"
                  stroke={green}
                  opacity=".35"
                  strokeWidth="15"
                />
                <path d={route} fill="none" stroke="#7fd600" strokeWidth="7" />
                <path
                  d={route}
                  fill="none"
                  stroke={paper}
                  strokeWidth="3"
                  strokeDasharray="4 3"
                  className="bits"
                />
                <circle
                  cx="480"
                  cy={y}
                  r="7"
                  stroke="#9bec00"
                  strokeWidth="5"
                  fill={ink}
                />
              </g>
              <image
                href={"/marks/" + file}
                x="501"
                y={y - 17}
                width="34"
                height="34"
                style={{ mixBlendMode: "multiply" }}
              />
              <text
                x="542"
                y={y + 6}
                fontFamily="Inter Variable"
                fontSize="18"
                textAnchor="start"
              >
                {name}
              </text>
            </g>
          );
        })}
        <g transform="translate(98 79)">
          <Terminal request />
        </g>
      </svg>
    </section>
  );
}
