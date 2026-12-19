// js/main.js - Startup, top bar, sidebar, shortcuts, files, export dialog, clock.

import { store } from './store.js';
import { audio } from './audio.js';
import { initCanvas, patchCanvas } from './canvas.js';
import { initTimeline, renderDock } from './timeline.js';
import { initMidi, midi } from './midi.js';
import { initRecord, recorder } from './record.js';
import { PRESETS } from './patches.js';
import { BLOCKS, SIDEBAR, SCALES, SCALE_LABELS, NOTE_NAMES, clamp } from './blocks.js';
import { renderSong, encodeWav } from './engine.js';

const LS_GLOW = 'god_pulse_glow';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
};

function isTyping(e) {
    const t = e.target;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

function sanitizeFile(name, ext) {
    let s = String(name || '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\.+$/g, '');
    if (!s) s = 'song';
    return s + ext;
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
}

// ------------------------------------------------------------------ 7-segment clock

const SEG_MAP = {
    '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc',
    '5': 'afgcd', '6': 'afgecd', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', ' ': ''
};
const SEG_ORDER = 'abcdefg';
let clockDigits = [];
let clockColons = [];

function buildClock() {
    const clock = $('clock');
    clock.innerHTML = '';
    clockDigits = [];
    clockColons = [];
    const layout = [0, 1, ':', 2, 3, ':', 4, 5];
    for (const k of layout) {
        if (k === ':') {
            const c = el('span', 'seg-colon');
            clock.appendChild(c);
            clockColons.push(c);
        } else {
            const d = el('span', 'seg-digit');
            for (const s of SEG_ORDER) d.appendChild(el('i', 'seg seg-' + s));
            clock.appendChild(d);
            clockDigits.push(d);
        }
    }
}

let lastClockStr = '';
function setClock(str, colonsOn) {
    if (str !== lastClockStr) {
        lastClockStr = str;
        for (let i = 0; i < 6; i++) {
            const ch = str[i] || ' ';
            const lit = SEG_MAP[ch] !== undefined ? SEG_MAP[ch] : '';
            const segs = clockDigits[i].children;
            for (let j = 0; j < 7; j++) segs[j].classList.toggle('on', lit.includes(SEG_ORDER[j]));
        }
    }
    for (const c of clockColons) c.classList.toggle('on', !!colonsOn);
}

function formatClock(seconds) {
    const total = Math.max(0, seconds);
    const m = Math.floor(total / 60) % 100;
    const s = Math.floor(total) % 60;
    const c = Math.floor((total * 100) % 100);
    const mm = m < 10 ? ' ' + String(m) : String(m);
    return mm + String(s).padStart(2, '0') + String(c).padStart(2, '0');
}

// ------------------------------------------------------------------ toast

let toastTimer = null;
function showToast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = String(msg);
    t.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('show'); toastTimer = null; }, 2200);
}

// ------------------------------------------------------------------ modal

let modalOpen = null; // { close }

function closeModal() {
    const root = $('modal-root');
    if (!root || root.hidden) return;
    root.hidden = true;
    root.innerHTML = '';
    if (modalOpen) {
        const cb = modalOpen.onClose;
        modalOpen = null;
        if (cb) cb();
    }
}

function openModal({ title, kanji, width, build, buttons, onClose }) {
    closeModal();
    const root = $('modal-root');
    root.hidden = false;
    root.innerHTML = '';

    const frame = el('div', 'modal-frame');
    const modal = el('div', 'modal');
    if (width) modal.style.width = width + 'px';

    const head = el('div', 'modal-head');
    const ttl = el('span', 'modal-title');
    ttl.appendChild(document.createTextNode(title));
    if (kanji) ttl.appendChild(el('span', 'k', kanji));
    const x = el('button', 'modal-close', '×');
    x.title = 'Close (Escape)';
    x.addEventListener('click', closeModal);
    head.append(ttl, x);

    const body = el('div', 'modal-body');
    const foot = el('div', 'modal-foot');

    modal.append(head, body, foot);
    frame.appendChild(modal);
    root.appendChild(frame);

    const api = { body, foot, modal, frame, close: closeModal };
    modalOpen = { onClose };

    if (build) build(api);

    for (const b of buttons || []) {
        const btn = el('button', 'modal-btn' + (b.primary ? ' primary' : ''), b.label);
        if (b.id) btn.id = b.id;
        if (b.disabled) btn.disabled = true;
        btn.addEventListener('click', () => b.onClick && b.onClick(api, btn));
        foot.appendChild(btn);
    }
    return api;
}

