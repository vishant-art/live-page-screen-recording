#!/usr/bin/env node
// Record a web page frame by frame with Playwright, following eased scroll keyframes.
// No OS screen capture: only the page itself is rendered and saved.
//
// Usage: node record_page.cjs --url <url> --plan <plan.json> --out <frames_dir> [options]
// Run with --help for all options.

const fs = require('fs');
const path = require('path');

const HELP = `
record_page.cjs - frame-by-frame recording of one web page for video ads

Required:
  --url <url>          Page to record (https://... or file:///...)
  --plan <file.json>   Scroll plan (see below)
  --out <dir>          Folder for frames f0000.jpg, f0001.jpg, ...

Options:
  --width <px>         CSS viewport width   (default 540)
  --height <px>        CSS viewport height  (default 480)
  --dpr <n>            Device pixel ratio   (default 2; 540x480 at 2 = 1080x960)
  --fps <n>            Frames per second    (default 30)
  --mobile             Emulate a phone (isMobile, hasTouch). Default on; use --no-mobile to turn off
  --wait-text <text>   Wait until an element containing this text exists before recording
  --countdown-end <iso>  If the page has a live countdown, write the real time left
                       into it on every frame (e.g. 2026-11-30T23:59:59+05:30)
  --hide <css>         Extra CSS selectors to hide (cookie banners, chat widgets), comma separated
  --quality <n>        JPEG quality (default 92)

Plan file (JSON):
  {
    "duration": 7.6,
    "keyframes": [
      {"t": 0,    "y": 0},
      {"t": 1.5,  "y": 30},
      {"t": 3.29, "y": 430},
      {"t": 3.30, "text": "Sale ends", "offset": -75},
      {"t": 5.75, "selector": "#offer", "offset": 60},
      {"t": 7.6,  "text": "Buy now", "offset": -280}
    ]
  }
  Each keyframe gives a time in seconds and a scroll target:
    "y"         absolute scroll position in CSS px, or
    "selector"  a CSS selector; target = element top + offset, or
    "text"      visible text to find (case-insensitive); target = element top + offset
  Between keyframes the scroll is eased (cubic in-out). Two keyframes 0.01 s apart
  make a hard cut (use it to jump straight to a price line on a spoken word).

Then encode, for example:
  ffmpeg -framerate 30 -i <out>/f%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 16 page.mp4

Needs: Node 18+ and Playwright (npm i playwright && npx playwright install chromium).
`;

function parseArgs(argv) {
  const a = { width: 540, height: 480, dpr: 2, fps: 30, mobile: true, quality: 92 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    switch (k) {
      case '--help': case '-h': a.help = true; break;
      case '--url': a.url = next(); break;
      case '--plan': a.plan = next(); break;
      case '--out': a.out = next(); break;
      case '--width': a.width = +next(); break;
      case '--height': a.height = +next(); break;
      case '--dpr': a.dpr = +next(); break;
      case '--fps': a.fps = +next(); break;
      case '--mobile': a.mobile = true; break;
      case '--no-mobile': a.mobile = false; break;
      case '--wait-text': a.waitText = next(); break;
      case '--countdown-end': a.countdownEnd = next(); break;
      case '--hide': a.hide = next(); break;
      case '--quality': a.quality = +next(); break;
      default: console.error(`Unknown option ${k}. Use --help.`); process.exit(2);
    }
  }
  return a;
}

const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

