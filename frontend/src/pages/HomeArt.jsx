/**
 * Landing-page artwork. Everything is hand-built SVG so the homepage ships no
 * bitmap assets, inherits the application theme through CSS variables, and
 * borrows no third-party illustration.
 */

/** Editor mock-up: a sketch photo on the left becoming a digital diagram. */
export function HeroPreview() {
  return (
    <svg
      className="lp-hero-art"
      viewBox="0 0 760 470"
      role="img"
      aria-label="The SmartSketch editor turning a photo of a hand-drawn flowchart into an editable digital diagram"
    >
      <defs>
        <pattern id="lp-dots" width="18" height="18" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" className="lp-art-dot" />
        </pattern>
        <linearGradient id="lp-canvas-fade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--muted)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.18" />
        </linearGradient>
      </defs>

      {/* application window */}
      <rect x="0.5" y="0.5" width="759" height="469" rx="16" className="lp-art-frame" />
      <path d="M0 44 H760" className="lp-art-line" />
      <circle cx="22" cy="22" r="4.5" className="lp-art-dot-strong" />
      <circle cx="40" cy="22" r="4.5" className="lp-art-dot-strong" />
      <circle cx="58" cy="22" r="4.5" className="lp-art-dot-strong" />
      <rect x="282" y="13" width="196" height="18" rx="9" className="lp-art-chip" />
      <text x="380" y="26" className="lp-art-tiny" textAnchor="middle">
        SmartSketch · Untitled flowchart
      </text>

      {/* shape rail */}
      <rect x="16" y="60" width="72" height="392" rx="10" className="lp-art-panel" />
      {[0, 1, 2, 3, 4, 5].map((row) =>
        [0, 1].map((col) => (
          <rect
            key={`${row}-${col}`}
            x={26 + col * 28}
            y={74 + row * 34}
            width="24"
            height="24"
            rx="5"
            className="lp-art-railcell"
          />
        ))
      )}

      {/* canvas */}
      <rect x="100" y="60" width="644" height="392" className="lp-art-canvas" />
      <rect x="100" y="60" width="644" height="392" fill="url(#lp-dots)" opacity="0.55" />

      {/* hand-drawn half */}
      <g className="lp-art-sketch">
        <path d="M154 96 q88 -7 166 1 q7 17 1 37 q-84 7 -164 2 Z" />
        <path d="M196 110 q46 -5 84 1 M199 121 q40 -4 72 2" />
        <path d="M234 138 q4 16 -1 30" />
        <path d="M222 160 q13 9 24 3" />
        <path d="M150 176 q89 -6 168 2 q5 24 -2 46 q-84 7 -164 1 Z" />
        <path d="M178 190 q54 -6 108 1 M181 202 q46 -4 92 2 M180 214 q52 -5 100 1" />
        <path d="M234 228 q4 18 1 34" />
        <path d="M221 252 q14 8 26 2" />
        <path d="M234 266 L305 314 L234 360 L163 312 Z" />
        <path d="M212 312 q24 -4 44 1" />
        <path d="M88 104 q-8 92 4 182" opacity="0.5" />
      </g>

      {/* conversion seam */}
      <path d="M372 68 V444" className="lp-art-seam" />
      <path d="M336 236 h30" className="lp-art-flow" />
      <path d="M370 236 l-9 -5.5 v11 Z" className="lp-art-arrowhead" />
      <circle cx="373" cy="236" r="23" className="lp-art-badge" />
      <path
        d="M373 225 l3.4 7.4 8.6 .9 -6.4 5.8 1.8 8.5 -7.4 -4.2 -7.4 4.2 1.8 -8.5 -6.4 -5.8 8.6 -.9 Z"
        className="lp-art-badge-icon"
      />

      {/* digital half */}
      <g className="lp-art-digital">
        <rect x="416" y="92" width="152" height="44" rx="22" className="lp-art-node-soft" />
        <text x="492" y="119" className="lp-art-label" textAnchor="middle">
          Start
        </text>

        <path d="M492 140 V176" className="lp-art-connector" />
        <path d="M492 182 l-5.5 -9 h11 Z" className="lp-art-arrowhead" />

        <rect x="416" y="184" width="152" height="52" rx="9" className="lp-art-node" />
        <text x="492" y="215" className="lp-art-label" textAnchor="middle">
          Read input
        </text>

        <path d="M492 240 V262" className="lp-art-connector" />
        <path d="M492 268 l-5.5 -9 h11 Z" className="lp-art-arrowhead" />

        <path d="M492 268 L556 312 L492 356 L428 312 Z" className="lp-art-node-accent" />
        <text x="492" y="316" className="lp-art-label" textAnchor="middle">
          valid?
        </text>

        <path d="M492 360 V382" className="lp-art-connector" />
        <path d="M492 388 l-5.5 -9 h11 Z" className="lp-art-arrowhead" />
        <rect x="416" y="390" width="152" height="44" rx="22" className="lp-art-node-soft" />
        <text x="492" y="417" className="lp-art-label" textAnchor="middle">
          Save result
        </text>

        <rect x="618" y="288" width="106" height="48" rx="9" className="lp-art-node-muted" />
        <text x="671" y="317" className="lp-art-tiny" textAnchor="middle">
          editable
        </text>
      </g>

      <text x="130" y="436" className="lp-art-caption">
        Your sketch
      </text>
      <text x="416" y="456" className="lp-art-caption lp-art-caption-accent">
        Structured, editable diagram
      </text>
    </svg>
  );
}

