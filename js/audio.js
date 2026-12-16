// js/audio.js - Talks to the engine. Holds live playback state.

import { LivePlayer } from './engine.js';
import { store } from './store.js';
import { BLOCKS } from './blocks.js';

class AudioManager {
    constructor() {
        this.ctx = null;
        this.player = null;
        this.isRunning = false;
        this.lastPlayedId = null;
        this.lastReport = { channels: new Array(8).fill(0), master: 0, limit: false };
        this.reportListeners = [];
        this.uiState = { playing: false, sectionIdx: 0, step16: 0 };
    }

    init() {
        if (this.ctx) return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        this.player = new LivePlayer(this.ctx);
        this.player.setPatch(store.song);
        this.player.onStop = (finished) => {
            this.isRunning = false;
            this.uiState.playing = false;
            store.emit('transport', { playing: false, finished: !!finished });
        };
        this.player.onReport = (report) => {
            this.lastReport = report;
            for (const cb of this.reportListeners) cb(report);
        };
        this.player.onStep = (ev) => {
            this.uiState.step16 = ev.step;
            this.uiState.sectionIdx = ev.sectionIdx;
            store.emit('step', ev);
        };
        store.on('patch', (patch) => {
            if (this.player) this.player.setPatch(patch);
        });
        store.on('param', () => {
            if (this.player) this.player.setPatch(store.song);
        });
    }

    async resume() {
        this.init();
        if (this.ctx.state === 'suspended') {
            try { await this.ctx.resume(); } catch (e) { /* ignore */ }
        }
    }

    async play(sectionIdx) {
        await this.resume();
        this.player.setPatch(store.song);
        const at = sectionIdx ?? store.song.at ?? 0;
        this.player.start(at);
        this.isRunning = true;
        this.uiState.playing = true;
        this.uiState.sectionIdx = at;
        store.emit('transport', { playing: true });
    }

    async togglePlay() {
        await this.resume();
        if (this.isRunning) {
            this.stop();
            return false;
        }
        await this.play(store.song.at ?? 0);
        return true;
    }

    stop() {
        if (!this.player) return;
        if (this.isRunning) this.player.stop();
        this.isRunning = false;
        this.uiState.playing = false;
        store.emit('transport', { playing: false });
    }

    // Stop if playing and forget the position (used when loading another song).
    stopHard() {
        if (this.player) {
            if (this.player.playing) this.player.stopInternal(false);
            this.isRunning = false;
            this.uiState.playing = false;
        }
    }

    // Play one note by hand on the selected block (or the last sound played).
    preview(nodeId, midi, vel = 0.85) {
        if (!this.ctx) this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        let targetId = nodeId;
        if (!targetId) targetId = store.selectedNodeId || this.lastPlayedId;
        if (!targetId) {
            const gen = store.song.nodes.find(n => BLOCKS[n.type]?.category === 'generator');
            targetId = gen?.id;
        }
        if (!targetId) return;
        const node = store.song.nodes.find(n => n.id === targetId);
        if (node && BLOCKS[node.type]?.category === 'generator' && node.type !== 'out') this.lastPlayedId = node.id;
        const isSustained = ['pad', 'wind', 'flute', 'kazoo', 'harmonica', 'synth'].includes(node?.type);
        this.player.playHand(targetId, midi, vel, isSustained ? 8 : 2.2);
    }

    // MIDI / computer keyboard: play the selected block. With an effect, modulator
    // or the mixer selected, the keyboard stays on the last sound played.
    playNoteOnSelected(midi, vel = 0.85, lenSteps = 4) {
        if (!this.ctx) this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const sel = store.song.nodes.find(n => n.id === store.selectedNodeId);
        let target;
        if (sel && BLOCKS[sel.type]?.category === 'generator') {
            target = sel.id;
            this.lastPlayedId = target;
        } else if (this.lastPlayedId && store.song.nodes.some(n => n.id === this.lastPlayedId)) {
            target = this.lastPlayedId;
        } else if (sel && BLOCKS[sel.type]?.category === 'effect') {
            target = sel.id;
        } else {
            target = store.song.nodes.find(n => BLOCKS[n.type]?.category === 'generator')?.id;
        }
        if (!target) return;
        const node = store.song.nodes.find(n => n.id === target);
        const sustained = ['pad', 'wind', 'flute', 'kazoo', 'harmonica'].includes(node?.type);
        this.player.playHand(target, midi, vel, sustained ? Math.max(lenSteps, 8) : lenSteps);
    }

    onReport(cb) { this.reportListeners.push(cb); }
}

export const audio = new AudioManager();
