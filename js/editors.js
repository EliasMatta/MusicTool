// js/editors.js - Pattern editors and block info panels shown in the dock.

import { store } from './store.js';
import {
    BLOCKS, SCALES, SCALE_LABELS, NOTE_NAMES, midiName, inScale, degreeToMidi, clamp, clone,
    defaultWaveTable, modeStartKnobs
} from './blocks.js';
import { patternOf, ownPattern, dropAltPattern } from './arrange.js';
import { audio } from './audio.js';

const KANJI_SCALE = {
    major: '長調', dorian: '旋法', minor: '短調', pentatonic: '五音', mixolydian: '混調', lydian: '呂調', phrygian: '仏調', harmonic: '和声'
};

const FONT_COND = '"Bahnschrift", "DIN Condensed", "Arial Narrow", "Segoe UI", sans-serif';

const BREAK_NAMES = ['Kick', 'Snare', 'Hat', 'Kick+Hat', 'Snare', 'Kick', 'Open Hat', 'Ghost Snare',
    'Kick', 'Snare', 'Hat', 'Kick+Snare', 'Ghost', 'Open Hat', 'Kick', 'Snare+Hat'];
const BREAK_SHORT = ['K', 'S', 'H', 'K+H', 'S', 'K', 'OH', 'sg', 'K', 'S', 'H', 'K+S', 'sg', 'OH', 'K', 'S+H'];

// dock-local state that should survive a re-render
const ui = {
    stepsSel: 0,
    rollOct: 0,
    rollLastLen: 1,
    waveBrush: 8
};

function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
}

function currentPat() {
    const sec = store.song.sections[store.song.at] || store.song.sections[0];
    return sec?.pat || 'A';
}

function sectionInfo() {
    const sec = store.song.sections[store.song.at] || store.song.sections[0];
    return sec || { bars: 4, pat: 'A', name: 'A' };
}

function editPattern(nodeId, pat, fn) {
    store.change(song => {
        const node = song.nodes.find(n => n.id === nodeId);
        if (!node) return;
        const data = ownPattern(node, pat);
        fn(data, node, song);
    });
}

function patBadge(container, node, pat) {
    if (pat === 'A') return;
    const hasAlt = !!(node.alt && node.alt[pat]);
    const badge = el('span', 'pat-badge' + (hasAlt ? ' own' : ''), hasAlt ? `PATTERN ${pat} (own copy)` : `PATTERN ${pat} (follows A)`);
    container.appendChild(badge);
    const matchBtn = el('button', 'ed-btn', 'MATCH A');
    matchBtn.title = `Delete pattern ${pat} on this block so it follows A again`;
    matchBtn.addEventListener('click', () => {
        store.change(song => {
            const n = song.nodes.find(x => x.id === node.id);
            if (n) dropAltPattern(n, pat);
        });
        store.emit('toast', `${BLOCKS[node.type].title}: pattern ${pat} follows A again`);
    });
    container.appendChild(matchBtn);
}

function editToolbar(node, pat, titleText) {
    const bar = el('div', 'ed-toolbar');
    const title = el('span', 'ed-title', titleText || 'EDIT');
    bar.appendChild(title);
    const sec = sectionInfo();
    bar.appendChild(el('span', 'ed-info', `SECTION ${sec.name || 'A'} · PATTERN ${pat}`));
    patBadge(bar, node, pat);
    return bar;
}

// ------------------------------------------------------------------ STEPS

