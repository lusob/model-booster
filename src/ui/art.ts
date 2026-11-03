// Inline SVG art: capsule pills and Bit the robot.

/** A two-tone capsule pill, tilted. While brewing, the coloured half is still filling up and bubbles. */
export function pillSVG(color: string, opts: { fill?: number; brewing?: boolean } = {}): string {
  const fill = opts.fill ?? 1;
  const id = 'p' + Math.random().toString(36).slice(2, 8);
  const w = 22 * fill; // coloured half fills from the middle outward while brewing
  return `<svg class="capsule" viewBox="0 0 48 48" aria-hidden="true">
    <defs><clipPath id="${id}"><rect x="4" y="16" width="40" height="16" rx="8"/></clipPath></defs>
    <g transform="rotate(-35 24 24)">
      <g clip-path="url(#${id})">
        <rect x="4" y="16" width="40" height="16" fill="rgba(255,255,255,.08)"/>
        <rect x="24" y="16" width="20" height="16" fill="#eef2ff" opacity=".92"/>
        <rect x="${24 - w}" y="16" width="${w}" height="16" fill="${color}"/>
        <rect x="6" y="18.5" width="36" height="3" rx="1.5" fill="#fff" opacity=".35"/>
        <rect x="23.2" y="16" width="1.6" height="16" fill="rgba(0,0,0,.25)"/>
        ${opts.brewing ? `<circle class="bubble" cx="11" cy="27" r="1.6" fill="#fff"/><circle class="bubble" cx="16" cy="28" r="1.2" fill="#fff"/><circle class="bubble" cx="20" cy="26" r="1.4" fill="#fff"/>` : ''}
      </g>
      <rect x="4" y="16" width="40" height="16" rx="8" fill="none" stroke="rgba(220,230,255,.55)" stroke-width="1.2"/>
    </g>
  </svg>`;
}

/** Bit: a little boxy robot. `smartness` 0 = dizzy spiral eyes, 1 = bright focused eyes. */
export function bitSVG(smartness: number, color: string): string {
  const smart = smartness > 0.5;
  const eye = (cx: number) =>
    smart
      ? `<circle cx="${cx}" cy="40" r="6.5" fill="${color}"/><circle cx="${cx + 2}" cy="38" r="2" fill="#fff"/>`
      : `<path d="M${cx} 40 m-5 0 a5 5 0 1 1 5 5 a3 3 0 1 1 -3 -3 a1.2 1.2 0 1 1 1.2 1.2" fill="none" stroke="#9aa6c4" stroke-width="1.8" stroke-linecap="round"/>`;
  const mouth = smart
    ? `<path d="M38 55 q10 8 20 0" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`
    : `<path d="M37 56 q4 -4 8 0 t8 0 t8 0" fill="none" stroke="#9aa6c4" stroke-width="2.5" stroke-linecap="round"/>`;
  return `<svg viewBox="0 0 96 96" aria-label="Bit the tiny model">
    <line x1="48" y1="8" x2="48" y2="20" stroke="#8090b0" stroke-width="3"/>
    <circle cx="48" cy="7" r="5" fill="${smart ? color : '#5b6683'}"/>
    <rect x="16" y="20" width="64" height="52" rx="16" fill="#1d2840" stroke="#8090b0" stroke-width="2.5"/>
    <rect x="23" y="27" width="50" height="38" rx="10" fill="#0d1422"/>
    ${eye(37)}${eye(59)}${mouth}
    <rect x="8" y="38" width="8" height="16" rx="3" fill="#8090b0"/><rect x="80" y="38" width="8" height="16" rx="3" fill="#8090b0"/>
    <rect x="30" y="74" width="36" height="12" rx="5" fill="#1d2840" stroke="#8090b0" stroke-width="2"/>
    <rect x="36" y="78" width="${4 + 20 * smartness}" height="4" rx="2" fill="${color}"/>
  </svg>`;
}
