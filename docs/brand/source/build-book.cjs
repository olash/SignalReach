// Builds docs/brand/brand-book.html from book.tpl.html: embeds fonts, logo outlines and icons.
const fs = require('fs');
const path = require('path');
const ROOT = process.argv[2];
const req = (m) => require(require.resolve(m, { paths: [ROOT] }));
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');

function main(Ph) {
const read = (p) => fs.readFileSync(path.join(ROOT, p));
const b64 = (p) => read(p).toString('base64');
const brand = (f) => read('public/brand/' + f).toString();

const BUBBLE = 'M8.6 4.4H19.4A6.6 6.6 0 0 1 26 11V15.4A6.6 6.6 0 0 1 19.4 22H13.2L7.4 27.3C6.7 27.9 5.6 27.4 5.7 26.5L6.1 21.7A6.6 6.6 0 0 1 2 15.4V11A6.6 6.6 0 0 1 8.6 4.4Z';
const SWIPE = 'M7.5 11.7Q19.2 10.6 31.7 10.1L30.5 15.9Q18.6 16.5 6.3 17.5Z';

// currentColor versions of the outlined SVGs
const cur = (svg, attrs = '') =>
  svg.replace(/fill="#141414"/g, 'fill="currentColor"').replace(/ width="[^"]+" height="[^"]+"/, '').replace('<svg ', `<svg ${attrs} `);
const lockup = brand('lockup.svg');
const wordmark = brand('wordmark.svg');
const mark = brand('mark.svg');
const appicon = brand('app-icon.svg');
const inner = (svg) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const [, , lw, lh] = lockup.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);

const icon = (name, props = {}) => renderToStaticMarkup(React.createElement(Ph[name + 'Icon'] ?? Ph[name], { size: 28, ...props }));

const swatch = (name, hex, role, dark) =>
  `<button class="sw" data-hex="${hex}" style="background:${hex};${dark ? 'color:#fff;' : ''}${hex === '#FFFFFF' || hex === '#F4F4F0' ? 'box-shadow:inset 0 0 0 1px #E2E1DB;' : ''}" aria-label="Copy ${name} ${hex}"><b>${name}</b><span>${hex}<small>${role}</small></span></button>`;

const hlc = { Lemon: '', Mint: 'mint', Sky: 'sky', Lilac: 'lilac', Peach: 'peach' };