function field(labelText, control) {
    const f = el('div', 'modal-field');
    const l = el('label', null, labelText);
    f.appendChild(l);
    f.appendChild(control);
    return f;
}

// ------------------------------------------------------------------ transport helpers

let elapsed = 0;
let lastFrame = performance.now();

function startBarOf(sectionIdx) {
    const secs = store.song.sections || [];
    let bar = 1;
    for (let i = 0; i < sectionIdx && i < secs.length; i++) bar += secs[i].bars || 1;
    return bar;
}

function updateVfdBar(barNum) {
    const b = $('bar-num');
    if (b) b.textContent = String(clamp(Math.round(barNum), 1, 9999)).padStart(3, '0');
}

function updateVfdStatic() {
    if (audio.isRunning) return;
    const at = store.song.at ?? 0;
    updateVfdBar(startBarOf(at));
}

function resetElapsed() {
    elapsed = 0;
    lastFrame = performance.now();
    setClock(formatClock(0), false);
}

// Stop everything before loading / starting another song.
function stopForLoad() {
    if (audio.isRunning) audio.stopHard();
    store.emit('transport', { playing: false }); // lets the recorder close its pass
    if (recorder.recording) recorder.stopForTransport();
}

// ------------------------------------------------------------------ top bar

const top = {};

function buildKeySelects() {
    top.keyRoot.innerHTML = '';
    NOTE_NAMES.forEach((n, i) => {
        const o = document.createElement('option');
        o.value = String(i); o.textContent = n;
        top.keyRoot.appendChild(o);
    });
    top.keyScale.innerHTML = '';
    Object.keys(SCALES).forEach((k) => {
        const o = document.createElement('option');
        o.value = k; o.textContent = SCALE_LABELS[k] || k.toUpperCase();
        top.keyScale.appendChild(o);
    });
}

function syncTop() {
    const s = store.song;
    const active = document.activeElement;
    if (!top.tempoPending) {
        if (active !== top.tempoNum) top.tempoNum.value = String(Math.round(s.bpm));
        top.tempoRange.value = String(clamp(Math.round(s.bpm), 60, 240));
    }
    if (!top.swingPending) {
        top.swingRange.value = String(s.swing ?? 0);
        top.swingVal.textContent = Math.round((s.swing ?? 0) * 100) + '%';
    }
    if (active !== top.keyRoot) top.keyRoot.value = String(s.key?.root ?? 0);
    if (active !== top.keyScale) top.keyScale.value = s.key?.scale || 'dorian';
    if (active !== top.songTitle) top.songTitle.value = s.name || '';
    document.title = `${s.name || 'Untitled'} — 神脈 / GOD PULSE`;
    syncStarterUI(s);
    updateHistoryButtons();
    updateVfdStatic();
}

// Keep the STARTER button and its menu in sync with the open song: the button
// shows the current song/preset name and the loaded preset is highlighted.
function syncStarterUI(s) {
    const label = $('starter-label');
    if (label) label.textContent = (s?.name || 'STARTER').toUpperCase();
    if (top.starter) top.starter.title = `Starter songs — current: ${s?.name || 'untitled'} (click to load a preset)`;
    if (top.starterMenu) {
        top.starterMenu.querySelectorAll('.drop-item').forEach((b) => {
            const on = b.dataset.name === s?.name;
            b.classList.toggle('active', on);
            if (on) b.setAttribute('aria-current', 'true');
            else b.removeAttribute('aria-current');
        });
    }
}

function updateHistoryButtons() {
    top.undo.disabled = store.undoStack.length === 0;
    top.redo.disabled = store.redoStack.length === 0;
}

function updateTransportUI(ev) {
    const playing = !!ev.playing;
    top.btnPlay.classList.toggle('active', playing);
    top.btnPlay.querySelector('.tr-en').textContent = playing ? 'PAUSE' : 'PLAY';
    top.standby.classList.toggle('on', !playing);
    if (!playing) {
        if (ev.finished) store.emit('toast', 'Song finished');
        updateVfdStatic();
    }
}

