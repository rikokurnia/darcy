import { Rings, ink, light, dark, paper, edge } from "./print";

function Wallet() {
  return (
    <g transform="translate(59 49) skewY(-17)" stroke={ink} strokeWidth="2">
      <path
        d="M0 8Q0 -12 17 -13H84Q98 -13 98 1V89Q98 105 82 106H15Q0 105 0 92Z"
        fill={edge}
      />
      <rect x="7" y="-7" width="86" height="50" rx="8" fill={dark} />
      <path
        d="M0 4Q3 15 20 16H103Q117 16 117 29V101Q117 114 104 114H20Q0 110 0 91Z"
        fill={light}
      />
      <rect x="11" y="21" width="101" height="87" rx="10" fill={dark} />
      <rect
        x="17"
        y="27"
        width="89"
        height="75"
        rx="7"
        fill="none"
        stroke={paper}
        strokeDasharray="2 3"
      />
      <text x="56" y="78" fontSize="32" fill={paper} stroke="none">
        ($)
      </text>
      <rect x="88" y="48" width="36" height="29" rx="7" fill={light} />
      <circle cx="99" cy="62" r="6" fill={dark} />
    </g>
  );
}

export function Terminal({ request = false }) {
  return (
    <g
      transform={
        request
          ? "translate(25 40) scale(1.25 .85)"
          : "translate(50 47) skewY(-15)"
      }
      stroke={ink}
      strokeWidth="2"
    >
      <rect width="128" height="104" y="5" rx="14" fill={edge} />
      <rect width="128" height="104" x="5" rx="14" fill={light} />
      {[19, 30, 41].map((x) => (
        <circle key={x} cx={x} cy="14" r="3" fill={dark} />
      ))}
      <rect x="12" y="25" width="114" height="72" rx="7" fill={dark} />
      {request ? (
        <text
          fill={paper}
          fontSize="17"
          x="69"
          y="67"
          textLength="97"
          lengthAdjust="spacingAndGlyphs"
          stroke="none"
        >
          &gt; API request
        </text>
      ) : (
        <g stroke="#e4ff98" strokeWidth="5" fill="none">
          <path d="M29 46 42 57 29 67" />
          <path className="prompt" d="M51 67H73" />
        </g>
      )}
    </g>
  );
}

function Slip() {
  return (
    <g transform="translate(56 6) rotate(8)" stroke={ink} strokeWidth="1.7">
      <path d="M93 25Q130 -24 146 25V36H102Z" fill={edge} />
      <path
        d="M0 134C24 123 6 1 44 1H127C94 3 113 132 86 134L79 129 72 134 65 129 58 134 51 129 44 134 37 129 30 134 23 129 16 134 9 129Z"
        fill={light}
      />
      <g transform="translate(67 11) skewX(-6)" fontSize="11" stroke="none">
        <text y="8">+#%*=↗</text>
        <path
          d="M-33 25H31M-33 39H31M-33 53H31M-33 67H31"
          stroke={ink}
          strokeWidth="3"
          strokeDasharray="27 3 10 6 4 4 8 2"
        />
        <text y="103" fontSize="23">
          ($)
        </text>
      </g>
    </g>
  );
}
const steps = [
  ["Fund your vault", "Deposit USDC on Stellar.", Wallet],
  ["Connect your agent", "Set a budget and create an API key.", Terminal],
  ["Pay per token", "Review usage and costs in your vault.", Slip],
] as const;
export function Steps() {
  return (
    <section className="how frame" id="how">
      <h2>How it works</h2>
      <div className="journey">
        <Stream id="tokens" />
        {steps.map(([title, description, Drawing], i) => (
          <div className="milestone" key={title}>
            <svg viewBox="0 0 230 181" className="diagram" aria-hidden="true">
              <g transform="translate(115 143)">
                <Rings />
                <ellipse rx="93" ry="22" fill="url(#shade)" />
              </g>
              <g className="hovering" style={{ animationDelay: -i + "s" }}>
                <Drawing />
              </g>
            </svg>
            <div>
              <h3>
                <span>0{i + 1}</span>
                {title}
              </h3>
              <p>{description}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Stream({ id }: { id: string }) {
  return (
    <svg
      className={"diagram stream " + id}
      viewBox="0 0 1200 180"
      aria-hidden="true"
    >
      <defs>
        <path
          id={id}
          pathLength="1200"
          d={
            id === "tokens"
              ? "M-80 115Q55 15 173 75T376 72T568 65T779 80T973 69T1280 19"
              : "M-80 137 Q76 -9 251 73 T475 109 T659 101 T926 144 T1290 16"
          }
        />
      </defs>
      {[-36, -20, 0, 20, 36].map((y) => (
        <g key={y} transform={"translate(0 " + y + ")"}>
          {y === 0 ? (
            <>
              <text fontSize="13" fill="#56a500">
                <textPath href={"#" + id}>
                  {"· + > # % ⟩ ~ = + 1 * 0 ".repeat(12)}
                </textPath>
              </text>
              <use
                href={"#" + id}
                className="pulses"
                stroke="#92e700"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray="1 121"
                fill="none"
              />
            </>
          ) : (
            <use
              href={"#" + id}
              stroke={y > 0 ? "#39b799" : "#89cd0a"}
              strokeWidth={Math.abs(y) === 20 ? 4 : 2}
              strokeDasharray="1 6"
              fill="none"
              opacity=".65"
              className="bits"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