function renderSteps(root, node, pat) {
    const sec = sectionInfo();
    const data = patternOf(node, pat) || node.data || { steps: [] };
    const steps = data.steps || [];
    root.appendChild(editToolbar(node, pat, 'STEPS 歩進'));

    const grid = el('div', 'steps-grid');
    for (let i = 0; i < 16; i++) {
        const s = steps[i] || [0, 60, 0.8, 0];
        const col = el('div', 'step-col' + (i % 4 === 0 ? ' beat' : '') + (ui.stepsSel === i ? ' sel' : ''));
        col.dataset.step = String(i);
        const pad = el('button', 'step-pad' + (s[0] ? ' on' : '') + (s[3] ? ' slide' : ''));
        pad.dataset.step = String(i);
        pad.title = `Step ${i + 1}: click toggles, wheel changes note, shift-click toggles slide`;
        const vel = clamp(s[2] ?? 0.8, 0.05, 1);
        pad.style.setProperty('--vel', String(vel));
        pad.appendChild(el('span', 'step-num', String(i + 1)));
        pad.appendChild(el('span', 'step-note', midiName(s[1] ?? 60)));
        const bar2 = el('span', 'step-vel');
        bar2.style.height = Math.round(vel * 100) + '%';
        pad.appendChild(bar2);

        pad.addEventListener('click', (e) => {
            ui.stepsSel = i;
            const turnOn = !s[0];
            if (e.shiftKey) {
                editPattern(node.id, pat, d => { if (d.steps[i]) d.steps[i][3] = d.steps[i][3] ? 0 : 1; });
            } else {
                editPattern(node.id, pat, d => { d.steps[i][0] = d.steps[i][0] ? 0 : 1; d.steps[i][2] = d.steps[i][2] || 0.8; });
            }
            if (turnOn && !e.shiftKey) audio.preview(node.id, s[1] ?? 60, vel);
            else store.emit('select');
        });
        pad.addEventListener('wheel', (e) => {
            e.preventDefault();
            const dir = e.deltaY < 0 ? 1 : -1;
            ui.stepsSel = i;
            const newNote = clamp((s[1] ?? 60) + dir, 24, 108);
            editPattern(node.id, pat, d => { d.steps[i][1] = newNote; });
            audio.preview(node.id, newNote, vel);
        }, { passive: false });

        col.appendChild(pad);
        col.addEventListener('click', (e) => { if (e.target === col) { ui.stepsSel = i; } });
        grid.appendChild(col);
    }
    root.appendChild(grid);

    // selected step strip
    const sel = steps[ui.stepsSel] || [0, 60, 0.8, 0];
    const strip = el('div', 'ed-row');
    strip.appendChild(el('span', 'ed-label', `STEP ${ui.stepsSel + 1}`));
    const onBtn = el('button', 'ed-btn' + (sel[0] ? ' on' : ''), sel[0] ? 'NOTE ON' : 'NOTE OFF');
    onBtn.addEventListener('click', () => editPattern(node.id, pat, d => { d.steps[ui.stepsSel][0] = d.steps[ui.stepsSel][0] ? 0 : 1; }));
    strip.appendChild(onBtn);

    const dn = el('button', 'ed-btn', 'NOTE −');
    dn.addEventListener('click', () => {
        const v = clamp((sel[1] ?? 60) - 1, 24, 108);
        editPattern(node.id, pat, d => { d.steps[ui.stepsSel][1] = v; });
        audio.preview(node.id, v, sel[2] ?? 0.8);
    });
    const up = el('button', 'ed-btn', 'NOTE +');
    up.addEventListener('click', () => {
        const v = clamp((sel[1] ?? 60) + 1, 24, 108);
        editPattern(node.id, pat, d => { d.steps[ui.stepsSel][1] = v; });
        audio.preview(node.id, v, sel[2] ?? 0.8);
    });
    strip.appendChild(dn);
    strip.appendChild(el('span', 'ed-note-read', `${midiName(sel[1] ?? 60)} ${inScale(sel[1] ?? 60, store.song.key) ? '· in key' : '· out of key'}`));
    strip.appendChild(up);

    strip.appendChild(el('span', 'ed-label', 'VELOCITY'));
    const velIn = document.createElement('input');
    velIn.type = 'range'; velIn.min = '0.05'; velIn.max = '1'; velIn.step = '0.05';
    velIn.value = String(sel[2] ?? 0.8);
    velIn.className = 'ed-range';
    velIn.addEventListener('change', () => editPattern(node.id, pat, d => { d.steps[ui.stepsSel][2] = parseFloat(velIn.value); }));
    strip.appendChild(velIn);

    const slideBtn = el('button', 'ed-btn' + (sel[3] ? ' on' : ''), 'SLIDE');
    slideBtn.title = 'Slide into this step (for bass and synth glide)';
    slideBtn.addEventListener('click', () => editPattern(node.id, pat, d => { d.steps[ui.stepsSel][3] = d.steps[ui.stepsSel][3] ? 0 : 1; }));
    strip.appendChild(slideBtn);
    strip.appendChild(el('span', 'ed-hint', 'Wheel on a step to change its note · shift-click for slide'));
    root.appendChild(strip);
}

// ------------------------------------------------------------------ PIANO ROLL

const ROLL_ROWS = 24;
let rollCanvas = null;
let rollState = null;

