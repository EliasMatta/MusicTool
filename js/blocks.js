// js/blocks.js - Source of truth for blocks, knobs, sound types, scales and cable rules.
// Imports nothing.

export const SCALES = {
    dorian: [0, 2, 3, 5, 7, 9, 10],
    minor: [0, 2, 3, 5, 7, 8, 10],
    major: [0, 2, 4, 5, 7, 9, 11],
    pentatonic: [0, 3, 5, 7, 10],
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    harmonic: [0, 2, 3, 5, 7, 8, 11],
    phrygian: [0, 1, 3, 5, 7, 8, 10]
};

export const SCALE_LABELS = {
    dorian: 'DORIAN', minor: 'MINOR', major: 'MAJOR', pentatonic: 'PENTATONIC',
    chromatic: 'CHROMATIC', harmonic: 'HARMONIC', phrygian: 'PHRYGIAN'
};

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Sound types. For bass and noise each entry carries its starting knob values.
export const SOUNDS = {
    bass: {
        Sub:    { tone: 0.25, det: 0.0,  glide: 0.0,  cutoff: 0.45 },
        Reese:  { tone: 0.5,  det: 0.4,  glide: 0.1,  cutoff: 0.7 },
        '808':  { tone: 0.3,  det: 0.0,  glide: 0.25, cutoff: 0.55 },
        Acid:   { tone: 0.65, det: 0.1,  glide: 0.15, cutoff: 0.8 },
        Hoover: { tone: 0.7,  det: 0.6,  glide: 0.2,  cutoff: 0.75 },
        FM:     { tone: 0.45, det: 0.2,  glide: 0.05, cutoff: 0.7 },
        Square: { tone: 0.5,  det: 0.0,  glide: 0.0,  cutoff: 0.6 },
        Growl:  { tone: 0.6,  det: 0.3,  glide: 0.25, cutoff: 0.65 }
    },
    noise: {
        Hiss:    { tone: 0.7, decay: 0.5 },
        Metal:   { tone: 0.6, decay: 0.35 },
        Kick:    { tone: 0.35, decay: 0.28 },
        Snare:   { tone: 0.55, decay: 0.2 },
        Clap:    { tone: 0.6, decay: 0.25 },
        Hat:     { tone: 0.75, decay: 0.06 },
        Zap:     { tone: 0.6, decay: 0.15 },
        Siren:   { tone: 0.55, decay: 0.8 },
        Wind:    { tone: 0.45, decay: 0.9 },
        Rumble:  { tone: 0.25, decay: 1.2 },
        Crackle: { tone: 0.65, decay: 0.35 }
    }
};

export const BASS_MODES = ['Sub', 'Reese', '808', 'Acid', 'Hoover', 'FM', 'Square', 'Growl'];
export const NOISE_MODES = ['Hiss', 'Metal', 'Kick', 'Snare', 'Clap', 'Hat', 'Zap', 'Siren', 'Wind', 'Rumble', 'Crackle'];

const knob = (def, min, max, step = 0.01) => ({ default: def, min, max, step, type: 'knob' });
const choice = (def, choices, label) => ({ default: def, type: 'choice', choices, label });
const toggle = (def, label) => ({ default: def, min: 0, max: 1, step: 1, type: 'toggle', label });

export const CATEGORY_COLOR = {
    generator: 'green',
    notes: 'amber',
    modulator: 'violet',
    effect: 'green',
    mixer: 'red'
};

