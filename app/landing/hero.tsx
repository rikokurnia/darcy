import { Chip, Networks } from "./router";
import { ink, dark, light, edge, dots, paper } from "./print";

function Vault() {
  return (
    <g transform="translate(108 562)">
      <ellipse cy="150" rx="153" ry="62" fill="url(#shade)" />
      <rect
        x="-82"
        y="-114"
        width="164"
        height="32"
        rx="6"
        stroke={ink}
        fill={paper}
        strokeWidth="2"
      />
      <text y="-90" fontSize="23">
        USDC vault
      </text>
      <g stroke={ink} strokeWidth="2">
        <path d="M0 -82V-43" />
        {Array.from({ length: 7 }, (_, i) => (
          <g key={i} transform={"translate(0 " + (145 - i * 23) + ")"}>
            <path
              d="M-105 -22V0A105 44 0 0 0 105 0V-22"
              fill={i % 2 ? dark : edge}
            />
            <ellipse
              rx="105"
              ry="44"
              cy="-22"
              fill={light}
              strokeDasharray="3 2"
            />
          </g>
        ))}
        <ellipse rx="83" ry="32" cy="-13" fill={dark} />
        <ellipse rx="73" ry="27" cy="-8" fill={light} />
        <circle cy="-59" r="5" fill={paper} strokeWidth="3" />
        <path
          d="M-58 48Q0 65 58 48V143Q0 162 -58 143Z"
          fill={paper}
          strokeWidth="4"
        />
        {[-1, 1].map((s) => (
          <g transform={"scale(" + s + " 1)"} key={s}>
            <path d="M55 16 73 10 85 21V163L67 173V30Z" fill={light} />
            {[34, 75, 115, 156].map((y) => (
              <circle key={y} cx="76" cy={y} r="3" fill={edge} />
            ))}
          </g>
        ))}
      </g>
      <text y="5" fontSize="53" transform="scale(1 .68) translate(0 -5)">
        ($)
      </text>
      <image href="/marks/XLM.svg" x="-34" y="55" width="68" height="68" />
      <text fontFamily="Inter Variable" y="139" fontSize="25">
        Stellar
      </text>
    </g>
  );
}

function Receipt() {
  const sheet =
    "M369 444 C313 509 427 595 352 786 Q347 796 368 796 " +
    "q7 -16 14 0h14 ".repeat(12) +
    "C767 738 740 542 677 493L617 419Z";
  return (
    <g>
      <ellipse cx="543" cy="786" rx="243" ry="30" fill="url(#shade)" />
      <path d={sheet} transform="translate(-9 5)" fill={dots} />
      <path
        d={sheet}
        fill={paper}
        stroke={ink}
        strokeWidth="2"
        strokeDasharray="5 2"
      />
      <path d={sheet} fill={dots} opacity=".22" />
      <ellipse cx="500" cy="469" rx="187" ry="67" fill="url(#halo)" />
      <g fill="#80ca00" fontSize="12" className="output">
        {Array.from({ length: 16 }, (_, i) => (
          <text
            key={i}
            x={428 + i * 11}
            y={467 + (i % 4) * 6}
            writingMode="vertical-rl"
          >
            10{i % 2}1
          </text>
        ))}
      </g>
      <text x="538" y="548" fontSize="23">
        Example · 1M tokens
      </text>
      <path
        d="M399 565H696"
        stroke={ink}
        strokeWidth="2"
        strokeDasharray="6 4"
      />
      <path d="M405 672H721" stroke={ink} strokeWidth="3" />
      <rect
        x="404"
        y="692"
        width="321"
        height="44"
        rx="6"
        fill="url(#type-lime)"
        className="total"
      />
      {["Token cost", "Yield applied", "You pay"].map((label, i) => (
        <g
          key={label}
          fontSize={i === 2 ? 34 : 25}
          transform={"translate(0 " + [605, 649, 724][i] + ")"}
        >
          <text textAnchor="start" x={410 + i * 3}>
            {label}
          </text>
          <text textAnchor="end" x={709 + i * 4}>
            {["$0.10", "−$0.02", "$0.08"][i]}
          </text>
        </g>
      ))}
    </g>
  );
}

export function HeroArt() {
  return (
    <svg
      viewBox="-20 0 840 824"
      className="diagram machine"
      role="img"
      aria-label="The model router compares Base, Solana, Arbitrum and Polygon. In this example, two cents of Stellar vault yield reduce the cost of one million tokens from ten cents to eight."
    >
      <defs>
        <pattern
          id="grid-paper"
          patternUnits="userSpaceOnUse"
          width="112"
          height="61"
        >
          <path
            d="M0 0 112 61M0 61 112 0"
            fill="none"
            stroke="#488888"
            strokeDasharray="1 5"
          />
        </pattern>
        <radialGradient id="fade">
          <stop offset=".62" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="mesh">
          <ellipse cx="408" cy="430" rx="594" ry="514" fill="url(#fade)" />
        </mask>
        <clipPath id="flow">
          <rect x="191" y="624" width="189" height="36" />
        </clipPath>
      </defs>
      <rect
        x="-200"
        width="1220"
        height="865"
        mask="url(#mesh)"
        fill="url(#grid-paper)"
        opacity=".65"
      />
      <g className="receipt-open">
        <Receipt />
      </g>
      <Chip />
      <Networks />
      <g className="vault-open">
        <Vault />
        <g clipPath="url(#flow)" fill="#76c400" fontSize="13" letterSpacing="2">
          <rect
            x="191"
            y="630"
            width="199"
            height="27"
            fill="#efffba"
            opacity=".9"
          />
          <g className="yield-flow">
            {[0, 1].map((n) => (
              <text
                key={n}
                x="250"
                y={641 + 13 * n}
                textLength="480"
                lengthAdjust="spacingAndGlyphs"
              >
                {(n ? "001101101001" : "110010001011").repeat(4)}
              </text>
            ))}
          </g>
        </g>
        <path d="M376 638H390V630L407 644 390 656V649H376Z" fill="#a2ec00" />
      </g>
    </svg>
  );
}