function drawRoll() {
    if (!rollCanvas || !rollState) return;
    const { node, pat, draft } = rollState;
    const c = rollCanvas;
    const ctx = c.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const data = patternOf(node, pat) || node.data || {};
    const bars = Math.max(1, Math.min(8, data.bars || 1));
    const len16 = bars * 16;
    const cellW = 22, rowH = 7;
    const w = Math.max(len16 * cellW, 200), h = ROLL_ROWS * rowH;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
        c.style.width = w + 'px'; c.style.height = h + 'px';
    }
    c.dataset.w = String(w);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const key = store.song.key;
    const base = 60 + Math.round(ui.rollOct) * 12;
    const isKey = (midi) => inScale(midi, key);

    // rows: top = highest
    for (let r = 0; r < ROLL_ROWS; r++) {
        const midi = base + (ROLL_ROWS - 1 - r);
        const pc = ((midi % 12) + 12) % 12;
        const black = [1, 3, 6, 8, 10].includes(pc);
        const inK = isKey(midi);
        let bg = black ? '#0a0504' : '#120807';
        if (!inK) bg = black ? '#050202' : '#0a0403';
        ctx.fillStyle = bg;
        ctx.fillRect(0, r * rowH, w, rowH);
        // row divider
        ctx.fillStyle = 'rgba(255,60,30,0.10)';
        ctx.fillRect(0, r * rowH + rowH - 1, w, 1);
        if (pc === 0) {
            ctx.fillStyle = 'rgba(255,154,26,0.28)';
            ctx.fillRect(0, r * rowH + rowH - 1, w, 1);
        }
    }
    // vertical step grid
    for (let s = 0; s <= len16; s++) {
        ctx.fillStyle = s % 16 === 0 ? 'rgba(255,154,26,0.42)' : s % 4 === 0 ? 'rgba(255,154,26,0.2)' : 'rgba(255,154,26,0.08)';
        ctx.fillRect(s * cellW, 0, 1, h);
    }
    ctx.fillStyle = 'rgba(255,154,26,0.05)';
    ctx.fillRect(0, 0, w, h);

    // notes
    const vels = [];
    for (const n of data.notes || []) {
        const [st, len, midi, vel] = n;
        const r = ROLL_ROWS - 1 - (midi - base);
        if (r < 0 || r >= ROLL_ROWS) continue;
        const x = st * cellW + 1, y = r * rowH + 1, nw = Math.max(cellW - 2, len * cellW - 2), nh = rowH - 2;
        if (nw <= 1) continue;
        const v = vel ?? 0.8;
        const col = isKey(midi) ? `rgba(255,154,26,${0.55 + v * 0.45})` : `rgba(255,120,40,${0.5 + v * 0.4})`;
        ctx.fillStyle = col;
        ctx.fillRect(x, y, nw, nh);
        ctx.fillStyle = 'rgba(255,243,234,0.85)';
        ctx.fillRect(x, y, 2, nh);
        vels.push(v);
    }
    // draft note while dragging
    if (draft && draft.active) {
        const r = ROLL_ROWS - 1 - (draft.midi - base);
        if (r >= 0 && r < ROLL_ROWS) {
            const x = Math.min(draft.startStep, draft.curStep) * cellW + 1;
            const lenSteps = Math.abs(draft.curStep - draft.startStep) + 1;
            const y = r * rowH + 1;
            ctx.fillStyle = 'rgba(255,243,234,0.8)';
            ctx.fillRect(x, y, Math.max(cellW - 2, lenSteps * cellW - 2), rowH - 2);
            ctx.fillStyle = '#ff9a1a';
            ctx.fillRect(x, y, 2, rowH - 2);
        }
    }
    // playhead
    if (rollState.playStep >= 0) {
        const s = Math.floor(rollState.playStep / 16) % len16;
        // pattern loops over its own length
        const pos = (rollState.sectionStep % len16);
        ctx.fillStyle = 'rgba(255,243,234,0.85)';
        ctx.fillRect(pos * cellW, 0, 2, h);
    }
    // left pitch labels are DOM overlay; store geometry
    rollState.len16 = len16;
    rollState.cellW = cellW;
    rollState.rowH = rowH;
    rollState.base = base;
}

