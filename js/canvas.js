// js/canvas.js - Blocks, knobs, cables, mixer, pan and zoom.

import { store } from './store.js';
import { BLOCKS, CATEGORY_COLOR, clamp, defaultData, nodeId, freeChannel, cableProblem, channelNames, modeStartKnobs, isFiniteNum } from './blocks.js';
import { drawBlockScreen, COLORS } from './screens.js';
import { drawFace } from './faces.js';
import { cablePoints, distToCable } from './route.js';
import { patternOf } from './arrange.js';
import { audio } from './audio.js';

const PALETTE = { red: COLORS.red, amber: COLORS.amber, green: COLORS.green, violet: COLORS.violet, white: COLORS.white };
const BODY_FILL = { red: '#1a0603', amber: '#140d03', green: '#04130f', violet: '#0c081a' };
const FONT_COND = '"Bahnschrift", "DIN Condensed", "Arial Narrow", "Segoe UI", sans-serif';
const FONT_MONO = '"Cascadia Mono", "Consolas", "Lucida Console", monospace';
const FONT_KANJI = '"Yu Mincho", "MS Mincho", "Hiragino Mincho ProN", serif';

const KNOB_START = (135 * Math.PI) / 180;
const KNOB_SWEEP = (270 * Math.PI) / 180;

function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function signalColor(node) {
    const cat = BLOCKS[node.type]?.category || 'generator';
    return PALETTE[CATEGORY_COLOR[cat] || 'green'];
}

function formatValue(def, v) {
    if (def.type === 'choice') return String(v);
    if (def.display === 'semi') return (v > 0 ? '+' : '') + Math.round(v) + ' st';
    if (def.display === 'int') return String(Math.round(v));
    if (def.min === 0 && def.max === 1) return Math.round(v * 100) + '%';
    if (def.step >= 1) return String(Math.round(v));
    return (Math.round(v * 100) / 100).toFixed(2);
}

function labelOf(name, def) {
    if (def.label) return def.label.toUpperCase();
    return name.replace(/([A-Z])/g, ' $1').toUpperCase();
}

function roundToStep(v, def) {
    const step = def.step || 0.01;
    const rounded = Math.round((v - def.min) / step) * step + def.min;
    const dec = Math.max(0, Math.ceil(-Math.log10(step)) + 1);
    return parseFloat(clamp(rounded, def.min, def.max).toFixed(Math.min(6, dec)));
}

// ------------------------------------------------------------------ layout

function layoutOf(node, song) {
    const def = BLOCKS[node.type];
    if (node.type === 'out') return mixerLayout(node, song);
    const cat = def.category;
    const W = node.type === 'wind' ? 232 : cat === 'modulator' ? 204 : 222;
    const PAD = 12;
    const innerW = W - PAD * 2;
    const L = { w: W, h: 0, headerH: 28, socketY: 15, inSockets: [], outSockets: [], knobs: [], choices: [], toggles: [], screen: null, face: null, rows: [] };

    // sockets: output on the right edge, input on the left edge
    if (def.out) L.outSockets.push({ dx: W, dy: 15, kind: def.out });
    if (def.in) {
        if (node.type === 'out') { /* handled in mixer */ }
        else L.inSockets.push({ dx: 0, dy: 15, kind: def.in, port: 'in' });
    }

    const knobList = [], choiceList = [], toggleList = [];
    for (const [name, pd] of Object.entries(def.params || {})) {
        if (pd.type === 'choice') choiceList.push([name, pd]);
        else if (pd.type === 'toggle') toggleList.push([name, pd]);
        else knobList.push([name, pd]);
    }

    let top = 28;
    const faceType = ['wind', 'heart', 'butter', 'flute', 'kazoo', 'harmonica'].includes(node.type);

    if (node.type === 'wind') {
        L.face = { x: 8, y: 26, w: W - 16, h: 132 };
        L.socketY = 104; L.inSockets[0].dy = 104; L.outSockets[0].dy = 104;
        top = 26 + 132 + 4;
        // knob panel
        const panel = { x: PAD, y: top, w: innerW, h: 0 };
        const cols = 4, rows = Math.ceil(knobList.length / cols), rowH = 58;
        panel.h = 14 + rows * rowH;
        L.panel = panel;
        const cellW = panel.w / cols;
        knobList.forEach(([name, pd], i) => {
            const col = i % cols, row = Math.floor(i / cols);
            const cx = panel.x + cellW * (col + 0.5), cy = panel.y + 26 + row * rowH;
            const r = 13;
            L.knobs.push({ name, def: pd, cx, cy, r, sx: cx + r * 0.92, sy: cy - r * 1.02 });
        });
        L.h = panel.y + panel.h + 8;
    } else if (faceType) {
        const faceH = node.type === 'heart' ? 92 : node.type === 'butter' ? 106 : 86;
        L.face = { x: 8, y: 26, w: W - 16, h: faceH };
        L.socketY = 26 + (node.type === 'heart' ? 60 : 50);
        if (L.inSockets[0]) L.inSockets[0].dy = L.socketY;
        if (L.outSockets[0]) L.outSockets[0].dy = L.socketY;
        top = 26 + faceH + 10;
        const cols = Math.min(4, Math.max(1, knobList.length));
        const rows = Math.ceil(knobList.length / cols);
        const cellW = innerW / cols;
        knobList.forEach(([name, pd], i) => {
            const col = i % cols, row = Math.floor(i / cols);
            const cx = PAD + cellW * (col + 0.5), cy = top + 26 + row * 58;
            const r = 13;
            L.knobs.push({ name, def: pd, cx, cy, r, sx: cx + r * 0.92, sy: cy - r * 1.02 });
        });
        L.h = top + rows * 58 + 10;
    } else {
        // screen
        L.screen = { x: PAD, y: 28, w: innerW, h: 48 };
        top = 28 + 48 + 8;

        // toggles (Lock to Key)
        for (const [name, pd] of toggleList) {
            L.toggles.push({ name, def: pd, x: PAD, y: top, w: innerW, h: 22 });
            top += 27;
        }
        // choice rows, up to 2 per row
        let cx = PAD, rowY = top;
        let inRow = 0;
        const perRow = choiceList.length === 1 ? 1 : 2;
        const cw = (innerW - (perRow - 1) * 6) / perRow;
        choiceList.forEach(([name, pd], i) => {
            const col = i % perRow;
            L.choices.push({ name, def: pd, x: PAD + col * (cw + 6), y: rowY, w: cw, h: 22 });
            inRow++;
            if (inRow >= perRow) { inRow = 0; rowY += 27; }
        });
        if (choiceList.length) top = rowY + (inRow ? 27 : 1);

        // knobs 4 per row
        const cols = 4;
        const rows = Math.ceil(knobList.length / cols);
        const cellW = innerW / cols;
        const r = 13.5;
        const knobsTop = top + 4;
        knobList.forEach(([name, pd], i) => {
            const col = i % cols, row = Math.floor(i / cols);
            const kx = PAD + cellW * (col + 0.5), ky = knobsTop + 24 + row * 58;
            L.knobs.push({ name, def: pd, cx: kx, cy: ky, r, sx: kx + r * 0.92, sy: ky - r * 1.02 });
        });
        L.h = knobsTop + (rows ? rows * 58 + 8 : 6);
    }
    return L;
}

function mixerLayout(node, song) {
    const W = 372, headerH = 46, rowH = 29, PADTOP = 10;
    const L = { w: W, h: headerH + PADTOP + 8 * rowH + 8, headerH, socketY: 15, isMixer: true, knobs: [], choices: [], toggles: [], inSockets: [], outSockets: [], rows: [], mixer: null };
    const names = channelNames(song);
    const channels = node.data?.channels || [];
    const masterKnob = { name: 'master', def: BLOCKS.out.params.master, cx: W - 38, cy: 21, r: 13.5, sx: -100, sy: -100, master: true };
    L.knobs.push(masterKnob);
    for (let i = 0; i < 8; i++) {
        const y = headerH + PADTOP + i * rowH;
        L.rows.push({
            index: i, y,
            name: names[i] || 'OPEN',
            conn: names[i] !== 'OPEN',
            stamp: { x: 98, y: y + 4, w: 38, h: 20 },
            meter: { x: 142, y: y + 8, w: 52, h: 13 },
            fader: { x: 199, y: y + 2, w: 14, h: 25 },
            mute: { x: 224, y: y + 5, w: 20, h: 18 },
            solo: { x: 248, y: y + 5, w: 20, h: 18 },
            socket: { dx: 0, dy: y + 15 }
        });
        L.inSockets.push({ dx: 0, dy: y + 15, kind: 'audio', port: 'ch' + (i + 1), channel: i });
    }
    L.mixer = { headerH, rowH };
    return L;
}

