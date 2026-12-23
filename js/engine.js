// js/engine.js - Sound engine: Web Audio graph, voices, sequencer, live player and offline render.
// One engine builds the sound for live playback and for WAV export.

import { BLOCKS, clamp, cleanPatch, isFiniteNum } from './blocks.js';
import { genNotesAt, noteEventsAt, autoNotes, upstreamNoteSources, patternOf } from './arrange.js';

const TAU = Math.PI * 2;
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

function makeNoiseBuffer(ctx, seconds = 2.5) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let s = 0x1234567;
    for (let i = 0; i < len; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        d[i] = (s / 2147483648) - 1;
    }
    return buf;
}

const curveCache = new Map();
function tanhCurve(drive) {
    const key = 't' + drive.toFixed(2);
    if (curveCache.has(key)) return curveCache.get(key);
    const n = 1024, c = new Float32Array(n);
    const norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        c[i] = Math.tanh(x * drive) / (norm || 1);
    }
    curveCache.set(key, c);
    return c;
}
function quantCurve(bits) {
    const key = 'q' + bits;
    if (curveCache.has(key)) return curveCache.get(key);
    const n = 1024, c = new Float32Array(n);
    const levels = Math.pow(2, Math.max(1, bits) - 1);
    for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        c[i] = Math.round(x * levels) / levels;
    }
    curveCache.set(key, c);
    return c;
}

function applyEnv(param, t, peak, a, d, s, hold, r) {
    peak = Math.max(0.0002, peak);
    const tA = t + Math.max(0.001, a);
    const tD = tA + Math.max(0.01, d);
    const sus = Math.max(0.0001, peak * s);
    const tEnd = Math.max(t + hold, tD);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, tA);
    param.exponentialRampToValueAtTime(sus, tD);
    param.setValueAtTime(sus, tEnd);
    param.exponentialRampToValueAtTime(0.0001, tEnd + Math.max(0.01, r));
    return tEnd + r;
}

function shapeLfo(shape, phase) {
    const p = phase - Math.floor(phase);
    switch (shape) {
        case 'TRI': return 1 - 4 * Math.abs(p - 0.5);
        case 'SQUARE': return p < 0.5 ? 1 : -1;
        case 'SAW': return 2 * p - 1;
        default: return Math.sin(TAU * p);
    }
}

function hashRand(seed) {
    let s = (seed | 0) ^ 0x9e3779b9;
    s = Math.imul(s ^ (s >>> 16), 0x21f0aaad);
    s = Math.imul(s ^ (s >>> 15), 0x735a2d97);
    s ^= s >>> 15;
    return ((s >>> 0) / 4294967296) * 2 - 1;
}

// =====================================================================
//  SynthGraph
// =====================================================================
export class SynthGraph {
    constructor(ctx, patch, destination = null, opts = {}) {
        this.ctx = ctx;
        this.offline = !!opts.offline;
        this.destination = destination || ctx.destination;
        this.patch = patch;
        this.noiseBuf = makeNoiseBuffer(ctx, 2.5);
        this.waves = new Map();
        this.tableWaves = new Map();
        this.buses = new Map();
        this.channelGains = [];
        this.channelAnalysers = [];
        this.channelData = [];
        this.lastFreq = new Map();
        this.modValues = new Map();
        this.signature = null;
        this.irLength = -1;
        this.fxList = [];

        // --- master chain (persists across graph rebuilds)
        this.sum = ctx.createGain();
        this.masterFilter = ctx.createBiquadFilter();
        this.masterFilter.type = 'lowpass';
        this.masterFilter.frequency.value = 20000;
        this.masterFilter.Q.value = 0.5;
        this.masterGain = ctx.createGain();
        this.masterGain.gain.value = 0.8;
        this.masterAnalyser = null;
        if (!this.offline) {
            this.masterAnalyser = ctx.createAnalyser();
            this.masterAnalyser.fftSize = 1024;
        }
        this.limiter = ctx.createDynamicsCompressor();
        // Safety catch only: the mix should sit comfortably below this.
        this.limiter.threshold.value = -1.5;
        this.limiter.knee.value = 2;
        this.limiter.ratio.value = 12;
        this.limiter.attack.value = 0.004;
        this.limiter.release.value = 0.12;
        this.outGain = ctx.createGain();
        this.killGain = ctx.createGain();
        this.sum.connect(this.masterFilter);
        this.masterFilter.connect(this.masterGain);
        this.masterGain.connect(this.limiter);
        this.limiter.connect(this.outGain);
        if (this.masterAnalyser) this.outGain.connect(this.masterAnalyser);
        this.outGain.connect(this.killGain);
        this.killGain.connect(this.destination);

        this.build();
    }

    get now() { return this.ctx.currentTime; }

    // -------------------------------------------------------------- graph build

    computeSignature(patch) {
        return patch.nodes.map(n => n.id + ':' + n.type).join(',') + '|' + patch.wires.map(w => w.from + '>' + w.to + ':' + w.port).join(',');
    }

    sync(patch) {
        this.patch = patch;
        const sig = this.computeSignature(patch);
        if (sig !== this.signature) {
            this.teardownBuses();
            this.build();
        } else {
            this.updateFxParams();
            this.updateMix();
        }
    }

    teardownBuses() {
        for (const g of this.channelGains) { try { g.disconnect(); } catch (e) {} }
        for (const a of this.channelAnalysers) { try { a.disconnect(); } catch (e) {} }
        this.channelGains = [];
        this.channelAnalysers = [];
        for (const bus of this.buses.values()) {
            for (const n of bus.nodes || []) { try { n.disconnect(); } catch (e) {} }
        }
        this.buses.clear();
        this.fxList = [];
        this.irLength = -1;
        this.lastFreq.clear();
    }

    build() {
        const ctx = this.ctx, patch = this.patch;
        this.signature = this.computeSignature(patch);

        // mixer channels
        this.channelData = [];
        const mixer = patch.nodes.find(n => n.type === 'out');
        if (mixer?.data?.channels) this.channelData = mixer.data.channels;
        for (let i = 0; i < 8; i++) {
            const g = ctx.createGain();
            g.gain.value = 0;
            g.connect(this.sum);
            this.channelGains.push(g);
            if (!this.offline) {
                const an = ctx.createAnalyser();
                an.fftSize = 512;
                g.connect(an);
                this.channelAnalysers.push(an);
            }
        }

        // node buses
        for (const node of patch.nodes) {
            const def = BLOCKS[node.type];
            if (!def) continue;
            if (def.category === 'generator') {
                if (def.blown) this.buses.set(node.id, this.buildInstrument(node));
                else this.buses.set(node.id, this.buildGenerator(node));
            } else if (def.category === 'effect') {
                const bus = this.buildEffect(node);
                this.buses.set(node.id, bus);
                this.fxList.push(bus);
            } else if (node.type === 'heart') {
                // the heart beats on its own, mixed quietly under everything
                const g = ctx.createGain();
                g.gain.value = 0.42;
                g.connect(this.sum);
                this.buses.set(node.id, { kind: 'gen', out: g, voiceTarget: g, nodes: [g] });
            } else if (node.type === 'out') {
                this.buses.set(node.id, { kind: 'mixer', nodes: [] });
            }
        }

        // cables
        for (const w of patch.wires) {
            if (w.port && w.port.startsWith('p:')) continue;
            const src = this.buses.get(w.from);
            const dst = this.buses.get(w.to);
            if (!src || !dst || !src.out) continue;
            if (w.to === mixer?.id) {
                const m = /^ch([1-8])$/.exec(w.port);
                if (m) src.out.connect(this.channelGains[parseInt(m[1], 10) - 1]);
            } else if (dst.inp) {
                src.out.connect(dst.inp);
            }
        }

        // Which generators actually reach the mixer? Unwired blocks stay silent.
        this.audibleGens = new Set();
        const mixerNode = patch.nodes.find(n => n.type === 'out');
        if (mixerNode) {
            const outs = new Map();
            for (const w of patch.wires) {
                if (w.port && w.port.startsWith('p:')) continue;
                if (!outs.has(w.from)) outs.set(w.from, []);
                outs.get(w.from).push(w.to);
            }
            for (const node of patch.nodes) {
                if (BLOCKS[node.type]?.category !== 'generator') continue;
                const seen = new Set([node.id]), stack = [node.id];
                let ok = false;
                while (stack.length) {
                    const cur = stack.pop();
                    if (cur === mixerNode.id) { ok = true; break; }
                    for (const nxt of outs.get(cur) || []) if (!seen.has(nxt)) { seen.add(nxt); stack.push(nxt); }
                }
                if (ok) this.audibleGens.add(node.id);
            }
        }

        this.updateFxParams(true);
        this.updateMix();
    }

