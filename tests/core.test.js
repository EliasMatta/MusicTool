// tests/core.test.js - Pure-logic checks for 神脈 / GOD PULSE (run with `npm test`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    BLOCKS, SIDEBAR, SCALES, SOUNDS, MAX_CHANNELS, MAX_ROLL_BARS,
    cleanPatch, blankSong, cableProblem, createsLoop, freeChannel, channelNames,
    modeStartKnobs, inScale, degreeToMidi, defaultData, defaultChannels, clamp
} from '../js/blocks.js';
import {
    patternOf, ownPattern, dropAltPattern, noteEventsAt, autoNotes, genNotesAt,
    upstreamNoteSources, partsGrid, newSection, totalSongSteps, sectionLengths
} from '../js/arrange.js';
import { cablePoints, distToSegment, distToCable, routeCable } from '../js/route.js';
import { stepDuration, encodeWav } from '../js/engine.js';
import { PRESETS, blockSize } from '../js/patches.js';
import { server, safeSongFile, SONGS_DIR } from '../server.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------ blocks

test('blocks: sidebar lists every block except the mixer, grouped by category', () => {
    const listed = SIDEBAR.flatMap(g => g.items);
    const blockTypes = Object.keys(BLOCKS).filter(t => t !== 'out');
    assert.equal(listed.length, blockTypes.length);
    assert.equal(listed.length, 27);
    for (const t of blockTypes) assert.ok(listed.includes(t), `${t} missing from sidebar`);
    const counts = Object.fromEntries(SIDEBAR.map(g => [g.key, g.items.length]));
    assert.deepEqual(counts, { generator: 11, notes: 5, modulator: 5, effect: 6 });
});

test('blocks: every block has a title, kanji and valid default params', () => {
    for (const [type, def] of Object.entries(BLOCKS)) {
        assert.ok(def.title && def.kanji, `${type} needs title + kanji`);
        for (const [pname, pd] of Object.entries(def.params || {})) {
            if (pd.type === 'choice') {
                assert.ok(Array.isArray(pd.choices) && pd.choices.includes(pd.default), `${type}.${pname} default not in choices`);
            } else if (pd.type === 'toggle') {
                assert.ok(pd.default === 0 || pd.default === 1 || typeof pd.default === 'boolean', `${type}.${pname} toggle default`);
            } else {
                assert.ok(pd.default >= pd.min && pd.default <= pd.max, `${type}.${pname} default out of range`);
            }
        }
    }
});

test('blocks: bass and noise modes all start with in-range knob values', () => {
    for (const type of ['bass', 'noise']) {
        const modes = BLOCKS[type].params.mode.choices;
        assert.deepEqual([...modes].sort(), Object.keys(SOUNDS[type]).sort());
        assert.equal(new Set(modes).size, modes.length);
        for (const mode of modes) {
            const knobs = modeStartKnobs(type, mode);
            assert.ok(Object.keys(knobs).length > 0, `${type} ${mode} has no starting knobs`);
            for (const [k, v] of Object.entries(knobs)) {
                const pd = BLOCKS[type].params[k];
                assert.ok(pd, `${type}.${k} is not a knob`);
                assert.ok(v >= pd.min && v <= pd.max, `${type} ${mode} ${k}=${v} out of range`);
            }
        }
    }
    assert.deepEqual(modeStartKnobs('bass', 'Acid'), SOUNDS.bass.Acid);
});

test('blocks: scale helpers', () => {
    for (const sc of ['dorian', 'minor', 'major', 'pentatonic']) assert.ok(Array.isArray(SCALES[sc]), sc + ' scale missing');
    for (const [name, steps] of Object.entries(SCALES)) {
        assert.equal(steps[0], 0, name);
        assert.ok(steps.length >= 5 && steps.length <= 12, name);
        for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1] && steps[i] < 12, name + ' must rise inside one octave');
    }
    assert.equal(degreeToMidi(0, 'major', 0, 0), 60);
    assert.equal(degreeToMidi(0, 'major', 7, 0), 72);
    assert.equal(inScale(62, { root: 2, scale: 'dorian' }), true);  // D in D dorian
    assert.equal(inScale(66, { root: 2, scale: 'dorian' }), false); // F# is not in D dorian
    assert.equal(inScale(65, { root: 2, scale: 'dorian' }), true);  // F is
});

test('blocks: cableProblem refuses wrong kinds, self cables, occupied sockets and loops', () => {
    const song = blankSong(); // n_roll -> n_synth -> n_delay -> mixer ch1
    assert.match(cableProblem(song, 'n_synth', 'n_synth', 'in'), /itself/);
    // note output into an audio input, audio output into a note input
    assert.match(cableProblem(song, 'n_roll', 'n_delay', 'in'), /takes audio, not notes/);
    const mix = {
        nodes: [
            { id: 'pul', type: 'pulse', params: {} }, { id: 'arp', type: 'arp', params: {} },
            { id: 'stp', type: 'steps', params: {} }, { id: 'm', type: 'out', params: {} }
        ],
        wires: []
    };
    assert.match(cableProblem(mix, 'pul', 'arp', 'in'), /takes notes, not audio/);
    assert.equal(cableProblem(mix, 'stp', 'arp', 'in'), null);
    assert.match(cableProblem(mix, 'pul', 'stp', 'in'), /has no input socket/);
    // occupied mixer channels and inputs
    assert.match(cableProblem(song, 'n_synth', 'mixer_master', 'ch1'), /already in use/);
    assert.match(cableProblem(song, 'n_synth', 'mixer_master', 'ch9'), /channel 1 to 8/);
    assert.match(cableProblem(song, 'n_roll', 'n_synth', 'in'), /already cabled/);
    // an audio cable into a note input is refused for its kind, not for being occupied
    assert.match(cableProblem(song, 'n_delay', 'n_synth', 'in'), /takes notes, not audio/);
    assert.equal(cableProblem(song, 'n_synth', 'mixer_master', 'ch2'), null);
    // a node whose input is taken refuses a second cable
    const oneIn = { nodes: [{ id: 'a', type: 'delay', params: {} }, { id: 'b', type: 'reverb', params: {} }, { id: 'c', type: 'butter', params: {} }], wires: [{ from: 'a', to: 'c', port: 'in' }] };
    assert.match(cableProblem(oneIn, 'b', 'c', 'in'), /already cabled/);
    assert.match(cableProblem(oneIn, 'a', 'b', 'sideways'), /does not accept/);
    // loops: flute -> delay -> reverb, and reverb back into flute would close the cycle
    const loopSong = {
        nodes: [
            { id: 'f', type: 'flute', params: {} }, { id: 'd', type: 'delay', params: {} },
            { id: 'r', type: 'reverb', params: {} }, { id: 'm', type: 'out', params: {} }
        ],
        wires: [{ from: 'f', to: 'd', port: 'in' }, { from: 'd', to: 'r', port: 'in' }]
    };
    assert.equal(createsLoop(loopSong, 'r', 'f'), true);
    assert.equal(createsLoop(loopSong, 'd', 'f'), true);
    assert.equal(createsLoop(loopSong, 'f', 'r'), false);
    assert.match(cableProblem(loopSong, 'r', 'f', 'in'), /Loops are refused/);
    // a cable that does not close a cycle is fine
    assert.equal(createsLoop(loopSong, 'r', 'm'), false);
});

