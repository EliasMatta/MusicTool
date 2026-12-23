# 神脈 / GOD PULSE — Advanced Jungle Chiptune Music Tool

A red command-room VFD modular studio for jungle and chiptune in the browser.
Plain ES modules, no dependencies, no build step.

## Run

```bash
npm start          # or: node server.js
```

Then open <http://127.0.0.1:3000/>. The server binds to `127.0.0.1` only
(`PORT=4000 npm start` picks another port). Saved songs live in `songs/`.

Tests (pure logic, no browser needed):

```bash
npm test
```

## Using the studio

- **Left sidebar** — click an item to add a block at the centre of the canvas,
  or drag it where you want it. Generators cable themselves to a free mixer
  channel automatically. Blocks carry a coloured category marker.
- **Canvas** — drag a block header to move it, drag the empty canvas (or hold
  Alt / middle mouse) to pan, wheel to zoom. Drag from an output socket to an
  input socket to cable. Click a cable to select it, Delete removes it.
  Escape clears the selection, right-click opens the block menu.
- **Knobs & sockets** — drag a knob up/down to change it. Each knob has a
  diamond modulation socket (violet); drag from a modulator's diamond output
  into it. A knob takes one modulation cable. Modulation is added to the knob
  position and clamped, and while a modulator is wired the knob shows a violet
  arc and bead riding to the live modulated value.
- **Living canvas** — every block is animated even while stopped: headers pulse,
  scanlines sweep the slabs, a slim rail under each block carries a patrolling
  dash, screens scroll and faces (WIND lips, HEART, BUTTER, FLUTE / KAZOO /
  HARMONICA) breathe and cycle on their own. Hits flare the block border and LED
  and brighten its screen; cables carry travelling sparks. While playing, live
  level fills the rails, mixer meters and rows glow with each channel, and every
  knob driven by a modulator shows the modulation moving in violet. GLOW switches
  the bloom/scanlines on and off — the animation keeps running either way.
- **Cabling rules** — notes go into generators, sound (audio) goes into effects
  and the mixer, modulators only go into knobs. Loops, duplicate sockets and
  wrong kinds are refused with a short toast over the canvas (never a browser
  alert). A blown instrument (FLUTE, KAZOO, HARMONICA) takes air from another
  generator: drag e.g. `WIND → FLUTE` and WIND's direct mixer cable moves to
  FLUTE, so the flute is heard and the mixer channel is named after it.
- **Bass / Noise modes** — changing the mode knob applies that mode's starting
  knob values as one undo step and previews the sound when the transport is
  stopped.
- **Mixer 出力** — 8 channels. 承認 / 否定 (green / red) approves or mutes a
  channel, M and S mute/solo, faders set level, MASTER sits in the header.
  Channels are named after the instrument feeding them.
- **Resizable layout** — drag the red grip above the dock up/down to resize the
  timeline, song grid and block editors; drag the dark splitter on the right
  edge of the block list left/right to resize the sidebar. Double-click either
  grip to reset it. The canvas reflows to fill the space left over, and both
  sizes are remembered between visits.
- **Dock editors** — select a block to edit it at the bottom:
  STEPS (note grid, wheel to change pitch, Shift-click for slide, velocity and
  gate), PIANO ROLL (an endless scrollable keyboard from C-1 to G9, 128 pitches
  with out-of-key rows darker; scroll up/down for every octave and right for as
  many bars as you need, it keeps growing and draws a new note past the loop
  end automatically — up to 256 bars — Lock to key turns itself off with a
  message when you place an out-of-key note), WAVE table, BREAK pads, ARP /
  KEYS / CHORD, sound panels for every generator, plus the SONG GRID to switch
  parts on/off per section.
