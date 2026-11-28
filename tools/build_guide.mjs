// Builds the one-page quick guide as a PDF from guide/index.html (no AI). Usage: node tools/build_guide.mjs
// Run it after editing the guide; the website build (build_ship.mjs) only copies the result.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'guide');
const body = readFileSync(path.join(dir, 'index.html'), 'utf8');
const full = path.join(dir, '_print.html');
writeFileSync(full, '<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>\n' + body + '\n</body></html>');
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1000, height: 1300 }, colorScheme: 'light' });
await p.goto('file://' + full, { waitUntil: 'networkidle' });
await p.waitForTimeout(800);
const out = path.join(dir, 'Global-Talent-Matcher-Quick-Guide.pdf');
await p.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true });
await p.emulateMedia({ media: 'print' });
await p.setViewportSize({ width: 794, height: 1123 });
await p.screenshot({ path: path.join(dir, '_print-preview.png'), fullPage: true });
const pages = (readFileSync(out).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
const h = await p.evaluate(() => Math.round(document.querySelector('.page').getBoundingClientRect().height));
console.log('pdf pages:', pages, '| content height px at A4 width:', h, '(printable height is about 1055)');
await b.close();