const ART = {
  er: (
    <>
      <rect x="14" y="34" width="70" height="30" rx="5" className="lp-art-node" />
      <text x="49" y="53" className="lp-art-tiny" textAnchor="middle">
        Student
      </text>
      <rect x="156" y="34" width="70" height="30" rx="5" className="lp-art-node" />
      <text x="191" y="53" className="lp-art-tiny" textAnchor="middle">
        Course
      </text>
      <path d="M92 49 L146 49" className="lp-art-connector" />
      <path d="M118 30 L136 49 L118 68 L100 49 Z" className="lp-art-node-accent" />
      <text x="118" y="52" className="lp-art-micro" textAnchor="middle">
        takes
      </text>
      <ellipse cx="49" cy="96" rx="27" ry="12" className="lp-art-oval" />
      <text x="49" y="99" className="lp-art-micro" textAnchor="middle">
        id
      </text>
      <path d="M49 66 V82" className="lp-art-connector thin" />
      <ellipse cx="191" cy="96" rx="27" ry="12" className="lp-art-oval" />
      <text x="191" y="99" className="lp-art-micro" textAnchor="middle">
        title
      </text>
      <path d="M191 66 V82" className="lp-art-connector thin" />
      <text x="118" y="112" className="lp-art-tiny" textAnchor="middle">
        1 : N
      </text>
    </>
  ),
  dfd: (
    <>
      <rect x="10" y="42" width="56" height="28" rx="4" className="lp-art-node" />
      <text x="38" y="60" className="lp-art-micro" textAnchor="middle">
        User
      </text>
      <circle cx="120" cy="56" r="26" className="lp-art-node-accent" />
      <text x="120" y="60" className="lp-art-micro" textAnchor="middle">
        1.0
      </text>
      <rect x="172" y="42" width="56" height="28" rx="4" className="lp-art-node" />
      <text x="200" y="60" className="lp-art-micro" textAnchor="middle">
        Store
      </text>
      <path d="M68 56 H88" className="lp-art-connector" />
      <path d="M152 56 H166" className="lp-art-connector" />
      <path d="M88 56 l-7 -4 v8 Z" className="lp-art-arrowhead" />
      <path d="M166 56 l-7 -4 v8 Z" className="lp-art-arrowhead" />
      <path d="M120 82 V104 H38 V74" className="lp-art-connector thin" />
      <text x="120" y="118" className="lp-art-micro" textAnchor="middle">
        order
      </text>
      <text x="120" y="28" className="lp-art-tiny" textAnchor="middle">
        DFD
      </text>
    </>
  ),
  uml: (
    <>
      <rect x="16" y="18" width="104" height="30" rx="4" className="lp-art-node" />
      <text x="68" y="37" className="lp-art-tiny" textAnchor="middle">
        Order
      </text>
      <path d="M16 48 H120" className="lp-art-line" />
      <path d="M16 76 H120" className="lp-art-line" />
      <path d="M24 60 h40 M24 88 h64 M24 100 h48" className="lp-art-rule" />
      <path d="M126 68 H168" className="lp-art-connector thin" />
      <circle cx="186" cy="56" r="8" className="lp-art-outline" />
      <path d="M186 64 V82 M174 72 H198 M186 82 L177 100 M186 82 L195 100" className="lp-art-outline" />
      <text x="186" y="114" className="lp-art-micro" textAnchor="middle">
        Clerk
      </text>
    </>
  ),
  flowchart: (
    <>
      <rect x="34" y="14" width="80" height="28" rx="14" className="lp-art-node-soft" />
      <text x="74" y="32" className="lp-art-micro" textAnchor="middle">
        Start
      </text>
      <rect x="34" y="56" width="80" height="28" rx="5" className="lp-art-node" />
      <text x="74" y="74" className="lp-art-micro" textAnchor="middle">
        Input
      </text>
      <path d="M74 44 V52" className="lp-art-connector" />
      <path d="M152 56 L190 83 L152 110 L114 83 Z" className="lp-art-node-accent" />
      <text x="152" y="87" className="lp-art-micro" textAnchor="middle">
        ok?
      </text>
      <path d="M116 70 H142" className="lp-art-connector" />
      <path d="M142 70 l-7 -4 v8 Z" className="lp-art-arrowhead" />
      <text x="74" y="112" className="lp-art-micro" textAnchor="middle">
        retry
      </text>
    </>
  ),
};