function renderPianoRoll(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'PIANO ROLL 譜面'));
    const info = root.querySelector('.ed-info');
    const data = patternOf(node, pat) || node.data || { bars: 1, notes: [] };
    const bars = Math.max(1, Math.min(8, data.bars || 1));

    // controls
    const barRow = el('div', 'ed-row ed-roll-row');
    barRow.appendChild(el('span', 'ed-label', 'BARS'));
    const bMinus = el('button', 'ed-btn', '−');
    bMinus.addEventListener('click', () => {
        if (bars <= 1) { store.emit('toast', 'One bar is the shortest piano roll.'); return; }
        editPattern(node.id, pat, d => {
            d.bars = Math.max(1, (d.bars || 1) - 1);
            const lim = d.bars * 16;
            d.notes = (d.notes || []).filter(n => n[0] < lim).map(n => [n[0], Math.min(n[1], lim - n[0]), n[2], n[3]]);
        });
    });
    const bPlus = el('button', 'ed-btn', '+');
    bPlus.addEventListener('click', () => {
        if (bars >= 8) { store.emit('toast', 'Eight bars is the longest piano roll.'); return; }
        editPattern(node.id, pat, d => { d.bars = Math.min(8, (d.bars || 1) + 1); });
    });
    barRow.appendChild(bMinus);
    barRow.appendChild(el('span', 'ed-note-read', `${bars} BAR${bars > 1 ? 'S' : ''}`));
    barRow.appendChild(bPlus);

    barRow.appendChild(el('span', 'ed-label', 'VIEW'));
    const octDn = el('button', 'ed-btn', 'OCT −');
    octDn.addEventListener('click', () => { ui.rollOct = clamp(ui.rollOct - 1, -3, 3); refreshDock(); });
    const octUp = el('button', 'ed-btn', 'OCT +');
    octUp.addEventListener('click', () => { ui.rollOct = clamp(ui.rollOct + 1, -3, 3); refreshDock(); });
    barRow.appendChild(octDn);
    barRow.appendChild(el('span', 'ed-note-read', `${midiName(60 + ui.rollOct * 12)} – ${midiName(60 + ui.rollOct * 12 + ROLL_ROWS - 1)}`));
    barRow.appendChild(octUp);

    const lockBtn = el('button', 'ed-btn' + (node.params.lockKey ? ' on' : ''), node.params.lockKey ? 'LOCK TO KEY ✓' : 'LOCK TO KEY');
    lockBtn.title = 'When locked, the roll snaps new notes to the song key';
    lockBtn.addEventListener('click', () => {
        const next = !node.params.lockKey;
        store.change(song => {
            const n = song.nodes.find(x => x.id === node.id);
            n.params.lockKey = next ? 1 : 0;
        });
        store.emit('toast', next ? 'Lock to key on' : 'Lock to key off — free chromatic notes');
    });
    barRow.appendChild(lockBtn);

    barRow.appendChild(el('span', 'ed-hint', 'Click or drag to write a note · click a note to erase · right-drag erases'));
    root.appendChild(barRow);

    // canvas + labels
    const wrap = el('div', 'roll-wrap');
    const labels = el('div', 'roll-labels');
    labels.style.height = ROLL_ROWS * 7 + 'px';
    wrap.appendChild(labels);
    const scroller = el('div', 'roll-scroller');
    const c = document.createElement('canvas');
    c.className = 'roll-canvas';
    scroller.appendChild(c);
    wrap.appendChild(scroller);
    root.appendChild(wrap);

    rollCanvas = c;
    const base = 60 + Math.round(ui.rollOct) * 12;
    for (let r = 0; r < ROLL_ROWS; r++) {
        const midi = base + (ROLL_ROWS - 1 - r);
        const lab = el('div', 'roll-label' + (inScale(midi, store.song.key) ? '' : ' out'), midiName(midi));
        lab.style.height = '7px'; lab.style.lineHeight = '7px';
        labels.appendChild(lab);
    }

    const state = {
        node, pat, draft: null, playStep: -1, sectionStep: 0,
        len16: bars * 16, cellW: 22, rowH: 7, base, dragging: false, erase: false, snapshot: false
    };
    rollState = state;

    const cellFromEvent = (e) => {
        const rect = c.getBoundingClientRect();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        const step = clamp(Math.floor(x / state.cellW), 0, state.len16 - 1);
        const row = clamp(Math.floor(y / state.rowH), 0, ROLL_ROWS - 1);
        const midi = state.base + (ROLL_ROWS - 1 - row);
        return { step, midi, x, y };
    };

    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        c.setPointerCapture?.(e.pointerId);
        const { step, midi } = cellFromEvent(e);
        const d = patternOf(node, pat) || node.data || { notes: [] };
        const hitIdx = (d.notes || []).findIndex(n => midi === n[2] && step >= n[0] && step < n[0] + n[1]);
        if (e.button === 2 || hitIdx >= 0) {
            // erase
            if (hitIdx >= 0) {
                editPattern(node.id, pat, dd => { dd.notes.splice(hitIdx, 1); });
                store.emit('toast', 'Note erased');
            } else {
                // right-drag eraser
                store.begin(); state.snapshot = true; state.erase = true; state.dragging = true;
            }
            return;
        }
        // preview the pitch
        audio.preview(node.id, midi, 0.8);
        // start a new note gesture
        store.begin(); state.snapshot = true;
        state.dragging = true; state.erase = false;
        state.draft = { active: true, midi, startStep: step, curStep: step };
        drawRoll();
    });

    c.addEventListener('pointermove', (e) => {
        if (!state.dragging) return;
        const { step, midi } = cellFromEvent(e);
        if (state.erase) {
            if (e.buttons === 0) return;
            const live = store.song.nodes.find(n => n.id === node.id);
            const d = patternOf(live, pat) || live.data || { notes: [] };
            const before = (d.notes || []).length;
            d.notes = (d.notes || []).filter(n => !(n[2] === midi && step >= n[0] && step < n[0] + n[1]));
            if (d.notes.length !== before) drawRoll();
            return;
        }
        if (state.draft) {
            state.draft.curStep = clamp(step, state.draft.startStep, state.len16 - 1);
            drawRoll();
        }
    });

    const finish = () => {
        if (!state.dragging) return;
        state.dragging = false;
        if (state.erase) {
            state.erase = false;
            const live = store.song.nodes.find(n => n.id === node.id);
            const d = patternOf(live, pat) || live.data || { notes: [] };
            // drop empty snapshot? store has no discard; just commit (notes changed or not)
            store.end();
            return;
        }
        const dr = state.draft;
        state.draft = null;
        if (!dr) { store.end(); return; }
        const len = clamp(dr.curStep - dr.startStep + 1, 1, state.len16 - dr.startStep);
        ui.rollLastLen = len;
        let lockMsg = '';
        store.mutate(song => {
            const live = song.nodes.find(n => n.id === node.id);
            const d = ownPattern(live, pat);
            d.notes = d.notes || [];
            d.notes.push([dr.startStep, len, dr.midi, 0.8]);
            if (live.params.lockKey && !inScale(dr.midi, song.key)) {
                live.params.lockKey = 0;
                lockMsg = `${midiName(dr.midi)} is outside ${NOTE_NAMES[song.key.root]} ${(SCALE_LABELS[song.key.scale] || song.key.scale).toUpperCase()} — Lock to key turned off`;
            }
        });
        store.end();
        if (lockMsg) store.emit('toast', lockMsg);
        else store.emit('toast', `Note ${midiName(dr.midi)} · ${len} step${len > 1 ? 's' : ''} written to pattern ${pat}`);
    };
    c.addEventListener('pointerup', finish);
    c.addEventListener('pointercancel', finish);

    // initial draw after attached (width uses dataset w; style set in draw)
    requestAnimationFrame(() => drawRoll());
    // draw now too so tests/screenshot see it
    drawRoll();
}

