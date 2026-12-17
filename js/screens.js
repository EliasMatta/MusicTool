// js/screens.js - The small display on each block. Dot-matrix readouts with unlit dots faintly visible.
// Every screen animates on its own while the tool sits idle, and runs faster / brighter
// with live markers while the song plays.

export const COLORS = {
    red: '#ff2612',
    amber: '#ff9a1a',
    green: '#1ff0a2',
    violet: '#ab8fff',
    white: '#fff3ea',
    black: '#000000',
    panelBg: '#120303'
};

const TAU = Math.PI * 2;

function hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Cached unlit dot matrix (off-black panel, faint unlit dots, centre guide line).
const dotBgCache = new Map();
function dotBg(w, h, color) {
    const W = Math.max(2, Math.round(w)), H = Math.max(2, Math.round(h));
    const key = W + 'x' + H + ':' + color;
    let cv = dotBgCache.get(key);
    if (!cv) {
        if (dotBgCache.size > 96) dotBgCache.clear();
        cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const c = cv.getContext('2d');
        c.fillStyle = 'rgba(0,0,0,0.72)';
        c.fillRect(0, 0, W, H);
        c.fillStyle = hexToRgba(color, 0.13);
        for (let y = 4; y < H - 1; y += 4) {
            for (let x = 4; x < W - 1; x += 4) c.fillRect(x - 1, y - 1, 2, 2);
        }
        c.strokeStyle = hexToRgba(color, 0.08);
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(0, Math.round(H / 2) + 0.5);
        c.lineTo(W, Math.round(H / 2) + 0.5);
        c.stroke();
        dotBgCache.set(key, cv);
    }
    return cv;
}

// Faint unlit dot matrix + lit dot helper.
function withDots(ctx, w, h, color, drawLit) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.drawImage(dotBg(w, h, color), 0, 0, Math.round(w), Math.round(h));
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

function lfoShape(shape, phase) {
    const f = phase - Math.floor(phase);
    if (shape === 'TRI') return 1 - 4 * Math.abs(f - 0.5);
    if (shape === 'SQUARE') return f < 0.5 ? 1 : -1;
    if (shape === 'SAW') return 2 * f - 1;
    return Math.sin(TAU * f);
}

function arpValue(mode, u, seed) {
    if (mode === 'Up') return u;
    if (mode === 'Down') return 1 - u;
    if (mode === 'Random') return seeded(seed)();
    return u < 0.5 ? u * 2 : 2 - u * 2; // Up-Down
}

// Playhead in the display for the current pattern, if this block is sounding.
function playhead(state) {
    if (!state?.playing || !state.sectionMatches) return -1;
    return state.stepInPat ?? -1;
}

