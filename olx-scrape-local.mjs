// OLX Surabaya via headed Edge on the local (residential-IP) machine.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: false,
  args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--window-size=1280,900', '--start-minimized'],
});
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  viewport: { width: 1280, height: 900 }, locale: 'id-ID',
});
const page = await ctx.newPage();
await page.goto('https://www.olx.co.id/properti/rumah-dijual/surabaya/', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => console.log('goto error:', String(e.message).slice(0, 160)));
await page.waitForTimeout(9000);
try { await page.waitForSelector('a[href*="/item/"]', { timeout: 25000 }); } catch {}
const data = await page.evaluate(() => {
  const anchors = [...document.querySelectorAll('a[href*="/item/"]')];
  const seen = new Set(); const items = [];
  for (const a of anchors) {
    if (seen.has(a.href)) continue; seen.add(a.href);
    const card = a.closest('li') || a.closest('[data-aut-id]') || a.parentElement?.parentElement || a;
    let text = (card.innerText || '').replace(/\s+/g, ' ').trim();
    if (text.length < 10) text = (a.innerText || '').replace(/\s+/g, ' ').trim();
    items.push({ href: a.href, text: text.slice(0, 300) });
  }
  return { title: document.title, h1: document.querySelector('h1')?.innerText || '', bodyStart: document.body.innerText.slice(0, 400), items };
}).catch((e) => ({ error: String(e.message).slice(0, 200), items: [] }));
await page.screenshot({ path: path.join(ROOT, 'data', 'olx-local-shot.png') }).catch(() => {});
console.log('title:', data.title, '| h1:', data.h1);
console.log('bodyStart:', String(data.bodyStart || data.error || '').replace(/\s+/g, ' ').slice(0, 300));
console.log('items:', data.items?.length || 0);
for (const it of (data.items || []).slice(0, 5)) console.log('-', it.text.slice(0, 140), '|', it.href.slice(0, 90));
fs.writeFileSync(path.join(ROOT, 'data', 'olx-local-listings.json'), JSON.stringify(data, null, 2));
await browser.close();
console.log('DONE');
