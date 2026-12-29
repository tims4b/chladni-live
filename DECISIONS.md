# decisions

what is physics (fixed), what is design (chosen, can change), what users see, and what was tried and dropped.

## physics (fixed)

- **modes**: 40 free-edge modes per plate (aluminium, 1 mm, bicubic hermite FE, 6 mm elements), computed offline and stored as int16 grids (`public/data/modes-*.bin`, `scene-*.json`). real plate physics, so patterns are true chladni figures.
- **resonance**: every mode answers a driving frequency with `1 / (wn^2 - w^2 + i eta wn w)`. the damping eta sets how sharp the resonance is, and this is what makes a tone pick modes. the app uses two values: 0.05 on the audio path (including the sweep while it fades out into live audio) and the plate default 0.02 in the pure idle sweep.
- **superposition**: the field is the sum of mode shapes weighted by q; the global phase is removed with a smoothed principal axis, so the picture does not flicker with phase.
- **driving point**: the plate is driven at a point, participation of each mode is the mode shape at that point (bilinear). `auto`, `hand` and `fixed` only move the point. broadband (all modes equal) is not a real source and is only a debug option.
- **idle sweep**: with no input a single real frequency sweeps through the real eigenfrequencies (64 Hz up to the highest mode, 90 s per full pass, constant octave speed). it uses damping 0.02 and no tilt (tilt 0), so it is the resonance formula as it stands.

## design (chosen)

