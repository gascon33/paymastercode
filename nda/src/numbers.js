// Числа в переводе должны совпадать с исходным текстом. «300 тыс», «300 thousand», «30万» и «300 000» - одно и то же число.
const MUL = [
  [1e9, 'млрд|миллиард[а-яё]*|billions?|bn|milliards?|mil millones|milliarden?|mrd|مليارات|مليار|十亿'],
  [1e8, '亿'], [1e6, 'млн|миллион[а-яё]*|millions?|mln|mn|millón|millones|millionen|mio|ملايين|مليون|百万'],
  [1e4, '万'], [1e3, 'тыс|тысяч[а-яё]*|thousands?|mille|mil|tausend|tsd|آلاف|ألف|الف|千'],
];
const RE = new RegExp(`(\\d+(?:[ \\u00a0\\u202f.,'’٬]\\d{3}(?!\\d))*(?:[.,٫]\\d+)?)(?:[\\s\\u00a0\\u202f-]*(${MUL.map(m => m[1]).join('|')})(?![a-zа-яё\\u0600-\\u06ff]))?`, 'giu');
const west = s => String(s ?? '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0);
const one = (n, w) => { const v = Number(n.replace(/[ \u00a0\u202f'’٬.,](?=\d{3}(?!\d))/g, '').replace(/[,٫]/, '.')); const m = w && MUL.find(([, r]) => new RegExp(`^(?:${r})$`, 'iu').test(w)); return Math.round(v * (m ? m[0] : 1) * 1e6) / 1e6 };
export const numbers = s => [...west(s).matchAll(RE)].map(m => one(m[1], m[2])).sort((a, b) => a - b);
export const sameNumbers = (a, b) => numbers(a).join() === numbers(b).join();
// Перед переводом сокращения раскрываются цифрами: «300 тыс тонн» -> «300 000 тонн».
export const expand = s => String(s).replace(new RegExp(`${RE.source}(\\.(?=\\s*[а-яёa-z]))?`, 'giu'), (m, n, w, dot) => w ? String(one(n, w)).replace(/\B(?=(\d{3})+(?!\d))(?<!\.\d*)/g, ' ') : m);
