// server.js - Local server for 神脈 / GOD PULSE. Plain Node, no dependencies.
// Serves the app and stores the user's saved songs in songs/.

import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1';
const SONGS_DIR = path.join(__dirname, 'songs');
const MAX_BODY = 8 * 1024 * 1024; // 8 MB is plenty for a song file

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg'
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
}

function sendJson(res, status, obj) {
    send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
}

function safeSongFile(name) {
    let base = String(name || '').trim().replace(/\.json$/i, '');
    base = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').replace(/^\.+/, '').replace(/\.+$/, '').trim();
    if (!base) base = 'song';
    if (base.length > 80) base = base.slice(0, 80);
    return base + '.json';
}

function readBody(req, limit = MAX_BODY) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (c) => {
            size += c.length;
            if (size > limit) {
                reject(Object.assign(new Error('Body too large'), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', (e) => reject(e));
    });
}

function describeSong(file, fullPath) {
    const info = { file, name: file.replace(/\.json$/i, ''), bpm: null, keyLabel: '', modified: null };
    try {
        const st = fs.statSync(fullPath);
        info.modified = st.mtimeMs;
        const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        if (data && typeof data === 'object') {
            if (typeof data.name === 'string' && data.name.trim()) info.name = data.name.trim();
            if (typeof data.bpm === 'number') info.bpm = Math.round(data.bpm);
            if (data.key && typeof data.key.root === 'number' && typeof data.key.scale === 'string') {
                const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
                info.keyLabel = `${names[((data.key.root % 12) + 12) % 12]} ${data.key.scale.toUpperCase()}`;
            }
        }
    } catch (e) { /* leave defaults for unreadable files */ }
    return info;
}

async function handleApi(req, res, pathname) {
    // /api/songs
    if (pathname === '/api/songs') {
        if (req.method === 'GET') {
            let files = [];
            try {
                fs.mkdirSync(SONGS_DIR, { recursive: true });
                files = fs.readdirSync(SONGS_DIR).filter(f => f.toLowerCase().endsWith('.json'));
            } catch (e) {
                return sendJson(res, 500, { error: 'Could not read songs/' });
            }
            const songs = files.map(f => describeSong(f, path.join(SONGS_DIR, f)));
            songs.sort((a, b) => (b.modified || 0) - (a.modified || 0) || a.name.localeCompare(b.name));
            return sendJson(res, 200, { songs });
        }
        if (req.method === 'POST') {
            let body;
            try {
                body = JSON.parse(await readBody(req));
            } catch (e) {
                return sendJson(res, e.status || 400, { error: e.status === 413 ? 'Song file too large' : 'Expected JSON' });
            }
            const song = body && body.song;
            if (!song || typeof song !== 'object' || !Array.isArray(song.nodes) || !Array.isArray(song.wires)) {
                return sendJson(res, 400, { error: 'That is not a song' });
            }
            const name = (typeof body.name === 'string' && body.name.trim()) || (typeof song.name === 'string' && song.name.trim()) || 'Untitled';
            const file = safeSongFile(name);
            try {
                fs.mkdirSync(SONGS_DIR, { recursive: true });
                const fullPath = path.join(SONGS_DIR, file);
                const out = JSON.parse(JSON.stringify(song));
                out.name = name;
                fs.writeFileSync(fullPath, JSON.stringify(out, null, 2), 'utf8');
                return sendJson(res, 200, { ok: true, file, name });
            } catch (e) {
                return sendJson(res, 500, { error: 'Could not write the song file' });
            }
        }
        res.setHeader('Allow', 'GET, POST');
        return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // /api/songs/<file>
    if (pathname.startsWith('/api/songs/')) {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
        let file;
        try { file = decodeURIComponent(pathname.slice('/api/songs/'.length)); } catch (e) { return sendJson(res, 400, { error: 'Bad file name' }); }
        if (!file || file.includes('/') || file.includes('\\') || file.includes('..') || !file.toLowerCase().endsWith('.json')) {
            return sendJson(res, 400, { error: 'Bad file name' });
        }
        const fullPath = path.join(SONGS_DIR, file);
        if (path.dirname(fullPath) !== path.resolve(SONGS_DIR)) return sendJson(res, 400, { error: 'Bad file name' });
        fs.readFile(fullPath, 'utf8', (err, content) => {
            if (err) return sendJson(res, 404, { error: 'Song not found' });
            send(res, 200, content, 'application/json; charset=utf-8');
        });
        return;
    }

    return sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
    let url;
    try {
        url = new URL(req.url, `http://${HOST}:${PORT}`);
    } catch (e) {
        return send(res, 400, 'Bad request');
    }
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, 'Bad request'); }

    if (pathname.startsWith('/api/')) {
        handleApi(req, res, pathname).catch((e) => {
            console.error('API error', e);
            if (!res.headersSent) sendJson(res, 500, { error: 'Internal error' });
            else res.end();
        });
        return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
        return res.end('Method Not Allowed');
    }

    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const rootDir = path.resolve(__dirname);
    const resolved = path.resolve(rootDir, rel);
    const relToRoot = path.relative(rootDir, resolved);

    // Never serve files outside the app folder; never serve dotfiles, songs/ or node_modules.
    if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
        return send(res, 403, 'Forbidden');
    }
    const parts = relToRoot.split(path.sep);
    if (parts.some(p => p.startsWith('.')) || parts[0] === 'node_modules' || parts[0] === 'songs') {
        return send(res, 403, 'Forbidden');
    }
    const filePath = resolved;

    const ext = path.extname(filePath).toLowerCase();
    const type = MIME_TYPES[ext] || 'application/octet-stream';

    fs.stat(filePath, (err, stat) => {
        if (err) {
            return send(res, err.code === 'ENOENT' ? 404 : 500, err.code === 'ENOENT' ? '404 Not Found' : '500 Internal Server Error');
        }
        if (stat.isDirectory()) {
            const idx = path.join(filePath, 'index.html');
            return fs.readFile(idx, (e2, content) => {
                if (e2) return send(res, 404, '404 Not Found');
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end(req.method === 'HEAD' ? undefined : content);
            });
        }
        const stream = fs.createReadStream(filePath);
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-store' });
        if (req.method === 'HEAD') { stream.destroy(); return res.end(); }
        stream.on('error', () => { res.destroy(); });
        stream.pipe(res);
    });
});

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
    server.listen(PORT, HOST, () => {
        console.log(`神脈 / GOD PULSE running at http://${HOST}:${PORT}/`);
    });
}

export { server, safeSongFile, SONGS_DIR };