    buildGenerator(node) {
        const ctx = this.ctx;
        const g = ctx.createGain();
        const bus = { kind: 'gen', out: g, voiceTarget: g, nodes: [g] };
        if (node.type === 'break') {
            // Keep the shaper input attenuated so the crunch saturates the peaks
            // instead of turning the whole break into a loud square wave.
            const pre = ctx.createGain();
            pre.gain.value = 0.62;
            const shaper = ctx.createWaveShaper();
            const crunch = clamp(node.params?.crunch ?? 0.3, 0, 1);
            shaper.curve = tanhCurve(0.9 + crunch * 1.8);
            pre.connect(shaper);
            shaper.connect(g);
            bus.voiceTarget = pre;
            bus.nodes.push(pre, shaper);
        }
        return bus;
    }

    buildInstrument(node) {
        const ctx = this.ctx;
        const inp = ctx.createGain();
        const out = ctx.createGain();
        const wet = ctx.createGain();
        const nodes = [inp, out, wet];
        let a, b, shaper;
        if (node.type === 'flute') {
            a = ctx.createBiquadFilter(); a.type = 'lowpass'; a.frequency.value = 2800; a.Q.value = 0.6;
            b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = 1150; b.Q.value = 0.8;
            inp.connect(a); a.connect(b); b.connect(wet); wet.connect(out);
            nodes.push(a, b);
            wet.gain.value = 1.5;
            this.buses.set(node.id + ':aux', { freqBand: b, freqLow: a });
        } else if (node.type === 'kazoo') {
            shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.4);
            b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = 1200; b.Q.value = 0.7;
            inp.connect(shaper); shaper.connect(b); b.connect(wet); wet.connect(out);
            nodes.push(shaper, b);
            wet.gain.value = 1.35;
            this.buses.set(node.id + ':aux', { freqBand: b });
        } else {
            a = ctx.createBiquadFilter(); a.type = 'highpass'; a.frequency.value = 240; a.Q.value = 0.7;
            shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.25);
            b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = 900; b.Q.value = 0.9;
            inp.connect(a); a.connect(shaper); shaper.connect(b); b.connect(wet); wet.connect(out);
            nodes.push(a, shaper, b);
            wet.gain.value = 0.95;
            this.buses.set(node.id + ':aux', { freqBand: b, freqLow: a });
        }
        return { kind: 'inst', inp, out, voiceTarget: inp, wet, nodes };
    }

    makeImpulse(seconds) {
        const ctx = this.ctx;
        const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
        const buf = ctx.createBuffer(2, len, ctx.sampleRate);
        let s = 0xabcdef ^ Math.floor(seconds * 1000);
        const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 2147483648) - 1; };
        for (let c = 0; c < 2; c++) {
            const d = buf.getChannelData(c);
            for (let i = 0; i < len; i++) {
                const t = i / len;
                d[i] = rnd() * Math.pow(1 - t, 2.4) * (i < 200 ? i / 200 : 1);
            }
        }
        return buf;
    }

    buildEffect(node) {
        const ctx = this.ctx;
        const inp = ctx.createGain(); inp.gain.value = 1;
        const out = ctx.createGain(); out.gain.value = 1;
        const dry = ctx.createGain(); dry.gain.value = 1;
        inp.connect(dry); dry.connect(out);
        const bus = { kind: 'fx', type: node.type, inp, out, dry, nodes: [inp, out, dry], fx: {}, id: node.id };

        if (node.type === 'butter') {
            const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 160; low.gain.value = 2.5;
            const shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.6);
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6200; lp.Q.value = 0.6;
            const wet = ctx.createGain(); wet.gain.value = 0.3;
            inp.connect(low); low.connect(shaper); shaper.connect(lp); lp.connect(wet); wet.connect(out);
            Object.assign(bus.fx, { low, shaper, lp, wet });
            bus.nodes.push(low, shaper, lp, wet);
        } else if (node.type === 'delay') {
            const dA = ctx.createDelay(2.0); dA.delayTime.value = 0.3;
            const dB = ctx.createDelay(2.0); dB.delayTime.value = 0.2;
            const panA = ctx.createStereoPanner(); panA.pan.value = -0.45;
            const panB = ctx.createStereoPanner(); panB.pan.value = 0.45;
            const fb = ctx.createGain(); fb.gain.value = 0.25;
            const wetA = ctx.createGain(); wetA.gain.value = 0.2;
            const wetB = ctx.createGain(); wetB.gain.value = 0.15;
            inp.connect(dA);
            dA.connect(panA); panA.connect(wetA); wetA.connect(out);
            dA.connect(dB); dB.connect(panB); panB.connect(wetB); wetB.connect(out);
            dB.connect(fb); fb.connect(dA);
            Object.assign(bus.fx, { dA, dB, panA, panB, fb, wetA, wetB });
            bus.nodes.push(dA, dB, panA, panB, fb, wetA, wetB);
        } else if (node.type === 'reverb') {
            const conv = ctx.createConvolver();
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = 0.5;
            const wet = ctx.createGain(); wet.gain.value = 0.25;
            inp.connect(conv); conv.connect(lp); lp.connect(wet); wet.connect(out);
            Object.assign(bus.fx, { conv, lp, wet, irLen: -1 });
            bus.nodes.push(conv, lp, wet);
        } else if (node.type === 'filter') {
            const bq = ctx.createBiquadFilter(); bq.type = 'lowpass'; bq.frequency.value = 3200; bq.Q.value = 1.5;
            const wet = ctx.createGain(); wet.gain.value = 1;
            inp.connect(bq); bq.connect(wet); wet.connect(out);
            Object.assign(bus.fx, { bq, wet });
            bus.nodes.push(bq, wet);
        } else if (node.type === 'bitcrush') {
            const shaper = ctx.createWaveShaper(); shaper.curve = quantCurve(6);
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = 0.5;
            const wet = ctx.createGain(); wet.gain.value = 0.45;
            inp.connect(shaper); shaper.connect(lp); lp.connect(wet); wet.connect(out);
            Object.assign(bus.fx, { shaper, lp, wet });
            bus.nodes.push(shaper, lp, wet);
        } else if (node.type === 'drive') {
            const pre = ctx.createGain(); pre.gain.value = 1.4;
            const shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(2);
            const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200; tone.Q.value = 0.6;
            const wet = ctx.createGain(); wet.gain.value = 0.3;
            inp.connect(pre); pre.connect(shaper); shaper.connect(tone); tone.connect(wet); wet.connect(out);
            Object.assign(bus.fx, { pre, shaper, tone, wet });
            bus.nodes.push(pre, shaper, tone, wet);
        }
        return bus;
    }

    updateFxParams(force = false, atTime = null, onlyIds = null) {
        const now = atTime ?? this.ctx.currentTime;
        for (const bus of this.fxList) {
            if (onlyIds && !onlyIds.has(bus.id)) continue;
            const node = this.patch.nodes.find(n => n.id === bus.id);
            if (!node) continue;
            const P = (name, d) => {
                const def = BLOCKS[node.type]?.params?.[name];
                if (!def) return d;
                const v = this.param(node, name);
                return isFiniteNum(v) ? v : d;
            };
            const fx = bus.fx;
            const set = (param, v) => {
                try { param.cancelScheduledValues(now); param.setTargetAtTime(v, now, 0.018); } catch (e) { param.value = v; }
            };
            switch (bus.type) {
                case 'butter': {
                    const fat = P('fat', 0.6), mix = P('mix', 0.7), level = P('level', 0.8);
                    set(fx.low.gain, fat * 4.5);
                    fx.shaper.curve = tanhCurve(1.1 + fat * 1.3);
                    set(fx.lp.frequency, 2800 + fat * 4800);
                    set(fx.wet.gain, mix * 0.55 / (1 + fat * 0.9));
                    set(bus.dry.gain, 1 - mix * 0.30);
                    set(bus.out.gain, 0.35 + level * 0.8);
                    break;
                }
                case 'delay': {
                    const fb = clamp(P('feedback', 0.4), 0, 0.92), time = clamp(P('time', 0.3), 0.03, 0.7), mix = clamp(P('mix', 0.3), 0, 1);
                    set(fx.dA.delayTime, time);
                    set(fx.dB.delayTime, time * 0.68);
                    set(fx.fb.gain, fb * 0.6);
                    set(fx.wetA.gain, mix * 0.55);
                    set(fx.wetB.gain, mix * 0.40);
                    set(bus.dry.gain, 1 - mix * 0.25);
                    break;
                }
                case 'reverb': {
                    const len = Math.round(clamp(P('length', 0.6), 0.1, 1) * 20) / 20, dark = clamp(P('dark', 0.5), 0, 1), mix = clamp(P('mix', 0.35), 0, 1);
                    const seconds = 0.4 + len * 2.8;
                    if (fx.irLen !== len) {
                        fx.conv.buffer = this.makeImpulse(seconds);
                        fx.irLen = len;
                    }
                    set(fx.lp.frequency, 20000 - dark * 17000);
                    set(fx.wet.gain, mix * 0.65);
                    set(bus.dry.gain, 1 - mix * 0.20);
                    break;
                }
                case 'filter': {
                    const mode = node.params?.mode || 'LP';
                    fx.bq.type = mode === 'HP' ? 'highpass' : mode === 'BP' ? 'bandpass' : 'lowpass';
                    const cutoff = clamp(P('cutoff', 0.6), 0, 1), res = clamp(P('res', 0.3), 0, 1), mix = clamp(P('mix', 1), 0, 1);
                    set(fx.bq.frequency, 55 * Math.pow(2, cutoff * 7.9));
                    set(fx.bq.Q, 0.7 + res * 4.2);
                    set(fx.wet.gain, mix);
                    set(bus.dry.gain, 1 - mix);
                    break;
                }
                case 'bitcrush': {
                    const bits = Math.round(clamp(P('bits', 6), 1, 12)), rate = clamp(P('rate', 0.5), 0.05, 1), mix = clamp(P('mix', 0.7), 0, 1);
                    fx.shaper.curve = quantCurve(bits);
                    set(fx.lp.frequency, 1000 + rate * 9500);
                    set(fx.wet.gain, mix * 0.7);
                    set(bus.dry.gain, 1 - mix * 0.55);
                    break;
                }
                case 'drive': {
                    const gain = clamp(P('gain', 0.5), 0, 1), tone = clamp(P('tone', 0.6), 0, 1), mix = clamp(P('mix', 0.8), 0, 1);
                    set(fx.pre.gain, 0.65 + gain * 2.2);
                    fx.shaper.curve = tanhCurve(1.1 + gain * 2.4);
                    set(fx.tone.frequency, 550 + tone * 8500);
                    set(fx.wet.gain, mix * 0.42 / (1 + gain * 0.4));
                    set(bus.dry.gain, 1 - mix * 0.55);
                    break;
                }
            }
        }
        if (force) this.updateMix();
    }

    updateMix() {
        const now = this.ctx.currentTime;
        const patch = this.patch;
        const mixer = patch.nodes.find(n => n.type === 'out');
        const master = clamp(mixer?.params?.master ?? 0.8, 0, 1.25);
        const anySolo = this.channelData.some(c => c.solo);
        this.channelData.forEach((c, i) => {
            const g = this.channelGains[i];
            if (!g) return;
            const on = c.approved && !c.mute && (!anySolo || c.solo);
            const lvl = isFiniteNum(c.level) ? c.level : 0.78;
            const target = on ? lvl * 1.15 : 0;
            try { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(target, now, 0.015); } catch (e) { g.gain.value = target; }
        });
        try {
            this.masterGain.gain.cancelScheduledValues(now);
            this.masterGain.gain.setTargetAtTime(master * 0.85, now, 0.015);
        } catch (e) { this.masterGain.gain.value = master * 0.85; }
    }

    fadeOut() {
        const now = this.ctx.currentTime;
        try {
            this.killGain.gain.cancelScheduledValues(now);
            this.killGain.gain.setValueAtTime(this.killGain.gain.value, now);
            this.killGain.gain.linearRampToValueAtTime(0.0001, now + 0.07);
        } catch (e) { this.killGain.gain.value = 0; }
    }

    restoreAudio() {
        const now = this.ctx.currentTime;
        try {
            this.killGain.gain.cancelScheduledValues(now);
            this.killGain.gain.setValueAtTime(1, now);
            this.outGain.gain.cancelScheduledValues(now);
            this.outGain.gain.setValueAtTime(1, now);
            this.masterFilter.frequency.cancelScheduledValues(now);
            this.masterFilter.frequency.setValueAtTime(20000, now);
        } catch (e) { this.killGain.gain.value = 1; }
        this.updateMix();
    }

    setMods(map) { this.modValues = map || new Map(); }

    param(node, name) {
        const def = BLOCKS[node.type]?.params[name];
        if (!def) return 0;
        let v = node.params ? node.params[name] : undefined;
        if (def.type === 'choice') return v ?? def.default;
        if (!isFiniteNum(v)) v = def.default;
        if (def.type !== 'toggle') {
            const mod = this.modValues.get(node.id + ':' + name);
            if (mod) {
                // modulation is added in knob position (0..1), not raw units
                const pos = (v - def.min) / (def.max - def.min);
                const p2 = clamp(pos + mod, 0, 1);
                v = def.min + p2 * (def.max - def.min);
            }
        }
        return v;
    }

    // -------------------------------------------------------------- levels / meters

    getLevels() {
        if (!this.masterAnalyser) return { channels: new Array(8).fill(0), master: 0, limit: false };
        const rms = (an) => {
            const arr = new Float32Array(an.fftSize);
            an.getFloatTimeDomainData(arr);
            let sum = 0, peak = 0;
            for (let i = 0; i < arr.length; i++) { sum += arr[i] * arr[i]; peak = Math.max(peak, Math.abs(arr[i])); }
            return { rms: Math.sqrt(sum / arr.length), peak };
        };
        const channels = this.channelAnalysers.map(an => clamp(rms(an).rms * 4.0, 0, 1));
        const m = rms(this.masterAnalyser);
        const red = typeof this.limiter.reduction === 'number' ? this.limiter.reduction : 0;
        return { channels, master: clamp(m.rms * 4.2, 0, 1), limit: red < -1.5 || m.peak > 0.97 };
    }

    // -------------------------------------------------------------- oscillators / helpers

    osc(type, freq, t, stopT) {
        const o = this.ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        o.start(t);
        o.stop(stopT);
        return o;
    }

    noise(t, stopT) {
        const s = this.ctx.createBufferSource();
        s.buffer = this.noiseBuf;
        s.loop = true;
        s.start(t, ((t * 13.7) % 2.3 + 2.3) % 2.3);
        s.stop(stopT);
        return s;
    }

    gain(v = 1) { const g = this.ctx.createGain(); g.gain.value = v; return g; }

    filter(type, freq, q = 0.7) {
        const f = this.ctx.createBiquadFilter();
        f.type = type; f.frequency.value = freq; f.Q.value = q;
        return f;
    }

    pulseWave(width) {
        const key = width.toFixed(2);
        if (this.waves.has(key)) return this.waves.get(key);
        const n = 28;
        const real = new Float32Array(n), imag = new Float32Array(n);
        for (let i = 1; i < n; i++) real[i] = (4 / (i * Math.PI)) * Math.sin(Math.PI * i * width);
        const w = this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });
        this.waves.set(key, w);
        return w;
    }

    tableWave(type, offset) {
        const ctx = this.ctx;
        const node = this.patch.nodes.find(n => n.id === this._curNodeId);
        const data = node ? (patternOf(node, this.curPat) || node.data) : null;
        const table = (data?.table && data.table.length === 32) ? data.table : new Array(32).fill(8);
        const key = offset + '|' + table.join(',');
        if (this.tableWaves.has(key)) return this.tableWaves.get(key);
        const n = 20;
        const real = new Float32Array(n), imag = new Float32Array(n);
        for (let i = 1; i < n; i++) {
            const a = table[(i * 2 + offset) % 32] / 15;
            const b = table[(i * 2 + 1 + offset) % 32] / 15;
            imag[i] = ((a * 2 - 1) / Math.pow(i, 1.15)) + (i === 1 ? 0.35 : 0);
            real[i] = ((b * 2 - 1) / Math.pow(i, 1.15)) * 0.8;
        }
        const w = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
        if (this.tableWaves.size > 64) this.tableWaves.clear();
        this.tableWaves.set(key, w);
        return w;
    }

    // -------------------------------------------------------------- voice dispatch

    trigger(nodeId, notes, time, stepSec, meta = {}) {
        const node = this.patch.nodes.find(n => n.id === nodeId);
        const bus = this.buses.get(nodeId);
        if (!node || !bus) return;
        for (const note of notes) {
            try {
                this._curNodeId = nodeId;
                this.playVoice(node, bus, note, time, stepSec, meta);
            } catch (e) {
                console.error('Voice error', node.type, e);
                break;
            }
        }
    }

    playVoice(node, bus, note, t, stepSec, meta) {
        const out = bus.voiceTarget || bus.out;
        switch (node.type) {
            case 'pulse': return this.vPulse(node, out, note, t, stepSec);
            case 'wave': return this.vWave(node, out, note, t, stepSec);
            case 'noise': return this.vNoise(node, out, note, t, stepSec);
            case 'bass': return this.vBass(node, out, note, t, stepSec);
            case 'break': return this.vBreak(node, out, note, t, stepSec);
            case 'wind': return this.vWind(node, out, note, t, stepSec);
            case 'synth': return this.vSynth(node, out, note, t, stepSec);
            case 'pad': return this.vPad(node, out, note, t, stepSec);
            case 'flute': case 'kazoo': case 'harmonica': return this.vInstrument(node, out, note, t, stepSec);
            case 'heart': return this.vHeart(node, out, t);
        }
    }

    // -------------------------------------------------------------- drum helpers

    dKick(out, t, amp, pitch = 1) {
        const ctx = this.ctx;
        const stop = t + 0.42;
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(165 * pitch, t);
        o.frequency.exponentialRampToValueAtTime(46 * pitch, t + 0.095);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        o.connect(g); g.connect(out); o.start(t); o.stop(stop);
        // click
        const n = this.noise(t, t + 0.03);
        const hp = this.filter('highpass', 1800, 0.7);
        const ng = this.gain(0);
        ng.gain.setValueAtTime(amp * 0.28, t);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
        n.connect(hp); hp.connect(ng); ng.connect(out);
    }

    dSnare(out, t, amp, tone = 0.55, decayT = 0.17) {
        const ctx = this.ctx;
        const stop = t + decayT + 0.12;
        const n = this.noise(t, stop);
        const bp = this.filter('bandpass', 1600 + tone * 1600, 0.8);
        const hp = this.filter('highpass', 500, 0.7);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(amp * 1.0, t + 0.003);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + decayT);
        n.connect(hp); hp.connect(bp); bp.connect(ng); ng.connect(out);
        const o = ctx.createOscillator(); o.type = 'triangle';
        o.frequency.setValueAtTime(190, t);
        o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0001, t);
        og.gain.linearRampToValueAtTime(amp * 0.5, t + 0.003);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.14);
    }

    dHat(out, t, amp, open = false) {
        const dec = open ? 0.26 : 0.045;
        const n = this.noise(t, t + dec + 0.05);
        const hp = this.filter('highpass', 6800, 0.8);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp * 4.2, t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
        n.connect(hp); hp.connect(g); g.connect(out);
        // metallic ring: two square oscillators
        for (const f of [8420, 9310]) {
            const o = this.osc('square', f, t, t + dec + 0.03);
            const og = this.gain(0);
            og.gain.setValueAtTime(amp * 0.32, t);
            og.gain.exponentialRampToValueAtTime(0.0001, t + dec * 0.8);
            o.connect(og); og.connect(out);
        }
    }

    dClap(out, t, amp, tone = 0.6) {
        const ctx = this.ctx;
        const bp = this.filter('bandpass', 1400 + tone * 1600, 1.1);
        bp.connect(out);
        const bursts = [0, 0.012, 0.026, 0.04];
        bursts.forEach((off, i) => {
            const tail = i === bursts.length - 1 ? 0.2 : 0.02;
            const n = this.noise(t + off, t + off + tail + 0.05);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t + off);
            g.gain.linearRampToValueAtTime(amp * (i === bursts.length - 1 ? 0.42 : 0.34), t + off + 0.002);
            g.gain.exponentialRampToValueAtTime(0.0001, t + off + tail);
            n.connect(g); g.connect(bp);
        });
    }

    // -------------------------------------------------------------- generators

    vPulse(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const freq = midiToFreq(note.midi + p('pitch'));
        const width = clamp(p('width'), 0.05, 0.95);
        const hold = Math.max(0.04, note.len * stepSec);
        const osc = this.ctx.createOscillator();
        osc.setPeriodicWave(this.pulseWave(width));
        osc.frequency.setValueAtTime(freq, t);
        const g = this.ctx.createGain();
        const peak = 0.6 * p('level') * note.vel;
        applyEnv(g.gain, t, peak, 0.004, 0.035, 0.72, hold, 0.045);
        osc.connect(g); g.connect(out);
        osc.start(t); osc.stop(t + hold + 0.14);
    }

    vWave(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const freq = midiToFreq(note.midi + p('pitch'));
        const table = Math.round(p('table'));
        const hold = Math.max(0.04, note.len * stepSec);
        const osc = this.ctx.createOscillator();
        osc.setPeriodicWave(this.tableWave('wave', table));
        osc.frequency.setValueAtTime(freq, t);
        const g = this.ctx.createGain();
        const peak = 0.6 * p('level') * note.vel;
        applyEnv(g.gain, t, peak, 0.004, 0.05, 0.82, hold, 0.06);
        osc.connect(g); g.connect(out);
        osc.start(t); osc.stop(t + hold + 0.16);
    }

    vNoise(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const ctx = this.ctx;
        const mode = p('mode') || 'Snare';
        const tone = clamp(p('tone'), 0, 1);
        const decay = clamp(p('decay'), 0.02, 2);
        const amp = 0.55 * p('level') * (note.vel ?? 0.9);
        switch (mode) {
            case 'Kick': this.dKick(out, t, amp * 1.35, 0.9 + tone * 0.35); break;
            case 'Snare': this.dSnare(out, t, amp * 1.15, tone, 0.06 + decay * 0.55); break;
            case 'Hat': this.dHat(out, t, amp * 1.3, decay > 0.35); break;
            case 'Clap': this.dClap(out, t, amp * 2.3, tone); break;
            case 'Metal': {
                const base = 420 + tone * 260;
                const ratios = [1, 1.414, 1.732, 2.236, 2.646, 3.317];
                const bp = this.filter('bandpass', 4600 + tone * 1600, 1.4);
                const g = ctx.createGain();
                const dec = 0.08 + decay;
                applyEnv(g.gain, t, amp * 1.1, 0.002, dec, 0.1, 0.02, 0.08);
                for (const r of ratios) {
                    const o = this.osc('square', base * r, t, t + dec + 0.16);
                    o.connect(bp);
                }
                bp.connect(g); g.connect(out);
                break;
            }
            case 'Hiss': {
                const hold = 0.1 + decay * 0.4;
                const n = this.noise(t, t + hold + 0.4);
                const hp = this.filter('highpass', 3500 + tone * 3500, 0.7);
                const g = ctx.createGain();
                applyEnv(g.gain, t, amp * 0.6, 0.01, 0.2 + decay * 0.4, 0.25, hold, 0.2);
                n.connect(hp); hp.connect(g); g.connect(out);
                break;
            }
            case 'Zap': {
                const o = ctx.createOscillator(); o.type = 'sawtooth';
                o.frequency.setValueAtTime(1500 + tone * 1200, t);
                o.frequency.exponentialRampToValueAtTime(70, t + 0.04 + decay * 0.18);
                const g = ctx.createGain();
                const dec = 0.05 + decay * 0.4;
                applyEnv(g.gain, t, amp * 0.8, 0.002, dec, 0.05, 0.01, 0.05);
                o.connect(g); g.connect(out); o.start(t); o.stop(t + dec + 0.12);
                break;
            }
            case 'Siren': {
                const hold = Math.max(0.15, decay);
                const base = 520 + tone * 420;
                const o = ctx.createOscillator(); o.type = 'triangle';
                o.frequency.setValueAtTime(base, t);
                const lfo = ctx.createOscillator(); lfo.frequency.value = 1.6 + tone * 1.4;
                const lg = ctx.createGain(); lg.gain.value = base * 0.28;
                lfo.connect(lg); lg.connect(o.frequency);
                const g = ctx.createGain();
                applyEnv(g.gain, t, amp * 0.65, 0.03, 0.08, 0.75, hold, 0.18);
                o.connect(g); g.connect(out);
                o.start(t); o.stop(t + hold + 0.3); lfo.start(t); lfo.stop(t + hold + 0.3);
                break;
            }
            case 'Wind': {
                const hold = Math.max(0.2, decay);
                const n = this.noise(t, t + hold + 0.6);
                const bp = this.filter('bandpass', 380 + tone * 900, 1.4);
                const lfo = this.osc('sine', 0.7, t, t + hold + 0.6);
                const lg = this.gain(180); lfo.connect(lg); lg.connect(bp.frequency);
                const g = ctx.createGain();
                applyEnv(g.gain, t, amp * 0.75, 0.15, 0.2, 0.8, hold, 0.35);
                n.connect(bp); bp.connect(g); g.connect(out);
                break;
            }
            case 'Rumble': {
                const hold = 0.3 + decay;
                const n = this.noise(t, t + hold + 0.6);
                const lp = this.filter('lowpass', 90 + tone * 160, 0.9);
                const g = ctx.createGain();
                applyEnv(g.gain, t, amp * 0.95, 0.03, 0.25 + decay * 0.4, 0.7, hold, 0.4);
                n.connect(lp); lp.connect(g); g.connect(out);
                break;
            }
            case 'Crackle':
            default: {
                // sparse crackling noise: amplitude gated by a pulse LFO
                const hold = 0.08 + decay;
                const n = this.noise(t, t + hold + 0.2);
                const bp = this.filter('bandpass', 2200 + tone * 2800, 0.9);
                const g = ctx.createGain();
                applyEnv(g.gain, t, amp * 0.8, 0.002, 0.08 + decay * 0.3, 0.2, hold * 0.5, 0.08);
                n.connect(bp); bp.connect(g); g.connect(out);
                break;
            }
        }
    }

    glideTo(node, key, osc, freq, t, glide) {
        const prev = this.lastFreq.get(key);
        if (prev && glide > 0.001 && Math.abs(prev - freq) > 0.01) {
            osc.frequency.setValueAtTime(prev, t);
            osc.frequency.exponentialRampToValueAtTime(freq, t + 0.02 + glide * 0.18);
        } else {
            osc.frequency.setValueAtTime(freq, t);
        }
        this.lastFreq.set(key, freq);
    }

    vBass(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const ctx = this.ctx;
        const mode = p('mode') || 'Reese';
        const freq = midiToFreq(note.midi - 12 + p('pitch'));
        const hold = Math.max(0.05, note.len * stepSec);
        const amp = 0.6 * p('level') * note.vel;
        const cutoff = clamp(p('cutoff'), 0, 1), det = clamp(p('det'), 0, 1), tone = clamp(p('tone'), 0, 1), glide = clamp(p('glide'), 0, 1);
        const g = ctx.createGain();

        const finish = (endT) => { g.connect(out); };
        switch (mode) {
            case 'Sub': {
                const end = applyEnv(g.gain, t, amp, 0.01, 0.2, 0.88, hold, 0.1);
                const o = ctx.createOscillator(); o.type = 'sine';
                this.glideTo(node, node.id, o, freq, t, glide);
                o.connect(g); o.start(t); o.stop(end + 0.05);
                finish(); break;
            }
            case 'Reese': {
                const end = applyEnv(g.gain, t, amp, 0.01, 0.18, 0.82, hold, 0.12);
                const lp = this.filter('lowpass', 80 * Math.pow(2, cutoff * 5.6), 1.8);
                lp.connect(g);
                for (const sign of [-1, 1]) {
                    const o = ctx.createOscillator(); o.type = 'sawtooth';
                    this.glideTo(node, node.id, o, freq, t, glide);
                    o.detune.value = sign * (5 + det * 24 + tone * 8);
                    o.connect(lp); o.start(t); o.stop(end + 0.05);
                }
                const sub = ctx.createOscillator(); sub.type = 'sine';
                this.glideTo(node, node.id + ':sub', sub, freq, t, glide);
                const sg = this.gain(0.42); sub.connect(sg); sg.connect(g); sub.start(t); sub.stop(end + 0.05);
                finish(); break;
            }
            case '808': {
                const dec = 0.3 + (1 - tone) * 0.25 + hold * 0.5;
                const end = applyEnv(g.gain, t, amp * 1.0, 0.004, dec, 0.02, hold * 0.4, 0.25);
                const o = ctx.createOscillator(); o.type = 'sine';
                o.frequency.setValueAtTime(freq * 1.65, t);
                o.frequency.exponentialRampToValueAtTime(freq, t + 0.055);
                const shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.3 + tone * 1.4);
                o.connect(shaper); shaper.connect(g); o.start(t); o.stop(Math.max(end, t + 0.35) + 0.05);
                finish(); break;
            }
            case 'Acid': {
                const end = applyEnv(g.gain, t, amp, 0.005, 0.16, 0.55, hold, 0.08);
                const lp = this.filter('lowpass', 200, 6.5);
                const base = 95 * Math.pow(2, cutoff * 5.0);
                const peak = Math.min(6500, base * (1.4 + tone * 4.2));
                lp.frequency.setValueAtTime(peak, t);
                lp.frequency.exponentialRampToValueAtTime(Math.max(60, base * 0.55), t + 0.06 + (1 - tone) * 0.15);
                lp.connect(g);
                const o = ctx.createOscillator(); o.type = 'sawtooth';
                this.glideTo(node, node.id, o, freq, t, glide);
                o.connect(lp); o.start(t); o.stop(end + 0.05);
                finish(); break;
            }
            case 'Hoover': {
                const end = applyEnv(g.gain, t, amp * 0.9, 0.015, 0.24, 0.72, hold, 0.1);
                const lp = this.filter('lowpass', 120 * Math.pow(2, cutoff * 5.2), 1.6);
                lp.connect(g);
                [-1, 0, 1].forEach((k, i) => {
                    const o = ctx.createOscillator(); o.type = i === 1 ? 'sawtooth' : 'sawtooth';
                    this.glideTo(node, node.id, o, freq, t, glide);
                    o.detune.value = k * (10 + det * 34);
                    o.connect(lp); o.start(t); o.stop(end + 0.05);
                });
                finish(); break;
            }
            case 'FM': {
                const end = applyEnv(g.gain, t, amp, 0.005, 0.22, 0.5, hold, 0.1);
                const car = ctx.createOscillator(); car.type = 'sine';
                this.glideTo(node, node.id, car, freq, t, glide);
                const mod = ctx.createOscillator(); mod.type = 'sine';
                mod.frequency.setValueAtTime(freq * 2, t);
                const mg = ctx.createGain();
                mg.gain.setValueAtTime(freq * (1 + tone * 4), t);
                mg.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.25), t + 0.22);
                mod.connect(mg); mg.connect(car.frequency);
                car.connect(g);
                car.start(t); car.stop(end + 0.05); mod.start(t); mod.stop(end + 0.05);
                finish(); break;
            }
            case 'Growl': {
                const end = applyEnv(g.gain, t, amp * 0.95, 0.01, 0.18, 0.74, hold, 0.1);
                const base = 140 * Math.pow(2, cutoff * 4.2);
                const lp = this.filter('lowpass', base, 2.8);
                const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 11 + tone * 14;
                const lg = this.gain(base * 0.55); lfo.connect(lg); lg.connect(lp.frequency);
                const shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.4 + tone * 2.0);
                lp.connect(shaper); shaper.connect(g);
                for (const d of [-1, 1]) {
                    const o = ctx.createOscillator(); o.type = 'sawtooth';
                    this.glideTo(node, node.id, o, freq, t, glide);
                    o.detune.value = d * (4 + det * 26);
                    o.connect(lp); o.start(t); o.stop(end + 0.05);
                }
                lfo.start(t); lfo.stop(end + 0.05);
                finish(); break;
            }
            case 'Square':
            default: {
                const end = applyEnv(g.gain, t, amp, 0.005, 0.12, 0.82, hold, 0.06);
                const lp = this.filter('lowpass', 180 * Math.pow(2, cutoff * 5.2), 1.2);
                lp.connect(g);
                const o = ctx.createOscillator(); o.type = 'square';
                this.glideTo(node, node.id, o, freq, t, glide);
                o.connect(lp); o.start(t); o.stop(end + 0.05);
                const sub = ctx.createOscillator(); sub.type = 'sine';
                this.glideTo(node, node.id + ':sub', sub, freq / 2, t, glide);
                const sg = this.gain(0.38); sub.connect(sg); sg.connect(g); sub.start(t); sub.stop(end + 0.05);
                finish(); break;
            }
        }
    }

    vBreak(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const data = patternOf(node, this.curPat) || node.data || {};
        const slices = data.slices || [];
        const stepIdx = note.slice ?? 0;
        const slice = clamp(Math.round(slices[stepIdx % slices.length] ?? 0), 0, 15);
        const speed = p('speed');
        const pitch = Math.pow(2, (p('pitch') + (stepIdx % 4 === 3 ? 2 : 0)) / 12) * speed;
        const amp = 0.68 * p('level') * (note.vel ?? 0.9);
        const map = ['K', 'S', 'H', 'KH', 'S', 'K', 'H', 'Sg', 'K', 'S', 'H', 'KS', 'Sg', 'H', 'K', 'SH'];
        const kind = map[slice % 16];
        if (kind.includes('K')) this.dKick(out, t, amp * 1.05, pitch);
        if (kind.includes('S')) this.dSnare(out, t, amp * (kind === 'Sg' ? 0.5 : 0.85), 0.55, 0.15 / pitch);
        if (kind.includes('H')) this.dHat(out, t, amp * 0.32, slice === 6 || slice === 13);
    }

    vWind(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const ctx = this.ctx;
        const pucker = clamp(p('pucker'), 0, 1), gusts = clamp(p('gusts'), 0, 1), tone = clamp(p('tone'), 0, 1);
        const pitch = p('pitch');
        const attack = clamp(p('attack'), 0.01, 2), release = clamp(p('release'), 0.01, 4);
        const hold = Math.max(0.12, note.len * stepSec);
        const end = t + hold + release + 0.1;
        const amp = 0.75 * clamp(p('level'), 0, 1) * (note.vel ?? 0.85);
        const baseFreq = (300 + tone * 900 + pucker * 650) * Math.pow(2, pitch / 12) * Math.pow(2, ((note.midi - 60) / 12) * 0.5);
        const n = this.noise(t, end + 0.1);
        const bp = this.filter('bandpass', baseFreq, 1.0 + pucker * 2.2);
        const g = ctx.createGain();
        applyEnv(g.gain, t, amp, attack, 0.15, 0.8, hold, release);
        // gusts wobble loudness and brightness
        const lfo1 = ctx.createOscillator(); lfo1.frequency.value = 0.45 + gusts * 2.1;
        const lg1 = this.gain(baseFreq * 0.3 * gusts); lfo1.connect(lg1); lg1.connect(bp.frequency);
        const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.27 + gusts * 1.3;
        const lg2 = this.gain(amp * 0.22 * gusts); lfo2.connect(lg2); lg2.connect(g.gain);
        lfo1.start(t); lfo1.stop(end); lfo2.start(t); lfo2.stop(end);
        n.connect(bp); bp.connect(g); g.connect(out);
        if (pucker > 0.5) {
            // whistle two octaves above the air
            const n2 = this.noise(t, end + 0.05);
            const bp2 = this.filter('bandpass', baseFreq * 4 * (0.9 + (pucker - 0.5) * 0.5), 8);
            const g2 = ctx.createGain();
            applyEnv(g2.gain, t, amp * 0.12 * (pucker - 0.5) * 2, attack + 0.02, 0.1, 0.7, hold, release);
            n2.connect(bp2); bp2.connect(g2); g2.connect(out);
        }
    }

    vInstrument(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const ctx = this.ctx;
        const freq = midiToFreq(note.midi);
        const hold = Math.max(0.06, note.len * stepSec);
        const amp = 0.6 * p('level') * (note.vel ?? 0.85);
        const g = ctx.createGain();
        g.connect(out);
        if (node.type === 'flute') {
            const tone = clamp(p('tone'), 0, 1), breath = clamp(p('breath'), 0, 1);
            const end = applyEnv(g.gain, t, amp, 0.06, 0.12, 0.85, hold, 0.18);
            const lp = this.filter('lowpass', 1100 + tone * 3200, 1.0);
            lp.connect(g);
            const o1 = ctx.createOscillator(); o1.type = 'triangle';
            const o2 = ctx.createOscillator(); o2.type = 'sine';
            for (const o of [o1, o2]) {
                o.frequency.setValueAtTime(freq, t);
                const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
                const vg = this.gain(5); vib.connect(vg); vg.connect(o.detune);
                vib.start(t); vib.stop(end + 0.05);
                o.connect(lp); o.start(t); o.stop(end + 0.05);
            }
            const ng = this.gain(breath * 0.6);
            const n = this.noise(t, end + 0.05);
            const nbp = this.filter('bandpass', freq * 2, 1.2);
            n.connect(nbp); nbp.connect(ng); ng.connect(g);
        } else if (node.type === 'kazoo') {
            const buzz = clamp(p('buzz'), 0, 1), tone = clamp(p('tone'), 0, 1);
            const end = applyEnv(g.gain, t, amp * 0.85, 0.02, 0.06, 0.86, hold, 0.08);
            const bp = this.filter('bandpass', 800 + tone * 1400, 0.9);
            const shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.8 + buzz * 3.2);
            const lp = this.filter('lowpass', 2600 + buzz * 1800, 0.8);
            bp.connect(shaper); shaper.connect(lp); lp.connect(g);
            const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.setValueAtTime(freq, t);
            const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.setValueAtTime(freq * 2.005, t);
            const og2 = this.gain(0.3 + buzz * 0.35);
            o1.connect(bp); o2.connect(og2); og2.connect(bp);
            o1.start(t); o1.stop(end + 0.05); o2.start(t); o2.stop(end + 0.05);
        } else {
            const cup = clamp(p('cup'), 0, 1), reed = clamp(p('reed'), 0, 1);
            const end = applyEnv(g.gain, t, amp, 0.03, 0.08, 0.86, hold, 0.1);
            const bp = this.filter('bandpass', 380 + cup * 1100, 1.1 + cup * 1.8);
            const shaper = ctx.createWaveShaper(); shaper.curve = tanhCurve(1.1 + reed * 1.8);
            const hp = this.filter('highpass', 260, 0.7);
            bp.connect(shaper); shaper.connect(hp); hp.connect(g);
            for (const d of [-1, 1]) {
                const o = ctx.createOscillator(); o.type = 'sawtooth';
                o.frequency.setValueAtTime(freq, t);
                o.detune.value = d * (6 + reed * 22);
                const og = this.gain(0.55);
                o.connect(og); og.connect(bp); o.start(t); o.stop(end + 0.05);
            }
        }
    }

    vSynth(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const ctx = this.ctx;
        const freq = midiToFreq(note.midi + p('pitch'));
        const waveName = (node.params?.wave || 'SAW').toLowerCase();
        const type = waveName === 'square' ? 'square' : waveName === 'tri' ? 'triangle' : waveName === 'sine' ? 'sine' : 'sawtooth';
        const detune = clamp(p('detune'), 0, 1), cutoff = clamp(p('cutoff'), 0, 1), peak = clamp(p('peak'), 0, 1);
        const opens = clamp(p('opens'), 0, 1), glide = clamp(p('glide'), 0, 1);
        const a = clamp(p('attack'), 0.001, 2), d = clamp(p('decay'), 0.01, 4), s = clamp(p('sustain'), 0, 1), r = clamp(p('release'), 0.01, 4);
        const hold = Math.max(0.03, note.len * stepSec);
        const amp = 0.6 * p('level') * note.vel;
        const g = ctx.createGain();
        g.connect(out);
        const end = applyEnv(g.gain, t, amp, a, d, Math.max(0.001, s * 0.85), hold, r);

        const base = (90 + cutoff * 4000) * (0.6 + freq / 1400);
        const peakFreq = Math.min(12000, base * Math.pow(2, opens * 3.6));
        const lp = this.filter('lowpass', base, 0.75 + peak * 4.2);
        lp.frequency.setValueAtTime(Math.min(17000, base + peakFreq * 0.45), t);
        lp.frequency.linearRampToValueAtTime(peakFreq, t + Math.max(0.002, a * 0.6));
        lp.frequency.exponentialRampToValueAtTime(base, t + Math.max(0.01, a + d));
        lp.connect(g);

        const cents = 4 + detune * 36;
        [-1, 1].forEach((sign, i) => {
            const o = ctx.createOscillator(); o.type = type;
            this.glideTo(node, node.id + ':' + i, o, freq, t, glide);
            o.detune.value = sign * cents;
            const og = this.gain(0.5);
            let tail = o;
            if (ctx.createStereoPanner) {
                const pan = ctx.createStereoPanner(); pan.pan.value = sign * 0.55 * (0.4 + detune);
                o.connect(pan); tail = pan;
            }
            tail.connect(og); og.connect(lp);
            o.start(t); o.stop(end + 0.06);
        });
    }

    vPad(node, out, note, t, stepSec) {
        const p = (n) => this.param(node, n);
        const ctx = this.ctx;
        const mode = p('mode') || 'WARM';
        const freq = midiToFreq(note.midi + p('pitch'));
        const bright = clamp(p('bright'), 0, 1), spread = clamp(p('spread'), 0, 1), motion = clamp(p('motion'), 0, 1);
        const shimmer = clamp(p('shimmer'), 0, 1);
        const attack = clamp(p('attack'), 0.01, 5), release = clamp(p('release'), 0.01, 8);
        const hold = Math.max(0.1, note.len * stepSec);
        const level = clamp(p('level'), 0, 1);
        const amp = (0.13 * level + 0.03) * note.vel;

        const g = ctx.createGain();
        g.connect(out);
        const totalHold = Math.max(hold, attack + 0.05);
        const end = applyEnv(g.gain, t, amp, attack, 0.4, 0.85, totalHold, release);

        const cutoff = mode === 'GLASS' ? 2800 + bright * 4200 : mode === 'CHOIR' ? 1000 + bright * 1900 : 750 + bright * 2200;
        const lp = this.filter('lowpass', cutoff, mode === 'WARM' ? 0.8 : 1.0);
        lp.frequency.setValueAtTime(cutoff * 0.45, t);
        lp.frequency.linearRampToValueAtTime(cutoff, t + attack + 0.3);
        lp.connect(g);

        // shared slow drift LFO for the motion knob
        const lfo = ctx.createOscillator(); lfo.frequency.value = 0.06 + motion * 0.22;
        lfo.start(t); lfo.stop(end + 0.1);

        const stops = [-1, -0.34, 0.34, 1];
        const spreadCents = 4 + spread * 22;
        stops.forEach((s, i) => {
            const o = ctx.createOscillator();
            o.type = mode === 'GLASS' ? (i % 2 ? 'triangle' : 'sine') : (i % 2 ? 'triangle' : 'sawtooth');
            o.frequency.setValueAtTime(freq, t);
            o.detune.value = s * spreadCents;
            const lg = this.gain((4 + motion * 7) * (i % 2 ? 1 : -1));
            lfo.connect(lg); lg.connect(o.detune);
            let tail = o;
            const og = this.gain(0.34);
            if (ctx.createStereoPanner) {
                const pan = ctx.createStereoPanner(); pan.pan.value = clamp(s * 0.75 * (0.3 + spread), -1, 1);
                o.connect(pan); tail = pan;
            }
            tail.connect(og); og.connect(lp);
            o.start(t); o.stop(end + 0.1);
        });

        if (mode === 'CHOIR') {
            // two drifting formant peaks (ah and oo)
            for (const [f, q] of [[650, 3.5], [1080, 4.5]]) {
                const fm = this.filter('peaking', f, q);
                fm.gain.value = 3.5 + bright * 3;
                const dl = ctx.createOscillator(); dl.frequency.value = 0.11 + motion * 0.2;
                const dg = this.gain(45 + motion * 45); dl.connect(dg); dg.connect(fm.frequency);
                lp.connect(fm); fm.connect(g);
                dl.start(t); dl.stop(end + 0.1);
            }
        }

        if (shimmer > 0.02) {
            [[2, 0.24], [3, 0.16]].forEach(([mult, lvl]) => {
                const o = ctx.createOscillator(); o.type = 'sine';
                o.frequency.setValueAtTime(freq * mult * 1.002, t);
                const sg = this.gain(shimmer * lvl * 0.32);
                const lfoS = ctx.createOscillator(); lfoS.frequency.value = 0.13 + motion * 0.1;
                const lgS = this.gain(shimmer * lvl * 0.3); lfoS.connect(lgS); lgS.connect(sg.gain);
                o.connect(sg); sg.connect(g);
                o.start(t); o.stop(end + 0.1); lfoS.start(t); lfoS.stop(end + 0.1);
            });
        }
    }

    vHeart(node, out, t) {
        const ctx = this.ctx;
        const beat = (off, amp) => {
            const o = ctx.createOscillator(); o.type = 'sine';
            o.frequency.setValueAtTime(68, t + off);
            o.frequency.exponentialRampToValueAtTime(40, t + off + 0.11);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t + off);
            g.gain.linearRampToValueAtTime(amp, t + off + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.16);
            o.connect(g); g.connect(out);
            o.start(t + off); o.stop(t + off + 0.2);
        };
        beat(0, 0.2);
        beat(0.13, 0.12);
    }
}

