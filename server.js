'use strict';

// Static server + Discord proxy + full-URL OpenGraph injection
// เก็บ Webhook ไว้ใน environment variable/.env เท่านั้น (ห้ามเปิดเผยในโค้ดฝั่งเบราว์เซอร์)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8000;
const MAX_BODY_BYTES = 16 * 1024;
const WEBHOOK_FROM_SHELL = process.env.DISCORD_WEBHOOK_URL;

try {
    process.loadEnvFile(path.join(ROOT, '.env'));
} catch (_) {
    // ไม่มีไฟล์ .env ก็ใช้ env var จาก shell ได้
}

const WEBHOOK_URL = WEBHOOK_FROM_SHELL || process.env.DISCORD_WEBHOOK_URL;

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.mp3': 'audio/mpeg'
};

// กันไม่ให้ไฟล์อ่อนไหวถูกเสิร์ฟออกไปทาง URL
const DENIED_BASENAME = /^(?:\.env(?:\..*)?$|ระหัสกู้คืน|.*recovery.*|ทีละแกม\.txt$|run8000\.txt$)/i;

// กัน spam แบบง่าย ๆ ต่อ IP (10 ข้อความ/นาที)
const requestLog = new Map();
function isRateLimited(ip) {
    const now = Date.now();
    const recent = (requestLog.get(ip) || []).filter(t => now - t < 60_000);
    if (recent.length >= 10) {
        requestLog.set(ip, recent);
        return true;
    }
    recent.push(now);
    requestLog.set(ip, recent);
    return false;
}

function sendJson(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error('body too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch (err) {
                reject(err);
            }
        });
        req.on('error', reject);
    });
}

function getRequestOrigin(req) {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = typeof forwardedProto === 'string' && forwardedProto.trim()
        ? forwardedProto.split(',')[0].trim()
        : 'http';
    const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
    return `${proto}://${host}`;
}

function injectFullOgImageUrl(html, origin) {
    const fullOgImage = `${origin}/pwa-512x512.png`;
    if (/<meta\s+property=["']og:image["'][^>]*>/i.test(html)) {
        return html.replace(
            /<meta\s+property=["']og:image["'][^>]*>/i,
            `<meta property="og:image" content="${fullOgImage}">`
        );
    }
    return html.replace(
        /<\/head>/i,
        `    <meta property="og:image" content="${fullOgImage}">\n</head>`
    );
}

const server = http.createServer(async (req, res) => {
    let url;
    try {
        url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch (_) {
        res.writeHead(400);
        return res.end('Bad request');
    }

    // ── Proxy ส่งข้อความไป Discord (Webhook ไม่เปิดเผยในฝั่ง client) ──
    if (url.pathname === '/api/send-discord') {
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
        if (!WEBHOOK_URL) return sendJson(res, 503, { error: 'DISCORD_WEBHOOK_URL not configured' });
        if (isRateLimited(req.socket.remoteAddress || 'unknown')) {
            return sendJson(res, 429, { error: 'Too many requests' });
        }

        try {
            const body = await readJsonBody(req);
            const content = typeof body.content === 'string' ? body.content.trim() : '';
            if (!content) return sendJson(res, 400, { error: 'Missing content' });
            if (content.length > 1900) return sendJson(res, 413, { error: 'Content too long' });

            const discordRes = await fetch(WEBHOOK_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content })
            });
            if (!discordRes.ok) return sendJson(res, 502, { error: `Discord rejected: ${discordRes.status}` });
            return sendJson(res, 200, { ok: true });
        } catch (_) {
            return sendJson(res, 400, { error: 'Bad request' });
        }
    }

    // ── Static files ──
    let pathname;
    try {
        pathname = decodeURIComponent(url.pathname);
    } catch (_) {
        res.writeHead(400);
        return res.end('Bad request');
    }
    if (pathname === '/') pathname = '/index.html';

    const filePath = path.resolve(ROOT, pathname.replace(/^\/+/, ''));
    if (!filePath.startsWith(ROOT + path.sep)) {
        res.writeHead(403);
        return res.end('Forbidden');
    }
    const baseName = path.basename(filePath);
    if (baseName.startsWith('.') || DENIED_BASENAME.test(baseName)) {
        res.writeHead(404);
        return res.end('Not found');
    }

    fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
            res.writeHead(404);
            return res.end('Not found');
        }
        const ext = path.extname(filePath).toLowerCase();
        if (ext === '.html') {
            fs.readFile(filePath, 'utf8', (readErr, html) => {
                if (readErr) {
                    res.writeHead(500);
                    return res.end('Server error');
                }
                const updatedHtml = injectFullOgImageUrl(html, getRequestOrigin(req));
                res.writeHead(200, {
                    'Content-Type': MIME['.html'],
                    'Cache-Control': 'no-cache'
                });
                res.end(updatedHtml);
            });
            return;
        }

        res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': 'no-cache'
        });
        fs.createReadStream(filePath).pipe(res);
    });
});

server.listen(PORT, () => {
    console.log(`🚀 http://localhost:${PORT}`);
    console.log(WEBHOOK_URL
        ? '✅ /api/send-discord พร้อมทำงาน (Webhook มาจาก env/.env)'
        : '⚠️ ยังไม่ได้ตั้ง DISCORD_WEBHOOK_URL -> /api/send-discord จะตอบ 503');
});