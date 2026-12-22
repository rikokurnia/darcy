"use client";
import { useEffect, useRef } from "react";

// Each row is a contour, projected toward the viewer as depth increases.
const W = 1440,
  H = 360;
const road =
  "M825 156 C745 175 984 155 953 185 S1230 206 1005 227 S534 295 270 249 S70 252 -12 260";
const peaks = [
  [
    [60, 105, 190],
    [552, 99, 170],
    [1000, 145, 190],
    [1330, 102, 144],
  ],
  [
    [155, 130, 235],
    [330, 189, 327],
    [1248, 190, 314],
  ],
  [
    [100, 78, 240],
    [490, 66, 214],
    [860, 65, 262],
    [1436, 85, 200],
  ],
  [
    [-10, 97, 255],
    [278, 51, 177],
    [536, 101, 276],
    [739, 78, 207],
    [1091, 61, 264],
    [1473, 171, 280],
  ],
];
function paint(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d")!;
  c.scale(2, 2);
  let seed = 71;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const texture = ".,':;i1+*#%0";
  peaks.forEach((ridge, layer) => {
    const base = [176, 222, 277, 363][layer];
    const stride = layer < 1 ? 3 : 4;
    const height = (x: number, z: number) => {
      let h = 0;
      for (const [center, alt, width] of ridge) {
        const d = Math.abs(x - center + Math.sin(z * 5 + center) * z * 45);
        h = Math.max(h, alt * Math.exp((-d / width) * 1.53));
      }
      const crags =
        Math.sin(x * 0.044 + z * 3) +
        0.55 * Math.sin(x * 0.142 - z * 8) +
        0.34 * Math.cos(x * 0.29 + z * 16) +
        0.22 * Math.sin(x * 0.73 + z * 29);
      return (
        base +
        z * 40 -
        (1 - z) * h * (1 + crags * 0.036) +
        8 * Math.sin(x * 0.019 + z * 8)
      );
    };
    c.font = "bold " + (stride + 3) + "px monospace";
    for (let row = 0; row < 38; row++) {
      const z = row / 38;
      c.fillStyle = layer === 0 ? "#155151" : "#003938";
      c.beginPath();
      c.moveTo(-4, H);
      for (let x = -4; x < W + 8; x += stride) c.lineTo(x, height(x, z));
      c.lineTo(W + 8, H);
      c.fill();
      for (let x = -2; x < W + 4; x += stride) {
        const y = height(x, z);
        const slope = (height(x - 5, z) - height(x + 5, z)) * 0.12;
        const light = Math.min(
          1,
          Math.max(
            0,
            0.25 + slope + rand() * 0.6 - z * 0.36 + (row < 2 ? 0.45 : 0),
          ),
        );
        c.fillStyle =
          light > 0.8
            ? "#fffad7"
            : light > 0.58
              ? "#cbebbc"
              : light > 0.35
                ? "#70ae98"
                : "#257570";
        c.globalAlpha = (layer === 0 ? 0.62 : 1) * (0.63 + 0.37 * rand());
        c.fillText(
          texture[Math.floor(light * 10 + rand())],
          x + rand() * 2,
          y + rand() * 2,
        );
      }
      c.globalAlpha = 1;
    }
    if (layer === 2) {
      const path = new Path2D(road);
      c.strokeStyle = "#dfff39";
      c.lineWidth = 4;
      c.setLineDash([2, 4]);
      c.shadowColor = "#b9ff00";
      c.shadowBlur = 14;
      c.stroke(path);
      c.shadowBlur = 0;
    }
  });
}

export function Landscape() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          canvas.width = W * 2;
          paint(canvas);
          observer.disconnect();
        }
      },
      { rootMargin: "500px" },
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="terrain" aria-hidden="true">
      <canvas ref={ref} width={W * 2} height={H * 2} />
      <svg viewBox="0 0 1440 360">
        <path
          d={road}
          className="pulses"
          stroke="#faffac"
          strokeLinecap="round"
          strokeWidth="6"
          strokeDasharray="1 121"
          fill="none"
        />
      </svg>
    </div>
  );
}