// ------------------------------------------------------------------ PatchCanvas

class PatchCanvas {
    constructor() {
        this.canvas = document.getElementById('patch-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.panX = 0; this.panY = 0; this.zoom = 1;
        this.drag = null;
        this.hover = null;
        this.hoverKnob = null;
        this.selectedKnob = null;
        this.dragWire = null;
        this.time = 0;
        this.lastDraw = 0;
        this.dirty = true;
        this.report = { channels: new Array(8).fill(0), master: 0, limit: false };

        this.resize();
        window.addEventListener('resize', () => { this.resize(); });
        this.initEvents();

        store.on('patch', () => this.markDirty());
        store.on('param', () => this.markDirty());
        store.on('select', () => this.markDirty());
        store.on('preview', () => this.markDirty());
        store.on('fit', () => { this.fit(); });
        audio.onReport((r) => { this.report = r; });

        const loop = (ts) => {
            this.time = ts / 1000;
            if (this.dirty || ts - this.lastDraw > 50) {
                this.lastDraw = ts;
                this.dirty = false;
                this.draw();
            }
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }

    markDirty() { this.dirty = true; }

    resize() {
        const container = document.getElementById('canvas-container');
        const dpr = window.devicePixelRatio || 1;
        this.cw = Math.max(200, container.clientWidth);
        this.ch = Math.max(200, container.clientHeight);
        this.canvas.width = Math.round(this.cw * dpr);
        this.canvas.height = Math.round(this.ch * dpr);
        this.canvas.style.width = this.cw + 'px';
        this.canvas.style.height = this.ch + 'px';
        this.dpr = dpr;
        this.markDirty();
    }

    fit() {
        const nodes = store.song.nodes;
        if (!nodes.length) { this.panX = 0; this.panY = 0; this.zoom = 1; this.markDirty(); return; }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const n of nodes) {
            const L = layoutOf(n, store.song);
            minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
            maxX = Math.max(maxX, n.x + L.w); maxY = Math.max(maxY, n.y + L.h);
        }
        const bw = maxX - minX, bh = maxY - minY;
        const z = clamp(Math.min((this.cw - 48) / bw, (this.ch - 48) / bh), 0.32, 1.0);
        this.zoom = z;
        this.panX = (this.cw - bw * z) / 2 - minX * z;
        this.panY = (this.ch - bh * z) / 2 + 8 - minY * z;
        this.markDirty();
    }

    screenToWorld(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: (clientX - rect.left - this.panX) / this.zoom,
            y: (clientY - rect.top - this.panY) / this.zoom
        };
    }

    worldToScreen(wx, wy) {
        return { x: wx * this.zoom + this.panX, y: wy * this.zoom + this.panY };
    }

    // -------------------------------------------------------------- geometry

    wireEnds(wire) {
        const song = store.song;
        const src = song.nodes.find(n => n.id === wire.from);
        const dst = song.nodes.find(n => n.id === wire.to);
        if (!src || !dst) return null;
        const sl = layoutOf(src, song), dl = layoutOf(dst, song);
        if (!sl.outSockets.length) return null;
        const a = { x: src.x + sl.outSockets[0].dx, y: src.y + sl.outSockets[0].dy };
        let b;
        if (dst.type === 'out') {
            const m = /^ch([1-8])$/.exec(wire.port);
            if (!m) return null;
            const row = dl.rows[parseInt(m[1], 10) - 1];
            b = { x: dst.x + row.socket.dx, y: dst.y + row.socket.dy };
        } else if (wire.port.startsWith('p:')) {
            const k = dl.knobs.find(k => k.name === wire.port.slice(2));
            if (!k) return null;
            b = { x: dst.x + k.sx, y: dst.y + k.sy };
        } else {
            if (!dl.inSockets.length) return null;
            b = { x: dst.x + dl.inSockets[0].dx, y: dst.y + dl.inSockets[0].dy };
        }
        const kind = BLOCKS[src.type]?.out || 'audio';
        return { a, b, kind };
    }

    hitTest(wx, wy) {
        const song = store.song;
        const tol = 5 / this.zoom;
        // nodes top-most first
        for (let i = song.nodes.length - 1; i >= 0; i--) {
            const node = song.nodes[i];
            const L = layoutOf(node, song);
            const lx = wx - node.x, ly = wy - node.y;
            if (lx < -12 || ly < -12 || lx > L.w + 14 || ly > L.h + 14) continue;

            // output sockets
            for (const s of L.outSockets) {
                if (Math.hypot(lx - s.dx, ly - s.dy) < 11 + tol) return { type: 'socketOut', nodeId: node.id, kind: s.kind };
            }
            // mod sockets on knobs
            for (const k of L.knobs) {
                if (k.sx < -50) continue;
                if (Math.hypot(lx - k.sx, ly - k.sy) < 9 + tol) return { type: 'socketMod', nodeId: node.id, port: 'p:' + k.name };
            }
            // knobs
            for (const k of L.knobs) {
                if (Math.hypot(lx - k.cx, ly - k.cy) < k.r + 7 + tol) return { type: 'knob', nodeId: node.id, name: k.name };
            }
            // toggles
            for (const t of L.toggles) {
                if (lx >= t.x && lx <= t.x + t.w && ly >= t.y && ly <= t.y + t.h) return { type: 'toggle', nodeId: node.id, name: t.name };
            }
            // choices
            for (const c of L.choices) {
                if (lx >= c.x && lx <= c.x + c.w && ly >= c.y && ly <= c.y + c.h) return { type: 'choice', nodeId: node.id, name: c.name };
            }
            // mixer elements
            if (L.isMixer) {
                for (const row of L.rows) {
                    if (this._inRect(lx, ly, row.stamp)) return { type: 'mixer', action: 'stamp', nodeId: node.id, ch: row.index };
                    if (this._inRect(lx, ly, row.mute)) return { type: 'mixer', action: 'mute', nodeId: node.id, ch: row.index };
                    if (this._inRect(lx, ly, row.solo)) return { type: 'mixer', action: 'solo', nodeId: node.id, ch: row.index };
                    if (this._inRect(lx, ly, { x: row.fader.x - 5, y: row.fader.y - 2, w: row.fader.w + 10, h: row.fader.h + 4 }) ||
                        this._inRect(lx, ly, row.meter)) return { type: 'mixer', action: 'fader', nodeId: node.id, ch: row.index };
                }
            }
            // input sockets (targets)
            for (const s of L.inSockets) {
                if (Math.hypot(lx - s.dx, ly - s.dy) < 11 + tol) return { type: 'socketIn', nodeId: node.id, port: s.port, kind: s.kind };
            }
            // body
            if (lx >= 0 && lx <= L.w && ly >= 0 && ly <= L.h) {
                let onScreen = false;
                if (L.screen) onScreen = this._inRect(lx, ly, L.screen);
                if (L.face) onScreen = this._inRect(lx, ly, L.face);
                return { type: 'node', nodeId: node.id, onScreen };
            }
        }
        // wires
        for (let i = 0; i < song.wires.length; i++) {
            const ends = this.wireEnds(song.wires[i]);
            if (!ends) continue;
            if (distToCable(wx, wy, ends.a.x, ends.a.y, ends.b.x, ends.b.y) < 6 + tol) {
                return { type: 'wire', index: i };
            }
        }
        return null;
    }

    _inRect(x, y, r) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

    // -------------------------------------------------------------- events

