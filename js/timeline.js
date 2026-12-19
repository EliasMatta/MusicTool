// js/timeline.js - Bottom dock: readable song map (timeline), parts grid and block editors.

import { store } from './store.js';
import { BLOCKS, clamp, clone, defaultData } from './blocks.js';
import {
    partsGrid, newSection, dropAltPattern, patternOf, noteEventsAt, autoNotes, noteSourceWires, upstreamNoteSources
} from './arrange.js';
import { renderEditor, onEditorStep, onEditorStop, setDockRefresh, resetEditors } from './editors.js';
import { audio } from './audio.js';

const SWEEPS = [
    ['none', 'NONE'],
    ['lp-in', 'FILTER IN'],
    ['lp-out', 'FILTER OUT'],
    ['fade-in', 'FADE IN'],
    ['fade-out', 'FADE OUT']
];
const SWEEP_LABEL = Object.fromEntries(SWEEPS);
const SWEEP_ICON = { 'lp-in': '▲', 'lp-out': '▼', 'fade-in': '▲', 'fade-out': '▼' };

let stripEl = null;
let panelEl = null;
let lastEv = null;        // last transport step ({sectionIdx, step, ...}) while playing
let recOn = false;
let guideOpen = false;

function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
}

function currentSection() {
    const song = store.song;
    if (song.at >= song.sections.length) song.at = Math.max(0, song.sections.length - 1);
    return song.sections[song.at];
}

function fmtDuration(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function totalBars(song) {
    return song.sections.reduce((a, s) => a + (s.bars || 0), 0);
}

export function initTimeline() {
    const dock = document.getElementById('dock');
    dock.innerHTML = '';
    // drag handle between the canvas and the dock: resizes timeline + editor
    const grip = el('div', 'dock-resize');
    grip.id = 'dock-resize';
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'horizontal');
    grip.setAttribute('aria-label', 'Resize timeline and editor');
    grip.title = 'Drag up/down to resize the timeline & editor · double-click to reset';
    grip.appendChild(el('span', 'dock-resize-grip', '⇕ DRAG TO RESIZE TIMELINE ⇕'));
    dock.appendChild(grip);
    stripEl = el('div', 'timeline-strip');
    stripEl.id = 'timeline-strip';
    panelEl = el('div', 'dock-panel');
    panelEl.id = 'dock-panel';
    dock.appendChild(stripEl);
    dock.appendChild(panelEl);

    setDockRefresh(renderDock);

    store.on('patch', () => renderDock());
    store.on('select', () => renderDock());
    store.on('rec', (info) => {
        recOn = !!(info && info.recording);
        updateReadout();
    });
    store.on('step', (ev) => {
        lastEv = ev;
        onEditorStep(ev);
        paintPlayhead();
    });
    store.on('transport', (info) => {
        if (info && info.playing) {
            lastEv = null;
        } else {
            lastEv = null;
            onEditorStop();
        }
        paintPlayhead();
    });

    // close the guide when clicking outside the strip or pressing Escape
    document.addEventListener('pointerdown', (e) => {
        if (guideOpen && stripEl && !stripEl.contains(e.target)) {
            guideOpen = false;
            renderStrip();
        }
    });
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && guideOpen) {
            guideOpen = false;
            renderStrip();
        }
    });

    renderDock();
}

export function renderDock() {
    if (!stripEl || !panelEl) return;
    renderStrip();
    renderPanel();
}

// ------------------------------------------------------------------ timeline strip