function bindTopBar() {
    top.btnPlay = $('btn-play');
    top.btnStop = $('btn-stop');
    top.tempoNum = $('tempo-num');
    top.tempoRange = $('tempo');
    top.swingRange = $('swing');
    top.swingVal = $('swing-val');
    top.keyRoot = $('key-root');
    top.keyScale = $('key-scale');
    top.songTitle = $('song-title');
    top.undo = $('btn-undo');
    top.redo = $('btn-redo');
    top.starter = $('btn-starter');
    top.starterMenu = $('starter-menu');
    top.standby = $('lamp-standby');
    top.limit = $('lamp-limit');

    buildKeySelects();

    // transport
    top.btnPlay.addEventListener('click', async () => {
        await audio.togglePlay();
    });
    top.btnStop.addEventListener('click', () => {
        audio.stop();
        resetElapsed();
        updateVfdStatic();
    });

    // tempo
    top.tempoPending = false;
    const tempoApply = (fromNumber) => {
        let v;
        if (fromNumber) {
            v = parseFloat(top.tempoNum.value);
            if (!Number.isFinite(v)) { top.tempoNum.value = String(Math.round(store.song.bpm)); return; }
            v = clamp(Math.round(v), 60, 240);
            top.tempoNum.value = String(v);
            store.change(s => { s.bpm = v; });
            top.tempoRange.value = String(v);
            return;
        }
        v = clamp(Math.round(parseFloat(top.tempoRange.value) || 120), 60, 240);
        if (!top.tempoPending) { top.tempoPending = true; store.begin(); }
        store.mutate(s => { s.bpm = v; });
        top.tempoNum.value = String(v);
        store.emit('param');
    };
    top.tempoRange.addEventListener('input', () => tempoApply(false));
    const tempoEnd = () => {
        if (!top.tempoPending) return;
        top.tempoPending = false;
        store.commit();
    };
    top.tempoRange.addEventListener('change', tempoEnd);
    top.tempoNum.addEventListener('change', () => tempoApply(true));
    top.tempoNum.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); top.tempoNum.blur(); } });

    // swing
    top.swingPending = false;
    top.swingRange.addEventListener('input', () => {
        const v = clamp(parseFloat(top.swingRange.value) || 0, 0, 1);
        if (!top.swingPending) { top.swingPending = true; store.begin(); }
        store.mutate(s => { s.swing = v; });
        top.swingVal.textContent = Math.round(v * 100) + '%';
        store.emit('param');
    });
    const swingEnd = () => {
        if (!top.swingPending) return;
        top.swingPending = false;
        store.commit();
    };
    top.swingRange.addEventListener('change', swingEnd);

    // key
    top.keyRoot.addEventListener('change', () => {
        const root = clamp(parseInt(top.keyRoot.value, 10) || 0, 0, 11);
        store.change(s => { s.key.root = root; });
        announceKey();
    });
    top.keyScale.addEventListener('change', () => {
        const scale = top.keyScale.value;
        if (!SCALES[scale]) return;
        store.change(s => { s.key.scale = scale; });
        announceKey();
    });

    // song title
    const titleCommit = () => {
        const name = top.songTitle.value.trim() || 'Untitled';
        if (name === store.song.name) { top.songTitle.value = name; return; }
        store.change(s => { s.name = name; });
        top.songTitle.value = name;
    };
    top.songTitle.addEventListener('change', titleCommit);
    top.songTitle.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); top.songTitle.blur(); } });

    // undo / redo
    top.undo.addEventListener('click', () => store.undo());
    top.redo.addEventListener('click', () => store.redo());

    // starter menu
    buildStarterMenu();
    top.starter.addEventListener('click', (e) => {
        e.stopPropagation();
        const show = top.starterMenu.hidden;
        closeStarterMenu();
        if (show) {
            top.starterMenu.hidden = false;
            top.starter.setAttribute('aria-expanded', 'true');
        }
    });
    document.addEventListener('pointerdown', (e) => {
        if (top.starterMenu.hidden) return;
        if (!top.starterMenu.contains(e.target) && e.target !== top.starter) closeStarterMenu();
    });

    // action buttons
    $('btn-open').addEventListener('click', openOpenModal);
    $('btn-save').addEventListener('click', openSaveModal);
    $('btn-export').addEventListener('click', openExportModal);

    // glow
    top.btnGlow = $('btn-glow');
    applyGlowState(getGlowPref());
    top.btnGlow.addEventListener('click', () => {
        const next = !getGlowPref();
        setGlowPref(next);
        applyGlowState(next);
        store.emit('toast', next ? 'GLOW on — bloom and scanlines' : 'GLOW off — clean display');
    });

    // midi
    top.btnMidi = $('btn-midi');
    top.btnMidi.addEventListener('click', () => { midi.toggle(); });
    store.on('midi', (info) => {
        top.btnMidi.classList.toggle('on', !!info.on);
        top.btnMidi.title = info.on
            ? `MIDI on${info.inputs && info.inputs.length ? ' — ' + info.inputs.join(', ') : ''}`
            : 'Toggle MIDI keyboard input';
    });

    // rec
    top.btnRec = $('btn-rec');
    top.btnRec.addEventListener('click', () => { recorder.toggle(); });
    store.on('rec', (info) => {
        top.btnRec.classList.toggle('on', !!(info.recording || info.wanted));
        top.btnRec.title = info.recording ? 'Recording — click to stop' : 'Record notes into the selected sound';
    });

    // events
    store.on('patch', () => { syncTop(); });
    store.on('history', () => updateHistoryButtons());
    store.on('toast', (msg) => showToast(msg));
    store.on('transport', updateTransportUI);
    store.on('step', (ev) => {
        updateVfdBar(startBarOf(ev.sectionIdx) + Math.floor(ev.step / 16));
    });
    audio.onReport((r) => {
        top.limit.classList.toggle('on', !!r.limit);
    });
}

