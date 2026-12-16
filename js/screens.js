// js/screens.js - The small display on each block. Dot-matrix readouts with unlit dots faintly visible.

export const COLORS = {
    red: '#ff2612',
    amber: '#ff9a1a',
    green: '#1ff0a2',
    violet: '#ab8fff',
    white: '#fff3ea',
    black: '#000000',
    panelBg: '#120303'
};

function hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Faint unlit dot matrix + lit dot helper.
function withDots(ctx, w, h, color, drawLit) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(0, 0, w, h);
    // unlit dots
    ctx.fillStyle = hexToRgba(color, 0.13);
    for (let y = 4; y < h - 1; y += 4) {
        for (let x = 4; x < w - 1; x += 4) ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    // faint grid lines
    ctx.strokeStyle = hexToRgba(color, 0.08);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(h / 2) + 0.5); ctx.lineTo(w, Math.round(h / 2) + 0.5);
    ctx.stroke();
    const dot = (x, y, a = 1, c = color) => {
        if (x < 1 || y < 1 || x > w - 1 || y > h - 1) return;
        ctx.fillStyle = hexToRgba(c, a);
        ctx.fillRect(Math.round(x / 4) * 4 - 1, Math.round(y / 4) * 4 - 1, 2, 2);
    };
    drawLit(dot);
    ctx.restore();
    // frame
    ctx.strokeStyle = hexToRgba(color, 0.55);
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
}