function renderStrip() {
    stripEl.innerHTML = '';
    const song = store.song;
    const sec = currentSection();
    const bars = totalBars(song);
    const secs = song.sections;

    // ---------------- row 1: song map
    const row1 = el('div', 'tl-row tl-map-row');

    const title = el('div', 'tl-title-block');
    title.title = 'Song map: sections play left to right in SONG mode; LOOP repeats the selected section. Click a card to select a section and edit it below.';
    const tline = el('div', 'tl-title-line');
    tline.appendChild(el('span', 'tl-label', 'TIMELINE'));
    tline.appendChild(el('span', 'tl-kanji', '時間'));
    title.appendChild(tline);
    const durSec = song.sections.reduce((a, s) => a + (s.bars * 4 * 60) / clamp(song.bpm, 30, 320), 0);
    title.appendChild(el('div', 'tl-sub', `${bars} BARS · ${secs.length} SEC · ≈${fmtDuration(durSec)}`));
    row1.appendChild(title);

    const flow = el('div', 'tl-flow');
    flow.id = 'tl-flow';
    flow.setAttribute('role', 'list');
    flow.setAttribute('aria-label', 'Song sections');
    secs.forEach((s, i) => {
        if (i > 0) {
            const arrow = el('span', 'tl-arrow', '→');
            arrow.title = 'Next section — sections play left to right in Song mode';
            arrow.setAttribute('aria-hidden', 'true');
            flow.appendChild(arrow);
        }
        flow.appendChild(sectionCard(s, i, song, i === song.at));
    });
    row1.appendChild(flow);

    // loop / song mode
    const mode = el('button', 'tl-mode' + (song.playSong ? ' song' : ' loop'), song.playSong ? 'SONG ▶' : 'LOOP ↻');
    mode.id = 'tl-mode';
    mode.title = song.playSong
        ? 'SONG mode is ON: plays from the selected section to the end, then stops. Fills and sweeps play. Click for LOOP.'
        : 'LOOP mode is ON: repeats the selected section forever. Fills and sweeps are skipped. Click for SONG.';
    mode.addEventListener('click', () => {
        const next = !store.song.playSong;
        store.song.playSong = next; // navigation, not an edit: no undo step
        store.autosave();
        store.emit('patch', store.song);
        store.emit('toast', next ? 'SONG ▶ — plays selected section to the end; fills & sweeps on' : 'LOOP ↻ — repeats selected section; fills & sweeps skipped');
    });
    row1.appendChild(mode);

    // live readout
    const read = el('div', 'tl-readout');
    read.id = 'tl-readout';
    read.appendChild(el('span', 'tl-state', '■ STOPPED'));
    read.querySelector('.tl-state').id = 'tl-state';
    read.appendChild(el('span', 'tl-pos', ''));
    read.querySelector('.tl-pos').id = 'tl-pos';
    row1.appendChild(read);

    // add section
    const add = el('button', 'tl-btn tl-add-btn', '+ SECTION');
    add.id = 'tl-add';
    add.title = 'Append a new section after the last card (copies the selected section length & pattern)';
    add.addEventListener('click', () => addSection());
    row1.appendChild(add);

    stripEl.appendChild(row1);

    // ---------------- row 2: edit selected section + legend + help
    const row2 = el('div', 'tl-row tl-edit-row');

    const grp = el('div', 'tl-edit-group');
    grp.appendChild(el('span', 'tl-edit-title', `EDIT `)).appendChild(el('b', 'tl-edit-name', `${song.at + 1} ${sec.name}`));
    // bars
    const barsBox = el('div', 'tl-field');
    barsBox.appendChild(el('span', 'tl-flabel', 'BARS'));
    const bDn = el('button', 'tl-mini', '−');
    bDn.id = 'tl-bars-dn';
    bDn.title = 'One bar shorter (minimum 1)';
    bDn.addEventListener('click', () => setBars(sec.bars - 1));
    const bVal = el('b', 'tl-val', String(sec.bars));
    bVal.id = 'tl-bars-val';
    const bUp = el('button', 'tl-mini', '+');
    bUp.id = 'tl-bars-up';
    bUp.title = 'One bar longer (maximum 8)';
    bUp.addEventListener('click', () => setBars(sec.bars + 1));
    barsBox.append(bDn, bVal, bUp);
    grp.appendChild(barsBox);

    // pattern
    const patBox = el('div', 'tl-field');
    patBox.appendChild(el('span', 'tl-flabel', 'PATTERN'));
    for (const p of ['A', 'B', 'C', 'D']) {
        const pb = el('button', 'tl-mini pat' + (sec.pat === p ? ' on' : ''));
        pb.dataset.pat = p;
        pb.textContent = p;
        const owners = store.song.nodes.filter(n => n.alt && n.alt[p]);
        const ownTxt = owners.length
            ? ` Own ${p} copies: ${owners.map(n => BLOCKS[n.type]?.title || n.type).join(', ')}.`
            : ` No block has its own ${p} copy yet — blocks follow A until you edit them while a section uses ${p}.`;
        pb.title = p === 'A'
            ? 'Pattern A — the base pattern every block starts with.'
            : `Pattern ${p} — make this section play alternate pattern ${p}.${ownTxt}`;
        pb.addEventListener('click', () => {
            if (sec.pat === p) return;
            setSectionField('pat', p);
            store.emit('toast', `Section ${sec.name}: pattern ${p}${owners.length ? '' : ' (all blocks follow A until edited in ' + p + ')'}`);
        });
        patBox.appendChild(pb);
    }
    grp.appendChild(patBox);

    // fill
    const fillBtn = el('button', 'tl-toggle' + (sec.fill ? ' on' : ''), sec.fill ? '✦ FILL ON' : '✦ FILL OFF');
    fillBtn.id = 'tl-fill';
    fillBtn.title = 'Fill: extra drum/note fill in the last 4 sixteenths (final beat) of this section. Plays in SONG ▶ mode only.';
    fillBtn.addEventListener('click', () => {
        const next = !sec.fill;
        setSectionField('fill', next);
        store.emit('toast', next ? 'Fill ON — plays in the last beat of this section in SONG ▶ mode' : 'Fill OFF');
    });
    grp.appendChild(fillBtn);

    // sweep
    const sweepBox = el('div', 'tl-field');
    sweepBox.appendChild(el('span', 'tl-flabel', 'SWEEP'));
    const sweepSel = document.createElement('select');
    sweepSel.id = 'tl-sweep';
    sweepSel.className = 'tl-select';
    sweepSel.title = 'Sweep across this section: filter in/out (low-pass) or fade in/out. Applied in SONG ▶ mode only.';
    for (const [val, label] of SWEEPS) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = label;
        if (sec.sweep === val) o.selected = true;
        sweepSel.appendChild(o);
    }
    sweepSel.addEventListener('change', () => {
        setSectionField('sweep', sweepSel.value);
        if (sweepSel.value !== 'none') store.emit('toast', `Sweep ${SWEEP_LABEL[sweepSel.value]} — plays in SONG ▶ mode only`);
    });
    sweepBox.appendChild(sweepSel);
    grp.appendChild(sweepBox);
    row2.appendChild(grp);

    // grid view button at the end of the edit row
    const gridBtn = el('button', 'tl-btn tl-grid-btn' + (store.selectedNodeId === null ? ' on' : ''), '⊞ SONG GRID');
    gridBtn.id = 'tl-grid-btn';
    gridBtn.title = 'Show the song grid below: every part as a row, every section as a column. Click a cell to mute/unmute a part. (Esc also deselects a block.)';
    gridBtn.addEventListener('click', () => {
        if (store.selectedNodeId !== null) {
            store.selectNode(null);
            store.emit('toast', 'Song grid — click a cell to mute/unmute a part in that section');
        }
        const sc = document.getElementById('song-grid-scroll');
        if (sc) sc.scrollIntoView({ block: 'nearest' });
    });
    row2.appendChild(gridBtn);

    // help button at the end of the edit row
    const help = el('button', 'tl-btn tl-help-btn' + (guideOpen ? ' on' : ''), guideOpen ? '× CLOSE GUIDE' : '? HOW TO READ');
    help.id = 'tl-help-btn';
    help.setAttribute('aria-expanded', guideOpen ? 'true' : 'false');
    help.title = 'Open a plain-language guide explaining every part of the timeline';
    help.addEventListener('click', () => {
        guideOpen = !guideOpen;
        renderStrip();
    });
    row2.appendChild(help);
    stripEl.appendChild(row2);

    // ---------------- row 3: always-visible legend (plain language)
    const legend = el('div', 'tl-legend tl-legend-row');
    legend.id = 'tl-legend';
    legend.title = 'Quick key — click ? HOW TO READ for the full guide.';
    legend.appendChild(el('span', 'tl-legend-label', 'KEY'));
    const lg = (parts) => {
        const s = el('span', 'lg');
        for (const [txt, cls] of parts) {
            if (txt === 'CELL') {
                const c = el('i', 'lg-cell'); c.setAttribute('aria-hidden', 'true'); s.appendChild(c);
            } else if (cls) s.appendChild(el('b', cls, txt));
            else s.appendChild(document.createTextNode(txt));
        }
        return s;
    };
    legend.appendChild(lg([['CARD', 'white'], [' = section, plays left → right']]));
    legend.appendChild(lg([['▮', 'cellchip'], [' = 1 bar']]));
    legend.appendChild(lg([['PAT B', 'amber'], [' = alt pattern']]));
    legend.appendChild(lg([['✦ FILL', 'amber'], [' = last-beat fill']]));
    legend.appendChild(lg([['SWEEP', 'amber'], [' = fade / filter']]));
    legend.appendChild(lg([['OFF n', 'red'], [' = muted parts']]));
    legend.appendChild(lg([['▸ / ▶', 'white'], [' = playhead · LOOP ↻ / SONG ▶']]));
    stripEl.appendChild(legend);

    if (guideOpen) stripEl.appendChild(guidePanel());

    paintPlayhead();
}

