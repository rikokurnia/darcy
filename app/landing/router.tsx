import { dark, edge, ink, light, paper, green } from "./print";

const face =
  "M-207 -10 -19 -97 Q0 -105 19 -97 L207 -10 Q227 0 207 11 L19 102 Q0 111 -19 102 L-207 11 Q-227 0 -207 -10Z";
export function Chip() {
  return (
    <g
      transform="translate(506 350)"
      stroke={ink}
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <g className="chip-open">
        <path d={face} fill={dark} transform="translate(0 40)" />
        {[-1, 1].map((sign) => (
          <g key={sign} transform={"scale(" + sign + " 1)"}>
            {Array.from({ length: 10 }, (_, i) => (
              <g
                key={i}
                transform={
                  "translate(" + (28 + 19 * i) + " " + (132 - 9.1 * i) + ")"
                }
              >
                <path d="M-6 -8 7 -13 14 -3V21Q9 28 0 26L0 5Z" fill={dark} />
                <path d="M-6 -8 2 -11 9 0V23Q6 27 0 26V5Z" fill={light} />
              </g>
            ))}
          </g>
        ))}
        <path
          d="M-216 0V24Q-216 31 -206 36L-19 126Q0 135 19 126L206 36Q216 31 216 24V0Z"
          fill={edge}
        />
        <path d={face} fill={light} strokeDasharray="4 2" />
        <path d={face} fill={dark} transform="scale(.74 .66)" strokeWidth="6" />
        <path
          d={face}
          fill="none"
          stroke={paper}
          strokeDasharray="1 4"
          transform="scale(.69 .6)"
        />
        {[
          [-185, 1],
          [185, 1],
          [0, -83],
          [0, 86],
        ].map(([x, y]) => (
          <g key={x + "-" + y}>
            <ellipse cx={x} cy={y} rx="11" ry="6" fill={dark} />
            <ellipse cx={x} cy={y - 3} rx="10" ry="5" fill={light} />
            <path d={"M" + (x - 5) + " " + (y - 2) + "l10 -2"} />
          </g>
        ))}
        <g fill={paper} stroke="none" fontSize="35">
          <text y="-5">Model</text>
          <text y="29">router</text>
          <text x="-104" y="17" fontSize="46">
            &lt;
          </text>
          <text x="104" y="17" fontSize="46">
            &gt;
          </text>
        </g>
      </g>
    </g>
  );
}

const networks = ["Base", "Solana", "Arbitrum", "Polygon"];
const marks = ["", "SOL", "arbitrum-one", "polygon"];
const ends = [401, 481, 533, 618];
export function Networks() {
  return (
    <g className="net-open">
      <text x="489" y="26" fontSize="27">
        Provider networks
      </text>
      <path
        d="M241 64V43Q241 39 245 39H729Q733 39 733 43V64M405 39V64M569 39V64"
        fill="none"
        stroke={ink}
        strokeWidth="2"
      />
      {networks.map((name, i) => {
        const x = 241 + i * 164,
          end = ends[i];
        const d =
          "M" +
          x +
          " 172V201 C" +
          x +
          " 270 " +
          end +
          " 199 " +
          end +
          " 279V" +
          [299, 290, 280, 303][i];
        return (
          <g key={name}>
            <circle
              cx={x}
              cy="64"
              r="4"
              fill={paper}
              stroke={ink}
              strokeWidth="3"
            />
            {i === 0 ? (
              <rect x={x - 25} y="82" width="50" height="48" fill="#0000ff" />
            ) : (
              <image
                x={x - (i === 3 ? 29 : 40)}
                y={i === 3 ? 78 : 65}
                width={i === 3 ? 58 : 80}
                height={i === 3 ? 53 : 80}
                href={"/marks/" + marks[i] + ".svg"}
              />
            )}
            <text x={x} y="158" fontSize="27">
              {name}
            </text>
            <g fill="none" stroke={ink} strokeWidth="5">
              <path d={d} strokeDasharray="4 2" />
              <path
                d={d}
                stroke={paper}
                strokeWidth="1.5"
                strokeDasharray="2 4"
                className="bits"
              />
              <circle cx={x} cy="173" r="5" strokeWidth="3" fill={paper} />
              <circle
                cx={end}
                cy={[299, 290, 280, 303][i]}
                r="4"
                strokeWidth="2"
                fill={paper}
              />
            </g>
            <g
              className="chosen"
              data-default={i === 1}
              style={{ animationDelay: [-9, 0, -3, -6][i] + "s" }}
              fill="none"
              stroke={green}
            >
              <path d={d} strokeWidth="20" opacity=".25" />
              <path d={d} strokeWidth="9" />
              <path
                d={d}
                stroke={paper}
                strokeWidth="3"
                strokeDasharray="8 5"
                className="bits"
              />
              <circle cx={x} cy="173" r="5" fill={paper} strokeWidth="4" />
              <g transform={"translate(" + (x + (i < 2 ? 6 : -6)) + " 214)"}>
                <circle r="16" fill="#eaff7b" strokeWidth="4" />
                <circle r="14" stroke={ink} strokeWidth="2" />
                <path d="M-7 0 -2 5 8 -6" stroke={ink} strokeWidth="3" />
              </g>
            </g>
          </g>
        );
      })}
    </g>
  );
}