- **Timeline (how to read it)** — the dock strip is a song roadmap:
  - **Top row** — one card per section, left to right (`→` arrows), with the
    section number and name, bar count, and one cell per bar (white cell = bar
    now sounding). Tags on each card show `PAT B/C/D` (alternate pattern),
    `✦ FILL` (extra fill in the last beat), a sweep (`▲ FILTER IN`,
    `▼ FILTER OUT`, etc.) and `OFF n` (how many parts are muted in that
    section; hover for names). The **LOOP ↻ / SONG ▶** button switches mode:
    LOOP repeats the selected section and skips fills/sweeps; SONG plays from
    the selected section to the end and stops, with fills and sweeps active.
    The readout beside it shows `PLAYING` with section, bar, beat and pattern,
    or `STOPPED` with the selected section's length, pattern and sweep.
    **+ SECTION** appends a section after the last card.
  - **Edit row** — edits the selected section: `BARS −/+` (1–8), `PATTERN A–D`
    (editing B–D copies A first), `FILL` toggle and `SWEEP` menu. `⊞ SONG GRID`
    deselects the open block and shows the song grid; **? HOW TO READ** opens a
    plain-language guide over the canvas (Esc or click outside closes it).
  - **Key row** — always-visible legend of every card, cell and tag symbol.
  - **Song grid** — shown when no block is selected (or via `⊞ SONG GRID`):
    parts (generators) are rows, sections are columns, like a score sheet.
    Header cells carry the section name, bar count, pattern, fill and sweep
    tags. A green cell means the part plays in that section, a dark cell means
    it is muted — click any cell to toggle it. Click a column header to select
    that section; drag the right edge of a column left/right to resize its bars
    (1–8); `+ ADD SECTION` appends a section. Drag the header, hold Shift while
    wheeling or use the scrollbar to move sideways — the grid scrolls
    horizontally through long songs, marks the playing column and fills a
    progress bar as each section runs. Parts are switched off at the
    generator, so delay and reverb tails ring on.
- **Transport & top bar** — PLAY / STOP, TEMPO, SWING, KEY (root + scale),
  SONG name, 7-seg active-time clock with BAR readout, STANDBY / LIMIT lamps.
  STARTER loads one of the sixteen starter songs (the button always shows the
  current song's name), UNDO / REDO step through history, OPEN loads `songs/`
  or a local `.json`, SAVE writes to `songs/` or downloads, EXPORT renders a
  16-bit stereo WAV. MIDI, REC and GLOW are remembered between visits.
- **Recording** — arm REC while playing. Notes from MIDI or the computer
  keyboard piano are written into the selected sound's pattern (or a new PIANO
  ROLL when needed), one undo step per loop pass. Stopping, or opening another
  song, ends recording.
- **MIDI** — the MIDI switch asks for Web MIDI permission (only when clicked)
  and then reconnects silently on later visits.

## Starter songs (STARTER ▾)

| # | Song | BPM | Key | What it is |
| --- | --- | --- | --- | --- |
| 1 | Jungle Anthem | 170 | D dorian | Classic jungle workout: breakbeat, acid bass, Wind → Flute, sweeps and fills. |
| 2 | Cyber Chiptune | 140 | C major | Pulse lead, wave arps, bass and a piano roll through delay and drive. |
| 3 | Ambient Voids | 65 | F dorian | Twin pads and rolls drifting through reverb and delay with Wind and LFO. |
| 4 | 8-Bit Breakbeat | 160 | A minor | Roll-driven kick / snare / hat noise drums, synth, bass and wave arps. |
| 5 | Neon Rain | 125 | D pentatonic | Arp → wave → delay, chords, pad through reverb, synth and a Heart modulator. |
| 6 | Temple Of Rings | 102 | E phrygian | Ritual procession in five sections: break through drive, Acid bass, arp → wave → bitcrush → delay, roll → Wind → Harmonica, crackle and siren noise, sweeps and fills. |
| 7 | Glass Orchard | 92 | B minor | Bell-like pad GLASS, arp → wave → filter → delay, roll → Wind → Kazoo, roll → 808 bass, kick and hat in six sections. |
| 8 | Clockwork Bazaar | 148 | G harmonic minor | Mechanical zap / crush percussion, pulse lead through delay, FM bass steps, six sections with fills and sweeps. |
| 9 | Dub Sirens | 76 | C chromatic | Dub sub-bass, off-beat chords through delay + reverb, roll → Wind → Harmonica, siren and crackle noise in six sections. |
| 10 | Pocket Galaxy | 118 | A major | Bright space chiptune: roll → Wind → Kazoo → bitcrush → delay, growl bass steps, synth, snare through drive, six sections. |
| 11 | Vice Horizon | 100 | F# minor | Vice City night drive × Justice: four-on-the-floor kick, FM bass breathing with a Heart, warm SAW chords, pitch-sliding lead, glassy arps and wind sighs, 27 blocks over five sections (~0:58). |
| 12 | Neon Verdict | 118 | G phrygian | Tense neon chase: broken kick, acid bass through butter, chip pulse lead, dark SAW chords, phrygian wave arp and a filtered wind drone, 26 blocks over six sections (~0:57). |
| 13 | Coastline Heat | 120 | A dorian | Breezy coastal house: four-on-the-floor kick, claps, hats and shaker metal, square bass through filter + drive, offbeat chord stabs, Wind → Kazoo hook and bright wave arp, 27 blocks over six sections (1:00). |
| 14 | Velvet Sirens | 96 | G# minor | Slow-burn noir: three piano rolls, TRI keys, sub bass, CHOIR pad, chord stabs, Wind → Flute lead, siren and crackle noise, tape-echo arps, 26 blocks over six sections (1:00). |
| 15 | Afterglow Heist | 126 | C# harmonic | Cinematic heist: chopped break through filter, growling bass, Wind → Harmonica lead, saw string chords, tense wave arp, square keys and a quiet reinforced kick/hat, 28 blocks over six sections (~0:57). |
| 16 | Afterglow Heist (Extended) | 126 | C# harmonic | The long cut of Afterglow Heist: nine sections (Case → Heist → Alarm → Chase → Twist → Heist II → Getaway → Glow → Fade), new pattern-D lead, chord lift, arp and growl bass, new wave-table timbres and a driven saw-chord stack, 29 blocks (~1:43). |