function sectionCard(s, i, song, active) {
    const card = el('div', 'tl-sec'
        + (active ? ' active' : '')
        + (s.pat !== 'A' ? ' alt' : '')
        + (s.fill ? ' fill' : '')
        + (s.sweep && s.sweep !== 'none' ? ' sweep' : ''));
    card.dataset.idx = String(i);
    card.setAttribute('role', 'listitem');
    card.tabIndex = 0;
    const offNames = s.off.map(id => BLOCKS[song.nodes.find(n => n.id === id)?.type]?.title || id);
    const summary = `Section ${i + 1} ${s.name}: ${s.bars} bar${s.bars > 1 ? 's' : ''}, pattern ${s.pat}`
        + (s.fill ? ', fill on' : '')
        + (s.sweep !== 'none' ? `, sweep ${SWEEP_LABEL[s.sweep]}` : '')
        + (offNames.length ? `, muted: ${offNames.join(', ')}` : '')
        + '. Click to select.';
    card.title = summary;
    card.setAttribute('aria-label', summary);

    // line 1: number, name, bar count, delete
    const top = el('div', 'tl-sec-top');
    top.appendChild(el('span', 'tl-sec-idx', String(i + 1)));
    top.appendChild(el('span', 'tl-sec-name', s.name));
    top.appendChild(el('span', 'tl-sec-bars', `${s.bars}b`));
    if (active) {
        const x = el('button', 'tl-sec-x', '×');
        x.title = `Delete section ${i + 1} (${s.name})`;
        x.setAttribute('aria-label', `Delete section ${i + 1} ${s.name}`);
        x.addEventListener('click', (e) => { e.stopPropagation(); removeSection(i); });
        x.addEventListener('pointerdown', (e) => e.stopPropagation());
        top.appendChild(x);
    }
    card.appendChild(top);

    // line 2: one cell per bar
    const cells = el('div', 'tl-sec-cells');
    cells.title = 'One cell = one bar. The white cell marks the bar now sounding.';
    for (let b = 0; b < s.bars; b++) {
        const c = el('span', 'tl-cell' + (b % 4 === 0 ? ' beat' : ''));
        c.dataset.bar = String(b);
        c.title = `Bar ${b + 1} of section ${i + 1} (${s.name})`;
        cells.appendChild(c);
    }
    card.appendChild(cells);

    // line 3: tags
    const tags = el('div', 'tl-sec-tags');
    const patTag = el('span', 'tl-tag pat' + (s.pat !== 'A' ? ' alt' : ''), `PAT ${s.pat}`);
    patTag.title = s.pat === 'A' ? 'Plays base pattern A of every note block' : `Plays alternate pattern ${s.pat} where a block has one; other blocks follow A`;
    tags.appendChild(patTag);
    if (s.fill) {
        const t = el('span', 'tl-tag fill', '✦ FILL');
        t.title = 'Fill in the last beat of this section (SONG ▶ mode only)';
        tags.appendChild(t);
    }
    if (s.sweep !== 'none') {
        const t = el('span', 'tl-tag sweep', `${SWEEP_ICON[s.sweep] || '~'} ${SWEEP_LABEL[s.sweep]}`);
        t.title = `Sweep: ${SWEEP_LABEL[s.sweep]} across this section (SONG ▶ mode only)`;
        tags.appendChild(t);
    }
    if (s.off.length) {
        const t = el('span', 'tl-tag off', `OFF ${s.off.length}`);
        t.title = `Muted in this section (${s.off.length}): ${offNames.join(', ') || s.off.join(', ')} — switched off at the generator, so tails ring on`;
        tags.appendChild(t);
    }
    card.appendChild(tags);

    const select = () => selectSection(i);
    card.addEventListener('click', select);
    card.addEventListener('keydown', (e) => {
        if (e.target !== card) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); }
    });
    return card;
}

