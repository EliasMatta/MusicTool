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
  position and clamped.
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
- **Dock editors** — select a block to edit it at the bottom:
  STEPS (note grid, wheel to change pitch, Shift-click for slide, velocity and
  gate), PIANO ROLL (all 12 notes, out-of-key rows darker; Lock to key turns
  itself off with a message when you place an out-of-key note), WAVE table,
  BREAK pads, ARP / KEYS / CHORD, sound panels for every generator, plus the
  PARTS grid to switch generators on/off per section.
- **Timeline** — sections with bars (1–8), pattern A–D (editing B–D copies A
  first), FILL, SWEEP, and LOOP / SONG mode. LOOP repeats the selected section
  and skips fills and sweeps; SONG plays from the selected section to the end
  and stops, with fills and sweeps active. Parts are switched off at the
  generator, so delay and reverb tails ring on.
- **Transport & top bar** — PLAY / STOP, TEMPO, SWING, KEY (root + scale),
  SONG name, 7-seg active-time clock with BAR readout, STANDBY / LIMIT lamps.
  STARTER loads one of the five starter songs, UNDO / REDO step through
  history, OPEN loads `songs/` or a local `.json`, SAVE writes to `songs/` or
  downloads, EXPORT renders a 16-bit stereo WAV. MIDI, REC and GLOW are
  remembered between visits.
- **Recording** — arm REC while playing. Notes from MIDI or the computer
  keyboard piano are written into the selected sound's pattern (or a new PIANO
  ROLL when needed), one undo step per loop pass. Stopping, or opening another
  song, ends recording.
- **MIDI** — the MIDI switch asks for Web MIDI permission (only when clicked)
  and then reconnects silently on later visits.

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
| `js/patches.js` | The five starter songs. |
| `js/arrange.js` | Pattern resolution, note generation, parts grid. |
| `js/engine.js` | Web Audio synth graph, voices, sequencer, live player, offline WAV render. |
| `js/audio.js` | Live audio service wrapper (play/stop/preview, UI state, meters). |
| `js/route.js` | Cable geometry. |
| `js/store.js` | Song state, undo/redo snapshots, autosave. |
| `js/canvas.js` | Patch canvas rendering and interaction, mixer. |
| `js/faces.js`, `js/screens.js` | Drawn block faces and dot-matrix displays. |
| `js/editors.js` | Dock editors for notes, wave tables, breaks, sound panels. |
| `js/timeline.js` | Timeline strip and dock panel. |
| `js/midi.js` | Web MIDI and computer keyboard piano. |
| `js/record.js` | Overdub recording into patterns. |
| `js/main.js` | Top bar, clock, modals, sidebar, shortcuts, startup. |
| `server.js` | Zero-dependency local static server and `/api/songs` store. |
| `tests/core.test.js` | `node --test` suite. |
