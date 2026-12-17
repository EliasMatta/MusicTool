// js/faces.js - Blocks whose whole body or screen is a picture of the sound
// (Wind lips, Heart, Butter, and the blown instruments). Flat facets with dark edges.

const RED = '#ff2612';
const GREEN = '#1ff0a2';
const AMBER = '#ff9a1a';
const VIOLET = '#ab8fff';
const WHITE = '#fff3ea';

function facet(ctx, pts, fill, edge = 'rgba(0,0,0,0.45)', lw = 1) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = lw; ctx.stroke(); }
}

// ------------------------------------------------------------------ WIND LIPS
export function drawLipsFace(ctx, node, fx, fy, fw, fh, state = {}) {
    const cx = fx + fw * 0.46;
    const cy = fy + fh * 0.5;
    const lw = fw * 0.66;
    const lh = fh * 0.7;
    const pucker = node.params?.pucker ?? 0.4;
    const gusts = node.params?.gusts ?? 0.5;
    const time = state.time ?? 0;
    const live = !!(state.playing ?? state.live);
    const lvl = live ? Math.max(0.3, state.level ?? 0.4) : 0.14 + 0.07 * Math.sin(time * 1.6);
    const open = pucker > 0.5 ? (pucker - 0.5) * 2 : 0;

    ctx.save();

    // ---- lower lip (base shape)
    const L = [cx - lw / 2, cy + lh * 0.02];
    const R = [cx + lw / 2, cy + lh * 0.02];
    const drawLower = () => {
        ctx.beginPath();
        ctx.moveTo(L[0], L[1]);
        ctx.bezierCurveTo(cx - lw * 0.34, cy + lh * 0.42, cx - lw * 0.2, cy + lh * 0.52, cx, cy + lh * 0.5);
        ctx.bezierCurveTo(cx + lw * 0.22, cy + lh * 0.52, cx + lw * 0.36, cy + lh * 0.4, R[0], R[1]);
        ctx.closePath();
        ctx.fillStyle = '#c8160a';
        ctx.fill();
        ctx.strokeStyle = '#4a0703';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    };
    drawLower();
    // lower lip facets (flat patches)
    facet(ctx, [[cx - lw * 0.36, cy + lh * 0.16], [cx - lw * 0.12, cy + lh * 0.2], [cx - lw * 0.08, cy + lh * 0.46], [cx - lw * 0.24, cy + lh * 0.4]], '#ee3a1c');
    facet(ctx, [[cx - lw * 0.12, cy + lh * 0.2], [cx + lw * 0.08, cy + lh * 0.2], [cx + lw * 0.04, cy + lh * 0.49], [cx - lw * 0.08, cy + lh * 0.46]], '#ff5a36');
    facet(ctx, [[cx + lw * 0.08, cy + lh * 0.2], [cx + lw * 0.34, cy + lh * 0.15], [cx + lw * 0.26, cy + lh * 0.38], [cx + lw * 0.04, cy + lh * 0.49]], '#a81208');
    facet(ctx, [[cx - lw * 0.1, cy + lh * 0.3], [cx + lw * 0.06, cy + lh * 0.3], [cx + lw * 0.03, cy + lh * 0.44], [cx - lw * 0.07, cy + lh * 0.42]], '#ff7a52', null, 0);

    // ---- mouth interior (opens as pucker passes half and while air flows)
    const gap = (0.015 + open * 0.11 + lvl * 0.025) * fh;
    ctx.beginPath();
    ctx.moveTo(cx - lw * 0.3, cy + lh * 0.02);
    ctx.quadraticCurveTo(cx, cy - gap * 1.5, cx + lw * 0.3, cy + lh * 0.02);
    ctx.quadraticCurveTo(cx, cy + gap * 1.9, cx - lw * 0.3, cy + lh * 0.02);
    ctx.closePath();
    ctx.fillStyle = '#160202';
    ctx.fill();
    if (gap > 3) {
        ctx.beginPath();
        ctx.ellipse(cx, cy + gap * 0.75, lw * 0.16, gap * 0.62, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#7c120a';
        ctx.fill();
    }

    // ---- upper lip (cupid's bow)
    const drawUpper = () => {
        ctx.beginPath();
        ctx.moveTo(L[0], L[1]);
        ctx.bezierCurveTo(cx - lw * 0.36, cy - lh * 0.1, cx - lw * 0.24, cy - lh * 0.32, cx - lw * 0.12, cy - lh * 0.34);
        ctx.bezierCurveTo(cx - lw * 0.04, cy - lh * 0.35, cx - lw * 0.02, cy - lh * 0.2, cx, cy - lh * 0.19);
        ctx.bezierCurveTo(cx + lw * 0.02, cy - lh * 0.2, cx + lw * 0.05, cy - lh * 0.36, cx + lw * 0.13, cy - lh * 0.35);
        ctx.bezierCurveTo(cx + lw * 0.26, cy - lh * 0.33, cx + lw * 0.38, cy - lh * 0.1, R[0], R[1]);
        ctx.closePath();
        ctx.fillStyle = '#d91f11';
        ctx.fill();
        ctx.strokeStyle = '#4a0703';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    };
    drawUpper();
    // upper lip facets: bright warm-white glints on the left peak like the reference
    facet(ctx, [[cx - lw * 0.37, cy - lh * 0.02], [cx - lw * 0.26, cy - lh * 0.22], [cx - lw * 0.17, cy - lh * 0.31], [cx - lw * 0.15, cy - lh * 0.08]], '#ff6f4a');
    facet(ctx, [[cx - lw * 0.15, cy - lh * 0.08], [cx - lw * 0.17, cy - lh * 0.31], [cx - lw * 0.09, cy - lh * 0.26], [cx - lw * 0.02, cy - lh * 0.17]], '#ffd9c4');
    facet(ctx, [[cx - lw * 0.02, cy - lh * 0.17], [cx + lw * 0.07, cy - lh * 0.31], [cx + lw * 0.12, cy - lh * 0.31], [cx + lw * 0.06, cy - lh * 0.13]], '#ff8a62');
    facet(ctx, [[cx + lw * 0.12, cy - lh * 0.31], [cx + lw * 0.27, cy - lh * 0.18], [cx + lw * 0.36, cy - lh * 0.02], [cx + lw * 0.16, cy - lh * 0.06]], '#a51007');
    facet(ctx, [[cx - lw * 0.28, cy - lh * 0.14], [cx - lw * 0.18, cy - lh * 0.24], [cx - lw * 0.12, cy - lh * 0.14], [cx - lw * 0.2, cy - lh * 0.06]], '#ffb094', null, 0);

    // ---- air streams (green: it is audio) blowing to the right
    const ax = cx + lw * 0.42;
    const ay = cy - fh * 0.04;
    const count = 5;
    for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        const y0 = ay - fh * 0.2 + u * fh * 0.36;
        const len = (fw * 0.26) * (0.55 + (0.45 + lvl * 0.75) * (0.7 + gusts * 0.3));
        const wob = Math.sin(time * (2 + gusts * 3) + i * 1.7) * 4 * (0.3 + gusts);
        const curl = i === 0 || i === count - 1;
        ctx.beginPath();
        ctx.moveTo(ax, y0 + wob * 0.2);
        ctx.bezierCurveTo(ax + len * 0.4, y0 - 6, ax + len * 0.65, y0 + 6, ax + len, y0 + wob);
        if (curl) {
            ctx.bezierCurveTo(ax + len + 10, y0 + wob - 8, ax + len + 16, y0 + wob + 2, ax + len + 8, y0 + wob + 7);
            ctx.bezierCurveTo(ax + len + 2, y0 + wob + 9, ax + len + 1, y0 + wob + 2, ax + len + 6, y0 + wob + 1);
        }
        ctx.strokeStyle = i === 2 ? 'rgba(31,240,162,0.95)' : `rgba(31,240,162,${live ? 0.66 : 0.42})`;
        ctx.lineWidth = i === 2 ? (live ? 2.1 : 1.6) : 1.2;
        ctx.stroke();
        // moving bright sparks along the stream
        for (let k = 0; k < 2; k++) {
            const sp = ((time * (44 + gusts * 60) * (live ? 1 : 0.45) + i * 23 + k * len * 0.5) % len);
            ctx.fillStyle = WHITE;
            ctx.globalAlpha = (k === 0 ? 0.9 : 0.5) * (live ? 1 : 0.7);
            ctx.fillRect(ax + sp, y0 + wob * (sp / len) - 1, k === 0 ? 3 : 2, k === 0 ? 3 : 2);
            ctx.globalAlpha = 1;
        }
    }

    ctx.restore();
}

