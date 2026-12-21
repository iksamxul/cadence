# Cadence, the site

The showcase page for Cadence, an auto-clicker for Windows. GitHub Pages serves
it from `docs/` at <https://iksamxul.github.io/cadence/>.

Every picture on the page is a capture of the app. The dial in the page is the
app's own rate dial, compiled from its source. The page sets no cookies and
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

- `docs/js/` holds Cadence's rate dial and motion kit, minified and compiled
  from the app's source. Cadence's `package.json` says `"license": "UNLICENSED"`.
  Publishing the page makes that compiled code public. No source files, source
  maps or comments are included.
- The captures show the app at commit `61df821` (see `src/klick-rev.txt`).
  The dial in the page is compiled from that same commit, so the two match.

## Working on it

Everything runs with the tools already installed for Cadence (its
`node_modules`); this repository adds no dependency of its own. The Cadence
repository is expected at `../../Klick`, or wherever `KLICK` points.

| Step | Command | What it does |
| --- | --- | --- |
| Build | `node tools/build.mjs` | Compiles `src/` into `docs/`: the page, the 404 page, the CSS (Cadence's tokens, motion kit and instrument styles first, then `src/styles/site.css`) and the scripts. Takes the dial's source from the commit in `src/klick-rev.txt` with `git archive`, never from files being edited. |
| Preview | `node tools/serve.mjs` | Serves `docs/` at <http://localhost:4173/cadence/> the way Pages will, 404 page included. |
| Pictures | `<Klick>/node_modules/electron/dist/electron.exe tools/encode.cjs [names]` | Crops and encodes the captures listed in `tools/assets.json` into `docs/img/` (WebP at several widths), the launch video (MP4), `docs/og.jpg` and the icons. It records sizes in `src/images.json`. Captures are read from `CAPTURES`, by default `../../Klick/lab/site/shots`. |
| Proof | `<Klick>/node_modules/electron/dist/electron.exe tools/proof.cjs [jobs]` | Runs offscreen. It captures the page at 360, 768, 1440 and 2560 wide in dark and light, with reduced motion, as frame strips of the opening and of the dial being turned. It also checks links, layout, contrast and tab order, works the looks switcher, the theme button and the launch video, and measures weight and timing. Results go to `proof/`, which is not committed. |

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
3. Run `tools/encode.cjs`, then `tools/build.mjs`, then `tools/proof.cjs`.

## Layout

```
src/index.html        the page, with placeholders the build fills (pictures, video, CSS, script)
src/404.html          the not-found page
src/styles/site.css   the page's own layout; colours, type and motion come from Cadence's tokens
src/ts/main.ts        theme, reveals, the opening, the looks switcher, the launch video
src/ts/dial.ts        mounts Cadence's rate dial and the readouts around it
src/images.json       what tools/encode.cjs wrote: every picture's widths and sizes
tools/                build, serve, encode, proof
docs/                 what Pages serves (built; commit it)
```
