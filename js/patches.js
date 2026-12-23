// js/patches.js - 16 starter songs. Every song is arranged as a small band:
// a few clear roles (drums, bass, harmony, lead), parts resting in intros,
// breaks and outros, and calm gain staging all the way to the mixer.

import { BLOCKS, defaultChannels, degreeToMidi, cleanPatch, defaultWaveTable } from './blocks.js';

// ---------------------------------------------------------------- builders

// Full parameter object with defaults, then overrides. cleanPatch keeps every knob,
// so presets built this way round-trip byte-for-byte.
function P(type, overrides = {}) {
    const out = {};
    for (const [k, def] of Object.entries(BLOCKS[type]?.params || {})) {
        out[k] = overrides[k] !== undefined ? overrides[k] : def.default;
    }
    return out;
}

function node(id, type, overrides = {}, data) {
    const n = { id, type, x: 0, y: 0, params: P(type, overrides) };
    if (data !== undefined) n.data = data;
    return n;
}

const alt = (n, pat, data) => { (n.alt || (n.alt = {}))[pat] = data; return n; };
const params = (type, overrides = {}) => P(type, overrides);

// Mixer: master is the overall level, levels is per-channel loudness (0..1).
function mixer(x, y, levels = [], master = 0.86) {
    const channels = defaultChannels();
    channels.forEach((c, i) => { if (levels[i] !== undefined) c.level = levels[i]; });
    return { id: 'mixer_master', type: 'out', x, y, params: { master }, data: { channels } };
}

// Build a melodic line from scale degrees: [[step, len, degree, vel], ...]
function line(key, defs, octave = 0) {
    return defs.map(([s, l, deg, v]) => [s, l, degreeToMidi(key.root, key.scale, deg, octave), v]);
}

// Build a line from explicit MIDI numbers: [[step, len, midi, vel], ...]
function midiLine(defs) {
    return defs.map(([s, l, m, v]) => [s, l, m, v]);
}

// Two bars joined: the second list is offset by one bar (16 sixteenths).
function twoBars(key, a, b, octave = 0) {
    return line(key, a, octave).concat(line(key, b, octave).map(([s, l, m, v]) => [s + 16, l, m, v]));
}

// 16-step pattern from sparse hits: [[step, degree, vel?, slide?, octave?], ...]
function stepHits(key, hits, octave = 0) {
    const rows = Array.from({ length: 16 }, () => [0, degreeToMidi(key.root, key.scale, 0, octave), 0, 0]);
    for (const [s, deg, vel = 0.8, slide = 0, oct = 0] of hits) {
        if (s >= 0 && s < 16) {
            rows[s] = [1, degreeToMidi(key.root, key.scale, deg, octave + oct), vel, slide ? 1 : 0];
        }
    }
    return rows;
}

// 16-step pattern from explicit MIDI hits: [[step, midi, vel?, slide?], ...]
function midiHits(hits) {
    const rows = Array.from({ length: 16 }, () => [0, 60, 0, 0]);
    for (const [s, m, vel = 0.8, slide = 0] of hits) {
        if (s >= 0 && s < 16) rows[s] = [1, m, vel, slide ? 1 : 0];
    }
    return rows;
}

function arpNotes(key, degs, octave = 0) {
    return degs.map(d => degreeToMidi(key.root, key.scale, d, octave));
}

// 32-sample wavetable (values 0..15) cycled from a short shape.
function tableOf(shape) {
    const out = [];
    for (let i = 0; i < 32; i++) out.push(Math.max(0, Math.min(15, Math.round(shape[i % shape.length]))));
    return out;
}

// Tile one-bar phrases into a longer line: barDefs = [[[step, len, deg, vel], ...], ...]
function tileBars(key, barDefs, octave = 0) {
    const out = [];
    barDefs.forEach((defs, b) => {
        for (const [s, l, d, v] of defs) out.push([b * 16 + s, l, degreeToMidi(key.root, key.scale, d, octave), v]);
    });
    return out;
}

// A sustained multi-note bar for piano-roll pads.
function padBars(key, chords, octave = 0) {
    return tileBars(key, chords.map(degs => degs.map((d, i) => [0, 16, d, 0.82 - i * 0.05])), octave);
}

// Multi-bar chord hits: bars = [[[step, len, [deg, ...], vel?], ...], ...] -> notes.
function chordBars(key, bars, octave = 0) {
    const out = [];
    bars.forEach((hits, b) => {
        for (const [s, l, degs, v = 0.84] of hits) {
            degs.forEach((d, i) => out.push([b * 16 + s, l, degreeToMidi(key.root, key.scale, d, octave), Math.max(0.2, v - i * 0.04)]));
        }
    });
    return out;
}

// Chord hits from explicit MIDI note arrays: bars = [[[step, len, [midi, ...], vel?], ...], ...]
function midiChordBars(bars) {
    const out = [];
    bars.forEach((hits, b) => {
        for (const [s, l, notes, v = 0.8] of hits) {
            notes.forEach((m, i) => out.push([b * 16 + s, l, m, Math.max(0.2, v - i * 0.035)]));
        }
    });
    return out;
}

const roll = (id, notes, bars = 1) => node(id, 'pianoroll', { lockKey: 1, pitch: 0 }, { bars, notes });
const steps = (id, rows, overrides = {}) => node(id, 'steps', { pitch: 0, gate: 0.8, accent: 0.5, ...overrides }, { steps: rows });
const arp = (id, notes, overrides = {}) => node(id, 'arp', { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.6, ...overrides }, { notes });
const noise = (id, mode, overrides = {}, pattern = null) => node(id, 'noise', { mode, ...overrides }, pattern ? { pattern } : undefined);
const brk = (id, slices, overrides = {}) => node(id, 'break', { speed: 1, pitch: 0, crunch: 0.2, level: 0.76, ...overrides }, { slices });
const wave = (id, shape, overrides = {}) => node(id, 'wave', { table: 3, pitch: 0, level: 0.6, ...overrides }, { table: shape ? tableOf(shape) : defaultWaveTable().table });

const W = (from, to, port = 'in') => ({ from, to, port });
const M = (from, ch) => ({ from, to: 'mixer_master', port: 'ch' + ch });
const PM = (from, to, knob, port = 'in') => ({ from, to, port });
const MOD = (from, to, knob) => ({ from, to, port: 'p:' + knob });

// Exact block sizes drawn on the canvas (mirrors layoutOf in canvas.js).
export function blockSize(type) {
    switch (type) {
        case 'out': return [372, 296];
        case 'wind': return [232, 300];
        case 'synth': return [222, 298];
        case 'bass': case 'pad': return [222, 240];
        case 'butter': return [222, 210];
        case 'heart': return [204, 196];
        case 'lfo': return [204, 182];
        case 'envelope': case 'random': case 'pitchslide': return [204, 154];
        case 'flute': case 'kazoo': case 'harmonica': return [222, 190];
        case 'pianoroll': return [222, 181];
        case 'noise': case 'keys': case 'chord': case 'arp': case 'filter': return [222, 182];
        default: return [222, 154];
    }
}

// Lay blocks out in vertical columns, left to right, with no overlaps.
function packColumns(columns, opt = {}) {
    const x0 = opt.x0 ?? 20, y0 = opt.y0 ?? 20;
    const colGap = opt.colGap ?? 38, rowGap = opt.rowGap ?? 20;
    const out = [];
    let x = x0;
    for (const col of columns) {
        let y = y0;
        let maxW = 0;
        for (const n of col) {
            const [w, h] = blockSize(n.type);
            n.x = x; n.y = y;
            y += h + rowGap;
            maxW = Math.max(maxW, w);
            out.push(n);
        }
        x += maxW + colGap;
    }
    return out;
}
const layout = (columns) => packColumns(columns, { x0: 30, y0: 30, colGap: 46, rowGap: 22 });

// Drum pattern helper: 16 numbers, 0 = rest, value = velocity.
const dp = (...v) => v;