function selectSection(i) {
    const song = store.song;
    if (song.at === i && !audio.isRunning) return;
    if (song.at !== i) {
        song.at = i;
        store.autosave();
        if (audio.isRunning) {
            lastEv = { sectionIdx: i, step: 0 };
            audio.play(i);
        }
        store.emit('patch', song);
        store.emit('select');
    } else if (audio.isRunning) {
        lastEv = { sectionIdx: i, step: 0 };
        audio.play(i);
        paintPlayhead();
    }
}

// Update playing markers, the active bar cell and the readout without rebuilding the strip.
function paintPlayhead() {
    if (!stripEl) return;
    const song = store.song;
    const playing = !!(audio.isRunning && lastEv);
    stripEl.querySelectorAll('.tl-sec').forEach((card) => {
        const i = parseInt(card.dataset.idx, 10);
        const on = playing && i === lastEv.sectionIdx;
        card.classList.toggle('playing', on);
        const barIdx = on ? Math.floor(lastEv.step / 16) : -1;
        card.querySelectorAll('.tl-cell').forEach((c) => {
            c.classList.toggle('now', on && parseInt(c.dataset.bar, 10) === barIdx);
        });
    });
    updateReadout();
    paintGridPlayhead();
}

function updateReadout() {
    const stateEl = document.getElementById('tl-state');
    const posEl = document.getElementById('tl-pos');
    if (!stateEl || !posEl) return;
    const song = store.song;
    const sec = currentSection();
    const playing = !!(audio.isRunning && lastEv);
    stateEl.classList.toggle('playing', playing);
    stateEl.classList.toggle('rec', recOn);
    if (playing) {
        const ps = song.sections[lastEv.sectionIdx] || sec;
        const bar = Math.floor(lastEv.step / 16) + 1;
        const beat = Math.floor((lastEv.step % 16) / 4) + 1;
        stateEl.textContent = recOn ? '● REC ▸ PLAYING' : '▸ PLAYING';
        posEl.textContent = `${lastEv.sectionIdx + 1} ${ps.name} · BAR ${bar}/${ps.bars} · BEAT ${beat}/4 · PAT ${ps.pat}`;
    } else {
        stateEl.textContent = recOn ? '● REC' : '■ STOPPED';
        const flags = [`${sec.bars} BARS`, `PAT ${sec.pat}`];
        if (sec.fill) flags.push('FILL');
        if (sec.sweep !== 'none') flags.push(`SWEEP ${SWEEP_LABEL[sec.sweep]}`);
        posEl.textContent = `SEL ${song.at + 1} ${sec.name} · ${flags.join(' · ')}`;
    }
    posEl.title = posEl.textContent;
}