test('blocks: modulation cables only go from modulators to knobs, one per knob', () => {
    const song = {
        nodes: [
            { id: 'lfo', type: 'lfo', params: {} },
            { id: 'ran', type: 'random', params: {} },
            { id: 'pul', type: 'pulse', params: {} },
            { id: 'm', type: 'out', params: {} }
        ],
        wires: []
    };
    assert.equal(cableProblem(song, 'lfo', 'pul', 'p:pitch'), null);
    assert.equal(cableProblem(song, 'lfo', 'pul', 'p:nope'), 'PULSE has no nope knob.');
    assert.match(cableProblem(song, 'pul', 'lfo', 'p:rate'), /Only a modulator/);
    assert.match(cableProblem(song, 'lfo', 'pul', 'in'), /only cables into a knob/);
    song.wires.push({ from: 'lfo', to: 'pul', port: 'p:pitch' });
    assert.match(cableProblem(song, 'ran', 'pul', 'p:pitch'), /already has a modulation cable/);
    assert.equal(cableProblem(song, 'ran', 'pul', 'p:width'), null);
});

test('blocks: freeChannel picks the first open channel and returns null when full', () => {
    const song = blankSong();
    assert.deepEqual(freeChannel(song), { mixer: 'mixer_master', port: 'ch2' });
    for (let i = 1; i <= MAX_CHANNELS; i++) {
        if (i === 1) continue;
        song.wires.push({ from: 'n_synth', to: 'mixer_master', port: 'ch' + i });
    }
    assert.equal(freeChannel(song), null);
});

