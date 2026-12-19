// js/editors.js - Pattern editors and block info panels shown in the dock.

import { store } from './store.js';
import {
    BLOCKS, SCALES, SCALE_LABELS, NOTE_NAMES, midiName, inScale, degreeToMidi, clamp, clone,
    defaultWaveTable, modeStartKnobs, MAX_ROLL_BARS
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
    rollLastLen: 1,
    rollNodeId: null,
    rollScroll: null,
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

// The piano roll is an endless sheet: 128 pitches (MIDI 0–127) scroll up/down
// and as many bars as you like scroll to the right. Drawing past the loop end
// grows the pattern automatically; scrolling near the right edge extends the
// sheet so you never hit a wall.
const ROLL_ROW_H = 8;
const ROLL_CELL_W = 22;
const ROLL_GUTTER = 38;
const ROLL_RULER_H = 14;
const ROLL_PITCHES = 128;
const ROLL_CONTENT_H = ROLL_RULER_H + ROLL_PITCHES * ROLL_ROW_H;
const ROLL_MONO = '"Cascadia Mono", Consolas, "Lucida Console", monospace';

let rollCanvas = null;
let rollState = null;
let rollRO = null;

function rollContentWidth(renderBars) {
    return ROLL_GUTTER + renderBars * 16 * ROLL_CELL_W;
}

function drawRoll() {
    if (!rollCanvas || !rollState) return;
    const st = rollState;
    const { node, pat, draft, scroller } = st;
    const c = rollCanvas;
    const viewW = Math.max(80, scroller.clientWidth);
    const viewH = Math.max(40, scroller.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.round(viewW * dpr), ch = Math.round(viewH * dpr);
    if (c.width !== cw || c.height !== ch) {
        c.width = cw; c.height = ch;
        c.style.width = viewW + 'px'; c.style.height = viewH + 'px';
    }
    c.dataset.w = String(rollContentWidth(st.renderBars));
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    const data = patternOf(node, pat) || node.data || { bars: 1, notes: [] };
    const loopBars = Math.max(1, Math.min(MAX_ROLL_BARS, data.bars || 1));
    const len16 = loopBars * 16;
    const key = store.song.key;
    const isKey = (m) => inScale(m, key);

    const sl = scroller.scrollLeft;
    const stp = scroller.scrollTop;
    st.scrollLeft = sl; st.scrollTop = stp;
    st.len16 = len16; st.loopBars = loopBars;
    st.cellW = ROLL_CELL_W; st.rowH = ROLL_ROW_H;
    st.gutter = ROLL_GUTTER; st.rulerH = ROLL_RULER_H;
    st.contentX = sl; st.contentY = stp;

    const xOfStep = (s) => ROLL_GUTTER + s * ROLL_CELL_W - sl;
    const yOfMidi = (m) => ROLL_RULER_H + (ROLL_PITCHES - 1 - m) * ROLL_ROW_H - stp;

    const firstBar = Math.max(0, Math.floor((sl - ROLL_GUTTER) / (16 * ROLL_CELL_W)));
    const lastBar = Math.min(st.renderBars - 1, Math.floor((sl + viewW - ROLL_GUTTER) / (16 * ROLL_CELL_W)) + 1);
    const firstStep = firstBar * 16;
    const lastStep = Math.min(st.renderBars * 16, (lastBar + 1) * 16);

    // spacer gives the scroller its full scroll range (the canvas stays pinned)
    st.spacer.style.width = rollContentWidth(st.renderBars) + 'px';
    st.spacer.style.height = Math.max(0, ROLL_CONTENT_H - viewH) + 'px';

    // ---------- content (clipped to the right of the pitch gutter, below the ruler)
    ctx.save();
    ctx.beginPath();
    ctx.rect(ROLL_GUTTER, ROLL_RULER_H, Math.max(0, viewW - ROLL_GUTTER), Math.max(0, viewH - ROLL_RULER_H));
    ctx.clip();

    for (let m = 0; m < ROLL_PITCHES; m++) {
        const y = yOfMidi(m);
        if (y + ROLL_ROW_H < ROLL_RULER_H || y > viewH) continue;
        const pc = m % 12;
        const black = [1, 3, 6, 8, 10].includes(pc);
        const inK = isKey(m);
        let bg = black ? '#0a0504' : '#130806';
        if (!inK) bg = black ? '#050202' : '#0a0403';
        ctx.fillStyle = bg;
        ctx.fillRect(ROLL_GUTTER, y, viewW - ROLL_GUTTER, ROLL_ROW_H);
        ctx.fillStyle = 'rgba(255,60,30,0.10)';
        ctx.fillRect(ROLL_GUTTER, y + ROLL_ROW_H - 1, viewW - ROLL_GUTTER, 1);
        if (pc === 0) {
            ctx.fillStyle = 'rgba(255,154,26,0.30)';
            ctx.fillRect(ROLL_GUTTER, y + ROLL_ROW_H - 1, viewW - ROLL_GUTTER, 1);
        }
    }

    // area past the loop end is dimmed: drawing there grows the loop
    const loopEndX = xOfStep(len16);
    if (loopEndX < viewW) {
        const x0 = Math.max(ROLL_GUTTER, loopEndX);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.fillRect(x0, ROLL_RULER_H, viewW - x0, viewH - ROLL_RULER_H);
        ctx.fillStyle = 'rgba(255,38,18,0.055)';
        for (let x = Math.max(x0, ROLL_GUTTER); x < viewW; x += 6) ctx.fillRect(x, ROLL_RULER_H, 2, viewH - ROLL_RULER_H);
    }

    // vertical step grid
    for (let s = firstStep; s <= lastStep; s++) {
        const x = Math.round(xOfStep(s)) + 0.5;
        if (x < ROLL_GUTTER || x > viewW) continue;
        ctx.fillStyle = s % 16 === 0 ? 'rgba(255,154,26,0.48)' : s % 4 === 0 ? 'rgba(255,154,26,0.20)' : 'rgba(255,154,26,0.07)';
        ctx.fillRect(x, ROLL_RULER_H, 1, viewH - ROLL_RULER_H);
    }
    // loop-end marker
    if (loopEndX > ROLL_GUTTER && loopEndX < viewW) {
        ctx.fillStyle = 'rgba(255,154,26,0.85)';
        for (let y = ROLL_RULER_H; y < viewH; y += 6) ctx.fillRect(Math.round(loopEndX) - 1, y, 2, 3);
    }

    // notes
    const notes = data.notes || [];
    for (const n of notes) {
        const [start, len, midi, vel] = n;
        if (midi < 0 || midi >= ROLL_PITCHES) continue;
        if (start + len < firstStep || start > lastStep) continue;
        const x = xOfStep(start) + 1;
        const y = yOfMidi(midi) + 1;
        if (y + ROLL_ROW_H < ROLL_RULER_H || y > viewH) continue;
        const nw = Math.max(ROLL_CELL_W - 2, len * ROLL_CELL_W - 2);
        const nh = ROLL_ROW_H - 2;
        if (x + nw < ROLL_GUTTER || x > viewW) continue;
        const v = vel ?? 0.8;
        const inK = isKey(midi);
        ctx.fillStyle = inK ? `rgba(255,154,26,${0.55 + v * 0.45})` : `rgba(255,120,40,${0.5 + v * 0.4})`;
        ctx.fillRect(x + 0.5, y + 0.5, nw, nh);
        ctx.fillStyle = 'rgba(255,243,234,0.9)';
        ctx.fillRect(x + 0.5, y + 0.5, 2, nh);
        if (start >= len16) {
            ctx.fillStyle = 'rgba(255,38,18,0.6)';
            ctx.fillRect(x + 0.5, y + 0.5, nw, 1);
        }
    }
    // draft note while dragging
    if (draft && draft.active) {
        const x = xOfStep(Math.min(draft.startStep, draft.curStep)) + 1;
        const lenSteps = Math.abs(draft.curStep - draft.startStep) + 1;
        const y = yOfMidi(draft.midi) + 1;
        const nw = Math.max(ROLL_CELL_W - 2, lenSteps * ROLL_CELL_W - 2);
        ctx.fillStyle = 'rgba(255,243,234,0.82)';
        ctx.fillRect(x + 0.5, y + 0.5, nw, ROLL_ROW_H - 2);
        ctx.fillStyle = '#ff9a1a';
        ctx.fillRect(x + 0.5, y + 0.5, 2, ROLL_ROW_H - 2);
    }
    // playhead
    const posInPat = st.playStep >= 0 ? ((st.sectionStep % len16) + len16) % len16 : -1;
    if (posInPat >= 0) {
        const x = Math.round(xOfStep(posInPat)) + 0.5;
        if (x >= ROLL_GUTTER && x <= viewW) {
            ctx.fillStyle = 'rgba(255,243,234,0.16)';
            ctx.fillRect(x, ROLL_RULER_H, 12, viewH - ROLL_RULER_H);
            ctx.fillStyle = 'rgba(255,243,234,0.95)';
            ctx.fillRect(x, ROLL_RULER_H, 2, viewH - ROLL_RULER_H);
        }
    }
    ctx.restore();

    // ---------- pitch gutter (pinned left)
    ctx.fillStyle = '#0b0403';
    ctx.fillRect(0, ROLL_RULER_H, ROLL_GUTTER, viewH - ROLL_RULER_H);
    ctx.fillStyle = 'rgba(255,154,26,0.55)';
    ctx.fillRect(ROLL_GUTTER - 1, ROLL_RULER_H, 1, viewH - ROLL_RULER_H);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (let m = 0; m < ROLL_PITCHES; m++) {
        const y = yOfMidi(m);
        if (y + ROLL_ROW_H < ROLL_RULER_H || y > viewH) continue;
        const pc = m % 12;
        const inK = isKey(m);
        ctx.fillStyle = pc === 0 ? '#fff3ea' : inK ? '#ff9a1a' : '#7a3c14';
        ctx.font = `${pc === 0 ? '700 ' : ''}7.5px ${ROLL_MONO}`;
        ctx.fillText(midiName(m), ROLL_GUTTER - 4, y + ROLL_ROW_H / 2 + 0.5);
        ctx.fillStyle = 'rgba(255,154,26,0.14)';
        ctx.fillRect(ROLL_GUTTER - 3, y + ROLL_ROW_H - 1, 2, 1);
    }

    // ---------- bar ruler (pinned top)
    ctx.fillStyle = '#160503';
    ctx.fillRect(0, 0, viewW, ROLL_RULER_H);
    ctx.fillStyle = 'rgba(255,38,18,0.65)';
    ctx.fillRect(0, ROLL_RULER_H - 1, viewW, 1);
    ctx.font = '700 8px "Bahnschrift", "DIN Condensed", "Arial Narrow", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (let b = firstBar; b <= lastBar; b++) {
        const x = xOfStep(b * 16);
        if (x + 200 < ROLL_GUTTER) continue;
        if (x < ROLL_GUTTER - 20) continue;
        const beyond = b >= loopBars;
        const isNow = posInPat >= 0 && Math.floor(posInPat / 16) === b;
        ctx.fillStyle = isNow ? '#fff3ea' : beyond ? '#ff5a3f' : '#ff9a1a';
        ctx.fillRect(Math.round(x) + 0.5, ROLL_RULER_H - 5, 1, 4);
        ctx.fillStyle = isNow ? '#fff3ea' : beyond ? 'rgba(255,90,63,0.8)' : '#ffb45c';
        ctx.fillText(`${isNow ? '▸ ' : ''}BAR ${b + 1}`, Math.round(x) + 4, 6);
    }
    if (loopEndX > ROLL_GUTTER && loopEndX + 100 < viewW) {
        ctx.fillStyle = '#ff9a1a';
        ctx.fillText(`◆ LOOP END ${loopBars}b`, Math.round(loopEndX) + 5, 6);
    }
    // ruler corner
    ctx.fillStyle = '#120403';
    ctx.fillRect(0, 0, ROLL_GUTTER, ROLL_RULER_H);
    ctx.fillStyle = 'rgba(255,154,26,0.55)';
    ctx.fillRect(ROLL_GUTTER - 1, 0, 1, ROLL_RULER_H);
    ctx.fillStyle = '#ff5a3f';
    ctx.font = '700 7px "Bahnschrift", "DIN Condensed", "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('NOTE', ROLL_GUTTER / 2, ROLL_RULER_H / 2 + 0.5);
}

function renderPianoRoll(root, node, pat) {
    root.appendChild(editToolbar(node, pat, 'PIANO ROLL 譜面'));
    const data = patternOf(node, pat) || node.data || { bars: 1, notes: [] };
    const bars = Math.max(1, Math.min(MAX_ROLL_BARS, data.bars || 1));

    // controls
    const barRow = el('div', 'ed-row ed-roll-row');
    barRow.appendChild(el('span', 'ed-label', 'LOOP'));
    const bMinus = el('button', 'ed-btn', '−');
    bMinus.title = 'One bar shorter (notes past the new end are trimmed)';
    bMinus.addEventListener('click', () => {
        if (bars <= 1) { store.emit('toast', 'One bar is the shortest loop.'); return; }
        editPattern(node.id, pat, d => {
            d.bars = Math.max(1, (d.bars || 1) - 1);
            const lim = d.bars * 16;
            d.notes = (d.notes || []).filter(n => n[0] < lim).map(n => [n[0], Math.min(n[1], lim - n[0]), n[2], n[3]]);
        });
        store.emit('toast', `Loop shortened to ${bars - 1} bar${bars - 1 > 1 ? 's' : ''}`);
    });
    const bPlus = el('button', 'ed-btn', '+');
    bPlus.title = 'One bar longer (drawing past the loop end grows it automatically)';
    bPlus.addEventListener('click', () => {
        if (bars >= MAX_ROLL_BARS) { store.emit('toast', `${MAX_ROLL_BARS} bars is the longest loop.`); return; }
        editPattern(node.id, pat, d => { d.bars = Math.min(MAX_ROLL_BARS, (d.bars || 1) + 1); });
    });
    barRow.appendChild(bMinus);
    barRow.appendChild(el('span', 'ed-note-read', `${bars} BAR${bars > 1 ? 'S' : ''}`));
    barRow.appendChild(bPlus);

    const startBtn = el('button', 'ed-btn', '⤒ BAR 1');
    startBtn.title = 'Scroll back to bar 1';
    startBtn.addEventListener('click', () => { const sc = rollState?.scroller; if (sc) sc.scrollLeft = 0; });
    barRow.appendChild(startBtn);
    const centerBtn = el('button', 'ed-btn', '⌖ C4');
    centerBtn.title = 'Scroll the pitch view to middle C (C4)';
    centerBtn.addEventListener('click', () => {
        const sc = rollState?.scroller;
        if (!sc) return;
        sc.scrollTop = Math.max(0, ROLL_RULER_H + (ROLL_PITCHES - 1 - 60) * ROLL_ROW_H - sc.clientHeight / 2);
    });
    barRow.appendChild(centerBtn);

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
    root.appendChild(barRow);

    // endless sheet: scroller + pinned canvas + spacer
    const wrap = el('div', 'roll-wrap');
    const scroller = el('div', 'roll-scroller');
    scroller.tabIndex = 0;
    scroller.title = 'Endless piano roll: wheel = up/down pitches · Shift+wheel = sideways bars · drag the bar ruler = sideways · click/drag to write notes · click or right-drag a note to erase';
    const c = document.createElement('canvas');
    c.className = 'roll-canvas';
    c.dataset.endless = '1';
    const spacer = el('div', 'roll-spacer');
    scroller.append(c, spacer);
    wrap.appendChild(scroller);
    root.appendChild(wrap);

    rollCanvas = c;
    const sameNode = ui.rollNodeId === node.id && ui.rollScroll;
    // Desired scroll position is kept out of `state` until the spacer has been
    // sized by the first paint: drawRoll() syncs state.scrollLeft/Top from the
    // live scroller, which is still at 0 until we restore it below.
    const startTop = Math.max(0, ROLL_RULER_H + (ROLL_PITCHES - 1 - 72) * ROLL_ROW_H);
    const want = sameNode
        ? {
            left: Math.max(0, ui.rollScroll.left || 0),
            top: Math.max(0, ui.rollScroll.top || 0),
            renderBars: Math.max(Math.max(48, bars + 16), Math.min(MAX_ROLL_BARS, ui.rollScroll.renderBars || 0))
        }
        : { left: 0, top: startTop, renderBars: Math.max(48, bars + 16) };
    want.renderBars = Math.min(MAX_ROLL_BARS, want.renderBars);
    const state = {
        node, pat, scroller, spacer, draft: null, playStep: -1, sectionStep: 0,
        len16: bars * 16, loopBars: bars, renderBars: want.renderBars,
        cellW: ROLL_CELL_W, rowH: ROLL_ROW_H, base: 0,
        dragging: false, erase: false, snapshot: false, pan: null,
        scrollLeft: want.left, scrollTop: want.top
    };
    rollState = state;
    ui.rollNodeId = node.id;

    const saveScroll = () => {
        ui.rollScroll = { left: scroller.scrollLeft, top: scroller.scrollTop, renderBars: state.renderBars };
    };

    const cellFromEvent = (e) => {
        const rect = c.getBoundingClientRect();
        const vx = e.clientX - rect.left, vy = e.clientY - rect.top;
        const cx = vx + scroller.scrollLeft, cy = vy + scroller.scrollTop;
        const inRuler = vy < ROLL_RULER_H;
        const inGutter = vx < ROLL_GUTTER;
        const step = Math.floor((cx - ROLL_GUTTER) / ROLL_CELL_W);
        const row = Math.floor((cy - ROLL_RULER_H) / ROLL_ROW_H);
        const midi = ROLL_PITCHES - 1 - row;
        return { vx, vy, cx, cy, inRuler, inGutter, step, midi };
    };
    const stepAt = (e) => {
        const h = cellFromEvent(e);
        return {
            ...h,
            step: clamp(Math.floor((h.cx - ROLL_GUTTER) / ROLL_CELL_W), 0, MAX_ROLL_BARS * 16 - 1)
        };
    };

    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const hit = cellFromEvent(e);
        if (hit.inRuler) {
            try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            state.pan = { x: e.clientX, sl: scroller.scrollLeft };
            c.style.cursor = 'grabbing';
            return;
        }
        if (hit.inGutter) return;
        if (hit.midi < 0 || hit.midi >= ROLL_PITCHES) return;
        try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        const step = clamp(hit.step, 0, MAX_ROLL_BARS * 16 - 1);
        const d = patternOf(node, pat) || node.data || { notes: [] };
        const hitIdx = (d.notes || []).findIndex(n => hit.midi === n[2] && step >= n[0] && step < n[0] + n[1]);
        if (e.button === 2 || hitIdx >= 0) {
            if (hitIdx >= 0) {
                editPattern(node.id, pat, dd => { dd.notes.splice(hitIdx, 1); });
                store.emit('toast', 'Note erased');
            } else {
                // right-drag eraser (begins an undo step on the first erased note)
                state.dragging = true; state.erase = true; state.snapshot = false;
            }
            return;
        }
        if (e.button !== 0) return;
        audio.preview(node.id, hit.midi, 0.8);
        // start a new note gesture
        store.begin(); state.snapshot = true;
        state.dragging = true; state.erase = false;
        state.draft = { active: true, midi: hit.midi, startStep: step, curStep: step };
        drawRoll();
    });

    c.addEventListener('pointermove', (e) => {
        if (state.pan) {
            scroller.scrollLeft = state.pan.sl - (e.clientX - state.pan.x);
            return;
        }
        if (!state.dragging) {
            const hit = cellFromEvent(e);
            c.style.cursor = hit.inRuler ? 'ew-resize' : hit.inGutter ? 'default' : 'crosshair';
            return;
        }
        const rect = c.getBoundingClientRect();
        if (state.erase) {
            if (!(e.buttons & 3)) return;
            const h2 = cellFromEvent(e);
            if (h2.inRuler || h2.inGutter || h2.midi < 0 || h2.midi >= ROLL_PITCHES) return;
            const step = clamp(h2.step, 0, MAX_ROLL_BARS * 16 - 1);
            const live = store.song.nodes.find(n => n.id === node.id);
            const d = patternOf(live, pat) || live.data || { notes: [] };
            const before = (d.notes || []).length;
            const next = (d.notes || []).filter(n => !(n[2] === h2.midi && step >= n[0] && step < n[0] + n[1]));
            if (next.length !== before) {
                if (!state.snapshot) { store.begin(); state.snapshot = true; }
                d.notes = next;
                drawRoll();
            }
            return;
        }
        if (state.draft) {
            // edge auto-scroll sideways while drawing
            if (e.clientX > rect.right - 24) scroller.scrollLeft += 18;
            else if (e.clientX < rect.left + ROLL_GUTTER + 20 && scroller.scrollLeft > 0) scroller.scrollLeft = Math.max(0, scroller.scrollLeft - 18);
            const h2 = stepAt(e);
            state.draft.curStep = Math.max(state.draft.startStep, h2.step);
            // extend the visible sheet if the draft reaches near the right edge
            if (state.draft.curStep + 32 > state.renderBars * 16 && state.renderBars < MAX_ROLL_BARS) {
                state.renderBars = Math.min(MAX_ROLL_BARS, Math.max(state.renderBars + 32, Math.ceil((state.draft.curStep + 1) / 16) + 16));
                saveScroll();
            }
            drawRoll();
        }
    });

    const finish = () => {
        if (state.pan) {
            state.pan = null;
            c.style.cursor = 'ew-resize';
            return;
        }
        if (!state.dragging) return;
        state.dragging = false;
        if (state.erase) {
            state.erase = false;
            if (state.snapshot) {
                store.end();
                store.emit('toast', 'Notes erased');
            }
            return;
        }
        const dr = state.draft;
        state.draft = null;
        if (!dr) {
            if (state.snapshot) store.end();
            return;
        }
        const startStep = Math.min(dr.startStep, dr.curStep);
        const len = Math.abs(dr.curStep - dr.startStep) + 1;
        const endStep = startStep + len;
        ui.rollLastLen = len;
        let lockMsg = '';
        let grewTo = 0;
        store.mutate(song => {
            const live = song.nodes.find(n => n.id === node.id);
            const d = ownPattern(live, pat);
            d.notes = d.notes || [];
            const oldBars = d.bars || 1;
            const needBars = Math.min(MAX_ROLL_BARS, Math.max(oldBars, Math.ceil(endStep / 16)));
            if (needBars > oldBars) { d.bars = needBars; grewTo = needBars; }
            d.notes.push([startStep, len, dr.midi, 0.8]);
            if (live.params.lockKey && !inScale(dr.midi, song.key)) {
                live.params.lockKey = 0;
                lockMsg = `${midiName(dr.midi)} is outside ${NOTE_NAMES[song.key.root]} ${(SCALE_LABELS[song.key.scale] || song.key.scale).toUpperCase()} — Lock to key turned off`;
            }
        });
        store.end();
        if (lockMsg) store.emit('toast', lockMsg);
        else if (grewTo) store.emit('toast', `Note ${midiName(dr.midi)} · ${len} step${len > 1 ? 's' : ''} — loop grew to ${grewTo} bars`);
        else store.emit('toast', `Note ${midiName(dr.midi)} · ${len} step${len > 1 ? 's' : ''} written to pattern ${pat}`);
    };
    c.addEventListener('pointerup', finish);
    c.addEventListener('pointercancel', finish);

    c.addEventListener('dblclick', (e) => {
        const hit = cellFromEvent(e);
        if (hit.inRuler) scroller.scrollLeft = 0;
    });

    // scroll: keep the sheet extending to the right forever
    scroller.addEventListener('scroll', () => {
        if (rollState !== state) return;
        state.scrollLeft = scroller.scrollLeft;
        state.scrollTop = scroller.scrollTop;
        const nearRight = scroller.scrollLeft + scroller.clientWidth > rollContentWidth(state.renderBars) - 12 * 16 * ROLL_CELL_W;
        if (nearRight && state.renderBars < MAX_ROLL_BARS) {
            state.renderBars = Math.min(MAX_ROLL_BARS, state.renderBars + 32);
        }
        saveScroll();
        drawRoll();
    }, { passive: true });

    // Shift + wheel = sideways; plain wheel scrolls up/down pitches (native)
    scroller.addEventListener('wheel', (e) => {
        if (e.shiftKey) {
            e.preventDefault();
            scroller.scrollLeft += (e.deltaY || e.deltaX);
        }
    }, { passive: false });

    // keep the pinned canvas sized to the dock panel when it is resized
    if (rollRO) { rollRO.disconnect(); rollRO = null; }
    if (window.ResizeObserver) {
        rollRO = new ResizeObserver(() => {
            if (rollState !== state) return;
            drawRoll();
        });
        rollRO.observe(scroller);
    }

    // first paint sizes the spacer so the scroller can hold the restored range,
    // then jump the scroller there and repaint at the right spot
    drawRoll();
    scroller.scrollLeft = want.left;
    scroller.scrollTop = want.top;
    drawRoll();
    requestAnimationFrame(() => { if (rollState === state) drawRoll(); });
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
    if (rollRO) { rollRO.disconnect(); rollRO = null; }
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
    if (rollRO) { rollRO.disconnect(); rollRO = null; }
    rollCanvas = null; rollState = null;
}

// re-render dock (set by timeline.js)
let refreshHandler = null;
export function setDockRefresh(fn) { refreshHandler = fn; }
function refreshDock() { if (refreshHandler) refreshHandler(); }

export function rollDebug() {
    return rollState ? {
        len16: rollState.len16, loopBars: rollState.loopBars, renderBars: rollState.renderBars,
        cellW: rollState.cellW, rowH: rollState.rowH, scrollLeft: rollState.scrollLeft, scrollTop: rollState.scrollTop,
        endless: true
    } : null;
}
