# Cadence, the site

The showcase page for Cadence, an auto-clicker for Windows. GitHub Pages serves
it from `docs/` at <https://iksamxul.github.io/cadence/>.

It is one page: first the story, then the information. The story is a scroll
film: a fixed stage, drawn in WebGL 2 by the page's own code (no library), that
tells how Cadence is built in ten chapters, from the rate dial's blueprint to
the whole Studio. Then each part of Cadence follows in depth (Stage, Spatial,
Flow and the recorder, Humanize, Arena, looks and access, profiles and keys): a
large capture with callouts pinned to its controls, and what it does and what
you can set. Safety, the launch, installing, questions and release notes close
the page. The bar's links are anchors, and the address follows the section on
screen. Every figure on screen (rates, intervals, the timing spreads) is worked
out at build time by the app's own code. The bar is the app's liquid glass.
With reduced motion, or without WebGL 2, the story is still: one poster frame
and the words for each chapter. The page sets no cookies and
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
- The code and the Studio captures are from commit `8577f0b` (see
  `src/klick-rev.txt`), with the machined instrument family. The ten looks in
  the looks switcher, each in the dark and the light theme, were captured from
  commit `03507cf`. The 0.2.1 installer on GitHub is built from commit
  `4e64df9`, which has both and fixes 0.2.0's title-bar and pill buttons.

## Working on it

Everything runs with the tools already installed for Cadence (its
`node_modules`); this repository adds no dependency of its own. The Cadence
repository is expected at `../../Klick`, or wherever `KLICK` points.

| Step | Command | What it does |
| --- | --- | --- |
| Build | `node tools/build.mjs` | Compiles `src/` into `docs/`: the page, the 404 page, the CSS (Cadence's tokens, glass and motion kit styles first, then `src/styles/site.css`) and the scripts. Works out the film's figures with the app's own humanize code. Takes Cadence's source from the commit in `src/klick-rev.txt` with `git archive`, never from files being edited. |
| Preview | `node tools/serve.mjs` | Serves `docs/` at <http://localhost:4173/cadence/> the way Pages will, 404 page included. |
| Pictures and video | `python tools/encode.py [names]` | Crops the captures listed in `tools/assets.json` (masters taken at device scale 2, the pill and orb at 3) and downscales them with Lanczos to each width, never above the master. Writes AVIF (quality 82, 4:4:4) and WebP (quality 90) at every width, and one JPEG or PNG fallback. Encodes the launch frames (60 fps, stepped on the app's own clock) as AV1 in WebM and H.264 High in MP4 at 1440 and 2132 lines. Records sizes in `src/images.json` and removes files nothing names. Needs Pillow 12 or later and ffmpeg with libsvtav1 and libx264, on the machine that encodes only. |
| Card and icons | `<Klick>/node_modules/electron/dist/electron.exe tools/encode.cjs og` | Draws `docs/og.jpg`. Without a name it also redraws the icons. |
| Film frames | `<Klick>/node_modules/electron/dist/electron.exe tools/film.cjs posters` | Draws the poster frames of the still story from the film itself, offscreen, at 3840 by 2400, into `film/` beside the captures; `python tools/encode.py poster-ghost,poster-0,...,poster-9` then encodes them. `film.cjs frames 1440x900 0.5,1.5` draws any frames for a look. |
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
   1706 by 1066 window, and the callouts' points in `src/index.html` (the same
   pixels), if the app's layout moved.
3. Run `tools/encode.py`, then `tools/build.mjs`, then `tools/film.cjs posters`,
   `tools/encode.py` for the posters and `tools/build.mjs` again, then
   `tools/proof.cjs`.

## Layout

```
src/index.html        the page, with placeholders the build fills (pictures, video, CSS, script)
src/404.html          the not-found page
src/partials/         the head, the bar and the foot, shared by both pages
src/styles/site.css   the page's own layout; colours, type and motion come from Cadence's tokens
src/ts/main.ts        theme, the bar's liquid glass, reveals, the film's links, the launch video
src/ts/film/          the film: gl.ts (WebGL 2 helpers), world.ts (the scene, camera and
                      what each chapter shows), hud.ts (callouts, readout, ruler), index.ts
src/film-studio.json  where the Studio's panels sit in the capture the film assembles
src/images.json       what tools/encode.py wrote: every picture's formats, widths and sizes
tools/                build, serve, encode, film frames, proof
docs/                 what Pages serves (built; commit it)
```