// =====================================================================
//  Sequencing helpers
// =====================================================================

export function stepDuration(bpm, swing, global16) {
    const base = 60 / clamp(bpm || 72, 30, 320) / 4;
    const sw = clamp(swing || 0, 0, 1) * 0.28;
    return base * (global16 % 2 === 0 ? 1 + sw : 1 - sw);
}

export function evalModulator(node, time, global16, sec) {
    const p = node.params || {};
    const depth = clamp(p.depth ?? 0.5, 0, 1);
    switch (node.type) {
        case 'heart': {
            const rate = clamp(p.rate ?? 1, 0.25, 4);
            const every = Math.max(1, Math.round(4 / rate));
            const phase = (global16 % every) / every;
            return clamp(depth * (Math.exp(-phase * 5.5) * 2 - 1) * 1.1, -1, 1);
        }
        case 'lfo': {
            const rate = clamp(p.rate ?? 2, 0.1, 20);
            return depth * shapeLfo(p.shape || 'SINE', time * rate);
        }
        case 'envelope': {
            const phase = (global16 % 16) / 16;
            return clamp(depth * (Math.exp(-phase * 4.5) * 2 - 1), -1, 1);
        }
        case 'random': {
            const rate = clamp(p.rate ?? 2, 0.25, 16);
            const step = Math.floor(time * rate * 2);
            return depth * hashRand(step * 7919 + 13);
        }
        case 'pitchslide': {
            const phase = (global16 % 16) / 16;
            return clamp(depth * (phase * 2 - 1), -1, 1);
        }
    }
    return 0;
}