- **music to amplitudes**: fft 4096 into 64 log bands (40 Hz to 12 kHz), attack 40 ms, release 100 ms. a plate is not a spectrum analyser, so the music has to be turned into driving amplitudes somehow.
- **whitening (off by default in the current trial)**: each band can be divided by its slow running mean (3 s), with floors and a gain cap; then baseline 0.5 and square root compression. its strength is an internal constant (`whiten`, 1 = each band against its own mean, 0 = only level normalization against one common level, spectral shape kept). the current default is 0, the previous one was 1; there is no panel control for it.
- **log mapping (warped)**: band position on the log axis is mapped to a fractional mode index, so every octave of music drives about the same number of modes. this is the only mapping.
- **tilt**: on the audio path modes are weighted by (f_n / 100 Hz)^(2 tilt) against the static compliance 1/wn^2, otherwise the lowest mode dominates. 1 cancels it fully; the current default is 0.8. the pure idle sweep uses 0.
- **smoothing and slew**: mode weights are smoothed (150 ms) and limited in speed (20 per second after an onset, 1 per second between), so figures morph instead of jitter.
- **peaks path and `character`**: a second path drives the plate with the strongest spectral lines only (no whitening). the slider crossfades both q vectors: 0 is texture (all bands), 1 is figures (pure tones).
- **gate and held tone**: silence is decided on the absolute input level with hysteresis. a held tone stays active (level above -55 dB and a clear weight); this is needed with whitening 1, which pulls a stationary signal to ratio 1. the idle sweep fades back in only after 5 s of silence.
- **gliding driving point**: every change of source (pointer enters or leaves, click, return to the set mode, mode change) moves the point over 500 ms with ease in and out. only the position moves, nothing is faded. it is one layer behind all sources, so a later camera gets the same behaviour; a short tap still reaches its target. the auto point keeps its own 250 ms jumps.
- **fixed point is not in the middle**: a plate driven at its centre only excites modes that are symmetric about both axes (7 of 40 on the square plate, 12 on 16x9, 13 on 21x9, counting |p| above 5 % of the largest |p| at that point). pictures then stay symmetric and texture keeps a ring in the middle. the default is (0.32, 0.59) in normalized plate coordinates, the same for all plates, off both axes and both diagonals: 40, 40 and 39 modes take part (found with an offline search over candidate points). the criterion is flat away from the axes, so other points are about as good; this one also holds up at a 10 % threshold. the centre is a debug option.
- **dropping the exciter**: in `fixed`, a click or tap puts the exciter there for the session; double click or double tap returns to the default. it snaps to a grid of eighths (including centre, quarter points, axes and edges) by intent, not by position: symmetric figures live exactly on those lines and are hard to hit by hand, but snapping on every pointer move made swiping stick (measured: 171 snaps in 150 fast swipes).
  - dragging follows the pointer freely. the pointer speed is the displacement over the last 100 ms. two separate states, both tuned later because the first version (250 px/s, 120 ms) snapped too early:
    - settling (crosses appear): pointer pressed and slower than 60 px/s for at least 250 ms in a row, and within 3 radii of a point.
    - snap while dragging: at least 400 ms in a row inside the catch radius of a point and almost still, meaning less than 6 px away from where that still time began; moving more than 6 px resets the time, and the time counts from entering the radius. slow steady gliding (60 to 250 px/s) over a point therefore does neither. the snap uses the 500 ms glide. the 6 px are measured from the start of the still time, so a tremor of 4 px snaps and one of 8 px does not.
  - a click without dragging (moved at most 10 px) always counts as deliberate and snaps at once when inside the radius; letting go after dragging snaps when inside the radius and slower than 250 px/s, so a fast swipe never snaps.
  - a snapped point holds until the pointer is further than 1.5 times its radius away (hysteresis), then the exciter follows the pointer freely again. a new press always starts free.
  - radii are in css pixels (pointer events and the stage scale are css pixels, device pixels play no role): 24 px at most and a fifth of the smaller grid spacing for ordinary points; 40 px at most and 0.3 of the spacing for the centre and the quarter points (1/4, 1/2, 3/4 in both directions). catch areas never overlap, also with the hysteresis (tested). slow dragging snaps on 8 % of a 1440x900 window, 4 % on 2560x1440, 6 % on a 390x844 phone.
  - weak small crosses mark the nearby points (within 3 radii) only in the settling state, fade in over 150 ms, vanish when the pointer speeds up, and fade 800 ms after letting go. the marker shows for 800 ms where the exciter landed.
  - all thresholds are named constants at the top of `src/input/exciter.ts` (SETTLE_SPEED_PX_S 60, SETTLE_S 0.25, SNAP_STILL_S 0.4, SNAP_STILL_PX 6, SNAP_SPEED_PX_S 250 for letting go, SPEED_WINDOW_S, SNAP_PX, SNAP_SHARE, SNAP_PX_BIG, SNAP_SHARE_BIG, SNAP_RELEASE_FACTOR, CLICK_PX, GUIDE_RADII), not in the ui. an offline measurement replayed simulated pointer paths (fast swipes, slow aiming with scatter 8, 16, 32 px, clicks) at 1440, 2560 and 390 px.
  - measured hit rate of the aimed point with the first version (slow aim with dwell, mean over centre, axis, quarter points), before to after: window 1440, scatter 8 px 98 to 100 %, 16 px 62 to 90 %, 32 px 21 to 44 %; window 2560: 99 to 100 %, 66 to 94 %, 27 to 55 %; phone 390: 48 to 83 %, 16 to 36 %, 5 to 9 %. fast swipes: 171, 111, 68 snaps per 150 swipes before, 0 after. the glide never falsifies the target: after letting go the exciter sits exactly on the target after 500 ms in every run.
- **pinned (hand)**: the mode stays "hand". only while pressing (mouse button, finger, pen), the same intent detection as in fixed applies: settling shows the crosses, dwelling inside a catch radius or a plain click or tap inside it pins the exciter, and it stays there after letting go, ignoring hover and the pointer leaving the stage. hovering without a press behaves exactly as before: it follows the pointer, no snapping, no crosses, no pinning. without a pointer an unpinned exciter rests on the fixed point as before; a pinned one stays until released. not saved (a reload starts unpinned).
  - every new press releases it. pressing on the pinned point grabs it without a jump; pressing elsewhere glides (500 ms) to the pointer. the press that released does not pin again on letting go: only after the pointer moved more than 12 px (PIN_RELEASE_MOVE_PX) and settled again, or after a new press. a double click, a mode change (key e, panel) also release. auto and fixed have no pinned.
  - feedback without a mode change: the snap marker briefly (with show point it stays), the select shows "hand (pinned)" and the line under it says "pinned: press anywhere to release" (tap on touch). the first pin ever (remembered in localstorage, once per session without storage) also puts "pinned · press to release" in the bottom line for 4 s, also on touch and narrow windows, not in fullscreen and not with ?ui=0. no overlay like "exciter: pinned".