function guidePanel() {
    const box = el('div', 'tl-guide');
    box.id = 'tl-guide';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'How to read the timeline');

    const head = el('div', 'tl-g-head');
    const title = el('div', 'tl-g-title');
    title.append('HOW TO READ THE TIMELINE ', el('span', 'kanji', '時間の読み方'));
    head.appendChild(title);
    head.appendChild(el('div', 'tl-g-sub', 'Top row = song roadmap and live playhead. Second row = edits for the selected section, a quick key and this guide. Esc or click outside closes it.'));
    box.appendChild(head);

    const items = [
        ['1 · SONG MAP', 'Each card is one section of the song. In SONG ▶ mode the cards play left → right; in LOOP ↻ mode the selected section repeats. Click any card to select it for editing (and to jump there while playing). × on the selected card deletes it; + SECTION appends a new section at the end.'],
        ['CELLS = BARS', 'The small blocks on a card are bars: 1 cell = 1 bar (1–8). Longer sections make wider cards. While playing, the white cell is the bar now sounding; the readout at the right shows section · bar x/y · beat x/4.'],
        ['PAT A–D', 'The note pattern a section uses. STEPS, PIANO ROLL, ARP, BREAK and WAVE each start with base pattern A. An amber PAT B/C/D tag means the section switches those blocks to alternate pattern copies. A block with no copy follows A — when a section is on B, C or D, edit that block below to give it its own copy.'],
        ['✦ FILL', 'Adds extra drum/note fill hits in the last 4 sixteenths (the final beat) of this section. Fills only play in SONG ▶ mode; LOOP ↻ mode skips them.'],
        ['SWEEP', 'A whole-mix move across the section: ▲ FILTER IN / ▼ FILTER OUT sweeps the master low-pass, ▲ FADE IN / ▼ FADE OUT sweeps volume. It runs from the first step of the section and only in SONG ▶ mode.'],
        ['OFF n', 'How many generators are muted in this section — hover the tag to see which ones. Parts switch off at the generator, so echo and reverb trails ring on. When no block is selected, the SONG GRID below shows every part as a row and every section as a column.'],
        ['SONG GRID', 'Rows = parts (generators), columns = sections. A green cell means the part plays in that section; a dark cell means it is muted — click any cell to toggle it. Click a column header to select that section. Drag a column’s right edge left or right to resize its bars (1–8). + ADD appends a new section. Drag the header, use Shift+wheel or drag the bottom scrollbar to move sideways.'],
        ['PIANO ROLL ∞', 'The piano roll is endless. Wheel scrolls up and down across all 128 pitches; Shift+wheel, dragging the bar ruler or pushing the edge while drawing scrolls sideways. Drawing past the loop end grows the loop automatically — the dimmed striped area is beyond the loop.'],
        ['LOOP ↻ vs SONG ▶', 'LOOP repeats the selected section forever and skips fills and sweeps. SONG plays from the selected section to the end of the song once (with fills and sweeps), then stops. The button beside the map switches modes.'],
        ['EDIT ROW + SIZE', 'Edits apply to the selected section: BARS −/+ sets its length (1–8), PATTERN A–D picks its pattern letter, FILL and SWEEP belong to it. ⊞ SONG GRID closes the open block editor, ? HOW TO READ opens this guide. Drag the red grip above the dock up or down (or the block list’s right edge left or right) to resize sections; double-click a grip to reset. Everything is undoable with Ctrl+Z / Ctrl+Y.']
    ];
    const grid = el('div', 'tl-g-grid');
    for (const [h, body] of items) {
        const it = el('div', 'tl-g-item');
        it.appendChild(el('div', 'tl-g-h', h));
        it.appendChild(el('p', '', body));
        grid.appendChild(it);
    }
    box.appendChild(grid);

    const foot = el('div', 'tl-g-foot');
    const f = (txt, cls) => foot.appendChild(el('b', cls, txt));
    foot.append('Colour key: ');
    f('amber', 'amber'); foot.append(' = notes, patterns, fills, sweeps · ');
    f('white', 'white'); foot.append(' = now playing & chosen · ');
    f('red', 'red'); foot.append(' = machine, section cards · ');
    f('green', 'green'); foot.append(' = audio · ');
    f('violet', 'violet'); foot.append(' = modulation.');
    box.appendChild(foot);
    return box;
}

function setBars(n) {
    const clamped = clamp(Math.round(n), 1, 8);
    const sec = currentSection();
    if (clamped === sec.bars) {
        store.emit('toast', clamped === 8 ? 'Eight bars is the longest section' : 'One bar is the shortest section');
        return;
    }
    store.change(s => { s.sections[s.at].bars = clamped; });
    store.emit('toast', `Section ${sec.name}: ${clamped} bar${clamped > 1 ? 's' : ''}`);
}

function setSectionField(field, value) {
    store.change(s => {
        const cur = s.sections[s.at];
        if (!cur) return;
        cur[field] = value;
    });
}