function applySweep(graph, sec, time, durSec) {
    const f = graph.masterFilter.frequency;
    const g = graph.outGain.gain;
    try {
        g.cancelScheduledValues(time);
        f.cancelScheduledValues(time);
        g.setValueAtTime(1, time);
        f.setValueAtTime(20000, time);
        const d = Math.max(0.25, durSec);
        if (sec.sweep === 'fade-in') { g.setValueAtTime(0.0001, time); g.exponentialRampToValueAtTime(1, time + d); }
        else if (sec.sweep === 'fade-out') { g.setValueAtTime(1, time); g.exponentialRampToValueAtTime(0.0001, time + d * 0.98); }
        else if (sec.sweep === 'lp-in') { f.setValueAtTime(240, time); f.exponentialRampToValueAtTime(20000, time + d); }
        else if (sec.sweep === 'lp-out') { f.setValueAtTime(20000, time); f.exponentialRampToValueAtTime(240, time + d * 0.98); }
    } catch (e) { /* automation safety */ }
}

export function scheduleStep(graph, song, secIdx, step16, time, stepDurSec, global16) {
    const sec = song.sections[secIdx];
    if (!sec) return;
    const patch = graph.patch;
    // modulation values for this step (knobs are read when voices are built)
    const mods = new Map();
    const modNodes = patch.nodes.filter(n => BLOCKS[n.type]?.category === 'modulator');
    for (const m of modNodes) {
        const v = evalModulator(m, time, global16, sec);
        for (const w of patch.wires) {
            if (w.from === m.id && w.port && w.port.startsWith('p:')) {
                mods.set(w.to + ':' + w.port.slice(2), v);
            }
        }
    }
    graph.setMods(mods);

    // Effect knobs that have a modulator cabled in are refreshed at each step.
    const modFx = new Set();
    for (const w of patch.wires) {
        if (!w.port || !w.port.startsWith('p:')) continue;
        const tgt = patch.nodes.find(n => n.id === w.to);
        if (tgt && BLOCKS[tgt.type]?.category === 'effect') modFx.add(w.to);
    }
    if (modFx.size && typeof graph.updateFxParams === 'function') graph.updateFxParams(false, time, modFx);

    // Fills and sweeps belong to Song mode; Loop mode skips them.
    const songMode = !!graph.songMode;
    const secCtx = { ...sec, fill: songMode && !!sec.fill, _key: song.key };
    graph.curPat = sec.pat || 'A';
    for (const gen of patch.nodes) {
        const def = BLOCKS[gen.type];
        if (!def || def.category !== 'generator') continue;
        if (sec.off.includes(gen.id)) continue;
        if (graph.audibleGens && !graph.audibleGens.has(gen.id)) continue;
        let notes;
        if (def.blown) {
            const up = upstreamNoteSources(patch, gen.id);
            if (up.length) {
                notes = [];
                for (const src of up) notes.push(...noteEventsAt(patch, src, sec.pat, step16, secCtx));
            } else {
                notes = autoNotes(gen, step16, secCtx);
            }
        } else {
            notes = genNotesAt(patch, gen, secCtx, step16);
        }
        for (const note of notes) {
            const off = isFiniteNum(note.offset) ? note.offset : 0;
            graph.trigger(gen.id, [note], time + off * stepDurSec, stepDurSec);
        }
    }
    // the heart beats on its own
    for (const m of modNodes) {
        if (m.type !== 'heart') continue;
        const rate = clamp(m.params?.rate ?? 1, 0.25, 4);
        const every = Math.max(1, Math.round(4 / rate));
        if (global16 % every === 0) {
            graph.trigger(m.id, [{ midi: 60, vel: 1, len: 1 }], time, stepDurSec);
        }
    }
}