- **auto point**: jumps to a new Halton position on onsets (at least 250 ms apart, 250 ms glide), inside the visible part of the plate.
- **brightness**: `exp(-(|w| / (c wmax))^2)` with one fixed c (0.12). the sand share differs between texture and figures; that is physical and wanted, it is not compensated.

## tuning: previous adopted, new not adopted

the tuning of the audio path is whitening 1 (every band against its own running mean), tilt 1 (low mode balance fully applied) and `character` 0.25, in `src/audio/tuning.ts`. a candidate "new" (whitening 0, tilt 0.8, from an earlier experiment) was tried next to it, with an A/B switch in the debug overlay, and is not adopted. the idle sweep is not affected by the tuning (damping 0.02, tilt 0).

- **why the candidate was tried:** with harmonic instruments whitening 1 gives the falling harmonics about equal weight, so tones octaves apart look too alike. the candidate separated such tones better in the offline measurements (`scripts/diagnose-tuning.ts`), at a tilt value (0.8) that lies outside the planned grid.
- **why it is not adopted:** no clearly better behaviour for single tones in use, and songs do not look fuller. the already proven values stay. in the single tone check against the physical reference the candidate was closer on the 16x9 plate (mean correlation 0.32 against 0.07 at point A) and equal on quadrat, but both are low by design (musical mapping, see docs/VERIFICATION.md), so this did not decide anything.
- **removed with it:** the "new" values, the A/B switch (overlay and tuning parameter), and the tests and script branches that only existed for the comparison. the older measurement scripts were pinned to these values anyway.

## visible to users (panel)

input (mic, system, file), render (ascii or drawn), font and charset (ascii only), exciter (auto, hand, fixed), show point (off by default, shows the driving point permanently), character (texture to figures), theme, record. keys: h panel, f fullscreen, e exciter, r render, m marker (same as show point). the key line at the bottom names h and f; the panel shows its own shortcuts in small muted brackets: chladni (h), render (r), exciter (e), show point (m); the fullscreen icon tooltip says fullscreen (f). one sentence each: these are the choices that change what you see or hear; everything else would only confuse.

## first visit

- the panel starts open so the inputs (mic, system, file) are visible at once. after that the page remembers open or closed (localstorage in try/catch; without storage it simply starts open). only the window state is remembered, not the fullscreen one.
- the about box has a fixed short text (what to do in three steps, the system audio hint with the german dialog name, privacy line), no sentence about texture or figures. it disappears by itself once an input runs (this session only); the x remembers.
- the key line "h panel · f fullscreen" stays until the panel is used for the first time, and is not shown on touch devices or windows under 700 px.
- one small line under the exciter switch explains the chosen mode (click becomes tap on touch). pressing e or r shows a label "exciter: hand" or "render: drawn" at the bottom centre for 1.5 s; not for changes in the panel and not with ?ui=0. the visible word is always "exciter", never driver or drive; the character tooltip keeps the verb "drives the plate" as written.
- the character slider has no explanation line, only a tooltip (title; on touch a tap on the label shows it for 4 s).
- the white box at the top centre seen once is not part of the app (no such element or text in the page); it comes from chrome.

## fullscreen and visuals only

- a small icon at the bottom right (28 px, foreground colour, low opacity) and key f toggle the fullscreen api on the document element, only after a user action; esc leaves as usual. it shows only when the pointer is within 80 px of it (fades in over 200 ms, stays while the pointer is there, leaves 500 ms after); on touch a tap in that corner shows it for 3 s. movement elsewhere never shows it. without the api (iphone safari) there is no icon. the about box sits a bit higher so the icon stays free.
- in fullscreen the panel is gone including its title bar; h shows it opened and removes it again. hint and about box are hidden, the debug overlay is closed on entry (d opens it) and restored on exit. leaving restores the window state. in fullscreen the mouse pointer is always invisible, also while moving (cursor none on every element through a class on the root element); there is no inactivity timer. it shows only over the panel while that is shown, and within 80 px of the fullscreen icon so it can be clicked; leaving these areas hides it at once (the icon itself lingers 500 ms). hand mode keeps using every position, and fixed still shows the marker for about 800 ms where the drive sits. the debug overlay is not an exception: its sliders are operated outside fullscreen. an earlier version hid the pointer after 3 s of rest (with a 3 px threshold); replaced on request.
- ?ui=0 starts without panel, icon, hint and about box, for installations; f and h still work. the pointer hides only in fullscreen; without an icon only the shown panel is an exception.
- fullscreen means the fullscreen api. the macos window button or a chrome kiosk window counts as a normal window.