export const BLOCKS = {
    // ---------------- GENERATORS ----------------
    pulse: {
        category: 'generator', title: 'PULSE', kanji: '矩形', in: 'note', out: 'audio',
        desc: 'Square wave chip voice with adjustable pulse width.',
        params: {
            width: knob(0.5, 0.05, 0.95),
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            level: knob(0.8, 0, 1)
        }
    },
    wave: {
        category: 'generator', title: 'WAVE', kanji: '波形', in: 'note', out: 'audio',
        desc: 'Wavetable chip voice. Table can be drawn in the dock.',
        params: {
            table: { default: 3, min: 0, max: 15, step: 1, type: 'knob', display: 'int' },
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            level: knob(0.8, 0, 1)
        }
    },
    noise: {
        category: 'generator', title: 'NOISE', kanji: '雑音', in: 'note', out: 'audio',
        desc: 'Percussion and noise circuits. Plays at natural pitch.',
        params: {
            mode: choice('Snare', NOISE_MODES),
            tone: knob(0.5, 0, 1),
            decay: knob(0.3, 0.02, 2, 0.01),
            level: knob(0.8, 0, 1)
        }
    },
    bass: {
        category: 'generator', title: 'BASS', kanji: '低音', in: 'note', out: 'audio',
        desc: 'Low-end mono synths. Tone, Detune, Glide, Cutoff.',
        params: {
            mode: choice('Reese', BASS_MODES),
            tone: knob(0.5, 0, 1),
            det: knob(0.3, 0, 1),
            glide: knob(0.1, 0, 1),
            cutoff: knob(0.7, 0, 1),
            level: knob(0.8, 0, 1)
        }
    },
    break: {
        category: 'generator', title: 'BREAK', kanji: '破砕', in: 'note', out: 'audio',
        desc: 'Jungle break machine. Slice pattern can be edited in the dock.',
        params: {
            speed: knob(1, 0.25, 2, 0.25),
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            crunch: knob(0.35, 0, 1),
            level: knob(0.85, 0, 1)
        }
    },
    wind: {
        category: 'generator', title: 'WIND', kanji: '息吹', in: 'note', out: 'audio', face: 'lips', size: [220, 356],
        desc: 'Lips blowing air. Wire its air into Flute, Kazoo or Harmonica.',
        params: {
            pucker: knob(0.4, 0, 1),
            gusts: knob(0.5, 0, 1),
            tone: knob(0.6, 0, 1),
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            attack: knob(0.1, 0.01, 2),
            release: knob(0.4, 0.01, 4),
            level: knob(0.8, 0, 1)
        }
    },
    synth: {
        category: 'generator', title: 'SYNTH', kanji: '合成', in: 'note', out: 'audio', size: [220, 316],
        desc: 'Classic two-oscillator analog keyboard with an envelope filter.',
        params: {
            voice: choice('MONO', ['MONO', 'POLY'], 'VOICE'),
            wave: choice('SAW', ['SAW', 'SQUARE', 'TRI', 'SINE'], 'WAVE'),
            detune: knob(0.2, 0, 1),
            cutoff: knob(0.6, 0, 1),
            peak: knob(0.3, 0, 1),
            opens: knob(0.5, 0, 1),
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            glide: knob(0, 0, 1),
            attack: knob(0.02, 0.001, 2),
            decay: knob(0.3, 0.01, 4),
            sustain: knob(0.5, 0, 1),
            release: knob(0.2, 0.01, 4),
            level: knob(0.8, 0, 1)
        }
    },
    pad: {
        category: 'generator', title: 'PAD', kanji: '雲海', in: 'note', out: 'audio', size: [220, 292],
        desc: 'Slow, wide four-oscillator pads for ambient beds.',
        params: {
            mode: choice('WARM', ['WARM', 'CHOIR', 'GLASS']),
            bright: knob(0.5, 0, 1),
            spread: knob(0.6, 0, 1),
            motion: knob(0.4, 0, 1),
            shimmer: knob(0.3, 0, 1),
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            attack: knob(0.5, 0.01, 5),
            release: knob(1.2, 0.01, 8),
            level: knob(0.8, 0, 1)
        }
    },
    flute: {
        category: 'generator', title: 'FLUTE', kanji: '笛', in: 'audio', out: 'audio', blown: true,
        desc: 'Blown instrument. Cable air from Wind into it, or feed it notes.',
        params: {
            tone: knob(0.6, 0, 1),
            breath: knob(0.3, 0, 1),
            level: knob(0.8, 0, 1)
        }
    },
    kazoo: {
        category: 'generator', title: 'KAZOO', kanji: '歌管', in: 'audio', out: 'audio', blown: true,
        desc: 'A humming paper-skin buzz. Blow anything into it.',
        params: {
            buzz: knob(0.7, 0, 1),
            tone: knob(0.5, 0, 1),
            level: knob(0.8, 0, 1)
        }
    },
    harmonica: {
        category: 'generator', title: 'HARMONICA', kanji: '口琴', in: 'audio', out: 'audio', blown: true,
        desc: 'Two detuned reeds per note through a wah cup.',
        params: {
            cup: knob(0.5, 0, 1),
            reed: knob(0.4, 0, 1),
            level: knob(0.8, 0, 1)
        }
    },

    // ---------------- NOTES ----------------
    steps: {
        category: 'notes', title: 'STEPS', kanji: '歩進', in: null, out: 'note', size: [220, 226],
        desc: '16-step note sequencer. Edit the grid in the dock.',
        params: {
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' },
            gate: knob(0.8, 0.1, 1, 0.05),
            accent: knob(0.5, 0, 1)
        }
    },
    pianoroll: {
        category: 'notes', title: 'PIANO ROLL', kanji: '譜面', in: null, out: 'note', size: [220, 222],
        desc: 'Melody and drum patterns that grow as long as you draw. Edit notes in the dock.',
        params: {
            lockKey: toggle(1, 'LOCK TO KEY'),
            pitch: { default: 0, min: -24, max: 24, step: 1, type: 'knob', display: 'semi' }
        }
    },
    keys: {
        category: 'notes', title: 'KEYS', kanji: '鍵盤', in: null, out: 'note', size: [220, 226],
        desc: 'Chord keyboard in the song key. Quarter-note chords.',
        params: {
            root: { default: 0, min: 0, max: 6, step: 1, type: 'knob', display: 'int', label: 'DEGREE' },
            voice: choice('TRIAD', ['TRIAD', '7TH', 'OCTAVE']),
            gate: knob(0.7, 0.1, 1, 0.05),
            level: knob(0.8, 0, 1)
        }
    },
    chord: {
        category: 'notes', title: 'CHORD', kanji: '和音', in: null, out: 'note', size: [220, 240],
        desc: 'Held chords following the selected scale degree.',
        params: {
            degree: { default: 0, min: 0, max: 6, step: 1, type: 'knob', display: 'int' },
            rhythm: choice('WHOLE', ['WHOLE', 'HALF', 'OFFBEAT', 'STAB'], 'RHYTHM'),
            gate: knob(0.8, 0.1, 1, 0.05),
            level: knob(0.8, 0, 1)
        }
    },
    arp: {
        category: 'notes', title: 'ARP', kanji: '分散', in: 'note', out: 'note', size: [220, 238],
        desc: 'Arpeggiator. Chord notes are chosen in the dock.',
        params: {
            mode: choice('Up-Down', ['Up', 'Down', 'Up-Down', 'Random']),
            rate: choice('1/16', ['1/8', '1/16', '1/32'], 'RATE'),
            octaves: { default: 1, min: 1, max: 3, step: 1, type: 'knob', display: 'int' },
            gate: knob(0.7, 0.1, 1, 0.05)
        }
    },

    // ---------------- MODULATORS ----------------
    heart: {
        category: 'modulator', title: 'HEART', kanji: '心臓', in: null, out: 'mod', face: 'heart', size: [200, 246],
        desc: 'A heart beating in time. Wire its pulse into any knob.',
        params: {
            rate: knob(1, 0.25, 4, 0.05),
            depth: knob(0.35, 0, 1)
        }
    },
    lfo: {
        category: 'modulator', title: 'LFO', kanji: '低周波', in: 'note', out: 'mod', size: [200, 226],
        desc: 'Slow wave. Measures its phase from its last note if wired.',
        params: {
            rate: knob(2, 0.1, 20, 0.1),
            depth: knob(0.25, 0, 1),
            shape: choice('SINE', ['SINE', 'TRI', 'SQUARE', 'SAW'], 'SHAPE')
        }
    },
    envelope: {
        category: 'modulator', title: 'ENVELOPE', kanji: '封筒', in: 'note', out: 'mod', size: [200, 226],
        desc: 'Rises with each note, then falls. Wire into a knob.',
        params: {
            attack: knob(0.05, 0.01, 2),
            decay: knob(0.4, 0.02, 4),
            depth: knob(0.35, 0, 1)
        }
    },
    random: {
        category: 'modulator', title: 'RANDOM', kanji: '乱数', in: null, out: 'mod', size: [200, 226],
        desc: 'Seeded stepped randomness, smoothed between steps.',
        params: {
            rate: knob(2, 0.25, 16, 0.25),
            smooth: knob(0.4, 0, 1),
            depth: knob(0.25, 0, 1)
        }
    },
    pitchslide: {
        category: 'modulator', title: 'PITCH SLIDE', kanji: '滑音', in: 'note', out: 'mod', size: [200, 226],
        desc: 'Slides up after each note. Wire into PITCH or CUTOFF.',
        params: {
            time: knob(0.5, 0.05, 4, 0.05),
            depth: knob(0.2, 0, 1)
        }
    },

    // ---------------- EFFECTS ----------------
    butter: {
        category: 'effect', title: 'BUTTER', kanji: '牛酪', in: 'audio', out: 'audio', face: 'butter', size: [220, 280],
        desc: 'A stick of butter that fattens and saturates the sound.',
        params: {
            fat: knob(0.6, 0, 1),
            mix: knob(0.75, 0, 1),
            level: knob(0.8, 0, 1)
        }
    },
    bitcrush: {
        category: 'effect', title: 'BITCRUSH', kanji: '粗粒', in: 'audio', out: 'audio',
        desc: 'Lowers resolution and bit depth for gritty chip dirt.',
        params: {
            bits: { default: 6, min: 1, max: 12, step: 1, type: 'knob', display: 'int' },
            rate: knob(0.5, 0.05, 1),
            mix: knob(0.7, 0, 1)
        }
    },
    filter: {
        category: 'effect', title: 'FILTER', kanji: '濾過', in: 'audio', out: 'audio',
        desc: 'Resonant low-pass, high-pass or band-pass filter.',
        params: {
            mode: choice('LP', ['LP', 'HP', 'BP']),
            cutoff: knob(0.6, 0, 1),
            res: knob(0.3, 0, 1),
            mix: knob(1, 0, 1)
        }
    },
    delay: {
        category: 'effect', title: 'DELAY', kanji: '遅延', in: 'audio', out: 'audio',
        desc: 'Echo with feedback. Ping-pong stereo.',
        params: {
            feedback: knob(0.4, 0, 0.92),
            time: knob(0.3, 0.03, 0.7),
            mix: knob(0.3, 0, 1)
        }
    },
    reverb: {
        category: 'effect', title: 'REVERB', kanji: '残響', in: 'audio', out: 'audio',
        desc: 'Room tail. Length sets the size, Dark rolls off the top.',
        params: {
            length: knob(0.6, 0.1, 1),
            dark: knob(0.5, 0, 1),
            mix: knob(0.35, 0, 1)
        }
    },
    drive: {
        category: 'effect', title: 'DRIVE', kanji: '歪', in: 'audio', out: 'audio',
        desc: 'Overdrive pedal. Gain pushes the signal into warm distortion.',
        params: {
            gain: knob(0.5, 0, 1),
            tone: knob(0.6, 0, 1),
            mix: knob(0.8, 0, 1)
        }
    },

    // ---------------- MIXER ----------------
    out: {
        category: 'mixer', title: 'MIXER', kanji: '出力', in: 'audio', out: null, size: [350, 312],
        params: {
            master: knob(0.8, 0, 1.25)
        }
    }
};

