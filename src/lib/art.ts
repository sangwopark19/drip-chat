/** 시드·기본 이미지용 SVG 일러스트 (외부 이미지 없이 오리지널 그래픽을 만든다). */

function hash(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return h >>> 0;
}

export function portraitSvg({ emoji, colors, seed }: { emoji: string; colors: [string, string]; seed: string }) {
  const h = hash(seed);
  const circles = Array.from({ length: 6 }, (_, i) => {
    const x = (h >> (i * 3)) % 600;
    const y = (h >> (i * 2 + 1)) % 800;
    const r = 40 + ((h >> i) % 120);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${(0.04 + (i % 3) * 0.03).toFixed(2)}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colors[0]}"/><stop offset="1" stop-color="${colors[1]}"/></linearGradient>
<radialGradient id="v" cx="0.5" cy="0.42" r="0.7"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></radialGradient>
</defs>
<rect width="600" height="800" fill="url(#g)"/>${circles}
<circle cx="300" cy="350" r="170" fill="#fff" opacity="0.12"/>
<text x="300" y="352" font-size="190" text-anchor="middle" dominant-baseline="central" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif">${emoji}</text>
<rect width="600" height="800" fill="url(#v)"/>
</svg>`;
}

export function bannerSvg({ colors, seed }: { colors: [string, string]; seed: string }) {
  const h = hash(seed);
  const waves = Array.from({ length: 4 }, (_, i) => {
    const y = 120 + i * 70 + (h % 40);
    return `<path d="M0 ${y} C 300 ${y - 80}, 600 ${y + 80}, 1200 ${y - 20} L1200 500 L0 500 Z" fill="#fff" opacity="${0.05 + i * 0.02}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500" width="1200" height="500">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colors[0]}"/><stop offset="1" stop-color="${colors[1]}"/></linearGradient></defs>
<rect width="1200" height="500" fill="url(#g)"/>${waves}
</svg>`;
}