// =====================================================================
//  LivePlayer
// =====================================================================

export class LivePlayer {
    constructor(ctx) {
        this.ctx = ctx;
        this.patch = null;
        this.graph = null;
        this.playing = false;
        this.finishing = false;
        this.timer = null;
        this.nextTime = 0;
        this.cursor = null;
        this.onStep = null;
        this.onStop = null;
        this.onReport = null;
        this._uiTimers = new Set();
        this._reportAt = 0;
    }

    setPatch(patch) {
        this.patch = patch;
        if (this.graph) this.graph.sync(patch);
    }

    ensureGraph() {
        if (!this.graph) this.graph = new SynthGraph(this.ctx, this.patch, this.ctx.destination, { offline: false });
        else this.graph.sync(this.patch);
    }

    start(sectionIdx = 0) {
        // Clicking another section while playing jumps straight to it: drop the
        // previous lookahead and restart the cursor at the new section.
        const wasPlaying = this.playing;
        this.ensureGraph();
        this.graph.restoreAudio();
        if (wasPlaying) {
            if (this.timer) { clearInterval(this.timer); this.timer = null; }
            for (const id of this._uiTimers) clearTimeout(id);
            this._uiTimers.clear();
            const now = this.ctx.currentTime;
            try {
                const g = this.graph.killGain.gain;
                g.cancelScheduledValues(now);
                g.setValueAtTime(0, now);
                g.setValueAtTime(0, now + 0.06);
                g.linearRampToValueAtTime(1, now + 0.085);
            } catch (e) { /* ignore */ }
        }
        this.playing = true;
        this.finishing = false;
        const sections = this.patch.sections;
        const at = clamp(sectionIdx, 0, Math.max(0, sections.length - 1));
        this.startAt = at;
        this.cursor = { si: at, songIdx: 0, step: 0, global16: 0 };
        this.nextTime = this.ctx.currentTime + 0.09;
        this.timer = setInterval(() => this.tick(), 25);
        this.tick();
    }