function seeded(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

// Playhead in the display for the current pattern, if this block is sounding.
function playhead(state, node) {
    if (!state?.playing || !state.sectionMatches) return -1;
    return state.stepInPat ?? -1;
}

export function drawBlockScreen(ctx, node, w, h, state = {}) {
    const type = node.type;
    const color = state.color || COLORS.green;
    const p = node.params || {};
    const time = state.time ?? 0;
    const ph = playhead(state, node);

    withDots(ctx, w, h, color, (dot) => {
        const mid = h / 2;
        switch (type) {
            case 'pulse': {
                const width = Math.max(0.05, Math.min(0.95, p.width ?? 0.5));
                const amp = (h / 2 - 6);
                const period = Math.max(14, w / 5.5);
                const duty = period * width;
                for (let x = 4; x < w - 2; x += 2) {
                    const t = (x % period) / period;
                    const y = t < width ? mid - amp : mid + amp;
                    dot(x, y);
                    if (t < width) dot(x, mid - amp + 2, 0.5);
                    else dot(x, mid + amp - 2, 0.5);
                    if (Math.abs(t - width) < 0.03) for (let yy = mid - amp; yy <= mid + amp; yy += 4) dot(x, yy, 0.8);
                }
                break;
            }
            case 'wave': {
                const table = node.data?.table || [];
                const off = Math.round(p.table ?? 0);
                const n = 32;
                for (let i = 0; i < n; i++) {
                    const v = (table[(i + off) % 32] ?? 8) / 15;
                    const x = 4 + (i / (n - 1)) * (w - 8);
                    const y = mid - (v - 0.5) * (h - 12);
                    dot(x, y);
                    dot(x, y - 2, 0.45); dot(x, y + 2, 0.45);
                }
                break;
            }
            case 'noise': {
                const rnd = seeded(hashStr(node.id) + (state.playing ? Math.floor(time * 12) : 0));
                const mode = p.mode || 'Snare';
                const density = ['Hat', 'Hiss', 'Metal', 'Crackle'].includes(mode) ? 0.65 : 0.4;
                for (let x = 4; x < w - 2; x += 3) {
                    const env = mode === 'Kick' || mode === '808' ? Math.exp(-(x / w) * 4) : 1;
                    for (let k = 0; k < 5; k++) {
                        const r = rnd();
                        if (r < density * env) dot(x + (rnd() * 2 | 0) * 2, 4 + rnd() * (h - 8), 0.35 + rnd() * 0.6);
                    }
                }
                break;
            }
            case 'bass': {
                const period = 26 + (1 - (p.tone ?? 0.5)) * 16;
                const amp = (h / 2 - 7) * (0.65 + (p.cutoff ?? 0.7) * 0.35);
                for (let x = 4; x < w - 2; x += 2) {
                    const y = mid + Math.sin((x / period) * Math.PI * 2) * amp;
                    dot(x, y); dot(x, y - 2, 0.4); dot(x, y + 2, 0.4);
                }
                break;
            }
            case 'break': {
                const slices = node.data?.slices || [];
                const cols = 32;
                const sp = (state.stepInPat ?? 0) % 16;
                for (let i = 0; i < cols; i++) {
                    const si = Math.floor((i / cols) * 16);
                    const sv = slices[si] ?? 0;
                    const hgt = 0.25 + ((sv * 37) % 10) / 13;
                    const base = 1 + (sv % 4) * 2;
                    for (let k = 0; k < Math.floor(hgt * (h / 8)); k++) {
                        const x = 4 + (i / (cols - 1)) * (w - 8);
                        const y = mid - k * 4;
                        const live = state.playing && si === Math.floor(sp);
                        dot(x, y, live ? 1 : 0.72); dot(x, 2 * mid - y, live ? 1 : 0.72);
                    }
                    if (state.playing && si === Math.floor(sp) && i % 2 === 0) dot(4 + (i / (cols - 1)) * (w - 8), 4, 0.9, COLORS.white);
                }
                break;
            }
            case 'synth': {
                const period = w / 3.2;
                const amp = (h / 2 - 7);
                for (let x = 4; x < w - 2; x += 2) {
                    const y = mid - Math.sin(((x + time * 20) / period) * Math.PI * 2) * amp * 0.8;
                    dot(x, y); dot(x, y - 2, 0.35); dot(x, y + 2, 0.35);
                }
                break;
            }
            case 'pad': {
                for (let strand = 0; strand < 4; strand++) {
                    const base = mid - 9 + strand * 6;
                    const period = w / (1.1 + strand * 0.12);
                    const a = 2.5 + strand * 0.6;
                    for (let x = 4; x < w - 2; x += 2) {
                        const y = base + Math.sin(((x + time * (6 + strand * 2)) / period) * Math.PI * 2 + strand * 1.3) * a;
                        dot(x, y, 0.55 + strand * 0.12);
                    }
                }
                break;
            }
            case 'flute': case 'kazoo': case 'harmonica': {
                const period = 18;
                for (let x = 4; x < w - 2; x += 2) {
                    const y = mid + Math.sin((x / period) * Math.PI * 2) * (h / 2 - 9);
                    dot(x, y);
                }
                break;
            }
            case 'pianoroll': {
                // mini grid of the first 16 steps x 12 rows
                const notes = node.data?.notes || [];
                const bars = Math.max(1, node.data?.bars || 1);
                const len16 = bars * 16;
                const cols = 32, rows = 12;
                const lit = new Set();
                for (const n of notes) {
                    const col = Math.floor((n[0] / len16) * cols);
                    const lenCols = Math.max(1, Math.round((n[1] / len16) * cols));
                    const row = Math.max(0, Math.min(rows - 1, rows - 1 - Math.floor(((n[2] - 48) / 36) * rows)));
                    for (let c = col; c < col + lenCols && c < cols; c++) lit.add(c + ':' + row);
                }
                const curCol = ph >= 0 ? Math.floor((ph / len16) * cols) : -1;
                for (let c = 0; c < cols; c++) {
                    const x = 4 + (c / (cols - 1)) * (w - 8);
                    for (let r = 0; r < rows; r++) {
                        const y = 4 + (r / (rows - 1)) * (h - 8);
                        const on = lit.has(c + ':' + r);
                        const now = c === curCol || (curCol >= 0 && c === curCol + 1);
                        if (on) dot(x, y, now ? 1 : 0.85, now ? COLORS.white : color);
                        else if (now) dot(x, y, 0.35, COLORS.white);
                    }
                }
                break;
            }
            case 'steps': {
                const steps = node.data?.steps || [];
                const cols = 32;
                const cur = ph >= 0 ? Math.floor((ph / 16) * cols) : -1;
                for (let c = 0; c < cols; c++) {
                    const si = Math.floor((c / cols) * 16);
                    const on = steps[si]?.[0];
                    const vel = steps[si]?.[2] ?? 0.8;
                    const x = 4 + (c / (cols - 1)) * (w - 8);
                    const top = on ? mid - (4 + vel * (h / 2 - 10)) : mid + 8;
                    for (let y = mid + 8; y >= top; y -= 4) {
                        const isNow = c === cur;
                        const base = on ? (si % 4 === 0 ? 0.95 : 0.7) : 0.16;
                        dot(x, y, isNow && on ? 1 : base, isNow && on ? COLORS.white : (si % 4 === 0 ? color : color));
                    }
                }
                break;
            }
            case 'arp': {
                const mode = p.mode || 'Up-Down';
                const cols = 24;
                let prev = null;
                for (let c = 0; c < cols; c++) {
                    const u = c / (cols - 1);
                    let v;
                    if (mode === 'Up') v = u;
                    else if (mode === 'Down') v = 1 - u;
                    else if (mode === 'Random') v = seeded(hashStr(node.id) + c * 17)();
                    else v = u < 0.5 ? u * 2 : 2 - u * 2;
                    const x = 4 + u * (w - 8);
                    const y = h - 6 - v * (h - 12);
                    dot(x, y, 1);
                    if (prev) {
                        const stepsN = Math.ceil(Math.abs(x - prev[0]) / 4);
                        for (let k = 1; k < stepsN; k++) {
                            dot(prev[0] + (x - prev[0]) * k / stepsN, prev[1] + (y - prev[1]) * k / stepsN, 0.32);
                        }
                    }
                    prev = [x, y];
                }
                break;
            }
            case 'keys': case 'chord': {
                for (let r = 0; r < 2; r++) {
                    for (let c = 0; c < 16; c++) {
                        if (c % 2 === 1 && (c === 3 || c === 7 || c === 11 || c === 15)) continue;
                        const x = 5 + c * ((w - 10) / 15);
                        const y = 8 + r * ((h - 16) / 2);
                        dot(x, y, 0.35);
                    }
                }
                const deg = Math.round(p.root ?? p.degree ?? 0);
                for (let iv of [0, 2, 4]) {
                    const idx = ((deg + iv) * 2) % 16;
                    const x = 5 + idx * ((w - 10) / 15);
                    dot(x, mid - 4, 1, COLORS.amber);
                    dot(x, mid + 4, 1, COLORS.amber);
                }
                break;
            }
            case 'lfo': {
                const shape = p.shape || 'SINE';
                for (let x = 4; x < w - 2; x += 2) {
                    const phs = ((x - 4) / (w - 8)) * 2;
                    let v;
                    const f = phs - Math.floor(phs);
                    if (shape === 'TRI') v = 1 - 4 * Math.abs(f - 0.5);
                    else if (shape === 'SQUARE') v = f < 0.5 ? 1 : -1;
                    else if (shape === 'SAW') v = 2 * f - 1;
                    else v = Math.sin(TAU * phs);
                    const y = mid - v * (h / 2 - 8);
                    dot(x, y);
                }
                break;
            }
            case 'envelope': {
                const a = Math.min(0.4, (p.attack ?? 0.05) * 0.3 + 0.03);
                for (let x = 4; x < w - 2; x += 2) {
                    const u = (x - 4) / (w - 8);
                    let v;
                    if (u < a) v = u / a;
                    else v = Math.exp(-((u - a) * 3.2));
                    const y = h - 6 - v * (h - 12);
                    dot(x, y);
                }
                break;
            }
            case 'random': {
                const rnd = seeded(hashStr(node.id));
                for (let c = 0; c < 16; c++) {
                    const v = rnd();
                    const x = 5 + c * ((w - 10) / 15);
                    const y = h - 6 - v * (h - 12);
                    dot(x, y, 0.95);
                    dot(x, mid, 0.25);
                }
                break;
            }
            case 'pitchslide': {
                for (let x = 4; x < w - 2; x += 2) {
                    const u = (x - 4) / (w - 8);
                    const y = h - 6 - u * u * (h - 12);
                    dot(x, y);
                }
                break;
            }
            case 'heart': case 'wind': case 'butter': break;
            case 'filter': {
                // lowpass curve
                for (let x = 4; x < w - 2; x += 2) {
                    const u = (x - 4) / (w - 8);
                    const cut = 0.3 + (p.cutoff ?? 0.6) * 0.6;
                    const res = (p.res ?? 0.3);
                    let v = 1 / (1 + Math.pow(u / cut, 6));
                    v += res * 0.35 * Math.exp(-Math.pow((u - cut) / 0.05, 2));
                    const y = h - 6 - Math.min(1, v) * (h - 12);
                    dot(x, y);
                }
                break;
            }
            case 'delay': {
                const fb = 0.35 + (p.feedback ?? 0.4) * 0.6;
                const taps = [0.12, 0.3, 0.48, 0.66, 0.84];
                taps.forEach((u, i) => {
                    const x = 4 + u * (w - 8);
                    const a = Math.pow(fb, i);
                    const hh = (h / 2 - 6) * a;
                    for (let y = mid - hh; y <= mid + hh; y += 4) dot(x, y, 0.3 + a * 0.7);
                });
                break;
            }
            case 'reverb': {
                const len = 150 + (p.length ?? 0.6) * 120;
                const mix = p.mix ?? 0.35;
                for (let x = 4; x < w - 2; x += 3) {
                    const u = (x - 4) / (w - 8);
                    const env = Math.exp(-u * (4.5 - (p.length ?? 0.6) * 2.5));
                    const rnd = seeded(hashStr(node.id) + x)().valueOf();
                    for (let k = 0; k < 3; k++) {
                        if (seeded(hashStr(node.id) + x * 7 + k)() < env * (0.5 + mix)) {
                            dot(x, 6 + seeded(hashStr(node.id) + k * 13 + x)() * (h - 12), 0.35 + env * 0.65);
                        }
                    }
                }
                break;
            }
            case 'drive': {
                for (let x = 4; x < w - 2; x += 2) {
                    const u = ((x - 4) / (w - 8)) * 4 - 2;
                    const drive = 1 + (p.gain ?? 0.5) * 5;
                    const v = Math.tanh(u * drive) / Math.tanh(drive);
                    const y = mid - Math.sin(u * Math.PI) * (h / 2 - 8) * v;
                    dot(x, y);
                }
                break;
            }
            case 'bitcrush': {
                const bits = Math.max(1, Math.round(p.bits ?? 6));
                const levels = Math.pow(2, bits - 1) * 2;
                for (let x = 4; x < w - 2; x += 2) {
                    const s = Math.round(Math.sin(((x - 4) / (w - 8)) * Math.PI * 4) * levels) / levels;
                    const y = mid - s * (h / 2 - 8);
                    dot(x, y);
                }
                break;
            }
            default: {
                for (let x = 4; x < w - 2; x += 4) dot(x, mid, 0.6);
            }
        }
    });
}

const TAU = Math.PI * 2;
