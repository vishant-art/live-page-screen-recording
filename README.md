# live-page-screen-recording

Records a web page frame by frame for ads, with smooth scrolling and a countdown that shows real time.

A Claude Code skill. It is part of [cosmisk-skills](https://github.com/vishant-art/cosmisk-skills), a set of skills for running Meta ads for D2C brands. The lessons come from Smashed, our performance marketing agency. Published by [Cosmisk](https://cosmisk.com).

## Install

```bash
git clone https://github.com/vishant-art/live-page-screen-recording ~/.claude/skills/live-page-screen-recording
```

Start a new Claude Code session and the skill loads. To use it in one project only, clone it into that project's `.claude/skills/` folder.

## Needs

- Node 18 or newer.
- Playwright with Chromium, installed in the folder you run the script from: `npm i playwright && npx playwright install chromium`.
- ffmpeg to turn the frames into a video (`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Ubuntu).
- Some store pages show a bot check to headless browsers; then record a saved copy of the page.

## First run

Record the bundled example page (a made-up sale page with a countdown) and encode it:

```bash
npm i playwright && npx playwright install chromium
node ~/.claude/skills/live-page-screen-recording/scripts/record_page.cjs --url "file://$HOME/.claude/skills/live-page-screen-recording/examples/sample_page.html" --plan ~/.claude/skills/live-page-screen-recording/examples/sample_plan.json --out frames/ --wait-text "Buy now" --countdown-end 2030-01-01T00:00:00+05:30
ffmpeg -framerate 30 -i frames/f%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 16 page.mp4
```

The script prints one JSON line with `"frames":120`, `"size":"1080x960"` and `"countdown_fields_set":4`. `page.mp4` is 4 seconds: a slow drift, a hard cut to the price and the countdown at 1.2 s, then a scroll to the Buy now button. Then tell Claude "record our sale page for a split-screen ad" with the URL.

## Inside

- `SKILL.md`: the method and the rules, with the reason for each.
- `scripts/`: helper scripts. Run any of them with `--help` first.

- `examples/`: sample data to try the scripts on.

## Use with care

Read the rules in SKILL.md and check what Claude produces before you use it. Example numbers are labelled as examples. Nothing here promises a result.

## Licence

MIT. See [LICENSE](LICENSE).