    tick() {
        if (!this.playing) return;
        const now = this.ctx.currentTime;
        if (this.finishing) {
            if (now > this.finishAt) this.stopInternal(true);
            return;
        }
        let guard = 0;
        while (this.playing && this.nextTime < now + 0.16 && guard++ < 64) {
            const patch = this.patch;
            const sections = patch.sections;
            if (!sections.length) { this.stopInternal(true); return; }
            const cur = this.cursor;
            if (cur.si >= sections.length) {
                if (patch.playSong) { this.finishing = true; this.finishAt = this.nextTime + 0.35; return; }
                cur.si = 0; cur.step = 0;
            }
            const sec = sections[cur.si];
            const dur = stepDuration(patch.bpm, patch.swing, cur.global16);
            this.graph.songMode = !!patch.playSong;
            if (cur.step === 0 && patch.playSong) {
                const avg = (60 / clamp(patch.bpm, 30, 320)) * sec.bars;
                applySweep(this.graph, sec, this.nextTime, avg);
            }
            scheduleStep(this.graph, patch, cur.si, cur.step, this.nextTime, dur, cur.global16);
            this.queueUI({ sectionIdx: cur.si, step: cur.step, bar: Math.floor(cur.step / 16) + 1, global16: cur.global16, when: this.nextTime, dur });
            this.nextTime += dur;
            cur.global16++;
            cur.step++;
            if (cur.step >= sec.bars * 16) {
                cur.step = 0;
                if (patch.playSong) {
                    cur.songIdx++;
                    cur.si = this.startAt + cur.songIdx;
                    if (cur.si >= sections.length) {
                        this.finishing = true;
                        this.finishAt = this.nextTime + 0.45;
                        break;
                    }
                } else if (cur.si >= sections.length) {
                    cur.si = 0;
                }
            }
        }
        // meters at ~25 Hz
        if (this.onReport && now - this._reportAt > 0.04 && this.graph) {
            this._reportAt = now;
            this.onReport(this.graph.getLevels());
        }
    }