const parts = {
  MONA: b64('app/fonts/mona-sans.woff2'),
  FIG: b64('app/fonts/figtree.woff2'),
  CAV: b64('app/fonts/caveat-brush.woff2'),
  BUBBLE,
  SWIPE,
  LOCKUP_CURRENT: cur(lockup, 'class="lockup"'),
  LOCKUP_INK: cur(lockup, 'style="width:min(100%,220px)"'),
  LOCKUP_PAPER: cur(lockup, 'style="width:min(100%,220px)"'),
  WORDMARK_INK: cur(wordmark, 'style="width:min(100%,190px)"'),
  APPICON: appicon.replace('<svg ', '<svg class="icon" ').replace(/ width="32" height="32"/, ''),
  APPICON_SMALL: appicon.replace(/ width="32" height="32"/, ' width="72" height="72"'),
  LOCKUP_INNER_PAPER_SMALL: `<g transform="translate(0 ${((70 - 28 - (lh * 164) / lw) / 2).toFixed(1)}) scale(${(164 / lw).toFixed(4)})">${inner(lockup).replace(/fill="#141414"/g, 'fill="#fff"')}</g>`,
  MARK_16: cur(mark, 'width="16" height="16"'),
  LOCKUP_PAPER_96: cur(lockup, 'style="width:96px;display:block"'),
  WORDMARK_PAPER_BIG: cur(wordmark, 'style="width:100%;height:auto;display:block;color:#F4F4F0"'),
  WAND: icon('MagicWand', { size: 18, weight: 'bold' }),
  TRAITS: [
    ['Liberating', 'Less scrolling, more replying', 'Not another dashboard to babysit', '#CDBDFF'],
    ['Expressive', 'Colour, marker notes, real posts', 'Not beige, corporate or stock', '#93EDB4'],
    ['Plain-spoken', 'Says exactly what it does', 'Not "10x your pipeline"', '#A6D9FF'],
    ['Helpful, not spammy', 'You post every reply yourself', 'Not a bot blasting DMs', '#FFC07A'],
  ]
    .map(([t, a, b, c]) => `<div class="card" style="background:${c};color:#141414;box-shadow:none"><h3 style="font-size:24px">${t}</h3><p style="margin-top:10px;font-weight:600">${a}</p><p style="margin-top:6px;color:#3a3a36">${b}</p></div>`)
    .join(''),
  DONTS: [
    ['Recolour the swipe', cur(lockup, 'style="width:150px;color:#141414"').replace('fill="#FFE600"', 'fill="#FF6AD5"')],
    ['Stretch or squash', `<span style="display:block;transform:scaleX(1.35)">${cur(lockup, 'style="width:120px;display:block;color:#141414"')}</span>`],
    ['Rotate it', `<span style="display:block;transform:rotate(-14deg)">${cur(lockup, 'style="width:140px;display:block;color:#141414"')}</span>`],
    ['Lemon type on white', cur(wordmark, 'style="width:150px;color:#FFE600"')],
    ['Add shadows or effects', cur(lockup, 'style="width:150px;color:#141414;filter:drop-shadow(3px 4px 0 #A6D9FF)"')],
    ['Rebuild it in another font', '<span style="font:700 28px Georgia,serif;letter-spacing:.02em">SignalReach</span>'],
  ]
    .map(([t, art]) => `<div class="dont"><span class="x" aria-hidden="true">${icon('X', { size: 14, weight: 'bold' })}</span><div style="min-height:64px;display:grid;place-items:center">${art}</div><span>${t}</span></div>`)
    .join(''),
  CORE: [
    ['Ink', '#141414', 'Text, sidebar, primary buttons', true],
    ['Canvas', '#F4F4F0', 'Page background'],
    ['Paper', '#FFFFFF', 'Cards and panels'],
    ['Lemon', '#FFE600', 'The highlighter'],
  ]
    .map((s) => swatch(...s))
    .join(''),
  PASTELS: [
    ['Mint', '#93EDB4', 'Hiring, won'],
    ['Sky', '#A6D9FF', 'Recommendations, replied'],
    ['Lilac', '#CDBDFF', 'How-to, saved'],
    ['Peach', '#FFC07A', 'Competitor pain'],
    ['Pink', '#FFB1DC', 'Campaign spare'],
    ['Lemon soft', '#FFF6B0', 'Notices'],
  ]
    .map((s) => swatch(...s).replace('min-height:170px', ''))
    .join(''),
  SYSTEM: [
    ['Muted', '#5F5E58', 'Secondary text'],
    ['Faint', '#71706A', 'Tertiary text'],
    ['Line', '#E2E1DB', 'Dividers'],
    ['Success', '#0F7A40', 'Confirmations, with an icon'],
    ['Danger', '#CF3418', 'Errors, destructive actions'],
    ['Chart lilac', '#6247E0', 'The one data hue in charts'],
  ]
    .map(([n, h, u]) => `<tr><td><span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${h};vertical-align:-1px;margin-right:8px;box-shadow:0 0 0 1px rgba(20,20,20,.12)"></span>${n}</td><td><code>${h}</code></td><td>${u}</td></tr>`)
    .join(''),
  CONTRAST: [
    ['Ink on paper', '18.4:1', 'AAA'],
    ['Ink on canvas', '16.7:1', 'AAA'],
    ['Ink on lemon', '14.5:1', 'AAA'],
    ['Ink on mint', '13.2:1', 'AAA'],
    ['Ink on sky', '12.3:1', 'AAA'],
    ['Ink on lilac', '10.8:1', 'AAA'],
    ['Muted on paper', '6.5:1', 'AA'],
    ['Success on paper', '5.4:1', 'AA'],
    ['Danger on paper', '5.1:1', 'AA'],
    ['Lemon on paper', '1.3:1', 'Never as text'],
  ]
    .map(([p, r, v]) => `<tr><td>${p}</td><td><b>${r}</b></td><td>${v}</td></tr>`)
    .join(''),
  SCALE: [
    ['100', 'Hero', 100],
    ['56', 'Section', 56],
    ['34', 'Page title', 34],
    ['17', 'Card title', 17],
  ]
    .map(([s, l, px]) => `<div><p class="d" style="font-size:clamp(${Math.min(px, 28)}px,${px / 14}vw,${px}px);letter-spacing:-.025em">Aa</p><p class="meta">${l} · ${s}px</p></div>`)
    .join('') + '<div><p style="font-size:16px;font-weight:500">Aa</p><p class="meta">Body · 15 to 16px · small 13px</p></div>',
  INTENTS: [
    ['Ready to buy', 'Lemon', '#FFE600', 'Happy to pay', 'for anything that does this properly.'],
    ['Hiring', 'Mint', '#93EDB4', 'Looking for a contractor', 'who can start next week.'],
    ['Wants recommendations', 'Sky', '#A6D9FF', 'What do you all use', 'for client onboarding?'],
    ['Unhappy with competitor', 'Peach', '#FFC07A', 'Our current tool keeps breaking.', 'Thinking of switching.'],
    ['Asking how-to', 'Lilac', '#CDBDFF', 'How do you even start', 'with cold outreach?'],
  ]
    .map(([n, c, h, a, b]) => `<tr><td><span class="chip" style="background:${h}">${n}</span></td><td>“<span class="hl ${hlc[c]}">${a}</span> ${b}”</td></tr>`)
    .join(''),
  STAGES: [
    ['Saved', '#CDBDFF'],
    ['Replied', '#A6D9FF'],
    ['In conversation', '#FFC07A'],
    ['Won', '#93EDB4'],
    ['Lost', '#ECEBE6'],
  ]
    .map(([n, h]) => `<span class="chip" style="background:${h};font-size:14px;padding:6px 14px">${n}</span>`)
    .join(''),
  VOICE: [
    ['Say what it does', 'Finds posts where people ask for what you sell.', 'AI-powered social intelligence platform.'],
    ['A peer, not a salesperson', 'Reply while it’s warm.', 'Don’t miss out on hot leads!!'],
    ['Honest about limits', 'LinkedIn is in beta. Some posts arrive late.', 'Full coverage of every network.'],
    ['Respect the communities', 'You post every reply yourself.', 'Automate your outreach.'],
    ['Calm when things break', 'That didn’t save. Try again.', 'Oops! Something went wrong :('],
  ]
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join(''),
  MICRO: [
    ['Empty inbox', 'Nothing new right now', 'Your next scan runs in 2 hours. Add a keyword to widen the net.'],
    ['Error', 'That didn’t save', 'Check your connection and try again. Your changes are still here.'],
    ['Alert', '3 hot posts in your inbox', 'Top one: “Looking for a freelance designer to redo onboarding.”'],
  ]
    .map(([k, t, b]) => `<div class="card" style="background:#fff;color:#141414;box-shadow:none"><p style="font-size:13px;color:#5F5E58;font-weight:600">${k}</p><p class="d" style="font-size:20px;margin-top:8px">${t}</p><p style="margin-top:6px;color:#5F5E58;font-size:15px">${b}</p></div>`)
    .join(''),
  ICONS: [
    ['Tray', {}],
    ['Kanban', {}],
    ['ChartBar', {}],
    ['WaveTriangle', {}],
    ['GearSix', {}],
    ['MagicWand', { weight: 'bold' }],
    ['ArrowsClockwise', { weight: 'bold' }],
    ['Copy', { weight: 'bold' }],
    ['BookmarkSimple', {}],
    ['CheckCircle', { weight: 'fill', color: '#0F7A40' }],
    ['Warning', { weight: 'fill' }],
    ['XCircle', { weight: 'fill', color: '#CF3418' }],
  ]
    .map(([n, p]) => `<span title="${n}">${icon(n, p)}</span>`)
    .join(''),
};

let html = fs.readFileSync(path.join(__dirname, 'book.tpl.html'), 'utf8');
html = html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => {
  if (!(k in parts)) throw new Error('missing ' + k);
  return parts[k];
});
const out = path.join(ROOT, 'docs/brand/brand-book.html');
fs.writeFileSync(out, html);
console.log('wrote', out, Math.round(html.length / 1024) + ' KB');

}
import(require('url').pathToFileURL(path.join(ROOT, 'node_modules/@phosphor-icons/react/dist/ssr/index.es.js')).href).then(main).catch((e) => { console.error(String(e).slice(0, 500)); process.exit(1); });
