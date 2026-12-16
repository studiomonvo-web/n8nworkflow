// OLX Surabaya extraction via real Chromium (headed on Instabox desktop DISPLAY=:1).
// OLX blocks headless/automation fingerprints, so: headed browser, automation flag off,
// realistic UA, wait for listing links, capture DOM cards + API calls seen.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const TARGET = 'https://www.olx.co.id/properti/rumah-dijual/surabaya/';
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  headless: false,
  args: ['--no-sandbox', '--disable-gpu', '--disable-blink-features=AutomationControlled', '--window-size=1280,900'],
});
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  viewport: { width: 1280, height: 900 },
  locale: 'id-ID',
});
const page = await ctx.newPage();
const apiCalls = [];
page.on('response', (r) => {
  const u = r.url();
  if (u.includes('/api/') && u.includes('olx.co.id')) apiCalls.push(`${r.status()} ${u.slice(0, 160)}`);
});
let loadError = '';
try {
  await page.goto(TARGET, { waitUntil: 'domcontentloaded', timeout: 60000 });
} catch (e) { loadError = String(e.message).slice(0, 200); }
await page.waitForTimeout(9000);
try { await page.waitForSelector('a[href*="/item/"]', { timeout: 20000 }); } catch {}
const data = await page.evaluate(() => {
  const anchors = [...document.querySelectorAll('a[href*="/item/"]')];
  const seen = new Set(); const items = [];
  for (const a of anchors) {
    const href = a.href;
    if (seen.has(href)) continue; seen.add(href);
    let card = a.closest('li') || a.closest('[data-aut-id]') || a.parentElement?.parentElement || a;
    let text = (card.innerText || '').replace(/\s+/g, ' ').trim();
    if (text.length < 10) text = (a.innerText || '').replace(/\s+/g, ' ').trim();
    items.push({ href, text: text.slice(0, 300) });
  }
  return { title: document.title, h1: document.querySelector('h1')?.innerText || '', bodyStart: document.body.innerText.slice(0, 400), items };
}).catch((e) => ({ error: String(e.message).slice(0, 200), items: [] }));
await page.screenshot({ path: '/data/workspace/olx-shot.png', fullPage: false }).catch(() => {});
console.log('loadError:', loadError || '-');
console.log('title:', data.title, '| h1:', data.h1);
console.log('bodyStart:', String(data.bodyStart || data.error || '').replace(/\s+/g, ' ').slice(0, 300));
console.log('items:', data.items?.length || 0);
for (const it of (data.items || []).slice(0, 5)) console.log('-', it.text.slice(0, 140), '|', it.href.slice(0, 90));
console.log('apiCalls:', [...new Set(apiCalls)].slice(0, 12).join('\n'));
fs.writeFileSync('/data/workspace/olx-listings.json', JSON.stringify(data, null, 2));
await browser.close();
console.log('DONE');
