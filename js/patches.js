// js/patches.js - 10 Starter songs / music presets.

import { defaultChannels, freeChannel, degreeToMidi, cleanPatch, defaultStepsData, defaultPianoRollData, defaultBreakData, defaultArpData } from './blocks.js';

function mixer(x, y, levels = []) {
    const channels = defaultChannels();
    channels.forEach((c, i) => { if (levels[i] !== undefined) c.level = levels[i]; });
    return { id: 'mixer_master', type: 'out', x, y, params: { master: 0.82 }, data: { channels } };
}

function roll(id, x, y, key, notes, bars = 1) {
    const base = defaultPianoRollData(key);
    return { id, type: 'pianoroll', x, y, params: { lockKey: 1, pitch: 0 }, data: { bars, notes: notes || base.notes } };
}

function steps(id, x, y, key, steps) {
    const base = defaultStepsData(key);
    return { id, type: 'steps', x, y, params: { pitch: 0, gate: 0.8, accent: 0.5 }, data: { steps: steps || base.steps } };
}

// Build a melodic line from degrees: [[step, len, degree, vel], ...]
function line(key, defs, octave = 0) {
    return defs.map(([s, l, deg, v]) => [s, l, degreeToMidi(key.root, key.scale, deg, octave), v]);
}

// Two bars joined: the second list is offset by one bar (16 sixteenths).
function twoBars(key, a, b, octave = 0) {
    return line(key, a, octave).concat(line(key, b, octave).map(([s, l, m, v]) => [s + 16, l, m, v]));
}

