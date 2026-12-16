// js/midi.js - MIDI keyboards and the computer keyboard piano.
// MIDI permission is asked for only when the user presses MIDI. Later visits
// reconnect silently if permission was granted before.

import { store } from './store.js';
import { audio } from './audio.js';
import { BLOCKS, midiName } from './blocks.js';
import { recorder } from './record.js';

const LS_MIDI = 'god_pulse_midi';

// computer keyboard piano: e.code -> semitone offset from the base note
const KEY_PIANO = {
    KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12,
    KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24
};

class MidiManager {
    constructor() {
        this.access = null;
        this.on = false;
        this.inputs = [];
        this.keyboardOn = true;
        this.listeners = [];
        this.heldKeys = new Map();
        this.sustain = false;
        this.sustained = new Set();
        this.octave = 0;
        this.ready = false;
    }

    get wanted() {
        try { return localStorage.getItem(LS_MIDI) === '1'; } catch (e) { return false; }
    }

    onChange(cb) { this.listeners.push(cb); this._emit(); }

    _emit() {
        const info = { on: this.on, wanted: this.on || this.wanted, inputs: this.inputs.map(i => i.name || 'MIDI input') };
        for (const cb of this.listeners) { try { cb(info); } catch (e) { console.error(e); } }
        store.emit('midi', info);
    }

    async enable({ silent = false } = {}) {
        if (!navigator.requestMIDIAccess) {
            if (!silent) store.emit('toast', 'This browser has no Web MIDI support — the computer keyboard piano still works.');
            return false;
        }
        try {
            const access = await navigator.requestMIDIAccess({ sysex: false });
            this.access = access;
            this.on = true;
            try { localStorage.setItem(LS_MIDI, '1'); } catch (e) { /* ignore */ }
            this._bindInputs();
            access.onstatechange = () => this._bindInputs();
            this._emit();
            if (!silent) {
                const names = this.inputs.map(i => i.name).filter(Boolean);
                store.emit('toast', names.length ? `MIDI on — playing ${names.join(', ')} · 演奏中` : 'MIDI on — no keyboard detected yet; plug one in · 演奏中');
            }
            return true;
        } catch (e) {
            this.on = false;
            this._emit();
            if (!silent) store.emit('toast', 'MIDI permission was not granted — the computer keyboard piano still works.');
            return false;
        }
    }

    disable() {
        this.allNotesOff();
        this.on = false;
        try { localStorage.setItem(LS_MIDI, '0'); } catch (e) { /* ignore */ }
        this._emit();
        store.emit('toast', 'MIDI off — 停止');
    }

    async toggle() {
        if (this.on) { this.disable(); return false; }
        return this.enable();
    }

    _bindInputs() {
        if (!this.access) return;
        this.inputs = [];
        for (const input of this.access.inputs.values()) {
            this.inputs.push(input);
            input.onmidimessage = (ev) => this.handleMidiMessage(ev.data);
        }
        this._emit();
    }

    handleMidiMessage(data) {
        if (!data || data.length < 2) return;
        const status = data[0] & 0xf0;
        const d1 = data[1] & 0x7f;
        const d2 = data.length > 2 ? data[2] & 0x7f : 0;
        if (status === 0x90 && d2 > 0) {
            this._noteOn(d1, d2 / 127);
        } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
            this._noteOff(d1);
        } else if (status === 0xb0) {
            if (d1 === 64) { // sustain pedal
                this.sustain = d2 >= 64;
                if (!this.sustain) {
                    for (const n of [...this.sustained]) this._noteOff(n);
                    this.sustained.clear();
                }
            } else if (d1 === 123 || d1 === 120) {
                this.allNotesOff();
            }
        }
    }

    _noteOn(midi, vel) {
        audio.playNoteOnSelected(midi, Math.max(0.05, Math.min(1, vel)));
        recorder.noteOn(midi, vel);
    }

    _noteOff(midi) {
        if (this.sustain) { this.sustained.add(midi); }
        recorder.noteOff(midi);
    }

    allNotesOff() {
        for (const n of this.sustained) recorder.noteOff(n);
        this.sustained.clear();
        for (const midi of this.heldKeys.values()) recorder.noteOff(midi);
        this.heldKeys.clear();
        this.sustain = false;
    }

    baseMidi() {
        return 60 + (store.song.key.root || 0) + this.octave * 12;
    }

    _isTyping(e) {
        const t = e.target;
        if (!t) return false;
        const tag = t.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
    }

    init() {
        if (this.ready) return;
        this.ready = true;

        window.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (this._isTyping(e)) return;
            // octave shift with [ and ]
            if (e.code === 'BracketLeft') { this.octave = Math.max(-2, this.octave - 1); store.emit('toast', `Keyboard piano octave ${this.octave >= 0 ? '+' : ''}${this.octave}`); return; }
            if (e.code === 'BracketRight') { this.octave = Math.min(2, this.octave + 1); store.emit('toast', `Keyboard piano octave ${this.octave >= 0 ? '+' : ''}${this.octave}`); return; }
            const off = KEY_PIANO[e.code];
            if (off === undefined) return;
            if (e.repeat || this.heldKeys.has(e.code)) return;
            const midi = this.baseMidi() + off;
            this.heldKeys.set(e.code, midi);
            audio.playNoteOnSelected(midi, 0.85, 4);
            recorder.noteOn(midi, 0.85);
        });
        window.addEventListener('keyup', (e) => {
            const midi = this.heldKeys.get(e.code);
            if (midi === undefined) return;
            this.heldKeys.delete(e.code);
            if (this.sustain) this.sustained.add(midi);
            recorder.noteOff(midi);
        });
        window.addEventListener('blur', () => this.allNotesOff());

        // silent reconnect if MIDI was granted on a previous visit
        if (this.wanted) {
            this.enable({ silent: true }).then((ok) => { if (!ok) this._emit(); });
        } else {
            this._emit();
        }
    }
}

export const midi = new MidiManager();

export function initMidi() {
    midi.init();
}

// exposed for tests and tooling
export function handleMidiMessage(data) {
    midi.handleMidiMessage(data);
}

export { KEY_PIANO, midiName };
