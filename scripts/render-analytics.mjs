import { writeFile } from 'node:fs/promises';
import { getProfileData } from './github-data.mjs';

const data = await getProfileData(process.env.GITHUB_REPOSITORY_OWNER, process.env.GITHUB_TOKEN);
const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const colors = ['#ffb369', '#76cddd', '#91aaff', '#ee806b', '#92a7b9'];
const totalBytes = data.languages.reduce((sum, lang) => sum + lang.bytes, 0);
const languages = data.languages.slice(0, colors.length);
if (data.languages.length > colors.length) {
  const others = data.languages.slice(colors.length - 1);
  languages[colors.length - 1] = { name: 'Другие', bytes: others.reduce((sum, lang) => sum + lang.bytes, 0) };
}

function escapeXml(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function label(x, y, value, size = 20, color = '#b3c9d8', weight = 400, anchor = 'start') {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${escapeXml(value)}</text>`;
}

function heading(value) {
  return label(32, 49, value, 26, '#fff9ef', 700);
}

function activity() {
  const n = data.longestStreak;
  const unit = n % 10 === 1 && n % 100 !== 11 ? 'день'
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней';
  const metrics = [[data.total, 'Вклады'], [data.activeDays, 'Активные дни'], [n + ' ' + unit, 'Лучшая серия']];
  const peak = Math.max(...data.weekdays, 1);
  const pts = data.weekdays.map((n, i) => [50 + i * 70, 288 - Math.round(n / peak * 100)]);
  // Keep the curve inside consecutive observations, including flat stretches at zero.
  const path = pts.map(([x, y], i) => i === 0 ? `M${x} ${y}` : `C${x-35} ${pts[i-1][1]} ${x-35} ${y} ${x} ${y}`).join(' ');
  return `${heading('Публичная активность за год')}
    ${metrics.map(([value, name], i) => {
      const x = [32, 173, 357][i];
      return label(x, 105, value, String(value).length > 6 ? 30 : 40, '#f8fafc', 700) + label(x, 132, name, 19);
    }).join('\n    ')}
    <path d="M32 188H488M32 238H488M32 288H488" stroke="#284257" stroke-dasharray="4 6"/>
    <path d="${path} L470 295H50Z" fill="url(#area)"/>
    <path id="line" d="${path}" fill="none" stroke="#76cddd" stroke-width="4" stroke-linecap="round" pathLength="1"/>
    <circle class="runner" r="5" fill="#fff3cd"><animateMotion dur="8s" repeatCount="indefinite" path="${path}"/></circle>
    ${pts.map(([x, y], i) => {
      const n = data.weekdays[i];
      const color = n === peak ? '#ffb369' : '#76cddd';
      return `<circle cx="${x}" cy="${y}" r="6" fill="${color}" stroke="#0a1a2c" stroke-width="3"/>` +
        label(x, y - 15, n, 19, n === peak ? color : '#eef6fb', 700, 'middle') +
        label(x, 322, days[i], 19, '#b3c9d8', 400, 'middle');
    }).join('\n    ')}`;
}

function code() {
  const count = data.repoCount;
  const noun = count % 10 === 1 && count % 100 !== 11 ? 'репозиторий'
    : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? 'репозитория' : 'репозиториев';
  const title = heading('Языки в открытом коде');
  if (!totalBytes) return title + label(32, 110, 'Пока нет данных о языках');
  let offset = 0;
  const slices = languages.map(({ name, bytes }, i) => {
    const share = 100 * bytes / totalBytes;
    const value = share < 0.1 ? '<0,1%' : share.toFixed(1).replace('.', ',') + '%';
    const gap = languages.length > 1 ? Math.min(0.7, share * 0.15) : 0;
    const y = 206 + (i - (languages.length - 1) / 2) * 40;
    const arc = `<circle cx="132" cy="199" r="86" pathLength="100" fill="none" stroke="${colors[i]}" stroke-width="25" stroke-dasharray="${(share-gap).toFixed(4)} 100" stroke-dashoffset="-${offset.toFixed(4)}" transform="rotate(-90 132 199)"/>`;
    offset += share;
    return arc + `<circle cx="266" cy="${y-7}" r="6" fill="${colors[i]}"/>` +
      label(282, y, name, name.length > 11 ? 16 : 20, '#e3edf3') +
      label(488, y, value, 20, '#e3edf3', 700, 'end');
  });
  return `${title}
    ${label(32, 81, 'По объёму кода без форков', 19)}
    <g id="ring">${slices.join('\n    ')}</g>
    ${label(132, 201, count, 42, '#fff9ef', 700, 'middle')}
    ${label(132, 224, noun, 17, '#b3c9d8', 400, 'middle')}`;
}

function render(mobile) {
  const width = mobile ? 520 : 1040;
  const height = mobile ? 704 : 352;
  const description = days.map((d, i) => `${d} — ${data.weekdays[i]}`).join(', ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif">
  <title id="title">Вклады за год и языки в открытых репозиториях</title>
  <desc id="description">Вкладов — ${data.total}, активных дней — ${data.activeDays}, лучшая серия в днях — ${data.longestStreak}. ${description}.</desc>
  <defs>
    <linearGradient id="area" x2="0" y2="1"><stop stop-color="#57c3d6" stop-opacity=".36"/><stop offset="1" stop-color="#57c3d6" stop-opacity="0"/></linearGradient>
  </defs>
  <style>
    text { font-variant-numeric: tabular-nums }
    @keyframes draw { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
    @keyframes enter { from { opacity: .35; transform: translateY(6px) } to { opacity: 1; transform: translateY(0) } }
    @media (prefers-reduced-motion: no-preference) {
      #line { stroke-dasharray: 1; animation: draw 1.6s ease-out }
      #ring { animation: enter 1s ease-out }
    }
    @media (prefers-reduced-motion: reduce) { .runner { display: none } }
  </style>
  <rect width="100%" height="100%" rx="20" fill="#0a1a2c"/>
  <path d="${mobile ? 'M32 352H488' : 'M520 32V320'}" stroke="#2b4157" stroke-width="1.5"/>
  <g>
    ${activity()}
  </g>
  <g transform="translate(${mobile ? '0 352' : '520 0'})">
    ${code()}
  </g>
</svg>\n`;
}

await writeFile('assets/github-stats.svg', render(false));
await writeFile('assets/github-stats-mobile.svg', render(true));