function announceKey() {
    const k = store.song.key;
    store.emit('toast', `Key ${NOTE_NAMES[k.root]} ${SCALE_LABELS[k.scale] || k.scale}`);
}

// ------------------------------------------------------------------ glow

function getGlowPref() {
    try { return localStorage.getItem(LS_GLOW) !== '0'; } catch (e) { return true; }
}
function setGlowPref(on) {
    try { localStorage.setItem(LS_GLOW, on ? '1' : '0'); } catch (e) { /* ignore */ }
}
function applyGlowState(on) {
    document.body.classList.toggle('glow-on', !!on);
    document.body.classList.toggle('glow-off', !on);
    const btn = $('btn-glow');
    if (btn) btn.classList.toggle('on', !!on);
    if (patchCanvas) patchCanvas.markDirty();
}

// ------------------------------------------------------------------ starter menu

function closeStarterMenu() {
    if (!top.starterMenu) return;
    top.starterMenu.hidden = true;
    if (top.starter) top.starter.setAttribute('aria-expanded', 'false');
}

function buildStarterMenu() {
    const menu = top.starterMenu;
    menu.innerHTML = '';
    PRESETS.forEach((p, i) => {
        const b = el('button', 'drop-item');
        b.dataset.preset = String(i);
        b.dataset.name = p.name;
        b.appendChild(el('b', null, p.name));
        const keyName = `${NOTE_NAMES[p.key.root]} ${SCALE_LABELS[p.key.scale] || p.key.scale}`;
        b.appendChild(el('span', null, `${p.bpm} BPM · ${keyName} · ${p.sections.length} section${p.sections.length > 1 ? 's' : ''}`));
        b.addEventListener('click', () => {
            closeStarterMenu();
            loadStarter(i);
        });
        menu.appendChild(b);
    });
}

function loadStarter(i) {
    const p = PRESETS[i];
    if (!p) return;
    stopForLoad();
    store.setPreset(i);
    resetElapsed();
    store.emit('toast', `Starter song: ${p.name} · ${p.bpm} BPM`);
}

// ------------------------------------------------------------------ save modal