// ------------------------------------------------------------------ WAVE table

function renderWave(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'WAVE 波形'));
    const data = patternOf(node, pat) || node.data || defaultWaveTable();
    const table = data.table || defaultWaveTable().table;

    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', 'TABLE SHAPE'));
    const applyShape = (name) => {
        const vals = Array.from({ length: 32 }, (_, i) => {
            const u = i / 32;
            let v;
            switch (name) {
                case 'SINE': v = Math.sin(u * Math.PI * 2); break;
                case 'SAW': v = (u * 2) % 2 - 1; break;
                case 'SQUARE': v = u < 0.5 ? 1 : -1; break;
                case 'TRI': v = 1 - 4 * Math.abs(((u + 0.25) % 1) - 0.5); break;
                case 'RANDOM': v = Math.sin(u * 97.3 + node.id.length) * Math.cos(u * 41.7); break;
                default: v = 0;
            }
            return Math.round((v * 0.5 + 0.5) * 15);
        });
        editPattern(node.id, pat, d => { d.table = vals; });
        store.emit('toast', `Wavetable: ${name}`);
    };
    for (const shape of ['SINE', 'SAW', 'SQUARE', 'TRI', 'RANDOM']) {
        const b = el('button', 'ed-btn', shape);
        b.addEventListener('click', () => applyShape(shape));
        row.appendChild(b);
    }
    row.appendChild(el('span', 'ed-hint', 'Drag across the 32 bars to draw the table · the TABLE knob rotates it'));
    root.appendChild(row);

    const scroller = el('div', 'wave-scroller');
    const c = document.createElement('canvas');
    c.className = 'wave-canvas';
    const CW = 32 * 22, CH = 112;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(CW * dpr); c.height = Math.round(CH * dpr);
    c.style.width = CW + 'px'; c.style.height = CH + 'px';
    scroller.appendChild(c);
    root.appendChild(scroller);

    const draw = (tbl) => {
        const ctx = c.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, CW, CH);
        ctx.fillStyle = '#080404';
        ctx.fillRect(0, 0, CW, CH);
        const bw = CW / 32;
        // centre line
        ctx.fillStyle = 'rgba(31,240,162,0.18)';
        ctx.fillRect(0, CH / 2, CW, 1);
        for (let i = 0; i < 32; i++) {
            const v = clamp(tbl[i] ?? 8, 0, 15);
            const h = (v / 15) * (CH - 12);
            const x = i * bw + 2, y = CH - 6 - h;
            const grad = ctx.createLinearGradient(0, y, 0, CH - 6);
            grad.addColorStop(0, '#bffce6');
            grad.addColorStop(0.25, '#1ff0a2');
            grad.addColorStop(1, 'rgba(31,240,162,0.28)');
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, bw - 4, h);
            // unlit dots above
            ctx.fillStyle = 'rgba(31,240,162,0.14)';
            for (let yy = CH - 10; yy > y - 2; yy -= 5) {
                if (yy < y) ctx.fillRect(x + 2, yy, 2, 2);
            }
        }
        ctx.strokeStyle = 'rgba(31,240,162,0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, 0.5, CW - 1, CH - 1);
    };
    draw(table);

    let painting = false;
    let live = null;
    const paintAt = (e) => {
        const rect = c.getBoundingClientRect();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        const idx = clamp(Math.floor(x / (CW / 32)), 0, 31);
        const val = clamp(Math.round((1 - (y - 6) / (CH - 12)) * 15), 0, 15);
        const d = patternOf(live, pat) || live.data || { table: [] };
        if (d.table[idx] !== val) {
            d.table[idx] = val;
            draw(d.table);
        }
    };
    c.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        c.setPointerCapture?.(e.pointerId);
        store.begin();
        live = store.song.nodes.find(n => n.id === node.id);
        painting = true;
        paintAt(e);
    });
    c.addEventListener('pointermove', (e) => { if (painting) paintAt(e); });
    const end = () => {
        if (!painting) return;
        painting = false;
        store.end();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
}