    initEvents() {
        const canvas = this.canvas;

        canvas.addEventListener('pointerdown', (e) => {
            if (e.button === 2) return;
            canvas.setPointerCapture?.(e.pointerId);
            const { x: wx, y: wy } = this.screenToWorld(e.clientX, e.clientY);
            const hit = this.hitTest(wx, wy);
            const panGlyph = e.button === 1 || e.altKey || (e.code === 'Space');

            if (panGlyph || !hit) {
                if (!hit) store.clearSelection();
                this.drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, panX: this.panX, panY: this.panY, moved: false };
                canvas.style.cursor = 'grabbing';
                return;
            }

            if (hit.type === 'socketOut') {
                const node = store.song.nodes.find(n => n.id === hit.nodeId);
                const L = layoutOf(node, store.song);
                const s = L.outSockets[0];
                this.dragWire = {
                    from: node.id, kind: hit.kind,
                    x1: node.x + s.dx, y1: node.y + s.dy,
                    x2: wx, y2: wy, target: null
                };
                this.drag = { mode: 'wire' };
                this.markDirty();
                return;
            }

            if (hit.type === 'knob') {
                const node = store.song.nodes.find(n => n.id === hit.nodeId);
                const def = BLOCKS[node.type].params[hit.name];
                store.selectNode(node.id);
                this.drag = {
                    mode: 'knob', nodeId: node.id, name: hit.name, def,
                    startY: e.clientY, startVal: node.params[hit.name], moved: false, snapshotTaken: false
                };
                this.hoverKnob = { nodeId: node.id, name: hit.name };
                canvas.style.cursor = 'ns-resize';
                return;
            }

            if (hit.type === 'choice') {
                const node = store.song.nodes.find(n => n.id === hit.nodeId);
                const def = BLOCKS[node.type].params[hit.name];
                const cur = node.params[hit.name];
                const idx = def.choices.indexOf(cur);
                const next = def.choices[(idx + 1) % def.choices.length];
                store.selectNode(node.id);
                store.change(song => {
                    const n = song.nodes.find(n => n.id === hit.nodeId);
                    n.params[hit.name] = next;
                    // starting knobs for bass / noise modes
                    if ((n.type === 'bass' || n.type === 'noise') && hit.name === 'mode') {
                        for (const [k, v] of Object.entries(modeStartKnobs(n.type, next))) n.params[k] = v;
                    }
                });
                store.emit('toast', `${labelOf(hit.name, def)}: ${String(next).toUpperCase()}`);
                if ((node.type === 'bass' || node.type === 'noise') && hit.name === 'mode' && !audio.isRunning) {
                    audio.preview(node.id, node.type === 'bass' ? 36 : 60, 0.85);
                }
                return;
            }

            if (hit.type === 'toggle') {
                store.selectNode(hit.nodeId);
                store.change(song => {
                    const n = song.nodes.find(n => n.id === hit.nodeId);
                    n.params[hit.name] = n.params[hit.name] ? 0 : 1;
                });
                return;
            }

            if (hit.type === 'mixer') {
                const node = hit.nodeId;
                if (hit.action === 'stamp') {
                    store.change(song => {
                        const c = song.nodes.find(n => n.id === node).data.channels[hit.ch];
                        c.approved = !c.approved;
                        store.emit('toast', c.approved ? `Channel ${hit.ch + 1}: 承認 approved` : `Channel ${hit.ch + 1}: 否定 silent`);
                    });
                } else if (hit.action === 'mute') {
                    store.change(song => { const c = song.nodes.find(n => n.id === node).data.channels[hit.ch]; c.mute = !c.mute; });
                } else if (hit.action === 'solo') {
                    store.change(song => { const c = song.nodes.find(n => n.id === node).data.channels[hit.ch]; c.solo = !c.solo; });
                } else if (hit.action === 'fader') {
                    const ch = store.song.nodes.find(n => n.id === node).data.channels[hit.ch];
                    this.drag = { mode: 'fader', nodeId: node, ch: hit.ch, startX: e.clientX, startVal: ch.level, moved: false, snapshotTaken: false };
                    canvas.style.cursor = 'ew-resize';
                }
                return;
            }

            if (hit.type === 'node') {
                const node = store.song.nodes.find(n => n.id === hit.nodeId);
                store.selectNode(node.id);
                this.drag = {
                    mode: 'node', nodeId: node.id, sx: e.clientX, sy: e.clientY,
                    origX: node.x, origY: node.y, moved: false, snapshotTaken: false, onScreen: hit.onScreen
                };
                canvas.style.cursor = 'grabbing';
                return;
            }

            if (hit.type === 'wire') {
                store.selectWire(hit.index);
                return;
            }
        });

