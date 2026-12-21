# Cadence, the site

The showcase page for Cadence, an auto-clicker for Windows. GitHub Pages serves
it from `docs/` at <https://iksamxul.github.io/cadence/>.

The page is a scroll film: one held stage, drawn in WebGL 2 by the page's own
code (no library), that tells how Cadence is built in ten chapters, from the
rate dial's blueprint to the whole Studio. The Studio, the looks, the pill and
the orb in it are captures of the app; every figure on screen (rates,
intervals, the timing spreads) is worked out at build time by the app's own
code. The bar is the app's liquid glass. With reduced motion, or without
WebGL 2, the page is a still story: one poster frame and the words for each
chapter. The page sets no cookies and
loads nothing from other sites: fonts, pictures, the video and the scripts all
come from `docs/`. Both pages carry a content security policy that allows only
their own files, so a stray outside request would be blocked.

## Publishing (the first time)

Nothing here has been pushed yet. These steps make it live.

1. **Create the repository.** On GitHub choose New repository, owner
   `iksamxul`, name `cadence`, visibility **Public**. Leave "Add a README",
   ".gitignore" and "license" unticked, so the repository starts empty.
   (GitHub Pages on a free account needs a public repository.)
   With the GitHub CLI instead: `gh repo create iksamxul/cadence --public`
2. **Push this folder.** From this folder:

   ```sh
   git remote add origin https://github.com/iksamxul/cadence.git
   git push -u origin main
   ```

3. **Turn on Pages.** In the repository go to Settings, then Pages. Under
   "Build and deployment" set Source to **Deploy from a branch**, Branch to
   **main** and the folder to **/docs**, then Save.
   With the GitHub CLI instead:
   `gh api -X POST repos/iksamxul/cadence/pages -f "source[branch]=main" -f "source[path]=/docs"`
4. **Wait for the first deployment.** The Actions tab shows a run named
   "pages build and deployment". When it is green, open
   <https://iksamxul.github.io/cadence/>. "Enforce HTTPS" is on by default
   for github.io addresses.
5. **Check the 404 page.** Open <https://iksamxul.github.io/cadence/no-such-page>.
   Pages answers any missing address with `docs/404.html`. That page uses
   absolute `/cadence/...` paths, so it is styled at any depth.
6. **Optional: the link preview.** Settings, General, Social preview: upload
   `docs/og.jpg`. The page already names it in its Open Graph tags.

`docs/.nojekyll` tells Pages to serve the folder as it is, with no Jekyll pass.

### The download button

"Get Cadence" points to <https://github.com/iksamxul/cadence/releases/latest>.
While there is no release, that address shows an empty releases page, and the
page says that a release is coming. To publish one, go to Releases, then
"Draft a new release", give it a tag (for example `v0.1.0`), attach the
installer, and publish it. The button needs no change.

### Before you publish: what becomes public

- `docs/js/` holds parts of Cadence compiled from the app's source: its motion
  kit, its liquid glass, and the formatters and timing maths behind the
  film's figures. Cadence's `package.json` says `"license": "UNLICENSED"`.
  Publishing the page makes that compiled code public. No source files, source
  maps or comments are included.
- The code is taken from commit `2fd8520` (see `src/klick-rev.txt`), the
  newest when this was built, so the film's figures and its seven timing
  kinds (ex-Gaussian and Weibull included) are the app's current ones. The
  captures were taken on 21 December 2026 from the working tree whose layout
  work became that commit (tabs in the command bar). Work on the Stage tab
  was still in progress then; recapture when it is committed.

## Working on it

Everything runs with the tools already installed for Cadence (its
`node_modules`); this repository adds no dependency of its own. The Cadence
repository is expected at `../../Klick`, or wherever `KLICK` points.

| Step | Command | What it does |
| --- | --- | --- |
| Build | `node tools/build.mjs` | Compiles `src/` into `docs/`: the page, the 404 page, the CSS (Cadence's tokens, glass and motion kit styles first, then `src/styles/site.css`) and the scripts. Works out the film's figures with the app's own humanize code. Takes Cadence's source from the commit in `src/klick-rev.txt` with `git archive`, never from files being edited. |
| Preview | `node tools/serve.mjs` | Serves `docs/` at <http://localhost:4173/cadence/> the way Pages will, 404 page included. |
| Pictures | `<Klick>/node_modules/electron/dist/electron.exe tools/encode.cjs [names]` | Crops and encodes the captures listed in `tools/assets.json` into `docs/img/` (WebP at several widths), the launch video (MP4), `docs/og.jpg` and the icons. It records sizes in `src/images.json`. Captures are read from `CAPTURES`, by default `../../Klick/lab/site/shots`. |
| Film frames | `<Klick>/node_modules/electron/dist/electron.exe tools/film.cjs posters` | Draws the poster frames of the still story from the film itself, offscreen, into `film/` beside the captures; `tools/encode.cjs poster-ghost,poster-0,...,poster-9` then encodes them. `film.cjs frames 1440x900 0.5,1.5` draws any frames for a look. |
| Proof | `<Klick>/node_modules/electron/dist/electron.exe tools/proof.cjs [jobs] [--gpu]` | Runs offscreen. It captures the page at 360, 768, 1440 and 2560 wide in dark and light, with reduced motion, and as a frame strip down the film. It checks links, layout, the fit of every chapter's words, contrast and tab order, follows the film's links, works the theme button and the launch video, and measures weight and timing. Software GL unless `--gpu` (an offscreen window shows a WebGL canvas in captures only without the GPU), so time the scroll with `scroll --gpu`. Results go to `proof/`, which is not committed. |

### Taking new captures

The captures come from the app itself, run hidden and muted with its test
switches (`CADENCE_TEST=1`, simulated engine, a throwaway profile). No window
is shown and no real input is sent. The drivers live with the app, in
`Klick/lab/site/` (`scenes.mjs`, `compact.mjs`, `launch.mjs`, `run.sh`). They
run against a `git archive` of one commit served by Vite on port 5371. After
new captures:

1. Put the commit they were taken from in `src/klick-rev.txt`.
2. Check the crop boxes in `tools/assets.json`, which are in CSS pixels of a
   1440 by 900 window, if the app's layout moved.
3. Run `tools/encode.cjs`, then `tools/build.mjs`, then `tools/film.cjs posters`,
   `tools/encode.cjs` for the posters and `tools/build.mjs` again, then
   `tools/proof.cjs`.

## Layout

```
src/index.html        the page, with placeholders the build fills (pictures, video, CSS, script)
src/404.html          the not-found page
src/styles/site.css   the page's own layout; colours, type and motion come from Cadence's tokens
src/ts/main.ts        theme, the bar's liquid glass, reveals, the film's links, the launch video
src/ts/film/          the film: gl.ts (WebGL 2 helpers), world.ts (the scene, camera and
                      what each chapter shows), hud.ts (callouts, readout, ruler), index.ts
src/film-studio.json  where the Studio's panels sit in the capture the film assembles
src/images.json       what tools/encode.cjs wrote: every picture's widths and sizes
tools/                build, serve, encode, film frames, proof
docs/                 what Pages serves (built; commit it)
```
