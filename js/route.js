// js/route.js - Cable paths around blocks. Pure geometry.

// Returns the corner points of an orthogonal route from (x1,y1) out of a
// right-hand socket to (x2,y2) into a left-hand socket.
export function cablePoints(x1, y1, x2, y2, gap = 26) {
    if (x2 >= x1 + gap * 2 + 12) {
        // simple S route: out, across to mid, down/up, across to target
        const midX = x1 + Math.max(gap, Math.min((x2 - x1) / 2, (x2 - x1 - 24) / 2 + 12));
        // when there are several vertical runs, stagger using gap
        const mx = x1 + (x2 - x1) * 0.42;
        const pts = [
            [x1, y1], [mx - 8, y1], [mx - 8, y2], [x2, y2]
        ];
        return pts;
    }
    // target is left of source or too close: leave right, go around above/below, enter from left
    const laneX1 = x1 + gap;
    const laneX2 = x2 - gap;
    const dy = Math.abs(y2 - y1);
    const above = y2 < y1 ? (dy < 90) : (dy >= 90);
    const laneY = above ? Math.min(y1, y2) - 46 : Math.max(y1, y2) + 46;
    return [
        [x1, y1], [laneX1, y1], [laneX1, laneY], [laneX2, laneY], [laneX2, y2], [x2, y2]
    ];
}

function cornerPath(pts, r = 10) {
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
        const [px, py] = pts[i - 1];
        const [cx, cy] = pts[i];
        const [nx, ny] = pts[i + 1];
        const l1 = Math.hypot(cx - px, cy - py);
        const l2 = Math.hypot(nx - cx, ny - cy);
        const rr = Math.min(r, l1 / 2, l2 / 2);
        if (rr < 0.5) { d += ` L ${cx} ${cy}`; continue; }
        const ax = cx + (px - cx) / (l1 || 1) * rr;
        const ay = cy + (py - cy) / (l1 || 1) * rr;
        const bx = cx + (nx - cx) / (l2 || 1) * rr;
        const by = cy + (ny - cy) / (l2 || 1) * rr;
        d += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last[0]} ${last[1]}`;
    return d;
}

export function routeCable(x1, y1, x2, y2) {
    return cornerPath(cablePoints(x1, y1, x2, y2));
}

export function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Distance from a world point to a cable route.
export function distToCable(px, py, x1, y1, x2, y2) {
    const pts = cablePoints(x1, y1, x2, y2);
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
        best = Math.min(best, distToSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
    }
    return best;
}