## debug overlay only (key d)

damping, attack, release, whitening window and floors, baseline, compression, tilt, focus and strongest bands, smoothing, slew, onset settings, band hysteresis, peaks count and its own tilt, sweep start and duration, force plate, fft size, exciter source (point or broadband). developer tuning, not for users.

## verification

how the app was checked against the physics (solver benchmark, single tones against a physical reference, browser against offline), the results with date and commit, and the known limits are in [docs/VERIFICATION.md](docs/VERIFICATION.md). the scripts are `scripts/tone-check*.ts` and `tests/solver-benchmark.test.ts`; results go to `reports/tone-check/` (git ignored). analysis only: nothing in the app, solver or modes depends on it.

**pitch to mode mapping is musical by choice.** a pitch is mapped by its log position to a fractional mode index instead of to the mode that resonates at that frequency. reason: 40 modes end at about 1 kHz (727 Hz on 16x9), so a physical mapping leaves most of the music driving nothing or one mode (see "physical mapping" under tried and dropped). price: the pictures agree only weakly with the physical single frequency response; the mean correlation is between 0.05 and 0.32 depending on plate, point and tuning, and the dominant mode is the same in few cases (table in [docs/VERIFICATION.md](docs/VERIFICATION.md)).

## beat reactivity experiments not adopted

three debug options for more beat reactivity were built, measured with `scripts/diagnose-beat.ts` and removed again (the code existed only in earlier development states). the pipeline is back to the state before them.

- **accent** (boost of rising bands): the figure switches and the change is too strong (about 13 times the normal change per frame after a kick), and it does not sit on the beat.
- **sand** (density layer with inertia and threshold): too sluggish, about two pictures per second, and it gives no timing effect, because it only filters a picture that hardly reacts.
- **pulse** (fast onset detection, line width and brightness pulses): the reactive onset detection jitters with real music, the snare zone gives false alarms, and it is not reliably on the beat.

## beat tracking not adopted

a beat tracker (tempo, beat grid, soft lock, line width breathing and beat timed speed limit) was built as a debug option and removed again (the code existed only in an earlier development state). on real music it gave no visible improvement over the existing onset driven reaction, the tempo detection was not reliable on real songs, and locking took about 10 seconds.

## launch without name, donation link and imprint (2026-12-23)

the app starts without a name, a donation link and an imprint in the visible interface, because there is no imprint yet. the about box keeps the short description and a plain privacy sentence. the license is served as text at `/LICENSE.txt` (a test keeps it identical to `LICENSE`), without a link in the interface. later a name, a link to an imprint and a donation link can be added to the about area, once a complete imprint exists on stereotib.com. no legal text is invented here.

update 2026-12-24. the about box now ends with the credit "by @stereotib" as plain text, without a link. a link to stereotib.com, an imprint link and a donation link can follow once a complete imprint exists on stereotib.com.

## developer tools only with ?debug=1 (2026-12-23)

the debug overlay (key d) with its sliders, `window.__bench` and the test entries `?f`, `?marker` and `?input=mic` exist only when the url contains `?debug=1`. without it nothing is built or shown, key d does nothing and no debug objects are put on `window`. with `?debug=1` everything behaves as before. the user functions stay public (h panel, f fullscreen, e exciter mode, r render, m show point, `?ui=0`). presets such as `?view`, `?font`, `?size`, `?character`, `?theme`, `?panel`, `?about` and `?exciter` were left as they are.

## chrome is the recommended browser (2026-12-29)

