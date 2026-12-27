import { VaultMark } from "./VaultMark";

export function OpeningLockup() {
  return (
    <svg aria-hidden="true" viewBox="0 0 280 184">
      <defs>
        <linearGradient id="opening-chrome" x2=".28" y2="1">
          <stop stopColor="#59606d" />
          <stop offset=".19" stopColor="#fff" />
          <stop offset=".32" stopColor="#afb7c4" />
          <stop offset=".45" stopColor="#353b47" />
          <stop offset=".48" stopColor="#0d0e14" />
          <stop offset=".65" stopColor="#636674" />
          <stop offset=".78" stopColor="#f7f8ff" />
          <stop offset="1" stopColor="#45121c" />
        </linearGradient>
        <linearGradient id="opening-rim" x2=".8" y2=".6">
          <stop stopColor="white" />
          <stop offset=".24" stopColor="#818a9e" />
          <stop offset=".43" stopColor="white" />
          <stop offset=".58" stopColor="#2b2833" />
          <stop offset=".76" stopColor="#eeeef5" />
          <stop offset="1" stopColor="var(--signal)" />
        </linearGradient>
        <linearGradient id="opening-silver" x2=".04" y2="1">
          <stop stopColor="white" />
          <stop offset=".54" stopColor="#dae0ea" />
          <stop offset=".81" stopColor="#93939f" />
          <stop offset="1" stopColor="var(--ivory)" />
        </linearGradient>
        <linearGradient id="opening-ruby" x2=".24" y2="1">
          <stop stopColor="#fff5ec" />
          <stop offset=".18" stopColor="var(--signal)" />
          <stop offset=".56" stopColor="var(--crimson)" />
          <stop offset=".9" stopColor="#740017" />
          <stop offset="1" stopColor="#ff8c9a" />
        </linearGradient>
        <linearGradient id="opening-glint">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".44" stopColor="white" stopOpacity=".14" />
          <stop offset=".54" stopColor="white" />
          <stop offset=".6" stopColor="white" stopOpacity=".45" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <clipPath id="opening-emblem">
          <VaultMark />
        </clipPath>
        <clipPath id="opening-type">
          <text x="20 80 140 200 260" y="180" textAnchor="middle">
            VAULT
          </text>
        </clipPath>
      </defs>
      {/* Round line caps form two sparse groups of motes without a simulation. */}
      <g className="opening-dust" strokeLinecap="round" fill="none">
        <path
          stroke="white"
          strokeWidth=".95"
          d="M17 9h0 M29 15h0 M49 32h0 M79 21h0 M63 42h0 M50 40h0 M79 59h0 M98 63h0 M76 50h0 M82 31h0 M39 23h0 M14 57h0 M127 69h0 M170 71h0 M192 59h0"
        />
        <path
          stroke="var(--signal)"
          strokeWidth="1.25"
          d="M33 87h0 M54 71h0 M106 100h0 M69 89h0 M205 49h0 M235 56h0 M226 69h0 M211 93h0 M253 71h0 M246 83h0 M179 87h0 M159 110h0"
        />
      </g>
      {/* Every reflection and bevel stays inside the original masthead path. */}
      <g transform="translate(91 0) scale(7)" clipPath="url(#opening-emblem)">
        <rect width="14" height="14" fill="#08090c" />
        <g className="opening-face">
          <rect width="14" height="14" fill="url(#opening-chrome)" />
          <path
            d="M0 9Q3 3 14 2V0H0Z"
            fill="url(#opening-silver)"
            opacity=".34"
          />
          <path
            d="M0 14V8Q10 10 14 3V14Z"
            fill="url(#opening-rim)"
            opacity=".23"
          />
          <g stroke="#10121b" strokeWidth=".50" fill="none">
            <VaultMark />
          </g>
          <g stroke="url(#opening-chrome)" strokeWidth=".41" fill="none">
            <VaultMark transform="translate(.08 .09)" />
          </g>
        </g>
        <g stroke="url(#opening-rim)" strokeWidth=".19" fill="none">
          <VaultMark />
        </g>
        <rect
          className="opening-core"
          x="6"
          y="2"
          width="2"
          height="3"
          stroke="#fd8993"
          strokeWidth=".15"
          fill="url(#opening-ruby)"
        />
        <rect
          className="opening-glint"
          width="7"
          height="14"
          fill="url(#opening-glint)"
        />
      </g>
      <g className="opening-word" clipPath="url(#opening-type)">
        <rect y="120" width="280" height="64" fill="url(#opening-silver)" />
        <rect
          className="opening-glint"
          width="90"
          height="184"
          fill="url(#opening-glint)"
        />
      </g>
    </svg>
  );
}