export function drawBlockScreen(ctx, node, w, h, state = {}) {
    const type = node.type;
    const color = state.color || COLORS.green;
    const p = node.params || {};
    const time = state.time ?? 0;
    const ph = playhead(state);
    const live = !!(state.live ?? state.playing);
    const act = clamp01(state.activity ?? 0);
    const energy = clamp01(state.energy ?? (live ? 0.6 : 0.25));
    const moving = live ? 1 : 0.45;           // idle still moves, just slower
    const seed = hashStr(node.id);
    const boost = 0.86 + 0.2 * act;            // dots brighten on a hit

    withDots(ctx, w, h, color, (dot) => {
        const mid = h / 2;
        switch (type) {
            case 'pulse': {
                const width = clamp(p.width ?? 0.5, 0.05, 0.95);
                const amp = (h / 2 - 6) * (live ? 0.74 + energy * 0.26 : 0.6 + 0.08 * Math.sin(time * 1.6));
                const period = Math.max(16, w / 5.5);
                const shift = time * (live ? 34 : 12);
                for (let x = 4; x < w - 2; x += 2) {
                    const t = ((((x + shift) % period) + period) % period) / period;
                    const y = t < width ? mid - amp : mid + amp;
                    dot(x, y, 1 * boost);
                    dot(x, mid - amp + 2, 0.42);
                    dot(x, mid + amp - 2, 0.42);
                    if (Math.abs(t - width) < 0.035) for (let yy = mid - amp; yy <= mid + amp; yy += 4) dot(x, yy, 0.85);
                }
                // travelling white crest scanner
                const mx = 4 + (((time * (live ? 52 : 16)) % (w - 8)) + (w - 8)) % (w - 8);
                for (let y = 6; y < h - 4; y += 4) dot(mx, y, 0.32, COLORS.white);
                break;
            }
            case 'wave': {
                const table = node.data?.table || [];
                const off = Math.round(p.table ?? 0);
                const amp = (h - 12) / 2 * (0.58 + 0.42 * energy);
                const shift = time * (live ? 8.5 : 2.6);
                const n = 26;
                for (let i = 0; i < n; i++) {
                    const u = i / (n - 1);
                    const fi = ((u * 32 + shift) % 32 + 32) % 32;
                    const i0 = Math.floor(fi), f = fi - i0;
                    const v0 = table[(((i0 + off) % 32) + 32) % 32] ?? 8;
                    const v1 = table[(((i0 + 1 + off) % 32) + 32) % 32] ?? 8;
                    const v = (v0 + (v1 - v0) * f) / 15 - 0.5;
                    const x = 4 + u * (w - 8);
                    const y = mid - v * amp * 1.15;
                    dot(x, y, 1 * boost, live && energy > 0.5 ? COLORS.white : color);
                    dot(x, mid - v * amp * 0.45, 0.34);
                }
                const mx = 4 + (((time * (live ? 34 : 10)) % (w - 8)) + (w - 8)) % (w - 8);
                for (let y = 5; y < h - 4; y += 4) dot(mx, y, 0.36, COLORS.white);
                break;
            }
            case 'noise': {
                const rnd = seeded(seed + Math.floor(time * (live ? 16 : 4)) * 131);
                const mode = p.mode || 'Snare';
                const density = (['Hat', 'Hiss', 'Metal', 'Crackle'].includes(mode) ? 0.65 : 0.4) * (0.55 + 0.45 * energy);
                for (let x = 4; x < w - 2; x += 3) {
                    const env = (mode === 'Kick' || mode === '808') ? Math.exp(-(x / w) * 4) * (0.7 + 0.3 * Math.sin(time * (live ? 9 : 3))) : 1;
                    for (let k = 0; k < 5; k++) {
                        const r = rnd();
                        if (r < density * env) dot(x + (rnd() * 2 | 0) * 2, 4 + rnd() * (h - 8), 0.35 + rnd() * 0.6);
                    }
                }
                break;
            }
            case 'bass': {
                const period = 26 + (1 - (p.tone ?? 0.5)) * 16;
                const amp = (h / 2 - 7) * (0.5 + 0.5 * energy) * (0.7 + (p.cutoff ?? 0.7) * 0.3);
                const shift = time * (live ? 150 : 42);
                for (let x = 4; x < w - 2; x += 2) {
                    const y = mid + Math.sin(((x + shift) / period) * TAU) * amp;
                    dot(x, y, 1 * boost);
                    dot(x, y - 2, 0.42);
                    dot(x, y + 2, 0.42);
                }
                break;
            }
            case 'break': {
                const slices = node.data?.slices || [];
                const cols = 32;
                const scanning = ph >= 0 ? Math.floor(ph) % 16 : Math.floor((time * 3.2) % 16);
                for (let i = 0; i < cols; i++) {
                    const si = Math.floor((i / cols) * 16);
                    const sv = slices[si] ?? 0;
                    const live10 = 0.86 + 0.14 * Math.sin(time * 5 + si * 0.9);
                    const hgt = (0.25 + ((sv * 37) % 10) / 13) * live10;
                    const hit = si === scanning;
                    for (let k = 0; k < Math.floor(hgt * (h / 8)); k++) {
                        const x = 4 + (i / (cols - 1)) * (w - 8);
                        const y = mid - k * 4;
                        dot(x, y, hit ? 1 : 0.68 * boost, hit && k === 0 ? COLORS.white : color);
                        dot(x, 2 * mid - y, hit ? 1 : 0.68 * boost, hit && k === 0 ? COLORS.white : color);
                    }
                    if (hit && i % 2 === 0) dot(4 + (i / (cols - 1)) * (w - 8), 4, 0.95, COLORS.white);
                }
                break;
            }
            case 'synth': {
                const period = w / 3.2;
                const amp = (h / 2 - 7) * (0.45 + 0.55 * energy);
                const shift = time * (live ? 130 : 38);
                for (let x = 4; x < w - 2; x += 2) {
                    const y = mid - Math.sin(((x + shift) / period) * Math.PI * 2) * amp * 0.85
                        - Math.sin(((x + shift * 1.7) / (period * 0.5)) * Math.PI * 2) * amp * 0.14;
                    dot(x, y, 1 * boost);
                    dot(x, y - 2, 0.38);
                    dot(x, y + 2, 0.38);
                }
                break;
            }
            case 'pad': {
                const shift = time * (live ? 26 : 8);
                for (let strand = 0; strand < 4; strand++) {
                    const base = mid - 9 + strand * 6;
                    const period = w / (1.1 + strand * 0.12);
                    const a = (2.5 + strand * 0.6) * (0.55 + 0.45 * energy);
                    for (let x = 4; x < w - 2; x += 2) {
                        const y = base + Math.sin(((x + shift * (1 + strand * 0.35)) / period) * Math.PI * 2 + strand * 1.3) * a;
                        dot(x, y, 0.55 + strand * 0.12 + 0.1 * act);
                    }
                }
                break;
            }
            case 'flute': case 'kazoo': case 'harmonica': {
                const period = 18;
                const shift = time * (live ? 76 : 24);
                const amp = (h / 2 - 9) * (0.5 + 0.5 * energy);
                for (let x = 4; x < w - 2; x += 2) {
                    const y = mid + Math.sin(((x + shift) / period) * Math.PI * 2) * amp;
                    dot(x, y, 1 * boost);
                    dot(x, mid, 0.2);
                }
                const mx = 4 + (((time * (live ? 56 : 18)) % (w - 8)) + (w - 8)) % (w - 8);
                dot(mx, mid + Math.sin(((mx + shift) / period) * Math.PI * 2) * amp, 1, COLORS.white);
                dot(mx - 2, mid + Math.sin(((mx - 2 + shift) / period) * Math.PI * 2) * amp, 0.7, COLORS.white);
                dot(mx + 2, mid + Math.sin(((mx + 2 + shift) / period) * Math.PI * 2) * amp, 0.7, COLORS.white);
                break;
            }
            case 'pianoroll': {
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
                const ghost = ph < 0;
                const curStep = ghost ? ((time * 14) % len16) : ph;
                const curCol = Math.floor((curStep / len16) * cols);
                for (let c = 0; c < cols; c++) {
                    const x = 4 + (c / (cols - 1)) * (w - 8);
                    const now = c === curCol;
                    for (let r = 0; r < rows; r++) {
                        const y = 4 + (r / (rows - 1)) * (h - 8);
                        const on = lit.has(c + ':' + r);
                        if (on) dot(x, y, (now ? 1 : 0.82 + 0.1 * act), now ? COLORS.white : color);
                        else if (now) dot(x, y, ghost ? 0.24 : 0.42, COLORS.white);
                    }
                }
                break;
            }
            case 'steps': {
                const steps = node.data?.steps || [];
                const cols = 32;
                const ghost = ph < 0;
                const curStep = ghost ? ((time * 12) % 16) : ph;
                const cur = Math.floor((curStep / 16) * cols);
                for (let c = 0; c < cols; c++) {
                    const si = Math.floor((c / cols) * 16);
                    const on = steps[si]?.[0];
                    const vel = steps[si]?.[2] ?? 0.8;
                    const x = 4 + (c / (cols - 1)) * (w - 8);
                    const top = on ? mid - (4 + vel * (h / 2 - 10)) : mid + 8;
                    const pulse = on ? (si % 4 === 0 ? 0.82 : 0.6) + 0.18 * (0.5 + 0.5 * Math.sin(time * 5 + si * 1.1)) : 0.16;
                    const isNow = c === cur;
                    for (let y = mid + 8; y >= top; y -= 4) {
                        dot(x, y, isNow && on ? 1 : pulse, isNow && on ? COLORS.white : color);
                    }
                    if (isNow && !on) for (let y = 6; y < h - 4; y += 4) dot(x, y, ghost ? 0.22 : 0.36, COLORS.white);
                    if (isNow && ghost && on) { dot(x, 4, 0.7, COLORS.white); dot(x, h - 4, 0.7, COLORS.white); }
                }
                break;
            }
            case 'arp': {
                const mode = p.mode || 'Up-Down';
                const cols = 24;
                let prev = null;
                for (let c = 0; c < cols; c++) {
                    const u = c / (cols - 1);
                    const v = arpValue(mode, u, seed + c * 17);
                    const x = 4 + u * (w - 8);
                    const y = h - 6 - v * (h - 12);
                    const glowA = 0.72 + 0.28 * Math.sin(time * 4 - u * 7);
                    dot(x, y, glowA);
                    if (prev) {
                        const stepsN = Math.ceil(Math.abs(x - prev[0]) / 4);
                        for (let k = 1; k < stepsN; k++) {
                            dot(prev[0] + (x - prev[0]) * k / stepsN, prev[1] + (y - prev[1]) * k / stepsN, 0.3);
                        }
                    }
                    prev = [x, y];
                }
                // travelling marker rides the arpeggio
                const mk = ph >= 0 ? ((ph % 16) / 16) : ((time * 0.45) % 1);
                const vM = arpValue(mode, mk, seed + Math.floor(mk * (cols - 1)) * 17);
                const mx = 4 + mk * (w - 8), my = h - 6 - vM * (h - 12);
                dot(mx, my, 1, COLORS.white);
                dot(mx - 2, my, 0.75, COLORS.white);
                dot(mx + 2, my, 0.75, COLORS.white);
                dot(mx, my - 2, 0.55, COLORS.white);
                dot(mx, my + 2, 0.55, COLORS.white);
                break;
            }
            case 'keys': case 'chord': {
                // static keyboard rows
                for (let r = 0; r < 2; r++) {
                    for (let c = 0; c < 16; c++) {
                        if (c % 2 === 1 && (c === 3 || c === 7 || c === 11 || c === 15)) continue;
                        const x = 5 + c * ((w - 10) / 15);
                        const y = 8 + r * ((h - 16) / 2);
                        dot(x, y, 0.3 + 0.08 * Math.sin(time * 2 + c * 0.5 + r));
                    }
                }
                // chord shape walks through the scale so the display keeps moving when idle
                const walk = Math.floor(time * (live ? 6 : 1.8));
                const baseDeg = Math.round(p.root ?? p.degree ?? 0);
                const deg = baseDeg + walk;
                for (const iv of [0, 2, 4]) {
                    const idx = (((deg + iv) * 2) % 16 + 16) % 16;
                    const x = 5 + idx * ((w - 10) / 15);
                    dot(x, mid - 5, 0.95, COLORS.amber);
                    dot(x, mid + 5, 0.95, COLORS.amber);
                    dot(x, mid - 1, 0.55, COLORS.amber);
                }
                const rootIdx = ((deg * 2) % 16 + 16) % 16;
                const rx = 5 + rootIdx * ((w - 10) / 15);
                dot(rx, mid, 1, COLORS.white);
                dot(rx, mid - 9, 0.7, COLORS.white);
                dot(rx, mid + 9, 0.7, COLORS.white);
                break;
            }
            case 'lfo': {
                const shape = p.shape || 'SINE';
                const rate = clamp(p.rate ?? 2, 0.1, 20);
                const shift = time * Math.max(0.6, rate) * (live ? 16 : 9);
                for (let x = 4; x < w - 2; x += 2) {
                    const v = lfoShape(shape, ((x + shift - 4) / (w - 8)) * 2);
                    const y = mid - v * (h / 2 - 8) * (0.7 + 0.3 * energy);
                    dot(x, y, 1);
                    dot(x, mid - v * (h / 2 - 8) * 0.3, 0.3);
                }
                const curV = lfoShape(shape, time * rate);
                const cy = mid - curV * (h / 2 - 8) * (0.7 + 0.3 * energy);
                dot(w - 10, cy, 1, COLORS.white);
                dot(w - 14, cy, 0.7, COLORS.white);
                dot(8, cy, 0.5, COLORS.white);
                break;
            }
            case 'envelope': {
                const a = Math.min(0.4, (p.attack ?? 0.05) * 0.3 + 0.03);
                const cycle = ph >= 0 ? ((ph % 16) / 16) : ((time * (live ? 0.9 : 0.55)) % 1);
                for (let x = 4; x < w - 2; x += 2) {
                    const u = (x - 4) / (w - 8);
                    const v = u < a ? u / a : Math.exp(-((u - a) * 3.2));
                    const y = h - 6 - v * (h - 12);
                    const lit = u <= cycle + 0.015;
                    const head = lit && u > cycle - 0.06;
                    dot(x, y, lit ? 1 : 0.3, head ? COLORS.white : color);
                }
                const cu = cycle;
                const cv = cu < a ? cu / a : Math.exp(-((cu - a) * 3.2));
                const cx = 4 + cu * (w - 8), cy = h - 6 - cv * (h - 12);
                dot(cx, cy, 1, COLORS.white);
                dot(cx, cy - 4, 0.6, COLORS.white);
                for (let y = 6; y < h - 4; y += 4) dot(cx, y, 0.16, COLORS.white);
                break;
            }
            case 'random': {
                const rate = clamp(p.rate ?? 2, 0.25, 16);
                const tt = time * (live ? Math.max(2, rate) : 1.7);
                const b0 = Math.floor(tt), f = tt - b0;
                const sm = f * f * (3 - 2 * f);
                const r0 = seeded(seed + b0 * 7919), r1 = seeded(seed + (b0 + 1) * 7919);
                const cur = Math.floor((time * (live ? 10 : 5)) % 16);
                for (let c = 0; c < 16; c++) {
                    const v0 = r0(), v1 = r1();
                    const v = v0 + (v1 - v0) * sm;
                    const x = 5 + c * ((w - 10) / 15);
                    const y = h - 6 - v * (h - 12);
                    dot(x, y, 0.95, c === cur ? COLORS.white : color);
                    dot(x, mid, 0.22);
                    for (let yy = y + 4; yy <= h - 6; yy += 4) dot(x, yy, 0.2);
                }
                break;
            }
            case 'pitchslide': {
                for (let x = 4; x < w - 2; x += 2) {
                    const u = (x - 4) / (w - 8);
                    const y = h - 6 - u * u * (h - 12);
                    dot(x, y, 0.86 + 0.14 * Math.sin(time * 4 - u * 6));
                    dot(x, mid + (y - mid) * 0.25, 0.22);
                }
                const mk = ph >= 0 ? ((ph % 16) / 16) : ((time * 0.55) % 1);
                const mx = 4 + mk * (w - 8), my = h - 6 - mk * mk * (h - 12);
                dot(mx, my, 1, COLORS.white);
                dot(mx - 2, my - 2, 0.7, COLORS.white);
                dot(mx + 2, my + 1, 0.7, COLORS.white);
                dot(mx - 4, my - 5, 0.45, COLORS.white);
                for (let x = 4; x < w - 2; x += 4) dot(x, h - 4, 0.35);
                break;
            }
            case 'filter': {
                const base = 0.3 + (p.cutoff ?? 0.6) * 0.6;
                const cut = clamp(base + 0.15 * Math.sin(time * (live ? 1.5 : 0.85) + 0.6), 0.08, 0.97);
                const res = p.res ?? 0.3;
                for (let x = 4; x < w - 2; x += 2) {
                    const u = (x - 4) / (w - 8);
                    let v = 1 / (1 + Math.pow(u / cut, 6));
                    v += res * 0.35 * Math.exp(-Math.pow((u - cut) / 0.05, 2)) * (0.7 + 0.3 * Math.sin(time * 6));
                    const y = h - 6 - clamp(v, 0, 1.25) * (h - 12);
                    dot(x, y, 0.95);
                }
                const mx = 4 + cut * (w - 8);
                for (let y = 5; y < h - 4; y += 4) dot(mx, y, 0.42, COLORS.white);
                dot(mx, 4, 0.8, COLORS.white);
                break;
            }
            case 'delay': {
                const fb = 0.35 + (p.feedback ?? 0.4) * 0.6;
                const taps = [0.12, 0.3, 0.48, 0.66, 0.84];
                const beatIdx = Math.floor(time * (live ? 4.5 : 1.6) * 2) % taps.length;
                taps.forEach((u, i) => {
                    const x = 4 + u * (w - 8);
                    const wave = 0.62 + 0.38 * Math.sin(time * (live ? 5 : 2.2) - i * 0.95);
                    const a = Math.pow(fb, i) * wave;
                    const hh = (h / 2 - 6) * Math.max(0.08, a);
                    for (let y = mid - hh; y <= mid + hh; y += 4) {
                        dot(x, y, 0.35 + 0.6 * Math.abs(a), i === beatIdx ? COLORS.white : color);
                    }
                    dot(x, mid, 0.5, COLORS.white);
                });
                break;
            }
            case 'reverb': {
                const mix = p.mix ?? 0.35;
                const quantum = Math.floor(time * (live ? 10 : 4));
                for (let x = 4; x < w - 2; x += 3) {
                    const u = (x - 4) / (w - 8);
                    const env = Math.exp(-u * (4.5 - (p.length ?? 0.6) * 2.5));
                    for (let k = 0; k < 3; k++) {
                        const r = seeded(seed + x * 7 + k * 101 + quantum * 977)();
                        if (r < env * (0.55 + mix)) {
                            dot(x, 6 + seeded(seed + k * 13 + x + quantum * 131)() * (h - 12), 0.35 + env * 0.65);
                        }
                    }
                }
                for (let k = 0; k < 6; k++) {
                    const sx = 5 + ((k * 53 + time * (18 + k * 4)) % (w - 10));
                    const sy = 6 + ((k * 29 + time * (11 + k * 3)) % (h - 12));
                    dot(sx, sy, 0.65, COLORS.white);
                }
                break;
            }
            case 'drive': {
                const breath = 0.7 + 0.3 * Math.sin(time * (live ? 5 : 2.1));
                const driveAmt = 1 + (p.gain ?? 0.5) * 5 * (0.78 + 0.22 * Math.sin(time * (live ? 3.2 : 1.3) + 1));
                for (let x = 4; x < w - 2; x += 2) {
                    const u = ((x - 4) / (w - 8)) * 4 - 2;
                    const v = Math.tanh(u * driveAmt) / Math.tanh(driveAmt);
                    const y = mid - Math.sin(u * Math.PI) * (h / 2 - 8) * v * breath;
                    dot(x, y, 0.95);
                    dot(x, mid - y * 0.35 - mid * 0.65, 0.24);
                }
                const mx = 4 + (((time * (live ? 44 : 14)) % (w - 8)) + (w - 8)) % (w - 8);
                for (let y = 5; y < h - 4; y += 4) dot(mx, y, 0.25, COLORS.white);
                break;
            }
            case 'bitcrush': {
                const bits = Math.max(1, Math.round(p.bits ?? 6));
                const levels = Math.pow(2, bits - 1);
                const shift = time * (live ? 3.4 : 1.15);
                for (let x = 4; x < w - 2; x += 2) {
                    const ang = ((x - 4) / (w - 8)) * Math.PI * 4 + shift;
                    const s = Math.round(Math.sin(ang) * levels) / levels;
                    const y = mid - s * (h / 2 - 8) * (0.7 + 0.3 * energy);
                    dot(x, y, 1);
                }
                for (let y = 6; y < h - 4; y += 8) dot(w - 5, y, 0.3);
                break;
            }
            default: {
                for (let x = 4; x < w - 2; x += 4) dot(x, mid, 0.6);
            }
        }
    });
}
