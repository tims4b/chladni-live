# chladni live

Chladni patterns drawn live from sound, in the browser. A simulated thin plate is driven by the sound of your microphone, your system audio or an audio file, and the sand figures of its vibration modes are drawn on a canvas. No server, no account, nothing is uploaded.

Live at https://chladni.stereotib.com/

## how to use it

Pick an input (mic, system audio or a file) in the panel and play something. Move your cursor to move the exciter, the point where the plate is driven. Press `e` to switch the exciter between hand, fixed and auto, `h` for the panel and `f` for fullscreen.

On phones the app has its own layout: four short intro cards, then a single ring over the figure that opens sound, tune and more. Drag your finger to move the exciter.

## editing the mobile texts

All texts of the phone layout are in [src/mobile/texts.ts](src/mobile/texts.ts). Change only what is between the quotes, keep the keys and the quotes, and save. With `npm run dev` the page updates by itself. `npm test` fails on an empty text, a colon, a dash or a capital letter and names the key.

The texts for holding the phone sideways and for recording are `hints.rotate` and, under `record`, `inVideo`, `withSpot`, `onlyFigure`, `start`, `recording`, `ready`, `save` and `stop` (read by screen readers only).

## what is physical

The modes are physical. They come from a finite element plate model (free edges, 40 modes per plate) that was checked against published eigenvalues. The assignment of pitch to mode is a design choice, not physics. The app does not excite the mode that resonates at the pitch it hears, because a physical mapping would leave most music driving nothing. Method, numbers and limits are in [docs/VERIFICATION.md](docs/VERIFICATION.md), the design reasoning is in [DECISIONS.md](DECISIONS.md).

## browser support

Chrome and Edge on desktop are the target. Microphone and file input work in current Firefox and Safari as well. System audio only works in Chrome and Edge on desktop and is switched off elsewhere. Phones and tablets run the app with microphone or file input. The microphone needs https or localhost.

## run it locally

```
npm install
npm run dev        # development server
npm test           # unit tests, including the solver benchmark
npm run build      # type check and production build into dist/
npm run preview    # serve the production build
```

The solver benchmark test needs the sibling project with the finite element solver and skips itself when it is not there.

A full run of `scripts/tone-check.ts` also needs the finite element solver of the sibling project chladnitype, which is not part of this repository. The results are written up in [docs/VERIFICATION.md](docs/VERIFICATION.md).

## deploy

A push to `main` runs the tests, builds the site and publishes it with GitHub Pages (`.github/workflows/deploy.yml`). The custom domain is set in `public/CNAME`.

## license and credits

MIT, see [LICENSE](LICENSE). Fonts are listed with their licenses in [FONTS.md](FONTS.md). The plate solver is checked against the eigenvalues of free square plates in Narita, "Natural Frequencies of Isotropic Rectangular Plates in Improved Accuracy", EPI International Journal of Engineering 5(1), 2023, Table 17, which also lists the earlier values of Leissa (cited there). Thanks to the authors.
