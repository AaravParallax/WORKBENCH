import { cpSync, rmSync, mkdirSync, existsSync } from 'node:fs';
const requiredXterm = ['node_modules/@xterm/xterm/lib/xterm.js', 'node_modules/@xterm/xterm/css/xterm.css', 'node_modules/@xterm/addon-fit/lib/addon-fit.js', 'node_modules/@xterm/addon-search/lib/addon-search.js'];
const missingXterm = requiredXterm.filter(path => !existsSync(path));
if (missingXterm.length) throw new Error(`Install npm dependencies before building dist; missing: ${missingXterm.join(', ')}`);
rmSync('dist', { recursive: true, force: true });
for (const f of ['index.html', 'rank.js', 'html-knowledge-base.js', 'editor.js', 'project.js', 'shell.js', 'themes.js', 'tools.js', 'source.js', 'debug.js', 'lsp.js', 'native.js', 'ai.js', 'extensions.js', 'studio.css', 'sw.js', 'manifest.json', 'vendor', 'assets']) cpSync(f, `dist/${f}`, { recursive: true });

import { readFileSync, writeFileSync } from 'node:fs';
mkdirSync('dist/vendor/xterm', { recursive: true });
for (const f of ['xterm/lib/xterm.js', 'xterm/css/xterm.css', 'addon-fit/lib/addon-fit.js', 'addon-search/lib/addon-search.js']) cpSync(`node_modules/@xterm/${f}`, `dist/vendor/xterm/${f.split('/').pop()}`);
cpSync('term.js', 'dist/term.js');
const tags = '<link rel="stylesheet" href="vendor/xterm/xterm.css">' + ['vendor/xterm/xterm.js', 'vendor/xterm/addon-fit.js', 'vendor/xterm/addon-search.js', 'term.js'].map(s => `<script src="${s}"></script>`).join('');
const marker = '<script src="vendor/vs/loader.js"></script>';
const html = readFileSync('dist/index.html', 'utf8');
if (!html.includes(marker)) throw new Error('loader tag not found');
writeFileSync('dist/index.html', html.replace(marker, tags + marker));