// ------------------------------------------------------------------ BREAK

function renderBreak(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'BREAK 破砕'));
    const data = patternOf(node, pat) || node.data || { slices: [] };
    const slices = data.slices || [];
    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', 'SLICES — click a pad to step its slice, shift-click to step back'));
    row.appendChild(el('span', 'ed-hint', 'Each pad is one 16th of the bar'));
    root.appendChild(row);

    const grid = el('div', 'break-grid');
    for (let i = 0; i < 16; i++) {
        const sv = clamp(slices[i] ?? 0, 0, 15);
        const pad = el('button', 'break-pad' + (i % 4 === 0 ? ' beat' : ''));
        pad.dataset.step = String(i);
        pad.appendChild(el('span', 'break-idx', String(i + 1)));
        pad.appendChild(el('span', 'break-kind', BREAK_SHORT[sv] || String(sv)));
        pad.title = `Step ${i + 1}: ${BREAK_NAMES[sv] || 'slice ' + sv} (slice ${sv})`;
        pad.addEventListener('click', (e) => {
            const dir = e.shiftKey ? 15 : 1;
            editPattern(node.id, pat, d => {
                const cur = d.slices[i] ?? 0;
                d.slices[i] = (cur + dir) % 16;
            });
            store.emit('toast', `Step ${i + 1}: ${BREAK_NAMES[(sv + (e.shiftKey ? 15 : 1)) % 16]}`);
            if (sv === (e.shiftKey ? 15 : 1) || true) audio.preview(node.id, 60, 0.8);
        });
        grid.appendChild(pad);
    }
    root.appendChild(grid);
    const strip = el('div', 'ed-row');
    strip.appendChild(el('span', 'ed-info', '0–15: ' + BREAK_NAMES.map((n, i) => `${i} ${n}`).join(' · ')));
    root.appendChild(strip);
}

// ------------------------------------------------------------------ ARP

function renderArp(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'ARP 分散'));
    const data = patternOf(node, pat) || node.data || { notes: [] };
    const notes = (data.notes || []).slice();
    const key = store.song.key;

    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', 'CHORD NOTES'));
    notes.forEach((m, i) => {
        const chip = el('span', 'arp-chip');
        chip.appendChild(el('span', 'arp-note', midiName(m)));
        const dn = el('button', 'ed-mini', '−');
        dn.title = 'One semitone down';
        dn.addEventListener('click', () => { editPattern(node.id, pat, d => { d.notes[i] = clamp(d.notes[i] - 1, 24, 108); }); audio.preview(node.id, clamp(m - 1, 24, 108)); });
        const up = el('button', 'ed-mini', '+');
        up.title = 'One semitone up';
        up.addEventListener('click', () => { editPattern(node.id, pat, d => { d.notes[i] = clamp(d.notes[i] + 1, 24, 108); }); audio.preview(node.id, clamp(m + 1, 24, 108)); });
        const rm = el('button', 'ed-mini danger', '×');
        rm.title = 'Remove note';
        rm.addEventListener('click', () => { if (notes.length <= 1) { store.emit('toast', 'An arpeggio needs at least one note.'); return; } editPattern(node.id, pat, d => { d.notes.splice(i, 1); }); });
        chip.appendChild(dn); chip.appendChild(up); chip.appendChild(rm);
        row.appendChild(chip);
    });
    const add = el('button', 'ed-btn', '+ NOTE');
    add.addEventListener('click', () => {
        const next = degreeToMidi(key.root, key.scale, 2 + (notes.length % 5), 0);
        editPattern(node.id, pat, d => { d.notes = (d.notes || []).concat([next]); });
        audio.preview(node.id, next);
    });
    row.appendChild(add);
    root.appendChild(row);

    const row2 = el('div', 'ed-row');
    row2.appendChild(el('span', 'ed-hint', 'ARP climbs and falls through these notes using the MODE, RATE and OCTAVES knobs on the block. Wire its amber note socket into a generator.'));
    root.appendChild(row2);
}