function openSaveModal() {
    if (modalOpen) closeModal();
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.id = 'save-name';
    nameInput.maxLength = 80;
    nameInput.spellcheck = false;
    nameInput.value = store.song.name || 'Untitled';

    const note = el('div', 'modal-note',
        'Saves this song into the songs/ folder on this computer (through the local server, so it appears under OPEN), or download it as a .json song file.');

    openModal({
        title: 'SAVE SONG', kanji: '保存', width: 520,
        build: (m) => {
            m.body.append(field('NAME', nameInput), note);
        },
        buttons: [
            {
                label: 'DOWNLOAD .JSON', onClick: (m) => {
                    const name = nameInput.value.trim() || 'Untitled';
                    const copy = JSON.parse(JSON.stringify(store.song));
                    copy.name = name;
                    const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
                    downloadBlob(blob, sanitizeFile(name, '.json'));
                    if (name !== store.song.name) store.change(s => { s.name = name; });
                    store.emit('toast', `Downloaded ${sanitizeFile(name, '.json')}`);
                    m.close();
                }
            },
            {
                label: 'SAVE TO songs/', primary: true, id: 'save-server-btn',
                onClick: async (m, btn) => {
                    const name = nameInput.value.trim() || 'Untitled';
                    btn.disabled = true;
                    const old = btn.textContent;
                    btn.textContent = 'SAVING…';
                    if (name !== store.song.name) store.change(s => { s.name = name; });
                    try {
                        const res = await fetch('/api/songs', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ name, song: store.song })
                        });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
                        store.emit('toast', `Saved to songs/${data.file || sanitizeFile(name, '.json')}`);
                        m.close();
                    } catch (err) {
                        btn.disabled = false;
                        btn.textContent = old;
                        store.emit('toast', 'Could not save to songs/ — run the local server or use DOWNLOAD .JSON');
                    }
                }
            }
        ]
    });
    setTimeout(() => { nameInput.focus(); nameInput.select(); }, 20);
}

// ------------------------------------------------------------------ open modal

function doLoadSong(patch, sourceLabel) {
    if (!patch || typeof patch !== 'object' || !Array.isArray(patch.nodes)) {
        store.emit('toast', 'That file is not a GOD PULSE song.');
        return false;
    }
    stopForLoad();
    store.load(patch, { source: sourceLabel });
    resetElapsed();
    const name = store.song.name || 'Untitled';
    store.emit('toast', `Opened ${name}${sourceLabel ? ' — ' + sourceLabel : ''}`);
    return true;
}

function openOpenModal() {
    if (modalOpen) closeModal();
    const list = el('div', 'modal-list');
    list.id = 'open-list';
    const note = el('div', 'modal-note',
        'Opening a song replaces the open one. UNDO still brings the previous song back. Opening ends any recording.');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.id = 'open-file';
    fileInput.style.display = 'none';

    fileInput.addEventListener('change', async () => {
        const f = fileInput.files && fileInput.files[0];
        if (!f) return;
        try {
            const text = await f.text();
            const parsed = JSON.parse(text);
            if (doLoadSong(parsed, f.name)) closeModal();
        } catch (e) {
            store.emit('toast', 'That file is not a readable GOD PULSE song.');
        }
        fileInput.value = '';
    });

    openModal({
        title: 'OPEN SONG', kanji: '読込', width: 540,
        build: async (m) => {
            m.body.appendChild(el('div', 'ed-label', 'SAVED IN songs/'));
            m.body.appendChild(list);
            m.body.appendChild(note);
            m.body.appendChild(fileInput);

            // fetch saved songs
            try {
                const res = await fetch('/api/songs');
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const data = await res.json();
                const songs = (data && data.songs) || [];
                list.innerHTML = '';
                if (!songs.length) {
                    list.appendChild(el('div', 'modal-note', 'No saved songs yet — save one first.'));
                }
                for (const s of songs) {
                    const row = el('button', 'song-row');
                    row.dataset.file = s.file;
                    row.appendChild(el('b', null, s.name || s.file));
                    const meta = [`${s.bpm ?? '?'} BPM`, s.keyLabel || '', s.modified ? new Date(s.modified).toLocaleDateString() : ''].filter(Boolean).join(' · ');
                    row.appendChild(el('span', null, meta));
                    row.addEventListener('click', async () => {
                        try {
                            const r = await fetch('/api/songs/' + encodeURIComponent(s.file));
                            if (!r.ok) throw new Error('HTTP ' + r.status);
                            const patch = await r.json();
                            if (doLoadSong(patch, s.file)) closeModal();
                        } catch (e) {
                            store.emit('toast', 'Could not read that saved song.');
                        }
                    });
                    list.appendChild(row);
                }
            } catch (e) {
                list.innerHTML = '';
                list.appendChild(el('div', 'modal-note', 'Saved songs need the local server (npm start). You can still open a .json file below.'));
            }
        },
        buttons: [
            { label: 'CHOOSE .JSON FILE…', onClick: () => fileInput.click() },
            { label: 'CLOSE', onClick: (m) => m.close() }
        ]
    });
}

// ------------------------------------------------------------------ export modal