safari draws the characters on the canvas softer than chrome, on the same screen and in the same window. two things were tested against it, a glyph atlas (every character drawn once and then copied onto whole pixels) and extra sharpening of those characters. in real safari neither made a visible difference, so both were removed again. the about box names chrome as the recommended browser instead.

## phone layout

- **detection**: the phone layout applies when the pointer is coarse and the shorter window side is under 600 css pixels. it follows changes such as turning the device. a narrow desktop window keeps the desktop layout.
- **tablets keep the desktop layout**: there is room for the panel and the about box without covering the figure. they only get larger targets (at least 44 points high) on coarse pointers.
- **a ring with a fan**: nothing but the ring lies over the figure. it can be moved to any of the four corners or docked at the left or right edge. a panel as on the desktop would cover half of a phone.
- **three buttons**: sound, tune and more. what is changed often is one tap away, everything rare sits under more. font, charset, own font files and system audio stay on the desktop.
- **character size**: the line height is 18 css pixels by default on phones (about 38 columns on a 375 pixel wide screen), with 22 and 15 as choices. the desktop value of 14 gave characters about 1.2 mm wide on a phone.
- **touch mode**: the exciter follows the finger without snapping to grid points and stays where it is let go. snapping is made for a precise pointer and felt sticky under a finger. the desktop modes are unchanged.
- **room in the plate choice**: a phone picks a new plate only after turning or a size change of more than 25 percent. the browser bar sliding in and out stays below that, so the figure does not jump.
- **home screen app later**: a manifest and offline use need their own decisions on updates and caching. the layout in the browser comes first.
- **one text file**: all visible and screen reader texts of the phone layout are in `src/mobile/texts.ts`, so they can be edited without reading code. a test checks them.
- **sound**: the audio context is resumed when the page comes back and on the next tap, the screen stays on while an input runs on touch devices, and recordings get the file extension of their actual format.

## error texts on phones

- **three microphone texts**: declined, not usable here (no api, no secure context, a browser built into another app) and no microphone need different next steps. one shared text sent people to settings that could not help.
- **user agent only for the wording**: an in app browser is recognised to choose the text. the request is always made, directly inside the tap, so a browser that does allow it keeps working.
- **plate failures**: the message takes the place of the figure and a tap loads again. desktop keeps its line in the panel.
- **recording failures**: a short notice at the top, also when the recorder stops without any data.

## file picker on touch devices

- **audio only**: with `video/*` in the list ios offers the photo library instead of the files app, so touch devices get `audio/*` and the common extensions. desktop keeps audio and video.
- **extensions count**: some files arrive without a type, so a known extension is enough. whether it plays is decided by the player, which reports files it cannot decode.

## measuring on phones

- **a meter on the device**: emulators on a computer report script time only and do not behave like a phone's graphics chip. with `?debug=1` touch devices show frame rate, times and canvas size in a small box that fits a screenshot.
- **switches for experiments**: `?dpr=`, `?fps=`, `?dirty=1` and `?plain=1` work only together with `?debug=1`. none of them is a default until a real phone shows that it helps.
- **dirty drawing**: it redraws only changed characters. edges of neighbouring characters can differ slightly from a full redraw, so it stays an experiment.
- **less work per frame**: theme colours are read when the theme changes, the pixel positions of the drawn look are computed once per size, and nothing is drawn while the intro cards hide the plate. the picture is pixel identical.

## computing time on phones

- **what a frame computes**: a sum of 40 modes over the whole plate grid (239 x 103 points on a 21:9 plate, about a million values), then the global phase and the peak of the field. the characters and weights are small next to that. there are no catch up loops, the physics runs once per frame.
- **meter lines**: with `?debug=1` the box splits the computing time into audio, drive (source, exciter, sweep), weights, mode sum, phase, field max and cells. it also shows physics runs per drawn frame, a fixed speed test and whether webassembly exists. without the javascript compiler the same code is about 50 times slower, and these two lines show that case. without `?debug=1` no clock exists.
- **four modes per pass**: the mode sum handles four modes at once and rounds after every step, so the result is bit identical. without the compiler it is about a fifth faster.
- **experiments, not defaults**: `?physhz=N` computes the field at most N times per second with the elapsed time, drawing continues. `?modes=N` sums only the first N modes. both change what is seen.
- **left alone**: unrolling the phase loop would gain about 2 percent without the compiler and nothing with it.

