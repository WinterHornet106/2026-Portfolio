# Jay Ho Portfolio

Live at jayho.fyi (GitHub Pages, from `main`). Hand-written HTML, CSS and vanilla JS, no framework. Never delete or rename `CNAME`.

Jay is a product/interaction designer, not an engineer: explain technical things plainly and briefly. Messages are short and often have typos, so read intent generously.

## Working rules

- Edit `assets/styles.css` and `assets/main.js`, never the `.min` copies. After any edit to either, run `node tools/slim.mjs`; pages load the slimmed copies and it stamps `?v=` on every page. It drops CSS rules whose class appears in no page or `main.js`, so class names built from parts must start with `is-`.
- Commit or push only when Jay asks. Untracked files in the repo root and `assets/` (studies, source images, videos, `hojicha-*`) are untracked on purpose: never commit them, and stage files by name.
- Back up to `.verbose-backup/` (gitignored) before destructive changes. Old versions and dropped experiments are there and in git.
- Notes in `styles.css` and `main.js` explain why things are the way they are. Read the relevant block before changing it. Later CSS blocks override earlier ones, so check the end of the file.
- Verify against the real file or source before claiming something. Say plainly what you didn't do or couldn't test.
- Don't add change history to this file. Only add a rule that will matter again, in one line.

Before finishing: `node --check assets/main.js`, CSS braces balanced, new image paths exist (broken images hide themselves through `onerror`), no em dashes in visible copy, and look at the page at 1440 and 390, checking for content cut off inside cards as well as sideways scroll.

## Copy

- No em dashes in visible copy. Canadian spelling (colour, but organize).
- Short. One sentence per case-study paragraph. No setup sentences, don't restate the heading, no highlighted key phrases in body text.
- Truthful to the résumé. Jay is graduating from SFU and looking for junior product design roles and internships. No "independent designer", "shipping", AI-focus claims, invented numbers or unsourced statistics.
- Jay's location is "Vancouver & HK". No phone number on the site (the PDF has it).

## Design

- Compact, minimal, Apple-like, and consistent across pages. When in doubt, reduce.
- The whole site is dark. `body.page-dark` is the main site, `page-side` the Playground pages with the lamp, `has-toc cs--mec|carepath|dda` the case studies.
- Use the tokens in `:root` for spacing (4, 8, 12, 16, 24, 32, 48, 64, 96, 128), motion, colour and corners. Don't make motion faster than the tokens unless asked.
- Sections are separated by space, never divider lines. No numbering, uppercase or tracked labels, or gradient pill buttons.
- Heading levels never skip. One H1 per page.
- Case studies have exactly four sections: MEC Problem / Research / Solution / Conclusion; CarePath Problem / Research / Highlights / Outcomes; DDA Constraint / Approach / Highlights / Outcomes. Add detail inside sections, not new ones.
- Text and pictures are simply there on load. Only diagrams and live components animate in, when reached (use `whenReached()` in `main.js`).
- Pictures and videos never crop, except home and Playground cards and MEC's pair of team photos.
- Loop with transform or opacity only, never clip-path. No `backdrop-filter` on the Playground pages: it flickers under the cursor.
- Support reduced motion, touch (44px targets) and no JS.

Tried and rejected, don't bring back: squircle nav, footer game, 3D or swirling sky, split nav drop, peel corner, spray paint, glass or tray project cards, scroll fade-ups, logo hover name, a tea splash in the intro, raised middle phones, hints pointing at the lamp. Keep the custom cursor.

## Pages

- `index.html`, `about.html`, `contact.html`, `404.html` (root-relative paths only), `projects/mec.html`, `carepath.html`, `dda.html`.
- `secret.html` is the Playground. Its projects: `dominos`, `jackalope`, `daylog` (shown as Journo), `switch-fidget` (shown as Digital Macro Switch), `hojicha` (Hojicha Mascot), `pavilion`, `posters`.
- `side-projects.html` and `resume.html` only redirect old links.
- New page: copy the closest existing one, including its head scripts, skip link and nav with the inline script after it. Set its canonical link and add it to `sitemap.xml`.

## Sources of truth

Check claims against these before editing copy. Shared team files are read only.

- MEC: Figma *IAT333 - MEC Client* (`ldOrPdBb1FMBqljZwuCQQ6`), Final Slides and Handover pages. The outcome is the handover; there are no launch or usage numbers.
- CarePath: Figma *IAT 438 Final Project Design* (`Z1LLQTzuPo2tDaIL3TyFlE`) and FigJam *IAT 438 Final Project Notes* (`sWwluHwgSUZAkPh5B4ZH1z`).
- DDA: Figma *Graphic Experimentation*, part4 and part5 decks.
- Jay's own, editable: Figma *Portfolio* (`vhvZpjjvuHOY0ddgh3Y3pE`) and *CREATIVE SPACE*.
- Digital Macro Switch: README in `~/Documents/Claude/SwitchFidget`.

## Known gotchas

- **Résumé:** edit `resume-src/resume.html` (print command in its header), one page only. `.page` clips overflow silently, so measure it before printing. Then remake `assets/resume-page.webp` from `assets/resume.pdf` and bump the PDF's `?v=` on every page.
- **Hojicha is drawn in four places:** `makeFigure()` in `main.js`, `logo-src/rig.py`, `assets/logo.svg`, `assets/side/hojicha-card.svg`. Change all four.
- **Home video cards:** if a clip changes, remake its poster webps. DDA's card also needs its line data; sources are in `.verbose-backup/dda-loop-src/` and `carepath-loop-src/`.
- **Link previews** are in `assets/og/`, made from `tools/og.html`.
- **Sky:** if `DOT` sizes or colours change, measure `LIGHT` again. Never lengthen `JELLY.step`, it blows up.
- **Testing motion:** headless Chrome's animation clock stalls, so step it by hand. Safari paints some animations differently, so check there too. `?intro` forces the home intro.
- **Local preview:** use `.claude/serve.py`; a plain Python server can't seek video.
- `sips -Z` fits the longest side (use `--resampleWidth` for portraits), and `sips -c` always crops from the centre.