// Sidebar order, grouped by category, matches the UI reference.
export const SIDEBAR = [
    { key: 'generator', title: 'GENERATORS', kanji: '音源', items: ['pulse', 'wave', 'noise', 'bass', 'break', 'wind', 'synth', 'pad', 'flute', 'kazoo', 'harmonica'] },
    { key: 'notes', title: 'NOTES', kanji: '音符', items: ['steps', 'pianoroll', 'keys', 'chord', 'arp'] },
    { key: 'modulator', title: 'MODULATORS', kanji: '変調', items: ['heart', 'lfo', 'envelope', 'random', 'pitchslide'] },
    { key: 'effect', title: 'EFFECTS', kanji: '効果', items: ['butter', 'bitcrush', 'filter', 'delay', 'reverb', 'drive'] }
];

export const MAX_CHANNELS = 8;
export const MAX_SECTIONS = 64;
export const MAX_BARS = 8;
export const MAX_ROLL_BARS = 256;
export const MAX_STEPS = 64;

// ---------------------------------------------------------------- helpers

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const clone = (o) => JSON.parse(JSON.stringify(o));

export function isFiniteNum(v) { return typeof v === 'number' && Number.isFinite(v); }

export function degreeToMidi(root, scaleName, degree, octave = 0) {
    const scale = SCALES[scaleName] || SCALES.dorian;
    const len = scale.length;
    const oct = Math.floor(degree / len);
    const idx = ((degree % len) + len) % len;
    return 60 + (root | 0) + octave * 12 + oct * 12 + scale[idx];
}