        window.addEventListener('pointermove', (e) => {
            const { x: wx, y: wy } = this.screenToWorld(e.clientX, e.clientY);
            const d = this.drag;
            if (!d) {
                const hit = this.hitTest(wx, wy);
                this.hover = hit;
                if (hit?.type === 'knob') {
                    this.hoverKnob = { nodeId: hit.nodeId, name: hit.name };
                    canvas.style.cursor = 'ns-resize';
                } else {
                    this.hoverKnob = null;
                    if (hit?.type === 'socketOut' || hit?.type === 'choice' || hit?.type === 'toggle' || hit?.type === 'mixer') canvas.style.cursor = 'pointer';
                    else if (hit?.type === 'node') canvas.style.cursor = 'grab';
                    else if (hit?.type === 'wire') canvas.style.cursor = 'pointer';
                    else canvas.style.cursor = 'default';
                }
                this.markDirty();
                return;
            }

            if (d.mode === 'pan') {
                const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
                if (Math.hypot(dx, dy) > 3) d.moved = true;
                this.panX = d.panX + dx;
                this.panY = d.panY + dy;
                this.markDirty();
            } else if (d.mode === 'knob') {
                const fine = e.shiftKey ? 0.25 : 1;
                const dy = d.startY - e.clientY;
                const def = d.def;
                const range = def.max - def.min;
                const val = roundToStep(d.startVal + (dy / 150) * range * fine, def);
                const node = store.song.nodes.find(n => n.id === d.nodeId);
                if (node && node.params[d.name] !== val) {
                    if (!d.snapshotTaken) { store.snapshot(); d.snapshotTaken = true; }
                    d.moved = true;
                    store.setParam(d.nodeId, d.name, val);
                }
                this.hoverKnob = { nodeId: d.nodeId, name: d.name };
                this.markDirty();
            } else if (d.mode === 'fader') {
                const node = store.song.nodes.find(n => n.id === d.nodeId);
                if (!node) return;
                const val = Math.round(clamp(d.startVal + (e.clientX - d.startX) / 55, 0, 1.2) * 100) / 100;
                if (node.data.channels[d.ch].level !== val) {
                    if (!d.snapshotTaken) { store.snapshot(); d.snapshotTaken = true; }
                    d.moved = true;
                    store.setChannelData(d.nodeId, d.ch, { level: val });
                }
            } else if (d.mode === 'node') {
                const dx = (e.clientX - d.sx) / this.zoom, dy = (e.clientY - d.sy) / this.zoom;
                if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) {
                    d.moved = true;
                    store.snapshot();
                    d.snapshotTaken = true;
                }
                if (d.moved) {
                    const node = store.song.nodes.find(n => n.id === d.nodeId);
                    if (node) {
                        node.x = Math.round(d.origX + dx);
                        node.y = Math.round(d.origY + dy);
                        store.emit('preview');
                        this.markDirty();
                    }
                }
            } else if (d.mode === 'wire') {
                if (!this.dragWire) return;
                this.dragWire.x2 = wx; this.dragWire.y2 = wy;
                // find target under the pointer
                const hit = this.hitTest(wx, wy);
                let target = null;
                const dw = this.dragWire;
                if (hit && (hit.type === 'socketIn') && hit.nodeId !== dw.from) {
                    target = { toId: hit.nodeId, port: hit.port, x: wx, y: wy };
                } else if (hit && hit.type === 'knob' && hit.nodeId !== dw.from) {
                    target = { toId: hit.nodeId, port: 'p:' + hit.name, x: wx, y: wy };
                } else if (hit && hit.type === 'socketMod' && hit.nodeId !== dw.from) {
                    target = { toId: hit.nodeId, port: hit.port, x: wx, y: wy };
                } else if (hit && hit.type === 'node' && hit.nodeId !== dw.from) {
                    // snap to the node's nearest socket for friendlier drop
                    const node = store.song.nodes.find(n => n.id === hit.nodeId);
                    const L = layoutOf(node, store.song);
                    let best = null, bestD = Infinity;
                    const candidates = [];
                    for (const s of L.inSockets) candidates.push({ x: node.x + s.dx, y: node.y + s.dy, port: s.port });
                    if (dw.kind === 'mod') for (const k of L.knobs) candidates.push({ x: node.x + k.sx, y: node.y + k.sy, port: 'p:' + k.name });
                    for (const c of candidates) {
                        const dd = Math.hypot(c.x - wx, c.y - wy);
                        if (dd < bestD) { bestD = dd; best = c; }
                    }
                    if (best && bestD < 48) target = { toId: hit.nodeId, port: best.port, x: best.x, y: best.y };
                }
                if (target) {
                    const problem = cableProblem(store.song, dw.from, target.toId, target.port);
                    target.ok = !problem;
                    target.problem = problem;
                }
                dw.target = target;
                this.markDirty();
            }
        });

        window.addEventListener('pointerup', (e) => {
            const d = this.drag;
            this.drag = null;
            canvas.style.cursor = 'default';
            if (!d) return;
            if (d.mode === 'knob') {
                if (d.moved) store.commit();
            } else if (d.mode === 'fader') {
                if (d.moved) store.commit();
            } else if (d.mode === 'node') {
                if (d.moved) {
                    store.end();
                } else if (d.onScreen) {
                    const node = store.song.nodes.find(n => n.id === d.nodeId);
                    if (node && BLOCKS[node.type].category === 'generator') {
                        const midi = 60 + (store.song.key.root || 0) + 12;
                        audio.preview(node.id, midi);
                    }
                }
            } else if (d.mode === 'wire') {
                const dw = this.dragWire;
                this.dragWire = null;
                if (dw && dw.target) {
                    if (dw.target.ok) {
                        const { from } = dw;
                        const { toId, port } = dw.target;
                        this.connectWire(from, toId, port);
                    } else {
                        store.emit('toast', dw.target.problem || 'That cable is not allowed.');
                    }
                }
                this.markDirty();
            }
        });

        canvas.addEventListener('pointerleave', () => {
            if (!this.drag) { this.hover = null; this.hoverKnob = null; this.markDirty(); }
        });

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const { x: wx, y: wy } = this.screenToWorld(e.clientX, e.clientY);
            const hit = this.hitTest(wx, wy);
            if (hit && hit.type === 'knob') {
                const node = store.song.nodes.find(n => n.id === hit.nodeId);
                const def = BLOCKS[node.type].params[hit.name];
                const dir = e.deltaY < 0 ? 1 : -1;
                const stepMul = e.shiftKey ? 1 : 1;
                const val = roundToStep(node.params[hit.name] + dir * Math.max(def.step, (def.max - def.min) * 0.02) * stepMul, def);
                if (val !== node.params[hit.name]) {
                    store.snapshot();
                    store.setParam(hit.nodeId, hit.name, val);
                    store.commit();
                }
                return;
            }
            // zoom around cursor
            const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
            const z2 = clamp(this.zoom * factor, 0.3, 2.2);
            const rect = canvas.getBoundingClientRect();
            const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
            const wx0 = (cx - this.panX) / this.zoom, wy0 = (cy - this.panY) / this.zoom;
            this.zoom = z2;
            this.panX = cx - wx0 * z2;
            this.panY = cy - wy0 * z2;
            this.markDirty();
        }, { passive: false });

        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const { x: wx, y: wy } = this.screenToWorld(e.clientX, e.clientY);
            const hit = this.hitTest(wx, wy);
            this.showContextMenu(e.clientX, e.clientY, hit);
        });
    }

    showContextMenu(clientX, clientY, hit) {
        this.hideContextMenu();
        const menu = document.createElement('div');
        menu.className = 'ctx-menu';
        const items = [];
        if (hit?.type === 'node') {
            const node = store.song.nodes.find(n => n.id === hit.nodeId);
            if (node) {
                items.push({ label: `Select ${BLOCKS[node.type].title}`, run: () => store.selectNode(node.id) });
                if (node.type !== 'out') {
                    items.push({ label: 'Disconnect all cables', run: () => this.disconnectAll(node.id) });
                    items.push({ label: 'Delete block', danger: true, run: () => { store.selectNode(node.id); this.deleteSelected(); } });
                }
            }
        } else if (hit?.type === 'wire') {
            items.push({ label: 'Delete cable', danger: true, run: () => { store.selectWire(hit.index); this.deleteSelected(); } });
        }
        items.push({ label: 'Fit view', run: () => this.fit() });
        for (const it of items) {
            const el = document.createElement('button');
            el.className = 'ctx-item' + (it.danger ? ' danger' : '');
            el.textContent = it.label;
            el.addEventListener('click', () => { this.hideContextMenu(); it.run(); });
            menu.appendChild(el);
        }
        document.body.appendChild(menu);
        const mw = menu.offsetWidth || 180, mh = menu.offsetHeight || 120;
        menu.style.left = Math.min(clientX, window.innerWidth - mw - 8) + 'px';
        menu.style.top = Math.min(clientY, window.innerHeight - mh - 8) + 'px';
        this._ctxMenu = menu;
        setTimeout(() => {
            const close = (ev) => {
                if (!menu.contains(ev.target)) { this.hideContextMenu(); window.removeEventListener('pointerdown', close, true); }
            };
            window.addEventListener('pointerdown', close, true);
            this._ctxClose = close;
        }, 0);
    }

    hideContextMenu() {
        if (this._ctxClose) { window.removeEventListener('pointerdown', this._ctxClose, true); this._ctxClose = null; }
        if (this._ctxMenu) { this._ctxMenu.remove(); this._ctxMenu = null; }
    }

    // -------------------------------------------------------------- actions

    // Add a cable the user just dragged. Blowing air into a blown instrument
    // moves the source's direct mixer cable(s) to the instrument (one undo step).
    connectWire(from, toId, port) {
        const song = store.song;
        const fromNode = song.nodes.find(n => n.id === from);
        const toNode = song.nodes.find(n => n.id === toId);
        if (!fromNode || !toNode) return;
        const mixer = song.nodes.find(n => n.type === 'out');
        const fromDef = BLOCKS[fromNode.type];
        const toDef = BLOCKS[toNode.type];
        if (!fromDef || !toDef) return;

        const simple = () => {
            store.change(s => { s.wires.push({ from, to: toId, port }); });
            if (port.startsWith('p:')) {
                const pname = port.slice(2);
                const pd = toDef.params?.[pname];
                store.emit('toast', `${fromDef.title} modulates ${toDef.title} ${(pd?.label || pname).toUpperCase()}`);
            } else if (toNode.type === 'out') {
                store.emit('toast', `${fromDef.title} cabled to mixer channel ${parseInt(port.slice(2), 10)}`);
            } else if (toDef.blown) {
                store.emit('toast', `${fromDef.title} blows into ${toDef.title}`);
            } else {
                store.emit('toast', `${fromDef.title} → ${toDef.title}`);
            }
        };

        const airIntoBlown = toDef.blown && port === 'in' && fromDef.category === 'generator' && mixer;
        if (!airIntoBlown) { simple(); return; }

        const srcMix = song.wires.filter(w => w.from === from && w.to === mixer.id && /^ch[1-8]$/.test(w.port));
        if (!srcMix.length) { simple(); return; }

        const chans = srcMix.map(w => w.port);
        const targetPort = chans[0];
        store.change(s => {
            s.wires.push({ from, to: toId, port });
            // the air source stops feeding the mixer directly
            s.wires = s.wires.filter(w => !(w.from === from && w.to === mixer.id && /^ch[1-8]$/.test(w.port)));
            // the instrument's mixer cable moves onto the vacated channel (or is created there)
            s.wires = s.wires.filter(w => !(w.from === toId && w.to === mixer.id && /^ch[1-8]$/.test(w.port)));
            s.wires.push({ from: toId, to: mixer.id, port: targetPort });
        });
        const chNum = parseInt(targetPort.slice(2), 10);
        store.emit('toast', `Air from ${fromDef.title} — ${toDef.title} now feeds mixer channel ${chNum}; ${fromDef.title}'s direct mixer ${chans.length > 1 ? 'cables removed' : 'cable moved'} so it rings through ${toDef.title}`);
    }

    addBlock(type, clientX, clientY) {
        const def = BLOCKS[type];
        if (!def || type === 'out') return;
        const container = document.getElementById('canvas-container');
        const rect = container.getBoundingClientRect();
        let wx, wy;
        if (clientX === undefined) {
            wx = (this.cw / 2 - this.panX) / this.zoom - 110;
            wy = (this.ch / 2 - this.panY) / this.zoom - 90;
        } else {
            wx = (clientX - rect.left - this.panX) / this.zoom - 110;
            wy = (clientY - rect.top - this.panY) / this.zoom - 40;
        }
        // snap to 10px grid for tidy layouts
        wx = Math.round(wx / 10) * 10;
        wy = Math.round(wy / 10) * 10;
        const id = nodeId(type.slice(0, 3));
        let msg = `Added ${def.title}`;
        let wired = false, mixerFull = false;
        store.change(song => {
            const node = { id, type, x: wx, y: wy, params: {} };
            const data = defaultData(type, song.key);
            if (data) node.data = data;
            song.nodes.push(node);
            if (def.category === 'generator') {
                const free = freeChannel(song);
                if (free) {
                    song.wires.push({ from: id, to: free.mixer, port: free.port });
                    wired = true;
                } else mixerFull = true;
            }
        });
        if (wired) msg += ' — cabled to a free mixer channel';
        else if (mixerFull) msg += ' — mixer is full (8 channels), cable it later';
        else if (def.category === 'notes') msg += ' — cable its note output into a generator';
        else if (def.category === 'modulator') msg += ' — cable its diamond output into a knob';
        else if (def.category === 'effect') msg += ' — cable audio in and out';
        store.selectNode(id);
        store.emit('toast', msg);
    }

    deleteSelected() {
        const song = store.song;
        if (store.selectedWire >= 0) {
            const idx = store.selectedWire;
            store.selectedWire = -1;
            store.change(s => { s.wires.splice(idx, 1); });
            store.emit('toast', 'Cable removed');
            return;
        }
        if (store.selectedNodeId) {
            const node = song.nodes.find(n => n.id === store.selectedNodeId);
            if (!node) return;
            if (node.type === 'out') { store.emit('toast', 'The mixer stays. It cannot be deleted.'); return; }
            const title = BLOCKS[node.type].title;
            const id = node.id;
            store.change(s => {
                s.nodes = s.nodes.filter(n => n.id !== id);
                s.wires = s.wires.filter(w => w.from !== id && w.to !== id);
                s.sections.forEach(sec => { sec.off = sec.off.filter(x => x !== id); });
            });
            store.clearSelection();
            store.emit('toast', `${title} deleted`);
        }
    }

    disconnectAll(nodeId) {
        store.change(s => { s.wires = s.wires.filter(w => w.from !== nodeId && w.to !== nodeId); });
        store.emit('toast', 'Cables disconnected');
    }

    // -------------------------------------------------------------- drawing

    draw() {
        const ctx = this.ctx;
        const song = store.song;
        const t = this.time;
        const glowOn = !document.body.classList.contains('glow-off');
        const playing = audio.isRunning;

        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.cw, this.ch);
        // background
        ctx.fillStyle = '#040101';
        ctx.fillRect(0, 0, this.cw, this.ch);
        this.drawBackground(ctx);

        ctx.save();
        ctx.translate(this.panX, this.panY);
        ctx.scale(this.zoom, this.zoom);

        // layouts for this frame
        const layouts = new Map();
        for (const n of song.nodes) layouts.set(n.id, layoutOf(n, song));

        const curSecIdx = audio.uiState.sectionIdx;
        const curSec = song.sections[curSecIdx];
        const curStep = audio.uiState.step16 || 0;

        // wires behind blocks
        song.wires.forEach((w, i) => {
            const ends = this.wireEnds(w);
            if (!ends) return;
            const selected = store.selectedWire === i;
            const col = PALETTE[ends.kind] || COLORS.green;
            const pts = cablePoints(ends.a.x, ends.a.y, ends.b.x, ends.b.y);
            const d = roundedPath(pts);
            const path = new Path2D(d);
            ctx.save();
            if (glowOn) { ctx.shadowColor = col; ctx.shadowBlur = selected ? 12 : 7; }
            ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            // soft sheath
            ctx.strokeStyle = hexA(col, selected ? 0.4 : 0.14);
            ctx.lineWidth = selected ? 8 : 6;
            ctx.stroke(path);
            ctx.strokeStyle = selected ? COLORS.white : col;
            ctx.lineWidth = selected ? 2.6 : 1.7;
            ctx.stroke(path);
            ctx.restore();

            // signal flow sparks
            if (playing) {
                const total = polylineLength(pts);
                if (total > 4) {
                    for (let k = 0; k < 2; k++) {
                        const f = ((t * 0.55 + k * 0.5 + i * 0.17) % 1);
                        const p = pointOnPolyline(pts, f * total);
                        ctx.fillStyle = COLORS.white;
                        ctx.globalAlpha = 0.85;
                        ctx.fillRect(p.x - 1.6, p.y - 1.6, 3.2, 3.2);
                        ctx.globalAlpha = 1;
                    }
                }
            }
            // cable end dots
            ctx.fillStyle = selected ? COLORS.white : col;
            ctx.beginPath(); ctx.arc(ends.b.x, ends.b.y, 2.4, 0, Math.PI * 2); ctx.fill();
        });

        // nodes
        for (const node of song.nodes) {
            const L = layouts.get(node.id);
            this.drawNode(ctx, node, L, layouts, curSec, curSecIdx, curStep, t, glowOn, playing);
        }

        // temp cable
        const dw = this.dragWire;
        if (dw) {
            const col = PALETTE[dw.kind] || COLORS.green;
            const tx = dw.target ? dw.target.x : dw.x2;
            const ty = dw.target ? dw.target.y : dw.y2;
            const pts = cablePoints(dw.x1, dw.y1, tx, ty);
            const path = new Path2D(roundedPath(pts));
            ctx.save();
            ctx.setLineDash([7, 5]);
            ctx.strokeStyle = dw.target ? (dw.target.ok ? COLORS.white : COLORS.red) : hexA(col, 0.85);
            ctx.lineWidth = 2;
            ctx.shadowColor = col; ctx.shadowBlur = glowOn ? 8 : 0;
            ctx.stroke(path);
            ctx.restore();
            ctx.fillStyle = dw.target ? (dw.target.ok ? COLORS.white : COLORS.red) : col;
            ctx.beginPath(); ctx.arc(tx, ty, 4.5, 0, Math.PI * 2); ctx.fill();
            if (dw.target && !dw.target.ok) {
                ctx.fillStyle = COLORS.red;
                ctx.font = `700 11px ${FONT_COND}`;
                ctx.fillText(dw.target.problem || 'Not allowed', tx + 10, ty - 8);
            }
        }

        ctx.restore();
    }

    drawBackground(ctx) {
        // subtle hex grid in screen space so it never needs huge fills
        const s = 34 * this.zoom;
        const ox = ((this.panX % s) + s) % s;
        const oy = ((this.panY % s) + s) % s;
        const h = s * 0.866;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,60,30,0.055)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let col = -1; col * s * 1.5 + ox < this.cw + s; col++) {
            const x0 = col * s * 1.5 + ox;
            const off = (col & 1) ? h / 2 : 0;
            for (let row = -1; row * h + oy < this.ch + h; row++) {
                const y0 = row * h + oy + off;
                this.hexPath(ctx, x0, y0, s * 0.54);
            }
        }
        ctx.stroke();
        // soft radial glow at centre
        const g = ctx.createRadialGradient(this.cw * 0.5, this.ch * 0.45, 40, this.cw * 0.5, this.ch * 0.5, Math.max(this.cw, this.ch) * 0.7);
        g.addColorStop(0, 'rgba(120,14,8,0.12)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, this.cw, this.ch);
        ctx.restore();
    }

    hexPath(ctx, cx, cy, r) {
        for (let i = 0; i < 6; i++) {
            const a = (Math.PI / 3) * i + Math.PI / 6;
            const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
    }

    drawNode(ctx, node, L, layouts, curSec, curSecIdx, curStep, t, glowOn, playing) {
        const def = BLOCKS[node.type];
        const col = signalColor(node);
        const x = node.x, y = node.y, w = L.w, h = L.h;
        const selected = store.selectedNodeId === node.id;
        const hovered = this.hover?.type === 'node' && this.hover.nodeId === node.id;
        const dragMode = this.dragWire;

        if (L.isMixer) { this.drawMixer(ctx, node, L, curSec, curSecIdx, curStep, t, glowOn, playing); return; }

        // ---- body slab
        const fill = BODY_FILL[CATEGORY_COLOR[def.category]] || '#0a0a0a';
        ctx.save();
        ctx.beginPath();
        chamferPath(ctx, x, y, w, h, 12);
        ctx.fillStyle = fill;
        if (glowOn) { ctx.shadowColor = col; ctx.shadowBlur = selected ? 18 : 8; }
        ctx.fill();
        ctx.restore();
        // inner top sheen line
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + 12, y + 1.5); ctx.lineTo(x + w - 12, y + 1.5); ctx.stroke();

        // border
        ctx.save();
        ctx.beginPath();
        chamferPath(ctx, x, y, w, h, 12);
        ctx.strokeStyle = selected ? COLORS.white : col;
        ctx.lineWidth = selected ? 2.4 : 2;
        if (glowOn) { ctx.shadowColor = selected ? COLORS.white : col; ctx.shadowBlur = selected ? 12 : 6; }
        ctx.stroke();
        ctx.restore();
        if (hovered && !selected) {
            ctx.save();
            ctx.beginPath(); chamferPath(ctx, x - 3, y - 3, w + 6, h + 6, 12);
            ctx.strokeStyle = hexA(col, 0.35); ctx.lineWidth = 1; ctx.stroke();
            ctx.restore();
        }

        // ---- header title (sits on the top edge)
        const title = def.title;
        ctx.font = `700 21px ${FONT_COND}`;
        const tw = ctx.measureText(title).width;
        ctx.fillStyle = fill;
        ctx.fillRect(x + 9, y - 3, tw + 12, 26);
        ctx.fillStyle = col;
        if (glowOn) { ctx.shadowColor = col; ctx.shadowBlur = 6; }
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillText(title, x + 14, y + 20);
        ctx.shadowBlur = 0;

        // kanji stamp
        const stampW = 38, stampH = 19;
        const sx = x + w - stampW - 8, sy = y + 5;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(sx, sy, stampW, stampH);
        ctx.strokeStyle = hexA(col, 0.85);
        ctx.lineWidth = 1.2;
        ctx.strokeRect(sx + 0.5, sy + 0.5, stampW - 1, stampH - 1);
        ctx.fillStyle = col;
        ctx.font = `600 12px ${FONT_KANJI}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(def.kanji, sx + stampW / 2, sy + stampH / 2 + 1);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        // ---- screen or face
        const playState = this.screenState(node, curSec, curSecIdx, curStep, playing);
        if (L.screen) {
            ctx.save();
            ctx.translate(x + L.screen.x, y + L.screen.y);
            drawBlockScreen(ctx, node, L.screen.w, L.screen.h, { ...playState, color: col, time: t, glow: glowOn });
            ctx.restore();
        }
        if (L.face) {
            ctx.save();
            ctx.translate(x, y);
            drawFace(ctx, node, L.face.x, L.face.y, L.face.w, L.face.h, {
                time: t, glow: glowOn, playing: playing && this.isNodeAudible(node, curSec, curSecIdx),
                level: (this.report.master || 0.3)
            });
            ctx.restore();
        }
        if (L.panel) {
            // wind knob plate
            ctx.save();
            ctx.beginPath();
            chamferPath(ctx, x + L.panel.x, y + L.panel.y, L.panel.w, L.panel.h, 12, true);
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            ctx.fill();
            ctx.strokeStyle = hexA(col, 0.65);
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.restore();
        }

        // ---- toggles (Lock to key)
        for (const tg of L.toggles) {
            const on = !!node.params[tg.name];
            const bx = x + tg.x, by = y + tg.y;
            const hov = this.hover?.type === 'toggle' && this.hover.nodeId === node.id && this.hover.name === tg.name;
            ctx.fillStyle = on ? hexA(col, 0.12) : 'rgba(0,0,0,0.35)';
            ctx.fillRect(bx, by, tg.w, tg.h);
            ctx.strokeStyle = hexA(col, hov ? 0.95 : 0.55);
            ctx.lineWidth = 1;
            ctx.strokeRect(bx + 0.5, by + 0.5, tg.w - 1, tg.h - 1);
            // checkbox
            const cxm = bx + tg.w / 2 - 38, cym = by + 11;
            ctx.fillStyle = on ? col : 'rgba(0,0,0,0.5)';
            ctx.fillRect(cxm - 5, cym - 5, 10, 10);
            ctx.strokeStyle = col; ctx.strokeRect(cxm - 5.5, cym - 5.5, 11, 11);
            if (on) { ctx.fillStyle = '#140d03'; ctx.fillRect(cxm - 2, cym - 2, 4, 4); }
            ctx.fillStyle = col;
            ctx.font = `700 10px ${FONT_COND}`;
            ctx.textAlign = 'left';
            ctx.fillText(labelOf(tg.name, tg.def), cxm + 12, cym + 4);
        }

        // ---- choices (dropdowns)
        for (const c of L.choices) {
            const bx = x + c.x, by = y + c.y;
            const hov = this.hover?.type === 'choice' && this.hover.nodeId === node.id && this.hover.name === c.name;
            ctx.fillStyle = 'rgba(0,0,0,0.45)';
            ctx.fillRect(bx, by, c.w, c.h);
            ctx.strokeStyle = hexA(col, hov ? 1 : 0.55);
            ctx.lineWidth = 1;
            ctx.strokeRect(bx + 0.5, by + 0.5, c.w - 1, c.h - 1);
            ctx.fillStyle = col;
            ctx.font = `700 11px ${FONT_COND}`;
            ctx.textAlign = 'left';
            ctx.fillText(String(node.params[c.name]).toUpperCase(), bx + 7, by + 15);
            // chevron
            const chx = bx + c.w - 13, chy = by + 9;
            ctx.beginPath(); ctx.moveTo(chx, chy); ctx.lineTo(chx + 4, chy + 4); ctx.lineTo(chx + 8, chy); ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke();
        }

        // ---- knobs
        for (const k of L.knobs) {
            const val = node.params[k.name];
            const connectedMod = store.song.wires.some(w => w.to === node.id && w.port === 'p:' + k.name);
            let modCandidate = false, modOk = false;
            if (dragMode && dragMode.kind === 'mod' && dragMode.from !== node.id) {
                modCandidate = true;
                modOk = cableProblem(store.song, dragMode.from, node.id, 'p:' + k.name) === null;
            }
            const active = this.hoverKnob && this.hoverKnob.nodeId === node.id && this.hoverKnob.name === k.name;
            this.drawKnob(ctx, x + k.cx, y + k.cy, k.r, (val - k.def.min) / (k.def.max - k.def.min), col, {
                label: labelOf(k.name, k.def),
                valueText: active ? formatValue(k.def, val) : null,
                mod: { connected: connectedMod, candidate: modCandidate, ok: modOk },
                glow: glowOn,
                active
            });
        }

        // ---- sockets
        for (const s of L.outSockets) this.drawSocket(ctx, x + s.dx, y + s.dy, s.kind, col, 'out', glowOn, this.dragWire && this.dragWire.from === node.id);
        for (const s of L.inSockets) {
            let candidate = false, ok = false;
            if (dragMode && dragMode.kind !== 'mod' && dragMode.from !== node.id) {
                candidate = true;
                ok = cableProblem(store.song, dragMode.from, node.id, s.port) === null;
            }
            this.drawSocket(ctx, x + s.dx, y + s.dy, s.kind, col, 'in', glowOn, candidate, ok);
        }
    }

    screenState(node, curSec, curSecIdx, curStep, playing) {
        if (!playing || !curSec) return { playing: false, sectionMatches: false, stepInPat: -1 };
        const pat = curSec.pat || 'A';
        const data = patternOf(node, pat) || node.data || {};
        let len = 16;
        if (node.type === 'pianoroll') len = Math.max(1, data.bars || 1) * 16;
        return { playing: true, sectionMatches: true, stepInPat: curStep % len, stepInSection: curStep };
    }

    isNodeAudible(node, curSec, curSecIdx) {
        if (!audio.isRunning || !curSec) return false;
        if (curSec.off && curSec.off.includes(node.id)) return false;
        return true;
    }

    drawKnob(ctx, cx, cy, r, norm, col, opts) {
        norm = clamp(norm, 0, 1);
        const glow = opts.glow;
        ctx.save();
        // outer radiating ticks
        const ticks = 18;
        for (let i = 0; i <= ticks; i++) {
            const a = KNOB_START + (KNOB_SWEEP * i) / ticks;
            const lit = i / ticks <= norm + 0.001;
            const r1 = r + 3.5, r2 = r + (lit ? 6.5 : 5);
            ctx.strokeStyle = lit ? hexA(col, 0.9) : hexA(col, 0.22);
            ctx.lineWidth = lit ? 1.6 : 1;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
            ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
            ctx.stroke();
        }
        // track arc
        ctx.lineCap = 'round';
        ctx.strokeStyle = hexA(col, 0.22);
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(cx, cy, r, KNOB_START, KNOB_START + KNOB_SWEEP); ctx.stroke();
        // value arc
        if (norm > 0.005) {
            if (glow) { ctx.shadowColor = col; ctx.shadowBlur = opts.active ? 9 : 4; }
            ctx.strokeStyle = col;
            ctx.lineWidth = opts.active ? 3.2 : 2.6;
            ctx.beginPath(); ctx.arc(cx, cy, r, KNOB_START, KNOB_START + KNOB_SWEEP * norm); ctx.stroke();
            ctx.shadowBlur = 0;
        }
        // inner dim dashed ring
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = hexA(col, 0.28);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx, cy, r - 4, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        // hub
        ctx.fillStyle = hexA(col, 0.8);
        ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill();
        // pointer (warm white: now or chosen)
        const pa = KNOB_START + KNOB_SWEEP * norm;
        ctx.strokeStyle = COLORS.white;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        if (glow) { ctx.shadowColor = COLORS.white; ctx.shadowBlur = opts.active ? 7 : 3; }
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(pa) * 3, cy + Math.sin(pa) * 3);
        ctx.lineTo(cx + Math.cos(pa) * (r - 2), cy + Math.sin(pa) * (r - 2));
        ctx.stroke();
        ctx.shadowBlur = 0;

        // label
        ctx.font = `700 9.5px ${FONT_COND}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = hexA(col, opts.active ? 1 : 0.9);
        ctx.fillText(opts.label, cx, cy + r + 15);

        // mod socket diamond at the upper right
        if (opts.mod) {
            const mx = cx + r * 0.92, my = cy - r * 1.02, s = 4.3;
            ctx.beginPath();
            ctx.moveTo(mx, my - s); ctx.lineTo(mx + s, my); ctx.lineTo(mx, my + s); ctx.lineTo(mx - s, my); ctx.closePath();
            if (opts.mod.candidate) {
                ctx.fillStyle = opts.mod.ok ? COLORS.violet : COLORS.red;
                if (glow) { ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 7; }
                ctx.fill(); ctx.shadowBlur = 0;
            } else if (opts.mod.connected) {
                ctx.fillStyle = COLORS.violet; ctx.fill();
                if (glow) { ctx.shadowColor = COLORS.violet; ctx.shadowBlur = 5; ctx.stroke(); ctx.shadowBlur = 0; }
            } else {
                ctx.strokeStyle = hexA(COLORS.violet, 0.55);
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        }

        // value tooltip while active
        if (opts.valueText) {
            const tw = ctx.measureText(opts.valueText).width + 14;
            ctx.fillStyle = 'rgba(8,2,2,0.94)';
            ctx.fillRect(cx - tw / 2, cy - r - 22, tw, 15);
            ctx.strokeStyle = hexA(col, 0.7); ctx.lineWidth = 1;
            ctx.strokeRect(cx - tw / 2 + 0.5, cy - r - 21.5, tw - 1, 14);
            ctx.fillStyle = COLORS.white;
            ctx.font = `600 10px ${FONT_MONO}`;
            ctx.fillText(opts.valueText, cx, cy - r - 11);
        }
        ctx.restore();
    }

    drawSocket(ctx, sx, sy, kind, col, dir, glow, active = false, ok = true) {
        ctx.save();
        const c = active ? (ok ? COLORS.white : COLORS.red) : col;
        if (glow) { ctx.shadowColor = c; ctx.shadowBlur = active ? 12 : 5; }
        ctx.lineWidth = 1.8;
        if (kind === 'audio') {
            const s = 8.5;
            if (dir === 'out') { ctx.fillStyle = c; ctx.fillRect(sx - s / 2, sy - s / 2, s, s); }
            else { ctx.fillStyle = '#050101'; ctx.fillRect(sx - s / 2, sy - s / 2, s, s); ctx.strokeStyle = c; ctx.strokeRect(sx - s / 2, sy - s / 2, s, s); if (active) { ctx.fillStyle = c; ctx.fillRect(sx - s / 2, sy - s / 2, s, s); } }
        } else if (kind === 'note') {
            ctx.beginPath(); ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
            if (dir === 'out') { ctx.fillStyle = c; ctx.fill(); }
            else { ctx.fillStyle = active ? c : '#140d03'; ctx.fill(); ctx.strokeStyle = c; ctx.stroke(); }
        } else {
            const s = 6.2;
            ctx.beginPath(); ctx.moveTo(sx, sy - s); ctx.lineTo(sx + s, sy); ctx.lineTo(sx, sy + s); ctx.lineTo(sx - s, sy); ctx.closePath();
            ctx.fillStyle = c; ctx.fill();
        }
        ctx.restore();
    }

    drawMixer(ctx, node, L, curSec, curSecIdx, curStep, t, glowOn, playing) {
        const x = node.x, y = node.y, w = L.w, h = L.h;
        const col = COLORS.red;
        const selected = store.selectedNodeId === node.id;
        const channels = node.data?.channels || [];
        const anySolo = channels.some(c => c.solo);

        // body
        ctx.save();
        ctx.beginPath(); chamferPath(ctx, x, y, w, h, 14);
        ctx.fillStyle = '#0d0302';
        if (glowOn) { ctx.shadowColor = col; ctx.shadowBlur = selected ? 20 : 10; }
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.beginPath(); chamferPath(ctx, x, y, w, h, 14);
        ctx.strokeStyle = selected ? COLORS.white : col; ctx.lineWidth = selected ? 2.4 : 2;
        if (glowOn) { ctx.shadowColor = col; ctx.shadowBlur = 7; }
        ctx.stroke();
        ctx.restore();

        // red slab header
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x + 1, y + 1); ctx.lineTo(x + w - 1, y + 1); ctx.lineTo(x + w - 1, y + 44); ctx.lineTo(x + 1, y + 44); ctx.closePath();
        ctx.fillStyle = col;
        if (glowOn) { ctx.shadowColor = col; ctx.shadowBlur = 12; }
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#120202';
        ctx.font = `700 26px ${FONT_COND}`;
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText('MIXER', x + 14, y + 32);
        ctx.font = `600 15px ${FONT_KANJI}`;
        ctx.fillText('出力', x + 118, y + 32);

        // master knob in header
        const mk = L.knobs[0];
        const mval = node.params.master;
        this.drawKnob(ctx, x + mk.cx, y + mk.cy, mk.r, (mval - mk.def.min) / (mk.def.max - mk.def.min), '#2a0503', {
            label: 'MASTER', valueText: (this.hoverKnob?.nodeId === node.id && this.hoverKnob?.name === 'master') ? formatValue(mk.def, mval) : null,
            mod: null, glow: false, active: this.hoverKnob?.nodeId === node.id && this.hoverKnob?.name === 'master'
        });
        // repaint label dark styling: knob drawn in dark red on red slab (like engraved)

        // channel rows
        for (const row of L.rows) {
            const i = row.index;
            const c = channels[i] || { approved: true, mute: false, solo: false, level: 0.78 };
            const ry = y + row.y;
            const active = row.conn;
            // row separator
            ctx.strokeStyle = 'rgba(255,38,18,0.16)';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x + 14, ry + 28.5); ctx.lineTo(x + w - 14, ry + 28.5); ctx.stroke();

            // number & name
            ctx.fillStyle = hexA(col, active ? 0.9 : 0.45);
            ctx.font = `700 12px ${FONT_COND}`;
            ctx.textAlign = 'left';
            ctx.fillText(String(i + 1), x + 20, ry + 19);
            const nameCol = active ? (c.approved ? COLORS.green : COLORS.red) : hexA(col, 0.5);
            ctx.fillStyle = nameCol;
            ctx.font = `700 12px ${FONT_COND}`;
            if (glowOn && active) { ctx.shadowColor = nameCol; ctx.shadowBlur = 4; }
            ctx.fillText(row.name, x + 34, ry + 19);
            ctx.shadowBlur = 0;

            // stamp (承認 / 否定)
            const st = { x: x + row.stamp.x, y: y + row.stamp.y, w: row.stamp.w, h: row.stamp.h };
            const stampCol = !active ? 'rgba(120,110,105,0.45)' : c.approved ? COLORS.green : COLORS.red;
            ctx.fillStyle = 'rgba(0,0,0,0.4)';
            ctx.fillRect(st.x, st.y, st.w, st.h);
            ctx.strokeStyle = stampCol; ctx.lineWidth = 1.2;
            ctx.strokeRect(st.x + 0.5, st.y + 0.5, st.w - 1, st.h - 1);
            ctx.fillStyle = stampCol;
            ctx.font = `600 12px ${FONT_KANJI}`;
            ctx.textAlign = 'center';
            ctx.fillText(active ? (c.approved ? '承認' : '否定') : '—', st.x + st.w / 2, st.y + 15);
            ctx.textAlign = 'left';

            // meter (segmented) shows the real channel level
            const meterLvl = playing ? (this.report.channels?.[i] || 0) : 0;
            const segs = 13;
            const mrect = row.meter;
            const segW = (mrect.w - (segs - 1) * 1.5) / segs;
            for (let s = 0; s < segs; s++) {
                const lit = active && c.approved && !c.mute && meterLvl > (s + 0.5) / segs;
                const sx = x + mrect.x + s * (segW + 1.5);
                const fade = 1 - s / segs * 0.35;
                ctx.fillStyle = lit ? (s >= segs - 2 ? COLORS.white : hexA(COLORS.green, 0.55 + fade * 0.45)) : 'rgba(31,240,162,0.13)';
                if (lit && glowOn) { ctx.shadowColor = COLORS.green; ctx.shadowBlur = 4; }
                ctx.fillRect(sx, y + mrect.y, segW, mrect.h);
                ctx.shadowBlur = 0;
            }
            // fader: vertical rail + handle showing the channel level
            const fx = x + row.fader.x + row.fader.w / 2;
            ctx.strokeStyle = hexA(COLORS.green, 0.4); ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(fx, y + row.fader.y + 2); ctx.lineTo(fx, y + row.fader.y + row.fader.h - 2); ctx.stroke();
            const lvl = clamp(c.level, 0, 1.2);
            const hy = y + row.fader.y + row.fader.h - 3 - (Math.min(1, lvl) * (row.fader.h - 6));
            for (const dx of [-3, 3]) {
                ctx.fillStyle = c.approved ? COLORS.white : hexA(COLORS.white, 0.4);
                ctx.fillRect(fx + dx - 1.5, hy - 2, 3, 5);
            }

            // M / S buttons
            for (const [key, rect, on, label, onCol] of [
                ['mute', row.mute, c.mute, 'M', COLORS.red],
                ['solo', row.solo, c.solo, 'S', COLORS.amber]
            ]) {
                const bx = x + rect.x, by = y + rect.y;
                ctx.fillStyle = on ? hexA(onCol, 0.22) : 'rgba(0,0,0,0.35)';
                ctx.fillRect(bx, by, rect.w, rect.h);
                ctx.strokeStyle = on ? onCol : hexA(COLORS.green, 0.5);
                ctx.lineWidth = 1.1;
                ctx.strokeRect(bx + 0.5, by + 0.5, rect.w - 1, rect.h - 1);
                ctx.fillStyle = on ? onCol : hexA(COLORS.green, 0.85);
                ctx.font = `700 11px ${FONT_COND}`;
                ctx.textAlign = 'center';
                ctx.fillText(label, bx + rect.w / 2, by + 13);
                ctx.textAlign = 'left';
            }
            // dim row when muted / not approved / solo elsewhere
            if (active && (!c.approved || c.mute || (anySolo && !c.solo))) {
                ctx.fillStyle = 'rgba(5,1,1,0.42)';
                ctx.fillRect(x + 14, ry + 1, w - 28, 26);
                ctx.fillStyle = 'rgba(255,38,18,0.55)';
                ctx.font = `700 9px ${FONT_COND}`;
                ctx.textAlign = 'right';
                ctx.fillText(c.mute ? 'MUTED' : !c.approved ? 'SILENT' : 'NOT SOLO', x + w - 16, ry + 19);
                ctx.textAlign = 'left';
            }
        }
        // mixer input sockets
        for (const s of L.inSockets) {
            let candidate = false, ok = false;
            const dw = this.dragWire;
            if (dw && dw.kind !== 'mod' && dw.from !== node.id) {
                candidate = true;
                ok = cableProblem(store.song, dw.from, node.id, s.port) === null;
            }
            const connected = store.song.wires.some(w => w.to === node.id && w.port === s.port);
            this.drawSocket(ctx, x + s.dx, y + s.dy, 'audio', connected ? COLORS.green : hexA(COLORS.green, 0.55), 'in', glowOn, candidate, ok);
        }
    }
}

