// js/store.js - The open song, events, undo, autosave, song files.

import { cleanPatch, clone } from './blocks.js';
import { PRESETS } from './patches.js';

const AUTOSAVE_KEY = 'god_pulse_autosave';

class Store {
    constructor() {
        this.song = cleanPatch(clone(PRESETS[0]));
        this.undoStack = [];
        this.redoStack = [];
        this.listeners = new Map();
        this.selectedNodeId = null;
        this.selectedWire = -1; // index into song.wires
        this._saveTimer = null;
    }

    on(event, cb) {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event).push(cb);
        return () => {
            const arr = this.listeners.get(event);
            if (arr) this.listeners.set(event, arr.filter(f => f !== cb));
        };
    }

    emit(event, data) {
        if (this.listeners.has(event)) {
            for (const cb of this.listeners.get(event).slice()) {
                try { cb(data); } catch (e) { console.error('Listener error on ' + event, e); }
            }
        }
    }

    snapshot() {
        this.undoStack.push(JSON.stringify(this.song));
        if (this.undoStack.length > 60) this.undoStack.shift();
        this.redoStack = [];
        this.emit('history');
    }

    normalize() {
        const selId = this.selectedNodeId;
        this.song = cleanPatch(this.song);
        if (selId && !this.song.nodes.some(n => n.id === selId)) this.selectedNodeId = null;
        if (this.selectedWire >= this.song.wires.length) this.selectedWire = -1;
    }

    // Records undo, applies the edit and announces a full patch change.
    change(fn) {
        this.snapshot();
        fn(this.song);
        this.normalize();
        this.emit('patch', this.song);
        this.emit('select');
        this.autosave();
    }

    // For drags: call begin() once, mutate() many times, end() once.
    begin() {
        this.snapshot();
    }

    mutate(fn) {
        fn(this.song);
    }

    end() {
        this.normalize();
        this.emit('patch', this.song);
        this.autosave();
    }

    setParam(nodeId, paramName, value) {
        const node = this.song.nodes.find(n => n.id === nodeId);
        if (node && node.params) {
            node.params[paramName] = value;
            this.emit('param', { nodeId, paramName, value });
            this.autosaveSoon();
        }
    }

    setChannelData(nodeId, chIndex, patchObj) {
        const node = this.song.nodes.find(n => n.id === nodeId);
        if (node?.data?.channels?.[chIndex]) {
            Object.assign(node.data.channels[chIndex], patchObj);
            this.emit('param', { nodeId, paramName: 'channels', value: chIndex });
            this.autosaveSoon();
        }
    }

    // Commit after a live drag (emits full patch so audio/UI sync).
    commit() {
        this.normalize();
        this.emit('patch', this.song);
        this.autosave();
    }

    selectNode(id) {
        this.selectedNodeId = id;
        this.selectedWire = -1;
        this.emit('select');
    }

    selectWire(index) {
        this.selectedWire = index;
        this.selectedNodeId = null;
        this.emit('select');
    }

    clearSelection() {
        if (this.selectedNodeId === null && this.selectedWire === -1) return;
        this.selectedNodeId = null;
        this.selectedWire = -1;
        this.emit('select');
    }

    setPreset(index) {
        if (!PRESETS[index]) return;
        this.snapshot();
        this.song = cleanPatch(clone(PRESETS[index]));
        this.selectedNodeId = null;
        this.selectedWire = -1;
        this.emit('patch', this.song);
        this.emit('select');
        this.emit('fit');
        this.autosave();
    }

    // Load a patch from a file or a saved song. Undoable like any edit.
    load(patch, { history = true, source = '' } = {}) {
        if (history) this.snapshot();
        this.song = cleanPatch(patch);
        this.selectedNodeId = null;
        this.selectedWire = -1;
        this.emit('patch', this.song);
        this.emit('select');
        this.emit('fit');
        this.autosave();
    }

    undo() {
        if (this.undoStack.length === 0) { this.emit('toast', 'Nothing to undo'); return; }
        this.redoStack.push(JSON.stringify(this.song));
        const prev = this.undoStack.pop();
        this.song = cleanPatch(JSON.parse(prev));
        if (this.selectedNodeId && !this.song.nodes.some(n => n.id === this.selectedNodeId)) this.selectedNodeId = null;
        this.selectedWire = -1;
        this.emit('patch', this.song);
        this.emit('select');
        this.emit('history');
        this.emit('toast', 'Undo');
        this.autosave();
    }

    redo() {
        if (this.redoStack.length === 0) { this.emit('toast', 'Nothing to redo'); return; }
        this.undoStack.push(JSON.stringify(this.song));
        const next = this.redoStack.pop();
        this.song = cleanPatch(JSON.parse(next));
        if (this.selectedNodeId && !this.song.nodes.some(n => n.id === this.selectedNodeId)) this.selectedNodeId = null;
        this.selectedWire = -1;
        this.emit('patch', this.song);
        this.emit('select');
        this.emit('history');
        this.emit('toast', 'Redo');
        this.autosave();
    }

    autosaveSoon() {
        if (this._saveTimer) return;
        this._saveTimer = setTimeout(() => { this._saveTimer = null; this.autosave(); }, 350);
    }

    autosave() {
        try {
            localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(this.song));
        } catch (e) { /* storage can be full or blocked; the song stays open */ }
    }

    loadAutosave() {
        try {
            const saved = localStorage.getItem(AUTOSAVE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && Array.isArray(parsed.nodes) && parsed.nodes.length) {
                    this.song = cleanPatch(parsed);
                    return true;
                }
            }
        } catch (e) { /* fall through to the first starter */ }
        return false;
    }
}

export const store = new Store();