function addSection() {
    const song = store.song;
    if (song.sections.length >= 64) { store.emit('toast', 'Sixty-four sections is the limit'); return; }
    const ns = newSection(song.sections);
    // copy the selected section's pattern choices so the new one is playable at once
    const cur = currentSection();
    ns.pat = cur?.pat || 'A';
    ns.bars = cur?.bars || 4;
    ns.off = [];
    store.change(s => { s.sections.push(clone(ns)); s.at = s.sections.length - 1; });
    store.emit('toast', `Section ${ns.name} added (${ns.bars} bars, pattern ${ns.pat})`);
    const newAt = store.song.at;
    if (audio.isRunning) audio.play(newAt);
    requestAnimationFrame(() => {
        const sc = document.getElementById('song-grid-scroll');
        if (sc) { sc.scrollLeft = sc.scrollWidth; gridScrollLeft = sc.scrollLeft; }
        const flow = document.getElementById('tl-flow');
        if (flow) flow.scrollLeft = flow.scrollWidth;
    });
}

function removeSection(idx) {
    const song = store.song;
    if (song.sections.length <= 1) { store.emit('toast', 'A song needs at least one section'); return; }
    const name = song.sections[idx]?.name || '';
    store.change(s => {
        s.sections.splice(idx, 1);
        s.at = clamp(idx - 1, 0, s.sections.length - 1);
    });
    store.emit('toast', `Section ${name} deleted`);
    if (audio.isRunning) audio.play(store.song.at);
}

// ------------------------------------------------------------------ panel

function renderPanel() {
    panelEl.innerHTML = '';
    resetEditors();
    const node = store.song.nodes.find(n => n.id === store.selectedNodeId);
    if (node) {
        panelEl.classList.add('editing');
        renderEditor(panelEl, node);
    } else {
        panelEl.classList.remove('editing');
        renderParts(panelEl);
    }
}

let gridScrollLeft = 0;
let gridScrollTop = 0;

// Song grid state that must survive re-renders (for live playhead updates).
let gridEls = null; // { wrap, cols: Map(idx -> colEl), cells: Map(sectionIdx -> cellEls[]) }

function colWidthForBars(bars) {
    return Math.max(58, Math.round(bars * 26 + 18));
}
const SG_PX_PER_BAR = 26;
const SG_COL_PAD = 18;

function sweepShort(sw) {
    return {
        'lp-in': '▲ FLT IN', 'lp-out': '▼ FLT OUT', 'fade-in': '▲ FADE', 'fade-out': '▼ FADE'
    }[sw] || sw;
}

function startColResize(e, i, col, btn, grip) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const sec = store.song.sections[i];
    const startX = e.clientX;
    const startW = col.getBoundingClientRect().width;
    const startBars = sec.bars;
    const baseTitle = col.title;
    let previewBars = startBars;
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    col.classList.add('resizing');
    document.body.classList.add('is-resizing');
    document.body.style.cursor = 'ew-resize';
    const barsEl = btn.querySelector('.sg-col-bars');
    const apply = (px) => {
        col.style.width = px + 'px';
        const cells = gridEls?.cells.get(i) || [];
        for (const c of cells) c.style.width = px + 'px';
    };
    const onMove = (ev) => {
        const dx = ev.clientX - startX;
        previewBars = clamp(Math.round((startW + dx - SG_COL_PAD) / SG_PX_PER_BAR), 1, 8);
        apply(colWidthForBars(previewBars));
        if (barsEl) barsEl.textContent = `${previewBars}b`;
        btn.title = `${previewBars} bar${previewBars > 1 ? 's' : ''} — release to apply`;
    };
    const finish = (commit) => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        document.body.classList.remove('is-resizing');
        document.body.style.cursor = '';
        col.classList.remove('resizing');
        btn.title = baseTitle;
        try { grip.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (commit && previewBars !== startBars) {
            store.change(s => { if (s.sections[i]) s.sections[i].bars = previewBars; });
            store.emit('toast', `Section ${sec.name}: ${previewBars} bar${previewBars > 1 ? 's' : ''}`);
        } else {
            renderDock();
        }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
}

// ---------- song grid: parts as rows, sections as columns (like a score sheet)