/** A small notation preview used on the diagram-type cards. */
export function CategoryArt({ type }) {
  return (
    <svg className="lp-cat-art" viewBox="0 0 240 128" role="img" aria-hidden="true" focusable="false">
      {ART[type] || ART.flowchart}
    </svg>
  );
}

const FEATURE_PATHS = {
  recognition: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 L21 21" />
      <path d="M8 10.5 h5 M10.5 8 v5" />
    </>
  ),
  digitize: (
    <>
      <path d="M4 20 L8 19 L19 8 L16 5 L5 16 Z" />
      <path d="M16 5 L17.5 3.5 a1.8 1.8 0 0 1 2.5 0 l0.5 0.5 a1.8 1.8 0 0 1 0 2.5 L19 8" />
    </>
  ),
  canvas: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9 H21 M9 9 V20" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5 h16 v11 h-9 l-5 4 v-4 H4 Z" />
      <path d="M8 10 h8 M8 13 h5" />
    </>
  ),
  yolo: (
    <>
      <path d="M8 4 H4 v4 M16 4 h4 v4 M8 20 H4 v-4 M16 20 h4 v-4" />
      <rect x="9" y="9" width="6" height="6" rx="1" />
    </>
  ),
  export: (
    <>
      <path d="M12 3 v11 M8 10 l4 4 4 -4" />
      <path d="M4 16 v3 a2 2 0 0 0 2 2 h12 a2 2 0 0 0 2 -2 v-3" />
    </>
  ),
};

export function FeatureIcon({ name }) {
  return (
    <svg className="lp-feature-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {FEATURE_PATHS[name] || FEATURE_PATHS.canvas}
    </svg>
  );
}

/** Sun / moon glyphs matching the editor toolbar icons. */
export function SunIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <line x1="12" y1="2.2" x2="12" y2="4.6" />
        <line x1="12" y1="19.4" x2="12" y2="21.8" />
        <line x1="2.2" y1="12" x2="4.6" y2="12" />
        <line x1="19.4" y1="12" x2="21.8" y2="12" />
        <line x1="5.1" y1="5.1" x2="6.8" y2="6.8" />
        <line x1="17.2" y1="17.2" x2="18.9" y2="18.9" />
        <line x1="5.1" y1="18.9" x2="6.8" y2="17.2" />
        <line x1="17.2" y1="6.8" x2="18.9" y2="5.1" />
      </g>
    </svg>
  );
}

export function MoonIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