## a sparser field on phones

- **why**: without the javascript compiler two phones reached 15 to 20 frames per second, almost all of it spent computing the field. desktop computes it as before, bit for bit.
- **phase from a table**: the global phase needs only the sums of w squared and of |w| squared over the grid. both follow exactly from the mode weights and a 40 x 40 table of mode products, built once per plate, 16 entries per frame so that no frame stalls. until it is complete the full way runs.
- **one real field**: with the phase known first, only the rotated real part is summed.
- **every second point**: the sum runs on every second point in both directions, a quarter of the grid. the points between are filled by cubic interpolation. bilinear filling would blur the lines.
- **tolerances**: a test runs tone, sweep, noise and a music stand-in on all three plates through both ways. it requires fewer than 0.5 percent different characters and at most 2 of 255 pixel difference. measured: 0.07 percent and 1. the field maximum differs by 0.013 percent at most.
- **switch**: with `?debug=1`, `?fast=0` forces the full way on a phone and `?fast=1` the sparse one on a desktop. without debug neither has an effect.
- **not done, skipping weak modes**: the damping spreads every tone over almost all modes. with a bound that keeps the change within 2 of 255, 39 to 40 of 40 modes stay active. even a bound of 1/256 of the field maximum keeps 35 to 39 and changes up to 6 levels.

## portrait, ring and recording on phones

- **drawn by default**: phones start with the drawn look. a saved choice wins. desktop and tablets start with ascii.
- **portrait only, with a hint instead of a lock**: safari cannot lock the orientation, so a phone held sideways shows a hint over everything. figure, plate, grid and canvas stay as they are until it is upright again. sound goes on, a running recording too, otherwise drawing pauses. the landscape styles for phones are kept but unreachable.
- **ring**: four corners, with the safe area insets above and below. docked at an edge the strip fades out after about 3 seconds so the figure gets the whole screen, and an invisible 44 point area in its place brings the ring back. the dock hint leaves after about 4 seconds. during a recording the ring never hides.
- **recording format**: mp4 with h.264 first, then mp4 as the browser likes it, then webm. phones can save and play mp4. desktop browsers that can do mp4 use it as well.
- **saving on phones**: the finished file is offered with a button, and the system share sheet opens from that tap. where sharing is not possible the file is downloaded as on desktop. a cancelled share keeps the button.
- **the spot in the video**: only the canvas is recorded, so menus and hints are never in the file. the marker is painted into the canvas, so for "only the figure" it is shown as its own element above the canvas while recording. "with the spot" keeps it in the canvas for the whole recording.
- **frame rate and size of recordings**: unchanged, the canvas at its full size with up to 60 frames per second and the sound of the input. in chromium and webkit the display stayed at 60 with a recording running. whether a real phone keeps up is still open.

## tried and dropped

- **150 modes per plate** (exported and measured): eigenvalues are converged (6 mm against 3 mm within 0.03 % up to mode 150), shapes and fixtures matched, and the frame time stayed fine (5 to 9 ms with the page). it did not improve the product: texture became almost only white with hardly any motion, because 150 modes spread the energy so evenly that no figure stands out. cost was 15 MB of data and about 4 times the superposition time. back to 40.
- **physical mapping** (real input frequency against real eigenfrequencies times one global factor, mode 1 at about 60 Hz): compared with warped it gave the same white, quiet texture. music sits mostly in the range where the modes are sparse or already above the last mode, so most of the spectrum drives nothing or one mode. removed, warped stays.
- **skipping modes under 1 % of the maximum**: at 40 modes it changed the picture by up to 1.25 % of the peak and saved at most 0.07 ms. removed.
- **sand compensation** (brightness width depending on character): removed on request; the difference between texture and figures is intended.
- **calm auto point** (jumps only on clear onsets, 500 ms apart, 30 % of the width): was slower and drifted to the left; restored the earlier onset driven behaviour with a 250 ms minimum gap.