// ------------------------------------------------------------------ HEART
export function drawHeartFace(ctx, node, fx, fy, fw, fh, state = {}) {
    const cx = fx + fw * 0.42;
    const cy = fy + fh * 0.44;
    const s = Math.min(fw, fh) * 0.36;
    const t = state.time ?? 0;
    const depth = node.params?.depth ?? 0.5;
    const beatRate = node.params?.rate ?? 1;
    const phase = ((t * (beatRate * 1.2)) % 1);
    const pulse = Math.exp(-phase * 4.2) * (0.06 + 0.1 * depth) * (state.playing ? 1.3 : 1);
    const sc = 1 + pulse;
    const hx = (x, y) => cx + (x - cx) * sc;

    ctx.save();
    const heartPath = () => {
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.95 * sc);
        ctx.bezierCurveTo(cx - s * 1.25 * sc, cy + s * 0.25 * sc, cx - s * 1.05 * sc, cy - s * 0.85 * sc, cx - s * 0.38 * sc, cy - s * 0.55 * sc);
        ctx.bezierCurveTo(cx - s * 0.12 * sc, cy - s * 0.42 * sc, cx, cy - s * 0.24 * sc, cx, cy - s * 0.2 * sc);
        ctx.bezierCurveTo(cx, cy - s * 0.24 * sc, cx + s * 0.12 * sc, cy - s * 0.42 * sc, cx + s * 0.38 * sc, cy - s * 0.55 * sc);
        ctx.bezierCurveTo(cx + s * 1.05 * sc, cy - s * 0.85 * sc, cx + s * 1.25 * sc, cy + s * 0.25 * sc, cx, cy + s * 0.95 * sc);
        ctx.closePath();
    };
    heartPath();
    ctx.fillStyle = '#c9190b';
    ctx.fill();
    ctx.strokeStyle = '#450703';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // flat facets
    ctx.save();
    heartPath();
    ctx.clip();
    facet(ctx, [[cx - s * 1.1, cy - s * 0.6], [cx - s * 0.3, cy - s * 0.55], [cx - s * 0.2, cy - s * 0.05], [cx - s * 1.0, cy + s * 0.15]], '#ef3a1c', null, 0);
    facet(ctx, [[cx - s * 0.85, cy - s * 0.55], [cx - s * 0.4, cy - s * 0.6], [cx - s * 0.45, cy - s * 0.35], [cx - s * 0.75, cy - s * 0.25]], '#ffb49a', null, 0);
    facet(ctx, [[cx + s * 0.1, cy - s * 0.1], [cx + s * 1.1, cy - s * 0.6], [cx + s * 1.15, cy + s * 0.3], [cx, cy + s * 0.95]], '#940d05', null, 0);
    facet(ctx, [[cx - s * 0.5, cy + s * 0.15], [cx, cy - s * 0.05], [cx + s * 0.15, cy + s * 0.4], [cx - s * 0.3, cy + s * 0.5]], '#d92412', null, 0);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.38, cy - s * 0.55); ctx.lineTo(cx - s * 0.45, cy + s * 0.1);
    ctx.moveTo(cx, cy - s * 0.2); ctx.lineTo(cx, cy + s * 0.6);
    ctx.moveTo(cx + s * 0.38, cy - s * 0.55); ctx.lineTo(cx + s * 0.45, cy + s * 0.1);
    ctx.stroke();
    ctx.restore();

    // beat rings ripple outward from the heart
    for (let k = 0; k < 2; k++) {
        const rp = ((phase + k * 0.5) % 1);
        const r = s * (1.12 + rp * 0.7);
        ctx.strokeStyle = `rgba(255,90,63,${(0.55 * (1 - rp)).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
    }

    // violet monitor line with a pulse spike, running out to the socket
    const baseY = fy + fh * 0.82;
    const x0 = fx + fw * 0.08;
    const x1 = fx + fw + 2;
    const spike = Math.max(0, 1 - phase * 2.2) * (state.playing ? 1.2 : 0.9);
    ctx.beginPath();
    ctx.moveTo(x0, baseY);
    const mid = (x0 + x1) / 2;
    ctx.lineTo(mid - 22, baseY);
    ctx.lineTo(mid - 14, baseY - 12 - spike * 12);
    ctx.lineTo(mid - 6, baseY + 8);
    ctx.lineTo(mid + 4, baseY - 4 - spike * 6);
    ctx.lineTo(mid + 12, baseY);
    ctx.lineTo(x1, baseY);
    ctx.strokeStyle = VIOLET;
    ctx.lineWidth = 2;
    ctx.shadowColor = VIOLET;
    ctx.shadowBlur = state.glow === false ? 0 : 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // amber sparks
    for (let i = 0; i < 4; i++) {
        const px = fx + fw * (0.25 + i * 0.13) + Math.sin(t * 1.4 + i) * 3;
        const py = fy + fh * 0.14 + ((t * (9 + i * 2) + i * 13) % (fh * 0.3));
        ctx.fillStyle = AMBER;
        ctx.fillRect(px, py, 2, 2);
    }
    ctx.restore();
}

// ------------------------------------------------------------------ BUTTER
export function drawButterFace(ctx, node, fx, fy, fw, fh, state = {}) {
    const cx = fx + fw * 0.5;
    const cy = fy + fh * 0.52;
    const bw = fw * 0.74;
    const bh = fh * 0.5;
    const t = state.time ?? 0;
    const fat = node.params?.fat ?? 0.6;
    const mix = node.params?.mix ?? 0.75;
    ctx.save();

    // steel wrapper plate
    const px = cx - bw / 2, py = cy - bh / 2;
    ctx.beginPath();
    ctx.moveTo(px, py); ctx.lineTo(px + bw, py); ctx.lineTo(px + bw - 8, py + bh + 10); ctx.lineTo(px + 8, py + bh + 10);
    ctx.closePath();
    ctx.fillStyle = '#5d646d';
    ctx.fill();
    ctx.strokeStyle = '#1c2026';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // brushed steel facets
    facet(ctx, [[px + 4, py + 2], [px + bw - 4, py + 2], [px + bw - 10, py + bh * 0.34], [px + 10, py + bh * 0.34]], '#7d8792', null, 0);
    facet(ctx, [[px + 10, py + bh * 0.34], [px + bw - 10, py + bh * 0.34], [px + bw - 14, py + bh + 2], [px + 14, py + bh + 2]], '#454c55', null, 0);
    ctx.fillStyle = '#232930';
    for (const [rx, ry] of [[px + 10, py + bh * 0.18], [px + bw - 10, py + bh * 0.18], [px + 16, py + bh * 0.72], [px + bw - 16, py + bh * 0.72]]) {
        ctx.beginPath(); ctx.arc(rx, ry, 2, 0, Math.PI * 2); ctx.fill();
    }

    // stick of butter sticking out over the top right
    const bx = cx - bw * 0.32, by = cy - bh * 0.86, bxw = bw * 0.78, bxh = bh * 0.62;
    // top face
    facet(ctx, [[bx, by], [bx + bxw, by + bh * 0.1], [bx + bxw - bh * 0.26, by + bh * 0.32], [bx + bh * 0.24, by + bh * 0.22]], '#ffe680', '#7a5a12', 1.2);
    // front face
    facet(ctx, [[bx + bh * 0.24, by + bh * 0.22], [bx + bxw - bh * 0.26, by + bh * 0.32], [bx + bxw - bh * 0.26, by + bh * 0.32 + bxh], [bx + bh * 0.24, by + bh * 0.22 + bxh]], '#ffc933', '#7a5a12', 1.2);
    // side face
    facet(ctx, [[bx, by], [bx + bh * 0.24, by + bh * 0.22], [bx + bh * 0.24, by + bh * 0.22 + bxh], [bx, by + bxh]], '#e3a81f', '#7a5a12', 1.2);
    // melting highlights & drips
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(bx + 8, by + 5, bxw * 0.35, 3);
    const drip = 6 + Math.sin(t * 1.5) * 3 + fat * 6;
    ctx.beginPath();
    ctx.ellipse(bx + bxw * 0.62, by + bh * 0.32 + bxh, 5, drip, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd84d';
    ctx.fill();
    ctx.strokeStyle = '#7a5a12';
    ctx.lineWidth = 1;
    ctx.stroke();

    // green wave in (thin) and out (thick), always travelling
    const live = !!state.playing;
    const speed = t * (live ? 54 : 16);
    const wy = cy + bh + 12;
    const wIn0 = fx + 2, wIn1 = cx - bw * 0.28;
    ctx.beginPath();
    for (let x = wIn0; x <= wIn1; x += 2) {
        const y = wy + Math.sin((x + speed) * 0.32) * (live ? 2.6 : 1.8);
        x === wIn0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = GREEN; ctx.lineWidth = 1.4; ctx.stroke();
    const wOut0 = cx + bw * 0.24, wOut1 = fx + fw - 2;
    ctx.beginPath();
    for (let x = wOut0; x <= wOut1; x += 2) {
        const amp = (live ? 4.6 : 2.4) + mix * 4 + fat * 2;
        const y = wy + Math.sin((x + speed) * 0.3) * amp;
        x === wOut0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = GREEN; ctx.lineWidth = 3.2; ctx.stroke();
    // white crest dot travelling along the thick wave
    const cxw = wOut0 + (((t * (live ? 70 : 22)) % Math.max(1, wOut1 - wOut0)));
    const cyw = wy + Math.sin((cxw + speed) * 0.3) * ((live ? 4.6 : 2.4) + mix * 4 + fat * 2);
    ctx.fillStyle = WHITE; ctx.fillRect(cxw - 1, cyw - 2, 3, 3);
    ctx.restore();
}

// ------------------------------------------------------------------ INSTRUMENTS
export function drawInstrumentFace(ctx, node, fx, fy, fw, fh, state = {}) {
    const cx = fx + fw / 2, cy = fy + fh / 2;
    const t = state.time ?? 0;
    ctx.save();
    const metal = (x, y, w, h, r = 6) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, '#1fa583');
        g.addColorStop(0.45, '#0e6a54');
        g.addColorStop(1, '#063a2e');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = '#04251d';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    };
    const glow = (state.glow === false) ? 0 : 7;
    const live = !!state.playing;
    const pulseSpd = live ? 1 : 0.4;
    if (node.type === 'flute') {
        const len = fw * 0.78, th = fh * 0.34;
        const x = cx - len / 2, y = cy - th / 2 - 4;
        metal(x, y, len, th, th / 2);
        // embouchure hole and finger holes
        const holes = [0.14, 0.32, 0.45, 0.58, 0.71, 0.84];
        const active = Math.floor(t * pulseSpd * 5) % 3;
        holes.forEach((u, i) => {
            const hx = x + len * u + 6;
            ctx.beginPath(); ctx.arc(hx, cy - 4, 4.2, 0, Math.PI * 2);
            ctx.fillStyle = '#041712'; ctx.fill();
            ctx.strokeStyle = 'rgba(31,240,162,0.55)'; ctx.lineWidth = 1; ctx.stroke();
            if (i === active || i === active + 3) {
                ctx.beginPath(); ctx.arc(hx, cy - 4, 2.4 + (live ? 0.5 : 0), 0, Math.PI * 2);
                ctx.fillStyle = AMBER; ctx.shadowColor = AMBER; ctx.shadowBlur = glow; ctx.fill(); ctx.shadowBlur = 0;
            }
        });
        // highlight
        ctx.fillStyle = 'rgba(255,243,234,0.3)';
        ctx.fillRect(x + 12, y + 3, len - 26, 2);
        // breath sparks drifting off the far end
        for (let k = 0; k < 4; k++) {
            const travel = ((t * pulseSpd * 42 + k * 13) % 30);
            const px = x + len + 2 + travel;
            const py = cy - 10 + Math.sin(t * 3 + k * 1.4) * 6 - travel * 0.12;
            ctx.fillStyle = k % 2 ? 'rgba(31,240,162,0.8)' : 'rgba(255,243,234,0.8)';
            ctx.fillRect(px, py, 3, 2);
        }
    } else if (node.type === 'kazoo') {
        const len = fw * 0.8, th = fh * 0.3;
        const x = cx - len / 2, y = cy - th / 2 - 2;
        // flared bell at right
        facet(ctx, [[x + len - 4, y + 2], [x + len + 16, y - 8], [x + len + 16, y + th + 8], [x + len - 4, y + th - 2]], '#0d604c', '#04251d', 1.5);
        metal(x, y, len, th, 8);
        // amber paper skin zig-zag window, buzzing on its own
        const wx = x + len * 0.3, ww = len * 0.36;
        ctx.fillStyle = 'rgba(20,8,0,0.8)';
        ctx.fillRect(wx, y + 4, ww, th - 8);
        const wob = Math.sin(t * (live ? 26 : 8)) * (live ? 2.2 : 1);
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) {
            const px = wx + 3 + (i / 10) * (ww - 6);
            const vib = Math.sin(t * (live ? 18 : 6) + i * 1.3) * 1.4;
            const py = cy - 2 + wob + vib + (i % 2 === 0 ? -1 : 1) * (th * 0.22);
            i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.strokeStyle = AMBER; ctx.lineWidth = 1.8; ctx.shadowColor = AMBER; ctx.shadowBlur = glow; ctx.stroke(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#0b0b0b';
        ctx.beginPath(); ctx.arc(x + 10, cy - 2, 5, 0, Math.PI * 2); ctx.fill();
        // bell puffs
        const bx = x + len + 18, by = cy;
        for (let k = 0; k < 3; k++) {
            const rp = ((t * pulseSpd * 0.9 + k / 3) % 1);
            ctx.strokeStyle = `rgba(31,240,162,${(0.55 * (1 - rp)).toFixed(3)})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(bx, by, 3 + rp * 12, -0.7, 0.7);
            ctx.stroke();
        }
    } else {
        // harmonica: metal comb with slots that walk on their own
        const w = fw * 0.74, h = fh * 0.44;
        const x = cx - w / 2, y = cy - h / 2 - 2;
        metal(x, y, w, h, 7);
        const n = 9;
        const active = Math.floor(t * pulseSpd * 6.5) % n;
        for (let i = 0; i < n; i++) {
            const sx = x + 10 + i * ((w - 20) / (n - 1));
            const near = i === active || i === (active + 1) % n || i === (active + n - 1) % n;
            ctx.fillStyle = i === active ? AMBER : near ? 'rgba(255,154,26,0.72)' : 'rgba(255,154,26,0.4)';
            if (i === active) { ctx.shadowColor = AMBER; ctx.shadowBlur = glow; }
            ctx.fillRect(sx - 3, y + 8, 6, h - 16);
            ctx.shadowBlur = 0;
            ctx.strokeStyle = '#03201a'; ctx.lineWidth = 1;
            ctx.strokeRect(sx - 3.5, y + 7.5, 7, h - 15);
        }
        ctx.fillStyle = 'rgba(255,243,234,0.3)';
        ctx.fillRect(x + 8, y + 3, w - 16, 2);
        // air sparks hopping across the slots
        for (let k = 0; k < 3; k++) {
            const hop = (Math.floor(t * pulseSpd * 6.5) + k * 3) % n;
            const sx = x + 10 + hop * ((w - 20) / (n - 1));
            ctx.fillStyle = 'rgba(255,243,234,0.85)';
            ctx.fillRect(sx - 1, y - 5 - Math.abs(Math.sin(t * 6 + k)) * 4, 2, 2);
        }
    }
    ctx.restore();
}

export function drawFace(ctx, node, fx, fy, fw, fh, state) {
    switch (node.type) {
        case 'wind': return drawLipsFace(ctx, node, fx, fy, fw, fh, state);
        case 'heart': return drawHeartFace(ctx, node, fx, fy, fw, fh, state);
        case 'butter': return drawButterFace(ctx, node, fx, fy, fw, fh, state);
        case 'flute': case 'kazoo': case 'harmonica': return drawInstrumentFace(ctx, node, fx, fy, fw, fh, state);
    }
}
