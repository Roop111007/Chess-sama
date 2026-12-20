import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const outDir = 'promo-output';
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({
  viewport: { width: 1080, height: 1920 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  recordVideo: { dir: outDir, size: { width: 1080, height: 1920 } }
});
const page = await context.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', err => console.log('Page error:', err.message));
await page.goto('https://playmychess.vercel.app/Player_app/player.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(3500);

await page.addStyleTag({ content: `
  #promoOverlay{position:fixed;z-index:2147483647;left:0;right:0;top:0;padding:72px 44px 30px;
    background:linear-gradient(180deg,rgba(4,10,20,.94),rgba(4,10,20,0));color:#fff;
    font:900 48px/1.08 system-ui,sans-serif;letter-spacing:-1px;text-shadow:0 3px 16px #000;
    pointer-events:none;min-height:220px}
  #promoOverlay small{display:block;margin-top:18px;font-size:23px;line-height:1.3;color:#9fe8d5;letter-spacing:1px}
  #promoFooter{position:fixed;z-index:2147483647;left:0;right:0;bottom:0;padding:32px 38px 58px;
    background:linear-gradient(0deg,rgba(4,10,20,.94),rgba(4,10,20,0));color:#fff;
    font:700 25px system-ui,sans-serif;text-align:center;pointer-events:none}
`});
await page.evaluate(() => {
  const a=document.createElement('div'); a.id='promoOverlay'; a.innerHTML='CHESS-SAMA<small>PUZZLES • BOTS • ONLINE CHESS</small>';
  const b=document.createElement('div'); b.id='promoFooter'; b.textContent='PLAYMYCHESS.VERCEL.APP';
  document.body.append(a,b);
});
const caption = async (main, sub, footer='PLAYMYCHESS.VERCEL.APP') => {
  await page.evaluate(({main,sub,footer}) => {
    const a=document.querySelector('#promoOverlay'), b=document.querySelector('#promoFooter');
    if(a) a.innerHTML=main+'<small>'+sub+'</small>'; if(b)b.textContent=footer;
  }, {main,sub,footer});
};
const pause = ms => page.waitForTimeout(ms);

await caption('TRAIN YOUR TACTICS','A PUZZLE FOR EVERY LEVEL');
await pause(2400);
try {
  await page.locator('#chooseDifficulty').click();
  await pause(700);
  const easy = page.locator('#levelgrid button').first();
  if (await easy.count()) await easy.click();
  await pause(2600);
} catch(e) { console.log('Puzzle interaction skipped:', e.message); }

await caption('PLAY AGAINST THE BOT','PICK YOUR CHALLENGE');
try {
  await page.locator('#playhome').click({timeout:2500});
} catch {}
await pause(700);
try { await page.locator('#botTab').click(); } catch {}
await pause(3000);

await caption('TAKE IT ONLINE','FIND AN OPPONENT OR CREATE A PRIVATE ROOM');
try { await page.locator('#matchTab').click(); } catch {}
await pause(3300);

await caption('MAKE EVERY MOVE COUNT','CLOCKS • PREMOVES • ENGINE HINTS');
try { await page.locator('#puzzlesTab').click(); } catch {}
await pause(1800);
await caption('CHESS-SAMA','YOUR NEXT MOVE STARTS HERE','playmychess.vercel.app');
await pause(1800);

await context.close();
await browser.close();
const files = fs.readdirSync(outDir).filter(f => f.endsWith('.webm'));
if (!files.length) throw new Error('Playwright did not produce a screen recording.');
fs.renameSync(path.join(outDir, files[0]), path.join(outDir, 'chess-sama-live-capture.webm'));
console.log('Recorded live website UI.');

// Trigger capture workflow after adding the workflow definition.
