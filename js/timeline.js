// js/timeline.js - Bottom dock: timeline strip, parts grid and block editors.

import { store } from './store.js';
import { BLOCKS, clamp, clone, defaultData } from './blocks.js';
import { partsGrid, newSection, dropAltPattern, patternOf } from './arrange.js';
import { renderEditor, onEditorStep, onEditorStop, setDockRefresh, resetEditors } from './editors.js';
import { audio } from './audio.js';

const SWEEPS = [
    ['none', 'SWEEP: NONE'],
    ['lp-in', 'SWEEP: FILTER IN'],
    ['lp-out', 'SWEEP: FILTER OUT'],
    ['fade-in', 'SWEEP: FADE IN'],
    ['fade-out', 'SWEEP: FADE OUT']
];

let stripEl = null;
let panelEl = null;
let playSectionIdx = -1;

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

export function initTimeline() {
    const dock = document.getElementById('dock');
    dock.innerHTML = '';
    stripEl = el('div', 'timeline-strip');
    stripEl.id = 'timeline-strip';
    panelEl = el('div', 'dock-panel');
    panelEl.id = 'dock-panel';
    dock.appendChild(stripEl);
    dock.appendChild(panelEl);

    setDockRefresh(renderDock);

    store.on('patch', () => renderDock());
    store.on('select', () => renderDock());
    store.on('step', (ev) => {
        playSectionIdx = ev.sectionIdx;
        onEditorStep(ev);
        // mark the sounding section in the strip
        if (stripEl) {
            stripEl.querySelectorAll('.tl-sec').forEach((b) => {
                b.classList.toggle('playing', parseInt(b.dataset.idx, 10) === ev.sectionIdx && audio.isRunning);
            });
            const ind = document.getElementById('tl-pos');
            if (ind) ind.textContent = `▸ ${store.song.sections[ev.sectionIdx]?.name || ''} · ${ev.bar}.${(Math.floor(ev.step / 4) % 4) + 1}`;
        }
    });
    store.on('transport', () => {
        if (!audio.isRunning) {
            onEditorStop();
            if (stripEl) stripEl.querySelectorAll('.tl-sec').forEach(b => b.classList.remove('playing'));
            const ind = document.getElementById('tl-pos');
            if (ind) ind.textContent = '';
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

    stripEl.appendChild(el('span', 'tl-label', 'TIMELINE'));
    stripEl.appendChild(el('span', 'tl-kanji', '時間'));

    // section buttons
    const secs = el('div', 'tl-sections');
    song.sections.forEach((s, i) => {
        const b = el('button', 'tl-sec' + (i === song.at ? ' active' : '') + (s.pat !== 'A' ? ' alt' : '') + (s.fill ? ' fill' : '') + (s.sweep && s.sweep !== 'none' ? ' sweep' : ''));
        b.dataset.idx = String(i);
        b.title = `Section ${s.name}: ${s.bars} bars, pattern ${s.pat}${s.fill ? ', fill' : ''}${s.sweep !== 'none' ? ', ' + s.sweep : ''}. Click to make it the selected section.`;
        b.appendChild(el('span', 'tl-sec-name', s.name));
        b.appendChild(el('span', 'tl-sec-meta', `${s.bars}b · ${s.pat}${s.fill ? ' · F' : ''}`));
        if (i === song.at) {
            const x = el('span', 'tl-sec-x', '×');
            x.title = 'Delete this section';
            x.addEventListener('click', (e) => { e.stopPropagation(); removeSection(i); });
            b.appendChild(x);
        }
        b.addEventListener('click', () => {
            if (song.at === i) return;
            song.at = i;
            store.autosave();
            if (audio.isRunning) audio.play(i);
            store.emit('patch', song);
            store.emit('select');
        });
        secs.appendChild(b);
    });
    stripEl.appendChild(secs);

    const add = el('button', 'tl-btn', '+ SECTION');
    add.id = 'tl-add';
    add.title = 'Append a new section after the last one';
    add.addEventListener('click', () => addSection());
    stripEl.appendChild(add);

    // bars
    const barsBox = el('div', 'tl-field');
    barsBox.appendChild(el('span', 'tl-flabel', 'BARS'));
    const bDn = el('button', 'tl-mini', '−');
    bDn.id = 'tl-bars-dn';
    bDn.title = 'One bar shorter';
    bDn.addEventListener('click', () => setBars(sec.bars - 1));
    const bVal = el('b', 'tl-val', String(sec.bars));
    const bUp = el('button', 'tl-mini', '+');
    bUp.id = 'tl-bars-up';
    bUp.title = 'One bar longer';
    bUp.addEventListener('click', () => setBars(sec.bars + 1));
    barsBox.append(bDn, bVal, bUp);
    stripEl.appendChild(barsBox);

    // pattern
    const patBox = el('div', 'tl-field');
    patBox.appendChild(el('span', 'tl-flabel', 'PATTERN'));
    for (const p of ['A', 'B', 'C', 'D']) {
        const hasOwn = p !== 'A' && !!(store.song.nodes.find(n => n.id === store.selectedNodeId)?.alt?.[p]);
        const pb = el('button', 'tl-mini pat' + (sec.pat === p ? ' on' : '') + (p !== 'A' && sec.pat === p ? ' alt' : ''), p);
        pb.dataset.pat = p;
        pb.title = p === 'A' ? 'Pattern A (the block’s base pattern)' : `Pattern ${p} — blocks follow A until you edit them in ${p}`;
        pb.addEventListener('click', () => setSectionField('pat', p));
        patBox.appendChild(pb);
    }
    stripEl.appendChild(patBox);

    // fill
    const fillBtn = el('button', 'tl-toggle' + (sec.fill ? ' on' : ''), 'FILL');
    fillBtn.id = 'tl-fill';
    fillBtn.title = 'Drum fill in the last 4 steps of the section. Plays in Song mode only.';
    fillBtn.addEventListener('click', () => {
        const next = !sec.fill;
        setSectionField('fill', next);
        store.emit('toast', next ? 'Fill on — plays in the last 4 steps of Song mode' : 'Fill off');
    });
    stripEl.appendChild(fillBtn);

    // sweep
    const sweepSel = document.createElement('select');
    sweepSel.id = 'tl-sweep';
    sweepSel.className = 'tl-select';
    sweepSel.title = 'Section sweep (Song mode only)';
    for (const [val, label] of SWEEPS) {
        const o = document.createElement('option');
        o.value = val; o.textContent = label;
        if (sec.sweep === val) o.selected = true;
        sweepSel.appendChild(o);
    }
    sweepSel.addEventListener('change', () => {
        setSectionField('sweep', sweepSel.value);
        if (sweepSel.value !== 'none') store.emit('toast', `Sweep ${sweepSel.options[sweepSel.selectedIndex].textContent.replace('SWEEP: ', '')} — Song mode only`);
    });
    stripEl.appendChild(sweepSel);

    // loop / song
    const mode = el('button', 'tl-mode' + (song.playSong ? ' song' : ''), song.playSong ? 'SONG ▶' : 'LOOP ↻');
    mode.id = 'tl-mode';
    mode.title = song.playSong
        ? 'Song mode: plays from the selected section to the end, then stops. Fills and sweeps play.'
        : 'Loop mode: repeats the selected section. Fills and sweeps are skipped.';
    mode.addEventListener('click', () => {
        const next = !store.song.playSong;
        store.song.playSong = next; // navigation, not an edit: no undo step
        store.autosave();
        store.emit('patch', store.song);
        store.emit('toast', next ? 'Song mode — plays to the end; fills and sweeps on' : 'Loop mode — repeats this section; fills and sweeps skipped');
    });
    stripEl.appendChild(mode);

    const pos = el('span', 'tl-pos', '');
    pos.id = 'tl-pos';
    stripEl.appendChild(pos);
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

function renderParts(root) {
    const song = store.song;
    const sec = currentSection();
    const { rows } = partsGrid(song, song.at);

    const head = el('div', 'parts-head');
    head.appendChild(el('span', 'ed-title', 'PARTS 部分'));
    head.appendChild(el('span', 'ed-info', `SECTION ${sec.name} · ${sec.bars} BARS · PATTERN ${sec.pat} · ${song.playSong ? 'SONG MODE' : 'LOOP MODE'}`));
    head.appendChild(el('span', 'ed-hint', 'Select a block on the canvas to edit its pattern here · drag a block from the left list onto the canvas to add it'));
    root.appendChild(head);

    if (!rows.length) {
        const empty = el('div', 'parts-empty', 'No generators yet. Click any block in the left list (or drag it onto the canvas) and it will be cabled to a free mixer channel.');
        root.appendChild(empty);
        return;
    }

    const grid = el('div', 'parts-grid');
    for (const r of rows) {
        const card = el('div', 'part-card' + (r.off ? ' off' : ''));
        card.dataset.node = r.id;
        card.tabIndex = 0;
        card.title = `Select ${r.title} on the canvas`;
        const top = el('div', 'part-top');
        top.appendChild(el('span', 'part-ch' + (r.channel ? '' : ' none'), r.channel ? `CH ${r.channel}` : 'NO CH'));
        top.appendChild(el('span', 'part-name', r.title));
        top.appendChild(el('span', 'part-kanji', r.kanji));
        card.appendChild(top);
        const bottom = el('div', 'part-bottom');
        const state = el('span', 'part-state', r.off ? 'OFF in section' : 'ON in section');
        bottom.appendChild(state);
        const btn = el('button', 'ed-btn part-toggle' + (r.off ? '' : ' on'), r.off ? 'TURN ON' : 'TURN OFF');
        btn.title = r.off ? `Switch ${r.title} on in section ${sec.name}` : `Switch ${r.title} off in section ${sec.name}`;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            store.change(s => {
                const cur = s.sections[s.at];
                if (r.off) cur.off = cur.off.filter(id => id !== r.id);
                else if (!cur.off.includes(r.id)) cur.off.push(r.id);
            });
            store.emit('toast', `${r.title} ${r.off ? 'on' : 'off'} in section ${sec.name}`);
        });
        bottom.appendChild(btn);
        card.appendChild(bottom);
        // show a small pattern preview bar count
        const patData = patternOf(song.nodes.find(n => n.id === r.id), sec.pat);
        const bits = el('div', 'part-bits');
        for (let i = 0; i < 16; i++) {
            const b = el('span', 'part-bit' + (i % 4 === 0 ? ' beat' : ''));
            bits.appendChild(b);
        }
        card.appendChild(bits);
        card.addEventListener('click', () => store.selectNode(r.id));
        card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); store.selectNode(r.id); } });
        grid.appendChild(card);
    }
    root.appendChild(grid);

    const foot = el('div', 'parts-foot');
    foot.appendChild(el('span', 'ed-hint', 'Parts switch off at the generator, so echo and reverb trails ring on. The same ON/OFF toggles live in Timeline → section settings.'));
    root.appendChild(foot);
}
