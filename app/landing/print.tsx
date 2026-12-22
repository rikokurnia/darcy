export const ink = "#032e31",
  paper = "#fffdf2",
  green = "#9af400";
export const dark = "url(#type-dark)",
  light = "url(#type-light)",
  edge = "url(#type-edge)",
  dots = "url(#type-dots)";

export function Print() {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute", width: 0, height: 0 }}
      aria-hidden="true"
    >
      <defs>
        {[
          ["dark", ink, "#e9f5d9", ":·;:+·", "·:+·:;"],
          ["edge", paper, ink, "#|8!|#", "|;0#|:"],
          ["light", paper, ink, ".  : ·", "  ·  ."],
          ["dots", "transparent", ink, "· . · ", " . · ."],
          ["lime", "#daff45", "#68bf00", "+/0·:1", "·:#01+"],
        ].map(([id, bg, fg, a, b]) => (
          <pattern
            key={id}
            id={"type-" + id}
            width="24"
            height="12"
            patternUnits="userSpaceOnUse"
          >
            <rect width="24" height="12" fill={bg} />
            <text
              fontFamily="monospace"
              fontWeight="700"
              fill={fg}
              fontSize="6.5"
              letterSpacing="0"
              xmlSpace="preserve"
            >
              <tspan x="0" y="5">
                {a}
              </tspan>
              <tspan x="0" y="11">
                {b}
              </tspan>
            </text>
          </pattern>
        ))}
        <radialGradient id="halo">
          <stop stopColor="#c2ff00" />
          <stop offset="1" stopColor="#caff00" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="shade">
          <stop stopColor={ink} stopOpacity=".85" />
          <stop offset="1" stopColor={ink} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="brand-green" x2="1" y2=".4">
          <stop stopColor="#00ab70" />
          <stop offset="1" stopColor="#bdff00" />
        </linearGradient>
        <linearGradient id="brand-fold" x2="1" y2=".55">
          <stop stopColor="#007347" />
          <stop offset="1" stopColor="#77ec00" />
        </linearGradient>
      </defs>
    </svg>
  );
}
export function Logo() {
  return (
    <a className="darcy-logo" href="#top">
      <svg viewBox="0 0 68 50" aria-hidden="true">
        {[0, 180].map((angle) => (
          <g key={angle} transform={"rotate(" + angle + " 34 25)"}>
            <path fill="url(#brand-fold)" d="M0 17 28 34 13 44 0 36Z" />
            <path fill="url(#brand-green)" d="M0 17 30 0 44 9 0 36Z" />
          </g>
        ))}
      </svg>
      Darcy
    </a>
  );
}
export function Rings() {
  return (
    <g fill="none" stroke={ink} strokeDasharray="1 4">
      {Array.from({ length: 11 }, (_, i) => (
        <ellipse
          key={i}
          rx={52 + 6 * i}
          ry={12 + i * 2.45}
          opacity={1 - i * 0.064}
          strokeWidth={i % 3 === 0 ? 2 : 1}
        />
      ))}
    </g>
  );
}