function exportPlan(song, mode, section) {
    const secs = song.sections || [];
    const start = clamp(section, 0, Math.max(0, secs.length - 1));
    let list = [];
    if (mode === 'song') { for (let i = start; i < secs.length; i++) list.push(i); }
    else list.push(start);
    let steps = 0;
    for (const i of list) steps += (secs[i]?.bars || 1) * 16;
    const secPer16 = 60 / clamp(song.bpm, 30, 320) / 4;
    const musicDur = steps * secPer16;
    return { list, steps, musicDur, totalDur: musicDur + 2.6 };
}

function fmtDur(sec) {
    const s = Math.round(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function openExportModal() {
    if (modalOpen) closeModal();
    const song = store.song;
    const modeSel = document.createElement('select');
    modeSel.id = 'export-mode';
    const oLoop = document.createElement('option');
    oLoop.value = 'loop'; oLoop.textContent = 'LOOP — selected section only';
    const oSong = document.createElement('option');
    oSong.value = 'song'; oSong.textContent = 'SONG — from the selected section to the end';
    modeSel.append(oLoop, oSong);
    modeSel.value = 'loop';

    const secSel = document.createElement('select');
    secSel.id = 'export-section';
    song.sections.forEach((s, i) => {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = `${i + 1}. ${s.name} — ${s.bars} bars · pattern ${s.pat}${s.fill ? ' · fill' : ''}${s.sweep !== 'none' ? ' · ' + s.sweep : ''}`;
        secSel.appendChild(o);
    });
    secSel.value = String(clamp(song.at ?? 0, 0, song.sections.length - 1));

    const srSel = document.createElement('select');
    srSel.id = 'export-sr';
    for (const sr of [44100, 48000, 22050]) {
        const o = document.createElement('option');
        o.value = String(sr); o.textContent = `${sr} Hz · 16-bit stereo WAV`;
        srSel.appendChild(o);
    }

    const preview = el('div', 'export-preview');
    const updatePreview = () => {
        const plan = exportPlan(store.song, modeSel.value, parseInt(secSel.value, 10) || 0);
        const tail = modeSel.value === 'loop' ? 'fills and sweeps skipped' : 'fills and sweeps included';
        preview.textContent = `${plan.list.length} section${plan.list.length > 1 ? 's' : ''} · ${plan.steps} steps · about ${fmtDur(plan.totalDur)} WAV (${tail})`;
    };
    modeSel.addEventListener('change', updatePreview);
    secSel.addEventListener('change', updatePreview);
    updatePreview();

    const note = el('div', 'modal-note',
        'Exports the song as a 16-bit stereo WAV using the offline engine, with a short tail so echoes and reverb ring out. Song mode plays from the chosen section to the end; Loop mode renders just that section.');

    openModal({
        title: 'EXPORT WAV', kanji: '書出', width: 560,
        build: (m) => {
            m.body.append(
                field('MODE', modeSel),
                field('SECTION', secSel),
                field('FORMAT', srSel),
                preview,
                note
            );
        },
        buttons: [
            { label: 'CANCEL', onClick: (m) => m.close() },
            {
                label: 'EXPORT WAV', primary: true, id: 'export-go',
                onClick: async (m, btn) => {
                    const mode = modeSel.value;
                    const section = parseInt(secSel.value, 10) || 0;
                    const sampleRate = parseInt(srSel.value, 10) || 44100;
                    btn.disabled = true;
                    const old = btn.textContent;
                    btn.textContent = 'RENDERING…';
                    try {
                        const { buffer, totalDur } = await renderSong(store.song, { mode, section, sampleRate });
                        const ab = encodeWav(buffer);
                        const blob = new Blob([ab], { type: 'audio/wav' });
                        const secName = store.song.sections[section]?.name || 'section';
                        const suffix = mode === 'song' ? 'song' : secName.replace(/\s+/g, '_');
                        const fn = sanitizeFile(store.song.name || 'god-pulse', `-${suffix}.wav`);
                        downloadBlob(blob, fn);
                        store.emit('toast', `Exported ${fn} · ${fmtDur(totalDur)}`);
                        m.close();
                    } catch (err) {
                        console.error('Export failed', err);
                        btn.disabled = false;
                        btn.textContent = old;
                        store.emit('toast', 'Export failed: ' + (err && err.message ? err.message : 'could not render audio'));
                    }
                }
            }
        ]
    });
}

// ------------------------------------------------------------------ sidebar

let dragType = null;

function buildSidebar() {
    const bar = $('sidebar');
    bar.innerHTML = '';
    for (const group of SIDEBAR) {
        const cat = el('div', 'sidebar-cat cat-' + group.key);
        const title = el('div', 'sidebar-title');
        title.appendChild(el('span', null, group.title));
        title.appendChild(el('span', 'kanji', group.kanji));
        cat.appendChild(title);
        for (const type of group.items) {
            const def = BLOCKS[type];
            if (!def) continue;
            const item = el('button', 'sidebar-item');
            item.draggable = true;
            item.dataset.type = type;
            item.title = `${def.title} — ${def.desc} (click to add, or drag onto the canvas)`;
            item.appendChild(el('span', 'si-name', def.title));
            item.appendChild(el('span', 'si-kanji', def.kanji));
            item.addEventListener('dragstart', (e) => {
                dragType = type;
                try {
                    e.dataTransfer.setData('text/plain', type);
                    e.dataTransfer.effectAllowed = 'copy';
                } catch (err) { /* ignore */ }
            });
            item.addEventListener('dragend', () => {
                dragType = null;
                $('canvas-container').classList.remove('dragover');
            });
            item.addEventListener('click', () => {
                if (!patchCanvas) return;
                patchCanvas.addBlock(type);
            });
            cat.appendChild(item);
        }
        bar.appendChild(cat);
    }
}

function bindCanvasDrop() {
    const container = $('canvas-container');
    container.addEventListener('dragover', (e) => {
        if (!dragType && !(e.dataTransfer && [...(e.dataTransfer.types || [])].includes('text/plain'))) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        container.classList.add('dragover');
    });
    container.addEventListener('dragleave', (e) => {
        if (!container.contains(e.relatedTarget)) container.classList.remove('dragover');
    });
    container.addEventListener('drop', (e) => {
        e.preventDefault();
        container.classList.remove('dragover');
        let type = dragType;
        try { type = e.dataTransfer.getData('text/plain') || type; } catch (err) { /* ignore */ }
        dragType = null;
        if (type && BLOCKS[type] && type !== 'out' && patchCanvas) {
            patchCanvas.addBlock(type, e.clientX, e.clientY);
        }
    });
}

// ------------------------------------------------------------------ shortcuts

function bindShortcuts() {
    window.addEventListener('keydown', (e) => {
        // Escape always closes the topmost layer
        if (e.key === 'Escape') {
            if (modalOpen) { e.preventDefault(); closeModal(); return; }
            if (top.starterMenu && !top.starterMenu.hidden) { closeStarterMenu(); return; }
            if (patchCanvas) patchCanvas.hideContextMenu();
            if (isTyping(e)) { e.target.blur(); return; }
            store.clearSelection();
            return;
        }
        if (isTyping(e)) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && !e.altKey) {
            const k = e.key.toLowerCase();
            if (k === 'z') {
                e.preventDefault();
                if (e.shiftKey) store.redo(); else store.undo();
                return;
            }
            if (k === 'y') { e.preventDefault(); store.redo(); return; }
            return;
        }
        if (modalOpen) return;
        if (e.code === 'Space') {
            e.preventDefault();
            if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
            audio.togglePlay();
            return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (patchCanvas && (store.selectedNodeId || store.selectedWire >= 0)) {
                e.preventDefault();
                patchCanvas.deleteSelected();
            }
        }
    });
}

// ------------------------------------------------------------------ resizable panels

const LS_DOCK_H = 'god_pulse_dock_h';
const LS_SIDEBAR_W = 'god_pulse_sidebar_w';
const DEFAULT_DOCK_H = 326;
const DEFAULT_SIDEBAR_W = 190;
const MIN_DOCK_H = 200;

const layoutPrefs = { dockH: DEFAULT_DOCK_H, sidebarW: DEFAULT_SIDEBAR_W };

function readPref(key, fallback) {
    try {
        const v = parseFloat(localStorage.getItem(key));
        return Number.isFinite(v) ? v : fallback;
    } catch (err) { return fallback; }
}
function writePref(key, v) {
    try { localStorage.setItem(key, String(v)); } catch (err) { /* ignore */ }
}
function clampDockH(h) {
    const max = Math.max(MIN_DOCK_H, window.innerHeight - 280);
    return clamp(Math.round(h), MIN_DOCK_H, max);
}
function clampSidebarW(w) {
    return clamp(Math.round(w), 136, Math.min(360, Math.round(window.innerWidth * 0.4)));
}
function applyDockH(h) {
    layoutPrefs.dockH = clampDockH(h);
    document.documentElement.style.setProperty('--dock-h', layoutPrefs.dockH + 'px');
    if (patchCanvas) patchCanvas.resize();
    const handle = document.getElementById('dock-resize');
    if (handle) handle.title = `Drag up/down to resize the timeline & editor (${layoutPrefs.dockH}px) · double-click to reset`;
}
function applySidebarW(w) {
    layoutPrefs.sidebarW = clampSidebarW(w);
    document.documentElement.style.setProperty('--sidebar-w', layoutPrefs.sidebarW + 'px');
    if (patchCanvas) patchCanvas.resize();
}

function bindSplitter(handle, mode, getSize, setSize, reset, save) {
    if (!handle) return;
    handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const start = mode === 'ns' ? e.clientY : e.clientX;
        const startSize = getSize();
        try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        document.body.classList.add('is-resizing');
        document.body.style.cursor = mode === 'ns' ? 'ns-resize' : 'ew-resize';
        handle.classList.add('dragging');
        let moved = false;
        let cur = startSize;
        const onMove = (ev) => {
            const d = (mode === 'ns' ? ev.clientY : ev.clientX) - start;
            if (Math.abs(d) > 1) moved = true;
            cur = mode === 'ns' ? startSize - d : startSize + d;
            setSize(cur);
        };
        const onUp = () => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            document.body.classList.remove('is-resizing');
            document.body.style.cursor = '';
            handle.classList.remove('dragging');
            try { handle.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            if (moved) save(cur);
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
    });
    handle.addEventListener('dblclick', () => {
        reset();
        store.emit('toast', mode === 'ns' ? 'Timeline height reset' : 'Block list width reset');
        save(mode === 'ns' ? layoutPrefs.dockH : layoutPrefs.sidebarW);
    });
}

