// js/patches.js - 5 Starter songs / music presets.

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
                { id: 'r_synth', type: 'synth', x: 340, y: 316, params: { voice: 'MONO', wave: 'SAW', detune: 0.3, cutoff: 0.42, peak: 0.3, opens: 0.5, pitch: 0, glide: 0.1, attack: 0.03, decay: 0.35, sustain: 0.5, release: 0.3, level: 0.7 } },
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

    return list;
})();
