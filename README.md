# Cutline

Turn any image into a clean, Cricut-ready SVG — or a transparent PNG.
Everything runs on your machine. No account, no upload, no subscription.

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

## Building the Windows installer

```sh
npm run dist      # -> dist/Cutline Setup x.y.z.exe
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
