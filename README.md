# Cutline

Turn any image into a clean, Cricut-ready SVG — or a transparent PNG.
Everything runs on your machine. No account, no upload, no subscription.

**[Download for Windows](https://github.com/TheDevMarcus/cutline/releases/latest)**

The installer isn't code signed, so Windows shows "Windows protected your PC"
the first time. Click *More info* → *Run anyway*. It updates itself after that.

## Why

Design Space makes you hand-erase the background of every PNG you upload, and
splitting a multi-colour image into layers is a paid Cricut Access feature.
An SVG with one group per colour sidesteps both — Design Space separates the
layers automatically, for free.

## Using it

Drop an image in (or paste one with Ctrl+V). It traces to SVG and shows you
the result.

- **Save SVG** — vector cut lines. Best for logos, line art, text, clipart.
- **Remove background** — if the trace isn't what you wanted, this strips the
  background off the original and gives you a transparent PNG instead. Best
  for photos.

**Width** sets the real-world size, so it lands in Design Space at the right
size instead of needing a resize every time. **Colors** sets how many layers
to split into. **Edge** tunes how aggressively the background is cut.

Ctrl+S saves, Ctrl+O opens, Esc starts over.

## What it does to the SVG

Design Space is picky. Cutline handles this automatically:

- Strips all strokes — a stroked path with no fill renders solid black in Design Space
- Groups paths by colour, so each colour becomes its own layer
- Sets real size in inches with a proper `viewBox`
- Drops the traced white background slab
- Drops slivers under 0.035" that can't be weeded out of vinyl
- Removes text, clip paths, patterns and other unsupported elements
- Warns if the file exceeds Cricut's 5000-path upload limit

## Running it

```sh
npm install
./run.sh
```

`run.sh` calls the Electron binary directly, so it works from any shell —
including ones where `node` isn't on PATH (nvm shells, desktop launchers).
`npm start` only works from a shell that has node loaded.

## Releasing

Auto-update runs off GitHub Releases. The installed app checks on launch and
every 6 hours, downloads in the background, and shows a "Restart" pill in the
title bar; if it's ignored, the update installs on next quit.

To cut a release, bump `version` in `package.json`, then:

```sh
git tag v0.2.0 && git push origin v0.2.0   # the tag must exist first —
                                           # GitHub rejects a published
                                           # release without one
PUBLISH_MODE=always ./test/build-win.sh
```

That builds the installer and uploads the `.exe`, its `.blockmap` and
`latest.yml` to the release. `latest.yml` is what the updater reads, so the
release must be published, not a draft.

Verify the feed afterwards:

```sh
./test/run-updcheck.sh && cat upd.log
```

That drives electron-updater's real `NsisUpdater` against the live release
(faking `win32` so it asks for `latest.yml` rather than `latest-linux.yml`)
and checks the version, filename, size and hash line up.

## Building the installer only

```sh
./test/build-win.sh    # -> dist/Cutline-Setup-x.y.z.exe, no upload
```

Needs Wine on Linux. The least painful route on SteamOS is electron-builder's
container image, since anything installed with pacman gets wiped by SteamOS
updates:

```sh
docker run --rm -ti -v "$PWD":/project -w /project electronuserland/builder:wine \
  sh -c "npm install && npm run dist"
```

The installer is unsigned, so Windows SmartScreen will show
"Windows protected your PC" the first time. Click *More info* → *Run anyway*.

## Tests

```sh
./test/run-smoke.sh && cat smoke.log    # pipeline checks
./test/run-shots.sh                     # renders UI screenshots to test/shots/
```

## Built with

- [VTracer](https://github.com/visioncortex/vtracer) (WASM) for tracing — MIT
- Electron for the shell
- Background removal is a border-seeded flood fill with feathered, de-fringed
  edges — no model, no download, works offline