test('blocks: channelNames names instruments by themselves, not the wind that blows them', () => {
    const song = clone(PRESETS[0]);
    const names = channelNames(song);
    assert.equal(names.length, 8);
    // Afterglow channels carry, in order: break->filter, bass->filter, harmonica->delay->reverb,
    // saw chords->reverb, wave->bitcrush->delay, keys->square synth->reverb, kick and hat noise
    assert.deepEqual(names, ['FILTER', 'FILTER', 'REVERB', 'REVERB', 'DELAY', 'REVERB', 'NOISE', 'NOISE']);
    // when a blown instrument feeds the mixer directly it is named for the instrument, not the wind
    const direct = clone(song);
    direct.wires = direct.wires.filter(w => !(w.to === 'mixer_master' && w.port === 'ch3'));
    direct.wires.push({ from: 'ah_harmonica', to: 'mixer_master', port: 'ch3' });
    assert.equal(channelNames(direct)[2], 'HARMONICA');
    // blankSong feeds SYNTH -> DELAY -> mixer ch1, so channel 1 is named for the delay (what reaches the mixer)
    const empty = blankSong();
    assert.deepEqual(channelNames(empty), ['DELAY', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN']);
});

test('blocks: cleanPatch repairs hostile or broken song data', () => {
    const dirty = {
        name: '  ', bpm: 9000, swing: 5, key: { root: 99, scale: 'bogus' },
        nodes: [
            { id: 'a', type: 'pulse', x: 'NaN', y: 50, params: { width: 99, pitch: 'x' } },
            { id: 'a', type: 'lfo', params: {} },                      // duplicate id
            { id: 'bad', type: 'nonsense' },                            // unknown type
            { id: 'm1', type: 'out', params: {} }, { id: 'm2', type: 'out', params: {} },
            null, 'hello'
        ],
        wires: [
            { from: 'a', to: 'ghost', port: 'in' },                    // missing target
            { from: 'a', to: 'm1', port: 'ch1' },
            { from: 'a', to: 'm1', port: 'ch1' },                      // duplicate
            { from: 'a', to: 'm1', port: 'ch42' }                      // bad channel
        ],
        sections: [{ name: 'way too long name', bars: 400, pat: 'Z', fill: 1, sweep: 'wat', off: ['nobody'] }],
        at: 99
    };
    const song = cleanPatch(dirty);
    assert.equal(song.name, 'Still water');
    assert.equal(song.bpm, 240);
    assert.equal(song.swing, 1);
    assert.deepEqual(song.key, { root: 11, scale: 'dorian' });
    assert.equal(song.nodes.filter(n => n.type === 'out').length, 1);
    assert.equal(song.nodes.filter(n => n.type === 'pulse').length, 1);
    // duplicate id was renamed, unknown node dropped
    assert.ok(!song.nodes.some(n => n.type === 'nonsense'));
    const pulse = song.nodes.find(n => n.type === 'pulse');
    assert.ok(pulse.params.width >= 0 && pulse.params.width <= 1);
    assert.equal(pulse.x, 100);
    assert.equal(song.wires.length, 1);
    assert.deepEqual(song.wires[0], { from: 'a', to: 'm1', port: 'ch1' });
    assert.equal(song.sections.length, 1);
    assert.equal(song.sections[0].bars, 8);
    assert.equal(song.sections[0].pat, 'A');
    assert.equal(song.sections[0].sweep, 'none');
    assert.deepEqual(song.sections[0].off, []);
    assert.equal(song.at, 0);
    // cleanPatch is idempotent
    assert.deepEqual(cleanPatch(song), song);
    // entirely empty input still yields a playable song with a mixer and a section
    const fresh = cleanPatch(null);
    assert.equal(fresh.nodes.length, 1);
    assert.equal(fresh.nodes[0].type, 'out');
    assert.equal(fresh.nodes[0].data.channels.length, 8);
    assert.equal(channelNames(fresh).length, 8);
    assert.equal(defaultChannels().length, 8);
});

test('blocks: defaultData is produced for every note source', () => {
    const key = { root: 2, scale: 'dorian' };
    for (const t of ['steps', 'pianoroll', 'break', 'wave', 'arp']) {
        const d = defaultData(t, key);
        assert.ok(d && typeof d === 'object', `${t} needs default data`);
    }
    assert.equal(defaultData('synth', key), null);
    assert.equal(defaultData('steps', key).steps.length, 16);
    assert.equal(defaultData('break', key).slices.length, 16);
});

// ------------------------------------------------------------------ arrange

test('arrange: patterns B-D copy A on first edit and can be dropped again', () => {
    const node = { type: 'steps', data: clone(defaultData('steps', { root: 2, scale: 'dorian' })) };
    assert.equal(patternOf(node, 'A'), node.data);
    assert.equal(patternOf(node, 'B'), node.data);
    assert.equal(patternOf(node, 'C'), node.data);
    const b = ownPattern(node, 'B');
    assert.notEqual(b, node.data);
    b.steps[0][0] = 0;
    assert.equal(node.data.steps[0][0], 1, 'editing B must not touch A');
    assert.equal(patternOf(node, 'B'), b);
    assert.equal(patternOf(node, 'C'), node.data);
    assert.equal(ownPattern(node, 'A'), node.data);
    dropAltPattern(node, 'B');
    assert.equal(patternOf(node, 'B'), node.data);
});

test('arrange: steps notes, alternate patterns, fill and slide', () => {
    const song = { key: { root: 2, scale: 'dorian' } };
    const node = { id: 'st', type: 'steps', params: { pitch: 0, accent: 0.5, gate: 0.8, slide: 0 }, data: { steps: Array.from({ length: 16 }, () => [0, 60, 0.8, 0]) } };
    node.data.steps[0] = [1, 62, 0.9, 1];
    node.alt = { B: { steps: Array.from({ length: 16 }, () => [0, 60, 0.8, 0]) } };
    node.alt.B.steps[2] = [1, 65, 0.7, 0];
    const sec = { bars: 4, pat: 'A', fill: false };
    const evA = noteEventsAt(song, node, 'A', 0, sec);
    assert.equal(evA.length, 1);
    assert.equal(evA[0].midi, 62);
    assert.equal(evA[0].slide, true);
    assert.ok(Math.abs(evA[0].vel - 0.9 * (0.75 + 0.5 * 0.25)) < 1e-9);
    assert.equal(noteEventsAt(song, node, 'A', 1, sec).length, 0);
    const evB = noteEventsAt(song, node, 'B', 2, sec);
    assert.equal(evB.length, 1);
    assert.equal(evB[0].midi, 65);
    // fill only sounds in the last four steps of the section and is tagged
    const fillSec = { bars: 1, pat: 'A', fill: true };
    assert.equal(noteEventsAt(song, node, 'A', 3, fillSec).length, 0);
    const fillEv = noteEventsAt(song, node, 'A', 12, fillSec);
    assert.ok(fillEv.some(e => e.fill));
    // section length is respected (4 bars -> 64 steps, step 64 wraps to 0)
    const sec4 = { bars: 4, pat: 'A', fill: false };
    assert.equal(noteEventsAt(song, node, 'A', 64, sec4).length, 1);
});

test('arrange: piano roll note events, pitch and gate', () => {
    const song = { key: { root: 2, scale: 'dorian' } };
    const node = {
        id: 'pr', type: 'pianoroll', params: { pitch: 12, gate: 0.5 },
        data: { notes: [[4, 4, 60, 0.9]] }
    };
    const sec = { bars: 4, pat: 'A' };
    assert.equal(noteEventsAt(song, node, 'A', 3, sec).length, 0);
    const ev = noteEventsAt(song, node, 'A', 4, sec);
    assert.equal(ev.length, 1);
    assert.equal(ev[0].midi, 72);
    assert.ok(ev[0].len > 0);
    assert.equal(noteEventsAt(song, node, 'A', 8, sec).length, 0);
});

test('arrange: break plays its own slice pattern, arp and keys generate chords and lines', () => {
    const song = { key: { root: 0, scale: 'major' }, wires: [{ from: 'st', to: 'b', port: 'in' }], nodes: [] };
    const brk = { id: 'b', type: 'break', params: {}, data: clone(defaultData('break', song.key)) };
    const sec = { bars: 1, pat: 'A', _key: song.key };
    // even with a note cable plugged in, BREAK follows its own pads every 16th:
    // each event carries the step index, and the voice reads the slice from the pattern
    const all = [...Array(16).keys()].map(s => genNotesAt(song, brk, sec, s));
    assert.ok(all.every(ev => ev.length === 1));
    for (let s = 0; s < 16; s++) {
        const idx = all[s][0].slice;
        assert.equal(idx, s);
        assert.equal(patternOf(brk, 'A').slices[idx], brk.data.slices[s]);
    }
    // editing pattern B changes the slices played
    const own = brk.alt = { B: clone(brk.data) };
    own.B.slices[0] = 9;
    const evB = genNotesAt(song, brk, { ...sec, pat: 'B' }, 0);
    assert.equal(patternOf(brk, 'B').slices[evB[0].slice], 9);
    // arp plays one note on every 16th and cycles its chord tones
    const arp = { id: 'a', type: 'arp', params: { rate: '1/16', octaves: 1, mode: 'Up', gate: 0.7, pitch: 0 }, data: clone(defaultData('arp', song.key)) };
    const line = [...Array(16).keys()].map(s => noteEventsAt(song, arp, 'A', s, sec));
    assert.ok(line.every(ev => ev.length === 1));
    assert.ok(line.every(ev => inScale(ev[0].midi, song.key)));
    // keys plays a triad every quarter note, an octave voice plays four notes
    const keys = { id: 'k', type: 'keys', params: { root: 0, voice: 'TRIAD', gate: 0.7, pitch: 0 }, data: {} };
    assert.equal(noteEventsAt(song, keys, 'A', 0, sec).length, 3);
    assert.equal(noteEventsAt(song, keys, 'A', 1, sec).length, 0);
    keys.params.voice = 'OCTAVE';
    assert.equal(noteEventsAt(song, keys, 'A', 4, sec).length, 4);
    // chord follows its rhythm
    const chord = { id: 'c', type: 'chord', params: { degree: 0, rhythm: 'STAB', gate: 0.8, pitch: 0 }, data: {} };
    assert.equal(noteEventsAt(song, chord, 'A', 0, sec).length, 4);
    assert.equal(noteEventsAt(song, chord, 'A', 1, sec).length, 0);
    assert.equal(noteEventsAt(song, chord, 'A', 3, sec).length, 4);
});

test('arrange: autoNotes plays free-running generators in key', () => {
    const sec = { _key: { root: 2, scale: 'dorian' } };
    const kick = { type: 'noise', params: { mode: 'Kick' } };
    const hits = [];
    for (let s = 0; s < 16; s++) if (autoNotes(kick, s, sec).length) hits.push(s);
    assert.deepEqual(hits, [0, 8]);
    const hat = { type: 'noise', params: { mode: 'Hat' } };
    assert.equal([...Array(16).keys()].filter(s => autoNotes(hat, s, sec).length).length, 8);
    const pad = { type: 'pad', params: {} };
    const chord = autoNotes(pad, 0, sec);
    assert.equal(chord.length, 3);
    assert.ok(chord.every(n => inScale(n.midi, sec._key)));
    assert.equal(autoNotes(pad, 1, sec).length, 0);
    assert.equal(autoNotes({ type: 'wind', params: {} }, 0, sec).length, 1);
    assert.ok(autoNotes({ type: 'pulse', params: {} }, 2, sec).length === 1);
    assert.equal(autoNotes({ type: 'pulse', params: {} }, 1, sec).length, 0);
    // unknown generator stays silent
    assert.deepEqual(autoNotes({ type: 'out', params: {} }, 0, sec), []);
});

test('arrange: generators follow cabled note sources, otherwise auto-play', () => {
    const song = blankSong();
    song.key = { root: 2, scale: 'dorian' };
    const sec = { bars: 1, pat: 'A' };
    const synth = song.nodes.find(n => n.id === 'n_synth');
    // blankSong wires n_roll -> n_synth, so the roll's notes are used
    const fromRoll = genNotesAt(song, synth, sec, 0);
    assert.ok(fromRoll.every(e => e.srcId === 'n_roll'));
    // unplug the roll: synth falls back to its own riff
    song.wires = song.wires.filter(w => w.to !== 'n_synth');
    const auto = genNotesAt(song, synth, sec, 0);
    assert.ok(auto.length > 0);
    assert.equal(auto[0].srcId, undefined);
});

test('arrange: upstreamNoteSources walks air sources (notes -> WIND -> HARMONICA)', () => {
    const song = clone(PRESETS[0]);
    const srcs = upstreamNoteSources(song, 'ah_harmonica').map(n => n.id);
    assert.deepEqual(srcs, ['ah_roll_lead']);
    assert.deepEqual(upstreamNoteSources(song, 'ah_roll_lead').map(n => n.id), []);
    // direct note cable wins
    const song2 = clone(song);
    song2.wires.push({ from: 'ah_roll_chords', to: 'ah_harmonica', port: 'in' });
    assert.deepEqual(upstreamNoteSources(song2, 'ah_harmonica').map(n => n.id), ['ah_roll_chords']);
    // cycles are survived
    const song3 = clone(song);
    song3.wires.push({ from: 'ah_harmonica', to: 'ah_wind', port: 'in' });
    assert.doesNotThrow(() => upstreamNoteSources(song3, 'ah_harmonica'));
});

test('arrange: partsGrid follows effects to the mixer and lists section on/off', () => {
    const song = clone(PRESETS[0]);
    const { rows, sec } = partsGrid(song, 0);
    assert.equal(sec, song.sections[0]);
    const byId = Object.fromEntries(rows.map(r => [r.id, r]));
    assert.equal(byId.ah_bass.channel, 2);
    assert.equal(byId.ah_synth.channel, 4);
    assert.equal(byId.ah_harmonica.channel, 3);
    assert.equal(byId.ah_wind.channel, null);
    assert.equal(byId.ah_break.channel, 1);
    // Case switches the drums, bass and square keys off
    assert.equal(byId.ah_synth2.off, true);
    assert.equal(byId.ah_bass.off, true);
    assert.equal(byId.ah_harmonica.off, false);
    // Heist has everything on
    const drop = partsGrid(song, 1);
    assert.ok(drop.rows.every(r => r.off === false));
});

test('arrange: section helpers', () => {
    const song = { sections: [{ bars: 4 }, { bars: 2 }, { bars: 8 }] };
    assert.deepEqual(sectionLengths(song), [64, 32, 128]);
    assert.equal(totalSongSteps(song, 0), 224);
    assert.equal(totalSongSteps(song, 1), 160);
    const fresh = newSection([{}, {}]);
    assert.equal(fresh.name, 'C');
    assert.equal(fresh.bars, 4);
    assert.deepEqual(fresh.off, []);
    assert.equal(fresh.pat, 'A');
    assert.equal(fresh.fill, false);
    assert.equal(fresh.sweep, 'none');
});

// ------------------------------------------------------------------ patches

test('patches: seven starter songs, each already clean and round-trips through cleanPatch', () => {
    assert.equal(PRESETS.length, 7);
    const names = PRESETS.map(p => p.name);
    assert.equal(new Set(names).size, 7);
    assert.deepEqual(names, [
        'Afterglow Heist', 'Afterglow Heist (Extended)', 'Midnight Getaway',
        'Vault Runner', 'Neon Alibi', 'Last Train Caper', 'Blackout Score'
    ]);
    for (const preset of PRESETS) {
        const song = clone(preset);
        const cleaned = cleanPatch(clone(preset));
        assert.deepEqual(cleaned, song, `${preset.name}: cleanPatch changed the preset (not round-trip clean)`);
        assert.equal(cleaned.name, preset.name);
        assert.equal(cleaned.nodes.length, preset.nodes.length, `${preset.name}: a node was dropped by cleanPatch`);
        assert.equal(cleaned.wires.length, preset.wires.length, `${preset.name}: a wire was dropped by cleanPatch`);
        assert.equal(cleaned.sections.length, preset.sections.length, `${preset.name}: a section was dropped`);
        assert.equal(cleaned.bpm, preset.bpm);
        assert.deepEqual(cleaned.key, preset.key);
        // all ids unique
        assert.equal(new Set(song.nodes.map(n => n.id)).size, song.nodes.length);
        // no two cables share a destination socket
        const sinks = song.wires.map(w => w.to + '|' + w.port);
        assert.equal(new Set(sinks).size, sinks.length, `${preset.name}: socket used twice`);
        // every mixer channel used at most once and within range
        for (const w of song.wires) {
            const to = song.nodes.find(n => n.id === w.to);
            if (to?.type === 'out') assert.match(w.port, /^ch[1-8]$/);
        }
        // sections: valid pattern, sweep, fill, and off ids that are real generators
        const byId = new Map(song.nodes.map(n => [n.id, n]));
        for (const sec of song.sections) {
            assert.ok(sec.name.length <= 8, `${preset.name}: section name too long: ${sec.name}`);
            assert.ok(sec.bars >= 1 && sec.bars <= 8, `${preset.name}/${sec.name}: bars out of range`);
            assert.ok(['A', 'B', 'C', 'D'].includes(sec.pat), `${preset.name}/${sec.name}: bad pattern`);
            assert.ok(['none', 'lp-in', 'lp-out', 'fade-in', 'fade-out'].includes(sec.sweep), `${preset.name}/${sec.name}: bad sweep`);
            assert.equal(typeof sec.fill, 'boolean');
            for (const id of sec.off) {
                const n = byId.get(id);
                assert.ok(n, `${preset.name}/${sec.name}: off id ${id} missing`);
                assert.equal(BLOCKS[n.type].category, 'generator', `${preset.name}/${sec.name}: off id ${id} is not a generator`);
            }
        }
        // alternate patterns are only kept on the block types that can hold them, with valid data
        for (const n of song.nodes) {
            if (!n.alt) continue;
            assert.ok(['steps', 'pianoroll', 'break', 'wave', 'arp'].includes(n.type), `${preset.name}: alt on ${n.type}`);
            for (const pat of Object.keys(n.alt)) {
                assert.ok(['B', 'C', 'D'].includes(pat), `${preset.name}: bad alt key ${pat}`);
                const d = n.alt[pat];
                if (n.type === 'steps') assert.equal(d.steps.length, 16);
                if (n.type === 'break') assert.equal(d.slices.length, 16);
                if (n.type === 'wave') assert.equal(d.table.length, 32);
                if (n.type === 'arp') assert.ok(Array.isArray(d.notes) && d.notes.length > 0);
                if (n.type === 'pianoroll') {
                    assert.ok(Array.isArray(d.notes) && d.notes.length > 0);
                    assert.ok(d.bars >= 1 && d.bars <= MAX_ROLL_BARS);
                }
            }
        }
    }
});

test('patches: five new heist songs carry the Afterglow sound into their own jobs', () => {
    const suite = PRESETS.slice(2);
    assert.deepEqual(suite.map(p => p.name), ['Midnight Getaway', 'Vault Runner', 'Neon Alibi', 'Last Train Caper', 'Blackout Score']);
    const prefixes = ['mg_', 'vr_', 'na_', 'lt_', 'bs_'];
    const roots = [7, 4, 11, 2, 9];
    const bpms = [122, 132, 112, 138, 118];
    const bassModes = ['Growl', 'Acid', '808', 'Reese', 'Hoover'];
    const leads = ['harmonica', 'flute', 'harmonica', 'flute', 'harmonica'];
    suite.forEach((p, i) => {
        assert.ok(p.nodes.every(n => n.id === 'mixer_master' || n.id.startsWith(prefixes[i])), `${p.name}: id prefix mismatch`);
        assert.equal(p.key.scale, 'harmonic');
        assert.equal(p.key.root, roots[i]);
        assert.equal(p.bpm, bpms[i]);
        assert.equal(p.playSong, false, `${p.name}: starts in LOOP mode`);
        assert.equal(p.nodes.length, i === 0 ? 29 : 30, `${p.name}: ${p.nodes.length} nodes`);
        assert.ok(p.sections.length >= 5 && p.sections.length <= 7, `${p.name}: ${p.sections.length} sections`);
        const bars = p.sections.reduce((a, s) => a + s.bars, 0);
        const seconds = bars * 240 / p.bpm;
        assert.ok(seconds >= 60 && seconds <= 78, `${p.name}: lasts ${seconds.toFixed(1)}s`);
        // all 8 mixer channels carry a cable
        const chans = p.wires.filter(w => w.to === 'mixer_master').map(w => w.port).sort();
        assert.deepEqual(chans, ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8'], `${p.name}: mixer channels`);
        assert.ok(p.nodes.filter(n => BLOCKS[n.type]?.category === 'generator').length >= 6, `${p.name}: needs 6+ generators`);
        assert.ok(p.nodes.filter(n => BLOCKS[n.type]?.category === 'effect').length >= 2, `${p.name}: needs 2+ effects`);
        assert.ok(p.nodes.filter(n => BLOCKS[n.type]?.category === 'modulator').length >= 3, `${p.name}: needs 3+ modulators`);
        assert.ok(p.sections.some(s => s.fill), `${p.name}: needs a fill`);
        assert.equal(p.sections[0].sweep, 'lp-in');
        assert.equal(p.sections[p.sections.length - 1].sweep, 'fade-out');
        assert.ok(p.sections.some(s => s.sweep === 'lp-out'), `${p.name}: needs an lp-out sweep`);
        // every pattern letter drives a section and the full-band D section is the climax
        const pats = new Set(p.sections.map(s => s.pat));
        for (const pat of ['A', 'B', 'C', 'D']) assert.ok(pats.has(pat), `${p.name}: never plays pattern ${pat}`);
        assert.ok(p.sections.some(s => s.pat === 'D' && s.off.length === 0 && !s.fill), `${p.name}: needs a full-band pattern-D section`);
        assert.ok(p.nodes.filter(n => n.alt && Object.keys(n.alt).length >= 1).length >= 3, `${p.name}: alts on 3+ blocks`);
        const altTypes = p.nodes.filter(n => n.alt && Object.keys(n.alt).length).map(n => n.type);
        for (const t of ['steps', 'pianoroll', 'break', 'wave', 'arp']) assert.ok(altTypes.includes(t), `${p.name}: no alternate ${t} pattern`);
        // the heist band: chopped break, bass, wind-blown lead, saw chords, wave arp and square keys
        const types = p.nodes.map(n => n.type);
        for (const t of ['break', 'bass', 'wind', 'synth', 'wave', 'arp', 'pianoroll', 'keys', 'envelope', 'lfo', 'random']) {
            assert.ok(types.includes(t), `${p.name}: missing ${t}`);
        }
        assert.equal(types.filter(t => t === 'noise').length, 2, `${p.name}: two drum noise voices`);
        assert.equal(p.nodes.find(n => n.type === 'bass').params.mode, bassModes[i], `${p.name}: bass mode`);
        const wind = p.nodes.find(n => n.type === 'wind');
        const lead = p.nodes.find(n => BLOCKS[n.type]?.blown);
        assert.equal(lead.type, leads[i], `${p.name}: lead voice`);
        assert.ok(p.wires.some(w => w.from === wind.id && w.to === lead.id), `${p.name}: wind does not blow the lead`);
        assert.ok(!p.wires.some(w => w.from === wind.id && w.to === 'mixer_master'), `${p.name}: wind wired straight to mixer`);
        assert.ok(p.wires.some(w => w.from === lead.id), `${p.name}: lead is silent`);
        // no two blocks overlap on the canvas
        for (let a = 0; a < p.nodes.length; a++) for (let b = a + 1; b < p.nodes.length; b++) {
            const A = p.nodes[a], B = p.nodes[b];
            const [aw, ah] = blockSize(A.type), [bw, bh] = blockSize(B.type);
            const hit = A.x < B.x + bw && B.x < A.x + aw && A.y < B.y + bh && B.y < A.y + ah;
            assert.ok(!hit, `${p.name}: ${A.id} overlaps ${B.id}`);
        }
    });
    // distinct keys, tempos, swing and section shapes
    assert.equal(new Set(suite.map(p => p.bpm)).size, 5);
    assert.equal(new Set(suite.map(p => Object.values(p.key).join(':'))).size, 5);
    assert.equal(new Set(suite.map(p => p.swing)).size, 5);
    assert.equal(new Set(suite.map(p => p.sections.map(s => `${s.name}:${s.bars}:${s.pat}${s.fill ? 'f' : ''}:${s.sweep}`).join('|'))).size, 5, 'section layouts too similar');
    // the five between them vary the band
    assert.equal(new Set(suite.map(p => p.nodes.find(n => n.type === 'bass').params.mode)).size, 5, 'bass modes should all differ');
    assert.equal(new Set(suite.flatMap(p => p.nodes.filter(n => n.type === 'noise').map(n => n.params.mode))).size, 5, 'drum voices too similar');
    const usedFx = new Set(suite.flatMap(p => p.nodes.filter(n => BLOCKS[n.type]?.category === 'effect').map(n => n.type)));
    for (const fx of ['filter', 'reverb', 'delay', 'bitcrush']) assert.ok(usedFx.has(fx), `missing effect ${fx}`);
    assert.ok(usedFx.has('drive') && usedFx.has('butter'), 'expected drive and butter among the effects');
});

test('patches: Afterglow Heist (Extended) is a longer nine-section cut of the heist', () => {
    const base = PRESETS.find(p => p.name === 'Afterglow Heist');
    const ext = PRESETS.find(p => p.name === 'Afterglow Heist (Extended)');
    assert.ok(base && ext, 'missing Afterglow Heist or its extended cut');
    assert.equal(ext.bpm, base.bpm);
    assert.deepEqual(ext.key, base.key);
    assert.equal(ext.swing, base.swing);
    assert.equal(ext.playSong, false);
    assert.ok(ext.nodes.every(n => n.id === 'mixer_master' || n.id.startsWith('ahx_')), 'extended id prefix mismatch');
    const bars = ext.sections.reduce((a, s) => a + s.bars, 0);
    const baseBars = base.sections.reduce((a, s) => a + s.bars, 0);
    assert.ok(bars >= baseBars * 1.6, `extended is only ${bars} bars vs ${baseBars} in the original`);
    assert.ok(ext.nodes.length >= 30 && ext.nodes.length <= 34, `extended has ${ext.nodes.length} nodes`);
    assert.ok(ext.sections.length >= 8, `extended has ${ext.sections.length} sections`);
    // keeps the heist band and adds a drive stage on the saw chords
    const types = ext.nodes.map(n => n.type);
    for (const t of ['break', 'bass', 'wind', 'harmonica', 'synth', 'wave', 'arp', 'pianoroll', 'keys', 'drive']) {
        assert.ok(types.includes(t), `extended is missing ${t}`);
    }
    assert.equal(types.filter(t => t === 'noise').length, 2, 'kick and hat noise voices');
    const chans = ext.wires.filter(w => w.to === 'mixer_master').map(w => w.port).sort();
    assert.deepEqual(chans, ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8'], 'extended mixer channels');
    // every pattern letter drives at least one section, and the full-band D section is the climax
    const pats = new Set(ext.sections.map(s => s.pat));
    for (const pat of ['A', 'B', 'C', 'D']) assert.ok(pats.has(pat), `extended never plays pattern ${pat}`);
    assert.ok(ext.sections.some(s => s.pat === 'D' && s.off.length === 0 && !s.fill), 'needs a full-band pattern-D section');
    assert.ok(ext.sections.some(s => s.fill), 'extended needs a fill');
    assert.equal(ext.sections[0].sweep, 'lp-in');
    assert.equal(ext.sections[ext.sections.length - 1].sweep, 'fade-out');
    assert.ok(ext.sections.some(s => s.sweep === 'lp-out'), 'extended needs an lp-out sweep');
    // alternate patterns reach the lead, chords, arp and wave tables
    assert.deepEqual(ext.sections.map(s => s.name), ['Case', 'Heist', 'Alarm', 'Chase', 'Twist', 'Heist II', 'Getaway', 'Glow', 'Fade']);
    const altTypes = ext.nodes.filter(n => n.alt && Object.keys(n.alt).length).map(n => n.type);
    for (const t of ['steps', 'pianoroll', 'break', 'wave', 'arp']) assert.ok(altTypes.includes(t), `no alternate ${t} pattern`);
    const lead = ext.nodes.find(n => n.id === 'ahx_roll_lead');
    const chords = ext.nodes.find(n => n.id === 'ahx_roll_chords');
    const arp = ext.nodes.find(n => n.id === 'ahx_arp');
    const wav = ext.nodes.find(n => n.id === 'ahx_wave');
    assert.ok(lead.alt.D && lead.alt.D.notes.length > 0, 'lead needs a D variation');
    assert.ok(chords.alt.C && chords.alt.D, 'chords need C and D progressions');
    assert.ok(arp.alt.D && arp.alt.D.notes.length > 0, 'arp needs a D variation');
    assert.ok(wav.alt.B && wav.alt.C && wav.alt.D, 'wave needs B/C/D tables');
    // no two blocks overlap on the canvas
    for (let a = 0; a < ext.nodes.length; a++) for (let b = a + 1; b < ext.nodes.length; b++) {
        const A = ext.nodes[a], B = ext.nodes[b];
        const [aw, ah] = blockSize(A.type), [bw, bh] = blockSize(B.type);
        const hit = A.x < B.x + bw && B.x < A.x + aw && A.y < B.y + bh && B.y < A.y + ah;
        assert.ok(!hit, `${A.id} overlaps ${B.id}`);
    }
});

test('patches: preset 1 Afterglow Heist opens the set with its arrangement and air wiring', () => {
    const song = clone(PRESETS[0]);
    assert.equal(song.name, 'Afterglow Heist');
    assert.equal(song.bpm, 126);
    assert.equal(song.swing, 0.08);
    assert.deepEqual(song.key, { root: 1, scale: 'harmonic' });
    assert.equal(song.sections.length, 6);
    assert.deepEqual(song.sections.map(s => s.name), ['Case', 'Heist', 'Alarm', 'Chase', 'Twist', 'Fade']);
    assert.equal(song.sections[0].sweep, 'lp-in');
    assert.equal(song.sections[3].fill, true);
    assert.equal(song.sections[5].sweep, 'fade-out');
    assert.ok(song.wires.some(w => w.from === 'ah_roll_lead' && w.to === 'ah_wind'));
    assert.ok(song.wires.some(w => w.from === 'ah_wind' && w.to === 'ah_harmonica'));
    assert.ok(song.wires.some(w => w.from === 'ah_harmonica' && w.to === 'ah_delay'));
    assert.ok(song.wires.some(w => w.from === 'ah_delay' && w.to === 'ah_reverb'));
    assert.ok(song.wires.some(w => w.from === 'ah_reverb' && w.to === 'mixer_master' && w.port === 'ch3'));
    // the wind has no direct mixer cable: the harmonica is what reaches the mixer
    assert.ok(!song.wires.some(w => w.from === 'ah_wind' && w.to === 'mixer_master'));
});

// ------------------------------------------------------------------ route

test('route: cable routing and hit distance', () => {
    const pts = cablePoints(0, 0, 200, 100);
    assert.ok(Array.isArray(pts) && pts.length >= 2);
    assert.deepEqual(pts[0], [0, 0]);
    assert.deepEqual(pts[pts.length - 1], [200, 100]);
    // forward cables are orthogonal
    for (let i = 1; i < pts.length; i++) {
        const dx = Math.abs(pts[i][0] - pts[i - 1][0]), dy = Math.abs(pts[i][1] - pts[i - 1][1]);
        assert.ok(dx < 1e-9 || dy < 1e-9, 'segment must be horizontal or vertical');
    }
    // a cable that has to go backwards loops around the blocks
    const back = cablePoints(400, 200, 100, 260);
    assert.equal(back.length, 6);
    assert.ok(back.some(p => p[0] > 400) && back.some(p => p[0] < 100));
    // routeCable returns an SVG path string through the sockets
    const d = routeCable(0, 0, 200, 100);
    assert.equal(typeof d, 'string');
    assert.ok(d.startsWith('M 0 0'));
    assert.ok(d.endsWith('200 100'));
    // distance to a flat segment
    assert.equal(distToSegment(50, 10, 0, 0, 100, 0), 10);
    assert.ok(Math.abs(distToSegment(50, 0, 0, 0, 100, 0)) < 1e-9);
    // a point on a routed cable is at ~zero distance, a far away point is not
    assert.ok(distToCable(pts[0][0], pts[0][1], 0, 0, 200, 100) < 1e-6);
    assert.ok(distToCable(500, -400, 0, 0, 200, 100) > 200);
});

// ------------------------------------------------------------------ engine (pure parts)

test('engine: stepDuration follows tempo and swings even/odd sixteenths', () => {
    const straight = stepDuration(120, 0, 0);
    assert.ok(Math.abs(straight - 60 / 120 / 4) < 1e-12);
    assert.ok(stepDuration(240, 0, 0) < straight);
    assert.equal(stepDuration(120, 0, 1), stepDuration(120, 0, 0));
    const sw = 0.5;
    const even = stepDuration(120, sw, 0);
    const odd = stepDuration(120, sw, 1);
    assert.ok(even > straight && odd < straight);
    assert.ok(Math.abs(even + odd - 2 * straight) < 1e-12);
    // clamps wild values instead of producing NaN/Infinity
    assert.ok(Number.isFinite(stepDuration(undefined, 99, 0)));
    assert.ok(Number.isFinite(stepDuration(99999, -5, 3)));
    assert.ok(stepDuration(10, 0, 0) > 0);
});

test('engine: encodeWav writes a valid 16-bit PCM RIFF header and samples', () => {
    const left = new Float32Array([0, 1, -1, 2]);     // 2 clamps to 1
    const right = new Float32Array([0.5, -0.5, 0, -2]); // -2 clamps to -1
    const fakeBuffer = {
        numberOfChannels: 2, sampleRate: 44100, length: 4,
        getChannelData: (c) => (c === 0 ? left : right)
    };
    const ab = encodeWav(fakeBuffer);
    const dv = new DataView(ab);
    const str = (o, n) => String.fromCharCode(...Array.from({ length: n }, (_, i) => dv.getUint8(o + i)));
    assert.equal(ab.byteLength, 44 + 4 * 2 * 2);
    assert.equal(str(0, 4), 'RIFF');
    assert.equal(dv.getUint32(4, true), 36 + 16);
    assert.equal(str(8, 4), 'WAVE');
    assert.equal(str(12, 4), 'fmt ');
    assert.equal(dv.getUint32(16, true), 16);
    assert.equal(dv.getUint16(20, true), 1);        // PCM
    assert.equal(dv.getUint16(22, true), 2);        // stereo
    assert.equal(dv.getUint32(24, true), 44100);
    assert.equal(dv.getUint32(28, true), 44100 * 4);
    assert.equal(dv.getUint16(32, true), 4);
    assert.equal(dv.getUint16(34, true), 16);
    assert.equal(str(36, 4), 'data');
    assert.equal(dv.getUint32(40, true), 16);
    // interleaved L R
    assert.equal(dv.getInt16(44, true), 0);
    assert.equal(dv.getInt16(46, true), Math.trunc(0.5 * 0x7fff));
    assert.equal(dv.getInt16(48, true), 0x7fff);
    assert.equal(dv.getInt16(50, true), Math.trunc(-0.5 * 0x8000));
    assert.equal(dv.getInt16(52, true), -0x8000);
    assert.equal(dv.getInt16(54, true), 0);
    assert.equal(dv.getInt16(56, true), 0x7fff);    // clamped
    assert.equal(dv.getInt16(58, true), -0x8000);   // clamped
});

test('engine: mono buffers stay mono', () => {
    const fake = { numberOfChannels: 1, sampleRate: 8000, length: 2, getChannelData: () => new Float32Array([0.25, -0.25]) };
    const ab = encodeWav(fake);
    assert.equal(ab.byteLength, 44 + 4);
    assert.equal(new DataView(ab).getUint16(22, true), 1);
});

// ------------------------------------------------------------------ server

test('server: safeSongFile keeps names inside songs/ and always ends in .json', () => {
    assert.equal(safeSongFile('Afterglow Heist'), 'Afterglow Heist.json');
    assert.equal(safeSongFile('  My Song.json  '), 'My Song.json');
    assert.equal(safeSongFile('../../etc/passwd'), '_.._etc_passwd.json');
    assert.ok(!safeSongFile('..\\..\\windows\\system32').includes('\\'));
    assert.ok(!safeSongFile('a/b:c*d?e"f<g>h|i').match(/[\\/:*?"<>|]/));
    assert.equal(safeSongFile(''), 'song.json');
    assert.equal(safeSongFile(null), 'song.json');
    assert.equal(safeSongFile('...'), 'song.json');
    assert.equal(safeSongFile('.hidden'), 'hidden.json');
    assert.ok(safeSongFile('x'.repeat(500)).length <= 85);
    // names never escape the songs folder
    for (const name of ['../../x', '..', '.', 'CON', 'a\u0000b']) {
        const file = safeSongFile(name);
        assert.ok(!/[\\/]/.test(file));
        assert.ok(!file.startsWith('.'));
        assert.equal(file.endsWith('.json'), true);
    }
    assert.ok(SONGS_DIR.endsWith('songs'));
});

test('server: static files, path guard and songs API over HTTP', async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const songName = '__gp_test_' + Date.now();
    try {
        const home = await fetch(base + '/');
        assert.equal(home.status, 200);
        assert.match(home.headers.get('content-type'), /text\/html/);
        const html = await home.text();
        assert.match(html, /GOD PULSE/);
        assert.match(html, /js\/main\.js/);

        assert.equal((await fetch(base + '/style.css')).status, 200);
        const mainJs = await fetch(base + '/js/main.js');
        assert.equal(mainJs.status, 200);
        assert.match(mainJs.headers.get('content-type'), /javascript/);
        assert.equal((await fetch(base + '/js/does-not-exist.js')).status, 404);
        assert.equal((await fetch(base + '/package.json')).status, 200); // harmless static file within root

        // private things are not served
        assert.equal((await fetch(base + '/songs/anything.json')).status, 403);
        assert.equal((await fetch(base + '/node_modules/left-pad/index.js')).status, 403);
        // encoded traversal is either normalised away by the URL parser (404) or blocked (403)
        assert.ok([403, 404].includes((await fetch(base + '/%2e%2e/%2e%2e/Windows/win.ini')).status));
        assert.ok([403, 404].includes((await fetch(base + '/..%2f..%2fpackage.json')).status));
        assert.equal((await fetch(base + '/.git/config')).status, 403);

        // API: list, save, read back, reject bad payloads, delete
        const list0 = await (await fetch(base + '/api/songs')).json();
        assert.ok(Array.isArray(list0.songs));
        assert.ok(!list0.songs.some(s => s.file === songName + '.json'));

        const payload = { name: songName, song: { name: songName, bpm: 140, key: { root: 0, scale: 'major' }, nodes: [], wires: [], sections: [] } };
        const saveRes = await fetch(base + '/api/songs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        assert.equal(saveRes.status, 200);
        const saved = await saveRes.json();
        assert.equal(saved.ok, true);
        assert.equal(saved.file, songName + '.json');
        assert.equal(saved.name, songName);

        const list1 = await (await fetch(base + '/api/songs')).json();
        const found = list1.songs.find(s => s.file === songName + '.json');
        assert.ok(found, 'saved song is listed');
        assert.equal(found.bpm, 140);

        const readBack = await fetch(base + '/api/songs/' + encodeURIComponent(songName + '.json'));
        assert.equal(readBack.status, 200);
        const back = await readBack.json();
        assert.equal(back.name, songName);
        assert.equal(back.bpm, 140);
        assert.equal(back.song, undefined, 'the stored file is the song itself, not an envelope');
        assert.equal((await fetch(base + '/api/songs/missing-' + Date.now() + '.json')).status, 404);

        // traversal through the API is refused
        const trav = await fetch(base + '/api/songs/' + encodeURIComponent('../package.json'));
        assert.ok(trav.status === 400 || trav.status === 403 || trav.status === 404);

        // invalid payloads
        assert.equal((await fetch(base + '/api/songs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not json' })).status, 400);
        assert.equal((await fetch(base + '/api/songs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"x"}' })).status, 400);
    } finally {
        try { fs.unlinkSync(path.join(SONGS_DIR, songName + '.json')); } catch (e) { /* already gone */ }
        await new Promise((resolve) => server.close(resolve));
    }
});
