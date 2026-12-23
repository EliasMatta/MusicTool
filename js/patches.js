// js/patches.js - 7 starter songs: Afterglow Heist, its long cut, and five
// sibling heist cuts. Every song is arranged as a small band: a few clear
// roles (drums, bass, harmony, lead), parts resting in intros, breaks and
// outros, and calm gain staging all the way to the mixer.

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
    const kAh = { root: 1, scale: 'harmonic' };   // C# harmonic minor — Afterglow Heist
    const kMg = { root: 7, scale: 'harmonic' };   // G harmonic minor  — Midnight Getaway
    const kVr = { root: 4, scale: 'harmonic' };   // E harmonic minor  — Vault Runner
    const kNa = { root: 11, scale: 'harmonic' };  // B harmonic minor  — Neon Alibi
    const kLt = { root: 2, scale: 'harmonic' };   // D harmonic minor  — Last Train Caper
    const kBs = { root: 9, scale: 'harmonic' };   // A harmonic minor  — Blackout Score

    const list = [];

    // 1 ------------------------------------------------------------ Afterglow Heist
    {
        // C# harmonic minor, 126 — cinematic breakbeat heist: chopped break,
        // growling bass, noir harmonica riding wind, saw string chords, tense
        // wave arp, square keys stabs and a quiet reinforced kick/hat.
        const key = kAh;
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

    // 2 ------------------------------------------------------------ Afterglow Heist (Extended)
    {
        // The long cut of Afterglow Heist: same C# harmonic minor heist at 126,
        // stretched to nine sections (~1:43). New pattern-D growl bass, break,
        // harmonica lead, chord lift and arp sit beside new wave-table timbres
        // for B/C/D and a driven saw-chord stack. Arc: Case -> Heist -> Alarm ->
        // Chase -> Twist -> Heist II -> Getaway -> Afterglow -> Fade.
        const key = kAh;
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

    // 3 ------------------------------------------------------------ Midnight Getaway
    {
        // G harmonic minor, 122 — night-drive heist with a four-on-the-floor
        // pulse of its own: chopped break and snappy snare, growling bass,
        // Wind -> Harmonica hook, saw string chords, glassy wave arp and
        // square keys. Arc: Hush -> Run -> Watch -> Chase -> Drift -> Finale -> Escape.
        const key = kMg;
        const mgSteps = steps('mg_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.74, 0], [4, 0, 0.84, 0], [6, 4, 0.82, 1], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 6, 0.8, 1], [12, 0, 0.86, 0], [14, 2, 0.8, 0], [15, 3, 0.78, 0]
        ], -1), { gate: 0.66, accent: 0.55 });
        alt(mgSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.78, 1], [4, 2, 0.84, 0], [6, 0, 0.8, 0], [8, 0, 0.92, 0],
            [10, 5, 0.82, 0], [12, 4, 0.84, 1], [14, 0, 0.8, 0], [15, 6, 0.78, 0]
        ], -1) });
        alt(mgSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [4, 0, 0.84, 0], [6, 4, 0.8, 0], [8, 0, 0.92, 0],
            [12, 0, 0.86, 0], [14, 5, 0.8, 1]
        ], -1) });
        alt(mgSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 6, 0.8, 0], [4, 2, 0.84, 1], [6, 0, 0.82, 0], [8, 0, 0.92, 0],
            [10, 4, 0.82, 0], [11, 0, 0.8, 0], [12, 6, 0.84, 1], [14, 2, 0.8, 0], [15, 0, 0.78, 0]
        ], -1) });

        const mgLead = roll('mg_roll_lead', twoBars(key, [
            [0, 3, 0, 0.84], [3, 1, 1, 0.76], [4, 2, 2, 0.8], [6, 2, 3, 0.8], [8, 3, 4, 0.86], [11, 1, 5, 0.8], [12, 2, 4, 0.82], [14, 2, 2, 0.8]
        ], [
            [0, 2, 3, 0.82], [2, 1, 4, 0.8], [3, 1, 5, 0.82], [4, 2, 6, 0.84], [6, 2, 5, 0.8], [8, 3, 4, 0.84], [11, 1, 2, 0.78], [12, 4, 0, 0.86]
        ]), 2);
        alt(mgLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 5, 0.84], [4, 2, 7, 0.88], [6, 1, 6, 0.82], [7, 1, 5, 0.8], [8, 2, 4, 0.82], [10, 2, 2, 0.8], [12, 2, 3, 0.82], [14, 2, 4, 0.84]
        ], [
            [0, 2, 5, 0.84], [2, 1, 4, 0.8], [3, 1, 3, 0.8], [4, 2, 4, 0.82], [6, 2, 6, 0.84], [8, 2, 4, 0.82], [10, 2, 2, 0.8], [12, 4, 0, 0.84]
        ]) });
        alt(mgLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 4, 0.82], [6, 2, 2, 0.78], [8, 4, 0, 0.8], [14, 2, 1, 0.76]
        ], [
            [0, 4, 2, 0.82], [4, 2, 3, 0.8], [6, 2, 4, 0.8], [8, 4, 2, 0.82], [12, 2, 0, 0.78], [14, 2, 1, 0.78]
        ]) });
        alt(mgLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 5, 0.84], [4, 2, 7, 0.88], [6, 1, 6, 0.82], [7, 1, 5, 0.8], [8, 2, 4, 0.82], [10, 2, 5, 0.84], [12, 2, 7, 0.86], [14, 2, 6, 0.84]
        ], [
            [0, 4, 4, 0.86], [4, 2, 2, 0.82], [6, 2, 4, 0.82], [8, 4, 2, 0.84], [12, 2, 0, 0.82], [14, 2, 2, 0.8]
        ]) });

        const mgChordRoll = roll('mg_roll_chords', chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1), 4);
        alt(mgChordRoll, 'B', { bars: 4, notes: chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1) });
        alt(mgChordRoll, 'C', { bars: 4, notes: chordBars(key, [
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1) });
        alt(mgChordRoll, 'D', { bars: 4, notes: chordBars(key, [
            [[0, 10, [5, 7, 9], 0.8], [12, 3, [5, 7, 9], 0.72]],
            [[0, 10, [0, 2, 4], 0.8], [12, 3, [0, 2, 4], 0.72]],
            [[0, 10, [3, 5, 7], 0.8], [12, 3, [3, 5, 7], 0.72]],
            [[0, 10, [4, 6, 8], 0.8], [12, 3, [4, 6, 8], 0.72]]
        ], -1) });

        const mgArp = arp('mg_arp', arpNotes(key, [0, 2, 4, 5, 7]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.45 });
        alt(mgArp, 'B', { notes: arpNotes(key, [0, 1, 4, 5, 7]) });
        alt(mgArp, 'C', { notes: arpNotes(key, [0, 3, 4, 7]) });
        alt(mgArp, 'D', { notes: arpNotes(key, [0, 2, 3, 4, 7]) });

        const mgKeys = node('mg_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.4, level: 0.62 });
        const mgBreakNode = brk('mg_break', [0, 2, 3, 5, 1, 2, 6, 2, 8, 2, 3, 5, 1, 4, 5, 7], { crunch: 0.28, speed: 1, pitch: 0, level: 0.72 });
        alt(mgBreakNode, 'B', { slices: [0, 6, 3, 5, 1, 2, 5, 2, 0, 2, 6, 2, 1, 9, 5, 7] });
        alt(mgBreakNode, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(mgBreakNode, 'D', { slices: [0, 6, 5, 2, 1, 2, 5, 2, 0, 2, 5, 6, 1, 2, 5, 7] });

        const mgKick = noise('mg_kick', 'Kick', { tone: 0.3, decay: 0.31, level: 0.62 },
            [1, 0, 0, 0, 0, 0, 0.5, 0, 0.9, 0, 0, 0, 0, 0, 0.55, 0]);
        const mgSnare = noise('mg_snare', 'Snare', { tone: 0.55, decay: 0.18, level: 0.85 },
            [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.3]);
        const mgBass = node('mg_bass', 'bass', { mode: 'Growl', tone: 0.54, det: 0.24, glide: 0.14, cutoff: 0.5, level: 0.68 });
        const mgWind = node('mg_wind', 'wind', { pucker: 0.42, gusts: 0.36, tone: 0.52, pitch: 0, attack: 0.06, release: 0.4, level: 0.44 });
        const mgHarmonica = node('mg_harmonica', 'harmonica', { cup: 0.58, reed: 0.46, level: 0.64 });
        const mgSynth = node('mg_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.16, cutoff: 0.44, peak: 0.22, opens: 0.34,
            pitch: 0, glide: 0, attack: 0.05, decay: 0.45, sustain: 0.48, release: 0.4, level: 0.5
        });
        const mgWave = wave('mg_wave', [11, 14, 15, 13, 10, 7, 4, 2, 3, 5, 8, 10, 12, 13, 14, 12], { table: 11, pitch: 0, level: 0.5 });
        alt(mgWave, 'B', { table: tableOf([14, 5, 11, 7, 4, 3, 8, 2, 2, 4, 5, 2, 3, 5, 5, 4]) });
        alt(mgWave, 'C', { table: tableOf([12, 15, 5, 7, 9, 6, 3, 2, 4, 2, 3, 3, 4, 2, 3, 3]) });
        alt(mgWave, 'D', { table: tableOf([15, 11, 12, 14, 7, 10, 11, 9, 6, 5, 7, 9, 5, 7, 8, 10]) });
        const mgSynth2 = node('mg_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.5, peak: 0.24, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.2, release: 0.14, level: 0.46
        });
        const mgFilter = node('mg_filter', 'filter', { mode: 'LP', cutoff: 0.78, res: 0.16, mix: 0.85 });
        const mgFilter2 = node('mg_filter2', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.25, mix: 0.9 });
        const mgDelay = node('mg_delay', 'delay', { feedback: 0.3, time: 0.28, mix: 0.2 });
        const mgDelay2 = node('mg_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const mgReverb = node('mg_reverb', 'reverb', { length: 0.66, dark: 0.5, mix: 0.26 });
        const mgReverb2 = node('mg_reverb2', 'reverb', { length: 0.72, dark: 0.46, mix: 0.26 });
        const mgReverb3 = node('mg_reverb3', 'reverb', { length: 0.5, dark: 0.5, mix: 0.2 });
        const mgBitcrush = node('mg_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const mgEnv = node('mg_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.22 });
        const mgEnv2 = node('mg_env2', 'envelope', { attack: 0.03, decay: 0.3, depth: 0.2 });
        const mgLfo = node('mg_lfo', 'lfo', { rate: 0.35, depth: 0.16, shape: 'SINE' });
        const mgLfo2 = node('mg_lfo2', 'lfo', { rate: 0.5, depth: 0.1, shape: 'TRI' });
        const mgRand = node('mg_rand', 'random', { rate: 2, smooth: 0.5, depth: 0.14 });
        const mgRand2 = node('mg_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Midnight Getaway', bpm: 122, swing: 0.06, key,
            nodes: layout([
                [mgSteps, mgArp, mgLead, mgChordRoll, mgKeys, mgEnv, mgEnv2, mgLfo, mgLfo2, mgRand, mgRand2],
                [mgBreakNode, mgKick, mgSnare, mgBass, mgWind, mgHarmonica, mgSynth, mgWave, mgSynth2],
                [mgFilter, mgFilter2, mgBitcrush, mgDelay, mgDelay2, mgReverb, mgReverb2, mgReverb3],
                [mixer(0, 0, [0.64, 0.68, 0.56, 0.56, 0.46, 0.52, 0.52, 0.8], 0.79)]
            ]),
            wires: [
                W('mg_break', 'mg_filter'), M('mg_filter', 1),
                W('mg_steps_bass', 'mg_bass'), W('mg_bass', 'mg_filter2'), M('mg_filter2', 2),
                W('mg_roll_lead', 'mg_wind'), W('mg_wind', 'mg_harmonica'), W('mg_harmonica', 'mg_delay'), W('mg_delay', 'mg_reverb'), M('mg_reverb', 3),
                W('mg_roll_chords', 'mg_synth'), W('mg_synth', 'mg_reverb2'), M('mg_reverb2', 4),
                W('mg_arp', 'mg_wave'), W('mg_wave', 'mg_bitcrush'), W('mg_bitcrush', 'mg_delay2'), M('mg_delay2', 5),
                W('mg_keys', 'mg_synth2'), W('mg_synth2', 'mg_reverb3'), M('mg_reverb3', 6),
                M('mg_kick', 7), M('mg_snare', 8),
                MOD('mg_env', 'mg_filter2', 'cutoff'),
                MOD('mg_env2', 'mg_filter', 'cutoff'),
                MOD('mg_lfo', 'mg_synth', 'cutoff'),
                MOD('mg_lfo2', 'mg_delay2', 'feedback'),
                MOD('mg_rand', 'mg_harmonica', 'cup'),
                MOD('mg_rand2', 'mg_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Hush', bars: 4, off: ['mg_break', 'mg_kick', 'mg_snare', 'mg_bass', 'mg_synth2'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Run', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Watch', bars: 4, off: ['mg_break', 'mg_kick', 'mg_snare', 'mg_bass', 'mg_synth2'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Chase', bars: 8, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Drift', bars: 4, off: ['mg_break', 'mg_kick', 'mg_snare', 'mg_bass', 'mg_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Finale', bars: 4, off: [], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Escape', bars: 4, off: ['mg_break', 'mg_kick', 'mg_snare', 'mg_bass', 'mg_synth2', 'mg_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 4 ------------------------------------------------------------ Vault Runner
    {
        // E harmonic minor, 132 — taut vault break: chopped break with kick and
        // clap, acid 303 bass, Wind -> Flute lead, driven saw chords, a bright
        // wave arp and square keys. Arc: Casing -> Vault -> Lockdn -> Breach ->
        // Relay -> Score -> Ghost.
        const key = kVr;
        const vrSteps = steps('vr_steps_bass', stepHits(key, [
            [0, 0, 0.94, 1], [2, 0, 0.76, 0], [3, 0, 0.8, 0], [5, 4, 0.82, 0], [6, 0, 0.8, 1], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 6, 0.82, 1], [12, 4, 0.84, 0], [14, 0, 0.8, 0], [15, 2, 0.78, 0]
        ], -1), { gate: 0.66, accent: 0.58 });
        alt(vrSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 1], [2, 6, 0.82, 0], [3, 0, 0.8, 0], [4, 0, 0.84, 0], [6, 4, 0.84, 1], [8, 0, 0.92, 0],
            [10, 2, 0.8, 0], [11, 0, 0.8, 0], [12, 5, 0.84, 1], [14, 4, 0.82, 0], [15, 0, 0.78, 0]
        ], -1) });
        alt(vrSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 1], [4, 0, 0.82, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [12, 0, 0.84, 0], [14, 6, 0.82, 1]
        ], -1) });
        alt(vrSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 1], [2, 0, 0.78, 0], [3, 4, 0.8, 0], [4, 0, 0.84, 1], [6, 6, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.8, 0], [11, 4, 0.82, 1], [12, 0, 0.84, 0], [14, 5, 0.82, 0], [15, 2, 0.78, 0]
        ], -1) });

        const vrLead = roll('vr_roll_lead', twoBars(key, [
            [0, 2, 0, 0.84], [2, 1, 2, 0.76], [3, 1, 3, 0.78], [4, 2, 4, 0.82], [6, 1, 3, 0.76], [7, 1, 2, 0.76],
            [8, 3, 1, 0.8], [11, 1, 2, 0.78], [12, 2, 0, 0.84], [14, 2, 4, 0.82]
        ], [
            [0, 2, 5, 0.84], [2, 1, 4, 0.8], [3, 1, 3, 0.78], [4, 2, 2, 0.8], [6, 2, 3, 0.78], [8, 3, 4, 0.84],
            [11, 1, 6, 0.82], [12, 4, 7, 0.86]
        ]), 2);
        alt(vrLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 7, 0.86], [2, 2, 6, 0.82], [4, 2, 5, 0.82], [6, 1, 4, 0.78], [7, 1, 3, 0.78], [8, 2, 2, 0.8],
            [10, 2, 4, 0.82], [12, 2, 5, 0.84], [14, 2, 7, 0.86]
        ], [
            [0, 3, 6, 0.84], [3, 1, 5, 0.8], [4, 2, 4, 0.82], [6, 2, 2, 0.8], [8, 2, 0, 0.84], [10, 2, 2, 0.8], [12, 4, 0, 0.84]
        ]) });
        alt(vrLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 4, 0.82], [6, 2, 3, 0.78], [8, 4, 2, 0.82], [14, 2, 1, 0.76]
        ], [
            [0, 4, 0, 0.82], [4, 2, 2, 0.78], [6, 2, 3, 0.8], [8, 4, 4, 0.82], [12, 2, 5, 0.82], [14, 2, 4, 0.78]
        ]) });
        alt(vrLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 5, 0.82], [4, 2, 7, 0.88], [6, 2, 8, 0.86], [8, 2, 7, 0.84], [10, 2, 5, 0.82], [12, 2, 4, 0.82], [14, 2, 6, 0.84]
        ], [
            [0, 4, 7, 0.88], [4, 2, 5, 0.82], [6, 2, 4, 0.82], [8, 2, 2, 0.82], [10, 2, 4, 0.84], [12, 4, 0, 0.84]
        ]) });

        const vrChordRoll = roll('vr_roll_chords', chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1), 4);
        alt(vrChordRoll, 'B', { bars: 4, notes: chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1) });
        alt(vrChordRoll, 'C', { bars: 4, notes: chordBars(key, [
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1) });
        alt(vrChordRoll, 'D', { bars: 4, notes: chordBars(key, [
            [[0, 10, [5, 7, 9], 0.8], [12, 3, [5, 7, 9], 0.72]],
            [[0, 10, [0, 2, 4], 0.8], [12, 3, [0, 2, 4], 0.72]],
            [[0, 10, [3, 5, 7], 0.8], [12, 3, [3, 5, 7], 0.72]],
            [[0, 10, [4, 6, 8], 0.8], [12, 3, [4, 6, 8], 0.72]]
        ], -1) });

        const vrArp = arp('vr_arp', arpNotes(key, [0, 2, 4, 6, 7]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.42 });
        alt(vrArp, 'B', { notes: arpNotes(key, [0, 2, 4, 7, 9]) });
        alt(vrArp, 'C', { notes: arpNotes(key, [0, 3, 4, 6]) });
        alt(vrArp, 'D', { notes: arpNotes(key, [0, 2, 5, 7, 9]) });

        const vrKeys = node('vr_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.4, level: 0.62 });
        const vrBreakNode = brk('vr_break', [0, 2, 3, 5, 1, 2, 4, 2, 8, 2, 5, 3, 1, 2, 6, 7], { crunch: 0.32, speed: 1, pitch: 0, level: 0.72 });
        alt(vrBreakNode, 'B', { slices: [0, 3, 5, 2, 1, 6, 4, 2, 0, 2, 7, 5, 1, 9, 6, 3] });
        alt(vrBreakNode, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(vrBreakNode, 'D', { slices: [0, 6, 5, 2, 1, 3, 4, 2, 0, 2, 5, 6, 1, 2, 4, 7] });

        const vrKick = noise('vr_kick', 'Kick', { tone: 0.3, decay: 0.28, level: 0.62 },
            [1, 0, 0, 0, 0, 0, 0.5, 0, 0.9, 0, 0, 0, 0, 0, 0.55, 0]);
        const vrClap = noise('vr_clap', 'Clap', { tone: 0.62, decay: 0.24, level: 1.0 },
            [0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0, 0.3]);
        const vrBass = node('vr_bass', 'bass', { mode: 'Acid', tone: 0.5, det: 0.12, glide: 0.16, cutoff: 0.5, level: 0.88 });
        const vrWind = node('vr_wind', 'wind', { pucker: 0.4, gusts: 0.42, tone: 0.54, pitch: 0, attack: 0.08, release: 0.48, level: 0.4 });
        const vrFlute = node('vr_flute', 'flute', { tone: 0.62, breath: 0.32, level: 0.42 });
        const vrSynth = node('vr_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.16, cutoff: 0.44, peak: 0.22, opens: 0.34,
            pitch: 0, glide: 0, attack: 0.05, decay: 0.45, sustain: 0.48, release: 0.4, level: 0.5
        });
        const vrDrive = node('vr_drive', 'drive', { gain: 0.3, tone: 0.58, mix: 0.36 });
        const vrWave = wave('vr_wave', [13, 15, 12, 10, 7, 4, 3, 5, 7, 9, 12, 14, 15, 13, 11, 8], { table: 11, pitch: 0, level: 0.5 });
        alt(vrWave, 'B', { table: tableOf([15, 3, 10, 5, 2, 4, 8, 3, 2, 3, 6, 2, 2, 5, 4, 3]) });
        alt(vrWave, 'C', { table: tableOf([10, 13, 15, 6, 8, 10, 3, 2, 4, 2, 2, 3, 5, 3, 2, 2]) });
        alt(vrWave, 'D', { table: tableOf([14, 13, 11, 14, 8, 10, 13, 9, 6, 4, 9, 11, 5, 7, 9, 10]) });
        const vrSynth2 = node('vr_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.5, peak: 0.24, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.2, release: 0.14, level: 0.46
        });
        const vrFilter = node('vr_filter', 'filter', { mode: 'LP', cutoff: 0.78, res: 0.16, mix: 0.85 });
        const vrFilter2 = node('vr_filter2', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.26, mix: 0.9 });
        const vrBitcrush = node('vr_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const vrDelay = node('vr_delay', 'delay', { feedback: 0.3, time: 0.28, mix: 0.2 });
        const vrDelay2 = node('vr_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const vrReverb = node('vr_reverb', 'reverb', { length: 0.66, dark: 0.5, mix: 0.26 });
        const vrReverb2 = node('vr_reverb2', 'reverb', { length: 0.72, dark: 0.46, mix: 0.26 });
        const vrReverb3 = node('vr_reverb3', 'reverb', { length: 0.5, dark: 0.5, mix: 0.2 });
        const vrEnv = node('vr_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.22 });
        const vrEnv2 = node('vr_env2', 'envelope', { attack: 0.03, decay: 0.3, depth: 0.2 });
        const vrLfo = node('vr_lfo', 'lfo', { rate: 0.35, depth: 0.16, shape: 'SINE' });
        const vrLfo2 = node('vr_lfo2', 'lfo', { rate: 0.5, depth: 0.1, shape: 'TRI' });
        const vrRand = node('vr_rand', 'random', { rate: 2, smooth: 0.5, depth: 0.14 });
        const vrRand2 = node('vr_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Vault Runner', bpm: 132, swing: 0.09, key,
            nodes: layout([
                [vrSteps, vrArp, vrLead, vrChordRoll, vrKeys, vrEnv, vrEnv2, vrLfo, vrLfo2, vrRand, vrRand2],
                [vrBreakNode, vrKick, vrClap, vrBass, vrWind, vrFlute, vrSynth, vrWave, vrSynth2],
                [vrFilter, vrFilter2, vrDrive, vrBitcrush, vrDelay, vrDelay2, vrReverb, vrReverb2, vrReverb3],
                [mixer(0, 0, [0.62, 0.84, 0.38, 0.52, 0.46, 0.54, 0.54, 0.95], 0.68)]
            ]),
            wires: [
                W('vr_break', 'vr_filter'), M('vr_filter', 1),
                W('vr_steps_bass', 'vr_bass'), W('vr_bass', 'vr_filter2'), M('vr_filter2', 2),
                W('vr_roll_lead', 'vr_wind'), W('vr_wind', 'vr_flute'), W('vr_flute', 'vr_delay'), W('vr_delay', 'vr_reverb'), M('vr_reverb', 3),
                W('vr_roll_chords', 'vr_synth'), W('vr_synth', 'vr_drive'), W('vr_drive', 'vr_reverb2'), M('vr_reverb2', 4),
                W('vr_arp', 'vr_wave'), W('vr_wave', 'vr_bitcrush'), W('vr_bitcrush', 'vr_delay2'), M('vr_delay2', 5),
                W('vr_keys', 'vr_synth2'), W('vr_synth2', 'vr_reverb3'), M('vr_reverb3', 6),
                M('vr_kick', 7), M('vr_clap', 8),
                MOD('vr_env', 'vr_filter2', 'cutoff'),
                MOD('vr_env2', 'vr_filter', 'cutoff'),
                MOD('vr_lfo', 'vr_synth', 'cutoff'),
                MOD('vr_lfo2', 'vr_delay2', 'feedback'),
                MOD('vr_rand', 'vr_flute', 'breath'),
                MOD('vr_rand2', 'vr_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Casing', bars: 4, off: ['vr_break', 'vr_kick', 'vr_clap', 'vr_bass', 'vr_synth2'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Vault', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Lockdn', bars: 4, off: ['vr_break', 'vr_kick', 'vr_clap', 'vr_bass', 'vr_synth2'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Breach', bars: 8, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Relay', bars: 4, off: ['vr_break', 'vr_kick', 'vr_clap', 'vr_bass', 'vr_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Score', bars: 4, off: [], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Ghost', bars: 4, off: ['vr_break', 'vr_kick', 'vr_clap', 'vr_bass', 'vr_synth2', 'vr_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 5 ------------------------------------------------------------ Neon Alibi
    {
        // B harmonic minor, 112, heavy swing — smoky back-room alibi: slow
        // break, 808 bass through a butter pad, late-night Harmonica lead,
        // dark saw chords, slow 1/8 wave arp and 7th keys. Arc: Alley -> Deal ->
        // Bluff -> Sting -> Smoke -> Reveal -> Fade.
        const key = kNa;
        const naSteps = steps('na_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 1], [4, 0, 0.86, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [11, 6, 0.84, 1], [12, 0, 0.86, 0], [14, 5, 0.82, 0], [15, 2, 0.78, 0]
        ], -2), { gate: 0.72, accent: 0.55 });
        alt(naSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.8, 1], [4, 2, 0.84, 0], [6, 0, 0.82, 0], [8, 0, 0.92, 0],
            [10, 5, 0.84, 1], [12, 4, 0.84, 0], [14, 0, 0.82, 0], [15, 6, 0.8, 1]
        ], -2) });
        alt(naSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [12, 0, 0.86, 0], [14, 6, 0.84, 1]
        ], -2) });
        alt(naSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 6, 0.82, 1], [4, 2, 0.84, 0], [6, 0, 0.82, 0], [8, 0, 0.92, 0],
            [10, 4, 0.84, 1], [11, 0, 0.82, 0], [12, 6, 0.84, 0], [14, 2, 0.82, 1], [15, 0, 0.8, 0]
        ], -2) });

        const naLead = roll('na_roll_lead', twoBars(key, [
            [0, 3, 2, 0.82], [3, 1, 1, 0.76], [4, 2, 0, 0.84], [6, 2, 2, 0.8], [8, 3, 4, 0.86], [11, 1, 3, 0.78], [12, 2, 2, 0.8], [14, 2, 0, 0.8]
        ], [
            [0, 2, 1, 0.8], [2, 2, 2, 0.82], [4, 3, 4, 0.84], [7, 1, 5, 0.8], [8, 2, 6, 0.84], [10, 2, 5, 0.8], [12, 4, 4, 0.86]
        ], -1), 2);
        alt(naLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 5, 0.84], [2, 1, 4, 0.8], [3, 1, 3, 0.78], [4, 2, 4, 0.82], [6, 2, 5, 0.82], [8, 2, 4, 0.8], [10, 2, 2, 0.82], [12, 2, 1, 0.8], [14, 2, 2, 0.82]
        ], [
            [0, 3, 0, 0.84], [3, 1, 1, 0.78], [4, 2, 2, 0.82], [6, 2, 4, 0.84], [8, 2, 5, 0.82], [10, 2, 4, 0.8], [12, 4, 2, 0.82]
        ], -1) });
        alt(naLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 4, 0.82], [6, 2, 2, 0.78], [8, 4, 0, 0.8], [14, 2, 2, 0.76]
        ], [
            [0, 4, 5, 0.82], [4, 2, 4, 0.8], [6, 2, 3, 0.78], [8, 4, 2, 0.8], [12, 2, 0, 0.78], [14, 2, 1, 0.76]
        ], -1) });
        alt(naLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 5, 0.84], [4, 2, 7, 0.88], [6, 2, 8, 0.86], [8, 2, 7, 0.84], [10, 2, 5, 0.82], [12, 2, 4, 0.84], [14, 2, 6, 0.84]
        ], [
            [0, 4, 7, 0.86], [4, 2, 5, 0.84], [6, 2, 4, 0.82], [8, 2, 2, 0.82], [10, 2, 4, 0.82], [12, 4, 0, 0.84]
        ], -1) });

        const naChordRoll = roll('na_roll_chords', chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -2), 4);
        alt(naChordRoll, 'B', { bars: 4, notes: chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -2) });
        alt(naChordRoll, 'C', { bars: 4, notes: chordBars(key, [
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -2) });
        alt(naChordRoll, 'D', { bars: 4, notes: chordBars(key, [
            [[0, 15, [5, 7, 9], 0.8]],
            [[0, 15, [0, 2, 4], 0.8]],
            [[0, 15, [3, 5, 7], 0.8]],
            [[0, 15, [4, 6, 8], 0.8]]
        ], -2) });

        const naArp = arp('na_arp', arpNotes(key, [0, 2, 4, 7, 9], -1), { mode: 'Up-Down', rate: '1/8', octaves: 1, gate: 0.55 });
        alt(naArp, 'B', { notes: arpNotes(key, [0, 2, 4, 6, 8], -1) });
        alt(naArp, 'C', { notes: arpNotes(key, [0, 3, 4, 7], -1) });
        alt(naArp, 'D', { notes: arpNotes(key, [0, 2, 5, 7, 10], -1) });

        const naKeys = node('na_keys', 'keys', { root: 0, voice: '7TH', gate: 0.42, level: 0.62 });
        const naBreakNode = brk('na_break', [0, 2, 4, 2, 1, 2, 5, 2, 8, 2, 4, 2, 1, 2, 6, 3], { crunch: 0.26, speed: 1, pitch: 0, level: 0.7 });
        alt(naBreakNode, 'B', { slices: [0, 5, 4, 2, 1, 6, 5, 2, 0, 2, 4, 6, 1, 8, 6, 2] });
        alt(naBreakNode, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(naBreakNode, 'D', { slices: [0, 6, 4, 2, 1, 2, 5, 2, 0, 2, 4, 6, 1, 2, 5, 7] });

        const naKick = noise('na_kick', 'Kick', { tone: 0.32, decay: 0.34, level: 0.64 },
            [1, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0.55, 0]);
        const naClap = noise('na_clap', 'Clap', { tone: 0.58, decay: 0.22, level: 1.0 },
            [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0, 0.3]);
        const naBass = node('na_bass', 'bass', { mode: '808', tone: 0.34, det: 0.05, glide: 0.22, cutoff: 0.55, level: 0.68 });
        const naWind = node('na_wind', 'wind', { pucker: 0.44, gusts: 0.34, tone: 0.5, pitch: 0, attack: 0.07, release: 0.46, level: 0.42 });
        const naHarmonica = node('na_harmonica', 'harmonica', { cup: 0.6, reed: 0.44, level: 0.64 });
        const naSynth = node('na_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.17, cutoff: 0.42, peak: 0.2, opens: 0.32,
            pitch: 0, glide: 0, attack: 0.06, decay: 0.5, sustain: 0.46, release: 0.46, level: 0.5
        });
        const naWave = wave('na_wave', [12, 14, 15, 12, 8, 5, 3, 4, 6, 8, 11, 13, 14, 12, 10, 9], { table: 11, pitch: 0, level: 0.5 });
        alt(naWave, 'B', { table: tableOf([14, 4, 9, 5, 2, 3, 7, 2, 2, 3, 5, 2, 2, 4, 4, 3]) });
        alt(naWave, 'C', { table: tableOf([11, 15, 4, 6, 9, 8, 2, 3, 4, 2, 2, 2, 3, 2, 2, 2]) });
        alt(naWave, 'D', { table: tableOf([15, 12, 10, 13, 7, 9, 12, 8, 5, 4, 7, 9, 4, 6, 8, 9]) });
        const naSynth2 = node('na_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.48, peak: 0.24, opens: 0.38,
            pitch: 0, glide: 0, attack: 0.015, decay: 0.2, sustain: 0.22, release: 0.18, level: 0.46
        });
        const naFilter = node('na_filter', 'filter', { mode: 'LP', cutoff: 0.76, res: 0.18, mix: 0.85 });
        const naFilter2 = node('na_filter2', 'filter', { mode: 'LP', cutoff: 0.52, res: 0.24, mix: 0.9 });
        const naButter = node('na_butter', 'butter', { fat: 0.34, mix: 0.46, level: 0.82 });
        const naDelay = node('na_delay', 'delay', { feedback: 0.34, time: 0.3, mix: 0.22 });
        const naDelay2 = node('na_delay2', 'delay', { feedback: 0.38, time: 0.25, mix: 0.2 });
        const naReverb = node('na_reverb', 'reverb', { length: 0.7, dark: 0.5, mix: 0.28 });
        const naReverb2 = node('na_reverb2', 'reverb', { length: 0.76, dark: 0.44, mix: 0.28 });
        const naReverb3 = node('na_reverb3', 'reverb', { length: 0.55, dark: 0.5, mix: 0.22 });
        const naBitcrush = node('na_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.24 });
        const naEnv = node('na_env', 'envelope', { attack: 0.02, decay: 0.3, depth: 0.22 });
        const naEnv2 = node('na_env2', 'envelope', { attack: 0.03, decay: 0.32, depth: 0.2 });
        const naLfo = node('na_lfo', 'lfo', { rate: 0.3, depth: 0.15, shape: 'SINE' });
        const naLfo2 = node('na_lfo2', 'lfo', { rate: 0.45, depth: 0.1, shape: 'TRI' });
        const naRand = node('na_rand', 'random', { rate: 1.8, smooth: 0.55, depth: 0.14 });
        const naRand2 = node('na_rand2', 'random', { rate: 1.1, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Neon Alibi', bpm: 112, swing: 0.12, key,
            nodes: layout([
                [naSteps, naArp, naLead, naChordRoll, naKeys, naEnv, naEnv2, naLfo, naLfo2, naRand, naRand2],
                [naBreakNode, naKick, naClap, naBass, naWind, naHarmonica, naSynth, naWave, naSynth2],
                [naFilter, naFilter2, naButter, naBitcrush, naDelay, naDelay2, naReverb, naReverb2, naReverb3],
                [mixer(0, 0, [0.64, 0.66, 0.62, 0.6, 0.46, 0.52, 0.54, 1.0], 0.8)]
            ]),
            wires: [
                W('na_break', 'na_filter'), M('na_filter', 1),
                W('na_steps_bass', 'na_bass'), W('na_bass', 'na_filter2'), W('na_filter2', 'na_butter'), M('na_butter', 2),
                W('na_roll_lead', 'na_wind'), W('na_wind', 'na_harmonica'), W('na_harmonica', 'na_delay'), W('na_delay', 'na_reverb'), M('na_reverb', 3),
                W('na_roll_chords', 'na_synth'), W('na_synth', 'na_reverb2'), M('na_reverb2', 4),
                W('na_arp', 'na_wave'), W('na_wave', 'na_bitcrush'), W('na_bitcrush', 'na_delay2'), M('na_delay2', 5),
                W('na_keys', 'na_synth2'), W('na_synth2', 'na_reverb3'), M('na_reverb3', 6),
                M('na_kick', 7), M('na_clap', 8),
                MOD('na_env', 'na_filter2', 'cutoff'),
                MOD('na_env2', 'na_filter', 'cutoff'),
                MOD('na_lfo', 'na_synth', 'cutoff'),
                MOD('na_lfo2', 'na_delay2', 'feedback'),
                MOD('na_rand', 'na_harmonica', 'cup'),
                MOD('na_rand2', 'na_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Alley', bars: 4, off: ['na_break', 'na_kick', 'na_clap', 'na_bass', 'na_synth2'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Deal', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Bluff', bars: 4, off: ['na_break', 'na_kick', 'na_clap', 'na_bass', 'na_synth2'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Sting', bars: 6, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Smoke', bars: 4, off: ['na_break', 'na_kick', 'na_clap', 'na_bass', 'na_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Reveal', bars: 4, off: [], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Fade', bars: 4, off: ['na_break', 'na_kick', 'na_clap', 'na_bass', 'na_synth2', 'na_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 6 ------------------------------------------------------------ Last Train Caper
    {
        // D harmonic minor, 138 — fast, tight train heist: rushing break and
        // hats, Reese bass, Wind -> Flute lead, warm buttered saw chords, a
        // bright 16th wave arp and square keys. Arc: Depot -> Board -> Tunnel ->
        // Express -> Switch -> Rush -> Terminus.
        const key = kLt;
        const ltSteps = steps('lt_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.76, 0], [4, 0, 0.84, 0], [5, 0, 0.78, 1], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 6, 0.82, 1], [12, 0, 0.86, 0], [14, 5, 0.82, 0], [15, 2, 0.78, 0]
        ], -1), { gate: 0.64, accent: 0.56 });
        alt(ltSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 1], [2, 0, 0.78, 0], [3, 4, 0.82, 0], [4, 0, 0.84, 0], [6, 6, 0.82, 1], [8, 0, 0.92, 0],
            [10, 0, 0.78, 0], [11, 2, 0.82, 0], [12, 4, 0.84, 1], [14, 0, 0.82, 0], [15, 5, 0.8, 0]
        ], -1) });
        alt(ltSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [12, 0, 0.86, 0], [14, 6, 0.82, 1]
        ], -1) });
        alt(ltSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 6, 0.82, 1], [4, 2, 0.84, 0], [6, 0, 0.82, 0], [8, 0, 0.92, 0],
            [10, 4, 0.84, 1], [11, 0, 0.82, 0], [12, 6, 0.84, 0], [14, 2, 0.82, 1], [15, 0, 0.8, 0]
        ], -1) });

        const ltLead = roll('lt_roll_lead', twoBars(key, [
            [0, 1, 4, 0.84], [1, 1, 3, 0.74], [2, 2, 2, 0.8], [4, 1, 4, 0.82], [5, 1, 5, 0.78], [6, 2, 4, 0.84],
            [8, 2, 7, 0.86], [10, 1, 6, 0.8], [11, 1, 5, 0.78], [12, 2, 4, 0.82], [14, 2, 2, 0.8]
        ], [
            [0, 2, 3, 0.82], [2, 2, 4, 0.82], [4, 1, 5, 0.8], [5, 1, 6, 0.82], [6, 2, 7, 0.86], [8, 3, 4, 0.84],
            [11, 1, 3, 0.78], [12, 2, 2, 0.8], [14, 2, 0, 0.82]
        ]), 2);
        alt(ltLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 5, 0.84], [2, 1, 4, 0.8], [3, 1, 3, 0.78], [4, 2, 4, 0.82], [6, 2, 5, 0.82], [8, 2, 7, 0.86], [10, 2, 6, 0.82], [12, 2, 5, 0.82], [14, 2, 4, 0.8]
        ], [
            [0, 3, 3, 0.84], [3, 1, 4, 0.8], [4, 3, 5, 0.84], [7, 1, 6, 0.82], [8, 2, 7, 0.86], [10, 2, 6, 0.82], [12, 4, 4, 0.84]
        ]) });
        alt(ltLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 4, 0.82], [6, 2, 2, 0.78], [8, 4, 0, 0.8], [14, 2, 2, 0.78]
        ], [
            [0, 4, 5, 0.82], [4, 2, 4, 0.8], [6, 2, 3, 0.78], [8, 4, 2, 0.8], [12, 2, 1, 0.78], [14, 2, 0, 0.78]
        ]) });
        alt(ltLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 1, 7, 0.86], [1, 1, 6, 0.8], [2, 2, 5, 0.84], [4, 1, 4, 0.82], [5, 1, 5, 0.82], [6, 2, 6, 0.84], [8, 2, 7, 0.88], [10, 1, 8, 0.84], [11, 1, 7, 0.82], [12, 2, 6, 0.84], [14, 2, 5, 0.82]
        ], [
            [0, 2, 4, 0.84], [2, 2, 5, 0.82], [4, 2, 6, 0.84], [6, 2, 7, 0.86], [8, 3, 8, 0.86], [11, 1, 7, 0.82], [12, 4, 4, 0.84]
        ]) });

        const ltChordRoll = roll('lt_roll_chords', chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1), 4);
        alt(ltChordRoll, 'B', { bars: 4, notes: chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1) });
        alt(ltChordRoll, 'C', { bars: 4, notes: chordBars(key, [
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -1) });
        alt(ltChordRoll, 'D', { bars: 4, notes: chordBars(key, [
            [[0, 10, [5, 7, 9], 0.8], [12, 3, [5, 7, 9], 0.72]],
            [[0, 10, [0, 2, 4], 0.8], [12, 3, [0, 2, 4], 0.72]],
            [[0, 10, [3, 5, 7], 0.8], [12, 3, [3, 5, 7], 0.72]],
            [[0, 10, [4, 6, 8], 0.8], [12, 3, [4, 6, 8], 0.72]]
        ], -1) });

        const ltArp = arp('lt_arp', arpNotes(key, [0, 2, 4, 7, 9]), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.4 });
        alt(ltArp, 'B', { notes: arpNotes(key, [0, 2, 4, 6, 8]) });
        alt(ltArp, 'C', { notes: arpNotes(key, [0, 3, 4, 6]) });
        alt(ltArp, 'D', { notes: arpNotes(key, [0, 2, 5, 7, 9]) });

        const ltKeys = node('lt_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.38, level: 0.6 });
        const ltBreakNode = brk('lt_break', [0, 2, 5, 2, 1, 2, 3, 6, 8, 2, 5, 2, 1, 4, 6, 3], { crunch: 0.34, speed: 1, pitch: 0, level: 0.72 });
        alt(ltBreakNode, 'B', { slices: [0, 6, 5, 2, 1, 2, 5, 2, 0, 2, 5, 6, 1, 9, 5, 2] });
        alt(ltBreakNode, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(ltBreakNode, 'D', { slices: [0, 6, 4, 2, 1, 2, 5, 2, 0, 2, 5, 6, 1, 2, 4, 7] });

        const ltKick = noise('lt_kick', 'Kick', { tone: 0.3, decay: 0.28, level: 0.62 },
            [1, 0, 0, 0, 0, 0, 0.45, 0, 0.88, 0, 0, 0, 0, 0, 0.55, 0.4]);
        const ltHat = noise('lt_hat', 'Hat', { tone: 0.72, decay: 0.045, level: 0.4 },
            [0.5, 0.25, 0.8, 0.25, 0.55, 0.25, 0.85, 0.3, 0.5, 0.25, 0.8, 0.25, 0.55, 0.25, 0.85, 0.35]);
        const ltBass = node('lt_bass', 'bass', { mode: 'Reese', tone: 0.5, det: 0.3, glide: 0.16, cutoff: 0.5, level: 0.58 });
        const ltWind = node('lt_wind', 'wind', { pucker: 0.4, gusts: 0.4, tone: 0.54, pitch: 0, attack: 0.07, release: 0.46, level: 0.4 });
        const ltFlute = node('lt_flute', 'flute', { tone: 0.6, breath: 0.32, level: 0.44 });
        const ltSynth = node('lt_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.16, cutoff: 0.46, peak: 0.23, opens: 0.36,
            pitch: 0, glide: 0, attack: 0.04, decay: 0.4, sustain: 0.48, release: 0.36, level: 0.5
        });
        const ltDrive = node('lt_drive', 'drive', { gain: 0.3, tone: 0.58, mix: 0.36 });
        const ltWave = wave('lt_wave', [12, 15, 13, 11, 8, 5, 3, 4, 7, 10, 12, 14, 15, 12, 10, 8], { table: 11, pitch: 0, level: 0.5 });
        alt(ltWave, 'B', { table: tableOf([15, 4, 11, 6, 3, 4, 8, 3, 2, 3, 5, 2, 2, 4, 4, 3]) });
        alt(ltWave, 'C', { table: tableOf([11, 14, 15, 5, 8, 9, 3, 2, 4, 2, 2, 3, 4, 2, 2, 2]) });
        alt(ltWave, 'D', { table: tableOf([14, 12, 13, 15, 7, 9, 12, 9, 6, 4, 8, 10, 5, 7, 8, 10]) });
        const ltSynth2 = node('lt_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.5, peak: 0.24, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.2, release: 0.14, level: 0.46
        });
        const ltFilter = node('lt_filter', 'filter', { mode: 'LP', cutoff: 0.78, res: 0.16, mix: 0.85 });
        const ltFilter2 = node('lt_filter2', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.24, mix: 0.9 });
        const ltBitcrush = node('lt_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const ltDelay = node('lt_delay', 'delay', { feedback: 0.3, time: 0.28, mix: 0.2 });
        const ltDelay2 = node('lt_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const ltReverb = node('lt_reverb', 'reverb', { length: 0.66, dark: 0.5, mix: 0.26 });
        const ltReverb2 = node('lt_reverb2', 'reverb', { length: 0.72, dark: 0.46, mix: 0.26 });
        const ltReverb3 = node('lt_reverb3', 'reverb', { length: 0.5, dark: 0.5, mix: 0.2 });
        const ltEnv = node('lt_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.22 });
        const ltEnv2 = node('lt_env2', 'envelope', { attack: 0.03, decay: 0.3, depth: 0.2 });
        const ltLfo = node('lt_lfo', 'lfo', { rate: 0.35, depth: 0.16, shape: 'SINE' });
        const ltLfo2 = node('lt_lfo2', 'lfo', { rate: 0.5, depth: 0.1, shape: 'TRI' });
        const ltRand = node('lt_rand', 'random', { rate: 2, smooth: 0.5, depth: 0.14 });
        const ltRand2 = node('lt_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Last Train Caper', bpm: 138, swing: 0.04, key,
            nodes: layout([
                [ltSteps, ltArp, ltLead, ltChordRoll, ltKeys, ltEnv, ltEnv2, ltLfo, ltLfo2, ltRand, ltRand2],
                [ltBreakNode, ltKick, ltHat, ltBass, ltWind, ltFlute, ltSynth, ltWave, ltSynth2],
                [ltFilter, ltFilter2, ltDrive, ltBitcrush, ltDelay, ltDelay2, ltReverb, ltReverb2, ltReverb3],
                [mixer(0, 0, [0.64, 0.66, 0.4, 0.56, 0.46, 0.54, 0.54, 0.46], 0.64)]
            ]),
            wires: [
                W('lt_break', 'lt_filter'), M('lt_filter', 1),
                W('lt_steps_bass', 'lt_bass'), W('lt_bass', 'lt_filter2'), M('lt_filter2', 2),
                W('lt_roll_lead', 'lt_wind'), W('lt_wind', 'lt_flute'), W('lt_flute', 'lt_delay'), W('lt_delay', 'lt_reverb'), M('lt_reverb', 3),
                W('lt_roll_chords', 'lt_synth'), W('lt_synth', 'lt_drive'), W('lt_drive', 'lt_reverb2'), M('lt_reverb2', 4),
                W('lt_arp', 'lt_wave'), W('lt_wave', 'lt_bitcrush'), W('lt_bitcrush', 'lt_delay2'), M('lt_delay2', 5),
                W('lt_keys', 'lt_synth2'), W('lt_synth2', 'lt_reverb3'), M('lt_reverb3', 6),
                M('lt_kick', 7), M('lt_hat', 8),
                MOD('lt_env', 'lt_filter2', 'cutoff'),
                MOD('lt_env2', 'lt_filter', 'cutoff'),
                MOD('lt_lfo', 'lt_synth', 'cutoff'),
                MOD('lt_lfo2', 'lt_delay2', 'feedback'),
                MOD('lt_rand', 'lt_flute', 'breath'),
                MOD('lt_rand2', 'lt_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Depot', bars: 4, off: ['lt_break', 'lt_kick', 'lt_hat', 'lt_bass', 'lt_synth2'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Board', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Tunnel', bars: 4, off: ['lt_break', 'lt_kick', 'lt_hat', 'lt_bass', 'lt_synth2'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Express', bars: 8, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Switch', bars: 4, off: ['lt_break', 'lt_kick', 'lt_hat', 'lt_bass', 'lt_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Rush', bars: 6, off: [], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Terminus', bars: 4, off: ['lt_break', 'lt_kick', 'lt_hat', 'lt_bass', 'lt_synth2', 'lt_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 7 ------------------------------------------------------------ Blackout Score
    {
        // A harmonic minor, 118 — the darkest cut: shuffled break and metallic
        // shaker, Hoover bass, Wind -> Harmonica lead, driven saw chords, a
        // glassy wave arp and square keys. Arc: Lights -> Score -> Alarm ->
        // Pursuit -> Black -> Climax -> Out.
        const key = kBs;
        const bsSteps = steps('bs_steps_bass', stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.76, 0], [4, 0, 0.84, 0], [5, 0, 0.78, 1], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [10, 0, 0.76, 0], [11, 6, 0.82, 1], [12, 0, 0.86, 0], [14, 5, 0.82, 0], [15, 2, 0.78, 0]
        ], -2), { gate: 0.66, accent: 0.55 });
        alt(bsSteps, 'B', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [3, 0, 0.8, 1], [4, 4, 0.84, 0], [6, 0, 0.82, 0], [8, 0, 0.92, 0],
            [10, 6, 0.84, 1], [12, 4, 0.84, 0], [14, 0, 0.82, 0], [15, 5, 0.8, 0]
        ], -2) });
        alt(bsSteps, 'C', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [4, 0, 0.84, 0], [6, 4, 0.82, 0], [8, 0, 0.92, 0],
            [12, 0, 0.86, 0], [14, 6, 0.84, 1]
        ], -2) });
        alt(bsSteps, 'D', { steps: stepHits(key, [
            [0, 0, 0.94, 0], [2, 0, 0.78, 0], [3, 6, 0.82, 1], [4, 2, 0.84, 0], [6, 0, 0.82, 0], [8, 0, 0.92, 0],
            [10, 4, 0.84, 1], [11, 0, 0.82, 0], [12, 6, 0.84, 0], [14, 2, 0.82, 1], [15, 0, 0.8, 0]
        ], -2) });

        const bsLead = roll('bs_roll_lead', twoBars(key, [
            [0, 3, 0, 0.84], [3, 1, 1, 0.76], [4, 2, 2, 0.82], [6, 2, 3, 0.8], [8, 3, 4, 0.86], [11, 1, 5, 0.8], [12, 2, 4, 0.82], [14, 2, 2, 0.8]
        ], [
            [0, 2, 3, 0.82], [2, 1, 4, 0.8], [3, 1, 5, 0.82], [4, 2, 6, 0.84], [6, 2, 5, 0.8], [8, 3, 4, 0.84], [11, 1, 2, 0.78], [12, 4, 0, 0.86]
        ], -1), 2);
        alt(bsLead, 'B', { bars: 2, notes: twoBars(key, [
            [0, 2, 5, 0.84], [2, 2, 4, 0.8], [4, 2, 2, 0.82], [6, 2, 4, 0.82], [8, 2, 6, 0.86], [10, 2, 7, 0.86], [12, 2, 6, 0.82], [14, 2, 4, 0.8]
        ], [
            [0, 3, 5, 0.84], [3, 1, 4, 0.8], [4, 2, 5, 0.82], [6, 2, 7, 0.86], [8, 2, 8, 0.84], [10, 2, 7, 0.82], [12, 4, 4, 0.84]
        ], -1) });
        alt(bsLead, 'C', { bars: 2, notes: twoBars(key, [
            [0, 4, 4, 0.82], [6, 2, 3, 0.78], [8, 4, 2, 0.8], [14, 2, 1, 0.76]
        ], [
            [0, 4, 0, 0.82], [4, 2, 2, 0.78], [6, 2, 3, 0.8], [8, 4, 4, 0.82], [12, 2, 5, 0.8], [14, 2, 4, 0.78]
        ], -1) });
        alt(bsLead, 'D', { bars: 2, notes: twoBars(key, [
            [0, 2, 7, 0.86], [2, 2, 8, 0.86], [4, 2, 9, 0.88], [6, 2, 8, 0.84], [8, 2, 7, 0.84], [10, 2, 6, 0.82], [12, 2, 5, 0.82], [14, 2, 7, 0.86]
        ], [
            [0, 4, 4, 0.86], [4, 2, 5, 0.82], [6, 2, 7, 0.84], [8, 2, 8, 0.86], [10, 2, 7, 0.84], [12, 4, 0, 0.84]
        ], -1) });

        const bsChordRoll = roll('bs_roll_chords', chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -2), 4);
        alt(bsChordRoll, 'B', { bars: 4, notes: chordBars(key, [
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -2) });
        alt(bsChordRoll, 'C', { bars: 4, notes: chordBars(key, [
            [[0, 15, [3, 5, 7], 0.78]],
            [[0, 15, [0, 2, 4], 0.78]],
            [[0, 15, [5, 7, 9], 0.78]],
            [[0, 15, [4, 6, 8], 0.78]]
        ], -2) });
        alt(bsChordRoll, 'D', { bars: 4, notes: chordBars(key, [
            [[0, 10, [5, 7, 9], 0.8], [12, 3, [5, 7, 9], 0.72]],
            [[0, 10, [0, 2, 4], 0.8], [12, 3, [0, 2, 4], 0.72]],
            [[0, 10, [3, 5, 7], 0.8], [12, 3, [3, 5, 7], 0.72]],
            [[0, 10, [4, 6, 8], 0.8], [12, 3, [4, 6, 8], 0.72]]
        ], -2) });

        const bsArp = arp('bs_arp', arpNotes(key, [0, 2, 4, 7, 9], -1), { mode: 'Up-Down', rate: '1/16', octaves: 1, gate: 0.42 });
        alt(bsArp, 'B', { notes: arpNotes(key, [0, 2, 4, 6, 8], -1) });
        alt(bsArp, 'C', { notes: arpNotes(key, [0, 3, 4, 7], -1) });
        alt(bsArp, 'D', { notes: arpNotes(key, [0, 2, 5, 7, 10], -1) });

        const bsKeys = node('bs_keys', 'keys', { root: 0, voice: 'TRIAD', gate: 0.4, level: 0.62 });
        const bsBreakNode = brk('bs_break', [0, 2, 3, 5, 1, 2, 4, 2, 8, 2, 5, 3, 1, 2, 6, 7], { crunch: 0.3, speed: 1, pitch: 0, level: 0.72 });
        alt(bsBreakNode, 'B', { slices: [0, 6, 5, 2, 1, 2, 4, 2, 0, 2, 5, 6, 1, 9, 4, 3] });
        alt(bsBreakNode, 'C', { slices: [0, 2, 2, 5, 1, 2, 2, 6, 0, 2, 2, 5, 1, 2, 7, 6] });
        alt(bsBreakNode, 'D', { slices: [0, 6, 4, 2, 1, 2, 5, 2, 0, 2, 5, 6, 1, 2, 4, 7] });

        const bsKick = noise('bs_kick', 'Kick', { tone: 0.3, decay: 0.32, level: 0.64 },
            [1, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0.55, 0]);
        const bsMetal = noise('bs_metal', 'Metal', { tone: 0.48, decay: 0.08, level: 0.44 },
            [0.45, 0, 0.7, 0, 0.45, 0.3, 0.75, 0, 0.45, 0, 0.7, 0, 0.45, 0.3, 0.75, 0.4]);
        const bsBass = node('bs_bass', 'bass', { mode: 'Hoover', tone: 0.52, det: 0.46, glide: 0.18, cutoff: 0.48, level: 0.64 });
        const bsWind = node('bs_wind', 'wind', { pucker: 0.44, gusts: 0.38, tone: 0.5, pitch: 0, attack: 0.07, release: 0.44, level: 0.42 });
        const bsHarmonica = node('bs_harmonica', 'harmonica', { cup: 0.6, reed: 0.46, level: 0.64 });
        const bsSynth = node('bs_synth', 'synth', {
            voice: 'POLY', wave: 'SAW', detune: 0.17, cutoff: 0.44, peak: 0.22, opens: 0.34,
            pitch: 0, glide: 0, attack: 0.055, decay: 0.46, sustain: 0.48, release: 0.42, level: 0.5
        });
        const bsDrive = node('bs_drive', 'drive', { gain: 0.3, tone: 0.56, mix: 0.34 });
        const bsWave = wave('bs_wave', [12, 14, 15, 13, 10, 6, 4, 3, 5, 8, 11, 13, 15, 13, 11, 9], { table: 11, pitch: 0, level: 0.5 });
        alt(bsWave, 'B', { table: tableOf([14, 4, 10, 5, 2, 4, 8, 3, 2, 3, 5, 2, 2, 4, 4, 3]) });
        alt(bsWave, 'C', { table: tableOf([10, 14, 15, 6, 9, 8, 2, 3, 4, 2, 2, 2, 3, 1, 2, 2]) });
        alt(bsWave, 'D', { table: tableOf([15, 12, 13, 14, 8, 10, 12, 9, 6, 5, 9, 11, 5, 7, 9, 10]) });
        const bsSynth2 = node('bs_synth2', 'synth', {
            voice: 'POLY', wave: 'SQUARE', detune: 0.1, cutoff: 0.5, peak: 0.24, opens: 0.4,
            pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.2, release: 0.14, level: 0.46
        });
        const bsFilter = node('bs_filter', 'filter', { mode: 'LP', cutoff: 0.78, res: 0.16, mix: 0.85 });
        const bsFilter2 = node('bs_filter2', 'filter', { mode: 'LP', cutoff: 0.5, res: 0.24, mix: 0.9 });
        const bsBitcrush = node('bs_bitcrush', 'bitcrush', { bits: 9, rate: 0.55, mix: 0.22 });
        const bsDelay = node('bs_delay', 'delay', { feedback: 0.32, time: 0.28, mix: 0.2 });
        const bsDelay2 = node('bs_delay2', 'delay', { feedback: 0.34, time: 0.22, mix: 0.18 });
        const bsReverb = node('bs_reverb', 'reverb', { length: 0.68, dark: 0.52, mix: 0.26 });
        const bsReverb2 = node('bs_reverb2', 'reverb', { length: 0.74, dark: 0.46, mix: 0.26 });
        const bsReverb3 = node('bs_reverb3', 'reverb', { length: 0.52, dark: 0.5, mix: 0.2 });
        const bsEnv = node('bs_env', 'envelope', { attack: 0.02, decay: 0.28, depth: 0.22 });
        const bsEnv2 = node('bs_env2', 'envelope', { attack: 0.03, decay: 0.3, depth: 0.2 });
        const bsLfo = node('bs_lfo', 'lfo', { rate: 0.35, depth: 0.16, shape: 'SINE' });
        const bsLfo2 = node('bs_lfo2', 'lfo', { rate: 0.5, depth: 0.1, shape: 'TRI' });
        const bsRand = node('bs_rand', 'random', { rate: 2, smooth: 0.5, depth: 0.14 });
        const bsRand2 = node('bs_rand2', 'random', { rate: 1.25, smooth: 0.6, depth: 0.12 });

        list.push(cleanPatch({
            name: 'Blackout Score', bpm: 118, swing: 0.08, key,
            nodes: layout([
                [bsSteps, bsArp, bsLead, bsChordRoll, bsKeys, bsEnv, bsEnv2, bsLfo, bsLfo2, bsRand, bsRand2],
                [bsBreakNode, bsKick, bsMetal, bsBass, bsWind, bsHarmonica, bsSynth, bsWave, bsSynth2],
                [bsFilter, bsFilter2, bsDrive, bsBitcrush, bsDelay, bsDelay2, bsReverb, bsReverb2, bsReverb3],
                [mixer(0, 0, [0.64, 0.62, 0.64, 0.58, 0.46, 0.52, 0.5, 0.62], 0.77)]
            ]),
            wires: [
                W('bs_break', 'bs_filter'), M('bs_filter', 1),
                W('bs_steps_bass', 'bs_bass'), W('bs_bass', 'bs_filter2'), M('bs_filter2', 2),
                W('bs_roll_lead', 'bs_wind'), W('bs_wind', 'bs_harmonica'), W('bs_harmonica', 'bs_delay'), W('bs_delay', 'bs_reverb'), M('bs_reverb', 3),
                W('bs_roll_chords', 'bs_synth'), W('bs_synth', 'bs_drive'), W('bs_drive', 'bs_reverb2'), M('bs_reverb2', 4),
                W('bs_arp', 'bs_wave'), W('bs_wave', 'bs_bitcrush'), W('bs_bitcrush', 'bs_delay2'), M('bs_delay2', 5),
                W('bs_keys', 'bs_synth2'), W('bs_synth2', 'bs_reverb3'), M('bs_reverb3', 6),
                M('bs_kick', 7), M('bs_metal', 8),
                MOD('bs_env', 'bs_filter2', 'cutoff'),
                MOD('bs_env2', 'bs_filter', 'cutoff'),
                MOD('bs_lfo', 'bs_synth', 'cutoff'),
                MOD('bs_lfo2', 'bs_delay2', 'feedback'),
                MOD('bs_rand', 'bs_harmonica', 'cup'),
                MOD('bs_rand2', 'bs_synth2', 'cutoff')
            ],
            sections: [
                { name: 'Lights', bars: 4, off: ['bs_break', 'bs_kick', 'bs_metal', 'bs_bass', 'bs_synth2'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Score', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Alarm', bars: 4, off: ['bs_break', 'bs_kick', 'bs_metal', 'bs_bass', 'bs_synth2'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Pursuit', bars: 8, off: [], pat: 'B', fill: true, sweep: 'none' },
                { name: 'Black', bars: 4, off: ['bs_break', 'bs_kick', 'bs_metal', 'bs_bass', 'bs_synth2'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Climax', bars: 4, off: [], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Out', bars: 4, off: ['bs_break', 'bs_kick', 'bs_metal', 'bs_bass', 'bs_synth2', 'bs_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    return list;
})();