function initSplitters() {
    applyDockH(readPref(LS_DOCK_H, DEFAULT_DOCK_H));
    applySidebarW(readPref(LS_SIDEBAR_W, DEFAULT_SIDEBAR_W));

    bindSplitter(
        document.getElementById('sidebar-resize'), 'ew',
        () => document.getElementById('sidebar').getBoundingClientRect().width,
        (w) => applySidebarW(w),
        () => applySidebarW(DEFAULT_SIDEBAR_W),
        () => writePref(LS_SIDEBAR_W, layoutPrefs.sidebarW)
    );
    bindSplitter(
        document.getElementById('dock-resize'), 'ns',
        () => document.getElementById('dock').getBoundingClientRect().height,
        (h) => applyDockH(h),
        () => applyDockH(DEFAULT_DOCK_H),
        () => writePref(LS_DOCK_H, layoutPrefs.dockH)
    );

    window.addEventListener('resize', () => {
        applyDockH(layoutPrefs.dockH);
        applySidebarW(layoutPrefs.sidebarW);
    });
}

// ------------------------------------------------------------------ clock loop

function clockLoop(now) {
    const dt = Math.min(0.25, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    if (audio.isRunning) elapsed += dt;
    setClock(formatClock(elapsed), audio.isRunning || elapsed > 0);
    requestAnimationFrame(clockLoop);
}

// ------------------------------------------------------------------ startup

function init() {
    // load autosave or fall back to the first starter
    if (!store.loadAutosave()) {
        store.song = JSON.parse(JSON.stringify(PRESETS[0]));
    }

    buildClock();
    resetElapsed();
    buildSidebar();
    bindTopBar();
    bindCanvasDrop();
    bindShortcuts();

    initRecord();
    initCanvas();
    initTimeline();
    initSplitters();
    initMidi();

    syncTop();
    updateTransportUI({ playing: false });
    updateVfdStatic();
    store.emit('rec', { recording: recorder.recording, wanted: recorder.wanted });

    // first fit once layout has settled
    requestAnimationFrame(() => {
        if (patchCanvas) { patchCanvas.resize(); patchCanvas.fit(); patchCanvas.markDirty(); }
    });

    requestAnimationFrame(clockLoop);

    window.__gp = { store, audio, midi, recorder, get elapsed() { return elapsed; } };
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