(async () => {
  const a = parseArgs(process.argv.slice(2));
  if (a.help || !a.url || !a.plan || !a.out) { console.log(HELP); process.exit(a.help ? 0 : 2); }

  let chromium;
  // Look in the folder you run from as well as next to this script, so `npm i playwright` in your project works.
  try { ({ chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }))); }
  catch { console.error('Playwright not found. Run: npm i playwright && npx playwright install chromium'); process.exit(1); }

  const plan = JSON.parse(fs.readFileSync(a.plan, 'utf8'));
  if (!plan.duration || !Array.isArray(plan.keyframes) || plan.keyframes.length < 2) {
    console.error('Plan needs "duration" and at least 2 "keyframes".'); process.exit(2);
  }
  fs.mkdirSync(a.out, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: a.width, height: a.height },
    deviceScaleFactor: a.dpr, isMobile: a.mobile, hasTouch: a.mobile,
  });

  // A fake clock makes animations step exactly one frame at a time.
  await page.clock.install();
  await page.goto(a.url, { waitUntil: 'load', timeout: 60000 });

  // Some pages render content late (client-side apps). Advance the fake clock until it appears.
  if (a.waitText) {
    let found = false;
    for (let k = 0; k < 120 && !found; k++) {
      await page.clock.runFor(250);
      found = await page.evaluate(t => document.body && document.body.innerText.toLowerCase().includes(t.toLowerCase()), a.waitText);
      if (!found) await page.waitForTimeout(150);
    }
    if (!found) { console.error(`Text not found on page: "${a.waitText}"`); await browser.close(); process.exit(1); }
  }
  await page.waitForLoadState('networkidle').catch(() => {});

  // Instant scrolling (we drive it ourselves), no scrollbars, optional hidden widgets.
  let css = 'html{scroll-behavior:auto!important} ::-webkit-scrollbar{display:none}';
  if (a.hide) css += ` ${a.hide}{display:none!important}`;
  await page.addStyleTag({ content: css });

  // Resolve keyframe targets to absolute scroll positions once, before recording.
  const K = [];
  for (const kf of plan.keyframes) {
    let y = kf.y;
    if (y === undefined) {
      y = await page.evaluate(({ selector, text }) => {
        let el = null;
        if (selector) el = document.querySelector(selector);
        else if (text) {
          const want = text.toLowerCase();
          // Labels are often uppercased by CSS, so compare lower-cased text. Pick the smallest matching element.
          const all = [...document.querySelectorAll('body *')].filter(e => e.textContent.toLowerCase().includes(want));
          el = all.sort((p, q) => p.textContent.length - q.textContent.length)[0] || null;
        }
        return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null;
      }, kf);
      if (y === null) { console.error(`Keyframe target not found: ${JSON.stringify(kf)}`); await browser.close(); process.exit(1); }
      y += kf.offset || 0;
    }
    K.push([kf.t, Math.max(0, y)]);
  }
  K.sort((p, q) => p[0] - q[0]);

  const yAt = t => {
    for (let i = 0; i < K.length - 1; i++) {
      const [t0, y0] = K[i], [t1, y1] = K[i + 1];
      if (t <= t1) return t1 === t0 ? y1 : y0 + (y1 - y0) * ease(Math.min(1, Math.max(0, (t - t0) / (t1 - t0))));
    }
    return K[K.length - 1][1];
  };

  // A fake clock runs a page countdown at the wrong speed. Instead, write the real time left
  // into the countdown each frame: find labels DAYS/HOURS/MIN(S)/SEC(S) (any case) and set the
  // two-digit number just before each label.
  const endMs = a.countdownEnd ? Date.parse(a.countdownEnd) : null;
  if (a.countdownEnd && Number.isNaN(endMs)) { console.error('Bad --countdown-end date'); process.exit(2); }
  const startMs = Date.now();
  const setCountdown = ms => page.evaluate(ms => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const v = { DAYS: Math.floor(s / 86400), HOURS: Math.floor(s / 3600) % 24, HRS: Math.floor(s / 3600) % 24,
      MIN: Math.floor(s / 60) % 60, MINS: Math.floor(s / 60) % 60, MINUTES: Math.floor(s / 60) % 60,
      SEC: s % 60, SECS: s % 60, SECONDS: s % 60 };
    let n = 0;
    for (const lab of document.querySelectorAll('body *')) {
      if (lab.childElementCount !== 0) continue;
      const t = lab.textContent.trim().toUpperCase();
      const prev = lab.previousElementSibling;
      if (t in v && prev && /^\d{1,4}$/.test(prev.textContent.trim())) { prev.textContent = String(v[t]).padStart(2, '0'); n++; }
    }
    return n;
  }, ms);

  const frames = Math.round(plan.duration * a.fps);
  let countdownHits = 0;
  for (let i = 0; i < frames; i++) {
    await page.evaluate(y => window.scrollTo(0, y), Math.round(yAt(i / a.fps)));
    await page.clock.runFor(1000 / a.fps);
    if (endMs) countdownHits = await setCountdown(endMs - startMs - (i * 1000) / a.fps);
    await page.screenshot({ path: path.join(a.out, `f${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: a.quality });
  }
  await browser.close();

  console.log(JSON.stringify({
    frames, fps: a.fps, size: `${a.width * a.dpr}x${a.height * a.dpr}`,
    keyframes: K, countdown_fields_set: endMs ? countdownHits : 'off', out: a.out,
  }));
  if (endMs && countdownHits === 0) console.error('Warning: --countdown-end given but no countdown labels were found.');
})();