// ------------------------------------------------------------------ geometry helpers

function chamferPath(ctx, x, y, w, h, c = 12, all = false) {
    if (all) {
        ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c);
        ctx.lineTo(x + w, y + h - c); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h);
        ctx.lineTo(x, y + h - c); ctx.lineTo(x, y + c); ctx.closePath();
    } else {
        ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - c);
        ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h - c); ctx.closePath();
    }
}

function roundedPath(pts, r = 10) {
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
        const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
        const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
        const rr = Math.min(r, l1 / 2, l2 / 2);
        if (rr < 0.5) { d += ` L ${cx} ${cy}`; continue; }
        const ax = cx + (px - cx) / (l1 || 1) * rr, ay = cy + (py - cy) / (l1 || 1) * rr;
        const bx = cx + (nx - cx) / (l2 || 1) * rr, by = cy + (ny - cy) / (l2 || 1) * rr;
        d += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last[0]} ${last[1]}`;
    return d;
}

function polylineLength(pts) {
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return len;
}

function pointOnPolyline(pts, dist) {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
        const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (acc + seg >= dist && seg > 0) {
            const f = (dist - acc) / seg;
            return { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f };
        }
        acc += seg;
    }
    const l = pts[pts.length - 1];
    return { x: l[0], y: l[1] };
}

export let patchCanvas = null;
export function initCanvas() {
    patchCanvas = new PatchCanvas();
    window.__patchCanvas = patchCanvas;
}
