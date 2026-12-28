# The VHS mode

Specification of a mode that shows the game as if filmed with a camcorder of the nineties. **Put off by the author on 2026-12-26**, so as not to get lost in details. Everything that is needed to begin is here.

## What is decided

- An option. The clean picture stays the usual one and may not change or cost anything while the mode is off.
- The look comes from the camera and the format, not from faults of the tape. The basis is the draft `?vhs=wide` on the branch `draft/vhs-camera`, accepted on 2026-12-26, with a little less noise, so that the dark cloud keeps its detail.
- The picture has the shape of the window, 16:9. 4:3 with black bars is a setting: it is more genuine, but a quarter of the view is gone, and in a chase one wants to see the whole storm.
- Two separate settings: the size of the picture and the look. Players with weak computers get the speed without the noise, and the look hides the low resolution of those who want both.
- The date is on the tape and goes through it like the picture. Day, month and time come from the game, the year is always 1998: "PM 7:40", "MAY 24 1998". The sun and the weather are calculated for the real date of the game.
- **The start of the tape: "B, tape trembles"** (the author liked it, 2026-12-28). After the blue screen the picture comes trembling for a moment, as when a cassette begins to play, and then stands still. The usual look has its own, digital start. Sketch, only on the author's computer: `.scratch/design/vhs-start/boot-before.html?v=b`. To repair when it is built: in small spots the sketch goes over the limit of three flashes a second, by day on 0.3% of the picture (largest spot 1408 px, far below the area that counts)
- Shake, focus, zoom and the sound of the tape come with the camera and the sound of the game.

## What makes the look

Numbers from the author's research of 2026-12-26. "Read" was read at its source, "summary" is known only from a search result, "estimate" has no source. Studies that rank these features were not found, so the order is an estimate too.

| Feature | Why | Value |
| --- | --- | --- |
| Brightness soft across, sharp down | The tape carries about 3 MHz, about 240 lines (summary) | About 320 samples in the width of a 4:3 picture, all 480 lines |
| Color much softer and late | About 0.4 MHz, 30 to 40 lines (summary) | About 40 samples in the width, 2 to 4 px of 640 to the right (estimate) |
| Bright sky goes white | Small range of the CCD (estimate) | Knee at 0.8, white at 1.0 |
| Slow automatic exposure, grain in the dark | Automatic gain of the camera; its speed was not found | 0.5 to 1.5 s, slower toward the light (estimate) |
| Pale column through the sun, headlights, lightning | Charge of an interline CCD runs over while it is read; 0.002% typical for the Sony ICX058CK (read) | 1 to 2% above what is behind it (estimate) |
| Torn strip at the bottom | The heads change there: 6 lines, up to 10 in practice (summary) | 8 lines |
| Grain of the tape | More in the shadows, color in coarse blocks (summary) | At most 2 to 3% as a standard deviation (estimate) |
| Lines that tremble, rare dropouts | Tape | ±0.5 px, about 0.1 dropouts per second (estimate) |
| 4:3 and the date | Every VHS picture is 4:3 (summary) | Letters at least 16 of the 480 lines high (estimate) |

**What looks false and is left out:** red shifted against blue (on tape the color is shifted against the brightness), lines and bulge of a tube, the same blur in both directions, constant tracking faults, even noise over the whole picture, dark corners, a teal tint, "PLAY" over what a camera filmed.

**Lightning is never cut by a line across the picture.** That is a fault of later CMOS cameras. A CCD of the nineties exposes the whole field at once. Right are a white picture for a moment, the pale column, and an exposure that comes back afterwards.

## Order of the passes

All of them work on 480 lines, only the last one on the pixels of the screen.

1. The scene in the chosen size: 854×480, or 640×480 for 4:3. The vertical angle of view stays.
2. Exposure of the camera, one value that follows the picture. Before the noise, like everything that uses earlier frames.
3. Knee and white, and the pale column.
4. The date is put in.
5. Red, green and blue to brightness and color (YIQ).
6. Brightness: blur across, then a slight sharpening across with halos.
7. Color: wide blur across, late, mixed with the line above.
8. Grain of the camera and the tape, dropouts.
9. Trembling lines and the strip at the bottom.
10. Back to red, green and blue, enlarged to the screen, black bars for 4:3.
11. The debug panel, later the menus and subtitles, sharp and outside the effect.

### Values of the accepted draft

`src/vhs-camera.ts` on `draft/vhs-camera`. Brightness 0..1 as on the screen, widths in px of the picture.

| Part | Value |
| --- | --- |
| Exposure | Wanted mean 0.40, gain 0.85 to 2.6, time 0.9 s both ways. Weight 0.35 for the upper 30% of the picture, rising to 1 at 70% |
| Knee | From 0.8: `0.8 + 0.2 * (1 - exp(-4.5 * over))`. Color fades by 85% between 0.85 and 1 |
| Brightness | Gaussian with 0.62 samples of 320, sharpening 0.6 against one 2.6 times as wide |
| Color | Gaussian with 0.55 samples of 40, 3 px late, two lines mixed |
| Column | 0.07 at most, from 1.25 to 1.7 times white |
| Grain | Fine 0.10 and long 0.045, times 0.7 and 0.45 in light to 1 in the dark. **Too strong, lower it.** Color 0.045 |
| Lines | 0.9 px together, 0.25 px alone, times 0.7 |
| Strip | 8 lines, shifted by up to 34 px, color 70% paler |
| Output | Black 0.035, saturation 0.92 |

## How to build it

