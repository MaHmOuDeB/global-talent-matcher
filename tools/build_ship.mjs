// Builds the customer deliverables from app/ and tools/vendor/. No dependencies. Re-run after every data refresh:
//   node tools/build_ship.mjs
// Writes ship/GlobalTalentMatcher.html (one file, works from file://, offline), ship/site/ (static web folder), ship/NOTICE.txt.
// The vendor files are checked against the cdnjs SRI hashes on every run (hashes recorded below, taken from
// https://api.cdnjs.com/libraries/<name>/<version>?fields=sri).
import { readFileSync, writeFileSync, mkdirSync, rmSync, statSync, copyFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const app = (f) => path.join(root, 'app', f);
const vendor = (f) => path.join(here, 'vendor', f);
const ship = path.join(root, 'ship');

const SRI = {
  'pdf.min.js': 'sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==',
  'pdf.worker.min.js': 'sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw==',
  'mammoth.browser.min.js': 'sha512-sG5Q7boJL+ft/weuz6Mmi9XBD+bEzE9AI2FMP4YMFxp3FpTFUQSQQm5K5cSgJCyed6bWs3W8f8h0lp36lHXhQA==',
};
const vend = {};
for (const f of Object.keys(SRI)) {
  const buf = readFileSync(vendor(f));
  const got = 'sha512-' + createHash('sha512').update(buf).digest('base64');
  if (got !== SRI[f]) throw new Error('SRI mismatch for tools/vendor/' + f);
  vend[f] = buf.toString('utf8');
}

const page = readFileSync(app('index.html'), 'utf8');
const matchJs = readFileSync(app('match.js'), 'utf8');
const aiJs = readFileSync(app('ai.js'), 'utf8');
const listingsRaw = readFileSync(app('listings.json'), 'utf8');
const data = JSON.parse(listingsRaw);

// ---- split the fragment: leading head items (title, meta, link, style) and the rest (body) ----
let pos = 0;
const headItems = [];
const re = /\s*(<title>[\s\S]*?<\/title>|<meta\b[^>]*>|<link\b[^>]*>|<style>[\s\S]*?<\/style>)/y;
for (;;) {
  re.lastIndex = pos;
  const m = re.exec(page);
  if (!m) break;
  headItems.push(m[1]);
  pos = re.lastIndex;
}
const bodyHtml = page.slice(pos).replace(/^\s+/, '');
if (!headItems.some((x) => /^<title>/.test(x)) || !headItems.some((x) => /^<style>/.test(x))) throw new Error('could not find title/style at the top of app/index.html');
if (/<(html|head|body)\b|<!doctype/i.test(page)) throw new Error('app/index.html must stay a fragment');
const SCRIPTS = '<script src="match.js"></script>\n<script src="ai.js"></script>\n';
if (!bodyHtml.includes(SCRIPTS)) throw new Error('script tags for match.js / ai.js not found in app/index.html');

const doc = (headExtra, body) =>
  '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
  headExtra + '\n</head>\n<body>\n' + body + '\n</body>\n</html>\n';

// ---- helpers for inlining ----
// Inline script text: nothing may close the script element early.
const safeScript = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
// JSON as a JS literal: "<" and all non-ASCII characters as \uXXXX (also U+2028/2029), so the page is plain ASCII.
const jsLiteral = (obj) => JSON.stringify(obj).replace(/[<\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

// ---- a) single file ----
const title = headItems.find((x) => /^<title>/.test(x));
const keep = headItems.filter((x) => !/^<link\b/i.test(x) && !/^<title>/.test(x)); // drop the Google Fonts links: system fonts offline
const fontsDropped = headItems.length - keep.length - 1;
const inline =
  '<script>window.GTM_DATA=' + jsLiteral(data) + ';</script>\n' +
  '<script>\n' + safeScript(matchJs) + '\n</script>\n' +
  '<script>\n' + safeScript(aiJs) + '\n</script>\n';
let body1 = bodyHtml.replace(SCRIPTS, () => inline);
// Libraries last: pdf.js, its worker (defines pdfjsWorker, so pdf.js runs the parser on the main thread and never
// starts a Worker, which is unreliable from file://), and mammoth. The page skips loading a library that is already defined.
const libs =
  '<script>/* pdf.js 3.11.174, Apache-2.0, see NOTICE.txt */\n' + safeScript(vend['pdf.min.js']) + '\n</script>\n' +
  '<script>/* pdf.js worker 3.11.174, Apache-2.0 */\n' + safeScript(vend['pdf.worker.min.js']) + '\n</script>\n' +
  '<script>/* mammoth 1.6.0, BSD-2-Clause, see NOTICE.txt */\n' + safeScript(vend['mammoth.browser.min.js']) + '\n</script>';
// put the libraries before the page's own UI script (that script is the last <script> block of the body)
const iUi = body1.lastIndexOf('<script>\n/* ---------- UI');
if (iUi < 0) throw new Error('UI script block not found');
body1 = body1.slice(0, iUi) + libs + '\n' + body1.slice(iUi);
const single = doc(title + '\n' + keep.join('\n'), body1);
mkdirSync(ship, { recursive: true });
writeFileSync(path.join(ship, 'GlobalTalentMatcher.html'), single);

// ---- b) static site ----
const site = path.join(ship, 'site');
rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });
// PWA (website only): manifest, icons, theme colour, service worker registration. Relative URLs: the site lives under a sub-path.
const pwaHead =
  '<link rel="manifest" href="manifest.webmanifest">\n<meta name="theme-color" content="#0a6a5d">\n' +
  '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">';
const swReg = '<script>\nif(\'serviceWorker\' in navigator && window.isSecureContext){ window.addEventListener(\'load\',function(){ navigator.serviceWorker.register(\'./sw.js\').catch(function(){}); }); }\n</script>';
writeFileSync(path.join(site, 'index.html'), doc(headItems.join('\n') + '\n' + pwaHead, bodyHtml + '\n' + swReg));
copyFileSync(app('sw.js'), path.join(site, 'sw.js'));
copyFileSync(app('manifest.webmanifest'), path.join(site, 'manifest.webmanifest'));
mkdirSync(path.join(site, 'icons'), { recursive: true });
for (const f of readdirSync(app('icons'))) if (f.endsWith('.png')) copyFileSync(app('icons/' + f), path.join(site, 'icons', f));
writeFileSync(path.join(site, 'match.js'), matchJs);
writeFileSync(path.join(site, 'ai.js'), aiJs);
writeFileSync(path.join(site, 'listings.json'), listingsRaw);
writeFileSync(path.join(site, 'pdf.worker.min.js'), vend['pdf.worker.min.js']);
// One-page quick guide (guide/): the page as a complete document, its pictures and the PDF.
{
  const g = path.join(root, 'guide'), gs = path.join(site, 'guide');
  mkdirSync(path.join(gs, 'img'), { recursive: true });
  writeFileSync(path.join(gs, 'index.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>\n' + readFileSync(path.join(g, 'index.html'), 'utf8') + '\n</body></html>');
  for (const f of readdirSync(path.join(g, 'img'))) if (f.endsWith('.png')) copyFileSync(path.join(g, 'img', f), path.join(gs, 'img', f));
  copyFileSync(path.join(g, 'Global-Talent-Matcher-Quick-Guide.pdf'), path.join(gs, 'Global-Talent-Matcher-Quick-Guide.pdf'));
}

// ---- c) notices ----
const notice = `Global Talent Matcher: third-party components

This tool is independent and not made by or affiliated with AIESEC.

1. pdf.js 3.11.174 (pdf.min.js and pdf.worker.min.js)
   Copyright 2023 Mozilla Foundation. Licensed under the Apache License, Version 2.0.
   You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
   Unless required by applicable law or agreed to in writing, software distributed under the License is
   distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   Source: https://github.com/mozilla/pdf.js   (files from https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/)

2. mammoth 1.6.0 (mammoth.browser.min.js)
   Copyright (c) 2013, Michael Williamson. All rights reserved.
   Licensed under the BSD 2-Clause License:
   Redistribution and use in source and binary forms, with or without modification, are permitted provided that
   the following conditions are met:
   1. Redistributions of source code must retain the above copyright notice, this list of conditions and the
      following disclaimer.
   2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
      following disclaimer in the documentation and/or other materials provided with the distribution.
   THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED
   WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A
   PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY
   DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
   PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
   CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR
   OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
   Source: https://github.com/mwilliamson/mammoth.js   (file from https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/)
   The mammoth browser bundle also contains small permissively licensed libraries (for example JSZip, bluebird,
   underscore, sax, xmlbuilder); their licences are those of their own projects.

Listing data: a snapshot of public AIESEC Global Talent listings (${data.meta && data.meta.fetched_at ? data.meta.fetched_at : 'date unknown'}).
Check every role on AIESEC before you apply.
`;
writeFileSync(path.join(ship, 'NOTICE.txt'), notice);

const kb = (f) => (statSync(f).size / 1024).toFixed(0) + ' KB';
console.log('single file', kb(path.join(ship, 'GlobalTalentMatcher.html')), '| listings', (data.listings || []).length, '| snapshot', data.meta && data.meta.fetched_at, '| fonts links dropped', fontsDropped);
for (const f of ['index.html', 'match.js', 'ai.js', 'listings.json', 'pdf.worker.min.js', 'sw.js', 'manifest.webmanifest']) console.log('  site/' + f, kb(path.join(site, f)));
