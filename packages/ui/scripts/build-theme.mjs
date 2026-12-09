// design/tokens.json → src/theme.css (Tailwind v4 @theme) + src/tokens.ts. 디자인 시안이 오면 tokens.json만 교체한다 (14.2).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const tokens = JSON.parse(readFileSync(resolve(here, '../../../design/tokens.json'), 'utf8'));
const lines = [];
const flat = (obj, prefix) => Object.entries(obj).forEach(([k, v]) => (typeof v === 'object' ? flat(v, `${prefix}-${k}`) : lines.push([`${prefix}-${k}`, v])));
flat(tokens.color, '--color');
const css = `/* generated from design/tokens.json — do not edit */
@import "tailwindcss";
@theme {
  --font-sans: "${tokens.font.family}", Pretendard, -apple-system, BlinkMacSystemFont, system-ui, "Apple SD Gothic Neo", sans-serif;
${lines.map(([k, v]) => `  ${k}: ${v};`).join('\n')}
${Object.entries(tokens.font.size).map(([k, v]) => `  --text-${k}: ${v / 16}rem;`).join('\n')}
${Object.entries(tokens.radius).map(([k, v]) => `  --radius-${k}: ${v}px;`).join('\n')}
  --shadow-card: ${tokens.shadow.card};
  --spacing-cta: ${tokens.size['cta-height']}px;
  --spacing-tabbar: ${tokens.size['tabbar-height']}px;
  --spacing-touch: ${tokens.size['touch-min']}px;
  --breakpoint-tablet: ${tokens.breakpoint.tablet}px;
  --breakpoint-desktop: ${tokens.breakpoint.desktop}px;
}
:root { --font-scale: 1; }
html[data-font-scale="2"] { --font-scale: ${tokens.font['owner-scale'].large}; }
html[data-font-scale="3"] { --font-scale: ${tokens.font['owner-scale'].xlarge}; }
/* 사장님 앱 고대비(7:1) 테마: 기본 팔레트를 어둡게 보정 (14.3 기본값) */
[data-theme="owner"] {
  --color-brand-primary: #0036B3;
  --color-neutral-600: #2F3741;
  --color-status-available: #0F6B38;
  --color-status-few-left: #9A4A00;
  --color-status-closing: #A61B1B;
  --color-status-closed: #4B5563;
  font-size: calc(${tokens.font['owner-base']}px * var(--font-scale));
}
`;
writeFileSync(resolve(here, '../src/theme.css'), css);
writeFileSync(resolve(here, '../src/tokens.ts'), `// generated from design/tokens.json\nexport const tokens = ${JSON.stringify(tokens, null, 2)} as const;\nexport type Tokens = typeof tokens;\n`);
console.log('theme.css + tokens.ts generated');