function renderParts(root) {
    gridEls = null;
    const song = store.song;
    const sec = currentSection();
    const { rows } = partsGrid(song, song.at);

    const head = el('div', 'parts-head sg-head');
    head.appendChild(el('span', 'ed-title', 'SONG GRID 楽譜'));
    head.appendChild(el('span', 'ed-info', `SECTION ${song.at + 1} ${sec.name} · ${sec.bars} BARS · PATTERN ${sec.pat} · ${song.playSong ? 'SONG ▶ MODE' : 'LOOP ↻ MODE'}`));
    head.appendChild(el('span', 'ed-hint', 'Green = part ON in that section · click a cell to mute/unmute · drag a column’s right edge to resize its bars · Shift+wheel or drag the header moves sideways · click a header to select the section · + ADD appends a section'));
    root.appendChild(head);

    if (!rows.length) {
        const empty = el('div', 'parts-empty', 'No generators yet. Click any block in the left list (or drag it onto the canvas) and it will be cabled to a free mixer channel.');
        root.appendChild(empty);
        return;
    }

    const scroll = el('div', 'sg-scroll');
    scroll.id = 'song-grid-scroll';
    scroll.tabIndex = 0;
    const canvas = el('div', 'sg-canvas');

    const headRow = el('div', 'sg-head-row');
    const corner = el('div', 'sg-corner');
    corner.appendChild(el('b', null, 'PARTS'));
    corner.appendChild(el('span', 'sg-corner-sub', `${rows.length} PART${rows.length > 1 ? 'S' : ''} × ${song.sections.length} SECTIONS`));
    headRow.appendChild(corner);

    const cols = new Map();
    const cellMap = new Map();
    let pan = null;
    let panMoved = false;

    song.sections.forEach((s, i) => {
        const active = i === song.at;
        const col = el('div', 'sg-col' + (active ? ' active' : '') + (s.pat !== 'A' ? ' alt' : '') + (s.fill ? ' fill' : ''));
        col.dataset.idx = String(i);
        col.style.width = colWidthForBars(s.bars) + 'px';
        col.title = `Section ${i + 1} ${s.name} · ${s.bars} bars · pattern ${s.pat}${s.fill ? ' · fill' : ''}${s.sweep !== 'none' ? ' · sweep ' + SWEEP_LABEL[s.sweep] : ''}${s.off.length ? ' · ' + s.off.length + ' muted' : ''}`;

        const btn = el('button', 'sg-col-btn');
        btn.type = 'button';
        btn.dataset.idx = String(i);
        const line1 = el('span', 'sg-col-line1');
        line1.appendChild(el('span', 'sg-col-idx', String(i + 1)));
        line1.appendChild(el('span', 'sg-col-name', s.name));
        line1.appendChild(el('span', 'sg-col-bars', `${s.bars}b`));
        btn.appendChild(line1);
        const tags = el('span', 'sg-col-tags');
        tags.appendChild(el('span', 'sg-tag pat' + (s.pat !== 'A' ? ' alt' : ' dim'), `PAT ${s.pat}`));
        if (s.fill) tags.appendChild(el('span', 'sg-tag fill', '✦ FILL'));
        if (s.sweep !== 'none') tags.appendChild(el('span', 'sg-tag sweep', sweepShort(s.sweep)));
        if (s.off.length) tags.appendChild(el('span', 'sg-tag off', `OFF ${s.off.length}`));
        btn.appendChild(tags);
        btn.addEventListener('click', () => {
            if (panMoved) return;
            if (i !== store.song.at) {
                selectSection(i);
                store.emit('toast', `Section ${i + 1} ${s.name} selected · ${s.bars} bars · pattern ${s.pat}`);
            }
        });
        col.appendChild(btn);
        col.appendChild(el('span', 'sg-progress'));

        const grip = el('span', 'sg-col-grip');
        grip.title = `Drag left/right to change the length of section ${i + 1} (${s.name}) · 1–8 bars`;
        grip.addEventListener('pointerdown', (e) => startColResize(e, i, col, btn, grip));
        col.appendChild(grip);

        cols.set(i, col);
        cellMap.set(i, []);
        headRow.appendChild(col);
    });

    const addCol = el('button', 'sg-add-col');
    addCol.id = 'sg-add-col';
    addCol.type = 'button';
    addCol.title = 'Append a new section after the last column (copies the selected section’s length & pattern)';
    addCol.append(el('span', 'sg-add-plus', '+ ADD'), el('span', 'sg-add-sub', 'SECTION'));
    addCol.addEventListener('click', () => addSection());
    headRow.appendChild(addCol);
    canvas.appendChild(headRow);

    // drag the header sideways to scroll through the song. Wait for a real drag
    // before capturing the pointer, otherwise a plain click on a column header
    // would be retargeted to the row and never reach the column button.
    headRow.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (e.target.closest('.sg-col-grip') || e.target.closest('.sg-add-col')) return;
        pan = { x: e.clientX, sl: scroll.scrollLeft, moved: false, pid: e.pointerId };
        panMoved = false;
    });
    headRow.addEventListener('pointermove', (e) => {
        if (!pan) return;
        const dx = e.clientX - pan.x;
        if (Math.abs(dx) > 4) {
            if (!pan.moved) {
                pan.moved = true;
                try { headRow.setPointerCapture(pan.pid); } catch (err) { /* ignore */ }
                headRow.classList.add('panning');
            }
            panMoved = true;
            scroll.scrollLeft = pan.sl - dx;
        }
    });
    const endPan = () => {
        if (!pan) return;
        if (pan.moved) {
            try { headRow.releasePointerCapture(pan.pid); } catch (err) { /* ignore */ }
            setTimeout(() => { panMoved = false; }, 60);
        }
        pan = null;
        headRow.classList.remove('panning');
    };
    headRow.addEventListener('pointerup', endPan);
    headRow.addEventListener('pointercancel', endPan);

    rows.forEach((r, rowIdx) => {
        const row = el('div', 'sg-row');
        row.dataset.node = r.id;

        const label = el('button', 'sg-rowlabel');
        label.type = 'button';
        label.title = `Edit ${r.title} (${r.kanji}) — opens this block’s editor below`;
        label.appendChild(el('span', 'sg-rownum', String(rowIdx + 1)));
        label.appendChild(el('span', 'sg-rowch' + (r.channel ? '' : ' none'), r.channel ? `CH ${r.channel}` : 'NO CH'));
        label.appendChild(el('span', 'sg-rowname', r.title));
        label.appendChild(el('span', 'sg-rowkanji', r.kanji));
        label.addEventListener('click', () => store.selectNode(r.id));
        row.appendChild(label);

        song.sections.forEach((s, i) => {
            const isOff = s.off.includes(r.id);
            const cell = el('button', 'sg-cell ' + (isOff ? 'off' : 'on') + (i === song.at ? ' sel' : ''));
            cell.type = 'button';
            cell.dataset.sec = String(i);
            cell.dataset.node = r.id;
            cell.style.width = colWidthForBars(s.bars) + 'px';
            cell.title = `${r.title}${r.channel ? ' · CH ' + r.channel : ''} — ${isOff ? 'OFF' : 'ON'} in section ${i + 1} ${s.name} (${s.bars} bars, pattern ${s.pat}). Click to ${isOff ? 'turn ON' : 'mute'} in this section.`;
            cell.setAttribute('aria-pressed', isOff ? 'false' : 'true');
            cell.setAttribute('aria-label', `${r.title} ${isOff ? 'OFF' : 'ON'} in section ${i + 1} ${s.name}`);
            cell.appendChild(el('span', 'sg-cell-tag', isOff ? 'OFF' : 'ON'));
            cell.addEventListener('click', () => {
                store.change(st => {
                    const cur = st.sections[i];
                    if (!cur) return;
                    if (isOff) cur.off = cur.off.filter(id => id !== r.id);
                    else if (!cur.off.includes(r.id)) cur.off.push(r.id);
                });
                store.emit('toast', `${r.title} ${isOff ? 'ON' : 'OFF'} in section ${i + 1} ${s.name}${isOff ? '' : ' — the tail keeps ringing'}`);
            });
            cellMap.get(i).push(cell);
            row.appendChild(cell);
        });
        row.appendChild(el('div', 'sg-row-add-space'));
        canvas.appendChild(row);
    });

    scroll.appendChild(canvas);
    root.appendChild(scroll);

    scroll.addEventListener('wheel', (e) => {
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
            e.preventDefault();
            const d = e.shiftKey ? (e.deltaY || e.deltaX) : e.deltaX;
            scroll.scrollLeft += d;
        }
    }, { passive: false });
    scroll.addEventListener('scroll', () => {
        gridScrollLeft = scroll.scrollLeft;
        gridScrollTop = scroll.scrollTop;
    }, { passive: true });

    scroll.scrollLeft = gridScrollLeft;
    scroll.scrollTop = gridScrollTop;
    gridEls = { wrap: scroll, cols, cells: cellMap };
    paintGridPlayhead();

    const foot = el('div', 'parts-foot sg-foot');
    foot.appendChild(el('span', 'ed-hint', 'Parts switch off at the generator, so echo & reverb tails ring on. OFF counts also show on the timeline cards above. Click a row name to open that block’s editor. Everything here is undoable (Ctrl+Z).'));
    root.appendChild(foot);

    requestAnimationFrame(() => {
        if (!scroll.isConnected) return;
        const selCol = cols.get(store.song.at);
        if (!selCol) return;
        const left = selCol.offsetLeft - scroll.offsetLeft;
        const right = left + selCol.offsetWidth;
        if (left < scroll.scrollLeft + 40) scroll.scrollLeft = Math.max(0, left - 40);
        else if (right > scroll.scrollLeft + scroll.clientWidth - 8) scroll.scrollLeft = right - scroll.clientWidth + 24;
        gridScrollLeft = scroll.scrollLeft;
    });
}

function paintGridPlayhead() {
    if (!gridEls || !gridEls.wrap || !gridEls.wrap.isConnected) return;
    const playing = !!(audio.isRunning && lastEv);
    const ev = playing ? lastEv : null;
    gridEls.cols.forEach((col, i) => {
        const isPlaying = !!ev && ev.sectionIdx === i;
        col.classList.toggle('playing', isPlaying);
        const prog = col.querySelector('.sg-progress');
        if (prog) {
            const sec = store.song.sections[i];
            const total = Math.max(1, (sec?.bars || 4) * 16);
            const pct = isPlaying ? clamp(((ev.step + 1) / total) * 100, 0, 100) : 0;
            prog.style.width = pct.toFixed(2) + '%';
        }
        const cells = gridEls.cells.get(i) || [];
        for (const c of cells) c.classList.toggle('live', isPlaying);
    });
}