export function midiName(m) {
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

export function isBlackKey(m) {
    return [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
}

export function inScale(m, key) {
    const sc = SCALES[key.scale] || SCALES.dorian;
    const rel = (((m - 60 - key.root) % 12) + 12) % 12;
    return sc.includes(rel);
}

export function nodeId(prefix = 'n') {
    return prefix + '_' + Math.random().toString(36).slice(2, 9);
}

export function defaultChannels() {
    return Array.from({ length: MAX_CHANNELS }, (_, i) => ({
        id: i + 1, name: 'CH ' + (i + 1), mute: false, solo: false, approved: true, level: 0.78
    }));
}

export function paramNames(type) {
    return Object.keys(BLOCKS[type]?.params || {});
}

// ---------------------------------------------------------------- default pattern data

export function defaultStepsData(key = { root: 2, scale: 'dorian' }) {
    const d = (deg) => degreeToMidi(key.root, key.scale, deg, 0);
    const hits = [
        [1, d(0), 1.0, 0], [0, d(0), 0, 0], [0, d(0), 0, 0], [1, d(2), 0.75, 0],
        [0, d(0), 0, 0], [0, d(0), 0, 0], [1, d(4), 0.85, 0], [0, d(0), 0, 0],
        [1, d(0), 0.95, 0], [0, d(0), 0, 0], [1, d(3), 0.8, 0], [0, d(0), 0, 0],
        [1, d(2), 0.85, 0], [0, d(0), 0, 0], [1, d(4), 0.8, 0], [0, d(0), 0, 0]
    ];
    return { steps: hits.map(h => h.slice()) };
}

export function defaultPianoRollData(key = { root: 2, scale: 'dorian' }) {
    const d = (deg) => degreeToMidi(key.root, key.scale, deg, 0);
    return {
        bars: 1,
        notes: [
            [0, 2, d(0), 0.95], [2, 1, d(2), 0.72], [3, 1, d(4), 0.82], [4, 2, d(3), 0.86],
            [6, 1, d(1), 0.7], [7, 1, d(2), 0.74], [8, 2, d(4), 0.92], [10, 1, d(3), 0.76],
            [11, 1, d(2), 0.8], [12, 2, d(0), 0.86], [14, 1, d(2), 0.72], [15, 1, d(4), 0.78]
        ]
    };
}

export function defaultBreakData() {
    return { slices: [0, 1, 2, 0, 3, 4, 2, 5, 0, 1, 2, 6, 3, 7, 4, 6], speed: 1 };
}

export function defaultWaveTable() {
    return { table: [8, 11, 13, 14, 15, 14, 12, 10, 8, 6, 5, 4, 6, 9, 12, 14, 15, 15, 13, 11, 9, 7, 5, 4, 3, 4, 6, 8, 9, 11, 12, 10] };
}

export function defaultArpData(key = { root: 2, scale: 'dorian' }) {
    const d = (deg) => degreeToMidi(key.root, key.scale, deg, 0);
    return { notes: [d(0), d(2), d(4), d(6)] };
}

export function defaultData(type, key) {
    switch (type) {
        case 'steps': return defaultStepsData(key);
        case 'pianoroll': return defaultPianoRollData(key);
        case 'break': return defaultBreakData();
        case 'wave': return defaultWaveTable();
        case 'arp': return defaultArpData(key);
        case 'out': return { channels: defaultChannels() };
        default: return null;
    }
}

// Starting knobs for a bass / noise mode (also used by presets).
export function modeStartKnobs(type, mode) {
    const table = SOUNDS[type] || {};
    const entry = table[mode] || Object.values(table)[0] || {};
    const out = {};
    for (const k of Object.keys(entry)) out[k] = entry[k];
    return out;
}

// ---------------------------------------------------------------- graph rules

export function wiresInto(song, nodeIdTarget, port) {
    return (song.wires || []).filter(w => w.to === nodeIdTarget && (port === undefined || w.port === port));
}

export function wiresOut(song, nodeIdSource) {
    return (song.wires || []).filter(w => w.from === nodeIdSource);
}

// Returns null if the cable is allowed, otherwise a short reason string.
export function cableProblem(song, fromId, toId, port) {
    const from = song.nodes.find(n => n.id === fromId);
    const to = song.nodes.find(n => n.id === toId);
    if (!from || !to) return 'Missing block.';
    if (fromId === toId) return 'A block cannot cable to itself.';
    const fd = BLOCKS[from.type], td = BLOCKS[to.type];
    if (!fd || !td) return 'Unknown block.';
    if (!fd.out) return `${fd.title} has no output socket.`;
    if (!td.in) return `${td.title} has no input socket.`;

    if (port && port.startsWith('p:')) {
        const pname = port.slice(2);
        if (fd.out !== 'mod') return 'Only a modulator can cable into a knob.';
        if (!(pname in (td.params || {}))) return `${td.title} has no ${pname} knob.`;
        // a knob socket takes one modulation cable
        if (song.wires.some(w => w.to === toId && w.port === port)) return 'That knob already has a modulation cable.';
        return null;
    }

    if (fd.out !== td.in) {
        if (fd.out === 'note' && td.in === 'audio') return `${td.title} takes audio, not notes.`;
        if (fd.out === 'audio' && td.in === 'note') return `${td.title} takes notes, not audio.`;
        if (fd.out === 'mod') return 'A modulator only cables into a knob.';
        return `Cannot cable ${fd.title} into ${td.title}.`;
    }

    let p = port || 'in';
    if (to.type === 'out') {
        if (!/^ch[1-8]$/.test(p)) return 'Mixer cables must end at a channel 1 to 8.';
        if (song.wires.some(w => w.to === toId && w.port === p)) return 'That mixer channel is already in use.';
        if (song.wires.some(w => w.from === fromId && w.to === toId && w.port === p)) return 'Already cabled.';
    } else {
        if (p !== 'in') return 'That socket does not accept this cable.';
        // one cable per input socket
        if (song.wires.some(w => w.to === toId && w.port === 'in')) return `${td.title} input is already cabled.`;
    }

    // refuse loops on signal cables (mod cables never feed back)
    if (createsLoop(song, fromId, toId)) return 'Loops are refused.';
    return null;
}

export function createsLoop(song, fromId, toId) {
    // adding edge fromId -> toId creates a loop if toId can already reach fromId.
    const adj = new Map();
    for (const w of song.wires) {
        if (w.port && w.port.startsWith('p:')) continue;
        if (!adj.has(w.from)) adj.set(w.from, []);
        adj.get(w.from).push(w.to);
    }
    if (!adj.has(fromId)) adj.set(fromId, []);
    adj.get(fromId).push(toId);
    const seen = new Set([toId]);
    const stack = [toId];
    while (stack.length) {
        const cur = stack.pop();
        if (cur === fromId) return true;
        for (const nx of adj.get(cur) || []) {
            if (!seen.has(nx)) { seen.add(nx); stack.push(nx); }
        }
    }
    return false;
}

export function freeChannel(song, mixerId) {
    const mixer = song.nodes.find(n => n.id === mixerId) || song.nodes.find(n => n.type === 'out');
    if (!mixer) return null;
    for (let i = 1; i <= MAX_CHANNELS; i++) {
        if (!song.wires.some(w => w.to === mixer.id && w.port === 'ch' + i)) return { mixer: mixer.id, port: 'ch' + i };
    }
    return null;
}

// Names shown on mixer channels: instruments are named after themselves, not
// after the wind that blows them.
export function channelNames(song) {
    const mixer = song.nodes.find(n => n.type === 'out');
    const names = Array(MAX_CHANNELS).fill('OPEN');
    if (!mixer) return names;
    for (let i = 1; i <= MAX_CHANNELS; i++) {
        const w = song.wires.find(x => x.to === mixer.id && x.port === 'ch' + i);
        const src = w && song.nodes.find(n => n.id === w.from);
        if (!src) { names[i - 1] = 'OPEN'; continue; }
        names[i - 1] = (BLOCKS[src.type]?.title || src.type).toUpperCase();
    }
    return names;
}

// Which generators feed a channel (for meters and solo logic).
export function channelSource(song, chIndex) {
    const mixer = song.nodes.find(n => n.type === 'out');
    if (!mixer) return null;
    const w = song.wires.find(x => x.to === mixer.id && x.port === 'ch' + (chIndex + 1));
    return w ? song.nodes.find(n => n.id === w.from) || null : null;
}

// ---------------------------------------------------------------- cleanPatch

function sanitizeParam(def, v) {
    if (def.type === 'choice') {
        return def.choices.map(String).includes(String(v)) ? v : def.default;
    }
    const n = typeof v === 'number' ? v : parseFloat(v);
    if (!Number.isFinite(n)) return def.default;
    return clamp(n, def.min, def.max);
}

function sanitizeNode(raw, key, seen) {
    const def = BLOCKS[raw.type];
    if (!def) return null;
    let id = typeof raw.id === 'string' && raw.id ? raw.id : nodeId(raw.type.slice(0, 3));
    if (seen.has(id)) id = nodeId(raw.type.slice(0, 3));
    seen.add(id);
    const params = {};
    for (const [pname, pdef] of Object.entries(def.params)) {
        params[pname] = sanitizeParam(pdef, raw.params ? raw.params[pname] : undefined);
    }
    const node = {
        id, type: raw.type,
        x: isFiniteNum(raw.x) ? clamp(raw.x, -4000, 8000) : 100,
        y: isFiniteNum(raw.y) ? clamp(raw.y, -4000, 8000) : 100,
        params
    };
    // pattern data
    let data = raw.data && typeof raw.data === 'object' ? raw.data : null;
    if (raw.type === 'out') {
        const chans = Array.isArray(data?.channels) ? data.channels : [];
        node.data = {
            channels: Array.from({ length: MAX_CHANNELS }, (_, i) => {
                const c = chans[i] || {};
                return {
                    id: i + 1,
                    name: typeof c.name === 'string' ? c.name : 'CH ' + (i + 1),
                    mute: !!c.mute, solo: !!c.solo,
                    approved: c.approved !== false,
                    level: isFiniteNum(c.level) ? clamp(c.level, 0, 1.2) : 0.78
                };
            })
        };
    } else if (raw.type === 'steps') {
        const steps = Array.isArray(data?.steps) ? data.steps : [];
        const out = [];
        for (let i = 0; i < 16; i++) {
            const s = steps[i];
            if (Array.isArray(s)) out.push([s[0] ? 1 : 0, isFiniteNum(s[1]) ? clamp(s[1], 0, 127) : 60, isFiniteNum(s[2]) ? clamp(s[2], 0, 1) : 0.8, s[3] ? 1 : 0]);
            else out.push([0, degreeToMidi(key.root, key.scale, 0, 0), 0.8, 0]);
        }
        if (!steps.length) { node.data = defaultStepsData(key); } else node.data = { steps: out };
    } else if (raw.type === 'pianoroll') {
        const notes = Array.isArray(data?.notes) ? data.notes : [];
        const bars = isFiniteNum(data?.bars) ? clamp(Math.round(data.bars), 1, MAX_ROLL_BARS) : 1;
        const maxStep = bars * 16;
        const out = [];
        for (const n of notes) {
            if (!Array.isArray(n) || n.length < 3) continue;
            const s = clamp(Math.round(n[0] || 0), 0, maxStep - 1);
            const l = clamp(Math.round(n[1] || 1), 1, maxStep - s);
            const m = isFiniteNum(n[2]) ? clamp(Math.round(n[2]), 0, 127) : 60;
            const v = isFiniteNum(n[3]) ? clamp(n[3], 0.05, 1) : 0.8;
            out.push([s, l, m, v]);
        }
        node.data = data ? { bars, notes: out } : defaultPianoRollData(key);
    } else if (raw.type === 'break') {
        const sl = Array.isArray(data?.slices) ? data.slices : null;
        const slices = Array.from({ length: 16 }, (_, i) => isFiniteNum(sl?.[i]) ? clamp(Math.round(sl[i]), 0, 15) : defaultBreakData().slices[i]);
        node.data = { slices };
    } else if (raw.type === 'wave') {
        const tb = Array.isArray(data?.table) ? data.table : null;
        const def = defaultWaveTable().table;
        node.data = { table: Array.from({ length: 32 }, (_, i) => isFiniteNum(tb?.[i]) ? clamp(Math.round(tb[i]), 0, 15) : def[i]) };
    } else if (raw.type === 'arp') {
        const ns = Array.isArray(data?.notes) ? data.notes : null;
        node.data = { notes: (ns && ns.length ? ns : defaultArpData(key).notes).map(m => isFiniteNum(m) ? clamp(Math.round(m), 0, 127) : 60) };
    } else if (data) {
        node.data = data;
    }
    // alternate patterns B, C, D (only where they differ from A)
    if (raw.alt && typeof raw.alt === 'object' && ['steps', 'pianoroll', 'break', 'wave', 'arp'].includes(raw.type)) {
        const alt = {};
        for (const pat of ['B', 'C', 'D']) {
            if (raw.alt[pat] && typeof raw.alt[pat] === 'object') {
                const tmp = sanitizeNode({ ...raw, data: raw.alt[pat], alt: null }, key, new Set());
                if (tmp?.data) alt[pat] = tmp.data;
            }
        }
        if (Object.keys(alt).length) node.alt = alt;
    }
    return node;
}

export function cleanPatch(patch) {
    const src = patch && typeof patch === 'object' ? patch : {};
    const name = typeof src.name === 'string' && src.name.trim() ? src.name.slice(0, 80) : 'Still water';
    const bpm = isFiniteNum(src.bpm) ? clamp(Math.round(src.bpm * 10) / 10, 60, 240) : 72;
    const swing = isFiniteNum(src.swing) ? clamp(src.swing, 0, 1) : 0;
    const root = isFiniteNum(src.key?.root) ? clamp(Math.round(src.key.root), 0, 11) : 2;
    const scale = typeof src.key?.scale === 'string' && SCALES[src.key.scale] ? src.key.scale : 'dorian';
    const key = { root, scale };

    const safe = {
        version: 1, name, bpm, swing, key,
        nodes: [], wires: [], sections: [],
        at: 0, playSong: !!src.playSong
    };

    const seen = new Set();
    const rawNodes = Array.isArray(src.nodes) ? src.nodes : [];
    for (const raw of rawNodes) {
        if (!raw || typeof raw !== 'object') continue;
        const n = sanitizeNode(raw, key, seen);
        if (n) safe.nodes.push(n);
    }
    // exactly one mixer
    const mixers = safe.nodes.filter(n => n.type === 'out');
    if (mixers.length === 0) {
        safe.nodes.push({
            id: 'mixer_master', type: 'out', x: 900, y: 300, params: { master: 0.8 }, data: { channels: defaultChannels() }
        });
    } else if (mixers.length > 1) {
        for (const extra of mixers.slice(1)) safe.nodes = safe.nodes.filter(n => n !== extra);
    }

    // wires: valid ids, legal kinds, no duplicates, no loops
    const rawWires = Array.isArray(src.wires) ? src.wires : [];
    for (const w of rawWires) {
        if (!w || typeof w !== 'object') continue;
        const from = safe.nodes.find(n => n.id === w.from);
        const to = safe.nodes.find(n => n.id === w.to);
        if (!from || !to) continue;
        const fd = BLOCKS[from.type], td = BLOCKS[to.type];
        let port = typeof w.port === 'string' ? w.port : 'in';
        if (port.startsWith('p:')) {
            if (fd.out !== 'mod' || !(port.slice(2) in td.params)) continue;
            if (safe.wires.some(x => x.to === to.id && x.port === port)) continue;
        } else {
            if (fd.out !== td.in) continue;
            if (to.type === 'out') {
                if (!/^ch[1-8]$/.test(port)) continue;
                if (safe.wires.some(x => x.to === to.id && x.port === port)) continue;
            } else {
                port = 'in';
                if (safe.wires.some(x => x.to === to.id && x.port === 'in')) continue;
            }
            if (createsLoop({ wires: safe.wires.filter(x => !x.port.startsWith('p:')) }, from.id, to.id)) continue;
        }
        if (safe.wires.some(x => x.from === from.id && x.to === to.id && x.port === port)) continue;
        safe.wires.push({ from: from.id, to: to.id, port });
    }

    // sections
    const rawSecs = Array.isArray(src.sections) ? src.sections : [];
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const sweeps = ['none', 'lp-in', 'lp-out', 'fade-in', 'fade-out'];
    for (const s of rawSecs.slice(0, MAX_SECTIONS)) {
        if (!s || typeof s !== 'object') continue;
        const idx = safe.sections.length;
        const off = Array.isArray(s.off) ? s.off.filter(id => safe.nodes.some(n => n.id === id && BLOCKS[n.type].category === 'generator')) : [];
        safe.sections.push({
            name: typeof s.name === 'string' && s.name ? s.name.slice(0, 8) : letters[idx % 26],
            bars: isFiniteNum(s.bars) ? clamp(Math.round(s.bars), 1, MAX_BARS) : 4,
            off: [...new Set(off)],
            pat: ['A', 'B', 'C', 'D'].includes(s.pat) ? s.pat : 'A',
            fill: !!s.fill,
            sweep: sweeps.includes(s.sweep) ? s.sweep : 'none'
        });
    }
    if (!safe.sections.length) {
        safe.sections.push({ name: 'A', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' });
    }
    safe.at = isFiniteNum(src.at) ? clamp(Math.round(src.at), 0, safe.sections.length - 1) : 0;
    return safe;
}

// Make a blank song for a fresh session.
export function blankSong() {
    return cleanPatch({
        name: 'Still water', bpm: 72, swing: 0.1, key: { root: 2, scale: 'dorian' },
        nodes: [
            { id: 'n_roll', type: 'pianoroll', x: 40, y: 60, params: {} },
            { id: 'n_synth', type: 'synth', x: 330, y: 60, params: {} },
            { id: 'n_delay', type: 'delay', x: 640, y: 60, params: {} },
            { id: 'mixer_master', type: 'out', x: 930, y: 60, params: { master: 0.85 } }
        ],
        wires: [
            { from: 'n_roll', to: 'n_synth', port: 'in' },
            { from: 'n_synth', to: 'n_delay', port: 'in' },
            { from: 'n_delay', to: 'mixer_master', port: 'ch1' }
        ],
        sections: [{ name: 'A', bars: 4, off: [], pat: 'A', fill: false, sweep: 'none' }]
    });
}
