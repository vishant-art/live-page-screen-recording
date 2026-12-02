---
name: live-page-screen-recording
description: Record a live web page (sale page, product page, checkout offer) frame by frame with Playwright for use in video ads, such as a split-screen with the page on top and a speaker below. Eased scroll keyframes, hard cuts timed to spoken words, a live countdown kept at real speed, and no OS screen capture. Use for "record the sale page for the ad", "screen recording of our product page", "split-screen ad with the website", "scroll video of the landing page".
---

# Live page screen recording

Makes a clean, smooth video of one web page by rendering it in a headless browser and saving one screenshot per frame. The result drops straight into a split-screen ad (page on top, person talking below) or a full-screen scroll clip.

## When to use

- A talking-head ad needs the live sale or product page on screen while the speaker mentions the price.
- You want a scroll video of a landing page that lands on the offer at an exact moment.
- The page has a countdown timer that must show the real time left.

Pair it with [`talking-head-ad-edit`](https://github.com/vishant-art/talking-head-ad-edit) for the speaker half, captions and the audio master.

## Why not the screen recorder

**Never use the operating system's screen capture or screen recorder for this.** It records the whole screen, including chat windows, notifications and anything else open, and those frames can end up in a file you share. A headless browser renders only the page you name, at an exact size, with no cursor, scrollbars or notifications.

The second reason is quality. A screen recorder captures at whatever moment the display refreshes, so scrolls stutter and text blurs. Frame-by-frame rendering gives every frame at full sharpness and lets you place a scroll on an exact frame.

## Inputs you need

- The page URL, and the exact text or element you want on screen at each moment (the headline, the price line, the buy button).
- The speaker video, its transcript with word times, and the times of the words the page must match ("only ₹2,899" at 3.3 s). [`talking-head-ad-edit`](https://github.com/vishant-art/talking-head-ad-edit) covers getting word times.
- The final layout: full 9:16, or a split with the page on top.
- If the page has a countdown: the real end time of the offer, with time zone.
- Node 18+, Playwright (`npm i playwright && npx playwright install chromium`), ffmpeg.

## Method

### 1. Decide the frame size

Work out the pixel size the page needs in the final video, then pick a CSS viewport and device pixel ratio (DPR) that give it.

| Layout | Page area in the final 1080x1920 | Viewport (CSS) and DPR |
|---|---|---|
| Split, page on top half | 1080x960 | 540x480 at DPR 2 |
| Full screen 9:16 | 1080x1920 | 540x960 at DPR 2 |
| Square feed | 1080x1080 | 540x540 at DPR 2 |

Why DPR 2: a phone-width viewport (around 400-540 CSS px) gives the mobile layout the buyer actually sees, and DPR 2 renders it at twice the pixels so text stays sharp at 1080 wide. A desktop-width viewport scaled down makes text too small to read in the feed.

### 2. Write the scroll plan

A JSON file with the duration and keyframes. Each keyframe is a time in seconds and a target: an absolute `y`, a CSS `selector`, or visible `text`, each with an optional `offset` in CSS px.

```json
{
  "duration": 7.6,
  "keyframes": [
    {"t": 0,    "y": 0},
    {"t": 1.5,  "y": 30},
    {"t": 3.29, "y": 430},
    {"t": 3.30, "text": "Sale ends", "offset": -75},
    {"t": 5.75, "text": "Sale ends", "offset": 60},
    {"t": 7.6,  "text": "Buy now",   "offset": -280}
  ]
}
```

Rules for a plan that looks right:
- **Ease every move.** The script uses a cubic ease-in-out between keyframes. A linear scroll looks robotic.
- **Hold where the eye needs to read.** A price line needs about 1.5-2 seconds on screen.
- **Hard cut to the price on the spoken word.** Two keyframes 0.01 s apart jump straight to a new position. Place the jump on the frame where the speaker says the price, so the cut lands with the word.
- **Start with a small drift**, not a still frame, so the top half does not look frozen in the first second.
- **Use text targets over pixel values.** Layouts shift between visits (banners, lazy images). A text target finds the element each time.

### 3. Record

```bash
node scripts/record_page.cjs \
  --url "https://example.com/sale" \
  --plan plan.json \
  --out frames/ \
  --width 540 --height 480 --dpr 2 --fps 30 \
  --wait-text "Buy now" \
  --countdown-end 2026-11-30T23:59:59+05:30 \
  --hide "#cookie-banner,.chat-widget"
```

It prints a JSON line with the frame count, the output size, the resolved keyframe positions, and how many countdown fields it set. Run `--help` for all options. Try it first on `examples/sample_page.html` with `examples/sample_plan.json`.

What the script handles and why:
- **A fake clock.** Playwright's clock is installed before the page loads and advanced one frame at a time, so CSS and JS animations step exactly in time with the frames.
- **Late content.** Many store pages build themselves in JavaScript after load. `--wait-text` advances the clock until that text exists, then records.
- **Live countdowns.** With a fake clock, a page countdown runs at the wrong speed (in one recording it ran about six times too fast). The script instead finds the countdown labels (Days, Hours, Min, Sec and common variants) and writes the real time left into the number beside each, every frame.
- **Case.** Labels are often uppercased by CSS while the HTML says "Days". Text matching is case-insensitive.
- **Clean frames.** Smooth scrolling is turned off (the script drives the scroll), scrollbars are hidden, and `--hide` removes cookie banners and chat bubbles.

### 4. Encode and check

```bash
ffmpeg -framerate 30 -i frames/f%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 16 page.mp4
```

Open five frames: the first, one mid-scroll, the frame of the hard cut, the price hold, and the last. Check:
- The price and offer on screen match the live site today and the words the speaker says.
- No cookie banner, chat bubble, pop-up or login prompt.
- If the countdown is visible, it shows a believable time left and counts down.
- No personal data: if the page auto-fills a name, address or phone (a checkout logged in as someone), do not use those frames. Record logged out.

### 5. Stack into a split-screen (optional)

Page on top (1080x960), speaker below (a 1080x960 crop of the 9:16 take):

```bash
ffmpeg -i page.mp4 -i speaker.mp4 -filter_complex \
 "[0:v]fps=30,scale=1080:960,setsar=1,tpad=stop_mode=clone:stop_duration=600[top];[1:v]crop=1080:960:0:380,setsar=1[bot];[top][bot]vstack=inputs=2[v]" \
 -map "[v]" -map 1:a -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -shortest split.mp4
```

The page recording is usually shorter than the take (7.6 s against 24 s in the example below). `tpad` holds the page's last frame, and `-shortest` then ends the file when the speaker's audio ends, so the output is as long as the take. Change the crop `y` (380 here) so the speaker's face sits in the upper third of the bottom half and the chin is not cut. Captions go on the bottom half, a little below the split line, away from the mouth. Then mix and master the audio with [`talking-head-ad-edit`](https://github.com/vishant-art/talking-head-ad-edit).

## Common traps

- **Using the OS screen recorder.** It captures private windows and notifications.
- **A countdown that races.** A fake clock without the countdown rewrite shows a timer ticking several seconds per second. Always pass `--countdown-end` when the page has one.
- **A countdown that is wrong.** The end time must be the real offer end, with the right time zone.
- **Text targets that match the wrong element.** "Buy" can match the menu. Use the longer, unique text ("Buy now for ₹2,899") or a selector.
- **Desktop viewport.** Shrinking a desktop page to 1080 wide makes text unreadable. Record at phone width with DPR 2.
- **Recording days before export.** Prices and offers change. Record on the day you export, or re-check the price against the frames.
- **Bot checks.** Some store pages show a bot check to headless browsers. If the first frame shows a challenge page, record from a saved copy of the page you opened in a normal browser, and check the prices match the live page.

## Worked example

All details are made up.

A 24-second talking-head ad for a sale. The speaker says "it's ₹2,899 till Sunday" at 3.30 s and "tap buy now" at 7.2 s.

1. Layout: split screen. Viewport 540x480 at DPR 2.
2. Plan: small drift 0-1.5 s; scroll toward the offer block until 3.29 s; hard cut at 3.30 s to "Sale ends" minus 75 px so the price and countdown fill the frame; slow drift down to the buy button by 7.6 s.
3. Recorded with `--wait-text "Buy now" --countdown-end 2026-11-30T23:59:59+05:30 --hide "#chat"`. Output: 228 frames, 1080x960, 4 countdown fields set.
4. Five frames checked: price ₹2,899 and MRP ₹3,999 match the live page on the export date; countdown reads 2 days and some hours, ticking.
5. Stacked over the 24-second speaker take with the crop at y=380, the page's last frame held from 7.6 s to the end; captions on the bottom half. Mixed and mastered with [`talking-head-ad-edit`](https://github.com/vishant-art/talking-head-ad-edit).

## What good output looks like

- `page.mp4` at the exact size the layout needs, smooth scroll, sharp text, no browser chrome.
- The hard cut to the price lands on the spoken word, within a frame or two.
- Countdown (if any) shows the real time left.
- A short note: the URL, the date and time recorded, the price seen on the page, and the five frames checked.