    queueUI(ev) {
        const delay = Math.max(0, (ev.when - this.ctx.currentTime) * 1000);
        const id = setTimeout(() => {
            this._uiTimers.delete(id);
            if (this.playing && this.onStep) this.onStep(ev);
        }, delay);
        this._uiTimers.add(id);
    }

    stop() {
        if (!this.playing) return;
        this.stopInternal(false);
    }

    stopInternal(finished) {
        this.playing = false;
        this.finishing = false;
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        for (const id of this._uiTimers) clearTimeout(id);
        this._uiTimers.clear();
        if (this.graph) this.graph.fadeOut();
        if (this.onReport) this.onReport({ channels: new Array(8).fill(0), master: 0, limit: false });
        if (this.onStop) this.onStop(!!finished);
    }

    // Preview a note on a block by hand (selected block, or a keyboard key).
    playHand(nodeId, midi, vel = 0.85, lenSteps = 2) {
        this.ensureGraph();
        const graph = this.graph;
        const patch = this.patch;
        // resolve to a generator when an effect modulator/mixer/note block is chosen
        let target = patch.nodes.find(n => n.id === nodeId);
        const resolveGenerator = (node) => {
            if (!node) return patch.nodes.find(n => BLOCKS[n.type]?.category === 'generator');
            if (BLOCKS[node.type]?.category === 'generator') return node;
            // walk upstream
            const seen = new Set();
            const stack = [node.id];
            while (stack.length) {
                const id = stack.shift();
                if (seen.has(id)) continue;
                seen.add(id);
                const w = patch.wires.find(w => w.to === id && (!w.port || w.port === 'in'));
                if (w) {
                    const src = patch.nodes.find(n => n.id === w.from);
                    if (src && BLOCKS[src.type]?.category === 'generator') return src;
                    if (src) stack.push(src.id);
                }
            }
            return patch.nodes.find(n => BLOCKS[n.type]?.category === 'generator');
        };
        const gen = resolveGenerator(target);
        if (!gen) return false;
        const bus = graph.buses.get(gen.id);
        if (!bus) return false;
        // hand notes carry their own breath: bypass mixer mute / section offs
        graph.setMods(new Map());
        graph.trigger(gen.id, [{ midi, vel, len: lenSteps, slide: false }], this.ctx.currentTime + 0.02, 0.17);
        return true;
    }
}