- TSL, fragment passes only, so that it runs on WebGPU and WebGL 2. The draft is a second canvas with raw WebGL 2: take its look, not its construction.
- `SceneDrawer` in `src/render/passes.ts` can already draw into a target and bring it to the screen with a `RenderPipeline`. `createView` has the option `size`, which draws a fixed number of pixels.
- The game has an exposure of its own, `src/render/exposure.ts`. It is calculated from the light and never from the picture, so the second one cannot swing against it. The second one measures the picture before its own gain. A jump in time begins it anew, and with `pause` it settles quickly, so that pictures for tests can be repeated. The noise stands still with `pause` too.
- Tuned values into a file of their own in `src/config`. Proposed for the address: `vhs`, `vhs=43` and `lines=480`, the last one also without the look.
- **Begun on the branch `draft/vhs-start`:** `src/config/tape.ts` with all values, `src/render/tape-date.ts` with letters of our own, `src/render/tape-exposure.ts`. Not connected, never run, not tested. The passes themselves are missing.
- No code of other projects. ntsc-rs, ntscqt and composite-video-simulator descend from each other, and the last one is GPL-2.0; it is not settled whether that holds for rewritten code. Shaders of Shadertoy are CC BY-NC-SA unless they say otherwise. Only numbers and the order of the steps are taken. `CRT.js` and `RetroPassNode` of three.js do not fit: one draws a tube, the other a PlayStation.

## Comfort and safety

- At most three flashes in a second: [WCAG 2.3.1](https://www.w3.org/WAI/WCAG21/Understanding/three-flashes-or-below-threshold.html), which counts a flash where the light rises and falls by 10% of the largest brightness each and the darker picture is below 0.80. The game keeps to it (`src/config/lightning.ts`, `src/render/flash-guard.ts`), and between the strokes of one flash the light should not both fall and rise by 10%. **The gain, the knee and the column make contrasts stronger, so this has to be shown again for the mode,** by calculation or a test, and limited if it does not hold.
- Grain and strip must not make the brightness of the whole picture pulse.
- Noise and, later, shake need sliders of their own. Players of other games with such a look reported headaches and nausea.
- Shake at most 0.3° while driving (estimate). No comb of the two fields in motion.

## What stays readable

- Menus, subtitles and the debug panel are outside the effect.
- Radar and map are screens in the car. When the player looks at them, they are shown sharp.
- Small letters on road signs disappear at 3 MHz. A setting for the sharpness of the brightness, 3 to 4.2 MHz, helps.
- Thin wires and poles flicker at 480 lines. Smooth them before the noise, or draw 540 lines and make them smaller.
- The exposure looks at the lower part of the picture, so that the wall cloud and the funnel do not drown in the dark.

## Sound, for later

For Web Audio, estimates unless marked: 100 Hz to 10 kHz (summary), hiss 42 dB below the peak (summary), slow and fast waver of the pitch at 0.5 to 1 Hz and 6 to 10 Hz, a compressor that pumps (attack 5 ms, release 0.5 to 1 s, ratio 8 to 12), wind below 300 Hz that overdrives the microphone. Sounds only under CC0, each license checked.

## Speed

854×480 has 20% of the pixels of 1080p, but the clouds near a tornado did not get five times faster: 3.7 ms instead of 5.6 on the M4 Max, measured with the first draft. The passes of the look were not measured. Processor, physics, shadows and the number of objects get no cheaper.

## Done when

- the look equals the accepted draft with less noise, on WebGPU and WebGL 2, by day, at sunset, in the dark and with lightning, and the author accepts it in motion and not only in pictures;
- the clean picture and its speed are unchanged;
- the limit of flashes is shown to hold;
- the cost of the passes and the gain of the size are measured on the M4 Max and a weak Mac.

## Films to compare with

Only to look at, never to copy or publish. The author's research did not check them frame by frame.

- Andover, Kansas, 26 April 1991: [Duke Evans](https://www.ksn.com/video/andover-tornado-april-26-1991-courtesy-duke-evans/6568152/), and the [camera of a police car](https://commons.wikimedia.org/wiki/File:1991_Andover_Tornado_Police_Dashcam_footage.webm), the view from a car
- Hesston, Kansas, 13 March 1990: [one](https://www.youtube.com/watch?v=LU4Nd4s-iiA), [two](https://www.youtube.com/watch?v=ZZo35lH24IQ)
- Dimmitt, Texas, 2 June 1995: S-VHS of VORTEX and Betacam of a television station

## Sources

The main ones of the research: [Stormtrack on CCD and CMOS](https://stormtrack.org/threads/rolling-shutter-effect-on-todays-video-devices.31120/page-2), [Dan Robinson on lightning](https://stormhighway.com/blog/may208a.php), [digitalFAQ on the resolution of VHS](https://www.digitalfaq.com/forum/video-capture/13288-vhs-conversion-resolution.html), [VideoHelp on the strip at the bottom](https://forum.videohelp.com/threads/220430-vhs-captures-and-lines-at-bottom-of-screen), [sound of VHS](https://www.eachmoment.co.uk/blog/vhs-tape-has-no-sound-audio-track-failures-and-how-a-pro-lab-recovers-them), [ntsc-rs](https://github.com/ntsc-rs/ntsc-rs), [composite-video-simulator](https://github.com/joncampbell123/composite-video-simulator/), [Xbox guideline 118 on flashes](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/118).

**Not found:** how fast the exposure of a home camcorder reacts, its gain in dB and its knee, the cost of such passes.
