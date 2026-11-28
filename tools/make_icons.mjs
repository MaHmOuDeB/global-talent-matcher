// Writes app/icons/*.png (run once from tools/: node make_icons.mjs). Green tile, white "GT" and a bar.
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'icons');
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true });
const page = await b.newPage();
// scale = size of the artwork relative to the tile (maskable keeps it inside the central 80% safe zone)
const draw = (size, scale) => page.evaluate(([size, scale]) => {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), k = size / 256;
  g.fillStyle = '#0a6a5d'; g.fillRect(0, 0, size, size);
  g.save(); g.translate(size / 2, size / 2); g.scale(k * scale, k * scale); g.translate(-128, -128);
  g.fillStyle = '#ffffff'; g.font = 'bold 132px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('GT', 128, 118); g.fillRect(48, 196, 160, 14);
  g.restore();
  return c.toDataURL('image/png').split(',')[1];
}, [size, scale]);
const files = { 'icon-192.png': [192, 1], 'icon-512.png': [512, 1], 'maskable-512.png': [512, 0.7], 'apple-touch-icon.png': [180, 1] };
for (const [name, [s, sc]] of Object.entries(files)) writeFileSync(path.join(out, name), Buffer.from(await draw(s, sc), 'base64'));
await b.close();
console.log('wrote', Object.keys(files).join(', '));
