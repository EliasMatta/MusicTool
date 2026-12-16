// js/record.js - Records played notes into the pattern behind the selected sound.
// Notes are written after their step has gone by, and each loop pass is one undo step.

import { store } from './store.js';
import { audio } from './audio.js';
import { BLOCKS, clamp, nodeId, defaultWaveTable } from './blocks.js';
import { ownPattern, patternOf, noteSourceWires, upstreamNoteSources } from './arrange.js';

const LS_REC = 'god_pulse_rec';

function currentSection() {
    const s = store.song;
    if (s.at >= s.sections.length) s.at = 0;
    return s.sections[s.at] || s.sections[0];
}

class Recorder {
    constructor() {
        this.recording = false;
        this.passOpen = false;
        this.held = new Map();       // midi -> { startStep, vel }
        this.passNotes = 0;
        this.wroteNewRoll = false;
        this._sawStep = -1;
        this.startedHere = false;    // this recorder started the transport
    }

    get wanted() {
        try { return localStorage.getItem(LS_REC) === '1'; } catch (e) { return false; }
    }

    setLamp(on) {
        try { localStorage.setItem(LS_REC, on ? '1' : '0'); } catch (e) { /* ignore */ }
        store.emit('rec', { recording: this.recording, wanted: on });
    }

    toggle() {
        if (this.recording) this.stop('Recording stopped');
        else this.start();
        return this.recording;
    }

    start() {
        if (this.recording) return;
        this.recording = true;
        this.passOpen = false;
        this.held.clear();
        this.passNotes = 0;
        this.wroteNewRoll = false;
        this._sawStep = -1;
        this.setLamp(true);
        if (!audio.isRunning) {
            this.startedHere = true;
            audio.play(store.song.at ?? 0);
        } else {
            this.startedHere = false;
        }
        store.emit('toast', 'REC armed — play MIDI or the computer keyboard; notes land after each pass');
    }

    stop(message) {
        if (!this.recording) return;
        // release held notes as if released now
        for (const [midi, h] of [...this.held.entries()]) this._writeNote(midi, h.vel, h.startStep, 1);
        this.held.clear();
        this._closePass();
        this.recording = false;
        this.passNotes = 0;
        this.setLamp(false);
        if (message) store.emit('toast', message);
    }

    // called on transport stop / open / starter load
    stopForTransport() {
        if (!this.recording) return;
        this.stop('Recording ended with the transport');
    }

    _openPass() {
        if (this.passOpen) return;
        store.begin();
        this.passOpen = true;
        this.passNotes = 0;
    }

    _closePass() {
        if (!this.passOpen) return;
        this.passOpen = false;
        if (this.passNotes > 0) {
            if (this.wroteNewRoll) { store.emit('toast', 'New piano roll created for the recording'); this.wroteNewRoll = false; }
            store.end();
        } else {
            // nothing written this pass: drop the empty snapshot from history
            if (store.undoStack.length) store.undoStack.pop();
            store.emit('history');
        }
    }

    onStep(ev) {
        if (!this.recording) return;
        if (ev.step === 0 || (this._sawStep >= 0 && ev.step < this._sawStep)) {
            // a new pass round the loop begins
            this._closePass();
            this._openPass();
        } else if (!this.passOpen) {
            this._openPass();
        }
        this._sawStep = ev.step;
    }

    // ---- note events from MIDI or the computer keyboard

    noteOn(midi, vel = 0.85) {
        if (!this.recording) return;
        midi = clamp(Math.round(midi), 0, 127);
        vel = clamp(vel, 0.05, 1);
        if (!this.passOpen) this._openPass();
        this.held.set(midi, { startStep: audio.uiState.step16 || 0, vel });
    }

    noteOff(midi) {
        if (!this.recording) return;
        const h = this.held.get(midi);
        if (!h) return;
        this.held.delete(midi);
        const nowStep = audio.uiState.step16 || 0;
        const len = Math.max(1, nowStep - h.startStep + 1);
        this._writeNote(midi, h.vel, h.startStep, len);
    }

    // ---- writing

    _closeToSound() {
        const song = store.song;
        const sel = song.nodes.find(n => n.id === store.selectedNodeId);
        let gen = null;
        if (sel && BLOCKS[sel.type]?.category === 'generator') gen = sel;
        if (!gen && audio.lastPlayedId) gen = song.nodes.find(n => n.id === audio.lastPlayedId && BLOCKS[n.type]?.category === 'generator');
        if (!gen) gen = song.nodes.find(n => BLOCKS[n.type]?.category === 'generator');
        return gen;
    }