// ------------------------------------------------------------------ KEYS / CHORD

function paramButtons(root, node, name, labels) {
    const def = BLOCKS[node.type].params[name];
    if (!def) return;
    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', (def.label || name).toUpperCase()));
    for (const c of def.choices) {
        const b = el('button', 'ed-btn' + (node.params[name] === c ? ' on' : ''), String(c).toUpperCase());
        b.addEventListener('click', () => {
            store.change(song => {
                const n = song.nodes.find(x => x.id === node.id);
                n.params[name] = c;
            });
            store.emit('toast', `${BLOCKS[node.type].title}: ${(def.label || name)} ${c}`);
        });
        row.appendChild(b);
    }
    root.appendChild(row);
}

function renderKeys(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'KEYS 鍵盤'));
    const key = store.song.key;
    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', 'CHORD DEGREE'));
    for (let d = 0; d <= 6; d++) {
        const deg = d;
        const chordName = [0, 2, 4].map(iv => NOTE_NAMES[degreeToMidi(key.root, key.scale, deg + iv, 0) % 12]).join(' ');
        const b = el('button', 'ed-btn' + (Math.round(node.params.root) === deg ? ' on' : ''), `${deg} · ${chordName}`);
        b.addEventListener('click', () => {
            store.change(song => { song.nodes.find(x => x.id === node.id).params.root = deg; });
            audio.preview(node.id, degreeToMidi(key.root, key.scale, deg, 0));
        });
        row.appendChild(b);
    }
    root.appendChild(row);
    paramButtons(root, node, 'voice', ['TRIAD', '7TH', 'OCTAVE']);
    const hint = el('div', 'ed-row');
    hint.appendChild(el('span', 'ed-hint', 'KEYS plays a chord every quarter note in the song key. GATE sets how much of the beat sounds. Wire its note socket into a generator.'));
    root.appendChild(hint);
}

function renderChord(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'CHORD 和音'));
    const key = store.song.key;
    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', 'DEGREE'));
    for (let d = 0; d <= 6; d++) {
        const deg = d;
        const b = el('button', 'ed-btn' + (Math.round(node.params.degree) === deg ? ' on' : ''), `${deg} · ${NOTE_NAMES[degreeToMidi(key.root, key.scale, deg, 0) % 12]}`);
        b.addEventListener('click', () => {
            store.change(song => { song.nodes.find(x => x.id === node.id).params.degree = deg; });
            audio.preview(node.id, degreeToMidi(key.root, key.scale, deg, 0));
        });
        row.appendChild(b);
    }
    root.appendChild(row);
    paramButtons(root, node, 'rhythm', ['WHOLE', 'HALF', 'OFFBEAT', 'STAB']);
    const hint = el('div', 'ed-row');
    hint.appendChild(el('span', 'ed-hint', 'CHORD holds a four-note chord on the rhythm you pick. Wire its note socket into a pad, pulse or synth.'));
    root.appendChild(hint);
}

// ------------------------------------------------------------------ generic panels

function renderModePanel(root, node, pat, type) {
    const row = el('div', 'ed-row');
    row.appendChild(el('span', 'ed-label', 'TYPE'));
    const def = BLOCKS[type].params.mode;
    for (const mode of def.choices) {
        const b = el('button', 'ed-btn' + (node.params.mode === mode ? ' on' : ''), String(mode).toUpperCase());
        b.addEventListener('click', () => {
            store.change(song => {
                const n = song.nodes.find(x => x.id === node.id);
                n.params.mode = mode;
                for (const [k, v] of Object.entries(modeStartKnobs(type, mode))) n.params[k] = v;
            });
            store.emit('toast', `${BLOCKS[type].title}: ${mode}`);
            if ((type === 'bass' || type === 'noise') && !audio.isRunning) audio.preview(node.id, type === 'bass' ? 36 : 60, 0.85);
        });
        row.appendChild(b);
    }
    root.appendChild(row);
}

