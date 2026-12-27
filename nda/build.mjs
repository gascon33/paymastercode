import { build } from 'esbuild'; import fs from 'fs';
fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist/f', { recursive: true });
await build({ entryPoints: ['src/app.js', 'src/style.css'], bundle: true, minify: true, format: 'esm', splitting: true, outdir: 'dist/a', target: 'safari15', entryNames: '[name]', charset: 'utf8' });
fs.renameSync('dist/a/style.css', 'dist/a/app.css'); fs.copyFileSync('src/index.html', 'dist/index.html'); for (const f of ['Regular', 'SemiBold', 'Arabic', 'ArabicBold', 'SC']) fs.copyFileSync(`fonts/${f}.ttf`, `dist/f/${f}.ttf`);
fs.writeFileSync('dist/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#121719"/><path d="M18 48V16h16a11 11 0 0 1 0 22h-8" fill="none" stroke="#7fe3d6" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>');
// Тот же текст NDA подключает сервер при публикации. Имя содержит отпечаток, поэтому версии не смешиваются.
{ const { createHash } = await import('crypto'), { readFileSync, writeFileSync, mkdirSync } = await import('fs'), s = readFileSync('src/text.js'); mkdirSync('dist/m', { recursive: true }); writeFileSync(`dist/m/text-${createHash('sha256').update(s).digest('hex').slice(0, 12)}.js`, s) }