    _ensureSource(song, gen) {
        // blown instruments take air, not notes: record into the note block that
        // feeds their blower, or cable a fresh roll into the blower's note input.
        if (BLOCKS[gen.type]?.blown) {
            const up = upstreamNoteSources(song, gen.id);
            if (up.length) {
                const writable = up.find(s => ['pianoroll', 'steps', 'arp'].includes(s.type));
                if (writable) return writable;
            }
            const audioIn = song.wires.find(w => w.to === gen.id && (!w.port || w.port === 'in'));
            const blower = audioIn && song.nodes.find(n => n.id === audioIn.from && BLOCKS[n.type]?.category === 'generator');
            if (blower) return this._ensureSource(song, blower);
            return null;
        }
        const sources = noteSourceWires(song, gen.id);
        if (sources.length) {
            const src = sources[0];
            if (['pianoroll', 'steps', 'arp', 'break'].includes(src.type)) return src;
            // keys / chord cannot hold hand-written notes: put a piano roll in front instead
            const roll = this._newRoll(song, gen);
            song.wires = song.wires.filter(w => !(w.from === src.id && w.to === gen.id && (!w.port || w.port === 'in')));
            song.wires.push({ from: roll.id, to: gen.id, port: 'in' });
            this.wroteNewRoll = true;
            return roll;
        }
        if (gen.type === 'break') return gen;
        if (BLOCKS[gen.type]?.in === 'note') {
            const roll = this._newRoll(song, gen);
            song.wires.push({ from: roll.id, to: gen.id, port: 'in' });
            this.wroteNewRoll = true;
            return roll;
        }
        return null;
    }

    _newRoll(song, gen) {
        const sec = currentSection();
        const bars = clamp(sec.bars || 4, 1, 8);
        const id = nodeId('rol');
        const node = {
            id, type: 'pianoroll',
            x: Math.round(gen.x - 270), y: Math.round(gen.y),
            params: { lockKey: 1, pitch: 0 },
            data: { bars, notes: [] }
        };
        song.nodes.push(node);
        store.emit('select');
        return node;
    }

    _writeNote(midi, vel, startStep, len) {
        if (!this.recording) return;
        const song = store.song;
        const gen = this._closeToSound();
        if (!gen) { store.emit('toast', 'Nothing to record into — add a generator first.'); return; }
        const sec = currentSection();
        const pat = sec.pat || 'A';
        const src = this._ensureSource(song, gen);
        if (!src) { store.emit('toast', `${BLOCKS[gen.type].title} has no note input to record into.`); return; }

        let wrote = false;
        if (src.type === 'break') {
            const d = ownPattern(src, pat);
            d.slices = d.slices || [];
            const idx = ((startStep % 16) + 16) % 16;
            const slice = clamp(Math.floor((midi - 36) / 3), 0, 15);
            d.slices[idx] = slice;
            wrote = true;
        } else if (src.type === 'steps') {
            const d = ownPattern(src, pat);
            d.steps = d.steps || [];
            const idx = ((startStep % 16) + 16) % 16;
            d.steps[idx] = [1, midi, Math.round(vel * 100) / 100, 0];
            wrote = true;
        } else if (src.type === 'arp') {
            const d = ownPattern(src, pat);
            d.notes = d.notes || [];
            if (!d.notes.includes(midi)) {
                if (d.notes.length < 8) d.notes.push(midi);
                else d.notes[startStep % d.notes.length] = midi;
            }
            wrote = true;
        } else if (src.type === 'pianoroll') {
            const d = ownPattern(src, pat);
            const bars = clamp(d.bars || 1, 1, 8);
            const span = bars * 16;
            const pos = ((startStep % span) + span) % span;
            const l = clamp(len, 1, span - pos);
            d.notes = (d.notes || []).filter(n => !(n[0] === pos && n[2] === midi));
            d.notes.push([pos, l, midi, Math.round(vel * 100) / 100]);
            if (d.notes.length > 512) d.notes.splice(0, d.notes.length - 512);
            wrote = true;
        }
        if (wrote) {
            this.passNotes++;
            store.emit('select');
            store.emit('param', { nodeId: src.id, paramName: 'record', value: midi });
            store.autosaveSoon();
        }
    }
}

export const recorder = new Recorder();

// Wire recorder to transport steps and stops once at startup.
export function initRecord() {
    store.on('step', (ev) => recorder.onStep(ev));
    store.on('transport', (ev) => {
        if (!ev.playing) recorder.stopForTransport();
    });
    recorder.setLamp(recorder.wanted);
}