function renderInfo(root, node, pat) {
    const def = BLOCKS[node.type];
    const cat = def.category;
    root.appendChild(editToolbar(node, pat, `${def.title} ${def.kanji}`));

    if (['bass', 'noise'].includes(node.type)) renderModePanel(root, node, pat, node.type);

    const row = el('div', 'ed-row');
    const stamp = el('span', 'ed-cat', { generator: 'GENERATOR · audio', notes: 'NOTES · amber', modulator: 'MODULATOR · violet', effect: 'EFFECT · audio', mixer: 'MIXER · output' }[cat] || cat);
    row.appendChild(stamp);
    row.appendChild(el('span', 'ed-desc', def.desc));
    root.appendChild(row);

    if (cat === 'modulator') {
        const hint = el('div', 'ed-row');
        hint.appendChild(el('span', 'ed-hint', 'Drag from the violet diamond output on this block to any knob’s diamond socket to modulate it.'));
        root.appendChild(hint);
    } else if (cat === 'effect') {
        const hint = el('div', 'ed-row');
        hint.appendChild(el('span', 'ed-hint', 'Cable audio into its square input and out of its square output. One cable per input socket.'));
        root.appendChild(hint);
        if (node.type === 'filter') paramButtons(root, node, 'mode', ['LP', 'HP', 'BP']);
    } else if (node.type === 'out') {
        const hint = el('div', 'ed-row');
        hint.appendChild(el('span', 'ed-hint', 'The mixer is always present. 承認 approves a channel, 否定 silences it. Every generator is cabled to a channel 1–8.'));
        root.appendChild(hint);
    } else if (['pulse', 'wave', 'synth', 'pad', 'wind', 'flute', 'kazoo', 'harmonica', 'break'].includes(node.type)) {
        const hint = el('div', 'ed-row');
        const extra = {
            pulse: 'Wire a note block (amber) into its round note input. Play a key or click the screen to audition.',
            wave: 'Wire a note block into it. Draw its wavetable by selecting it here in the dock.',
            synth: 'Two detuned oscillators through a resonant low-pass. The cutoff opens with each note by OPENS.',
            pad: 'Slow four-oscillator pads. WARM, CHOIR or GLASS. Attacks and releases overlap naturally.',
            wind: 'Blows on its own. Cable its green audio output into FLUTE, KAZOO or HARMONICA to give them breath.',
            flute: 'A blown instrument: cable WIND into its square input. It sings the notes arriving upstream, or its own in-key motif.',
            kazoo: 'Blown instrument: cable any audio into it. The paper skin adds a buzzing hum.',
            harmonica: 'Blown instrument: cable audio into it. Two detuned reeds through a wah cup.',
            break: 'The jungle break machine. Its 16 slices are edited in this dock when BREAK is selected.'
        }[node.type];
        if (node.type === 'synth') paramButtons(root, node, 'voice', ['MONO', 'POLY']);
        if (node.type === 'pad') paramButtons(root, node, 'mode', ['WARM', 'CHOIR', 'GLASS']);
        hint.appendChild(el('span', 'ed-hint', extra));
        root.appendChild(hint);
    } else if (cat === 'notes') {
        const hint = el('div', 'ed-row');
        hint.appendChild(el('span', 'ed-hint', 'Wire its round amber note output into a generator’s round note input.'));
        root.appendChild(hint);
    }
}

// ------------------------------------------------------------------ dispatch

export function renderEditor(root, node) {
    root.innerHTML = '';
    rollCanvas = null; rollState = null;
    const pat = currentPat();
    switch (node.type) {
        case 'steps': return renderSteps(root, node, pat);
        case 'pianoroll': return renderPianoRoll(root, node, pat);
        case 'wave': return renderWave(root, node, pat);
        case 'break': return renderBreak(root, node, pat);
        case 'arp': return renderArp(root, node, pat);
        case 'keys': return renderKeys(root, node, pat);
        case 'chord': return renderChord(root, node, pat);
        default: return renderInfo(root, node, pat);
    }
}

// Called by timeline on every transport step.
let lastStepMark = -1;
export function onEditorStep(ev) {
    const s16 = ((ev.step % 16) + 16) % 16;
    if (s16 !== lastStepMark) {
        lastStepMark = s16;
        document.querySelectorAll('#dock-panel .step-pad.current, #dock-panel .break-pad.current').forEach(e => e.classList.remove('current'));
        const pad = document.querySelector(`#dock-panel .step-pad[data-step="${s16}"], #dock-panel .break-pad[data-step="${s16}"]`);
        if (pad) pad.classList.add('current');
    }
    if (!rollState || !rollCanvas) return;
    rollState.playStep = ev.step;
    rollState.sectionStep = ev.step;
    rollState.stepInSec = s16;
    drawRoll();
}

export function onEditorStop() {
    lastStepMark = -1;
    document.querySelectorAll('#dock-panel .step-pad.current, #dock-panel .break-pad.current').forEach(e => e.classList.remove('current'));
    if (!rollState) return;
    rollState.playStep = -1;
    drawRoll();
}

export function resetEditors() {
    rollCanvas = null; rollState = null;
}

// re-render dock (set by timeline.js)
let refreshHandler = null;
export function setDockRefresh(fn) { refreshHandler = fn; }
function refreshDock() { if (refreshHandler) refreshHandler(); }

export function rollDebug() {
    return rollState ? { len16: rollState.len16, cellW: rollState.cellW, rowH: rollState.rowH, base: rollState.base } : null;
}
