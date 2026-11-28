// Collect every AIESEC Global Talent listing id from the public search page.
// Opens the page in headless Chrome, presses "Load more" until it disappears, and checks the
// count against the total the page itself shows.
// Usage: node collect_ids.mjs OUT_FILE
// Exit codes: 0 ok, 2 count mismatch, 1 other error.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) { console.error('usage: node collect_ids.mjs OUT_FILE'); process.exit(1); }

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('https://aiesec.org/search?programmes=8', { waitUntil: 'networkidle', timeout: 90000 });
  // Decline optional cookies if a banner appears (best effort).
  for (const label of [/reject/i, /decline/i, /only necessary/i]) {
    const b = page.getByRole('button', { name: label });
    if (await b.count()) { await b.first().click().catch(() => {}); break; }
  }
  const ids = async () => page.$$eval('a[href*="/opportunity/global-talent/"]',
    as => [...new Set(as.map(a => (a.getAttribute('href').match(/(\d+)/) || [])[1]).filter(Boolean))]);
  let last = (await ids()).length, stalls = 0, clicks = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 10 * 60 * 1000) {
    const more = page.getByRole('button', { name: /load more/i });
    if (!(await more.count())) break;
    await more.first().click().catch(() => {});
    clicks++;
    let n = last;
    for (let w = 0; w < 60 && n === last; w++) { await page.waitForTimeout(250); n = (await ids()).length; }
    if (n === last) { if (++stalls > 4) break; } else stalls = 0;
    last = n;
  }
  const list = await ids();
  const text = await page.innerText('body');
  const m = text.match(/([\d,.]+)\s+opportunit/i);
  const total = m ? parseInt(m[1].replace(/[,.]/g, ''), 10) : null;
  writeFileSync(out, list.join('\n') + '\n');
  console.log(JSON.stringify({ collected: list.length, page_total: total, clicks }));
  if (total !== null && list.length < total) process.exit(2);
} finally {
  await browser.close();
}