// 16-step pattern from sparse hits: [[step, degree, vel?, slide?, octave?], ...]
// Unlisted steps rest. Degree is resolved in the song key.
function stepHits(key, hits, octave = 0) {
    const rows = Array.from({ length: 16 }, () => [0, degreeToMidi(key.root, key.scale, 0, octave), 0, 0]);
    for (const [s, deg, vel = 0.8, slide = 0, oct = 0] of hits) {
        if (s >= 0 && s < 16) {
            rows[s] = [1, degreeToMidi(key.root, key.scale, deg, octave + oct), vel, slide ? 1 : 0];
        }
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

export const PRESETS = (() => {
    const k1 = { root: 2, scale: 'dorian' };     // D dorian
    const k2 = { root: 0, scale: 'major' };      // C major
    const k3 = { root: 5, scale: 'dorian' };     // F dorian
    const k4 = { root: 9, scale: 'minor' };      // A minor
    const k5 = { root: 2, scale: 'pentatonic' }; // D pentatonic

    const list = [];

    // 1 ------------------------------------------------------------ Jungle Anthem
    {
        const key = k1;
        const melody = line(key, [
            [0, 2, 0, 0.95], [2, 1, 2, 0.75], [3, 1, 4, 0.85], [4, 2, 3, 0.9], [6, 1, 2, 0.75], [7, 1, 1, 0.7],
            [8, 2, 4, 0.95], [10, 1, 5, 0.8], [11, 1, 4, 0.8], [12, 2, 2, 0.85], [14, 1, 3, 0.8], [15, 1, 4, 0.85]
        ]);
        const bassSteps = defaultStepsData(key);
        // driving jungle bass rhythm: steps 0,2,3, 6, 8, 10,11, 14
        bassSteps.steps = bassSteps.steps.map((s, i) => [([0, 2, 3, 6, 8, 10, 11, 14].includes(i) ? 1 : 0), s[1], i === 0 || i === 8 ? 1 : 0.8, 0]);
        const windSteps = { steps: Array.from({ length: 16 }, (_, i) => [(i % 4 === 0 ? 1 : 0), degreeToMidi(key.root, key.scale, i % 4 === 0 ? 0 : (i % 4 === 2 ? 4 : 0), 1), 0.8, 0]) };
        list.push(cleanPatch({
            name: 'Jungle Anthem', bpm: 170, swing: 0.15, key,
            nodes: [
                roll('j_roll', 40, 30, key, melody.slice(0, 8)),
                roll('j_roll_b', 40, 300, key, line(key, [
                    [0, 1, 0, 0.9], [2, 2, 4, 0.95], [4, 1, 3, 0.8], [6, 2, 5, 0.95], [8, 1, 4, 0.85], [10, 2, 6, 0.95], [12, 1, 5, 0.8], [14, 2, 4, 0.9]
                ])),
                steps('j_bass_steps', 40, 590, key, bassSteps.steps),
                { id: 'j_synth', type: 'synth', x: 340, y: 24, params: { voice: 'MONO', wave: 'SQUARE', detune: 0.25, cutoff: 0.58, peak: 0.35, opens: 0.55, pitch: 0, glide: 0.12, attack: 0.01, decay: 0.22, sustain: 0.35, release: 0.18, level: 0.72 } },
                { id: 'j_delay', type: 'delay', x: 650, y: 40, params: { feedback: 0.42, time: 0.31, mix: 0.28 } },
                { id: 'j_bass', type: 'bass', x: 340, y: 330, params: { mode: 'Reese', tone: 0.5, det: 0.35, glide: 0.15, cutoff: 0.62, level: 0.85 } },
                { id: 'j_butter', type: 'butter', x: 650, y: 344, params: { fat: 0.55, mix: 0.7, level: 0.8 } },
                { id: 'j_break', type: 'break', x: 340, y: 606, params: { speed: 1, pitch: 0, crunch: 0.35, level: 0.9 }, data: defaultBreakData() },
                { id: 'j_wind', type: 'wind', x: 650, y: 560, params: { pucker: 0.45, gusts: 0.5, tone: 0.62, pitch: 0, attack: 0.08, release: 0.35, level: 0.7 } },
                { id: 'j_flute', type: 'flute', x: 930, y: 610, params: { tone: 0.65, breath: 0.3, level: 0.72 } },
                mixer(1240, 300, [0.82, 0.8, 0.72, 0.66])
            ],
            wires: [
                { from: 'j_roll', to: 'j_synth', port: 'in' },
                { from: 'j_synth', to: 'j_delay', port: 'in' },
                { from: 'j_delay', to: 'mixer_master', port: 'ch3' },
                { from: 'j_bass_steps', to: 'j_bass', port: 'in' },
                { from: 'j_bass', to: 'j_butter', port: 'in' },
                { from: 'j_butter', to: 'mixer_master', port: 'ch2' },
                { from: 'j_break', to: 'mixer_master', port: 'ch1' },
                { from: 'j_bass_steps', to: 'j_wind', port: 'in' },
                { from: 'j_wind', to: 'j_flute', port: 'in' },
                { from: 'j_flute', to: 'mixer_master', port: 'ch4' }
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
        const melody = line(key, [
            [0, 1, 4, 0.9], [1, 1, 5, 0.8], [2, 2, 6, 0.95], [4, 1, 5, 0.8], [5, 1, 4, 0.8], [6, 2, 2, 0.9],
            [8, 1, 4, 0.9], [9, 1, 6, 0.85], [10, 2, 7, 0.95], [12, 1, 6, 0.85], [13, 1, 5, 0.8], [14, 2, 4, 0.9]
        ]);
        const melodyB = line(key, [
            [0, 2, 7, 0.95], [2, 1, 6, 0.8], [3, 1, 5, 0.8], [4, 2, 4, 0.9], [6, 1, 2, 0.8], [7, 1, 4, 0.85],
            [8, 2, 5, 0.9], [10, 1, 6, 0.85], [11, 1, 7, 0.9], [12, 4, 0, 0.95]
        ]);
        const rollA = roll('c_roll', 40, 40, key, melody);
        rollA.alt = { B: { bars: 1, notes: melodyB } };
        const stepsData = defaultStepsData(key);
        stepsData.steps = stepsData.steps.map((s, i) => [([0, 2, 4, 6, 8, 10, 12, 13, 14].includes(i) ? 1 : 0), s[1], i % 4 === 0 ? 0.95 : 0.78, 0]);
        const arp = { id: 'c_arp', type: 'arp', x: 40, y: 610, params: { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.6 }, data: { notes: [degreeToMidi(key.root, key.scale, 0, 0), degreeToMidi(key.root, key.scale, 2, 0), degreeToMidi(key.root, key.scale, 4, 0), degreeToMidi(key.root, key.scale, 6, 0)] } };
        list.push(cleanPatch({
            name: 'Cyber Chiptune', bpm: 140, swing: 0.06, key,
            nodes: [
                rollA,
                steps('c_steps', 40, 340, key, stepsData.steps),
                arp,
                { id: 'c_pulse', type: 'pulse', x: 340, y: 42, params: { width: 0.25, pitch: 0, level: 0.8 } },
                { id: 'c_delay', type: 'delay', x: 650, y: 52, params: { feedback: 0.38, time: 0.26, mix: 0.26 } },
                { id: 'c_bass', type: 'bass', x: 340, y: 330, params: { mode: 'Square', tone: 0.55, det: 0.05, glide: 0.0, cutoff: 0.62, level: 0.85 } },
                { id: 'c_drive', type: 'drive', x: 650, y: 344, params: { gain: 0.35, tone: 0.6, mix: 0.6 } },
                { id: 'c_wave', type: 'wave', x: 340, y: 600, params: { table: 5, pitch: 12, level: 0.62 } },
                mixer(1240, 300, [0.8, 0.78, 0.62])
            ],
            wires: [
                { from: 'c_roll', to: 'c_pulse', port: 'in' },
                { from: 'c_pulse', to: 'c_delay', port: 'in' },
                { from: 'c_delay', to: 'mixer_master', port: 'ch1' },
                { from: 'c_steps', to: 'c_bass', port: 'in' },
                { from: 'c_bass', to: 'c_drive', port: 'in' },
                { from: 'c_drive', to: 'mixer_master', port: 'ch2' },
                { from: 'c_arp', to: 'c_wave', port: 'in' },
                { from: 'c_wave', to: 'mixer_master', port: 'ch3' }
            ],
            sections: [
                { name: 'Loop', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Answer', bars: 4, off: ['c_arp'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Full', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' }
            ],
            at: 0, playSong: false
        }));
    }

    // 3 ------------------------------------------------------------ Ambient Voids
    {
        const key = k3;
        const padA = roll('a_roll', 40, 40, key, line(key, [
            [0, 6, 0, 0.8], [6, 2, 2, 0.7], [8, 6, 4, 0.82], [14, 2, 5, 0.7]
        ], 0));
        padA.data.bars = 1;
        const padB = roll('a_roll2', 40, 350, key, line(key, [
            [0, 4, 3, 0.72], [4, 4, 5, 0.76], [8, 4, 4, 0.7], [12, 4, 2, 0.74]
        ], -1));
        list.push(cleanPatch({
            name: 'Ambient Voids', bpm: 65, swing: 0, key,
            nodes: [
                padA, padB,
                { id: 'a_pad', type: 'pad', x: 340, y: 24, params: { mode: 'CHOIR', bright: 0.42, spread: 0.75, motion: 0.5, shimmer: 0.5, pitch: 0, attack: 1.4, release: 2.8, level: 0.78 } },
                { id: 'a_reverb', type: 'reverb', x: 650, y: 40, params: { length: 0.85, dark: 0.55, mix: 0.55 } },
                { id: 'a_pad2', type: 'pad', x: 340, y: 320, params: { mode: 'WARM', bright: 0.35, spread: 0.65, motion: 0.45, shimmer: 0.25, pitch: 0, attack: 1.8, release: 3.2, level: 0.72 } },
                { id: 'a_delay', type: 'delay', x: 650, y: 366, params: { feedback: 0.55, time: 0.52, mix: 0.4 } },
                { id: 'a_reverb2', type: 'reverb', x: 930, y: 370, params: { length: 0.7, dark: 0.45, mix: 0.45 } },
                { id: 'a_wind', type: 'wind', x: 340, y: 630, params: { pucker: 0.55, gusts: 0.7, tone: 0.5, pitch: -5, attack: 0.8, release: 2.0, level: 0.55 } },
                { id: 'a_lfo', type: 'lfo', x: 660, y: 660, params: { rate: 0.25, depth: 0.6, shape: 'SINE' } },
                mixer(1250, 250, [0.78, 0.72, 0.4])
            ],
            wires: [
                { from: 'a_roll', to: 'a_pad', port: 'in' },
                { from: 'a_pad', to: 'a_reverb', port: 'in' },
                { from: 'a_reverb', to: 'mixer_master', port: 'ch1' },
                { from: 'a_roll2', to: 'a_pad2', port: 'in' },
                { from: 'a_pad2', to: 'a_delay', port: 'in' },
                { from: 'a_delay', to: 'a_reverb2', port: 'in' },
                { from: 'a_reverb2', to: 'mixer_master', port: 'ch2' },
                { from: 'a_wind', to: 'mixer_master', port: 'ch3' },
                { from: 'a_lfo', to: 'a_wind', port: 'p:pucker' }
            ],
            sections: [
                { name: 'Drift', bars: 8, off: [], pat: 'A', fill: false, sweep: 'fade-in' },
                { name: 'Deep', bars: 8, off: ['a_wind'], pat: 'A', fill: false, sweep: 'none' }
            ],
            at: 0, playSong: false
        }));
    }

    // 4 ------------------------------------------------------------ 8-Bit Breakbeat
    {
        const key = k4;
        const melody = line(key, [
            [0, 2, 0, 0.9], [2, 1, 2, 0.75], [3, 1, 4, 0.8], [4, 2, 3, 0.85], [6, 1, 2, 0.75], [7, 1, 1, 0.7],
            [8, 2, 4, 0.9], [10, 2, 5, 0.95], [12, 1, 4, 0.8], [13, 1, 3, 0.8], [14, 2, 2, 0.86]
        ]);
        const arpNotes = [degreeToMidi(key.root, key.scale, 0, 0), degreeToMidi(key.root, key.scale, 2, 0), degreeToMidi(key.root, key.scale, 4, 0), degreeToMidi(key.root, key.scale, 6, 0)];
        list.push(cleanPatch({
            name: '8-Bit Breakbeat', bpm: 160, swing: 0.1, key,
            nodes: [
                roll('b_roll', 40, 40, key, melody),
                roll('b_roll2', 40, 320, key, line(key, [
                    [0, 4, 0, 0.75], [4, 4, 3, 0.8], [8, 4, 4, 0.8], [12, 4, 2, 0.78]
                ], -1)),
                { id: 'b_arp', type: 'arp', x: 40, y: 600, params: { mode: 'Up', rate: '1/16', octaves: 1, gate: 0.55 }, data: { notes: arpNotes } },
                { id: 'b_kick', type: 'noise', x: 340, y: 30, params: { mode: 'Kick', tone: 0.35, decay: 0.28, level: 0.95 } },
                { id: 'b_snare', type: 'noise', x: 340, y: 286, params: { mode: 'Snare', tone: 0.6, decay: 0.2, level: 0.82 } },
                { id: 'b_hat', type: 'noise', x: 340, y: 542, params: { mode: 'Hat', tone: 0.75, decay: 0.06, level: 0.55 } },
                { id: 'b_synth', type: 'synth', x: 650, y: 30, params: { voice: 'POLY', wave: 'TRI', detune: 0.12, cutoff: 0.55, peak: 0.2, opens: 0.45, pitch: 0, glide: 0, attack: 0.01, decay: 0.25, sustain: 0.45, release: 0.22, level: 0.66 } },
                { id: 'b_bass', type: 'bass', x: 650, y: 350, params: { mode: 'Square', tone: 0.5, det: 0, glide: 0, cutoff: 0.6, level: 0.9 } },
                { id: 'b_wave', type: 'wave', x: 650, y: 606, params: { table: 2, pitch: 12, level: 0.55 } },
                mixer(1250, 260, [0.82, 0.72, 0.5, 0.62, 0.86])
            ],
            wires: [
                { from: 'b_kick', to: 'mixer_master', port: 'ch1' },
                { from: 'b_snare', to: 'mixer_master', port: 'ch2' },
                { from: 'b_hat', to: 'mixer_master', port: 'ch3' },
                { from: 'b_roll', to: 'b_synth', port: 'in' },
                { from: 'b_synth', to: 'mixer_master', port: 'ch4' },
                { from: 'b_roll2', to: 'b_bass', port: 'in' },
                { from: 'b_bass', to: 'mixer_master', port: 'ch5' },
                { from: 'b_arp', to: 'b_wave', port: 'in' },
                { from: 'b_wave', to: 'mixer_master', port: 'ch6' }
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
        const melody = line(key, [
            [0, 3, 0, 0.85], [3, 1, 2, 0.75], [4, 2, 4, 0.9], [6, 2, 2, 0.78], [8, 3, 5, 0.9], [11, 1, 4, 0.78],
            [12, 2, 2, 0.8], [14, 2, 0, 0.78]
        ]);
        const arpNotes = [degreeToMidi(key.root, key.scale, 0, 0), degreeToMidi(key.root, key.scale, 2, 0), degreeToMidi(key.root, key.scale, 4, 0), degreeToMidi(key.root, key.scale, 6, 0), degreeToMidi(key.root, key.scale, 8, 12)];
        list.push(cleanPatch({
            name: 'Neon Rain', bpm: 125, swing: 0.04, key,
            nodes: [
                { id: 'r_arp', type: 'arp', x: 40, y: 40, params: { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.6 }, data: { notes: arpNotes } },
                roll('r_roll', 40, 320, key, melody),
                { id: 'r_wave', type: 'wave', x: 340, y: 44, params: { table: 7, pitch: 12, level: 0.6 } },
                { id: 'r_delay', type: 'delay', x: 650, y: 56, params: { feedback: 0.52, time: 0.36, mix: 0.4 } },
                { id: 'r_synth', type: 'synth', x: 340, y: 290, params: { voice: 'MONO', wave: 'SAW', detune: 0.3, cutoff: 0.42, peak: 0.3, opens: 0.5, pitch: 0, glide: 0.1, attack: 0.03, decay: 0.35, sustain: 0.5, release: 0.3, level: 0.7 } },
                { id: 'r_reverb', type: 'reverb', x: 650, y: 366, params: { length: 0.72, dark: 0.5, mix: 0.42 } },
                { id: 'r_chord', type: 'chord', x: 40, y: 600, params: { degree: 0, rhythm: 'HALF', gate: 0.85, level: 0.8 } },
                { id: 'r_pad', type: 'pad', x: 340, y: 600, params: { mode: 'GLASS', bright: 0.5, spread: 0.7, motion: 0.35, shimmer: 0.55, pitch: 0, attack: 0.7, release: 1.6, level: 0.62 } },
                { id: 'r_heart', type: 'heart', x: 650, y: 660, params: { rate: 1, depth: 0.5 } },
                mixer(1020, 190, [0.7, 0.72, 0.68, 0.6])
            ],
            wires: [
                { from: 'r_arp', to: 'r_wave', port: 'in' },
                { from: 'r_wave', to: 'r_delay', port: 'in' },
                { from: 'r_delay', to: 'mixer_master', port: 'ch1' },
                { from: 'r_roll', to: 'r_synth', port: 'in' },
                { from: 'r_synth', to: 'r_reverb', port: 'in' },
                { from: 'r_reverb', to: 'mixer_master', port: 'ch2' },
                { from: 'r_chord', to: 'r_pad', port: 'in' },
                { from: 'r_pad', to: 'mixer_master', port: 'ch3' },
                { from: 'r_heart', to: 'r_synth', port: 'p:cutoff' }
            ],
            sections: [
                { name: 'Rain', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Storm', bars: 4, off: ['r_pad'], pat: 'A', fill: false, sweep: 'lp-in' }
            ],
            at: 0, playSong: false
        }));
    }

    // 6 ------------------------------------------------------------ Temple Of Rings
    {
        // E phrygian — ritual acid / broken-beat groove.
        const key = { root: 4, scale: 'phrygian' };
        const brk = { id: 'tr_break', type: 'break', x: 20, y: 20, params: { speed: 1, pitch: 0, crunch: 0.42, level: 0.86 }, data: { slices: [0, 1, 2, 3, 0, 4, 2, 5, 0, 1, 6, 3, 4, 7, 2, 1] } };
        brk.alt = {
            B: { slices: [0, 2, 1, 2, 0, 2, 3, 2, 0, 2, 1, 2, 5, 4, 7, 2] },
            C: { slices: [0, 2, 0, 2, 1, 0, 2, 3, 0, 2, 0, 2, 1, 4, 7, 2] },
            D: { slices: [0, 0, 2, 1, 0, 0, 2, 3, 0, 0, 4, 1, 5, 5, 7, 4] }
        };
        const bassSteps = steps('tr_steps', 20, 210, key, stepHits(key, [
            [0, 0, 0.95, 0], [2, 0, 0.75, 0], [3, 1, 0.85, 1], [5, 0, 0.8, 0], [6, 0, 0.85, 1], [8, 2, 0.9, 0],
            [10, 0, 0.8, 0], [11, 1, 0.8, 1], [13, 0, 0.82, 0], [14, 4, 0.85, 0], [15, 2, 0.78, 1]
        ], -1));
        bassSteps.alt = {
            B: { steps: stepHits(key, [[0, 0, 1, 0], [1, 0, 0.7, 1], [2, 0, 0.75, 0], [4, 4, 0.9, 1], [6, 2, 0.8, 0], [8, 0, 0.95, 0], [9, 0, 0.7, 0], [10, 1, 0.85, 1], [12, 4, 0.85, 0], [14, 2, 0.8, 1], [15, 0, 0.78, 0]], -1) },
            C: { steps: stepHits(key, [[0, 0, 0.95, 0], [3, 0, 0.75, 1], [6, 2, 0.85, 0], [8, 0, 0.9, 0], [11, 4, 0.85, 1], [14, 1, 0.8, 0]], -1) },
            D: { steps: stepHits(key, [[0, 4, 0.9, 0], [2, 4, 0.75, 0], [3, 2, 0.8, 1], [4, 0, 0.9, 0], [6, 0, 0.8, 0], [8, 4, 0.9, 1], [10, 2, 0.8, 0], [11, 0, 0.8, 0], [12, 1, 0.85, 1], [14, 4, 0.85, 0], [15, 2, 0.78, 0]], -1) }
        };
        const arp = { id: 'tr_arp', type: 'arp', x: 20, y: 400, params: { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.55 }, data: { notes: arpNotes(key, [0, 2, 4, 6, 8]) } };
        arp.alt = {
            B: { notes: arpNotes(key, [0, 1, 4, 6, 8]) },
            C: { notes: arpNotes(key, [0, 2, 4, 7]) },
            D: { notes: arpNotes(key, [0, 3, 4, 6, 8]) }
        };
        const wave = { id: 'tr_wave', type: 'wave', x: 268, y: 490, params: { table: 6, pitch: 12, level: 0.58 } };
        wave.alt = {
            B: { table: tableOf([14, 13, 11, 8, 5, 3, 2, 3, 5, 8, 11, 13]) },
            C: { table: [15, 15, 15, 15, 15, 15, 15, 15, 0, 0, 0, 0, 0, 0, 0, 0, 15, 15, 15, 15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
            D: { table: tableOf([3, 5, 8, 12, 15, 12, 8, 5, 3, 2, 4, 6]) }
        };
        const keys = { id: 'tr_keys', type: 'keys', x: 20, y: 620, params: { root: 0, voice: '7TH', gate: 0.55, level: 0.68 } };
        const trRoll = roll('tr_roll', 268, 680, key, twoBars(key, [
            [0, 2, 4, 0.85], [2, 1, 5, 0.78], [3, 1, 4, 0.8], [4, 2, 2, 0.85], [6, 2, 1, 0.8], [8, 2, 0, 0.9], [10, 1, 1, 0.78], [11, 1, 2, 0.8], [12, 3, 4, 0.88], [15, 1, 5, 0.8]
        ], [
            [0, 2, 4, 0.85], [2, 1, 6, 0.8], [3, 1, 5, 0.78], [4, 2, 4, 0.85], [6, 1, 2, 0.8], [7, 1, 1, 0.78], [8, 3, 0, 0.9], [11, 1, 1, 0.78], [12, 2, 2, 0.82], [14, 2, 4, 0.86]
        ]), 2);
        trRoll.alt = {
            B: { bars: 2, notes: twoBars(key, [[0, 2, 0, 0.86], [2, 2, 2, 0.8], [4, 1, 4, 0.84], [5, 1, 6, 0.84], [6, 2, 4, 0.82], [8, 2, 2, 0.82], [10, 1, 1, 0.78], [11, 1, 2, 0.8], [12, 2, 4, 0.86], [14, 2, 5, 0.84]], [[0, 2, 6, 0.88], [2, 1, 5, 0.8], [3, 1, 4, 0.8], [4, 2, 2, 0.84], [6, 2, 4, 0.82], [8, 2, 6, 0.86], [10, 1, 5, 0.8], [11, 1, 4, 0.8], [12, 4, 2, 0.84]]) },
            C: { bars: 1, notes: line(key, [[0, 4, 4, 0.82], [4, 2, 5, 0.8], [6, 2, 4, 0.82], [8, 4, 2, 0.84], [12, 2, 1, 0.78], [14, 2, 0, 0.84]]) },
            D: { bars: 2, notes: twoBars(key, [[0, 1, 4, 0.84], [1, 1, 5, 0.78], [2, 1, 6, 0.84], [3, 2, 7, 0.88], [5, 1, 6, 0.78], [6, 1, 5, 0.8], [7, 1, 4, 0.82], [8, 2, 2, 0.84], [10, 1, 4, 0.8], [11, 1, 2, 0.78], [12, 2, 1, 0.8], [14, 2, 2, 0.84]], [[0, 1, 7, 0.86], [1, 1, 8, 0.82], [2, 2, 6, 0.84], [4, 1, 5, 0.8], [5, 1, 4, 0.8], [6, 2, 2, 0.82], [8, 3, 4, 0.86], [11, 1, 5, 0.8], [12, 2, 6, 0.84], [14, 2, 4, 0.84]]) }
        };
        list.push(cleanPatch({
            name: 'Temple Of Rings', bpm: 102, swing: 0.12, key,
            nodes: [
                brk, bassSteps, arp, keys, trRoll, wave,
                { id: 'tr_drive', type: 'drive', x: 268, y: 20, params: { gain: 0.42, tone: 0.58, mix: 0.55 } },
                { id: 'tr_bass', type: 'bass', x: 268, y: 210, params: { mode: 'Acid', tone: 0.62, det: 0.12, glide: 0.2, cutoff: 0.5, level: 0.82 } },
                { id: 'tr_filter', type: 'filter', x: 516, y: 350, params: { mode: 'LP', cutoff: 0.52, res: 0.42, mix: 0.94 } },
                { id: 'tr_bitcrush', type: 'bitcrush', x: 516, y: 562, params: { bits: 6, rate: 0.42, mix: 0.55 } },
                { id: 'tr_delay', type: 'delay', x: 764, y: 570, params: { feedback: 0.44, time: 0.24, mix: 0.3 } },
                { id: 'tr_synth', type: 'synth', x: 516, y: 20, params: { voice: 'POLY', wave: 'SQUARE', detune: 0.18, cutoff: 0.42, peak: 0.32, opens: 0.55, pitch: 0, glide: 0, attack: 0.02, decay: 0.4, sustain: 0.4, release: 0.35, level: 0.64 } },
                { id: 'tr_reverb', type: 'reverb', x: 1012, y: 20, params: { length: 0.72, dark: 0.5, mix: 0.4 } },
                { id: 'tr_wind', type: 'wind', x: 764, y: 20, params: { pucker: 0.5, gusts: 0.6, tone: 0.58, pitch: 0, attack: 0.1, release: 0.5, level: 0.6 } },
                { id: 'tr_harmonica', type: 'harmonica', x: 764, y: 350, params: { cup: 0.55, reed: 0.5, level: 0.72 } },
                { id: 'tr_crackle', type: 'noise', x: 1012, y: 200, params: { mode: 'Crackle', tone: 0.6, decay: 0.3, level: 0.34 } },
                { id: 'tr_siren', type: 'noise', x: 1012, y: 410, params: { mode: 'Siren', tone: 0.5, decay: 0.85, level: 0.34 } },
                { id: 'tr_env', type: 'envelope', x: 1260, y: 20, params: { attack: 0.03, decay: 0.35, depth: 0.5 } },
                { id: 'tr_lfo', type: 'lfo', x: 1260, y: 226, params: { rate: 0.4, depth: 0.35, shape: 'TRI' } },
                { id: 'tr_rand', type: 'random', x: 1260, y: 432, params: { rate: 2.5, smooth: 0.4, depth: 0.38 } },
                { id: 'tr_heart', type: 'heart', x: 1260, y: 610, params: { rate: 1, depth: 0.35 } },
                mixer(1510, 282, [0.84, 0.82, 0.62, 0.63, 0.7, 0.42, 0.4])
            ],
            wires: [
                { from: 'tr_break', to: 'tr_drive', port: 'in' }, { from: 'tr_drive', to: 'mixer_master', port: 'ch1' },
                { from: 'tr_steps', to: 'tr_bass', port: 'in' }, { from: 'tr_bass', to: 'tr_filter', port: 'in' }, { from: 'tr_filter', to: 'mixer_master', port: 'ch2' },
                { from: 'tr_arp', to: 'tr_wave', port: 'in' }, { from: 'tr_wave', to: 'tr_bitcrush', port: 'in' }, { from: 'tr_bitcrush', to: 'tr_delay', port: 'in' }, { from: 'tr_delay', to: 'mixer_master', port: 'ch3' },
                { from: 'tr_keys', to: 'tr_synth', port: 'in' }, { from: 'tr_synth', to: 'tr_reverb', port: 'in' }, { from: 'tr_reverb', to: 'mixer_master', port: 'ch4' },
                { from: 'tr_roll', to: 'tr_wind', port: 'in' }, { from: 'tr_wind', to: 'tr_harmonica', port: 'in' }, { from: 'tr_harmonica', to: 'mixer_master', port: 'ch5' },
                { from: 'tr_crackle', to: 'mixer_master', port: 'ch6' }, { from: 'tr_siren', to: 'mixer_master', port: 'ch7' },
                { from: 'tr_env', to: 'tr_filter', port: 'p:cutoff' },
                { from: 'tr_lfo', to: 'tr_synth', port: 'p:cutoff' },
                { from: 'tr_rand', to: 'tr_bitcrush', port: 'p:rate' },
                { from: 'tr_heart', to: 'tr_delay', port: 'p:mix' }
            ],
            sections: [
                { name: 'Rite', bars: 4, off: ['tr_break', 'tr_bass', 'tr_synth', 'tr_crackle', 'tr_siren'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Parade', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Invoke', bars: 4, off: ['tr_siren'], pat: 'B', fill: false, sweep: 'lp-out' },
                { name: 'Possess', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Exit', bars: 4, off: ['tr_break', 'tr_bass', 'tr_crackle'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 7 ------------------------------------------------------------ Glass Orchard
    {
        // B minor — dream-pop bells, glass pad, kazoo lead.
        const key = { root: 11, scale: 'minor' };
        const chord = { id: 'go_chord', type: 'chord', x: 20, y: 300, params: { degree: 0, rhythm: 'HALF', gate: 0.8, level: 0.66 } };
        const arp = { id: 'go_arp', type: 'arp', x: 20, y: 20, params: { mode: 'Up-Down', rate: '1/8', octaves: 2, gate: 0.72 }, data: { notes: arpNotes(key, [0, 2, 4, 6, 8]) } };
        arp.alt = {
            B: { notes: arpNotes(key, [0, 2, 4, 6, 10]) },
            C: { notes: arpNotes(key, [0, 4, 2, 6, 8]) },
            D: { notes: arpNotes(key, [0, 2, 4, 7, 9]) }
        };
        const wave = { id: 'go_wave', type: 'wave', x: 290, y: 20, params: { table: 7, pitch: 12, level: 0.58 } };
        wave.alt = {
            B: { table: tableOf([10, 13, 15, 14, 11, 8, 5, 3, 2, 3, 5, 8]) },
            C: { table: tableOf([15, 10, 15, 10, 15, 10, 5, 5, 2, 2, 1, 1]) },
            D: { table: tableOf([4, 7, 11, 14, 15, 14, 11, 7]) }
        };
        const keys = { id: 'go_keys', type: 'keys', x: 20, y: 590, params: { root: 0, voice: 'TRIAD', gate: 0.62, level: 0.68 } };
        const goRoll = roll('go_roll', 560, 590, key, twoBars(key, [
            [0, 3, 4, 0.85], [3, 1, 5, 0.78], [4, 2, 6, 0.86], [6, 2, 4, 0.8], [8, 3, 2, 0.82], [11, 1, 1, 0.76], [12, 2, 2, 0.8], [14, 2, 4, 0.84]
        ], [
            [0, 3, 7, 0.9], [3, 1, 6, 0.78], [4, 2, 5, 0.82], [6, 2, 4, 0.8], [8, 2, 2, 0.82], [10, 1, 1, 0.76], [11, 1, 2, 0.78], [12, 4, 0, 0.86]
        ]), 2);
        goRoll.alt = {
            B: { bars: 2, notes: twoBars(key, [[0, 2, 0, 0.86], [2, 1, 2, 0.76], [3, 1, 4, 0.82], [4, 3, 5, 0.86], [7, 1, 4, 0.78], [8, 2, 2, 0.8], [10, 2, 4, 0.84], [12, 2, 6, 0.88], [14, 2, 5, 0.82]], [[0, 2, 4, 0.86], [2, 2, 6, 0.84], [4, 2, 7, 0.9], [6, 1, 6, 0.78], [7, 1, 5, 0.78], [8, 3, 4, 0.86], [11, 1, 2, 0.76], [12, 2, 1, 0.78], [14, 2, 2, 0.82]]) },
            C: { bars: 1, notes: line(key, [[0, 6, 2, 0.78], [6, 2, 4, 0.8], [8, 6, 5, 0.82], [14, 2, 4, 0.76]]) },
            D: { bars: 2, notes: twoBars(key, [[0, 1, 4, 0.82], [1, 1, 5, 0.76], [2, 1, 6, 0.82], [3, 2, 7, 0.88], [5, 1, 6, 0.76], [6, 1, 5, 0.78], [7, 1, 4, 0.8], [8, 2, 2, 0.84], [10, 1, 4, 0.8], [11, 1, 2, 0.76], [12, 2, 1, 0.8], [14, 2, 2, 0.84]], [[0, 1, 7, 0.86], [1, 1, 8, 0.82], [2, 2, 6, 0.84], [4, 1, 5, 0.78], [5, 1, 4, 0.8], [6, 2, 2, 0.82], [8, 3, 4, 0.86], [11, 1, 5, 0.78], [12, 2, 6, 0.82], [14, 2, 4, 0.84]]) }
        };
        const bassRoll = roll('go_roll2', 830, 300, key, line(key, [
            [0, 3, 0, 0.9], [3, 2, 0, 0.8], [6, 1, 4, 0.82], [8, 2, 0, 0.88], [10, 2, 6, 0.8], [12, 2, 4, 0.82], [14, 1, 2, 0.8], [15, 1, 0, 0.78]
        ], -1));
        bassRoll.alt = {
            B: { bars: 1, notes: line(key, [[0, 2, 0, 0.9], [2, 2, 0, 0.8], [4, 3, 4, 0.84], [8, 2, 0, 0.88], [10, 1, 2, 0.8], [11, 1, 4, 0.82], [12, 2, 6, 0.84], [14, 2, 4, 0.8]], -1) },
            C: { bars: 1, notes: line(key, [[0, 6, 0, 0.85], [6, 2, 2, 0.8], [8, 6, 0, 0.86], [14, 2, 4, 0.8]], -1) },
            D: { bars: 1, notes: line(key, [[0, 2, 0, 0.9], [2, 1, 1, 0.78], [3, 1, 2, 0.8], [4, 2, 3, 0.82], [6, 2, 4, 0.84], [8, 2, 0, 0.88], [10, 1, 5, 0.8], [11, 1, 4, 0.8], [12, 2, 2, 0.82], [14, 2, 1, 0.78]], -1) }
        };
        list.push(cleanPatch({
            name: 'Glass Orchard', bpm: 92, swing: 0.08, key,
            nodes: [
                arp, wave, chord, keys, goRoll, bassRoll,
                { id: 'go_filter', type: 'filter', x: 560, y: 20, params: { mode: 'BP', cutoff: 0.56, res: 0.3, mix: 0.85 } },
                { id: 'go_delay', type: 'delay', x: 830, y: 20, params: { feedback: 0.46, time: 0.3, mix: 0.34 } },
                { id: 'go_pad', type: 'pad', x: 290, y: 300, params: { mode: 'GLASS', bright: 0.55, spread: 0.72, motion: 0.45, shimmer: 0.6, pitch: 0, attack: 1, release: 2.4, level: 0.62 } },
                { id: 'go_reverb', type: 'reverb', x: 560, y: 300, params: { length: 0.78, dark: 0.48, mix: 0.44 } },
                { id: 'go_synth', type: 'synth', x: 290, y: 590, params: { voice: 'POLY', wave: 'TRI', detune: 0.18, cutoff: 0.52, peak: 0.28, opens: 0.5, pitch: 0, glide: 0, attack: 0.03, decay: 0.35, sustain: 0.45, release: 0.3, level: 0.64 } },
                { id: 'go_wind', type: 'wind', x: 830, y: 590, params: { pucker: 0.48, gusts: 0.55, tone: 0.6, pitch: 0, attack: 0.12, release: 0.6, level: 0.58 } },
                { id: 'go_kazoo', type: 'kazoo', x: 1100, y: 590, params: { buzz: 0.62, tone: 0.56, level: 0.68 } },
                { id: 'go_bass', type: 'bass', x: 1100, y: 300, params: { mode: '808', tone: 0.32, det: 0.1, glide: 0.28, cutoff: 0.52, level: 0.86 } },
                { id: 'go_kick', type: 'noise', x: 1100, y: 20, params: { mode: 'Kick', tone: 0.35, decay: 0.3, level: 0.8 } },
                { id: 'go_hat', type: 'noise', x: 1370, y: 590, params: { mode: 'Hat', tone: 0.7, decay: 0.06, level: 0.42 } },
                { id: 'go_lfo', type: 'lfo', x: 1370, y: 30, params: { rate: 0.35, depth: 0.45, shape: 'SINE' } },
                { id: 'go_pslide', type: 'pitchslide', x: 1370, y: 320, params: { time: 0.4, depth: 0.22 } },
                { id: 'go_rand', type: 'random', x: 1640, y: 20, params: { rate: 1.5, smooth: 0.5, depth: 0.32 } },
                { id: 'go_heart', type: 'heart', x: 1640, y: 590, params: { rate: 1, depth: 0.35 } },
                mixer(1690, 250, [0.68, 0.62, 0.64, 0.7, 0.86, 0.78, 0.46])
            ],
            wires: [
                { from: 'go_chord', to: 'go_pad', port: 'in' }, { from: 'go_pad', to: 'go_reverb', port: 'in' }, { from: 'go_reverb', to: 'mixer_master', port: 'ch1' },
                { from: 'go_arp', to: 'go_wave', port: 'in' }, { from: 'go_wave', to: 'go_filter', port: 'in' }, { from: 'go_filter', to: 'go_delay', port: 'in' }, { from: 'go_delay', to: 'mixer_master', port: 'ch2' },
                { from: 'go_keys', to: 'go_synth', port: 'in' }, { from: 'go_synth', to: 'mixer_master', port: 'ch3' },
                { from: 'go_roll', to: 'go_wind', port: 'in' }, { from: 'go_wind', to: 'go_kazoo', port: 'in' }, { from: 'go_kazoo', to: 'mixer_master', port: 'ch4' },
                { from: 'go_roll2', to: 'go_bass', port: 'in' }, { from: 'go_bass', to: 'mixer_master', port: 'ch5' },
                { from: 'go_kick', to: 'mixer_master', port: 'ch6' }, { from: 'go_hat', to: 'mixer_master', port: 'ch7' },
                { from: 'go_lfo', to: 'go_filter', port: 'p:cutoff' },
                { from: 'go_rand', to: 'go_pad', port: 'p:shimmer' },
                { from: 'go_pslide', to: 'go_synth', port: 'p:pitch' },
                { from: 'go_heart', to: 'go_bass', port: 'p:cutoff' }
            ],
            sections: [
                { name: 'Bloom', bars: 4, off: ['go_kick', 'go_hat', 'go_bass', 'go_synth'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Orchard', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Hush', bars: 4, off: ['go_kick', 'go_hat', 'go_bass'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Glitter', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Echo', bars: 4, off: ['go_kick', 'go_hat', 'go_synth'], pat: 'D', fill: false, sweep: 'lp-out' },
                { name: 'Drift', bars: 4, off: ['go_kick', 'go_hat', 'go_bass', 'go_synth'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 8 ------------------------------------------------------------ Clockwork Bazaar
    {
        // G harmonic minor — breakcore bazaar: fast arps, FM bass, pulse lead.
        const key = { root: 7, scale: 'harmonic' };
        const brk = { id: 'cb_break', type: 'break', x: 800, y: 20, params: { speed: 1, pitch: 0, crunch: 0.42, level: 0.86 }, data: { slices: [0, 2, 1, 3, 0, 4, 2, 7, 0, 1, 5, 3, 4, 6, 2, 1] } };
        brk.alt = {
            B: { slices: [0, 1, 2, 1, 0, 1, 3, 1, 0, 1, 2, 1, 5, 4, 7, 3] },
            C: { slices: [0, 3, 2, 3, 0, 5, 2, 5, 0, 3, 2, 3, 6, 7, 4, 5] },
            D: { slices: [0, 0, 1, 0, 2, 0, 1, 3, 0, 0, 1, 0, 5, 2, 7, 4] }
        };
        const lead = roll('cb_roll', 20, 20, key, twoBars(key, [
            [0, 1, 4, 0.85], [1, 1, 5, 0.8], [2, 2, 6, 0.88], [4, 1, 7, 0.9], [5, 1, 6, 0.8], [6, 2, 5, 0.82], [8, 1, 4, 0.85], [9, 1, 3, 0.8], [10, 2, 2, 0.84], [12, 1, 1, 0.8], [13, 1, 2, 0.82], [14, 2, 4, 0.86]
        ], [
            [0, 1, 7, 0.9], [1, 1, 8, 0.84], [2, 2, 9, 0.9], [4, 1, 10, 0.86], [5, 1, 9, 0.8], [6, 2, 8, 0.84], [8, 1, 7, 0.88], [9, 1, 6, 0.82], [10, 2, 5, 0.84], [12, 2, 4, 0.86], [14, 1, 6, 0.84], [15, 1, 7, 0.88]
        ]), 2);
        lead.alt = {
            B: { bars: 2, notes: twoBars(key, [[0, 2, 7, 0.88], [2, 1, 6, 0.8], [3, 1, 5, 0.8], [4, 2, 4, 0.86], [6, 1, 5, 0.8], [7, 1, 6, 0.82], [8, 2, 7, 0.88], [10, 2, 4, 0.82], [12, 2, 6, 0.86], [14, 2, 4, 0.84]], [[0, 2, 4, 0.86], [2, 1, 5, 0.8], [3, 1, 6, 0.82], [4, 2, 7, 0.9], [6, 2, 8, 0.84], [8, 2, 9, 0.9], [10, 1, 8, 0.82], [11, 1, 7, 0.82], [12, 2, 6, 0.85], [14, 2, 4, 0.84]]) },
            C: { bars: 1, notes: line(key, [[0, 2, 4, 0.85], [2, 2, 7, 0.86], [4, 2, 6, 0.84], [6, 2, 5, 0.82], [8, 1, 4, 0.84], [9, 1, 3, 0.8], [10, 2, 2, 0.82], [12, 2, 4, 0.86], [14, 2, 7, 0.88]]) },
            D: { bars: 2, notes: twoBars(key, [[0, 1, 7, 0.88], [1, 1, 6, 0.8], [2, 1, 5, 0.82], [3, 2, 4, 0.86], [5, 1, 5, 0.8], [6, 1, 6, 0.82], [7, 1, 7, 0.86], [8, 2, 8, 0.86], [10, 1, 7, 0.82], [11, 1, 6, 0.8], [12, 2, 5, 0.84], [14, 2, 4, 0.86]], [[0, 1, 4, 0.86], [1, 1, 5, 0.8], [2, 1, 6, 0.84], [3, 2, 7, 0.88], [5, 1, 8, 0.84], [6, 1, 9, 0.86], [7, 1, 10, 0.88], [8, 2, 9, 0.86], [10, 2, 8, 0.84], [12, 2, 6, 0.84], [14, 2, 5, 0.84]]) }
        };
        const bassRow = steps('cb_steps', 20, 300, key, stepHits(key, [[0, 0, 0.95, 0], [1, 0, 0.75, 1], [2, 0, 0.8, 0], [4, 2, 0.88, 1], [5, 0, 0.8, 0], [6, 0, 0.82, 0], [8, 0, 0.95, 0], [9, 0, 0.75, 1], [10, 4, 0.86, 0], [12, 3, 0.86, 1], [13, 2, 0.8, 0], [14, 0, 0.84, 0], [15, 1, 0.8, 1]], -1));
        bassRow.alt = {
            B: { steps: stepHits(key, [[0, 0, 0.95, 0], [3, 0, 0.8, 1], [4, 2, 0.85, 0], [6, 4, 0.86, 0], [8, 0, 0.92, 0], [11, 0, 0.8, 0], [12, 3, 0.86, 1], [14, 2, 0.82, 0], [15, 4, 0.84, 1]], -1) },
            C: { steps: stepHits(key, [[0, 0, 0.95, 0], [2, 0, 0.8, 0], [4, 4, 0.85, 1], [6, 2, 0.82, 0], [8, 0, 0.93, 0], [10, 2, 0.84, 0], [12, 1, 0.84, 1], [14, 4, 0.86, 0]], -1) },
            D: { steps: stepHits(key, [[0, 4, 0.9, 0], [1, 4, 0.76, 0], [2, 2, 0.82, 1], [3, 0, 0.84, 0], [4, 0, 0.9, 1], [6, 3, 0.84, 0], [8, 4, 0.9, 0], [9, 4, 0.76, 0], [10, 2, 0.82, 1], [11, 0, 0.84, 0], [12, 0, 0.9, 0], [14, 1, 0.84, 1], [15, 2, 0.8, 0]], -1) }
        };
        const arp = { id: 'cb_arp', type: 'arp', x: 540, y: 300, params: { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.55 }, data: { notes: arpNotes(key, [0, 2, 4, 6, 7]) } };
        arp.alt = {
            B: { notes: arpNotes(key, [0, 1, 2, 4, 6]) },
            C: { notes: arpNotes(key, [0, 2, 5, 7, 9]) },
            D: { notes: arpNotes(key, [0, 3, 4, 6, 7]) }
        };
        const wave = { id: 'cb_wave', type: 'wave', x: 800, y: 300, params: { table: 9, pitch: 12, level: 0.56 } };
        wave.alt = {
            B: { table: tableOf([12, 15, 12, 8, 4, 2, 4, 8, 12, 15, 12, 8]) },
            C: { table: tableOf([2, 5, 9, 13, 15, 13, 9, 5]) },
            D: { table: [15, 14, 12, 9, 6, 3, 1, 0, 0, 1, 3, 6, 9, 12, 14, 15, 15, 14, 12, 9, 6, 3, 1, 0, 0, 1, 3, 6, 9, 12, 14, 15] }
        };
        list.push(cleanPatch({
            name: 'Clockwork Bazaar', bpm: 148, swing: 0.07, key,
            nodes: [
                lead, bassRow, arp, wave, brk,
                { id: 'cb_pulse', type: 'pulse', x: 280, y: 20, params: { width: 0.34, pitch: 0, level: 0.72 } },
                { id: 'cb_delay', type: 'delay', x: 540, y: 20, params: { feedback: 0.36, time: 0.22, mix: 0.24 } },
                { id: 'cb_drive', type: 'drive', x: 1060, y: 20, params: { gain: 0.42, tone: 0.58, mix: 0.55 } },
                { id: 'cb_bass', type: 'bass', x: 280, y: 300, params: { mode: 'FM', tone: 0.56, det: 0.15, glide: 0.08, cutoff: 0.62, level: 0.84 } },
                { id: 'cb_filter', type: 'filter', x: 1060, y: 300, params: { mode: 'LP', cutoff: 0.6, res: 0.42, mix: 0.92 } },
                { id: 'cb_zap', type: 'noise', x: 20, y: 560, params: { mode: 'Zap', tone: 0.62, decay: 0.12, level: 0.5 } },
                { id: 'cb_crush', type: 'bitcrush', x: 280, y: 560, params: { bits: 5, rate: 0.4, mix: 0.62 } },
                { id: 'cb_keys', type: 'keys', x: 540, y: 560, params: { root: 0, voice: 'OCTAVE', gate: 0.5, level: 0.64 } },
                { id: 'cb_synth', type: 'synth', x: 800, y: 560, params: { voice: 'POLY', wave: 'SQUARE', detune: 0.22, cutoff: 0.5, peak: 0.35, opens: 0.5, pitch: 0, glide: 0.1, attack: 0.01, decay: 0.22, sustain: 0.3, release: 0.18, level: 0.62 } },
                { id: 'cb_hat', type: 'noise', x: 1060, y: 560, params: { mode: 'Hat', tone: 0.72, decay: 0.05, level: 0.44 } },
                { id: 'cb_env', type: 'envelope', x: 1320, y: 30, params: { attack: 0.03, decay: 0.35, depth: 0.5 } },
                { id: 'cb_lfo', type: 'lfo', x: 1320, y: 310, params: { rate: 2.6, depth: 0.3, shape: 'SINE' } },
                { id: 'cb_rand', type: 'random', x: 1320, y: 570, params: { rate: 4, smooth: 0.3, depth: 0.4 } },
                { id: 'cb_heart', type: 'heart', x: 1630, y: 20, params: { rate: 1, depth: 0.3 } },
                { id: 'cb_pslide', type: 'pitchslide', x: 1630, y: 250, params: { time: 0.35, depth: 0.2 } },
                mixer(1630, 560, [0.86, 0.52, 0.42, 0.7, 0.84, 0.58, 0.62])
            ],
            wires: [
                { from: 'cb_break', to: 'cb_drive', port: 'in' }, { from: 'cb_drive', to: 'mixer_master', port: 'ch1' },
                { from: 'cb_zap', to: 'cb_crush', port: 'in' }, { from: 'cb_crush', to: 'mixer_master', port: 'ch2' },
                { from: 'cb_hat', to: 'mixer_master', port: 'ch3' },
                { from: 'cb_roll', to: 'cb_pulse', port: 'in' }, { from: 'cb_pulse', to: 'cb_delay', port: 'in' }, { from: 'cb_delay', to: 'mixer_master', port: 'ch4' },
                { from: 'cb_steps', to: 'cb_bass', port: 'in' }, { from: 'cb_bass', to: 'mixer_master', port: 'ch5' },
                { from: 'cb_arp', to: 'cb_wave', port: 'in' }, { from: 'cb_wave', to: 'cb_filter', port: 'in' }, { from: 'cb_filter', to: 'mixer_master', port: 'ch6' },
                { from: 'cb_keys', to: 'cb_synth', port: 'in' }, { from: 'cb_synth', to: 'mixer_master', port: 'ch7' },
                { from: 'cb_env', to: 'cb_filter', port: 'p:cutoff' },
                { from: 'cb_lfo', to: 'cb_pulse', port: 'p:width' },
                { from: 'cb_rand', to: 'cb_crush', port: 'p:rate' },
                { from: 'cb_heart', to: 'cb_delay', port: 'p:mix' },
                { from: 'cb_pslide', to: 'cb_pulse', port: 'p:pitch' }
            ],
            sections: [
                { name: 'Bazaar', bars: 4, off: ['cb_keys', 'cb_synth', 'cb_zap', 'cb_bass', 'cb_hat'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Stalls', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Haggle', bars: 4, off: ['cb_synth'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Crash', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Trick', bars: 4, off: ['cb_synth', 'cb_break', 'cb_hat'], pat: 'C', fill: false, sweep: 'lp-out' },
                { name: 'Finale', bars: 4, off: [], pat: 'D', fill: true, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 9 ------------------------------------------------------------ Dub Sirens
    {
        // C chromatic — slow dub sound system: sub bass, skank, harmonica lead, siren.
        const key = { root: 0, scale: 'chromatic' };
        const bassLine = roll('ds_roll_bass', 20, 20, key, line(key, [
            [0, 3, 0, 0.95], [3, 1, 7, 0.78], [4, 2, 0, 0.88], [6, 1, 3, 0.82], [7, 1, 5, 0.8], [8, 3, 0, 0.95],
            [11, 1, 6, 0.8], [12, 2, 8, 0.88], [14, 1, 7, 0.82], [15, 1, 5, 0.8]
        ], -1));
        bassLine.alt = {
            B: { bars: 1, notes: line(key, [[0, 2, 0, 0.95], [2, 2, 0, 0.82], [4, 2, 5, 0.86], [6, 1, 6, 0.82], [7, 1, 7, 0.82], [8, 2, 0, 0.92], [10, 2, 3, 0.84], [12, 1, 5, 0.84], [13, 1, 6, 0.8], [14, 2, 7, 0.86]], -1) },
            C: { bars: 1, notes: line(key, [[0, 4, 0, 0.95], [4, 2, 3, 0.82], [6, 2, 0, 0.86], [8, 4, 0, 0.92], [12, 2, 10, 0.84], [14, 2, 7, 0.84]], -1) },
            D: { bars: 1, notes: line(key, [[0, 2, 0, 0.95], [2, 1, 2, 0.8], [3, 1, 3, 0.82], [4, 2, 4, 0.86], [6, 2, 5, 0.84], [8, 2, 0, 0.92], [10, 2, 10, 0.84], [12, 2, 8, 0.86], [14, 2, 7, 0.82]], -1) }
        };
        const lead = roll('ds_roll', 20, 300, key, twoBars(key, [
            [0, 3, 4, 0.85], [3, 1, 7, 0.78], [4, 2, 10, 0.82], [6, 2, 7, 0.8], [8, 3, 5, 0.82], [11, 1, 4, 0.76], [12, 2, 2, 0.8], [14, 2, 0, 0.82]
        ], [
            [0, 3, 7, 0.86], [3, 1, 8, 0.78], [4, 2, 10, 0.84], [6, 1, 10, 0.78], [7, 1, 7, 0.78], [8, 3, 5, 0.82], [11, 1, 4, 0.76], [12, 4, 0, 0.84]
        ]), 2);
        lead.alt = {
            B: { bars: 2, notes: twoBars(key, [[0, 2, 0, 0.84], [2, 1, 2, 0.78], [3, 1, 3, 0.8], [4, 2, 4, 0.84], [6, 2, 5, 0.8], [8, 2, 7, 0.84], [10, 1, 5, 0.78], [11, 1, 4, 0.78], [12, 2, 2, 0.82], [14, 2, 0, 0.84]], [[0, 2, 7, 0.86], [2, 2, 5, 0.8], [4, 1, 4, 0.8], [5, 1, 2, 0.78], [6, 2, 0, 0.84], [8, 2, 5, 0.82], [10, 1, 4, 0.78], [11, 1, 2, 0.78], [12, 4, 0, 0.84]]) },
            C: { bars: 1, notes: line(key, [[0, 6, 0, 0.82], [6, 2, 3, 0.8], [8, 6, 4, 0.84], [14, 2, 2, 0.78]]) },
            D: { bars: 2, notes: twoBars(key, [[0, 1, 7, 0.84], [1, 1, 8, 0.8], [2, 1, 10, 0.84], [3, 2, 11, 0.86], [5, 1, 10, 0.8], [6, 1, 8, 0.8], [7, 1, 7, 0.82], [8, 2, 5, 0.84], [10, 1, 7, 0.8], [11, 1, 10, 0.84], [12, 2, 8, 0.84], [14, 2, 7, 0.82]], [[0, 1, 5, 0.84], [1, 1, 4, 0.78], [2, 1, 2, 0.8], [3, 2, 0, 0.86], [5, 1, 2, 0.78], [6, 1, 4, 0.8], [7, 1, 5, 0.82], [8, 2, 7, 0.86], [10, 2, 5, 0.8], [12, 2, 4, 0.82], [14, 2, 0, 0.84]]) }
        };
        const arp = { id: 'ds_arp', type: 'arp', x: 280, y: 610, params: { mode: 'Up', rate: '1/16', octaves: 2, gate: 0.5 }, data: { notes: arpNotes(key, [0, 3, 7, 10, 12]) } };
        arp.alt = {
            B: { notes: arpNotes(key, [0, 4, 7, 11, 12]) },
            C: { notes: arpNotes(key, [0, 3, 7, 10]) },
            D: { notes: arpNotes(key, [0, 2, 5, 7, 9]) }
        };
        const wave = { id: 'ds_wave', type: 'wave', x: 540, y: 610, params: { table: 3, pitch: 0, level: 0.52 } };
        wave.alt = {
            B: { table: tableOf([15, 12, 8, 4, 2, 4, 8, 12]) },
            C: { table: tableOf([3, 6, 10, 13, 15, 13, 10, 6]) },
            D: { table: tableOf([15, 15, 15, 15, 8, 8, 8, 8, 4, 4, 4, 4, 2, 2, 2, 2]) }
        };
        list.push(cleanPatch({
            name: 'Dub Sirens', bpm: 76, swing: 0.14, key,
            nodes: [
                bassLine, lead, arp, wave,
                { id: 'ds_chord', type: 'chord', x: 540, y: 20, params: { degree: 0, rhythm: 'OFFBEAT', gate: 0.55, level: 0.72 } },
                { id: 'ds_synth', type: 'synth', x: 800, y: 20, params: { voice: 'POLY', wave: 'TRI', detune: 0.12, cutoff: 0.45, peak: 0.25, opens: 0.4, pitch: 0, glide: 0, attack: 0.01, decay: 0.16, sustain: 0.15, release: 0.14, level: 0.64 } },
                { id: 'ds_delay', type: 'delay', x: 1060, y: 20, params: { feedback: 0.52, time: 0.44, mix: 0.34 } },
                { id: 'ds_reverb', type: 'reverb', x: 1320, y: 20, params: { length: 0.64, dark: 0.58, mix: 0.28 } },
                { id: 'ds_bass', type: 'bass', x: 280, y: 20, params: { mode: 'Sub', tone: 0.26, det: 0.05, glide: 0.35, cutoff: 0.5, level: 0.9 } },
                { id: 'ds_wind', type: 'wind', x: 280, y: 300, params: { pucker: 0.5, gusts: 0.6, tone: 0.55, pitch: 0, attack: 0.15, release: 0.7, level: 0.56 } },
                { id: 'ds_harmonica', type: 'harmonica', x: 540, y: 300, params: { cup: 0.6, reed: 0.45, level: 0.72 } },
                { id: 'ds_echo', type: 'delay', x: 800, y: 330, params: { feedback: 0.48, time: 0.36, mix: 0.3 } },
                { id: 'ds_siren', type: 'noise', x: 1060, y: 300, params: { mode: 'Siren', tone: 0.5, decay: 0.85, level: 0.38 } },
                { id: 'ds_crackle', type: 'noise', x: 1320, y: 300, params: { mode: 'Crackle', tone: 0.6, decay: 0.3, level: 0.3 } },
                { id: 'ds_kick', type: 'noise', x: 20, y: 610, params: { mode: 'Kick', tone: 0.32, decay: 0.34, level: 0.9 } },
                { id: 'ds_crush', type: 'bitcrush', x: 800, y: 610, params: { bits: 7, rate: 0.55, mix: 0.5 } },
                { id: 'ds_env', type: 'envelope', x: 1060, y: 620, params: { attack: 0.02, decay: 0.25, depth: 0.4 } },
                { id: 'ds_rand', type: 'random', x: 1320, y: 620, params: { rate: 1, smooth: 0.6, depth: 0.3 } },
                { id: 'ds_heart', type: 'heart', x: 1620, y: 20, params: { rate: 1, depth: 0.35 } },
                { id: 'ds_lfo', type: 'lfo', x: 1620, y: 235, params: { rate: 0.5, depth: 0.4, shape: 'SINE' } },
                mixer(1620, 590, [0.88, 0.66, 0.7, 0.4, 0.32, 0.8, 0.56])
            ],
            wires: [
                { from: 'ds_roll_bass', to: 'ds_bass', port: 'in' }, { from: 'ds_bass', to: 'mixer_master', port: 'ch1' },
                { from: 'ds_chord', to: 'ds_synth', port: 'in' }, { from: 'ds_synth', to: 'ds_delay', port: 'in' }, { from: 'ds_delay', to: 'ds_reverb', port: 'in' }, { from: 'ds_reverb', to: 'mixer_master', port: 'ch2' },
                { from: 'ds_roll', to: 'ds_wind', port: 'in' }, { from: 'ds_wind', to: 'ds_harmonica', port: 'in' }, { from: 'ds_harmonica', to: 'ds_echo', port: 'in' }, { from: 'ds_echo', to: 'mixer_master', port: 'ch3' },
                { from: 'ds_siren', to: 'mixer_master', port: 'ch4' },
                { from: 'ds_crackle', to: 'mixer_master', port: 'ch5' },
                { from: 'ds_kick', to: 'mixer_master', port: 'ch6' },
                { from: 'ds_arp', to: 'ds_wave', port: 'in' }, { from: 'ds_wave', to: 'ds_crush', port: 'in' }, { from: 'ds_crush', to: 'mixer_master', port: 'ch7' },
                { from: 'ds_heart', to: 'ds_crush', port: 'p:mix' },
                { from: 'ds_lfo', to: 'ds_delay', port: 'p:feedback' },
                { from: 'ds_env', to: 'ds_synth', port: 'p:cutoff' },
                { from: 'ds_rand', to: 'ds_bass', port: 'p:cutoff' }
            ],
            sections: [
                { name: 'Dub', bars: 4, off: ['ds_bass', 'ds_synth', 'ds_siren', 'ds_kick', 'ds_wave'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Skank', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Soak', bars: 4, off: ['ds_crackle', 'ds_kick', 'ds_siren'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Rise', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Throw', bars: 4, off: ['ds_kick', 'ds_wave'], pat: 'D', fill: false, sweep: 'lp-out' },
                { name: 'Fade', bars: 4, off: ['ds_kick', 'ds_bass', 'ds_synth', 'ds_wave'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    // 10 ----------------------------------------------------------- Pocket Galaxy
    {
        // A major — upbeat funk / big-beat chiptune with kazoo lead and keys.
        const key = { root: 9, scale: 'major' };
        const arp = { id: 'pg_arp', type: 'arp', x: 20, y: 20, params: { mode: 'Up-Down', rate: '1/16', octaves: 2, gate: 0.55 }, data: { notes: arpNotes(key, [0, 2, 4, 6, 8]) } };
        arp.alt = {
            B: { notes: arpNotes(key, [0, 2, 4, 7, 9]) },
            C: { notes: arpNotes(key, [0, 4, 2, 5, 7]) },
            D: { notes: arpNotes(key, [0, 2, 5, 6, 9]) }
        };
        const wave = { id: 'pg_wave', type: 'wave', x: 280, y: 20, params: { table: 11, pitch: 6, level: 0.52 } };
        wave.alt = {
            B: { table: tableOf([15, 12, 9, 6, 4, 3, 4, 6, 9, 12]) },
            C: { table: tableOf([6, 10, 14, 15, 14, 10, 6, 2]) },
            D: { table: [15, 15, 12, 12, 9, 9, 6, 6, 3, 3, 1, 1, 3, 3, 6, 6, 10, 10, 13, 13, 15, 15, 13, 13, 9, 9, 5, 5, 2, 2, 5, 5] }
        };
        const bassRow = steps('pg_steps', 20, 300, key, stepHits(key, [
            [0, 0, 0.95, 0], [1, 0, 0.8, 0], [2, 0, 0.75, 1], [4, 4, 0.88, 0], [6, 2, 0.82, 0], [7, 0, 0.8, 0], [8, 0, 0.95, 0],
            [9, 0, 0.78, 1], [10, 4, 0.86, 0], [12, 2, 0.84, 0], [13, 3, 0.82, 0], [14, 4, 0.86, 1], [15, 0, 0.8, 0]
        ], -1));
        bassRow.alt = {
            B: { steps: stepHits(key, [[0, 0, 0.95, 0], [2, 0, 0.8, 0], [4, 0, 0.85, 1], [6, 2, 0.84, 0], [8, 0, 0.95, 0], [10, 4, 0.86, 0], [11, 2, 0.8, 1], [12, 0, 0.86, 0], [14, 1, 0.82, 0]], -1) },
            C: { steps: stepHits(key, [[0, 0, 0.95, 0], [3, 4, 0.86, 1], [6, 0, 0.85, 0], [8, 0, 0.93, 0], [10, 2, 0.84, 0], [12, 4, 0.86, 1], [14, 3, 0.82, 0], [15, 2, 0.8, 0]], -1) },
            D: { steps: stepHits(key, [[0, 4, 0.9, 0], [2, 4, 0.78, 0], [4, 2, 0.82, 1], [6, 0, 0.88, 0], [8, 4, 0.9, 0], [10, 2, 0.84, 1], [12, 0, 0.86, 0], [13, 0, 0.78, 0], [14, 1, 0.82, 1], [15, 0, 0.8, 0]], -1) }
        };
        const lead = roll('pg_roll', 20, 570, key, twoBars(key, [
            [0, 2, 4, 0.86], [2, 2, 7, 0.82], [4, 1, 6, 0.8], [5, 1, 4, 0.82], [6, 2, 2, 0.84], [8, 1, 4, 0.86], [9, 1, 5, 0.82], [10, 2, 4, 0.84], [12, 1, 2, 0.8], [13, 1, 1, 0.78], [14, 2, 0, 0.84]
        ], [
            [0, 2, 4, 0.86], [2, 2, 7, 0.82], [4, 1, 9, 0.86], [5, 1, 7, 0.8], [6, 2, 6, 0.82], [8, 1, 4, 0.82], [9, 1, 6, 0.84], [10, 2, 7, 0.88], [12, 2, 4, 0.84], [14, 2, 2, 0.82]
        ]), 2);
        lead.alt = {
            B: { bars: 2, notes: twoBars(key, [[0, 2, 2, 0.85], [2, 1, 4, 0.82], [3, 1, 6, 0.84], [4, 2, 7, 0.88], [6, 2, 6, 0.82], [8, 2, 4, 0.84], [10, 1, 6, 0.82], [11, 1, 7, 0.84], [12, 2, 9, 0.88], [14, 2, 7, 0.84]], [[0, 2, 4, 0.86], [2, 1, 2, 0.8], [3, 1, 4, 0.84], [4, 2, 6, 0.86], [6, 1, 7, 0.84], [7, 1, 9, 0.86], [8, 2, 7, 0.86], [10, 2, 6, 0.82], [12, 2, 4, 0.84], [14, 2, 2, 0.82]]) },
            C: { bars: 1, notes: line(key, [[0, 4, 4, 0.82], [4, 2, 2, 0.8], [6, 2, 4, 0.82], [8, 4, 7, 0.86], [12, 2, 6, 0.8], [14, 2, 4, 0.82]]) },
            D: { bars: 2, notes: twoBars(key, [[0, 1, 4, 0.86], [1, 1, 6, 0.8], [2, 1, 7, 0.86], [3, 2, 9, 0.88], [5, 1, 7, 0.8], [6, 1, 6, 0.82], [7, 1, 4, 0.84], [8, 2, 6, 0.84], [10, 1, 7, 0.84], [11, 1, 9, 0.86], [12, 2, 7, 0.86], [14, 2, 6, 0.82]], [[0, 1, 4, 0.86], [1, 1, 2, 0.8], [2, 1, 4, 0.82], [3, 2, 6, 0.86], [5, 1, 7, 0.82], [6, 1, 9, 0.86], [7, 1, 7, 0.84], [8, 2, 6, 0.84], [10, 2, 4, 0.82], [12, 2, 2, 0.82], [14, 2, 4, 0.84]]) }
        };
        list.push(cleanPatch({
            name: 'Pocket Galaxy', bpm: 118, swing: 0.1, key,
            nodes: [
                arp, wave, bassRow, lead,
                { id: 'pg_keys', type: 'keys', x: 540, y: 20, params: { root: 0, voice: 'TRIAD', gate: 0.55, level: 0.64 } },
                { id: 'pg_synth', type: 'synth', x: 800, y: 20, params: { voice: 'POLY', wave: 'TRI', detune: 0.14, cutoff: 0.5, peak: 0.3, opens: 0.5, pitch: 0, glide: 0, attack: 0.02, decay: 0.28, sustain: 0.38, release: 0.24, level: 0.62 } },
                { id: 'pg_snare', type: 'noise', x: 1060, y: 20, params: { mode: 'Snare', tone: 0.58, decay: 0.2, level: 0.72 } },
                { id: 'pg_drive', type: 'drive', x: 1320, y: 20, params: { gain: 0.32, tone: 0.62, mix: 0.5 } },
                { id: 'pg_bass', type: 'bass', x: 280, y: 300, params: { mode: 'Growl', tone: 0.58, det: 0.28, glide: 0.22, cutoff: 0.6, level: 0.84 } },
                { id: 'pg_filter', type: 'filter', x: 540, y: 300, params: { mode: 'LP', cutoff: 0.55, res: 0.32, mix: 0.9 } },
                { id: 'pg_kick', type: 'noise', x: 800, y: 330, params: { mode: 'Kick', tone: 0.36, decay: 0.3, level: 0.86 } },
                { id: 'pg_hat', type: 'noise', x: 1060, y: 300, params: { mode: 'Hat', tone: 0.72, decay: 0.055, level: 0.42 } },
                { id: 'pg_env', type: 'envelope', x: 1320, y: 310, params: { attack: 0.02, decay: 0.3, depth: 0.45 } },
                { id: 'pg_wind', type: 'wind', x: 280, y: 570, params: { pucker: 0.42, gusts: 0.5, tone: 0.62, pitch: 0, attack: 0.06, release: 0.4, level: 0.56 } },
                { id: 'pg_kazoo', type: 'kazoo', x: 540, y: 570, params: { buzz: 0.68, tone: 0.55, level: 0.64 } },
                { id: 'pg_bitcrush', type: 'bitcrush', x: 800, y: 570, params: { bits: 7, rate: 0.55, mix: 0.35 } },
                { id: 'pg_delay', type: 'delay', x: 1060, y: 570, params: { feedback: 0.4, time: 0.24, mix: 0.26 } },
                { id: 'pg_lfo', type: 'lfo', x: 1320, y: 580, params: { rate: 1.2, depth: 0.3, shape: 'TRI' } },
                { id: 'pg_heart', type: 'heart', x: 1620, y: 20, params: { rate: 1, depth: 0.3 } },
                { id: 'pg_pslide', type: 'pitchslide', x: 1620, y: 235, params: { time: 0.3, depth: 0.22 } },
                { id: 'pg_rand', type: 'random', x: 1620, y: 400, params: { rate: 3, smooth: 0.35, depth: 0.3 } },
                mixer(1620, 580, [0.8, 0.66, 0.42, 0.86, 0.66, 0.6, 0.64])
            ],
            wires: [
                { from: 'pg_arp', to: 'pg_wave', port: 'in' }, { from: 'pg_wave', to: 'mixer_master', port: 'ch6' },
                { from: 'pg_keys', to: 'pg_synth', port: 'in' }, { from: 'pg_synth', to: 'mixer_master', port: 'ch7' },
                { from: 'pg_snare', to: 'pg_drive', port: 'in' }, { from: 'pg_drive', to: 'mixer_master', port: 'ch2' },
                { from: 'pg_kick', to: 'mixer_master', port: 'ch1' }, { from: 'pg_hat', to: 'mixer_master', port: 'ch3' },
                { from: 'pg_steps', to: 'pg_bass', port: 'in' }, { from: 'pg_bass', to: 'pg_filter', port: 'in' }, { from: 'pg_filter', to: 'mixer_master', port: 'ch4' },
                { from: 'pg_roll', to: 'pg_wind', port: 'in' }, { from: 'pg_wind', to: 'pg_kazoo', port: 'in' }, { from: 'pg_kazoo', to: 'pg_bitcrush', port: 'in' }, { from: 'pg_bitcrush', to: 'pg_delay', port: 'in' }, { from: 'pg_delay', to: 'mixer_master', port: 'ch5' },
                { from: 'pg_env', to: 'pg_filter', port: 'p:cutoff' },
                { from: 'pg_lfo', to: 'pg_synth', port: 'p:cutoff' },
                { from: 'pg_heart', to: 'pg_delay', port: 'p:mix' },
                { from: 'pg_pslide', to: 'pg_wave', port: 'p:pitch' },
                { from: 'pg_rand', to: 'pg_bitcrush', port: 'p:bits' }
            ],
            sections: [
                { name: 'Launch', bars: 4, off: ['pg_kick', 'pg_snare', 'pg_bass', 'pg_wind', 'pg_kazoo'], pat: 'A', fill: false, sweep: 'lp-in' },
                { name: 'Orbit', bars: 8, off: [], pat: 'A', fill: false, sweep: 'none' },
                { name: 'Comet', bars: 4, off: ['pg_synth', 'pg_hat'], pat: 'B', fill: false, sweep: 'none' },
                { name: 'Nova', bars: 8, off: [], pat: 'A', fill: true, sweep: 'none' },
                { name: 'Encore', bars: 4, off: ['pg_snare', 'pg_bass'], pat: 'D', fill: false, sweep: 'none' },
                { name: 'Home', bars: 4, off: ['pg_kick', 'pg_snare', 'pg_hat', 'pg_bass'], pat: 'C', fill: false, sweep: 'fade-out' }
            ],
            at: 0, playSong: false
        }));
    }

    return list;
})();