Every starter song round-trips through `cleanPatch` unchanged and each uses
its own arrangement, patterns B–D, fills and sweeps. Songs 6–16 are long-form
multi-section pieces. 11–15 were built as a Vice City × Justice soundtrack
set — each uses all eight mixer channels, a different combination of blocks
(together covering every block type in the studio) and runs about a minute.
16 is the extended version of 15: same key, tempo and band, nearly twice as
long, with new sections and variations.

### Mix and sound

Presets are mixed like a small band: each section carries only a few active
parts, rests are written in, and patterns stay in key. Voices are gain-staged
linearly into channel faders and the master, then caught by a transparent
safety limiter, so levels sit around −16 to −22 dB RMS with headroom instead of
slamming the output. Only generators with a path to the mixer are scheduled;
reverb, delay, drive, butter, filter and bitcrush use restrained defaults;
modulators can be wired to knobs or effects and the engine updates them live.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Space | Play / pause |
| Ctrl+Z | Undo |
| Ctrl+Shift+Z / Ctrl+Y | Redo |
| Delete / Backspace | Delete selected block or cable |
| Escape | Close dialog / menu, clear selection |
| Z S X D C V G B H N J M , | Computer keyboard piano (lower octave) |
| Q 2 W 3 E R 5 T 6 Y 7 U I | Computer keyboard piano (upper octave) |
| [ / ] | Shift keyboard octave |

## Files

| File | Role |
| --- | --- |
| `index.html`, `style.css` | App shell and VFD styling (glow, scanlines, bloom). |
| `js/blocks.js` | Block definitions, scales, sounds, cable rules, `cleanPatch`. |
| `js/patches.js` | The sixteen starter songs. |
| `js/arrange.js` | Pattern resolution, note generation, parts grid. |
| `js/engine.js` | Web Audio synth graph, voices, sequencer, live player, offline WAV render. |
| `js/audio.js` | Live audio service wrapper (play/stop/preview, UI state, meters). |
| `js/route.js` | Cable geometry. |
| `js/store.js` | Song state, undo/redo snapshots, autosave. |
| `js/canvas.js` | Patch canvas rendering and interaction, mixer. |
| `js/faces.js`, `js/screens.js` | Drawn block faces and dot-matrix displays. |
| `js/editors.js` | Dock editors for notes, endless virtualized piano roll, wave tables, breaks, sound panels. |
| `js/timeline.js` | Timeline strip, resizable dock, song grid and dock panel. |
| `js/midi.js` | Web MIDI and computer keyboard piano. |
| `js/record.js` | Overdub recording into patterns. |
| `js/main.js` | Top bar, clock, modals, sidebar, splitters, shortcuts, startup. |
| `server.js` | Zero-dependency local static server and `/api/songs` store. |
| `tests/core.test.js` | `node --test` suite. |
