import { useId } from "react";
import { VaultMark } from "./VaultMark";
import { Interference } from "./Interference";

// Each rail has its own ignition point along the path and its own delay.
// The beam travels both ways from that point, never moving a whole glyph.
const letters = {
  V: [
    ["M4 -3 32 86 Q43 106 54 86 L82 -3", 0.68, 0],
    ["M16 -3 43 79 70 -3", 0.14, 0.21],
  ],
  A: [
    ["M69 103 97 14 Q108 -6 119 14 L147 103", 0.19, 0.06],
    ["M81 103 108 21 135 103", 0.54, 0.33],
    ["M92 80H125", 0.6, 0.08],
    ["M88 92H129", 0.3, 0.46],
  ],
  U: [
    ["M151 -3 V63 Q151 95 186 95 T221 63 V-3", 0.02, 0.02],
    ["M163 -3 V63 Q163 83 186 83 T209 63 V-3", 0.69, 0.14],
  ],
  L: [
    ["M236 -3 V68 Q236 95 263 95 H299", 0.96, 0.19],
    ["M248 -3 V68 Q248 83 263 83 H299", 0.22, 0],
  ],
  T: [
    ["M276 5H358", 0.78, 0.35],
    ["M276 17 H311 V103", 0.25, 0],
    ["M358 17 H323 V103", 0.65, 0.12],
  ],
} as const;

function registration(frame: number) {
  if (frame < 144) return 0.028;
  if (frame < 147) return 0.08;
  if (frame < 151) return 0.125;
  if (frame < 156) return 0.17;
  if (frame < 168) return 0.21;
  if (frame < 173) return 0.3 + (frame - 168) * 0.047;
  if (frame < 190) return 0.54;
  return Math.min(1, 0.54 + (frame - 190) / 50);
}

function Wordmark({ frame }: { frame: number }) {
  const id = useId();
  const progress = registration(frame);
  const torn = frame >= 260;
  return (
    <svg className="opening-type" viewBox="0 0 358 100" strokeWidth="9.8">
      <defs>
        <g
          id={id}
          fill="none"
          stroke="currentColor"

          strokeLinejoin="round"
        >
          {Object.entries(letters).map(([name, rails]) => (
            <g key={name} data-letter={name}>
              {rails.map(([path, origin, delay]) => {
                const length = (progress - delay) / (1 - delay);
                if (length <= 0) return null;
                return (
                  <path
                    key={path}
                    d={path}
                    pathLength="1"
                    strokeLinecap={length < 0.94 ? "round" : "butt"}
                    strokeDasharray={length < 1 ? `${length} 2` : undefined}
                    strokeDashoffset={-origin * (1 - length)}
                  />
                );
              })}
            </g>
          ))}
        </g>
        {torn && (
          <>
            <clipPath id={id + "-top"}>
              <rect width="358" height="67" />
            </clipPath>
            <clipPath id={id + "-bottom"}>
              <rect y="68" width="358" height="32" />
            </clipPath>
          </>
        )}
      </defs>
      {torn ? (
        <>
          <use href={"#" + id} clipPath={`url(#${id}-top)`} />
          <use href={"#" + id} clipPath={`url(#${id}-bottom)`} x="-29" />
        </>
      ) : (
        <>
          <use href={"#" + id} strokeWidth="12" opacity=".17" />
          <use href={"#" + id} />
        </>
      )}
    </svg>
  );
}

function Emblem({ frame }: { frame: number }) {
  return (
    <svg className="opening-mark" viewBox="0 0 82 16">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth=".24"
        strokeLinejoin="round"
      >
        {frame < 69 && (
          <g opacity={frame < 67 ? 0.62 : 0.23}>
            <VaultMark transform="translate(0 1)" />
          </g>
        )}
        {frame >= 64 && frame < 74 && (
          <g opacity={frame < 71 ? 0.43 : 0.15}>
            <VaultMark transform="translate(17 1)" />
          </g>
        )}
        {frame >= 72 && frame < 81 && (
          <g opacity={frame < 76 ? 0.2 : 0.58}>
            <VaultMark transform="translate(51 1)" />
          </g>
        )}
        {frame >= 76 && frame < 85 && (
          <g opacity={frame < 78 ? 0.24 : frame < 81 ? 0.58 : 0.91}>
            <VaultMark transform="translate(68 1)" />
          </g>
        )}
      </g>
      {frame >= 69 && (
        <g
          fill="currentColor"
          stroke="currentColor"
          strokeOpacity=".2"
          strokeWidth=".2"
          opacity={frame < 71 ? 0.76 : 1}
        >
          <VaultMark transform="translate(34 1)" />
        </g>
      )}
    </svg>
  );
}

export function OpeningLockup({ frame }: { frame: number }) {
  const mark = frame >= 60 && frame < 139;
  const type = frame >= 140 && frame < 262;
  return (
    <div aria-hidden="true" className="opening-screen">
      <Interference frame={frame} />
      {(mark || type) && (
        <div
          className="opening-signal"
          data-scene={mark ? "emblem" : "wordmark"}
          data-lit={frame >= 69}
          style={{
            top:
              frame === 137
                ? "17%"
                : frame === 140
                  ? "28%"
                  : mark
                    ? "45%"
                    : frame === 261
                      ? "50%"
                      : "47.5%",
          }}
        >
          {mark ? <Emblem frame={frame} /> : <Wordmark frame={frame} />}
        </div>
      )}
    </div>
  );
}