export const PRESETS = (() => {
    const k1 = { root: 2, scale: 'dorian' };      // D dorian
    const k2 = { root: 0, scale: 'major' };       // C major
    const k3 = { root: 5, scale: 'dorian' };      // F dorian
    const k4 = { root: 9, scale: 'minor' };       // A minor
    const k5 = { root: 2, scale: 'pentatonic' };  // D pentatonic
    const k6 = { root: 4, scale: 'phrygian' };    // E phrygian
    const k7 = { root: 11, scale: 'minor' };      // B minor
    const k8 = { root: 7, scale: 'harmonic' };    // G harmonic minor
    const k9 = { root: 0, scale: 'chromatic' };   // C chromatic
    const k10 = { root: 9, scale: 'major' };      // A major
    const k11 = { root: 6, scale: 'minor' };      // F# minor
    const k12 = { root: 7, scale: 'phrygian' };   // G phrygian
    const k13 = { root: 9, scale: 'dorian' };     // A dorian
    const k14 = { root: 8, scale: 'minor' };      // G# minor
    const k15 = { root: 1, scale: 'harmonic' };   // C# harmonic minor

    const list = [];

    // 1 ------------------------------------------------------------ Jungle Anthem
    {
        const key = k1;
        const rollNode = roll('j_roll', line(key, [
            [0, 2, 0, 0.9], [2, 1, 2, 0.72], [3, 1, 4, 0.82], [4, 2, 3, 0.84],
            [6, 1, 2, 0.7], [8, 1, 4, 0.86], [9, 1, 5, 0.74], [10, 2, 6, 0.88],
            [12, 2, 4, 0.8], [14, 1, 3, 0.74], [15, 1, 2, 0.76]
        ]));
        alt(rollNode, 'B', { bars: 1, notes: line(key, [
            [0, 4, 4, 0.82], [4, 2, 3, 0.72], [6, 2, 2, 0.74],
            [8, 4, 0, 0.84], [12, 2, 2, 0.72], [14, 2, 3, 0.76]
        ]) });

        const bassStepsNode = steps('j_bass_steps', stepHits(key, [
            [0, 0, 1.0], [2, 0, 0.8], [3, 2, 0.84], [5, 4, 0.86], [6, 2, 0.82],
            [8, 0, 0.96], [10, 3, 0.84], [11, 4, 0.86], [13, 2, 0.8], [14, 5, 0.84], [15, 4, 0.82]
        ]), { gate: 0.9 });
        alt(bassStepsNode, 'B', { steps: stepHits(key, [
            [0, 0, 0.86], [4, 4, 0.82], [6, 3, 0.76], [8, 2, 0.82], [12, 4, 0.84], [14, 5, 0.78]
        ]) });

        const jRoll = rollNode;
        const jSteps = bassStepsNode;
        const jSynth = node('j_synth', 'synth', {
            voice: 'MONO', wave: 'SQUARE', detune: 0.18, cutoff: 0.44, peak: 0.24, opens: 0.42,
            pitch: 0, glide: 0.08, attack: 0.008, decay: 0.2, sustain: 0.32, release: 0.16, level: 0.62
        });
        const jDelay = node('j_delay', 'delay', { feedback: 0.32, time: 0.28, mix: 0.24 });
        const jBass = node('j_bass', 'bass', { mode: 'Reese', tone: 0.44, det: 0.26, glide: 0.12, cutoff: 0.52, level: 0.72 });
        const jButter = node('j_butter', 'butter', { fat: 0.42, mix: 0.5, level: 0.72 });
        const jBreak = brk('j_break', [0, 2, 2, 2, 1, 2, 2, 6, 0, 2, 2, 2, 1, 2, 2, 6], { crunch: 0.22, level: 0.78 });
        const jWind = node('j_wind', 'wind', { pucker: 0.32, gusts: 0.35, tone: 0.5, pitch: 0, attack: 0.05, release: 0.25, level: 0.56 });
        const jFlute = node('j_flute', 'flute', { tone: 0.5, breath: 0.16, level: 0.66 });

        list.push(cleanPatch({
            name: 'Jungle Anthem', bpm: 170, swing: 0.15, key,
            nodes: layout([
                [jRoll, jSteps],
                [jSynth, jBass, jBreak, jWind],
                [jDelay, jButter, jFlute],
                [mixer(0, 0, [0.52, 0.4, 0.34, 0.4], 0.8)]
            ]),
            wires: [
                W('j_roll', 'j_synth'), W('j_synth', 'j_delay'), M('j_delay', 3),
                W('j_bass_steps', 'j_bass'), W('j_bass', 'j_butter'), M('j_butter', 2),
                M('j_break', 1),
                W('j_bass_steps', 'j_wind'), W('j_wind', 'j_flute'), M('j_flute', 4)
            ],
            sections: [
                { name: 'Intro', bars: 4, off: ['j_synth', 'j_wind', 'j_flute'], pat: 'A', fill: false, sweep: 'fade-in' },
                { name: 'Drop', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Break', bars: 4, off: ['j_break', 'j_bass'], pat: 'B', fill: false, sweep: 'lp-in' },
                { name: 'Drop 2', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' }
            ],
            at: 1, playSong: false
        }));
    }

    // 2 ------------------------------------------------------------ Cyber Chiptune
    {
        const key = k2;
        const melodyA = line(key, [
            [0, 1, 4, 0.9], [1, 1, 5, 0.8], [2, 2, 6, 0.86], [4, 1, 5, 0.8], [5, 1, 4, 0.78],
            [6, 2, 2, 0.82], [8, 1, 4, 0.88], [9, 1, 6, 0.82], [10, 2, 7, 0.9],
            [12, 1, 6, 0.8], [13, 1, 5, 0.76], [14, 2, 4, 0.84]
        ]);
        const melodyB = line(key, [
            [0, 2, 7, 0.9], [2, 1, 6, 0.8], [3, 1, 5, 0.78], [4, 2, 4, 0.84], [6, 1, 2, 0.76],
            [7, 1, 4, 0.8], [8, 2, 5, 0.86], [10, 1, 6, 0.8], [11, 1, 5, 0.78], [12, 4, 0, 0.9]
        ]);
        const cRoll = roll('c_roll', melodyA);
        alt(cRoll, 'B', { bars: 1, notes: melodyB });
        const cSteps = steps('c_steps', stepHits(key, [
            [0, 0, 0.95], [2, 0, 0.78], [4, 4, 0.84], [6, 2, 0.78],
            [8, 0, 0.9], [10, 4, 0.82], [12, 2, 0.8], [14, 3, 0.8]
        ]), { gate: 0.78 });
        alt(cSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.92], [3, 0, 0.78], [4, 4, 0.82], [6, 2, 0.78],
            [8, 0, 0.9], [10, 4, 0.82], [11, 4, 0.72], [14, 2, 0.78]
        ]) });
        const cArp = arp('c_arp', arpNotes(key, [0, 2, 4, 6]), { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.55 });

        const cPulse = node('c_pulse', 'pulse', { width: 0.25, pitch: 0, level: 0.68 });
        const cDelay = node('c_delay', 'delay', { feedback: 0.3, time: 0.22, mix: 0.2 });
        const cBass = node('c_bass', 'bass', { mode: 'Square', tone: 0.5, det: 0.05, glide: 0, cutoff: 0.52, level: 0.76 });
        const cDrive = node('c_drive', 'drive', { gain: 0.32, tone: 0.52, mix: 0.45 });
        const cWave = wave('c_wave', [8, 11, 13, 14, 15, 14, 12, 10, 8, 6, 5, 4, 6, 9, 12, 14], { table: 6, pitch: 0, level: 0.5 });

        list.push(cleanPatch({
            name: 'Cyber Chiptune', bpm: 140, swing: 0.06, key,
            nodes: layout([
                [cRoll, cSteps, cArp],
                [cPulse, cBass, cWave],
                [cDelay, cDrive],
                [mixer(0, 0, [0.72, 0.72, 0.5], 0.86)]
            ]),
            wires: [
                W('c_roll', 'c_pulse'), W('c_pulse', 'c_delay'), M('c_delay', 1),
                W('c_steps', 'c_bass'), W('c_bass', 'c_drive'), M('c_drive', 2),
                W('c_arp', 'c_wave'), M('c_wave', 3)
            ],
            sections: [
                { name: 'Loop', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Answer', bars: 4, off: [], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Full', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' }
            ],
            at: 0, playSong: false
        }));
    }

    // 3 ------------------------------------------------------------ Ambient Voids
    {
        const key = k3;
        const aRoll = roll('a_roll', padBars(key, [[0, 2, 4], [3, 5, 7]]), 2);
        const aRoll2 = roll('a_roll2', line(key, [
            [0, 6, 7, 0.66], [8, 4, 4, 0.62], [16, 6, 6, 0.68], [24, 6, 4, 0.62],
            [32, 8, 7, 0.66], [40, 6, 5, 0.62], [48, 6, 4, 0.64], [56, 6, 3, 0.6]
        ], 1), 4);
        const aPad = node('a_pad', 'pad', {
            mode: 'CHOIR', bright: 0.38, spread: 0.8, motion: 0.42, shimmer: 0.3, pitch: 0,
            attack: 1.6, release: 2.4, level: 0.8
        });
        const aReverb = node('a_reverb', 'reverb', { length: 0.82, dark: 0.58, mix: 0.4 });
        const aPad2 = node('a_pad2', 'pad', {
            mode: 'WARM', bright: 0.3, spread: 0.7, motion: 0.38, shimmer: 0.18, pitch: 0,
            attack: 1.8, release: 3.0, level: 0.74
        });
        const aDelay = node('a_delay', 'delay', { feedback: 0.45, time: 0.5, mix: 0.3 });
        const aReverb2 = node('a_reverb2', 'reverb', { length: 0.72, dark: 0.52, mix: 0.32 });
        const aWind = node('a_wind', 'wind', { pucker: 0.45, gusts: 0.6, tone: 0.42, pitch: -5, attack: 1.0, release: 2.0, level: 0.66 });
        const aLfo = node('a_lfo', 'lfo', { rate: 0.2, depth: 0.18, shape: 'SINE' });

        list.push(cleanPatch({
            name: 'Ambient Voids', bpm: 65, swing: 0, key,
            nodes: layout([
                [aRoll, aRoll2, aLfo],
                [aPad, aPad2, aWind],
                [aReverb, aDelay],
                [aReverb2],
                [mixer(0, 0, [0.95, 0.86, 0.68], 0.93)]
            ]),
            wires: [
                W('a_roll', 'a_pad'), W('a_pad', 'a_reverb'), M('a_reverb', 1),
                W('a_roll2', 'a_pad2'), W('a_pad2', 'a_delay'), W('a_delay', 'a_reverb2'), M('a_reverb2', 2),
                M('a_wind', 3), MOD('a_lfo', 'a_wind', 'pucker')
            ],
            sections: [
                { name: 'Drift', bars: 8, off: [], pat: 'A', fill: false, sweep: 'fade-in' },
                { name: 'Deep', bars: 8, off: ['a_pad2'], pat: 'A', fill: false, sweep: 'none' }
            ],
            at: 0, playSong: false
        }));
    }

    // 4 ------------------------------------------------------------ 8-Bit Breakbeat
    {
        const key = k4;
        const bRoll = roll('b_roll', chordBars(key, [
            [[0, 2, [0, 2, 4], 0.82], [4, 2, [5, 0, 2], 0.78], [8, 2, [0, 2, 4], 0.8], [12, 2, [6, 1, 3], 0.78]],
            [[0, 3, [5, 0, 2], 0.8], [6, 2, [6, 1, 3], 0.78], [10, 3, [0, 2, 4], 0.82]]
        ]), 2);
        alt(bRoll, 'B', { bars: 2, notes: chordBars(key, [
            [[0, 2, [0, 2, 4], 0.8], [4, 2, [6, 1, 3], 0.78], [8, 3, [5, 0, 2], 0.8], [13, 2, [0, 2, 4], 0.76]],
            [[0, 3, [6, 1, 3], 0.8], [6, 2, [5, 0, 2], 0.78], [10, 2, [0, 2, 4], 0.8], [14, 1, [0, 2, 4], 0.72]]
        ]) });
        const bBassRow = steps('b_bass_steps', stepHits(key, [
            [0, 0, 0.95], [2, 0, 0.7], [4, 4, 0.85], [6, 0, 0.72], [8, 0, 0.9],
            [10, 5, 0.8], [11, 5, 0.72], [12, 4, 0.84], [14, 2, 0.78], [15, 2, 0.72]
        ], -1), { gate: 0.75 });
        const bArp = arp('b_arp', arpNotes(key, [0, 2, 4, 6]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.55 });
        alt(bArp, 'B', { notes: arpNotes(key, [0, 4, 2, 6]) });

        const bKick = noise('b_kick', 'Kick', { tone: 0.35, decay: 0.28, level: 0.82 }, dp(0.95, 0, 0, 0, 0, 0, 0.66, 0, 0.85, 0, 0, 0, 0, 0, 0.6, 0));
        const bSnare = noise('b_snare', 'Snare', { tone: 0.55, decay: 0.18, level: 0.7 }, dp(0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0, 0.35));
        const bHat = noise('b_hat', 'Hat', { tone: 0.72, decay: 0.055, level: 0.46 }, dp(0.75, 0, 0.42, 0, 0.64, 0, 0.4, 0, 0.72, 0, 0.42, 0, 0.64, 0, 0.42, 0));
        const bSynth = node('b_synth', 'synth', {
            voice: 'POLY', wave: 'TRI', detune: 0.12, cutoff: 0.46, peak: 0.16, opens: 0.38,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.22, sustain: 0.36, release: 0.2, level: 0.58
        });
        const bBass = node('b_bass', 'bass', { mode: 'Square', tone: 0.48, det: 0, glide: 0, cutoff: 0.48, level: 0.76 });
        const bWave = wave('b_wave', [9, 12, 14, 15, 13, 10, 8, 6, 5, 7, 10, 12, 13, 11, 9, 7], { table: 4, pitch: 0, level: 0.48 });

        list.push(cleanPatch({
            name: '8-Bit Breakbeat', bpm: 160, swing: 0.1, key,
            nodes: layout([
                [bRoll, bBassRow, bArp],
                [bKick, bSnare, bHat, bSynth, bBass, bWave],
                [mixer(0, 0, [0.66, 0.58, 0.54, 0.5, 0.62, 0.48], 0.77)]
            ]),
            wires: [
                M('b_kick', 1), M('b_snare', 2), M('b_hat', 3),
                W('b_roll', 'b_synth'), M('b_synth', 4),
                W('b_bass_steps', 'b_bass'), M('b_bass', 5),
                W('b_arp', 'b_wave'), M('b_wave', 6)
            ],
            sections: [
                { name: 'Beat', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Break', bars: 4, off: ['b_kick', 'b_bass'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Full', bars: 4, off: [], pat: 'A', fill: true, sweep: 'none' }
            ],
            at: 0, playSong: false
        }));
    }

    // 5 ------------------------------------------------------------ Neon Rain
    {
        const key = k5;
        const rArp = arp('r_arp', arpNotes(key, [0, 2, 3, 4]), { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.5 });
        const rRoll = roll('r_roll', twoBars(key,
            [[0, 3, 4, 0.8], [4, 1, 2, 0.7], [5, 1, 1, 0.68], [6, 2, 0, 0.78], [8, 4, 3, 0.82], [12, 1, 2, 0.72], [13, 1, 4, 0.76], [14, 2, 1, 0.7]],
            [[0, 3, 4, 0.8], [4, 2, 3, 0.74], [6, 2, 2, 0.72], [8, 4, 0, 0.8], [12, 1, 1, 0.68], [13, 1, 2, 0.72], [14, 2, 0, 0.78]]
        ), 2);
        const rChord = node('r_chord', 'chord', { degree: 0, rhythm: 'WHOLE', gate: 0.9, level: 0.8 });

        const rWave = node('r_wave', 'wave', { table: 7, pitch: 0, level: 0.85 }, { table: tableOf([8, 10, 12, 14, 15, 14, 12, 10, 9, 7, 6, 5, 7, 9, 11, 13]) });
        const rDelay = node('r_delay', 'delay', { feedback: 0.38, time: 0.3, mix: 0.3 });
        const rSynth = node('r_synth', 'synth', {
            voice: 'MONO', wave: 'SAW', detune: 0.28, cutoff: 0.38, peak: 0.2, opens: 0.35,
            pitch: 0, glide: 0.08, attack: 0.03, decay: 0.3, sustain: 0.45, release: 0.28, level: 0.82
        });
        const rReverb = node('r_reverb', 'reverb', { length: 0.68, dark: 0.55, mix: 0.34 });
        const rPad = node('r_pad', 'pad', {
            mode: 'GLASS', bright: 0.42, spread: 0.75, motion: 0.35, shimmer: 0.45, pitch: 0,
            attack: 0.9, release: 2.2, level: 0.82
        });
        const rHeart = node('r_heart', 'heart', { rate: 0.5, depth: 0.08 });

        list.push(cleanPatch({
            name: 'Neon Rain', bpm: 125, swing: 0.04, key,
            nodes: layout([
                [rArp, rRoll, rChord],
                [rWave, rSynth, rPad, rHeart],
                [rDelay, rReverb],
                [mixer(0, 0, [0.95, 0.9, 0.92], 0.94)]
            ]),
            wires: [
                W('r_arp', 'r_wave'), W('r_wave', 'r_delay'), M('r_delay', 1),
                W('r_roll', 'r_synth'), W('r_synth', 'r_reverb'), M('r_reverb', 2),
                W('r_chord', 'r_pad'), M('r_pad', 3),
                MOD('r_heart', 'r_synth', 'cutoff')
            ],
            sections: [
                { name: 'Rain', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Storm', bars: 4, off: ['r_wave'], pat: 'A', fill: false, sweep: 'lp-in' }
            ],
            at: 0, playSong: false
        }));
    }

    // 6 ------------------------------------------------------------ Temple Of Rings
    {
        // E phrygian, 102 — ritual acid groove: breakbeat, sliding acid bass,
        // a breathing harmonica call and glassy arp trade verses.
        const key = k6;
        const trSteps = steps('tr_steps', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 1, 0.82, 1], [5, 0, 0.76, 0], [6, 0, 0.8, 1],
            [8, 2, 0.88, 0], [10, 0, 0.78, 0], [11, 1, 0.8, 1], [13, 0, 0.8, 0], [14, 4, 0.84, 0], [15, 2, 0.78, 1]
        ], -1), { gate: 0.72 });
        alt(trSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.92, 0], [4, 4, 0.82, 1], [6, 2, 0.78, 0], [8, 0, 0.9, 0], [11, 1, 0.8, 1], [14, 2, 0.8, 0]
        ], -1) });
        alt(trSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.9, 0], [4, 0, 0.78, 0], [8, 0, 0.88, 0], [12, 4, 0.8, 1], [14, 2, 0.76, 0]
        ], -1) });
        alt(trSteps, 'D', { steps: stepHits(key, [
            [0, 4, 0.9, 0], [2, 2, 0.8, 1], [4, 0, 0.86, 0], [6, 0, 0.78, 0], [8, 4, 0.88, 1], [10, 2, 0.8, 0],
            [12, 1, 0.82, 0], [14, 0, 0.84, 1], [15, 2, 0.76, 0]
        ], -1) });

        const trArp = arp('tr_arp', arpNotes(key, [0, 2, 4, 6, 8]), { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.5 });
        alt(trArp, 'B', { notes: arpNotes(key, [0, 1, 4, 6, 8]) });
        alt(trArp, 'C', { notes: arpNotes(key, [0, 2, 4, 7]) });
        alt(trArp, 'D', { notes: arpNotes(key, [0, 3, 4, 6, 8]) });

        const trRoll = roll('tr_roll', twoBars(key, [
            [0, 2, 4, 0.84], [2, 1, 5, 0.76], [3, 1, 4, 0.78], [4, 2, 2, 0.82], [6, 2, 1, 0.76],
            [8, 3, 0, 0.86], [11, 1, 1, 0.76], [12, 2, 2, 0.8], [14, 2, 4, 0.84]
        ], [
            [0, 2, 6, 0.86], [2, 1, 5, 0.78], [3, 1, 4, 0.78], [4, 2, 2, 0.82], [6, 1, 1, 0.76], [7, 1, 2, 0.78],
            [8, 3, 0, 0.86], [11, 1, 1, 0.76], [12, 2, 4, 0.84], [14, 2, 2, 0.8]
        ]), 2);
        alt(trRoll, 'B', { bars: 1, notes: line(key, [
            [0, 2, 0, 0.84], [2, 2, 2, 0.78], [4, 1, 4, 0.82], [5, 1, 6, 0.82], [6, 2, 4, 0.8],
            [8, 2, 2, 0.8], [10, 1, 1, 0.76], [11, 1, 2, 0.78], [12, 2, 4, 0.84], [14, 2, 5, 0.82]
        ]) });
        alt(trRoll, 'C', { bars: 1, notes: line(key, [
            [0, 4, 4, 0.82], [4, 2, 5, 0.78], [6, 2, 4, 0.8], [8, 4, 2, 0.84], [12, 2, 1, 0.76], [14, 2, 0, 0.82]
        ]) });
        alt(trRoll, 'D', { bars: 2, notes: twoBars(key, [
            [0, 1, 4, 0.84], [1, 1, 5, 0.76], [2, 1, 6, 0.82], [3, 2, 7, 0.86], [5, 1, 6, 0.76], [6, 1, 5, 0.78],
            [7, 1, 4, 0.8], [8, 2, 2, 0.82], [10, 1, 4, 0.78], [11, 1, 2, 0.76], [12, 2, 1, 0.8], [14, 2, 2, 0.82]
        ], [
            [0, 1, 7, 0.84], [1, 1, 8, 0.8], [2, 2, 6, 0.82], [4, 1, 5, 0.78], [5, 1, 4, 0.78], [6, 2, 2, 0.8],
            [8, 3, 4, 0.84], [11, 1, 5, 0.78], [12, 2, 6, 0.82], [14, 2, 4, 0.82]
        ]) });

        const trKeys = node('tr_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.45, level: 0.62 });
        const trRollH = roll('tr_roll_h', twoBars(key, [
            [0, 3, 4, 0.82], [4, 2, 5, 0.78], [6, 2, 4, 0.8], [8, 3, 2, 0.8], [12, 2, 1, 0.76], [14, 2, 2, 0.78]
        ], [
            [0, 3, 6, 0.84], [4, 2, 5, 0.78], [6, 2, 4, 0.8], [8, 4, 0, 0.82], [12, 2, 1, 0.76], [14, 2, 0, 0.8]
        ]), 2);
        alt(trRollH, 'B', { bars: 1, notes: line(key, [
            [0, 3, 0, 0.82], [4, 2, 2, 0.78], [6, 2, 4, 0.8], [8, 4, 2, 0.8], [12, 4, 0, 0.82]
        ]) });
        alt(trRollH, 'C', { bars: 1, notes: line(key, [
            [0, 6, 4, 0.8], [8, 4, 2, 0.78], [12, 4, 0, 0.8]
        ]) });

        const trBrk = brk('tr_break', [0, 2, 1, 2, 0, 4, 2, 5, 0, 1, 6, 3, 4, 7, 2, 1], { crunch: 0.3, level: 0.7 });
        alt(trBrk, 'B', { slices: [0, 2, 1, 2, 0, 2, 3, 2, 0, 2, 1, 2, 5, 4, 7, 2] });
        alt(trBrk, 'C', { slices: [0, 2, 0, 2, 1, 0, 2, 3, 0, 2, 0, 2, 1, 4, 7, 2] });
        alt(trBrk, 'D', { slices: [0, 0, 2, 1, 0, 0, 2, 3, 0, 0, 4, 1, 5, 5, 7, 4] });

        const trWave = wave('tr_wave', [8, 11, 13, 14, 15, 14, 12, 10, 8, 6, 5, 4, 6, 9, 12, 14], { table: 5, pitch: 12, level: 0.48 });
        alt(trWave, 'B', { table: tableOf([14, 13, 11, 8, 5, 3, 2, 3, 5, 8, 11, 13]) });
        alt(trWave, 'C', { table: tableOf([6, 9, 12, 14, 15, 13, 10, 7]) });

        const trBass = node('tr_bass', 'bass', { mode: 'Acid', tone: 0.56, det: 0.08, glide: 0.18, cutoff: 0.46, level: 0.66 });
        const trSynth = node('tr_synth', 'synth', {
            voice: 'POLY', wave: 'TRI', detune: 0.14, cutoff: 0.46, peak: 0.22, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.02, decay: 0.3, sustain: 0.32, release: 0.26, level: 0.5
        });
        const trSynth2 = node('tr_synth2', 'synth', {
            voice: 'MONO', wave: 'SAW', detune: 0.12, cutoff: 0.48, peak: 0.28, opens: 0.46,
            pitch: 0, glide: 0.06, attack: 0.012, decay: 0.22, sustain: 0.3, release: 0.18, level: 0.52
        });
        const trWind = node('tr_wind', 'wind', { pucker: 0.44, gusts: 0.42, tone: 0.56, pitch: 0, attack: 0.06, release: 0.32, level: 0.44 });
        const trHarmonica = node('tr_harmonica', 'harmonica', { cup: 0.5, reed: 0.42, level: 0.58 });
        const trDrive = node('tr_drive', 'drive', { gain: 0.3, tone: 0.58, mix: 0.42 });
        const trFilter = node('tr_filter', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.3, mix: 0.9 });
        const trBitcrush = node('tr_bitcrush', 'bitcrush', { bits: 8, rate: 0.5, mix: 0.36 });
        const trReverb = node('tr_reverb', 'reverb', { length: 0.66, dark: 0.5, mix: 0.3 });
        const trDelay = node('tr_delay', 'delay', { feedback: 0.34, time: 0.26, mix: 0.24 });
        const trEnv = node('tr_env', 'envelope', { attack: 0.03, decay: 0.34, depth: 0.26 });
        const trLfo = node('tr_lfo', 'lfo', { rate: 0.4, depth: 0.2, shape: 'TRI' });
        const trLfo2 = node('tr_lfo2', 'lfo', { rate: 0.3, depth: 0.18, shape: 'SINE' });
        const trRand = node('tr_rand', 'random', { rate: 2.5, smooth: 0.4, depth: 0.2 });

        list.push(cleanPatch({
            name: 'Temple Of Rings', bpm: 102, swing: 0.12, key,
            nodes: layout([
                [trSteps, trArp, trRoll, trKeys, trRollH],
                [trBrk, trBass, trWave, trSynth, trSynth2, trWind, trHarmonica],
                [trDrive, trFilter, trBitcrush, trReverb, trDelay],
                [trEnv, trLfo, trLfo2, trRand],
                [mixer(0, 0, [0.8, 0.82, 0.58, 0.62, 0.64, 0.7], 0.87)]
            ]),
            wires: [
                W('tr_break', 'tr_drive'), M('tr_drive', 1),
                W('tr_steps', 'tr_bass'), W('tr_bass', 'tr_filter'), M('tr_filter', 2),
                W('tr_arp', 'tr_wave'), W('tr_wave', 'tr_bitcrush'), M('tr_bitcrush', 3),
                W('tr_keys', 'tr_synth'), W('tr_synth', 'tr_reverb'), M('tr_reverb', 4),
                W('tr_roll', 'tr_synth2'), W('tr_synth2', 'tr_delay'), M('tr_delay', 5),
                W('tr_roll_h', 'tr_wind'), W('tr_wind', 'tr_harmonica'), M('tr_harmonica', 6),
                MOD('tr_env', 'tr_filter', 'cutoff'),
                MOD('tr_lfo', 'tr_synth2', 'cutoff'),
                MOD('tr_lfo2', 'tr_synth', 'cutoff'),
                MOD('tr_rand', 'tr_harmonica', 'cup')
            ],
            sections: [
                { name: 'Rite', bars: 4, off: ['tr_break', 'tr_bass', 'tr_synth2'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Parade', bars: 8, off: ['tr_wind', 'tr_harmonica'], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Invoke', bars: 4, off: ['tr_break', 'tr_bass', 'tr_synth'], pat: 'B', fill: false, sweep: 'lp-out' },
                { name: 'Possess', bars: 8, off: [], pat: 'D', fill: true, sweep: 'none' },
                { name: 'Exit', bars: 4, off: ['tr_break', 'tr_bass', 'tr_synth', 'tr_synth2'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }


    // 7 ------------------------------------------------------------ Glass Orchard
    {
        // B minor, 92 — dream-pop orchard: glass pad, soft 1/8 bells, TRI keys
        // and a lazy kazoo song over a round 808.
        const key = k7;
        const goArp = arp('go_arp', arpNotes(key, [0, 2, 4, 6, 8]), { mode: 'Up-Down', rate: '1/8', octaves: 2, gate: 0.72 });
        alt(goArp, 'B', { notes: arpNotes(key, [0, 2, 4, 6, 10]) });
        alt(goArp, 'C', { notes: arpNotes(key, [0, 4, 2, 6, 8]) });
        alt(goArp, 'D', { notes: arpNotes(key, [0, 2, 4, 7, 9]) });
        const goWave = wave('go_wave', [9, 12, 14, 15, 13, 10, 8, 6, 5, 7, 10, 12, 13, 11, 9, 7], { table: 6, pitch: 12, level: 0.44 });
        const goChord = node('go_chord', 'chord', { degree: 0, rhythm: 'HALF', gate: 0.8, level: 0.62 });
        const goKeys = node('go_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.55, level: 0.58 });

        const goBassRoll = roll('go_roll_bass', line(key, [
            [0, 3, 0, 0.9], [3, 2, 0, 0.78], [6, 1, 4, 0.8], [8, 2, 0, 0.86], [10, 2, 6, 0.78],
            [12, 2, 4, 0.8], [14, 1, 2, 0.76], [15, 1, 0, 0.78]
        ], -1));
        alt(goBassRoll, 'B', { bars: 1, notes: line(key, [
            [0, 2, 0, 0.9], [2, 2, 0, 0.78], [4, 3, 4, 0.82], [8, 2, 0, 0.86], [10, 1, 2, 0.78],
            [11, 1, 4, 0.8], [12, 2, 6, 0.82], [14, 2, 4, 0.78]
        ], -1) });
        alt(goBassRoll, 'C', { bars: 1, notes: line(key, [
            [0, 5, 0, 0.86], [6, 2, 2, 0.78], [8, 5, 0, 0.86], [14, 2, 4, 0.78]
        ], -1) });

        const goRollK = roll('go_roll_k', twoBars(key, [
            [0, 3, 4, 0.84], [3, 1, 5, 0.76], [4, 2, 6, 0.84], [6, 2, 4, 0.78], [8, 3, 2, 0.8],
            [11, 1, 1, 0.74], [12, 2, 2, 0.78], [14, 2, 4, 0.8]
        ], [
            [0, 3, 7, 0.86], [3, 1, 6, 0.76], [4, 2, 5, 0.8], [6, 2, 4, 0.78], [8, 2, 2, 0.8],
            [10, 1, 1, 0.74], [11, 1, 2, 0.76], [12, 4, 0, 0.84]
        ]), 2);
        alt(goRollK, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 0, 0.82], [2, 1, 2, 0.74], [3, 1, 4, 0.8], [4, 3, 5, 0.84], [7, 1, 4, 0.76],
            [8, 2, 2, 0.78], [10, 2, 4, 0.82], [12, 2, 6, 0.86], [14, 2, 5, 0.8]
        ], [
            [0, 2, 4, 0.84], [2, 2, 6, 0.82], [4, 2, 7, 0.86], [6, 1, 6, 0.76], [7, 1, 5, 0.76],
            [8, 3, 4, 0.84], [11, 1, 2, 0.74], [12, 2, 1, 0.76], [14, 2, 2, 0.8]
        ]) });
        alt(goRollK, 'C', { bars: 1, notes: line(key, [
            [0, 6, 2, 0.78], [6, 2, 4, 0.8], [8, 6, 5, 0.8], [14, 2, 4, 0.76]
        ]) });

        const goPad = node('go_pad', 'pad', {
            mode: 'GLASS', bright: 0.5, spread: 0.7, motion: 0.4, shimmer: 0.45, pitch: 0,
            attack: 0.9, release: 2.2, level: 0.58
        });
        const goSynth = node('go_synth', 'synth', {
            voice: 'POLY', wave: 'TRI', detune: 0.16, cutoff: 0.48, peak: 0.24, opens: 0.44,
            pitch: 0, glide: 0, attack: 0.03, decay: 0.32, sustain: 0.4, release: 0.28, level: 0.48
        });
        const goBass = node('go_bass', 'bass', { mode: '808', tone: 0.32, det: 0.08, glide: 0.2, cutoff: 0.46, level: 0.68 });
        const goKick = noise('go_kick', 'Kick', { tone: 0.34, decay: 0.3, level: 0.74 });
        const goHat = noise('go_hat', 'Hat', { tone: 0.7, decay: 0.05, level: 0.34 });
        const goWind = node('go_wind', 'wind', { pucker: 0.45, gusts: 0.4, tone: 0.58, pitch: 0, attack: 0.12, release: 0.4, level: 0.42 });
        const goKazoo = node('go_kazoo', 'kazoo', { buzz: 0.5, tone: 0.55, level: 0.56 });
        const goReverb = node('go_reverb', 'reverb', { length: 0.78, dark: 0.48, mix: 0.36 });
        const goFilter = node('go_filter', 'filter', { mode: 'BP', cutoff: 0.56, res: 0.26, mix: 0.82 });
        const goDelay = node('go_delay', 'delay', { feedback: 0.4, time: 0.32, mix: 0.28 });
        const goDelay2 = node('go_delay2', 'delay', { feedback: 0.34, time: 0.26, mix: 0.22 });
        const goReverb2 = node('go_reverb2', 'reverb', { length: 0.68, dark: 0.5, mix: 0.3 });
        const goLfo = node('go_lfo', 'lfo', { rate: 0.35, depth: 0.22, shape: 'SINE' });
        const goLfo2 = node('go_lfo2', 'lfo', { rate: 0.18, depth: 0.18, shape: 'SINE' });
        const goRand = node('go_rand', 'random', { rate: 1.5, smooth: 0.5, depth: 0.16 });
        const goEnv = node('go_env', 'envelope', { attack: 0.04, decay: 0.34, depth: 0.22 });

        list.push(cleanPatch({
            name: 'Glass Orchard', bpm: 92, swing: 0.08, key,
            nodes: layout([
                [goArp, goChord, goKeys, goBassRoll, goRollK, goLfo, goLfo2, goRand, goEnv],
                [goWave, goPad, goSynth, goBass, goKick, goHat, goWind, goKazoo],
                [goReverb, goFilter, goDelay, goDelay2, goReverb2],
                [mixer(0, 0, [0.5, 0.42, 0.4, 0.54, 0.6, 0.7, 0.3], 0.82)]
            ]),
            wires: [
                W('go_chord', 'go_pad'), W('go_pad', 'go_reverb'), M('go_reverb', 1),
                W('go_arp', 'go_wave'), W('go_wave', 'go_filter'), W('go_filter', 'go_delay'), M('go_delay', 2),
                W('go_keys', 'go_synth'), W('go_synth', 'go_delay2'), M('go_delay2', 3),
                W('go_roll_k', 'go_wind'), W('go_wind', 'go_kazoo'), W('go_kazoo', 'go_reverb2'), M('go_reverb2', 4),
                W('go_roll_bass', 'go_bass'), M('go_bass', 5),
                M('go_kick', 6), M('go_hat', 7),
                MOD('go_lfo', 'go_filter', 'cutoff'),
                MOD('go_lfo2', 'go_pad', 'bright'),
                MOD('go_rand', 'go_pad', 'shimmer'),
                MOD('go_env', 'go_synth', 'cutoff')
            ],
            sections: [
                { name: 'Bloom', bars: 4, off: ['go_kick', 'go_hat', 'go_bass', 'go_synth'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Orchard', bars: 8, off: ['go_wind', 'go_kazoo'], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Hush', bars: 4, off: ['go_kick', 'go_hat', 'go_bass', 'go_wave'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Glitter', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Echo', bars: 4, off: ['go_kick', 'go_hat', 'go_bass', 'go_synth'], pat: 'D', fill: false, sweep: 'lp-out' },
                { name: 'Drift', bars: 4, off: ['go_kick', 'go_hat', 'go_bass', 'go_synth', 'go_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 8 ------------------------------------------------------------ Clockwork Bazaar
    {
        // G harmonic minor, 148 — clockwork breakcore: chopped break, pulse
        // lead, FM bass, sparking wave arp and short square chord ticks.
        const key = k8;
        const cbRoll = roll('cb_roll', twoBars(key, [
            [0, 1, 4, 0.84], [1, 1, 5, 0.76], [2, 1, 6, 0.84], [3, 1, 7, 0.86], [4, 1, 6, 0.76], [5, 1, 5, 0.76],
            [6, 2, 4, 0.82], [8, 1, 2, 0.8], [9, 1, 4, 0.78], [10, 2, 6, 0.86], [12, 1, 7, 0.84], [13, 1, 6, 0.78], [14, 2, 5, 0.82]
        ], [
            [0, 1, 7, 0.86], [1, 1, 8, 0.8], [2, 2, 9, 0.88], [4, 1, 8, 0.8], [5, 1, 7, 0.78], [6, 2, 6, 0.84],
            [8, 1, 7, 0.84], [9, 1, 6, 0.78], [10, 1, 5, 0.8], [11, 1, 4, 0.8], [12, 2, 2, 0.84], [14, 2, 4, 0.82]
        ]), 2);
        alt(cbRoll, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 7, 0.86], [2, 1, 6, 0.78], [3, 1, 5, 0.78], [4, 2, 4, 0.84], [6, 1, 5, 0.78], [7, 1, 6, 0.8],
            [8, 2, 7, 0.86], [10, 2, 4, 0.8], [12, 2, 6, 0.84], [14, 2, 4, 0.82]
        ], [
            [0, 2, 4, 0.84], [2, 1, 5, 0.78], [3, 1, 6, 0.8], [4, 2, 7, 0.88], [6, 2, 8, 0.82], [8, 2, 9, 0.88],
            [10, 1, 8, 0.8], [11, 1, 7, 0.8], [12, 2, 6, 0.84], [14, 2, 4, 0.82]
        ]) });
        alt(cbRoll, 'C', { bars: 1, notes: line(key, [
            [0, 2, 4, 0.84], [2, 2, 7, 0.84], [4, 2, 6, 0.82], [6, 2, 5, 0.8], [8, 1, 4, 0.82], [9, 1, 3, 0.78],
            [10, 2, 2, 0.8], [12, 2, 4, 0.84], [14, 2, 7, 0.86]
        ]) });

        const cbSteps = steps('cb_steps', stepHits(key, [
            [0, 0, 0.94, 0], [1, 0, 0.74, 1], [3, 2, 0.82, 0], [4, 0, 0.86, 0], [6, 4, 0.82, 1],
            [8, 0, 0.94, 0], [10, 0, 0.8, 1], [11, 3, 0.82, 0], [12, 2, 0.84, 0], [14, 0, 0.86, 1], [15, 1, 0.78, 0]
        ], -1), { gate: 0.7 });
        alt(cbSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.78, 1], [4, 2, 0.82, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0], [11, 0, 0.78, 1],
            [12, 3, 0.82, 0], [14, 2, 0.8, 0], [15, 4, 0.82, 1]
        ], -1) });
        alt(cbSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [4, 4, 0.82, 1], [6, 2, 0.8, 0], [8, 0, 0.92, 0], [10, 2, 0.82, 0],
            [12, 1, 0.82, 1], [14, 4, 0.84, 0]
        ], -1) });
        alt(cbSteps, 'D', { steps: stepHits(key, [
            [0, 4, 0.88, 0], [1, 4, 0.74, 0], [2, 2, 0.8, 1], [3, 0, 0.82, 0], [4, 0, 0.88, 1], [6, 3, 0.82, 0],
            [8, 4, 0.88, 0], [9, 4, 0.74, 0], [10, 2, 0.8, 1], [11, 0, 0.82, 0], [12, 0, 0.88, 0], [14, 1, 0.82, 1], [15, 2, 0.78, 0]
        ], -1) });

        const cbArp = arp('cb_arp', arpNotes(key, [0, 2, 4, 6, 7]), { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.5 });
        alt(cbArp, 'B', { notes: arpNotes(key, [0, 1, 2, 4, 6]) });
        alt(cbArp, 'C', { notes: arpNotes(key, [0, 2, 5, 7, 9]) });

        const cbKeys = node('cb_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.45, level: 0.58 });
        const cbBrk = brk('cb_break', [0, 2, 1, 3, 0, 4, 2, 7, 0, 1, 5, 3, 4, 6, 2, 1], { crunch: 0.32, level: 0.64 });
        alt(cbBrk, 'B', { slices: [0, 1, 2, 1, 0, 1, 3, 1, 0, 1, 2, 1, 5, 4, 7, 3] });
        const cbPulse = node('cb_pulse', 'pulse', { width: 0.34, pitch: 0, level: 0.58 });
        const cbBass = node('cb_bass', 'bass', { mode: 'FM', tone: 0.54, det: 0.12, glide: 0.06, cutoff: 0.56, level: 0.66 });
        const cbWave = wave('cb_wave', [10, 13, 15, 14, 12, 9, 6, 4, 3, 5, 8, 11, 13, 12, 10, 8], { table: 8, pitch: 12, level: 0.46 });
        alt(cbWave, 'B', { table: tableOf([12, 15, 12, 8, 4, 2, 4, 8]) });
        const cbSynth = node('cb_synth', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.2, cutoff: 0.46, peak: 0.26, opens: 0.42,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.2, sustain: 0.24, release: 0.16, level: 0.48
        });
        const cbZap = noise('cb_zap', 'Zap', { tone: 0.58, decay: 0.1, level: 0.42 });
        const cbHat = noise('cb_hat', 'Hat', { tone: 0.7, decay: 0.045, level: 0.32 });
        const cbDrive = node('cb_drive', 'drive', { gain: 0.28, tone: 0.58, mix: 0.4 });
        const cbBitcrush = node('cb_bitcrush', 'bitcrush', { bits: 8, rate: 0.5, mix: 0.42 });
        const cbDelay = node('cb_delay', 'delay', { feedback: 0.32, time: 0.2, mix: 0.22 });
        const cbFilter = node('cb_filter', 'filter', { mode: 'LP', cutoff: 0.52, res: 0.3, mix: 0.88 });
        const cbDelay2 = node('cb_delay2', 'delay', { feedback: 0.3, time: 0.18, mix: 0.2 });
        const cbReverb = node('cb_reverb', 'reverb', { length: 0.5, dark: 0.46, mix: 0.24 });
        const cbEnv = node('cb_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.24 });
        const cbLfo = node('cb_lfo', 'lfo', { rate: 2.6, depth: 0.035, shape: 'SINE' });
        const cbRand = node('cb_rand', 'random', { rate: 4, smooth: 0.3, depth: 0.16 });
        const cbPslide = node('cb_pslide', 'pitchslide', { time: 0.3, depth: 0.05 });

        list.push(cleanPatch({
            name: 'Clockwork Bazaar', bpm: 148, swing: 0.07, key,
            nodes: layout([
                [cbRoll, cbSteps, cbArp, cbKeys, cbEnv, cbLfo, cbRand, cbPslide],
                [cbBrk, cbPulse, cbBass, cbWave, cbSynth, cbZap, cbHat],
                [cbDrive, cbBitcrush, cbDelay, cbFilter, cbDelay2, cbReverb],
                [mixer(0, 0, [0.7, 0.26, 0.28, 0.52, 0.66, 0.42, 0.38], 0.8)]
            ]),
            wires: [
                W('cb_break', 'cb_drive'), M('cb_drive', 1),
                W('cb_zap', 'cb_bitcrush'), M('cb_bitcrush', 2),
                M('cb_hat', 3),
                W('cb_roll', 'cb_pulse'), W('cb_pulse', 'cb_delay'), M('cb_delay', 4),
                W('cb_steps', 'cb_bass'), W('cb_bass', 'cb_filter'), M('cb_filter', 5),
                W('cb_arp', 'cb_wave'), W('cb_wave', 'cb_delay2'), M('cb_delay2', 6),
                W('cb_keys', 'cb_synth'), W('cb_synth', 'cb_reverb'), M('cb_reverb', 7),
                MOD('cb_env', 'cb_filter', 'cutoff'),
                MOD('cb_lfo', 'cb_pulse', 'pitch'),
                MOD('cb_rand', 'cb_bitcrush', 'rate'),
                MOD('cb_pslide', 'cb_wave', 'pitch')
            ],
            sections: [
                { name: 'Bazaar', bars: 4, off: ['cb_break', 'cb_bass', 'cb_synth', 'cb_hat'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Stalls', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Haggle', bars: 4, off: ['cb_synth', 'cb_hat'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Crash', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Trick', bars: 4, off: ['cb_synth', 'cb_break', 'cb_hat'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Finale', bars: 4, off: ['cb_break', 'cb_hat', 'cb_zap'], pat: 'D', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 9 ------------------------------------------------------------ Dub Sirens
    {
        // C chromatic, 76 — slow dub: deep sub, offbeat skank, echoing
        // harmonica, a distant siren and a crushed wave bubble.
        const key = k9;
        const dsBassRoll = roll('ds_roll_bass', line(key, [
            [0, 3, 0, 0.94], [3, 1, 7, 0.76], [4, 2, 0, 0.86], [6, 1, 3, 0.8], [7, 1, 5, 0.78],
            [8, 3, 0, 0.94], [11, 1, 6, 0.78], [12, 2, 8, 0.84], [14, 1, 7, 0.8], [15, 1, 5, 0.78]
        ], -1));
        alt(dsBassRoll, 'B', { bars: 1, notes: line(key, [
            [0, 2, 0, 0.94], [2, 2, 0, 0.8], [4, 2, 5, 0.84], [6, 1, 6, 0.8], [7, 1, 7, 0.8],
            [8, 2, 0, 0.9], [10, 2, 3, 0.82], [12, 1, 5, 0.82], [13, 1, 6, 0.78], [14, 2, 7, 0.84]
        ], -1) });
        alt(dsBassRoll, 'C', { bars: 1, notes: line(key, [
            [0, 4, 0, 0.94], [4, 2, 3, 0.8], [6, 2, 0, 0.84], [8, 4, 0, 0.9], [12, 2, 10, 0.82], [14, 2, 7, 0.82]
        ], -1) });
        alt(dsBassRoll, 'D', { bars: 1, notes: line(key, [
            [0, 2, 0, 0.94], [2, 1, 2, 0.78], [3, 1, 3, 0.8], [4, 2, 4, 0.84], [6, 2, 5, 0.82],
            [8, 2, 0, 0.9], [10, 2, 10, 0.82], [12, 2, 8, 0.84], [14, 2, 7, 0.8]
        ], -1) });

        const dsChord = node('ds_chord', 'chord', { degree: 0, rhythm: 'OFFBEAT', gate: 0.45, level: 0.66 });
        const dsLead = roll('ds_roll_lead', twoBars(key, [
            [0, 3, 4, 0.84], [3, 1, 7, 0.76], [4, 2, 10, 0.82], [6, 2, 7, 0.78], [8, 3, 5, 0.8],
            [11, 1, 4, 0.76], [12, 2, 2, 0.78], [14, 2, 0, 0.8]
        ], [
            [0, 3, 7, 0.84], [3, 1, 8, 0.76], [4, 2, 10, 0.82], [6, 1, 10, 0.76], [7, 1, 7, 0.76],
            [8, 3, 5, 0.8], [11, 1, 4, 0.76], [12, 4, 0, 0.82]
        ]), 2);
        alt(dsLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 0, 0.82], [2, 1, 2, 0.76], [3, 1, 3, 0.78], [4, 2, 4, 0.82], [6, 2, 5, 0.78],
            [8, 2, 7, 0.82], [10, 1, 5, 0.76], [11, 1, 4, 0.76], [12, 2, 2, 0.8], [14, 2, 0, 0.82]
        ], [
            [0, 2, 7, 0.84], [2, 2, 5, 0.78], [4, 1, 4, 0.78], [5, 1, 2, 0.76], [6, 2, 0, 0.82],
            [8, 2, 5, 0.8], [10, 1, 4, 0.76], [11, 1, 2, 0.76], [12, 4, 0, 0.82]
        ]) });
        alt(dsLead, 'C', { bars: 1, notes: line(key, [
            [0, 6, 0, 0.8], [6, 2, 3, 0.78], [8, 6, 4, 0.82], [14, 2, 2, 0.76]
        ]) });

        const dsArp = arp('ds_arp', arpNotes(key, [0, 3, 7, 10, 12]), { mode: 'Up', rate: '1/16', octaves: 2, gate: 0.45 });
        alt(dsArp, 'B', { notes: arpNotes(key, [0, 4, 7, 11, 12]) });

        const dsBass = node('ds_bass', 'bass', { mode: '808', tone: 0.28, det: 0.04, glide: 0.24, cutoff: 0.46, level: 0.56 });
        const dsSynth = node('ds_synth', 'synth', {
            voice: 'POLY', wave: 'TRI', detune: 0.1, cutoff: 0.44, peak: 0.2, opens: 0.38,
            pitch: 0, glide: 0, attack: 0.008, decay: 0.14, sustain: 0.12, release: 0.12, level: 0.58
        });
        const dsWind = node('ds_wind', 'wind', { pucker: 0.46, gusts: 0.42, tone: 0.54, pitch: 0, attack: 0.14, release: 0.56, level: 0.42 });
        const dsHarmonica = node('ds_harmonica', 'harmonica', { cup: 0.56, reed: 0.42, level: 0.62 });
        const dsWave = wave('ds_wave', [7, 9, 11, 13, 14, 12, 10, 8, 6, 5, 6, 8, 10, 12, 13, 11], { table: 2, pitch: 0, level: 0.5 });
        const dsSiren = noise('ds_siren', 'Siren', { tone: 0.46, decay: 0.8, level: 0.32 });
        const dsCrackle = noise('ds_crackle', 'Crackle', { tone: 0.56, decay: 0.26, level: 0.28 });
        const dsKick = noise('ds_kick', 'Kick', { tone: 0.3, decay: 0.34, level: 0.72 });
        const dsDelay = node('ds_delay', 'delay', { feedback: 0.46, time: 0.42, mix: 0.3 });
        const dsReverb = node('ds_reverb', 'reverb', { length: 0.66, dark: 0.56, mix: 0.28 });
        const dsDelay2 = node('ds_delay2', 'delay', { feedback: 0.44, time: 0.34, mix: 0.28 });
        const dsBitcrush = node('ds_bitcrush', 'bitcrush', { bits: 8, rate: 0.55, mix: 0.32 });
        const dsLfo = node('ds_lfo', 'lfo', { rate: 0.5, depth: 0.12, shape: 'SINE' });
        const dsLfo2 = node('ds_lfo2', 'lfo', { rate: 0.2, depth: 0.14, shape: 'TRI' });
        const dsEnv = node('ds_env', 'envelope', { attack: 0.02, decay: 0.24, depth: 0.2 });
        const dsEnv2 = node('ds_env2', 'envelope', { attack: 0.04, decay: 0.3, depth: 0.2 });

        list.push(cleanPatch({
            name: 'Dub Sirens', bpm: 76, swing: 0.14, key,
            nodes: layout([
                [dsBassRoll, dsChord, dsLead, dsArp, dsLfo, dsLfo2, dsEnv, dsEnv2],
                [dsBass, dsSynth, dsWind, dsHarmonica, dsWave, dsSiren, dsCrackle, dsKick],
                [dsDelay, dsReverb, dsDelay2, dsBitcrush],
                [mixer(0, 0, [0.46, 0.56, 0.64, 0.34, 0.3, 0.62, 0.52], 0.84)]
            ]),
            wires: [
                W('ds_roll_bass', 'ds_bass'), M('ds_bass', 1),
                W('ds_chord', 'ds_synth'), W('ds_synth', 'ds_delay'), W('ds_delay', 'ds_reverb'), M('ds_reverb', 2),
                W('ds_roll_lead', 'ds_wind'), W('ds_wind', 'ds_harmonica'), W('ds_harmonica', 'ds_delay2'), M('ds_delay2', 3),
                M('ds_siren', 4), M('ds_crackle', 5), M('ds_kick', 6),
                W('ds_arp', 'ds_wave'), W('ds_wave', 'ds_bitcrush'), M('ds_bitcrush', 7),
                MOD('ds_lfo', 'ds_delay', 'feedback'),
                MOD('ds_lfo2', 'ds_bass', 'cutoff'),
                MOD('ds_env', 'ds_synth', 'cutoff'),
                MOD('ds_env2', 'ds_harmonica', 'cup')
            ],
            sections: [
                { name: 'Dub', bars: 4, off: ['ds_bass', 'ds_synth', 'ds_siren', 'ds_kick', 'ds_wave'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Skank', bars: 8, off: ['ds_siren', 'ds_crackle', 'ds_wave'], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Soak', bars: 4, off: ['ds_kick', 'ds_wave', 'ds_crackle'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Rise', bars: 8, off: ['ds_siren'], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Fade', bars: 4, off: ['ds_kick', 'ds_bass', 'ds_synth', 'ds_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 10 ----------------------------------------------------------- Pocket Galaxy
    {
        // A major, 118 — funky big-beat pocket symphony: bouncy growl bass,
        // TRI chord comp, bright arp and a joyful kazoo lead.
        const key = k10;
        const pgArp = arp('pg_arp', arpNotes(key, [0, 2, 4, 6, 8]), { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.48 });
        alt(pgArp, 'B', { notes: arpNotes(key, [0, 2, 4, 7, 9]) });
        alt(pgArp, 'C', { notes: arpNotes(key, [0, 4, 2, 5, 7]) });
        alt(pgArp, 'D', { notes: arpNotes(key, [0, 2, 5, 6, 9]) });

        const pgSteps = steps('pg_steps', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.76, 1], [4, 4, 0.84, 0], [6, 2, 0.8, 0], [8, 0, 0.94, 0],
            [10, 4, 0.84, 0], [11, 2, 0.78, 1], [12, 0, 0.84, 0], [14, 3, 0.82, 0], [15, 2, 0.78, 0]
        ], -1), { gate: 0.7 });
        alt(pgSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 1], [4, 0, 0.84, 0], [6, 2, 0.82, 0], [8, 0, 0.94, 0], [10, 4, 0.84, 0],
            [11, 2, 0.78, 1], [12, 0, 0.84, 0], [14, 1, 0.8, 0]
        ], -1) });
        alt(pgSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 4, 0.84, 1], [6, 0, 0.82, 0], [8, 0, 0.92, 0], [10, 2, 0.82, 0],
            [12, 4, 0.84, 1], [14, 3, 0.8, 0], [15, 2, 0.78, 0]
        ], -1) });
        alt(pgSteps, 'D', { steps: stepHits(key, [
            [0, 4, 0.88, 0], [2, 4, 0.76, 0], [4, 2, 0.8, 1], [6, 0, 0.86, 0], [8, 4, 0.88, 0],
            [10, 2, 0.82, 1], [12, 0, 0.84, 0], [13, 0, 0.76, 0], [14, 1, 0.8, 1], [15, 0, 0.78, 0]
        ], -1) });

        const pgRoll = roll('pg_roll', twoBars(key, [
            [0, 2, 4, 0.84], [2, 2, 7, 0.8], [4, 1, 6, 0.78], [5, 1, 4, 0.8], [6, 2, 2, 0.82],
            [8, 1, 4, 0.84], [9, 1, 5, 0.78], [10, 2, 4, 0.82], [12, 1, 2, 0.78], [13, 1, 1, 0.76], [14, 2, 0, 0.8]
        ], [
            [0, 2, 4, 0.84], [2, 2, 7, 0.8], [4, 1, 9, 0.84], [5, 1, 7, 0.78], [6, 2, 6, 0.8],
            [8, 1, 4, 0.8], [9, 1, 6, 0.82], [10, 2, 7, 0.86], [12, 2, 4, 0.82], [14, 2, 2, 0.8]
        ]), 2);
        alt(pgRoll, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 2, 0.82], [2, 1, 4, 0.8], [3, 1, 6, 0.82], [4, 2, 7, 0.86], [6, 2, 6, 0.8],
            [8, 2, 4, 0.82], [10, 1, 6, 0.8], [11, 1, 7, 0.82], [12, 2, 9, 0.86], [14, 2, 7, 0.82]
        ], [
            [0, 2, 4, 0.84], [2, 1, 2, 0.78], [3, 1, 4, 0.82], [4, 2, 6, 0.84], [6, 1, 7, 0.82],
            [7, 1, 9, 0.84], [8, 2, 7, 0.84], [10, 2, 6, 0.8], [12, 2, 4, 0.82], [14, 2, 2, 0.8]
        ]) });
        alt(pgRoll, 'C', { bars: 1, notes: line(key, [
            [0, 4, 4, 0.8], [4, 2, 2, 0.78], [6, 2, 4, 0.8], [8, 4, 7, 0.84], [12, 2, 6, 0.78], [14, 2, 4, 0.8]
        ]) });

        const pgKeys = node('pg_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.5, level: 0.58 });
        const pgBass = node('pg_bass', 'bass', { mode: 'Growl', tone: 0.52, det: 0.2, glide: 0.16, cutoff: 0.52, level: 0.66 });
        const pgSynth = node('pg_synth', 'synth', {
            voice: 'POLY', wave: 'TRI', detune: 0.12, cutoff: 0.48, peak: 0.22, opens: 0.42,
            pitch: 0, glide: 0, attack: 0.02, decay: 0.26, sustain: 0.32, release: 0.22, level: 0.48
        });
        const pgWave = wave('pg_wave', [8, 11, 14, 15, 13, 10, 7, 5, 4, 6, 9, 12, 13, 12, 10, 7], { table: 10, pitch: 6, level: 0.44 });
        const pgWind = node('pg_wind', 'wind', { pucker: 0.42, gusts: 0.42, tone: 0.56, pitch: 0, attack: 0.05, release: 0.3, level: 0.42 });
        const pgKazoo = node('pg_kazoo', 'kazoo', { buzz: 0.54, tone: 0.54, level: 0.56 });
        const pgKick = noise('pg_kick', 'Kick', { tone: 0.36, decay: 0.28, level: 0.76 });
        const pgSnare = noise('pg_snare', 'Snare', { tone: 0.55, decay: 0.18, level: 0.56 });
        const pgHat = noise('pg_hat', 'Hat', { tone: 0.7, decay: 0.05, level: 0.34 });
        const pgFilter = node('pg_filter', 'filter', { mode: 'LP', cutoff: 0.54, res: 0.26, mix: 0.88 });
        const pgDelay = node('pg_delay', 'delay', { feedback: 0.32, time: 0.24, mix: 0.22 });
        const pgBitcrush = node('pg_bitcrush', 'bitcrush', { bits: 8, rate: 0.56, mix: 0.3 });
        const pgDelay2 = node('pg_delay2', 'delay', { feedback: 0.3, time: 0.18, mix: 0.2 });
        const pgDrive = node('pg_drive', 'drive', { gain: 0.26, tone: 0.58, mix: 0.38 });
        const pgEnv = node('pg_env', 'envelope', { attack: 0.02, decay: 0.26, depth: 0.22 });
        const pgLfo = node('pg_lfo', 'lfo', { rate: 1.2, depth: 0.18, shape: 'TRI' });
        const pgHeart = node('pg_heart', 'heart', { rate: 1, depth: 0.16 });
        const pgPslide = node('pg_pslide', 'pitchslide', { time: 0.3, depth: 0.04 });

        list.push(cleanPatch({
            name: 'Pocket Galaxy', bpm: 118, swing: 0.1, key,
            nodes: layout([
                [pgArp, pgSteps, pgRoll, pgKeys, pgEnv, pgLfo, pgHeart, pgPslide],
                [pgBass, pgSynth, pgWave, pgWind, pgKazoo, pgKick, pgSnare, pgHat],
                [pgFilter, pgDelay, pgBitcrush, pgDelay2, pgDrive],
                [mixer(0, 0, [0.58, 0.38, 0.38, 0.5, 0.64, 0.44, 0.5], 0.78)]
            ]),
            wires: [
                W('pg_steps', 'pg_bass'), W('pg_bass', 'pg_filter'), M('pg_filter', 1),
                W('pg_keys', 'pg_synth'), W('pg_synth', 'pg_delay'), M('pg_delay', 2),
                W('pg_arp', 'pg_wave'), M('pg_wave', 3),
                W('pg_roll', 'pg_wind'), W('pg_wind', 'pg_kazoo'), W('pg_kazoo', 'pg_bitcrush'), W('pg_bitcrush', 'pg_delay2'), M('pg_delay2', 4),
                M('pg_kick', 5),
                W('pg_snare', 'pg_drive'), M('pg_drive', 6),
                M('pg_hat', 7),
                MOD('pg_env', 'pg_filter', 'cutoff'),
                MOD('pg_lfo', 'pg_synth', 'cutoff'),
                MOD('pg_heart', 'pg_wind', 'gusts'),
                MOD('pg_pslide', 'pg_wave', 'pitch')
            ],
            sections: [
                { name: 'Launch', bars: 4, off: ['pg_bass', 'pg_kick', 'pg_snare', 'pg_wind', 'pg_kazoo'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Orbit', bars: 8, off: ['pg_wind', 'pg_kazoo'], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Comet', bars: 4, off: ['pg_kick', 'pg_snare', 'pg_synth'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Nova', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Encore', bars: 4, off: ['pg_bass', 'pg_wind', 'pg_kazoo'], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Home', bars: 4, off: ['pg_bass', 'pg_kick', 'pg_snare', 'pg_hat', 'pg_wind', 'pg_kazoo'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 11 ----------------------------------------------------------- Vice Horizon
    {
        // F# minor, 100 — neon night-drive synthwave: four-on-the-floor kick,
        // gated snare, offbeat hats, FM bass breathing with a heartbeat, warm
        // poly chords, a pitch-sliding lead, a glassy arp and wind sighs.
        const key = k11;
        const vhSteps = steps('vh_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.72, 0], [4, 0, 0.86, 0], [6, 0, 0.72, 0], [8, 0, 0.92, 0],
            [10, 0, 0.74, 0], [11, 7, 0.82, 1], [12, 0, 0.86, 0], [14, 4, 0.8, 0], [15, 2, 0.76, 0]
        ], -1), { gate: 0.72 });
        alt(vhSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.9, 0], [4, 5, 0.78, 1], [6, 4, 0.76, 0], [8, 0, 0.88, 0], [12, 2, 0.8, 0], [14, 4, 0.78, 0]
        ], -1) });
        alt(vhSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 0, 0.72, 0], [4, 7, 0.86, 1], [6, 0, 0.76, 0], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [11, 5, 0.8, 0], [12, 4, 0.84, 1], [14, 2, 0.8, 0], [15, 0, 0.76, 0]
        ], -1) });

        const vhChordRoll = roll('vh_roll_chords', midiChordBars([
            [[0, 15, [54, 61, 66, 69], 0.78]],
            [[0, 15, [50, 57, 62, 66], 0.78]],
            [[0, 15, [57, 61, 64, 69], 0.78]],
            [[0, 15, [52, 59, 64, 68], 0.78]]
        ]), 4);
        alt(vhChordRoll, 'B', { bars: 4, notes: midiChordBars([
            [[0, 15, [54, 61, 66, 69], 0.78]],
            [[0, 15, [52, 59, 64, 68], 0.78]],
            [[0, 15, [50, 57, 62, 66], 0.78]],
            [[0, 15, [57, 61, 64, 69], 0.78]]
        ]) });

        const vhLead = roll('vh_roll_lead', twoBars(key, [
            [0, 3, 4, 0.84], [4, 2, 7, 0.8], [6, 2, 6, 0.76], [8, 4, 9, 0.86], [12, 2, 7, 0.8], [14, 2, 6, 0.78]
        ], [
            [0, 3, 5, 0.82], [4, 2, 2, 0.78], [6, 2, 5, 0.78], [8, 3, 4, 0.84], [11, 1, 2, 0.74], [12, 4, 7, 0.86]
        ]), 2);
        alt(vhLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 4, 7, 0.82], [4, 2, 9, 0.84], [8, 3, 6, 0.78], [12, 2, 4, 0.78], [14, 2, 2, 0.74]
        ], [
            [0, 4, 5, 0.8], [4, 2, 4, 0.78], [8, 4, 2, 0.8], [12, 2, 4, 0.76], [14, 2, 7, 0.82]
        ]) });
        alt(vhLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 2, 7, 0.86], [2, 2, 9, 0.8], [4, 2, 7, 0.8], [6, 2, 6, 0.78], [8, 3, 4, 0.84], [12, 2, 7, 0.82], [14, 2, 9, 0.86]
        ], [
            [0, 2, 9, 0.84], [2, 2, 7, 0.8], [4, 2, 6, 0.8], [6, 2, 4, 0.8], [8, 4, 5, 0.82], [12, 2, 4, 0.82], [14, 2, 2, 0.78]
        ]) });

        const vhArp = arp('vh_arp', arpNotes(key, [0, 2, 4, 7, 9]), { mode: 'Up-Down', rate: '1/8', octaves: 1, gate: 0.65 });
        alt(vhArp, 'B', { notes: arpNotes(key, [2, 4, 7, 9, 11]) });
        alt(vhArp, 'C', { notes: arpNotes(key, [0, 4, 2, 7, 9]) });

        const vhAir = roll('vh_roll_air', line(key, [[0, 15, 2, 0.78], [16, 15, 5, 0.76]], -1), 2);
        alt(vhAir, 'B', { bars: 2, notes: line(key, [[0, 15, 7, 0.78], [16, 15, 4, 0.76]], -1) });

        const vhKick = noise('vh_kick', 'Kick', { tone: 0.34, decay: 0.26, level: 0.78 },
            [1, 0, 0, 0, 0.82, 0, 0, 0, 1, 0, 0, 0, 0.82, 0, 0, 0.55]);
        const vhSnare = noise('vh_snare', 'Snare', { tone: 0.52, decay: 0.2, level: 0.56 },
            [0, 0, 0, 0, 0.92, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0, 0.4]);
        const vhHat = noise('vh_hat', 'Hat', { tone: 0.72, decay: 0.045, level: 0.32 },
            [0, 0, 0.9, 0, 0, 0, 0.85, 0.3, 0, 0, 0.9, 0, 0, 0, 0.85, 0.35]);
        const vhBass = node('vh_bass', 'bass', { mode: 'FM', tone: 0.48, det: 0.16, glide: 0.08, cutoff: 0.52, level: 0.68 });
        const vhChords = node('vh_chords', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.22, cutoff: 0.4, peak: 0.18, opens: 0.3,
            pitch: 0, glide: 0, attack: 0.06, decay: 0.5, sustain: 0.55, release: 0.45, level: 0.54
        });
        const vhLeadSynth = node('vh_lead', 'synth', {
            voice: 'MONO', wave: 'SAW', detune: 0.15, cutoff: 0.52, peak: 0.3, opens: 0.5,
            pitch: 0, glide: 0.08, attack: 0.012, decay: 0.24, sustain: 0.36, release: 0.22, level: 0.6
        });
        const vhWave = wave('vh_wave', [8, 12, 14, 15, 13, 10, 8, 6, 5, 6, 8, 10, 11, 10, 9, 7], { table: 6, pitch: 0, level: 0.56 });
        const vhWind = node('vh_wind', 'wind', { pucker: 0.4, gusts: 0.36, tone: 0.52, pitch: 0, attack: 0.22, release: 0.9, level: 0.44 });
        const vhFilter = node('vh_filter', 'filter', { mode: 'LP', cutoff: 0.52, res: 0.22, mix: 0.9 });
        const vhFilter2 = node('vh_filter2', 'filter', { mode: 'BP', cutoff: 0.48, res: 0.18, mix: 0.78 });
        const vhDelay = node('vh_delay', 'delay', { feedback: 0.34, time: 0.3, mix: 0.22 });
        const vhDelay2 = node('vh_delay2', 'delay', { feedback: 0.36, time: 0.26, mix: 0.2 });
        const vhReverb = node('vh_reverb', 'reverb', { length: 0.7, dark: 0.45, mix: 0.28 });
        const vhReverb2 = node('vh_reverb2', 'reverb', { length: 0.6, dark: 0.5, mix: 0.24 });
        const vhBitcrush = node('vh_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const vhHeart = node('vh_heart', 'heart', { rate: 1.1, depth: 0.16 });
        const vhPslide = node('vh_pslide', 'pitchslide', { time: 0.35, depth: 0.045 });
        const vhEnv = node('vh_env', 'envelope', { attack: 0.02, decay: 0.32, depth: 0.22 });
        const vhEnv2 = node('vh_env2', 'envelope', { attack: 0.3, decay: 1.2, depth: 0.25 });
        const vhLfo = node('vh_lfo', 'lfo', { rate: 0.22, depth: 0.2, shape: 'SINE' });
        const vhLfo2 = node('vh_lfo2', 'lfo', { rate: 0.35, depth: 0.14, shape: 'TRI' });
        const vhRand = node('vh_rand', 'random', { rate: 1.5, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Vice Horizon', bpm: 100, swing: 0.06, key,
            nodes: layout([
                [vhSteps, vhArp, vhChordRoll, vhLead, vhAir, vhHeart, vhPslide, vhEnv, vhEnv2, vhLfo, vhLfo2, vhRand],
                [vhKick, vhSnare, vhHat, vhBass, vhChords, vhLeadSynth, vhWave, vhWind],
                [vhFilter, vhFilter2, vhDelay, vhDelay2, vhReverb, vhReverb2, vhBitcrush],
                [mixer(0, 0, [0.8, 0.78, 0.72, 0.62, 0.58, 0.7, 0.68, 0.5], 0.86)]
            ]),
            wires: [
                M('vh_kick', 1), M('vh_snare', 2), M('vh_hat', 3),
                W('vh_steps_bass', 'vh_bass'), W('vh_bass', 'vh_filter'), M('vh_filter', 4),
                W('vh_roll_chords', 'vh_chords'), W('vh_chords', 'vh_reverb'), M('vh_reverb', 5),
                W('vh_roll_lead', 'vh_lead'), W('vh_lead', 'vh_delay'), W('vh_delay', 'vh_reverb2'), M('vh_reverb2', 6),
                W('vh_arp', 'vh_wave'), W('vh_wave', 'vh_bitcrush'), W('vh_bitcrush', 'vh_delay2'), M('vh_delay2', 7),
                W('vh_roll_air', 'vh_wind'), W('vh_wind', 'vh_filter2'), M('vh_filter2', 8),
                MOD('vh_heart', 'vh_filter', 'cutoff'),
                MOD('vh_pslide', 'vh_lead', 'pitch'),
                MOD('vh_env', 'vh_bass', 'cutoff'),
                MOD('vh_env2', 'vh_filter2', 'cutoff'),
                MOD('vh_lfo', 'vh_chords', 'cutoff'),
                MOD('vh_lfo2', 'vh_lead', 'cutoff'),
                MOD('vh_rand', 'vh_delay2', 'feedback')
            ],
            sections: [
                { name: 'Ignition', bars: 4, off: ['vh_kick', 'vh_snare', 'vh_hat', 'vh_bass', 'vh_lead'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Drive', bars: 8, off: ['vh_wind'], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Detour', bars: 4, off: ['vh_kick', 'vh_snare', 'vh_hat', 'vh_bass', 'vh_wave'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Pursuit', bars: 4, off: [], pat: 'C', fill: true, sweep: 'none' },
                { name: 'Afterglow', bars: 4, off: ['vh_kick', 'vh_snare', 'vh_hat', 'vh_bass', 'vh_wave'], pat: 'B', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 12 ----------------------------------------------------------- Neon Verdict
    {
        // G phrygian, 118 — tense cyber chase: broken kick, snappy snare,
        // acid bass pushed through butter, chip pulse lead, dark saw chords,
        // phrygian wave arp and a filtered wind drone.
        const key = k12;
        const nvSteps = steps('nv_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.74, 0], [3, 0, 0.78, 1], [4, 1, 0.84, 0], [6, 0, 0.76, 0], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [11, 2, 0.82, 1], [12, 0, 0.86, 0], [14, 6, 0.8, 0], [15, 0, 0.76, 0]
        ], -1), { gate: 0.7 });
        alt(nvSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.78, 1], [4, 1, 0.84, 0], [6, 0, 0.76, 0], [8, 0, 0.92, 0],
            [10, 4, 0.82, 0], [12, 2, 0.84, 1], [14, 0, 0.8, 0], [15, 0, 0.74, 0]
        ], -1) });
        alt(nvSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [4, 0, 0.84, 0], [6, 1, 0.8, 1], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [12, 4, 0.84, 0], [14, 2, 0.82, 0], [15, 0, 0.78, 0]
        ], -1) });

        const nvLead = roll('nv_roll_lead', twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 3, 0.78], [4, 3, 2, 0.8], [7, 1, 0, 0.74], [8, 2, 4, 0.84],
            [10, 1, 5, 0.78], [11, 1, 4, 0.76], [12, 4, 2, 0.82]
        ], [
            [0, 2, 1, 0.84], [2, 2, 2, 0.78], [4, 3, 4, 0.82], [8, 2, 6, 0.86],
            [10, 1, 5, 0.78], [11, 1, 4, 0.78], [12, 4, 0, 0.84]
        ]), 2);
        alt(nvLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 4, 2, 0.8], [4, 2, 1, 0.76], [6, 2, 0, 0.78], [8, 3, 4, 0.82], [12, 2, 2, 0.78], [14, 2, 0, 0.74]
        ], [
            [0, 4, 5, 0.8], [4, 2, 4, 0.76], [6, 2, 2, 0.78], [8, 4, 0, 0.82], [12, 2, 1, 0.76], [14, 2, 0, 0.78]
        ]) });
        alt(nvLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 4, 0.78], [4, 2, 5, 0.8], [6, 2, 4, 0.78], [8, 2, 7, 0.86],
            [10, 2, 5, 0.8], [12, 2, 4, 0.8], [14, 2, 2, 0.78]
        ], [
            [0, 2, 1, 0.86], [2, 2, 2, 0.8], [4, 2, 4, 0.82], [6, 2, 5, 0.8], [8, 2, 4, 0.82],
            [10, 2, 2, 0.78], [12, 4, 0, 0.84]
        ]) });
        alt(nvLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 4, 0, 0.8], [6, 2, 2, 0.76], [8, 4, 1, 0.8], [14, 2, 0, 0.74]
        ], [
            [0, 4, 2, 0.78], [6, 2, 4, 0.76], [8, 4, 0, 0.8]
        ]) });

        const nvChords = roll('nv_roll_chords', midiChordBars([
            [[0, 15, [55, 58, 62, 67], 0.76]],
            [[0, 15, [56, 60, 63, 68], 0.76]],
            [[0, 15, [51, 55, 58, 63], 0.76]],
            [[0, 15, [53, 56, 60, 65], 0.76]]
        ]), 4);
        alt(nvChords, 'B', { bars: 4, notes: midiChordBars([
            [[0, 15, [55, 58, 62, 67], 0.76]],
            [[0, 15, [53, 56, 60, 65], 0.76]],
            [[0, 15, [51, 55, 58, 63], 0.76]],
            [[0, 15, [56, 60, 63, 68], 0.76]]
        ]) });
        alt(nvChords, 'C', { bars: 4, notes: midiChordBars([
            [[0, 7, [55, 58, 62, 67], 0.78], [8, 7, [55, 58, 62, 67], 0.72]],
            [[0, 7, [56, 60, 63, 68], 0.78], [8, 7, [56, 60, 63, 68], 0.72]],
            [[0, 7, [51, 55, 58, 63], 0.78], [8, 7, [51, 55, 58, 63], 0.72]],
            [[0, 7, [53, 56, 60, 65], 0.78], [8, 7, [53, 56, 60, 65], 0.72]]
        ]) });

        const nvArp = arp('nv_arp', arpNotes(key, [0, 1, 2, 4, 6]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.48 });
        alt(nvArp, 'B', { notes: arpNotes(key, [0, 2, 4, 5, 7]) });
        alt(nvArp, 'C', { notes: arpNotes(key, [1, 2, 4, 6, 8]) });

        const nvAir = roll('nv_roll_air', line(key, [[0, 15, 0, 0.78], [16, 15, 1, 0.76]], -1), 2);
        alt(nvAir, 'B', { bars: 2, notes: line(key, [[0, 15, 5, 0.78], [16, 15, 4, 0.76]], -1) });

        const nvKick = noise('nv_kick', 'Kick', { tone: 0.34, decay: 0.26, level: 0.78 },
            [1, 0, 0, 0, 0, 0, 0.86, 0, 1, 0, 0.55, 0, 0, 0, 0.9, 0]);
        const nvSnare = noise('nv_snare', 'Snare', { tone: 0.52, decay: 0.2, level: 0.56 },
            [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0.5, 0.35]);
        const nvHat = noise('nv_hat', 'Hat', { tone: 0.72, decay: 0.042, level: 0.3 },
            [0.5, 0, 0.8, 0.3, 0.5, 0, 0.8, 0.3, 0.5, 0, 0.8, 0.3, 0.5, 0, 0.8, 0.35]);
        const nvBass = node('nv_bass', 'bass', { mode: 'Acid', tone: 0.55, det: 0.1, glide: 0.18, cutoff: 0.5, level: 0.66 });
        const nvPulse = node('nv_pulse', 'pulse', { width: 0.34, pitch: 0, level: 0.56 });
        const nvSynth = node('nv_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.24, cutoff: 0.42, peak: 0.2, opens: 0.32,
            pitch: 0, glide: 0, attack: 0.04, decay: 0.4, sustain: 0.5, release: 0.35, level: 0.48
        });
        const nvWave = wave('nv_wave', [14, 15, 13, 11, 9, 7, 5, 4, 3, 5, 7, 9, 11, 10, 8, 6], { table: 9, pitch: 12, level: 0.42 });
        const nvWind = node('nv_wind', 'wind', { pucker: 0.38, gusts: 0.34, tone: 0.46, pitch: 0, attack: 0.18, release: 0.7, level: 0.42 });
        const nvButter = node('nv_butter', 'butter', { fat: 0.5, mix: 0.5, level: 0.78 });
        const nvDelay = node('nv_delay', 'delay', { feedback: 0.32, time: 0.28, mix: 0.2 });
        const nvDelay2 = node('nv_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const nvReverb = node('nv_reverb', 'reverb', { length: 0.72, dark: 0.46, mix: 0.28 });
        const nvReverb2 = node('nv_reverb2', 'reverb', { length: 0.58, dark: 0.52, mix: 0.2 });
        const nvBitcrush = node('nv_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const nvFilter = node('nv_filter', 'filter', { mode: 'BP', cutoff: 0.46, res: 0.2, mix: 0.8 });
        const nvLfo = node('nv_lfo', 'lfo', { rate: 0.18, depth: 0.22, shape: 'SINE' });
        const nvLfo2 = node('nv_lfo2', 'lfo', { rate: 0.6, depth: 0.16, shape: 'TRI' });
        const nvEnv = node('nv_env', 'envelope', { attack: 0.02, decay: 0.3, depth: 0.24 });
        const nvEnv2 = node('nv_env2', 'envelope', { attack: 0.04, decay: 0.35, depth: 0.22 });
        const nvRand = node('nv_rand', 'random', { rate: 1.25, smooth: 0.6, depth: 0.14 });
        const nvRand2 = node('nv_rand2', 'random', { rate: 2, smooth: 0.5, depth: 0.1 });

        list.push(cleanPatch({
            name: 'Neon Verdict', bpm: 118, swing: 0.08, key,
            nodes: layout([
                [nvSteps, nvArp, nvLead, nvChords, nvAir, nvLfo, nvLfo2, nvEnv, nvEnv2, nvRand, nvRand2],
                [nvKick, nvSnare, nvHat, nvBass, nvPulse, nvSynth, nvWave, nvWind],
                [nvButter, nvDelay, nvDelay2, nvReverb, nvReverb2, nvBitcrush, nvFilter],
                [mixer(0, 0, [0.72, 0.68, 0.56, 0.66, 0.58, 0.6, 0.5, 0.42], 0.83)]
            ]),
            wires: [
                M('nv_kick', 1), M('nv_snare', 2), M('nv_hat', 3),
                W('nv_steps_bass', 'nv_bass'), W('nv_bass', 'nv_butter'), M('nv_butter', 4),
                W('nv_roll_lead', 'nv_pulse'), W('nv_pulse', 'nv_delay'), W('nv_delay', 'nv_reverb2'), M('nv_reverb2', 5),
                W('nv_roll_chords', 'nv_synth'), W('nv_synth', 'nv_reverb'), M('nv_reverb', 6),
                W('nv_arp', 'nv_wave'), W('nv_wave', 'nv_bitcrush'), W('nv_bitcrush', 'nv_delay2'), M('nv_delay2', 7),
                W('nv_roll_air', 'nv_wind'), W('nv_wind', 'nv_filter'), M('nv_filter', 8),
                MOD('nv_lfo', 'nv_synth', 'cutoff'),
                MOD('nv_lfo2', 'nv_pulse', 'width'),
                MOD('nv_env', 'nv_bass', 'cutoff'),
                MOD('nv_env2', 'nv_butter', 'fat'),
                MOD('nv_rand', 'nv_filter', 'cutoff'),
                MOD('nv_rand2', 'nv_delay2', 'feedback')
            ],
            sections: [
                { name: 'Sign', bars: 4, off: ['nv_kick', 'nv_snare', 'nv_hat', 'nv_bass', 'nv_pulse'], pat: 'A', fill: false, sweep: 'fade-in' },
                { name: 'Verdict', bars: 6, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Trial', bars: 4, off: ['nv_kick', 'nv_snare', 'nv_bass', 'nv_pulse'], pat: 'B', fill: false, sweep: 'lp-out' },
                { name: 'Chase', bars: 6, off: [], pat: 'C', fill: true, sweep: 'none' },
                { name: 'Break', bars: 4, off: ['nv_kick', 'nv_snare', 'nv_bass', 'nv_pulse', 'nv_wave'], pat: 'B', fill: false, sweep: 'lp-in' },
                { name: 'Close', bars: 4, off: ['nv_kick', 'nv_snare', 'nv_hat', 'nv_bass'], pat: 'D', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 13 ----------------------------------------------------------- Coastline Heat
    {
        // A dorian, 120 — breezy coastal house: four-on-the-floor kick, claps,
        // offbeat hats and shaker metal, funky square bass through filter and
        // drive, offbeat chord stabs, a kazoo hook riding wind, bright wave arp.
        const key = k13;
        const clSteps = steps('cl_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.72, 0], [3, 0, 0.8, 1], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.74, 0], [11, 2, 0.8, 1], [12, 0, 0.86, 0], [14, 6, 0.82, 0], [15, 4, 0.78, 0]
        ], -1), { gate: 0.66, accent: 0.55 });
        alt(clSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.76, 0], [4, 4, 0.84, 1], [6, 0, 0.76, 0], [8, 0, 0.92, 0],
            [10, 2, 0.8, 0], [11, 0, 0.78, 1], [12, 6, 0.84, 0], [14, 4, 0.82, 0], [15, 0, 0.78, 0]
        ], -1) });
        alt(clSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.8, 1], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 2, 0.8, 0], [12, 0, 0.86, 0], [14, 6, 0.84, 0]
        ], -1) });
        alt(clSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.9, 0], [4, 4, 0.8, 0], [6, 2, 0.76, 0], [8, 0, 0.88, 0], [12, 6, 0.82, 1], [14, 4, 0.78, 0]
        ], -1) });

        const clChord = node('cl_chord', 'chord', { degree: 0, rhythm: 'OFFBEAT', gate: 0.5, level: 0.68 });

        const clLead = roll('cl_roll_lead', twoBars(key, [
            [0, 2, 4, 0.82], [2, 2, 3, 0.78], [4, 3, 2, 0.8], [8, 2, 4, 0.84], [10, 1, 5, 0.8],
            [11, 1, 4, 0.78], [12, 4, 3, 0.82]
        ], [
            [0, 2, 1, 0.8], [2, 2, 2, 0.78], [4, 2, 3, 0.82], [6, 2, 4, 0.82], [8, 2, 6, 0.86],
            [10, 2, 5, 0.8], [12, 4, 0, 0.84]
        ]), 2);
        alt(clLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 3, 0, 0.8], [4, 2, 2, 0.78], [6, 2, 4, 0.8], [8, 3, 5, 0.84], [12, 2, 4, 0.8], [14, 2, 2, 0.78]
        ], [
            [0, 3, 3, 0.82], [4, 2, 2, 0.78], [6, 2, 1, 0.78], [8, 4, 0, 0.82], [12, 2, 2, 0.78], [14, 2, 4, 0.8]
        ]) });
        alt(clLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 6, 4, 0.8], [8, 3, 2, 0.78], [12, 4, 3, 0.8]
        ], [
            [0, 6, 1, 0.78], [8, 3, 0, 0.8], [12, 4, 4, 0.78]
        ]) });

        const clArp = arp('cl_arp', arpNotes(key, [0, 2, 4, 6, 7], -1), { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.42 });
        alt(clArp, 'B', { notes: arpNotes(key, [0, 2, 4, 6, 9], -1) });
        alt(clArp, 'C', { notes: arpNotes(key, [0, 3, 4, 7, 9], -1) });

        const clKick = noise('cl_kick', 'Kick', { tone: 0.36, decay: 0.26, level: 0.8 },
            [1, 0, 0, 0, 0.88, 0, 0, 0, 1, 0, 0, 0, 0.88, 0, 0, 0.55]);
        const clClap = noise('cl_clap', 'Clap', { tone: 0.58, decay: 0.24, level: 0.54 },
            [0, 0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0, 0]);
        const clHat = noise('cl_hat', 'Hat', { tone: 0.72, decay: 0.05, level: 0.34 },
            [0, 0, 0.95, 0, 0, 0, 0.8, 0, 0, 0, 0.95, 0, 0, 0, 0.8, 0.35]);
        const clMetal = noise('cl_metal', 'Metal', { tone: 0.58, decay: 0.06, level: 0.34 },
            [0.45, 0.2, 0.6, 0.2, 0.45, 0.2, 0.6, 0.25, 0.45, 0.2, 0.6, 0.2, 0.45, 0.2, 0.6, 0.3]);
        const clBass = node('cl_bass', 'bass', { mode: 'Square', tone: 0.42, det: 0.08, glide: 0.12, cutoff: 0.46, level: 0.7 });
        const clSynth = node('cl_synth', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.12, cutoff: 0.5, peak: 0.22, opens: 0.36,
            pitch: 0, glide: 0, attack: 0.008, decay: 0.18, sustain: 0.2, release: 0.14, level: 0.48
        });
        const clWind = node('cl_wind', 'wind', { pucker: 0.42, gusts: 0.38, tone: 0.55, pitch: 0, attack: 0.05, release: 0.3, level: 0.42 });
        const clKazoo = node('cl_kazoo', 'kazoo', { buzz: 0.52, tone: 0.56, level: 0.54 });
        const clWave = wave('cl_wave', [9, 12, 14, 15, 13, 10, 8, 6, 5, 6, 8, 10, 12, 11, 9, 7], { table: 7, pitch: 12, level: 0.42 });
        const clFilter = node('cl_filter', 'filter', { mode: 'LP', cutoff: 0.52, res: 0.24, mix: 0.88 });
        const clDrive = node('cl_drive', 'drive', { gain: 0.28, tone: 0.56, mix: 0.42 });
        const clReverb = node('cl_reverb', 'reverb', { length: 0.55, dark: 0.44, mix: 0.24 });
        const clDelay = node('cl_delay', 'delay', { feedback: 0.32, time: 0.26, mix: 0.22 });
        const clReverb2 = node('cl_reverb2', 'reverb', { length: 0.48, dark: 0.5, mix: 0.2 });
        const clBitcrush = node('cl_bitcrush', 'bitcrush', { bits: 9, rate: 0.58, mix: 0.22 });
        const clDelay2 = node('cl_delay2', 'delay', { feedback: 0.3, time: 0.22, mix: 0.18 });
        const clFilter2 = node('cl_filter2', 'filter', { mode: 'HP', cutoff: 0.32, res: 0.14, mix: 0.8 });
        const clEnv = node('cl_env', 'envelope', { attack: 0.015, decay: 0.24, depth: 0.22 });
        const clEnv2 = node('cl_env2', 'envelope', { attack: 0.02, decay: 0.2, depth: 0.2 });
        const clLfo = node('cl_lfo', 'lfo', { rate: 0.5, depth: 0.16, shape: 'SINE' });
        const clLfo2 = node('cl_lfo2', 'lfo', { rate: 0.25, depth: 0.18, shape: 'TRI' });
        const clRand = node('cl_rand', 'random', { rate: 1.5, smooth: 0.5, depth: 0.12 });
        const clRand2 = node('cl_rand2', 'random', { rate: 0.75, smooth: 0.6, depth: 0.1 });

        list.push(cleanPatch({
            name: 'Coastline Heat', bpm: 120, swing: 0.1, key,
            nodes: layout([
                [clSteps, clChord, clArp, clLead, clEnv, clEnv2, clLfo, clLfo2, clRand, clRand2],
                [clKick, clClap, clHat, clMetal, clBass, clSynth, clWind, clKazoo, clWave],
                [clFilter, clDrive, clReverb, clDelay, clReverb2, clBitcrush, clDelay2, clFilter2],
                [mixer(0, 0, [0.72, 0.62, 0.56, 0.68, 0.52, 0.55, 0.42, 0.48], 0.8)]
            ]),
            wires: [
                M('cl_kick', 1), M('cl_clap', 2), M('cl_hat', 3),
                W('cl_steps_bass', 'cl_bass'), W('cl_bass', 'cl_filter'), W('cl_filter', 'cl_drive'), M('cl_drive', 4),
                W('cl_chord', 'cl_synth'), W('cl_synth', 'cl_reverb'), M('cl_reverb', 5),
                W('cl_roll_lead', 'cl_wind'), W('cl_wind', 'cl_kazoo'), W('cl_kazoo', 'cl_delay'), W('cl_delay', 'cl_reverb2'), M('cl_reverb2', 6),
                W('cl_arp', 'cl_wave'), W('cl_wave', 'cl_bitcrush'), W('cl_bitcrush', 'cl_delay2'), M('cl_delay2', 7),
                W('cl_metal', 'cl_filter2'), M('cl_filter2', 8),
                MOD('cl_env', 'cl_filter', 'cutoff'),
                MOD('cl_env2', 'cl_drive', 'gain'),
                MOD('cl_lfo', 'cl_synth', 'cutoff'),
                MOD('cl_lfo2', 'cl_filter2', 'cutoff'),
                MOD('cl_rand', 'cl_delay2', 'feedback'),
                MOD('cl_rand2', 'cl_reverb', 'mix')
            ],
            sections: [
                { name: 'Sunrise', bars: 4, off: ['cl_bass', 'cl_synth', 'cl_wind', 'cl_kazoo'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Seafront', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Riptide', bars: 4, off: ['cl_kick', 'cl_clap', 'cl_hat', 'cl_wave'], pat: 'B', fill: false, sweep: 'lp-out' },
                { name: 'Heat', bars: 6, off: [], pat: 'C', fill: true, sweep: 'none' },
                { name: 'Mirage', bars: 4, off: ['cl_kick', 'cl_clap', 'cl_metal', 'cl_bass', 'cl_wave'], pat: 'C', fill: false, sweep: 'none' },
                { name: 'Sundown', bars: 4, off: ['cl_kick', 'cl_clap', 'cl_hat', 'cl_metal', 'cl_bass', 'cl_wave'], pat: 'B', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 14 ----------------------------------------------------------- Velvet Sirens
    {
        // G# minor, 96 — late-night trip-hop: lazy swung boom-bap drums, deep
        // sub bass, a choir pad breathing soft chords, a flute song carried on
        // wind, electric-piano keys and vinyl crackle.
        const key = k14;
        const vsBassRoll = roll('vs_roll_bass', twoBars(key, [
            [0, 3, 0, 0.92], [3, 1, 0, 0.72], [6, 2, 4, 0.8], [8, 3, 0, 0.88], [11, 2, 5, 0.78],
            [13, 1, 6, 0.76], [14, 2, 4, 0.78]
        ], [
            [0, 3, 0, 0.92], [3, 1, 0, 0.72], [6, 2, 4, 0.8], [8, 2, 0, 0.86], [10, 1, 3, 0.76],
            [11, 1, 4, 0.78], [12, 2, 5, 0.76], [14, 3, 4, 0.8]
        ], -2), 2);
        alt(vsBassRoll, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 0, 0.9], [2, 2, 4, 0.78], [4, 2, 0, 0.82], [6, 2, 5, 0.78], [8, 3, 0, 0.88],
            [11, 1, 3, 0.76], [12, 2, 4, 0.8], [14, 2, 0, 0.78]
        ], [
            [0, 2, 0, 0.9], [2, 1, 0, 0.72], [3, 2, 4, 0.78], [6, 1, 5, 0.76], [8, 2, 0, 0.86],
            [10, 2, 6, 0.78], [12, 2, 4, 0.8], [14, 2, 0, 0.78]
        ], -2) });
        alt(vsBassRoll, 'C', { bars: 2, notes: twoBars(key, [
            [0, 6, 0, 0.88], [8, 4, 4, 0.8], [14, 2, 5, 0.76]
        ], [
            [0, 6, 0, 0.88], [8, 4, 6, 0.8], [14, 2, 4, 0.78]
        ], -2) });

        const vsChordRoll = roll('vs_roll_chords', midiChordBars([
            [[0, 15, [56, 63, 66, 71], 0.78]],
            [[0, 15, [52, 59, 63, 68], 0.78]],
            [[0, 15, [47, 54, 59, 63], 0.78]],
            [[0, 15, [49, 56, 59, 64], 0.78]]
        ]), 4);
        alt(vsChordRoll, 'B', { bars: 4, notes: midiChordBars([
            [[0, 15, [56, 63, 66, 71], 0.78]],
            [[0, 15, [49, 56, 59, 64], 0.78]],
            [[0, 15, [52, 59, 63, 68], 0.78]],
            [[0, 15, [54, 58, 61, 66], 0.78]]
        ]) });

        const vsLead = roll('vs_roll_lead', tileBars(key, [
            [[0, 3, 4, 0.8], [4, 2, 2, 0.76], [6, 2, 4, 0.78], [8, 4, 6, 0.84], [12, 2, 4, 0.8], [14, 2, 2, 0.76]],
            [[0, 4, 1, 0.8], [4, 2, 2, 0.76], [6, 2, 4, 0.78], [8, 3, 5, 0.82], [11, 1, 4, 0.76], [12, 4, 2, 0.82]],
            [[0, 3, 6, 0.82], [4, 2, 4, 0.78], [6, 2, 6, 0.8], [8, 4, 7, 0.86], [12, 2, 6, 0.8], [14, 2, 4, 0.78]],
            [[0, 3, 5, 0.8], [4, 2, 4, 0.76], [6, 2, 2, 0.78], [8, 4, 4, 0.82], [12, 2, 2, 0.8], [14, 2, 0, 0.8]]
        ]), 4);
        alt(vsLead, 'B', { bars: 4, notes: tileBars(key, [
            [[0, 2, 2, 0.8], [2, 2, 4, 0.78], [4, 3, 6, 0.82], [8, 2, 4, 0.78], [10, 2, 2, 0.76], [12, 4, 4, 0.8]],
            [[0, 2, 0, 0.78], [2, 2, 2, 0.78], [4, 4, 4, 0.82], [8, 2, 6, 0.82], [10, 2, 7, 0.84], [12, 4, 4, 0.8]],
            [[0, 3, 7, 0.84], [4, 2, 6, 0.8], [6, 2, 7, 0.82], [8, 4, 6, 0.84], [12, 3, 4, 0.8], [15, 1, 2, 0.76]],
            [[0, 4, 4, 0.82], [4, 2, 2, 0.78], [6, 2, 0, 0.76], [8, 6, 2, 0.82]]
        ]) });
        alt(vsLead, 'C', { bars: 4, notes: tileBars(key, [
            [[0, 8, 4, 0.8], [8, 4, 2, 0.78], [12, 4, 0, 0.78]],
            [[0, 8, 6, 0.82], [8, 4, 4, 0.78], [12, 4, 2, 0.78]],
            [[0, 8, 5, 0.8], [8, 4, 4, 0.78], [12, 4, 6, 0.8]],
            [[0, 12, 2, 0.8]]
        ]) });

        const vsKeys = node('vs_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.5, level: 0.6 });
        const vsKick = noise('vs_kick', 'Kick', { tone: 0.32, decay: 0.32, level: 0.78 },
            [1, 0, 0, 0, 0, 0, 0.78, 0, 0, 0, 0.88, 0, 0, 0, 0.7, 0]);
        const vsSnare = noise('vs_snare', 'Snare', { tone: 0.5, decay: 0.17, level: 0.55 },
            [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.92, 0, 0, 0.35]);
        const vsHat = noise('vs_hat', 'Hat', { tone: 0.68, decay: 0.055, level: 0.38 },
            [0.65, 0, 0.5, 0, 0.8, 0, 0.5, 0.3, 0.65, 0, 0.5, 0, 0.8, 0, 0.5, 0.35]);
        const vsBass = node('vs_bass', 'bass', { mode: 'Sub', tone: 0.28, det: 0.04, glide: 0.18, cutoff: 0.42, level: 0.68 });
        const vsPad = node('vs_pad', 'pad', {
            mode: 'CHOIR', bright: 0.45, spread: 0.72, motion: 0.45, shimmer: 0.25, pitch: 0,
            attack: 0.8, release: 2.4, level: 0.58
        });
        const vsWind = node('vs_wind', 'wind', { pucker: 0.46, gusts: 0.4, tone: 0.54, pitch: 0, attack: 0.12, release: 0.5, level: 0.42 });
        const vsFlute = node('vs_flute', 'flute', { tone: 0.58, breath: 0.34, level: 0.54 });
        const vsSynth = node('vs_synth', 'synth', {
            voice: 'POLY', wave: 'TRI', detune: 0.14, cutoff: 0.42, peak: 0.18, opens: 0.3,
            pitch: 0, glide: 0, attack: 0.02, decay: 0.35, sustain: 0.38, release: 0.35, level: 0.46
        });
        const vsCrackle = noise('vs_crackle', 'Crackle', { tone: 0.6, decay: 0.09, level: 0.25 },
            [0.5, 0, 0, 0.2, 0, 0.4, 0, 0, 0.3, 0, 0, 0.5, 0, 0.25, 0, 0.35]);
        const vsFilter = node('vs_filter', 'filter', { mode: 'LP', cutoff: 0.46, res: 0.18, mix: 0.9 });
        const vsFilter2 = node('vs_filter2', 'filter', { mode: 'BP', cutoff: 0.6, res: 0.15, mix: 0.8 });
        const vsReverb = node('vs_reverb', 'reverb', { length: 0.8, dark: 0.5, mix: 0.34 });
        const vsReverb2 = node('vs_reverb2', 'reverb', { length: 0.7, dark: 0.48, mix: 0.28 });
        const vsDelay = node('vs_delay', 'delay', { feedback: 0.36, time: 0.34, mix: 0.24 });
        const vsDelay2 = node('vs_delay2', 'delay', { feedback: 0.28, time: 0.34, mix: 0.18 });
        const vsLfo = node('vs_lfo', 'lfo', { rate: 0.18, depth: 0.2, shape: 'SINE' });
        const vsLfo2 = node('vs_lfo2', 'lfo', { rate: 0.4, depth: 0.16, shape: 'TRI' });
        const vsEnv = node('vs_env', 'envelope', { attack: 0.02, decay: 0.26, depth: 0.2 });
        const vsEnv2 = node('vs_env2', 'envelope', { attack: 0.05, decay: 0.4, depth: 0.18 });
        const vsEnv3 = node('vs_env3', 'envelope', { attack: 0.3, decay: 1.2, depth: 0.2 });
        const vsRand = node('vs_rand', 'random', { rate: 0.75, smooth: 0.7, depth: 0.14 });
        const vsRand2 = node('vs_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.1 });

        list.push(cleanPatch({
            name: 'Velvet Sirens', bpm: 96, swing: 0.18, key,
            nodes: layout([
                [vsBassRoll, vsChordRoll, vsLead, vsKeys],
                [vsKick, vsSnare, vsHat, vsBass, vsPad, vsWind, vsFlute, vsSynth, vsCrackle],
                [vsFilter, vsFilter2, vsReverb, vsReverb2, vsDelay, vsDelay2],
                [vsLfo, vsLfo2, vsEnv, vsEnv2, vsEnv3, vsRand, vsRand2],
                [mixer(0, 0, [0.72, 0.54, 0.62, 0.62, 0.38, 0.44, 0.36, 0.34], 0.78)]
            ]),
            wires: [
                M('vs_kick', 1), M('vs_snare', 2), M('vs_hat', 3),
                W('vs_roll_bass', 'vs_bass'), W('vs_bass', 'vs_filter'), M('vs_filter', 4),
                W('vs_roll_chords', 'vs_pad'), W('vs_pad', 'vs_reverb'), M('vs_reverb', 5),
                W('vs_roll_lead', 'vs_wind'), W('vs_wind', 'vs_flute'), W('vs_flute', 'vs_delay'), W('vs_delay', 'vs_reverb2'), M('vs_reverb2', 6),
                W('vs_keys', 'vs_synth'), W('vs_synth', 'vs_delay2'), M('vs_delay2', 7),
                W('vs_crackle', 'vs_filter2'), M('vs_filter2', 8),
                MOD('vs_lfo', 'vs_pad', 'bright'),
                MOD('vs_lfo2', 'vs_synth', 'cutoff'),
                MOD('vs_env', 'vs_filter', 'cutoff'),
                MOD('vs_env2', 'vs_wind', 'pucker'),
                MOD('vs_env3', 'vs_flute', 'breath'),
                MOD('vs_rand', 'vs_pad', 'shimmer'),
                MOD('vs_rand2', 'vs_delay2', 'feedback')
            ],
            sections: [
                { name: 'Velvet', bars: 4, off: ['vs_kick', 'vs_snare', 'vs_hat', 'vs_bass', 'vs_synth'], pat: 'A', fill: false, sweep: 'fade-in' },
                { name: 'Sirens', bars: 6, off: ['vs_crackle'], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Hush', bars: 4, off: ['vs_kick', 'vs_snare', 'vs_hat', 'vs_bass', 'vs_synth'], pat: 'B', fill: false, sweep: 'lp-out' },
                { name: 'Sway', bars: 4, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Smoke', bars: 3, off: ['vs_kick', 'vs_snare', 'vs_bass', 'vs_synth'], pat: 'C', fill: false, sweep: 'lp-in' },
                { name: 'Fade', bars: 3, off: ['vs_kick', 'vs_snare', 'vs_hat', 'vs_bass', 'vs_crackle'], pat: 'B', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 15 ----------------------------------------------------------- Afterglow Heist
    {
        // C# harmonic minor, 126 — cinematic breakbeat heist: chopped break,
        // growling bass, noir harmonica riding wind, saw string chords, tense
        // wave arp, square keys stabs and a quiet reinforced kick/hat.
        const key = k15;
        const ahSteps = steps('ah_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.74, 0], [4, 0, 0.84, 0], [5, 0, 0.78, 1], [6, 6, 0.8, 0], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 4, 0.82, 1], [12, 0, 0.86, 0], [14, 5, 0.8, 0], [15, 6, 0.78, 0]
        ], -1), { gate: 0.68, accent: 0.55 });
        alt(ahSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.76, 0], [4, 6, 0.84, 1], [6, 0, 0.8, 0], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 4, 0.82, 0], [12, 0, 0.86, 1], [14, 2, 0.8, 0], [15, 0, 0.78, 0]
        ], -1) });
        alt(ahSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.8, 1], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 6, 0.82, 0], [12, 0, 0.86, 0], [14, 5, 0.82, 1], [15, 0, 0.78, 0]
        ], -1) });
        alt(ahSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 6, 0.8, 0], [4, 0, 0.86, 1], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [11, 6, 0.8, 0], [12, 4, 0.84, 1], [14, 2, 0.8, 0], [15, 0, 0.78, 0]
        ], -1) });

        const ahLead = roll('ah_roll_lead', twoBars(key, [
            [0, 3, 4, 0.84], [4, 1, 3, 0.76], [5, 1, 2, 0.76], [6, 2, 1, 0.78], [8, 3, 0, 0.86], [12, 2, 2, 0.8], [14, 2, 4, 0.82]
        ], [
            [0, 3, 4, 0.84], [4, 2, 6, 0.84], [6, 2, 7, 0.86], [8, 3, 4, 0.82], [11, 1, 3, 0.76], [12, 4, 2, 0.82]
        ]), 2);
        alt(ahLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 0, 0.84], [2, 2, 4, 0.8], [4, 2, 6, 0.84], [6, 2, 7, 0.86], [8, 2, 6, 0.82], [10, 2, 4, 0.8], [12, 4, 2, 0.82]
        ], [
            [0, 2, 0, 0.84], [2, 2, 2, 0.8], [4, 2, 4, 0.82], [6, 2, 7, 0.86], [8, 4, 6, 0.84], [12, 2, 4, 0.8], [14, 2, 6, 0.82]
        ]) });
        alt(ahLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 7, 0.84], [4, 2, 6, 0.8], [6, 2, 4, 0.78], [8, 4, 2, 0.8], [14, 2, 0, 0.78]
        ], [
            [0, 4, 4, 0.82], [4, 2, 2, 0.78], [6, 2, 0, 0.8], [8, 4, 1, 0.78], [12, 2, 0, 0.8], [14, 2, 2, 0.76]
        ]) });

        const ahChordRoll = roll('ah_roll_chords', midiChordBars([
            [[0, 15, [49, 56, 61, 64], 0.78]],
            [[0, 15, [45, 52, 57, 61], 0.78]],
            [[0, 15, [42, 49, 54, 57], 0.78]],
            [[0, 15, [52, 56, 59, 64], 0.78]]
        ]), 4);
        alt(ahChordRoll, 'B', { bars: 4, notes: midiChordBars([
            [[0, 15, [49, 56, 61, 64], 0.78]],
            [[0, 15, [42, 49, 54, 57], 0.78]],
            [[0, 15, [45, 52, 57, 61], 0.78]],
            [[0, 15, [52, 56, 59, 64], 0.78]]
        ]) });

        const ahArp = arp('ah_arp', arpNotes(key, [0, 2, 4, 6, 8]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.45 });
        alt(ahArp, 'B', { notes: arpNotes(key, [0, 2, 4, 7, 9]) });
        alt(ahArp, 'C', { notes: arpNotes(key, [0, 3, 4, 6]) });

        const ahKeys = node('ah_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.4, level: 0.62 });
        const ahBreakNode = brk('ah_break', [0, 2, 2, 5, 1, 2, 2, 6, 8, 2, 5, 2, 1, 2, 5, 6], { crunch: 0.3, speed: 1, pitch: 0, level: 0.72 });
        alt(ahBreakNode, 'B', { slices: [0, 6, 2, 5, 1, 2, 5, 2, 0, 2, 6, 2, 1, 9, 5, 7] });
        alt(ahBreakNode, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(ahBreakNode, 'D', { slices: [0, 6, 5, 2, 1, 2, 5, 2, 0, 2, 5, 6, 1, 2, 5, 7] });

        const ahKick = noise('ah_kick', 'Kick', { tone: 0.3, decay: 0.3, level: 0.64 },
            [1, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0.55, 0]);
        const ahHat = noise('ah_hat', 'Hat', { tone: 0.72, decay: 0.04, level: 0.4 },
            [0.45, 0, 0.75, 0.3, 0.45, 0, 0.8, 0.3, 0.45, 0, 0.75, 0.3, 0.45, 0, 0.8, 0.35]);
        const ahBass = node('ah_bass', 'bass', { mode: 'Growl', tone: 0.55, det: 0.24, glide: 0.14, cutoff: 0.5, level: 0.68 });
        const ahWind = node('ah_wind', 'wind', { pucker: 0.42, gusts: 0.38, tone: 0.52, pitch: 0, attack: 0.06, release: 0.4, level: 0.44 });
        const ahHarmonica = node('ah_harmonica', 'harmonica', { cup: 0.58, reed: 0.46, level: 0.62 });
        const ahSynth = node('ah_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.16, cutoff: 0.44, peak: 0.22, opens: 0.34,
            pitch: 0, glide: 0, attack: 0.05, decay: 0.45, sustain: 0.48, release: 0.4, level: 0.5
        });
        const ahWave = wave('ah_wave', [12, 15, 14, 12, 9, 6, 4, 3, 4, 6, 9, 11, 13, 14, 12, 10], { table: 11, pitch: 0, level: 0.5 });
        const ahSynth2 = node('ah_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.5, peak: 0.24, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.2, release: 0.14, level: 0.46
        });
        const ahFilter = node('ah_filter', 'filter', { mode: 'LP', cutoff: 0.78, res: 0.16, mix: 0.85 });
        const ahFilter2 = node('ah_filter2', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.26, mix: 0.9 });
        const ahDelay = node('ah_delay', 'delay', { feedback: 0.3, time: 0.28, mix: 0.2 });
        const ahDelay2 = node('ah_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const ahReverb = node('ah_reverb', 'reverb', { length: 0.66, dark: 0.5, mix: 0.26 });
        const ahReverb2 = node('ah_reverb2', 'reverb', { length: 0.72, dark: 0.46, mix: 0.26 });
        const ahReverb3 = node('ah_reverb3', 'reverb', { length: 0.5, dark: 0.5, mix: 0.2 });
        const ahBitcrush = node('ah_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const ahEnv = node('ah_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.22 });
        const ahEnv2 = node('ah_env2', 'envelope', { attack: 0.03, decay: 0.3, depth: 0.2 });
        const ahLfo = node('ah_lfo', 'lfo', { rate: 0.35, depth: 0.16, shape: 'SINE' });
        const ahLfo2 = node('ah_lfo2', 'lfo', { rate: 0.5, depth: 0.1, shape: 'TRI' });
        const ahRand = node('ah_rand', 'random', { rate: 2, smooth: 0.5, depth: 0.14 });
        const ahRand2 = node('ah_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Afterglow Heist', bpm: 126, swing: 0.08, key,
            nodes: layout([
                [ahSteps, ahArp, ahLead, ahChordRoll, ahKeys, ahEnv, ahEnv2, ahLfo, ahLfo2, ahRand, ahRand2],
                [ahBreakNode, ahKick, ahHat, ahBass, ahWind, ahHarmonica, ahSynth, ahWave, ahSynth2],
                [ahFilter, ahFilter2, ahBitcrush, ahDelay, ahDelay2, ahReverb, ahReverb2, ahReverb3],
                [mixer(0, 0, [0.66, 0.68, 0.62, 0.56, 0.46, 0.54, 0.54, 0.46], 0.79)]
            ]),
            wires: [
                W('ah_break', 'ah_filter'), M('ah_filter', 1),
                W('ah_steps_bass', 'ah_bass'), W('ah_bass', 'ah_filter2'), M('ah_filter2', 2),
                W('ah_roll_lead', 'ah_wind'), W('ah_wind', 'ah_harmonica'), W('ah_harmonica', 'ah_delay'), W('ah_delay', 'ah_reverb'), M('ah_reverb', 3),
                W('ah_roll_chords', 'ah_synth'), W('ah_synth', 'ah_reverb2'), M('ah_reverb2', 4),
                W('ah_arp', 'ah_wave'), W('ah_wave', 'ah_bitcrush'), W('ah_bitcrush', 'ah_delay2'), M('ah_delay2', 5),
                W('ah_keys', 'ah_synth2'), W('ah_synth2', 'ah_reverb3'), M('ah_reverb3', 6),
                M('ah_kick', 7), M('ah_hat', 8),
                MOD('ah_env', 'ah_filter2', 'cutoff'),
                MOD('ah_env2', 'ah_filter', 'cutoff'),
                MOD('ah_lfo', 'ah_synth', 'cutoff'),
                MOD('ah_lfo2', 'ah_delay2', 'feedback'),
                MOD('ah_rand', 'ah_harmonica', 'cup'),
                MOD('ah_rand2', 'ah_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Case', bars: 4, off: ['ah_break', 'ah_kick', 'ah_bass', 'ah_synth2', 'ah_hat'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Heist', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Alarm', bars: 4, off: ['ah_break', 'ah_kick', 'ah_bass', 'ah_synth2', 'ah_hat'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Chase', bars: 6, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Twist', bars: 4, off: ['ah_break', 'ah_kick', 'ah_hat', 'ah_bass', 'ah_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Fade', bars: 4, off: ['ah_break', 'ah_kick', 'ah_hat', 'ah_bass', 'ah_synth2', 'ah_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 16 ----------------------------------------------------------- Afterglow Heist (Extended)
    {
        // The long cut of Afterglow Heist: same C# harmonic minor heist at 126,
        // stretched to nine sections (~1:43). New pattern-D growl bass, break,
        // harmonica lead, chord lift and arp sit beside new wave-table timbres
        // for B/C/D and a driven saw-chord stack. Arc: Case -> Heist -> Alarm ->
        // Chase -> Twist -> Heist II -> Getaway -> Afterglow -> Fade.
        const key = k15;
        const ahxSteps = steps('ahx_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.74, 0], [4, 0, 0.84, 0], [5, 0, 0.78, 1], [6, 6, 0.8, 0], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 4, 0.82, 1], [12, 0, 0.86, 0], [14, 5, 0.8, 0], [15, 6, 0.78, 0]
        ], -1), { gate: 0.68, accent: 0.55 });
        alt(ahxSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.76, 0], [4, 6, 0.84, 1], [6, 0, 0.8, 0], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 4, 0.82, 0], [12, 0, 0.86, 1], [14, 2, 0.8, 0], [15, 0, 0.78, 0]
        ], -1) });
        alt(ahxSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.8, 1], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 6, 0.82, 0], [12, 0, 0.86, 0], [14, 5, 0.82, 1], [15, 0, 0.78, 0]
        ], -1) });
        alt(ahxSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 6, 0.8, 0], [4, 0, 0.86, 1], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [11, 6, 0.8, 0], [12, 4, 0.84, 1], [14, 2, 0.8, 0], [15, 0, 0.78, 0]
        ], -1) });

        const ahxLead = roll('ahx_roll_lead', twoBars(key, [
            [0, 3, 4, 0.84], [4, 1, 3, 0.76], [5, 1, 2, 0.76], [6, 2, 1, 0.78], [8, 3, 0, 0.86], [12, 2, 2, 0.8], [14, 2, 4, 0.82]
        ], [
            [0, 3, 4, 0.84], [4, 2, 6, 0.84], [6, 2, 7, 0.86], [8, 3, 4, 0.82], [11, 1, 3, 0.76], [12, 4, 2, 0.82]
        ]), 2);
        alt(ahxLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 0, 0.84], [2, 2, 4, 0.8], [4, 2, 6, 0.84], [6, 2, 7, 0.86], [8, 2, 6, 0.82], [10, 2, 4, 0.8], [12, 4, 2, 0.82]
        ], [
            [0, 2, 0, 0.84], [2, 2, 2, 0.8], [4, 2, 4, 0.82], [6, 2, 7, 0.86], [8, 4, 6, 0.84], [12, 2, 4, 0.8], [14, 2, 6, 0.82]
        ]) });
        alt(ahxLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 7, 0.84], [4, 2, 6, 0.8], [6, 2, 4, 0.78], [8, 4, 2, 0.8], [14, 2, 0, 0.78]
        ], [
            [0, 4, 4, 0.82], [4, 2, 2, 0.78], [6, 2, 0, 0.8], [8, 4, 1, 0.78], [12, 2, 0, 0.8], [14, 2, 2, 0.76]
        ]) });
        alt(ahxLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 2, 2, 0.84], [2, 2, 4, 0.82], [4, 2, 6, 0.86], [6, 2, 7, 0.88], [8, 3, 6, 0.84], [11, 1, 4, 0.78], [12, 2, 2, 0.8], [14, 2, 4, 0.82]
        ], [
            [0, 4, 7, 0.88], [4, 2, 6, 0.84], [6, 2, 4, 0.8], [8, 2, 2, 0.82], [10, 2, 0, 0.8], [12, 3, 0, 0.84]
        ]) });

        const ahxChordRoll = roll('ahx_roll_chords', midiChordBars([
            [[0, 15, [49, 56, 61, 64], 0.78]],
            [[0, 15, [45, 52, 57, 61], 0.78]],
            [[0, 15, [42, 49, 54, 57], 0.78]],
            [[0, 15, [52, 56, 59, 64], 0.78]]
        ]), 4);
        alt(ahxChordRoll, 'B', { bars: 4, notes: midiChordBars([
            [[0, 15, [49, 56, 61, 64], 0.78]],
            [[0, 15, [42, 49, 54, 57], 0.78]],
            [[0, 15, [45, 52, 57, 61], 0.78]],
            [[0, 15, [52, 56, 59, 64], 0.78]]
        ]) });
        alt(ahxChordRoll, 'C', { bars: 4, notes: midiChordBars([
            [[0, 15, [49, 56, 61, 64], 0.78]],
            [[0, 15, [44, 51, 56, 60], 0.78]],
            [[0, 15, [45, 52, 57, 61], 0.78]],
            [[0, 15, [44, 51, 56, 60], 0.78]]
        ]) });
        alt(ahxChordRoll, 'D', { bars: 4, notes: midiChordBars([
            [[0, 15, [45, 52, 57, 61], 0.8]],
            [[0, 15, [40, 47, 52, 56], 0.8]],
            [[0, 15, [42, 49, 54, 57], 0.8]],
            [[0, 15, [44, 51, 56, 60], 0.8]]
        ]) });

        const ahxArp = arp('ahx_arp', arpNotes(key, [0, 2, 4, 6, 8]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.45 });
        alt(ahxArp, 'B', { notes: arpNotes(key, [0, 2, 4, 7, 9]) });
        alt(ahxArp, 'C', { notes: arpNotes(key, [0, 3, 4, 6]) });
        alt(ahxArp, 'D', { notes: arpNotes(key, [0, 2, 5, 7, 9]) });

        const ahxKeys = node('ahx_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.4, level: 0.62 });
        const ahxBreak = brk('ahx_break', [0, 2, 2, 5, 1, 2, 2, 6, 8, 2, 5, 2, 1, 2, 5, 6], { crunch: 0.3, speed: 1, pitch: 0, level: 0.72 });
        alt(ahxBreak, 'B', { slices: [0, 6, 2, 5, 1, 2, 5, 2, 0, 2, 6, 2, 1, 9, 5, 7] });
        alt(ahxBreak, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(ahxBreak, 'D', { slices: [0, 6, 5, 2, 1, 2, 5, 2, 0, 2, 5, 6, 1, 2, 5, 7] });

        const ahxKick = noise('ahx_kick', 'Kick', { tone: 0.3, decay: 0.3, level: 0.64 },
            [1, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0.55, 0]);
        const ahxHat = noise('ahx_hat', 'Hat', { tone: 0.72, decay: 0.04, level: 0.46 },
            [0.45, 0, 0.75, 0.3, 0.45, 0, 0.8, 0.3, 0.45, 0, 0.75, 0.3, 0.45, 0, 0.8, 0.35]);
        const ahxBass = node('ahx_bass', 'bass', { mode: 'Growl', tone: 0.55, det: 0.24, glide: 0.14, cutoff: 0.52, level: 0.68 });
        const ahxWind = node('ahx_wind', 'wind', { pucker: 0.42, gusts: 0.38, tone: 0.52, pitch: 0, attack: 0.06, release: 0.4, level: 0.44 });
        const ahxHarmonica = node('ahx_harmonica', 'harmonica', { cup: 0.58, reed: 0.46, level: 0.64 });
        const ahxSynth = node('ahx_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.16, cutoff: 0.46, peak: 0.22, opens: 0.34,
            pitch: 0, glide: 0, attack: 0.05, decay: 0.45, sustain: 0.48, release: 0.4, level: 0.5
        });
        const ahxWave = wave('ahx_wave', [12, 15, 14, 12, 9, 6, 4, 3, 4, 6, 9, 11, 13, 14, 12, 10], { table: 11, pitch: 0, level: 0.56 });
        alt(ahxWave, 'B', { table: tableOf([15, 4, 12, 6, 3, 4, 9, 3, 2, 3, 6, 2, 2, 4, 4, 3]) });
        alt(ahxWave, 'C', { table: tableOf([13, 15, 4, 6, 10, 8, 2, 3, 5, 2, 2, 2, 3, 1, 2, 2]) });
        alt(ahxWave, 'D', { table: tableOf([14, 12, 11, 13, 6, 9, 12, 10, 7, 4, 8, 10, 4, 6, 7, 9]) });
        const ahxSynth2 = node('ahx_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.52, peak: 0.24, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.2, release: 0.14, level: 0.46
        });
        const ahxFilter = node('ahx_filter', 'filter', { mode: 'LP', cutoff: 0.78, res: 0.16, mix: 0.85 });
        const ahxFilter2 = node('ahx_filter2', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.26, mix: 0.9 });
        const ahxDrive = node('ahx_drive', 'drive', { gain: 0.34, tone: 0.62, mix: 0.4 });
        const ahxDelay = node('ahx_delay', 'delay', { feedback: 0.3, time: 0.28, mix: 0.2 });
        const ahxDelay2 = node('ahx_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const ahxReverb = node('ahx_reverb', 'reverb', { length: 0.66, dark: 0.5, mix: 0.26 });
        const ahxReverb2 = node('ahx_reverb2', 'reverb', { length: 0.72, dark: 0.46, mix: 0.26 });
        const ahxReverb3 = node('ahx_reverb3', 'reverb', { length: 0.5, dark: 0.5, mix: 0.2 });
        const ahxBitcrush = node('ahx_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const ahxEnv = node('ahx_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.22 });
        const ahxEnv2 = node('ahx_env2', 'envelope', { attack: 0.03, decay: 0.3, depth: 0.2 });
        const ahxLfo = node('ahx_lfo', 'lfo', { rate: 0.35, depth: 0.16, shape: 'SINE' });
        const ahxLfo2 = node('ahx_lfo2', 'lfo', { rate: 0.5, depth: 0.1, shape: 'TRI' });
        const ahxRand = node('ahx_rand', 'random', { rate: 2, smooth: 0.5, depth: 0.14 });
        const ahxRand2 = node('ahx_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Afterglow Heist (Extended)', bpm: 126, swing: 0.08, key,
            nodes: layout([
                [ahxSteps, ahxArp, ahxLead, ahxChordRoll, ahxKeys, ahxEnv, ahxEnv2, ahxLfo, ahxLfo2, ahxRand, ahxRand2],
                [ahxBreak, ahxKick, ahxHat, ahxBass, ahxWind, ahxHarmonica, ahxSynth, ahxWave, ahxSynth2],
                [ahxFilter, ahxFilter2, ahxBitcrush, ahxDrive, ahxDelay, ahxDelay2, ahxReverb, ahxReverb2, ahxReverb3],
                [mixer(0, 0, [0.64, 0.66, 0.62, 0.58, 0.5, 0.52, 0.52, 0.5], 0.8)]
            ]),
            wires: [
                W('ahx_break', 'ahx_filter'), M('ahx_filter', 1),
                W('ahx_steps_bass', 'ahx_bass'), W('ahx_bass', 'ahx_filter2'), M('ahx_filter2', 2),
                W('ahx_roll_lead', 'ahx_wind'), W('ahx_wind', 'ahx_harmonica'), W('ahx_harmonica', 'ahx_delay'), W('ahx_delay', 'ahx_reverb'), M('ahx_reverb', 3),
                W('ahx_roll_chords', 'ahx_synth'), W('ahx_synth', 'ahx_drive'), W('ahx_drive', 'ahx_reverb2'), M('ahx_reverb2', 4),
                W('ahx_arp', 'ahx_wave'), W('ahx_wave', 'ahx_bitcrush'), W('ahx_bitcrush', 'ahx_delay2'), M('ahx_delay2', 5),
                W('ahx_keys', 'ahx_synth2'), W('ahx_synth2', 'ahx_reverb3'), M('ahx_reverb3', 6),
                M('ahx_kick', 7), M('ahx_hat', 8),
                MOD('ahx_env', 'ahx_filter2', 'cutoff'),
                MOD('ahx_env2', 'ahx_filter', 'cutoff'),
                MOD('ahx_lfo', 'ahx_synth', 'cutoff'),
                MOD('ahx_lfo2', 'ahx_delay2', 'feedback'),
                MOD('ahx_rand', 'ahx_harmonica', 'cup'),
                MOD('ahx_rand2', 'ahx_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Case', bars: 4, off: ['ahx_break', 'ahx_kick', 'ahx_bass', 'ahx_synth2', 'ahx_hat'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Heist', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Alarm', bars: 4, off: ['ahx_break', 'ahx_kick', 'ahx_bass', 'ahx_synth2', 'ahx_hat'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Chase', bars: 8, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Twist', bars: 8, off: ['ahx_break', 'ahx_kick', 'ahx_hat', 'ahx_bass', 'ahx_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Heist II', bars: 8, off: [], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Getaway', bars: 4, off: [], pat: 'C', fill: true, sweep: 'none' },
                { name: 'Glow', bars: 6, off: ['ahx_break', 'ahx_kick', 'ahx_hat', 'ahx_bass'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Fade', bars: 4, off: ['ahx_break', 'ahx_kick', 'ahx_hat', 'ahx_bass', 'ahx_synth2'], pat: 'A', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    return list;
})();