// =====================================================================
//  Offline render for EXPORT
// =====================================================================

export async function renderSong(patch, { mode = 'loop', section = 0, sampleRate = 44100, tail = 2.6 } = {}) {
    const song = cleanPatch(patch);
    const sections = song.sections;
    const startAt = clamp(section, 0, Math.max(0, sections.length - 1));
    const list = [];
    if (mode === 'song') { for (let i = startAt; i < sections.length; i++) list.push(i); }
    else list.push(startAt);

    // duration
    let total16 = 0;
    for (const si of list) total16 += sections[si].bars * 16;
    let musicDur = 0;
    for (let g = 0; g < total16; g++) musicDur += stepDuration(song.bpm, song.swing, g);
    const totalDur = musicDur + tail;
    const ctx = new OfflineAudioContext(2, Math.ceil(totalDur * sampleRate), sampleRate);
    const graph = new SynthGraph(ctx, song, ctx.destination, { offline: true });
    graph.songMode = mode === 'song';
    let t = 0.06, g16 = 0;
    for (const si of list) {
        const sec = sections[si];
        const steps = sec.bars * 16;
        for (let s16 = 0; s16 < steps; s16++) {
            const dur = stepDuration(song.bpm, song.swing, g16);
            if (s16 === 0 && mode === 'song') {
                const avg = (60 / clamp(song.bpm, 30, 320)) * sec.bars;
                applySweep(graph, sec, t, avg);
            }
            scheduleStep(graph, song, si, s16, t, dur, g16);
            t += dur;
            g16++;
        }
    }
    const buffer = await ctx.startRendering();
    return { buffer, musicDur, totalDur };
}

// Encode an AudioBuffer to a 16-bit PCM WAV file.
export function encodeWav(buffer) {
    const numCh = Math.min(2, buffer.numberOfChannels);
    const sr = buffer.sampleRate;
    const len = buffer.length;
    const ab = new ArrayBuffer(44 + len * numCh * 2);
    const dv = new DataView(ab);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    dv.setUint32(4, 36 + len * numCh * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, numCh, true);
    dv.setUint32(24, sr, true);
    dv.setUint32(28, sr * numCh * 2, true);
    dv.setUint16(32, numCh * 2, true);
    dv.setUint16(34, 16, true);
    writeStr(36, 'data');
    dv.setUint32(40, len * numCh * 2, true);
    const chans = [];
    for (let c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
        for (let c = 0; c < numCh; c++) {
            let s = clamp(chans[c][i], -1, 1);
            dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
            off += 2;
        }
    }
    return ab;
}
