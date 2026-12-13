'use strict';
// USB WebDAV Server - a Vetro Shard.
//
// Minimal, low-RAM WebDAV server for Samsung Tizen TVs. Pure Node built-ins
// ("http" + "fs" + "path" + "os" + "crypto" + "url" + "string_decoder"),
// zero dependencies, no external binaries, no exec permission.
//
// Strict ES5 on purpose: Vetro targets Node 4.4+ compatibility on Tizen TVs,
// so no arrow functions, no let/const, no template literals, no classes,
// no Buffer.from(), no includes(), no startsWith(), no padStart().
//
// RAM discipline:
//   - GET/Range and PUT stream via fs streams (32 KiB highWaterMark default);
//   - PROPFIND walks directories sequentially and writes XML chunks under
//     res.write()/drain backpressure, never building a whole-folder XML string;
//   - XML control bodies (PROPFIND/PROPPATCH/LOCK) are capped at 64 KiB;
//   - maxClients caps simultaneous connections; locks and IP fail tables are
//     strictly bounded at 64 entries.

var http = require('http');
var fs = require('fs');
var path = require('path');
var os = require('os');
var crypto = require('crypto');
var urlMod = require('url');
var StringDecoder = require('string_decoder').StringDecoder;

var DEFAULTS = {
    user: "tv",
    password: "tv",
    pwSalt: '',
    pwHash: '',
    port: 8085,
    root: "auto",
    readOnly: false,
    maxClients: 4,
    idleSec: 120,
    streamHwmKb: 32,
    lockTtlSec: 300,
    enableLocks: true,
    enableRange: true
};

var PW_ITER = 12000, PW_BYTES = 32, PW_DIGEST = 'sha256';
var IP_FAIL_LIMIT = 10, IP_FAIL_WINDOW_MS = 300000, IP_FAIL_MAX_KEYS = 64;
var LIST_CAP = 4000;
var XML_BODY_CAP = 65536;
var MAX_LOCKS = 64;

var SCAN_BASES = ['/dtv/usb', '/opt/media', '/media', '/mnt'];
var MOUNT_PREFIXES = ['/opt/media/', '/dtv/usb/', '/media/', '/mnt/'];
var USB_DEV_RE = /^\/dev\/(?:block\/)?sd[a-z]+\d*$/;
var OPT_MEDIA_RE = /^USBDrive/;
var VIRTUAL_FS = {
    proc: 1, sysfs: 1, tmpfs: 1, devtmpfs: 1, devpts: 1, cgroup: 1, cgroup2: 1,
    pstore: 1, securityfs: 1, debugfs: 1, configfs: 1, fusectl: 1, overlay: 1,
    squashfs: 1, romfs: 1, ecryptfs: 1, ramfs: 1
};
var BLOCKED_TOP = {
    proc: 1, sys: 1, dev: 1, etc: 1, bin: 1, sbin: 1, lib: 1, lib64: 1,
    usr: 1, boot: 1, root: 1, var: 1, run: 1, tmp: 1
};

var MIME_MAP = {
    mp4: 'video/mp4', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
    mov: 'video/quicktime', webm: 'video/webm', ts: 'video/mp2t',
    m4v: 'video/x-m4v', wmv: 'video/x-ms-wmv', flv: 'video/x-flv',
    mp3: 'audio/mpeg', flac: 'audio/flac', aac: 'audio/aac', wav: 'audio/wav',
    ogg: 'audio/ogg', m4a: 'audio/mp4', srt: 'application/x-subrip',
    vtt: 'text/vtt', ass: 'text/plain; charset=utf-8',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    gif: 'image/gif', webp: 'image/webp', txt: 'text/plain; charset=utf-8',
    json: 'application/json; charset=utf-8', xml: 'application/xml; charset=utf-8',
    pdf: 'application/pdf', zip: 'application/zip'
};

function clampInt(v, min, max, dflt) {
    var n = parseInt(v, 10);
    if (isNaN(n) || n < min || n > max) n = dflt;
    return n;
}

function toBool(v, dflt) {
    if (v === true || v === 'true' || v === 1 || v === '1') return true;
    if (v === false || v === 'false' || v === 0 || v === '0') return false;
    return dflt;
}

function pad2(n) {
    return n < 10 ? '0' + n : String(n);
}

function xmlEsc(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function encodeDavHref(rel, isDir) {
    if (!rel || rel === '/') return '/';
    var parts = rel.split('/');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        out.push(encodeURIComponent(parts[i]));
    }
    return '/' + out.join('/') + (isDir ? '/' : '');
}

function mimeOf(filePath) {
    var ext = path.extname(filePath).toLowerCase().replace(/^\./, '');
    return MIME_MAP[ext] || 'application/octet-stream';
}

function safeDate(d, fallback) {
    if (d instanceof Date && !isNaN(d.getTime())) return d;
    return fallback || new Date(0);
}

function etagOf(st) {
    var mt = safeDate(st && st.mtime);
    return '"' + st.size.toString(16) + '-' + Math.floor(mt.getTime()).toString(16) + '"';
}

var PBKDF2_OLD_ORDER;
try { PBKDF2_OLD_ORDER = crypto.pbkdf2Sync('a', 'b', 2, 1).length === 2; }
catch (e) { PBKDF2_OLD_ORDER = false; }

function deriveHex(pw, salt) {
    if (PBKDF2_OLD_ORDER) return crypto.pbkdf2Sync(String(pw), String(salt), PW_BYTES, PW_ITER).toString('hex');
    return crypto.pbkdf2Sync(String(pw), String(salt), PW_ITER, PW_BYTES, PW_DIGEST).toString('hex');
}

function hashPassword(pw) {
    var salt = crypto.randomBytes(16).toString('hex');
    return { salt: salt, hash: deriveHex(pw, salt) };
}

function sameHex(a, b) {
    a = String(a || '');
    b = String(b || '');
    var diff = a.length ^ b.length, i;
    for (i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ (b.charCodeAt(i) || 0));
    return diff === 0;
}

function pwMatch(pw, cfg) {
    if (cfg.pwSalt && cfg.pwHash) {
        return sameHex(deriveHex(pw, cfg.pwSalt), cfg.pwHash);
    }
    return String(pw) === String(cfg.password);
}

function rootPathError(p) {
    if (typeof p !== 'string' || p.length > 256 || p.indexOf('\u0000') >= 0) return 'Root path is not valid';
    if (p.charAt(0) !== '/') return 'Root path must start with /';
    var parts = p.split('/').filter(function (x) { return x && x !== '.'; });
    if (parts.length < 2) return 'Root path is too broad: point it at the USB mount folder, not a whole system area';
    if (BLOCKED_TOP[parts[0].toLowerCase()]) return 'Root path cannot sit under /' + parts[0];
    return '';
}

function decodeBase64(b64) {
    try {
        var buf = (typeof Buffer.from === 'function' && Buffer.from !== Uint8Array.from) ? Buffer.from(b64, 'base64') : new Buffer(b64, 'base64');
        return buf.toString('utf8');
    } catch (e) {
        return '';
    }
}

function newLockToken() {
    var h = crypto.randomBytes(16).toString('hex');
    return 'opaquelocktoken:' + h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20, 32);
}

function detectTvIp() {
    try {
        var ifaces = os.networkInterfaces();
        var bestIp = null;
        var bestScore = 999;
        var name, list, i, ent, ip, score, oct2;
        for (name in ifaces) {
            if (!ifaces.hasOwnProperty(name)) continue;
            list = ifaces[name] || [];
            for (i = 0; i < list.length; i++) {
                ent = list[i];
                if (!ent || (ent.family !== 'IPv4' && ent.family !== 4) || ent.internal || !ent.address) continue;
                ip = String(ent.address);
                if (ip === '127.0.0.1' || ip.indexOf('169.254.') === 0) continue;
                score = 3;
                if (ip.indexOf('192.168.') === 0) score = 0;
                else if (ip.indexOf('10.') === 0) score = 1;
                else if (ip.indexOf('172.') === 0) {
                    oct2 = parseInt(ip.split('.')[1], 10);
                    if (oct2 >= 16 && oct2 <= 31) score = 2;
                }
                if (/^(?:lo|docker|veth|br-|virbr|tun|tap|wg|zt)/i.test(name)) score += 10;
                if (score < bestScore) { bestScore = score; bestIp = ip; }
            }
        }
        return bestIp;
    } catch (e) {
        return null;
    }
}

function noop() {}

module.exports = function (ctx) {
    var cfg = mixConfig(ctx.config.get());
    var server = null;
    var listening = false;
    var activeSockets = [];
    var boundPort = cfg.port;
    var startSeq = 0;
    var retryTimer = null;
    var rootCache = null;
    var usbCache = [];
    var mountsAt = 0;
    var mountsBusy = null;
    var lastError = null;
    var startedAt = 0;
    var ipFails = Object.create(null);
    var locks = Object.create(null);
    var events = [];
    var authCacheSecret = crypto.randomBytes(32);
    var authCacheKey = '';
    var authCacheDigest = '';

    function log(msg) {
        var d = new Date();
        events.push(pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
            pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + '  ' + msg);
        if (events.length > 30) events.shift();
    }

    function hwmBytes() {
        return clampInt(cfg.streamHwmKb, 16, 128, 32) * 1024;
    }

    function noteIpFail(peer) {
        if (!peer) return;
        var now = Date.now();
        if (Object.keys(ipFails).length > IP_FAIL_MAX_KEYS) ipFails = Object.create(null);
        var rec = ipFails[peer];
        if (!rec || now - rec.t > IP_FAIL_WINDOW_MS) rec = ipFails[peer] = { n: 0, t: now };
        rec.n += 1;
        rec.t = now;
    }

    function ipFailBlocked(peer) {
        var rec = peer ? ipFails[peer] : null;
        return !!(rec && rec.n >= IP_FAIL_LIMIT && Date.now() - rec.t < IP_FAIL_WINDOW_MS);
    }

    function mixConfig(saved) {
        var s = saved || {};
        var out = {};
        var k;
        for (k in DEFAULTS) {
            if (DEFAULTS.hasOwnProperty(k)) {
                out[k] = (s[k] === undefined || s[k] === null || s[k] === '') ? DEFAULTS[k] : s[k];
            }
        }
        out.user = String(out.user).replace(/\s+/g, '').slice(0, 32) || DEFAULTS.user;
        out.password = String(out.password).slice(0, 64) || DEFAULTS.password;
        if (out.pwSalt && out.pwHash) out.password = '';
        out.port = clampInt(out.port, 1, 65535, DEFAULTS.port);
        out.root = String(out.root).slice(0, 512);
        if (out.root && out.root !== 'auto' &&
            (out.root.charAt(0) !== '/' || rootPathError(out.root))) out.root = 'auto';
        out.readOnly = toBool(out.readOnly, DEFAULTS.readOnly);
        out.maxClients = clampInt(out.maxClients, 1, 12, DEFAULTS.maxClients);
        out.idleSec = clampInt(out.idleSec, 0, 86400, DEFAULTS.idleSec);
        out.streamHwmKb = clampInt(out.streamHwmKb, 16, 128, DEFAULTS.streamHwmKb);
        out.lockTtlSec = clampInt(out.lockTtlSec, 30, 3600, DEFAULTS.lockTtlSec);
        out.enableLocks = toBool(out.enableLocks, DEFAULTS.enableLocks);
        out.enableRange = toBool(out.enableRange, DEFAULTS.enableRange);
        return out;
    }

    // ---- USB mount detection ------------------------------------------------

    function rankMount(p) {
        var i;
        for (i = 0; i < SCAN_BASES.length; i++) if (p === SCAN_BASES[i]) return i + SCAN_BASES.length;
        for (i = 0; i < SCAN_BASES.length; i++) if (p.indexOf(SCAN_BASES[i] + '/') === 0) return i;
        return SCAN_BASES.length;
    }

    function unescapeMount(s) {
        return s.replace(/\\([0-7]{3})/g, function (m, oct) { return String.fromCharCode(parseInt(oct, 8)); });
    }

    function listMounts(force, cb) {
        if (typeof force === 'function') { cb = force; force = false; }
        var now = Date.now();
        if (!force && now - mountsAt < 2000) return cb(usbCache.slice());
        if (mountsBusy) { mountsBusy.push(cb); return; }
        mountsBusy = [cb];
        runDetect(function (list) {
            usbCache = list;
            mountsAt = Date.now();
            var q = mountsBusy;
            mountsBusy = null;
            for (var i = 0; i < q.length; i++) q[i](list.slice());
        });
    }

    function runDetect(done) {
        var found = [], seen = Object.create(null);
        function push(mount) {
            if (!mount || seen[mount]) return;
            seen[mount] = true;
            found.push(mount);
        }
        fs.readFile('/proc/mounts', 'utf8', function (err, text) {
            var cands = [];
            if (!err && text) {
                String(text).split('\n').forEach(function (line) {
                    var f = line.split(' ');
                    if (f.length < 3) return;
                    var device = f[0], mount = unescapeMount(f[1]), type = f[2];
                    if (VIRTUAL_FS[type]) return;
                    var ok = USB_DEV_RE.test(device);
                    if (!ok) {
                        for (var i = 0; i < MOUNT_PREFIXES.length; i++) {
                            if (mount.indexOf(MOUNT_PREFIXES[i]) === 0) { ok = true; break; }
                        }
                    }
                    if (ok) cands.push({ device: device, mount: mount });
                });
            }
            cands.sort(function (a, b) { return rankMount(a.mount) - rankMount(b.mount); });
            var devSeen = Object.create(null);
            cands.forEach(function (m) {
                if (m.device && m.device !== 'none' && devSeen[m.device]) return;
                if (m.device && m.device !== 'none') devSeen[m.device] = 1;
                push(m.mount);
            });
            scanBases(0, push, function () {
                found.sort(function (a, b) { return rankMount(a) - rankMount(b); });
                done(found);
            });
        });
    }

    function scanBases(base, push, cb) {
        if (base >= SCAN_BASES.length) return cb();
        var dir = SCAN_BASES[base];
        fs.readdir(dir, function (err, entries) {
            if (err || !entries || !entries.length) return scanBases(base + 1, push, cb);
            var pend = entries.length + 1;
            function tick() { if (--pend === 0) scanBases(base + 1, push, cb); }
            for (var i = 0; i < entries.length; i++) {
                (function (name) {
                    if (dir === '/opt/media' && !OPT_MEDIA_RE.test(name)) return tick();
                    var full = path.join(dir, name);
                    fs.stat(full, function (e2, st) {
                        if (!e2 && st.isDirectory()) push(full);
                        tick();
                    });
                })(entries[i]);
            }
            tick();
        });
    }

    function resolveRoot(p, cb) {
        fs.realpath(p, function (err, real) { cb(err ? null : real); });
    }

    function getRoot(force, cb) {
        if (!(cfg.root && cfg.root !== 'auto')) {
            if (rootCache && !force) {
                fs.stat(rootCache, function (err) {
                    if (!err) return cb(rootCache);
                    rootCache = null;
                    listMounts(function (found) {
                        if (!found.length) return cb(null);
                        resolveRoot(found[0], function (r) { if (r && r !== rootCache) log('usb root: ' + r); rootCache = r || null; cb(rootCache); });
                    });
                });
                return;
            }
            if (force) rootCache = null;
            listMounts(force, function (found) {
                if (!found.length) { rootCache = null; return cb(null); }
                resolveRoot(found[0], function (r) { if (r && r !== rootCache) log('usb root: ' + r); rootCache = r || null; cb(rootCache); });
            });
            return;
        }
        if (rootCache && !force) {
            fs.stat(rootCache, function (err) {
                if (!err) return cb(rootCache);
                rootCache = null;
                resolveRoot(cfg.root, function (r) { if (r) log('usb root: ' + r); rootCache = r || null; cb(rootCache); });
            });
            return;
        }
        if (force) rootCache = null;
        resolveRoot(cfg.root, function (r) { if (r && r !== rootCache) log('usb root: ' + r); rootCache = r || null; cb(rootCache); });
    }

    // ---- path sandbox -------------------------------------------------------

    function decodeDavPath(rawUrl) {
        var parsed = urlMod.parse(String(rawUrl || '/'));
        var pathname = parsed.pathname || '/';
        var segs = pathname.split('/');
        var out = [];
        for (var i = 0; i < segs.length; i++) {
            var seg = segs[i];
            if (!seg || seg === '.') continue;
            try { seg = decodeURIComponent(seg); } catch (e) { return null; }
            if (seg.indexOf('\u0000') >= 0 || seg.indexOf('/') >= 0 || seg.indexOf('\\') >= 0) return null;
            if (seg === '..') {
                if (out.length) out.pop();
                continue;
            }
            out.push(seg);
        }
        return '/' + out.join('/');
    }

    function splitDavRoot(davPath) {
        var m = /^(\/davwwwroot)(\/.*)?$/i.exec(String(davPath || '/'));
        if (!m) return { prefix: '', path: davPath };
        return { prefix: m[1], path: m[2] || '/' };
    }

    function resolveVirtualDav(root, davPath, cb) {
        var sp = splitDavRoot(davPath);
        if (!sp.prefix) return cb(davPath, '');
        fs.stat(path.join(root, sp.prefix.slice(1)), function (err) {
            if (!err) return cb(davPath, '');
            cb(sp.path, sp.prefix);
        });
    }

    function joinDavHref(prefix, rel, isDir) {
        var base = prefix || '';
        if (!rel || rel === '/') return base ? encodeDavHref(base, true) : '/';
        return encodeDavHref(base + rel, isDir);
    }

    function resolveDav(root, davPath) {
        if (!root || !davPath) return null;
        if (davPath === '/') return root;
        return path.join(root, davPath.slice(1));
    }

    function relOf(root, full) {
        var rel = path.relative(root, full);
        if (!rel) return '/';
        return '/' + rel.split(path.sep).join('/');
    }

    function safePath(root, full, cb, opts) {
        var o = opts || {};
        if (full === root) return cb(o.noRootTarget ? null : root);
        var parent = path.dirname(full);
        var base = path.basename(full);
        if (!base || base === '.' || base === '..') return cb(null);
        if (parent === root) return leafCheck(root, base, root, cb, o);
        fs.realpath(parent, function (err, rp) {
            if (err) return cb(null);
            if (rp !== root && rp.slice(0, root.length + 1) !== root + '/') return cb(null);
            leafCheck(root, base, rp, cb, o);
        });
    }

    function leafCheck(root, base, rp, cb, opts) {
        var real = path.join(rp, base);
        if (real === root) return cb(opts.noRootTarget ? null : root);
        fs.lstat(real, function (lErr, lst) {
            if (lErr) {
                if (lErr.code === 'ENOENT') return cb(real);
                return cb(null);
            }
            if (lst.isSymbolicLink && lst.isSymbolicLink()) {
                if (opts.unlinkSymlink) return cb(real);
                if (opts.noSymlink) return cb(null);
                fs.realpath(real, function (rErr, rl) {
                    if (rErr) return cb(null);
                    if (rl !== root && rl.slice(0, root.length + 1) !== root + '/') return cb(null);
                    if (opts.noRootTarget && rl === root) return cb(null);
                    cb(real);
                });
                return;
            }
            cb(real);
        });
    }

    // ---- bounded in-memory locks --------------------------------------------

    function sweepLocks() {
        var now = Date.now();
        var k;
        for (k in locks) {
            if (locks.hasOwnProperty(k) && locks[k].exp <= now) delete locks[k];
        }
    }

    function clearLocksUnder(davPath) {
        delete locks[davPath];
        var prefix = davPath === '/' ? '/' : davPath + '/';
        var k;
        for (k in locks) {
            if (locks.hasOwnProperty(k) && k.indexOf(prefix) === 0) delete locks[k];
        }
    }

    function activeLockCount() {
        sweepLocks();
        return Object.keys(locks).length;
    }

    function getLock(davPath) {
        if (!cfg.enableLocks) return null;
        var rec = locks[davPath];
        if (!rec) return null;
        if (rec.exp <= Date.now()) { delete locks[davPath]; return null; }
        return rec;
    }

    function ifHeaderHasToken(req, token) {
        var h = String((req.headers && req.headers['if']) || '');
        return h.indexOf(token) >= 0;
    }

    function lockDenied(req, davPath) {
        var rec = getLock(davPath);
        if (!rec) return false;
        return !ifHeaderHasToken(req, rec.token);
    }

    // ---- HTTP helpers -------------------------------------------------------

    function peerIp(req) {
        var a = (req.socket && req.socket.remoteAddress) || '';
        return String(a).replace(/^::ffff:/, '');
    }

    function resAlive(res) {
        return !!(res && !res.finished && !res.writableEnded && !(res.socket && res.socket.destroyed));
    }

    function sendEmpty(res, code, extraHeaders) {
        if (!resAlive(res)) return;
        var h = extraHeaders || {};
        if (h['Content-Length'] === undefined) h['Content-Length'] = '0';
        res.writeHead(code, h);
        res.end();
    }

    function sendText(res, code, text, extraHeaders) {
        if (!resAlive(res)) return;
        var h = extraHeaders || {};
        h['Content-Type'] = 'text/plain; charset=utf-8';
        h['Content-Length'] = Buffer.byteLength(text, 'utf8');
        res.writeHead(code, h);
        res.end(text);
    }

    function sendXml(res, code, xml, extraHeaders) {
        if (!resAlive(res)) return;
        var h = extraHeaders || {};
        h['Content-Type'] = 'application/xml; charset=utf-8';
        h['Content-Length'] = Buffer.byteLength(xml, 'utf8');
        res.writeHead(code, h);
        res.end(xml);
    }

    function readSmallBody(req, cb) {
        var dec = new StringDecoder('utf8');
        var body = '';
        var done = false;
        function fin(err) {
            if (done) return;
            done = true;
            cb(err || null, err ? null : body);
        }
        req.on('data', function (chunk) {
            if (done) return;
            body += dec.write(chunk);
            if (body.length > XML_BODY_CAP) {
                try { if (req.destroy) req.destroy(); else if (req.socket) req.socket.destroy(); } catch (e) {}
                fin('Request body too large');
            }
        });
        req.on('end', function () { if (done) return; body += dec.end(); fin(null); });
        req.on('error', function () { fin('Read error'); });
    }

    function authConfigStamp() {
        return cfg.user + '\u0000' + cfg.pwSalt + '\u0000' + cfg.pwHash + '\u0000' + cfg.password;
    }

    function credDigest(user, pass) {
        return crypto.createHmac('sha256', authCacheSecret).update(String(user) + '\u0000' + String(pass)).digest('hex');
    }

    function clearAuthCache() {
        authCacheKey = '';
        authCacheDigest = '';
    }

    function checkAuth(req, res, cb) {
        var peer = peerIp(req);
        if (ipFailBlocked(peer)) {
            sendText(res, 429, 'Too many failed logins from your address, try again later');
            return;
        }
        var auth = String((req.headers && req.headers.authorization) || '');
        if (auth.slice(0, 6).toLowerCase() !== 'basic ') {
            sendText(res, 401, 'Authentication required', {
                'WWW-Authenticate': 'Basic realm="Vetro USB WebDAV"'
            });
            return;
        }
        var decoded = decodeBase64(auth.slice(6).trim());
        var colon = decoded.indexOf(':');
        var user = colon < 0 ? decoded : decoded.slice(0, colon);
        var pass = colon < 0 ? '' : decoded.slice(colon + 1);
        if (user === cfg.user) {
            var stamp = authConfigStamp();
            var dig = credDigest(user, pass);
            if (authCacheDigest && authCacheKey === stamp && sameHex(dig, authCacheDigest)) {
                if (peer) delete ipFails[peer];
                return cb();
            }
            if (pwMatch(pass, cfg)) {
                authCacheKey = stamp;
                authCacheDigest = dig;
                if (peer) delete ipFails[peer];
                return cb();
            }
        }
        noteIpFail(peer);
        log('auth failed from ' + peer);
        var t = setTimeout(function () {
            if (!resAlive(res)) return;
            sendText(res, 401, 'Invalid credentials', {
                'WWW-Authenticate': 'Basic realm="Vetro USB WebDAV"'
            });
        }, 1000);
        if (t.unref) t.unref();
    }

    // ---- WebDAV XML helpers -------------------------------------------------

    function parseRequestedProps(xml) {
        if (!xml || /<[^:>]*:?allprop\b/i.test(xml) || !/<[^:>]*:?prop\b/i.test(xml)) return null;
        var want = Object.create(null);
        var m = /<[^:>]*:?prop\b[^>]*>([\s\S]*?)<\/[^:>]*:?prop>/i.exec(xml);
        if (!m) return null;
        var re = /<(?:[a-zA-Z0-9_-]+:)?([a-zA-Z0-9_-]+)\b/g;
        var hit;
        while ((hit = re.exec(m[1])) !== null) {
            want[hit[1].toLowerCase()] = true;
        }
        return Object.keys(want).length ? want : null;
    }

    function lockDiscoveryXml(rec) {
        if (!rec) return '<D:lockdiscovery/>';
        return '<D:lockdiscovery><D:activelock>' +
            '<D:locktype><D:write/></D:locktype>' +
            '<D:lockscope><D:' + xmlEsc(rec.scope) + '/></D:lockscope>' +
            '<D:depth>0</D:depth>' +
            '<D:owner>' + xmlEsc(rec.owner) + '</D:owner>' +
            '<D:timeout>Second-' + Math.max(1, Math.floor((rec.exp - Date.now()) / 1000)) + '</D:timeout>' +
            '<D:locktoken><D:href>' + xmlEsc(rec.token) + '</D:href></D:locktoken>' +
            '</D:activelock></D:lockdiscovery>';
    }

    function buildPropResponse(href, name, st, lockRec, want) {
        var isDir = st.isDirectory();
        var mtime = safeDate(st.mtime);
        var ctime = safeDate(st.birthtime, mtime);
        var props = [];
        if (!want || want.displayname) props.push('<D:displayname>' + xmlEsc(name) + '</D:displayname>');
        if (!want || want.resourcetype) props.push(isDir ? '<D:resourcetype><D:collection/></D:resourcetype>' : '<D:resourcetype/>');
        if (!want || want.getlastmodified) props.push('<D:getlastmodified>' + mtime.toUTCString() + '</D:getlastmodified>');
        if (!want || want.creationdate) props.push('<D:creationdate>' + ctime.toISOString() + '</D:creationdate>');
        if (!want || want.getetag) props.push('<D:getetag>' + xmlEsc(etagOf(st)) + '</D:getetag>');
        if (!isDir) {
            if (!want || want.getcontentlength) props.push('<D:getcontentlength>' + st.size + '</D:getcontentlength>');
            if (!want || want.getcontenttype) props.push('<D:getcontenttype>' + xmlEsc(mimeOf(name)) + '</D:getcontenttype>');
        }
        if (cfg.enableLocks) {
            if (!want || want.supportedlock) {
                props.push('<D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock>');
            }
            if (!want || want.lockdiscovery) props.push(lockDiscoveryXml(lockRec));
        }
        return '<D:response><D:href>' + xmlEsc(href) + '</D:href>' +
            '<D:propstat><D:prop>' + props.join('') + '</D:prop>' +
            '<D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>\n';
    }

    // ---- recursive fs helpers (symlink-safe) --------------------------------

    function rmTree(target, root, cb) {
        if (target === root) return cb(new Error('Cannot delete drive root'));
        fs.lstat(target, function (err, lst) {
            if (err) return cb(err);
            if (lst.isSymbolicLink && lst.isSymbolicLink()) return fs.unlink(target, cb);
            if (!lst.isDirectory()) return fs.unlink(target, cb);
            fs.readdir(target, function (e2, entries) {
                if (e2) return cb(e2);
                var i = 0;
                function next() {
                    if (i >= entries.length) return fs.rmdir(target, cb);
                    rmTree(path.join(target, entries[i++]), root, function (e3) {
                        if (e3) return cb(e3);
                        next();
                    });
                }
                next();
            });
        });
    }

    function copyFileStream(src, dst, cb) {
        var hwm = hwmBytes();
        var rs = fs.createReadStream(src, { highWaterMark: hwm });
        var ws = fs.createWriteStream(dst, { highWaterMark: hwm });
        var done = false;
        function fin(err) {
            if (done) return;
            done = true;
            if (err) { try { rs.destroy(); } catch (e) {} try { ws.destroy(); } catch (e2) {} }
            cb(err || null);
        }
        rs.on('error', fin);
        ws.on('error', fin);
        ws.on('finish', function () { fin(null); });
        rs.pipe(ws);
    }

    function copyTree(src, dst, root, cb) {
        fs.lstat(src, function (err, lst) {
            if (err) return cb(err);
            if (lst.isSymbolicLink && lst.isSymbolicLink()) return cb(new Error('Refusing to copy symlink'));
            if (!lst.isDirectory()) return copyFileStream(src, dst, cb);
            fs.mkdir(dst, function (e2) {
                if (e2 && e2.code !== 'EEXIST') return cb(e2);
                fs.readdir(src, function (e3, entries) {
                    if (e3) return cb(e3);
                    var i = 0;
                    function next() {
                        if (i >= entries.length) return cb(null);
                        var name = entries[i++];
                        copyTree(path.join(src, name), path.join(dst, name), root, function (e4) {
                            if (e4) return cb(e4);
                            next();
                        });
                    }
                    next();
                });
            });
        });
    }

    function parseDestination(req) {
        var raw = req.headers && req.headers.destination;
        if (!raw) return null;
        var parsed = urlMod.parse(String(raw));
        if (parsed.host && req.headers.host && parsed.host.toLowerCase() !== String(req.headers.host).toLowerCase()) {
            return 'CROSS_HOST';
        }
        return decodeDavPath(parsed.pathname || '/');
    }

    // ---- HTTP / WebDAV method handlers -------------------------------------

    function handleOptions(req, res) {
        var allow = cfg.enableLocks
            ? 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, COPY, MOVE, LOCK, UNLOCK'
            : 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, COPY, MOVE';
        sendEmpty(res, 200, {
            'DAV': cfg.enableLocks ? '1, 2' : '1',
            'MS-Author-Via': 'DAV',
            'Allow': allow,
            'Accept-Ranges': cfg.enableRange ? 'bytes' : 'none'
        });
    }

    function handlePropfind(req, res, davPath, root, hrefPrefix) {
        var depthRaw = String((req.headers && req.headers.depth) || '1').trim().toLowerCase();
        if (depthRaw !== '0' && depthRaw !== '1') {
            sendXml(res, 403, '<?xml version="1.0" encoding="utf-8"?><D:error xmlns:D="DAV:"><D:propfind-finite-depth/></D:error>');
            return;
        }
        readSmallBody(req, function (bErr, body) {
            if (bErr) return sendText(res, 413, bErr);
            var want = parseRequestedProps(body);
            var full = resolveDav(root, davPath);
            if (!full) { log('404 PROPFIND ' + davPath); return sendText(res, 404, 'Not found'); }
            safePath(root, full, function (safe) {
                if (!safe) { log('404 PROPFIND ' + davPath); return sendText(res, 404, 'Not found'); }
                fs.stat(safe, function (err, st) {
                    if (err) { log('404 PROPFIND ' + davPath); return sendText(res, 404, 'Not found'); }
                    var isDir = st.isDirectory();
                    if (!resAlive(res)) return;
                    res.writeHead(207, {
                        'Content-Type': 'application/xml; charset=utf-8',
                        'DAV': cfg.enableLocks ? '1, 2' : '1'
                    });
                    var head = '<?xml version="1.0" encoding="utf-8"?>\n<D:multistatus xmlns:D="DAV:">\n';
                    var selfName = davPath === '/' ? 'USB' : path.basename(safe);
                    var selfLine = buildPropResponse(joinDavHref(hrefPrefix, davPath, isDir), selfName, st, getLock(davPath), want);
                    if (!isDir || depthRaw === '0') {
                        try { res.end(head + selfLine + '</D:multistatus>'); } catch (e) {}
                        return;
                    }
                    try { res.write(head + selfLine); } catch (e) { return; }
                    fs.readdir(safe, function (e2, names) {
                        if (e2 || !names) { if (resAlive(res)) try { res.end('</D:multistatus>'); } catch (e) {} return; }
                        names.sort();
                        if (names.length > LIST_CAP) names = names.slice(0, LIST_CAP);
                        var at = 0;
                        var aborted = false;
                        res.on('close', function () { aborted = true; });
                        function endXml() {
                            if (aborted || !resAlive(res)) return;
                            try { res.end('</D:multistatus>'); } catch (e) { aborted = true; }
                        }
                        function next() {
                            if (aborted || !resAlive(res)) return;
                            if (at >= names.length) {
                                endXml();
                                return;
                            }
                            var name = names[at++];
                            var childFull = path.join(safe, name);
                            fs.lstat(childFull, function (e3, lst) {
                                if (e3 || aborted) return next();
                                if (lst.isSymbolicLink && lst.isSymbolicLink()) {
                                    fs.realpath(childFull, function (e4, rp) {
                                        if (e4 || aborted) return next();
                                        if (rp !== root && rp.slice(0, root.length + 1) !== root + '/') return next();
                                        fs.stat(rp, function (e5, tgt) {
                                            if (e5 || aborted) return next();
                                            emitChild(name, tgt);
                                        });
                                    });
                                    return;
                                }
                                emitChild(name, lst);
                            });
                        }
                        function emitChild(name, cst) {
                            if (aborted || !resAlive(res)) return;
                            var childDav = (davPath === '/' ? '' : davPath) + '/' + name;
                            var chunk = buildPropResponse(joinDavHref(hrefPrefix, childDav, cst.isDirectory()), name, cst, getLock(childDav), want);
                            try {
                                if (res.write(chunk)) next();
                                else res.once('drain', next);
                            } catch (e) {
                                aborted = true;
                            }
                        }
                        next();
                    });
                });
            });
        });
    }

    function handleProppatch(req, res, davPath, root, hrefPrefix) {
        if (cfg.readOnly) return sendText(res, 403, 'Read-only server');
        if (lockDenied(req, davPath)) return sendText(res, 423, 'Resource is locked');
        readSmallBody(req, function (bErr) {
            if (bErr) return sendText(res, 413, bErr);
            var full = resolveDav(root, davPath);
            if (!full) return sendText(res, 404, 'Not found');
            safePath(root, full, function (safe) {
                if (!safe) return sendText(res, 404, 'Not found');
                fs.stat(safe, function (err, st) {
                    if (err) return sendText(res, 404, 'Not found');
                    var xml = '<?xml version="1.0" encoding="utf-8"?>\n<D:multistatus xmlns:D="DAV:">\n' +
                        '<D:response><D:href>' + xmlEsc(joinDavHref(hrefPrefix, davPath, st.isDirectory())) + '</D:href>' +
                        '<D:propstat><D:prop/><D:status>HTTP/1.1 200 OK</D:status></D:propstat>' +
                        '</D:response></D:multistatus>';
                    sendXml(res, 207, xml);
                });
            });
        });
    }

    function parseRange(hdr, size) {
        if (!hdr || !cfg.enableRange || size === 0) return null;
        var m = /^bytes=(\d*)-(\d*)$/i.exec(String(hdr).trim());
        if (!m) return null;
        var start = m[1] === '' ? NaN : parseInt(m[1], 10);
        var end = m[2] === '' ? NaN : parseInt(m[2], 10);
        if (isNaN(start) && isNaN(end)) return null;
        if (isNaN(start)) {
            start = Math.max(0, size - end);
            end = size - 1;
        } else {
            if (isNaN(end) || end >= size) end = size - 1;
        }
        if (start < 0 || start >= size || start > end) return 'UNSATISFIABLE';
        return { start: start, end: end };
    }

    function streamHtmlDir(res, safe, davPath, hrefPrefix, root) {
        if (!resAlive(res)) return;
        res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
        });
        var displayPath = (hrefPrefix || '') + davPath;
        var head = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<title>Index of ' + xmlEsc(displayPath) + '</title>' +
            '<style>body{font:14px/1.6 system-ui,sans-serif;margin:20px;max-width:860px}a{text-decoration:none}a:hover{text-decoration:underline}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd}td.sz{text-align:right;font-family:monospace}</style>' +
            '</head><body><h2>Index of ' + xmlEsc(displayPath) + '</h2>' +
            '<table><thead><tr><th>Name</th><th style="text-align:right">Size</th></tr></thead><tbody>';
        if (davPath !== '/') {
            var parentDav = davPath.slice(0, davPath.lastIndexOf('/')) || '/';
            head += '<tr><td><a href="' + xmlEsc(joinDavHref(hrefPrefix, parentDav, true)) + '">../</a></td><td class="sz">-</td></tr>';
        }
        try { res.write(head); } catch (e) { return; }
        fs.readdir(safe, function (e2, names) {
            if (e2 || !names) { if (resAlive(res)) try { res.end('</tbody></table></body></html>'); } catch (e) {} return; }
            names.sort();
            if (names.length > LIST_CAP) names = names.slice(0, LIST_CAP);
            var at = 0, aborted = false;
            res.on('close', function () { aborted = true; });
            function endHtml() {
                if (aborted || !resAlive(res)) return;
                try { res.end('</tbody></table></body></html>'); } catch (e) { aborted = true; }
            }
            function next() {
                if (aborted || !resAlive(res)) return;
                if (at >= names.length) { endHtml(); return; }
                var name = names[at++];
                var childFull = path.join(safe, name);
                fs.lstat(childFull, function (e3, lst) {
                    if (e3 || aborted) return next();
                    if (lst.isSymbolicLink && lst.isSymbolicLink()) {
                        fs.realpath(childFull, function (e4, rp) {
                            if (e4 || aborted) return next();
                            if (rp !== root && rp.slice(0, root.length + 1) !== root + '/') return next();
                            fs.stat(rp, function (e5, tgt) {
                                if (e5 || aborted) return next();
                                emit(name, tgt);
                            });
                        });
                        return;
                    }
                    emit(name, lst);
                });
            }
            function emit(name, cst) {
                if (aborted || !resAlive(res)) return;
                var isDir = cst.isDirectory();
                var childDav = (davPath === '/' ? '' : davPath) + '/' + name;
                var row = '<tr><td><a href="' + xmlEsc(joinDavHref(hrefPrefix, childDav, isDir)) + '">' +
                    xmlEsc(name + (isDir ? '/' : '')) + '</a></td><td class="sz">' +
                    (isDir ? '-' : String(cst.size)) + '</td></tr>\n';
                try {
                    if (res.write(row)) next();
                    else res.once('drain', next);
                } catch (e) {
                    aborted = true;
                }
            }
            next();
        });
    }

    function handleGetOrHead(req, res, davPath, root, isHead, hrefPrefix) {
        var full = resolveDav(root, davPath);
        if (!full) { log('404 ' + (isHead ? 'HEAD ' : 'GET ') + davPath); return sendText(res, 404, 'Not found'); }
        safePath(root, full, function (safe) {
            if (!safe) { log('404 ' + (isHead ? 'HEAD ' : 'GET ') + davPath); return sendText(res, 404, 'Not found'); }
            fs.stat(safe, function (err, st) {
                if (err) {
                    if (davPath === '/favicon.ico') return sendEmpty(res, 204);
                    log('404 ' + (isHead ? 'HEAD ' : 'GET ') + davPath);
                    return sendText(res, 404, 'Not found');
                }
                if (st.isDirectory()) {
                    var accept = String((req.headers && req.headers.accept) || '');
                    if (!isHead && accept.indexOf('text/html') >= 0) {
                        return streamHtmlDir(res, safe, davPath, hrefPrefix, root);
                    }
                    var info = 'Directory: ' + davPath + '\nConnect via a WebDAV client (Finder, Windows Explorer, VLC, Kodi).';
                    if (isHead) return sendEmpty(res, 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(info, 'utf8') });
                    return sendText(res, 200, info);
                }
                if (!st.isFile()) return sendText(res, 403, 'Not a regular file');
                var rng = parseRange(req.headers && req.headers.range, st.size);
                if (rng === 'UNSATISFIABLE') {
                    if (!resAlive(res)) return;
                    res.writeHead(416, {
                        'Content-Range': 'bytes */' + st.size,
                        'Accept-Ranges': 'bytes'
                    });
                    res.end();
                    return;
                }
                var headers = {
                    'Content-Type': mimeOf(safe),
                    'Last-Modified': safeDate(st.mtime).toUTCString(),
                    'ETag': etagOf(st),
                    'Accept-Ranges': cfg.enableRange ? 'bytes' : 'none'
                };
                var statusCode = 200;
                var streamOpts = { highWaterMark: hwmBytes() };
                if (rng) {
                    statusCode = 206;
                    streamOpts.start = rng.start;
                    streamOpts.end = rng.end;
                    headers['Content-Range'] = 'bytes ' + rng.start + '-' + rng.end + '/' + st.size;
                    headers['Content-Length'] = String(rng.end - rng.start + 1);
                } else {
                    headers['Content-Length'] = String(st.size);
                }
                if (!resAlive(res)) return;
                res.writeHead(statusCode, headers);
                if (isHead) { res.end(); return; }
                if (st.size === 0) { res.end(); return; }
                var rs = fs.createReadStream(safe, streamOpts);
                var closed = false;
                res.on('close', function () {
                    closed = true;
                    try { rs.destroy(); } catch (e) {}
                });
                rs.on('error', function () {
                    if (!closed && !res.headersSent) sendText(res, 500, 'Read error');
                    else { try { res.end(); } catch (e) {} }
                });
                rs.pipe(res);
            });
        });
    }

    function preflightPut(req, res, davPath, root, cb) {
        if (cfg.readOnly) { sendText(res, 403, 'Read-only server'); return; }
        if (davPath === '/') { sendText(res, 405, 'Cannot overwrite root'); return; }
        if (req.headers && req.headers['content-range']) { sendText(res, 501, 'Content-Range on PUT is not supported'); return; }
        if (lockDenied(req, davPath)) { sendText(res, 423, 'Resource is locked'); return; }
        var full = resolveDav(root, davPath);
        if (!full) { sendText(res, 404, 'Not found'); return; }
        safePath(root, full, function (safe) {
            if (!safe) { sendText(res, 409, 'Parent directory missing or path unsafe'); return; }
            fs.lstat(safe, function (err, st) {
                if (!err && st.isSymbolicLink && st.isSymbolicLink()) { sendText(res, 403, 'Refusing to overwrite symlink'); return; }
                if (!err && st.isDirectory()) { sendText(res, 405, 'Target is a directory'); return; }
                cb(safe, !!err);
            });
        }, { noSymlink: true, noRootTarget: true });
    }

    function streamPut(req, res, safe, isNew) {
        var ws = fs.createWriteStream(safe, { highWaterMark: hwmBytes() });
        var done = false;
        var reqEnded = false;
        var aborted = false;
        function fin(code, msg) {
            if (done) return;
            done = true;
            if (code >= 400) {
                try { req.unpipe(ws); } catch (e) {}
                try { ws.destroy(); } catch (e2) {}
                if (isNew) { try { fs.unlink(safe, noop); } catch (e3) {} }
                sendText(res, code, msg);
                return;
            }
            sendEmpty(res, code);
        }
        ws.on('error', function () { fin(500, 'Write failed'); });
        ws.on('finish', function () {
            if (aborted || (!reqEnded && req.complete === false)) return fin(400, 'Upload aborted');
            fin(isNew ? 201 : 204);
        });
        req.on('end', function () { reqEnded = true; });
        req.on('aborted', function () { aborted = true; fin(400, 'Upload aborted'); });
        req.on('close', function () {
            if (!reqEnded && !aborted) { aborted = true; fin(400, 'Upload aborted'); }
        });
        req.on('error', function () { aborted = true; fin(400, 'Upload read error'); });
        req.pipe(ws);
    }

    function handleMkcol(req, res, davPath, root) {
        if (cfg.readOnly) return sendText(res, 403, 'Read-only server');
        if (davPath === '/') return sendText(res, 405, 'Root already exists');
        if (lockDenied(req, davPath)) return sendText(res, 423, 'Resource is locked');
        var cl = parseInt((req.headers && req.headers['content-length']) || '0', 10);
        if (cl > 0) return sendText(res, 415, 'MKCOL with body is not supported');
        var full = resolveDav(root, davPath);
        if (!full) return sendText(res, 404, 'Not found');
        safePath(root, full, function (safe) {
            if (!safe) return sendText(res, 409, 'Parent directory missing or unsafe');
            fs.mkdir(safe, function (err) {
                if (err) {
                    if (err.code === 'EEXIST') return sendText(res, 405, 'Already exists');
                    if (err.code === 'ENOENT') return sendText(res, 409, 'Parent directory missing');
                    return sendText(res, 500, 'MKCOL failed: ' + (err.code || 'error'));
                }
                sendEmpty(res, 201);
            });
        });
    }

    function handleDelete(req, res, davPath, root) {
        if (cfg.readOnly) return sendText(res, 403, 'Read-only server');
        if (davPath === '/') return sendText(res, 403, 'Cannot delete root');
        if (lockDenied(req, davPath)) return sendText(res, 423, 'Resource is locked');
        var full = resolveDav(root, davPath);
        if (!full) return sendText(res, 404, 'Not found');
        safePath(root, full, function (safe) {
            if (!safe) return sendText(res, 404, 'Not found');
            rmTree(safe, root, function (err) {
                if (err) return sendText(res, err.code === 'ENOENT' ? 404 : 500, 'Delete failed');
                clearLocksUnder(davPath);
                sendEmpty(res, 204);
            });
        }, { unlinkSymlink: true, noRootTarget: true });
    }

    function handleCopyOrMove(req, res, davPath, root, isMove) {
        if (cfg.readOnly) return sendText(res, 403, 'Read-only server');
        if (davPath === '/') return sendText(res, 403, 'Cannot move or copy root');
        if (isMove && lockDenied(req, davPath)) return sendText(res, 423, 'Source is locked');
        var rawDest = parseDestination(req);
        if (rawDest === 'CROSS_HOST') return sendText(res, 502, 'Cross-host destination unsupported');
        if (!rawDest || rawDest === '/') return sendText(res, 400, 'Invalid Destination header');
        resolveVirtualDav(root, rawDest, function (destDav) {
            if (!destDav || destDav === '/') return sendText(res, 400, 'Invalid Destination header');
            if (destDav === davPath) return sendText(res, 403, 'Source and destination are identical');
            if (destDav.indexOf(davPath + '/') === 0) return sendText(res, 403, 'Cannot move/copy into a child of itself');
            if (davPath.indexOf(destDav + '/') === 0) return sendText(res, 403, 'Cannot overwrite an ancestor of the source');
            if (lockDenied(req, destDav)) return sendText(res, 423, 'Destination is locked');
            var overwrite = String((req.headers && req.headers.overwrite) || 'T').toUpperCase() !== 'F';
            var srcFull = resolveDav(root, davPath);
            var dstFull = resolveDav(root, destDav);
            safePath(root, srcFull, function (srcSafe) {
                if (!srcSafe) return sendText(res, 404, 'Source not found');
                fs.lstat(srcSafe, function (eSrc) {
                    if (eSrc) return sendText(res, 404, 'Source not found');
                    safePath(root, dstFull, function (dstSafe) {
                        if (!dstSafe || dstSafe === root) return sendText(res, 409, 'Invalid destination');
                        if (srcSafe === dstSafe) return sendText(res, 403, 'Source and destination are identical');
                        if (dstSafe.indexOf(srcSafe + '/') === 0 || srcSafe.indexOf(dstSafe + '/') === 0) {
                            return sendText(res, 403, 'Source and destination overlap');
                        }
                        fs.lstat(dstSafe, function (eDst) {
                            var existed = !eDst;
                            if (existed && !overwrite) return sendText(res, 412, 'Destination exists');
                            function proceed() {
                                if (isMove) {
                                    fs.rename(srcSafe, dstSafe, function (rErr) {
                                        if (!rErr) {
                                            clearLocksUnder(davPath);
                                            return sendEmpty(res, existed ? 204 : 201);
                                        }
                                        if (rErr.code !== 'EXDEV') return sendText(res, 500, 'Move failed');
                                        copyTree(srcSafe, dstSafe, root, function (cErr) {
                                            if (cErr) return sendText(res, 500, 'Move copy failed');
                                            rmTree(srcSafe, root, function () {
                                                clearLocksUnder(davPath);
                                                sendEmpty(res, existed ? 204 : 201);
                                            });
                                        });
                                    });
                                    return;
                                }
                                copyTree(srcSafe, dstSafe, root, function (cErr) {
                                    if (cErr) return sendText(res, 500, 'Copy failed');
                                    sendEmpty(res, existed ? 204 : 201);
                                });
                            }
                            if (existed) {
                                rmTree(dstSafe, root, function (rmErr) {
                                    if (rmErr) return sendText(res, 500, 'Could not overwrite destination');
                                    proceed();
                                });
                            } else {
                                proceed();
                            }
                        });
                    }, { noSymlink: true, noRootTarget: true });
                });
            }, { noRootTarget: true });
        });
    }

    function handleLock(req, res, davPath, root) {
        if (!cfg.enableLocks) return sendText(res, 501, 'Locking disabled');
        if (cfg.readOnly) return sendText(res, 403, 'Read-only server');
        readSmallBody(req, function (bErr, body) {
            if (bErr) return sendText(res, 413, bErr);
            sweepLocks();
            var existing = getLock(davPath);
            if (existing) {
                if (!ifHeaderHasToken(req, existing.token)) return sendText(res, 423, 'Already locked');
                existing.exp = Date.now() + cfg.lockTtlSec * 1000;
                var refreshXml = '<?xml version="1.0" encoding="utf-8"?>\n<D:prop xmlns:D="DAV:">' + lockDiscoveryXml(existing) + '</D:prop>';
                return sendXml(res, 200, refreshXml, { 'Lock-Token': '<' + existing.token + '>' });
            }
            if (Object.keys(locks).length >= MAX_LOCKS) {
                return sendText(res, 507, 'Too many active locks');
            }
            var full = resolveDav(root, davPath);
            if (!full) return sendText(res, 404, 'Not found');
            safePath(root, full, function (safe) {
                if (!safe) return sendText(res, 409, 'Parent directory missing');
                var scope = /<[^:>]*:?shared\b/i.test(body || '') ? 'shared' : 'exclusive';
                var ownerM = /<[^:>]*:?owner[^>]*>([\s\S]*?)<\/[^:>]*:?owner>/i.exec(body || '');
                var owner = ownerM ? ownerM[1].replace(/<[^>]+>/g, '').trim().slice(0, 64) : cfg.user;
                var rec = {
                    token: newLockToken(),
                    scope: scope,
                    owner: owner || cfg.user,
                    exp: Date.now() + cfg.lockTtlSec * 1000
                };
                locks[davPath] = rec;
                var xml = '<?xml version="1.0" encoding="utf-8"?>\n<D:prop xmlns:D="DAV:">' + lockDiscoveryXml(rec) + '</D:prop>';
                sendXml(res, 200, xml, { 'Lock-Token': '<' + rec.token + '>' });
            });
        });
    }

    function handleUnlock(req, res, davPath) {
        if (!cfg.enableLocks) return sendText(res, 501, 'Locking disabled');
        var hdr = String((req.headers && req.headers['lock-token']) || '').replace(/[<>\s]/g, '');
        var rec = getLock(davPath);
        if (!rec || !hdr || rec.token !== hdr) return sendText(res, 409, 'Lock token mismatch');
        delete locks[davPath];
        sendEmpty(res, 204);
    }

    function dispatchAuthed(req, res) {
        var method = String(req.method || 'GET').toUpperCase();
        if (method === 'OPTIONS') return handleOptions(req, res);
        var rawDavPath = decodeDavPath(req.url);
        if (!rawDavPath) return sendText(res, 400, 'Invalid path');
        getRoot(false, function (root) {
            if (!root) { log('503 ' + method + ' ' + rawDavPath + ' (no USB)'); return sendText(res, 503, 'No USB drive found'); }
            resolveVirtualDav(root, rawDavPath, function (davPath, hrefPrefix) {
                if (method === 'PROPFIND') return handlePropfind(req, res, davPath, root, hrefPrefix);
                if (method === 'PROPPATCH') return handleProppatch(req, res, davPath, root, hrefPrefix);
                if (method === 'GET') return handleGetOrHead(req, res, davPath, root, false, hrefPrefix);
                if (method === 'HEAD') return handleGetOrHead(req, res, davPath, root, true, hrefPrefix);
                if (method === 'PUT') {
                    preflightPut(req, res, davPath, root, function (safe, isNew) {
                        streamPut(req, res, safe, isNew);
                    });
                    return;
                }
                if (method === 'MKCOL') return handleMkcol(req, res, davPath, root);
                if (method === 'DELETE') return handleDelete(req, res, davPath, root);
                if (method === 'COPY') return handleCopyOrMove(req, res, davPath, root, false);
                if (method === 'MOVE') return handleCopyOrMove(req, res, davPath, root, true);
                if (method === 'LOCK') return handleLock(req, res, davPath, root);
                if (method === 'UNLOCK') return handleUnlock(req, res, davPath);
                sendText(res, 405, 'Method not allowed');
            });
        });
    }

    function onRequest(req, res) {
        req.on('error', noop);
        res.on('error', noop);
        checkAuth(req, res, function () { dispatchAuthed(req, res); });
    }

    function onCheckContinue(req, res) {
        req.on('error', noop);
        res.on('error', noop);
        checkAuth(req, res, function () {
            var method = String(req.method || '').toUpperCase();
            if (method !== 'PUT') { res.writeContinue(); dispatchAuthed(req, res); return; }
            var rawDavPath = decodeDavPath(req.url);
            if (!rawDavPath) return sendText(res, 400, 'Invalid path');
            getRoot(false, function (root) {
                if (!root) return sendText(res, 503, 'No USB drive found');
                resolveVirtualDav(root, rawDavPath, function (davPath) {
                    preflightPut(req, res, davPath, root, function (safe, isNew) {
                        res.writeContinue();
                        streamPut(req, res, safe, isNew);
                    });
                });
            });
        });
    }

    // ---- lifecycle ----------------------------------------------------------

    function closeServerAndSockets(cb) {
        if (retryTimer) {
            clearTimeout(retryTimer);
            retryTimer = null;
        }
        listening = false;
        var old = server;
        server = null;
        var live = activeSockets.slice();
        activeSockets = [];
        for (var i = 0; i < live.length; i++) {
            try { live[i].destroy(); } catch (e) {}
        }
        locks = Object.create(null);
        if (!old) { if (cb) cb(); return; }
        var doneCalled = false;
        var t = null;
        function done() {
            if (doneCalled) return;
            doneCalled = true;
            if (t) { clearTimeout(t); t = null; }
            if (cb) cb();
        }
        t = setTimeout(done, 400);
        if (t.unref) t.unref();
        try {
            old.close(done);
        } catch (e) {
            done();
        }
    }

    function start(cb) {
        startSeq += 1;
        var seq = startSeq;
        cfg = mixConfig(ctx.config.get());
        clearAuthCache();
        boundPort = cfg.port;
        lastError = null;
        startedAt = Date.now();
        var told = false;
        function fin(err) { if (told) return; told = true; if (cb) cb(err || null); }

        function tryListen(retriesLeft) {
            if (seq !== startSeq) return fin(null);
            var s = http.createServer(onRequest);
            server = s;
            s.maxConnections = cfg.maxClients;
            if (typeof s.keepAliveTimeout === 'number') s.keepAliveTimeout = 15000;
            s.on('checkContinue', onCheckContinue);
            s.on('connection', function (sock) {
                sock.on('error', function () { try { sock.destroy(); } catch (e) {} });
                activeSockets.push(sock);
                var idleMs = cfg.idleSec * 1000;
                if (idleMs > 0) sock.setTimeout(idleMs);
                sock.on('timeout', function () { try { sock.destroy(); } catch (e) {} });
                sock.on('close', function () {
                    var at = activeSockets.indexOf(sock);
                    if (at >= 0) activeSockets.splice(at, 1);
                });
            });
            var settled = false;
            s.on('error', function (e) {
                if (settled) return;
                settled = true;
                listening = false;
                if (server === s) server = null;
                try { s.close(); } catch (ce) {}
                var code = e && e.code ? e.code : (e && e.message ? e.message : 'error');
                if (code === 'EADDRINUSE' && seq === startSeq && retriesLeft > 0) {
                    retryTimer = setTimeout(function () {
                        retryTimer = null;
                        tryListen(retriesLeft - 1);
                    }, 250);
                    return;
                }
                lastError = 'listen: ' + code;
                log(lastError);
                fin(lastError);
            });
            s.listen(cfg.port, '0.0.0.0', function () {
                if (settled) return;
                settled = true;
                if (seq !== startSeq) { try { s.close(); } catch (ce) {} return fin(null); }
                boundPort = cfg.port;
                listening = true;
                lastError = null;
                log('listening on port ' + boundPort);
                fin(null);
            });
        }

        closeServerAndSockets(function () {
            if (seq !== startSeq) return fin(null);
            getRoot(true, function () {});
            tryListen(3);
        });
    }

    function stop(cb) {
        startSeq += 1;
        closeServerAndSockets(function () {
            log('stopped');
            if (cb) cb();
        });
    }

    function status() {
        var st = {
            state: lastError ? 'error' : (listening ? 'listening' : 'stopped'),
            user: cfg.user,
            ip: detectTvIp(),
            port: boundPort || cfg.port,
            readOnly: cfg.readOnly === true,
            defaultCreds: cfg.user === 'tv' && !cfg.pwHash && String(cfg.password) === 'tv',
            root: rootCache,
            usb: usbCache,
            clients: activeSockets.length,
            locks: activeLockCount(),
            streamHwmKb: cfg.streamHwmKb,
            uptimeSec: startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0,
            events: events.slice().reverse(),
            error: lastError
        };
        listMounts(function (found) {
            if (!rootCache && cfg.root === 'auto' && found.length) {
                resolveRoot(found[0], function (r) { if (r) rootCache = r; });
            }
        });
        if (!rootCache && cfg.root && cfg.root !== 'auto') {
            resolveRoot(cfg.root, function (r) { if (r) rootCache = r; });
        }
        return st;
    }

    // ---- Vetro dashboard tab ------------------------------------------------

    function sendJson(res, code, obj) {
        if (!resAlive(res)) return;
        res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(obj));
    }

    function publicCfg() {
        var o = {}, k;
        for (k in cfg) {
            if (cfg.hasOwnProperty(k) && k !== 'password' && k !== 'pwSalt' && k !== 'pwHash') o[k] = cfg[k];
        }
        o.hasPassword = !!(cfg.pwHash || (cfg.password && cfg.password !== DEFAULTS.password));
        return o;
    }

    function readBody(req, cb) {
        if (req && req.body !== undefined && req.body !== null) {
            var b = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
            return cb(null, b);
        }
        var body = '';
        var dec = new StringDecoder('utf8');
        var done = false;
        function finish(err) { if (done) return; done = true; cb(err || null, err ? null : body); }
        req.on('data', function (d) {
            if (done) return;
            body += dec.write(d);
            if (body.length > 100000) {
                try { if (req.destroy) req.destroy(); else if (req.socket) req.socket.destroy(); } catch (e) {}
                finish('Body too large');
            }
        });
        req.on('end', function () { if (done) return; body += dec.end(); finish(null); });
        req.on('error', function () { finish('Read error'); });
    }

    function saveSettings(body, res) {
        var p;
        try { p = JSON.parse(body); } catch (e) { return sendJson(res, 400, { ok: false, error: 'Invalid JSON' }); }
        if (!p || typeof p !== 'object' || Array.isArray(p)) return sendJson(res, 400, { ok: false, error: 'Send a JSON object' });
        var src = {}, k;
        for (k in cfg) { if (cfg.hasOwnProperty(k)) src[k] = cfg[k]; }
        if (p.password !== undefined && typeof p.password !== 'string') {
            return sendJson(res, 400, { ok: false, error: 'Password must be a string' });
        }
        if (typeof p.password === 'string' && !p.password) delete p.password;
        if (typeof p.password === 'string' && p.password &&
            (p.password.length < 2 || p.password.length > 64 || /[\u0000-\u001f\u007f]/.test(p.password))) {
            return sendJson(res, 400, { ok: false, error: 'Password must be 2 to 64 characters without control characters' });
        }
        if (p.user !== undefined && !/^[A-Za-z0-9._-]{1,32}$/.test(String(p.user))) {
            return sendJson(res, 400, { ok: false, error: 'User must be 1 to 32 letters, digits, dot, dash or underscore' });
        }
        if (p.root !== undefined) {
            var trimRoot = String(p.root).trim().replace(/\/+$/, '') || 'auto';
            if (trimRoot !== 'auto') {
                var rerr = rootPathError(trimRoot);
                if (rerr) return sendJson(res, 400, { ok: false, error: rerr });
            }
        }
        for (k in p) {
            if (!DEFAULTS.hasOwnProperty(k)) continue;
            if (k !== 'readOnly' && k !== 'enableLocks' && k !== 'enableRange' && (typeof p[k] === 'object' || typeof p[k] === 'function')) {
                return sendJson(res, 400, { ok: false, error: 'Wrong type for ' + k });
            }
            if (k === 'password') {
                var hp = hashPassword(String(p[k]));
                src.pwSalt = hp.salt;
                src.pwHash = hp.hash;
                delete src.password;
                continue;
            }
            if (k === 'pwSalt' || k === 'pwHash') continue;
            if (k === 'root') {
                src.root = String(p.root).trim().replace(/\/+$/, '') || 'auto';
                continue;
            }
            src[k] = p[k];
        }
        if (!src.pwHash && src.password && String(src.password) !== DEFAULTS.password) {
            var mh = hashPassword(String(src.password));
            src.pwSalt = mh.salt;
            src.pwHash = mh.hash;
            delete src.password;
        }
        var next = mixConfig(src);
        var portChanged = next.port !== boundPort;
        var maxChanged = next.maxClients !== cfg.maxClients;
        var rootChanged = String(next.root) !== String(cfg.root);
        try {
            if (ctx && ctx.config && typeof ctx.config.set === 'function') {
                ctx.config.set(next);
            }
        } catch (e) {
            return sendJson(res, 500, { ok: false, error: 'Could not save config: ' + (e && e.message ? e.message : e) });
        }
        cfg = next;
        clearAuthCache();
        if (!cfg.enableLocks) locks = Object.create(null);
        if (server && maxChanged) server.maxConnections = cfg.maxClients;
        if (rootChanged) {
            rootCache = null;
            if (cfg.root && cfg.root !== 'auto') resolveRoot(cfg.root, function (r) { if (r) rootCache = r; });
        }
        log('settings saved' + (portChanged ? ' (port ' + cfg.port + ')' : ''));
        start(function (err) {
            if (err) return sendJson(res, 200, { ok: false, error: 'Saved, but port ' + cfg.port + ' did not open: ' + err, config: publicCfg() });
            sendJson(res, 200, { ok: true, restarted: true, port: boundPort, config: publicCfg() });
        });
    }

    function uiPage(res, isHead) {
        var html = [
            '<!doctype html><html><head><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width,initial-scale=1">',
            '<meta name="color-scheme" content="light dark">',
            '<title>WebDAV</title>',
            '<style>',
            'body{font:14px/1.5 system-ui,sans-serif;margin:16px;max-width:760px}',
            'h2,h3{margin:.7em 0 .25em}',
            'table{border-collapse:collapse}',
            'td{padding:4px 10px 4px 0;vertical-align:middle}',
            'input,button{font:inherit;padding:4px 8px}',
            'button{cursor:pointer}',
            '.small{opacity:.7}',
            'code{background:rgba(127,127,127,.18);padding:1px 4px}',
            '#msg{font-weight:bold;color:#2a7}',
            '.st{opacity:.85;white-space:pre-wrap}',
            '#events{white-space:pre-wrap;word-break:break-word;font:12px/1.4 monospace;opacity:.8;max-height:180px;overflow:auto;margin:.3em 0}',
            '</style></head><body>',
            '<h2>USB WebDAV Server</h2>',
            '<div id="status" class="st">loading...</div>',
            '<h3>Settings</h3>',
            '<form id="f"><table>',
            '<tr><td>User</td><td><input id="user" size="16"></td></tr>',
            '<tr><td>Password</td><td><input id="password" type="password" size="16" placeholder="(unchanged)"></td></tr>',
            '<tr><td></td><td><span id="pwnote" class="small"></span></td></tr>',
            '<tr><td>Port</td><td><input id="port" size="6"> <span class="small">WebDAV listening port</span></td></tr>',
            '<tr><td>Root path</td><td><input id="root" size="34"> <button type="button" id="usb">Detect USB</button></td></tr>',
            '<tr><td>Read-only</td><td><input type="checkbox" id="readOnly"></td></tr>',
            '<tr><td>Max clients</td><td><input id="maxClients" size="4"></td></tr>',
            '<tr><td>Idle timeout, s</td><td><input id="idleSec" size="6"> <span class="small">0 = never</span></td></tr>',
            '<tr><td>Stream buffer, KiB</td><td><input id="streamHwmKb" size="4"> <span class="small">16-128 (32 recommended)</span></td></tr>',
            '<tr><td>Lock TTL, s</td><td><input id="lockTtlSec" size="6"> <span class="small">Finder / Explorer write locks</span></td></tr>',
            '<tr><td>Enable LOCK/UNLOCK</td><td><input type="checkbox" id="enableLocks"></td></tr>',
            '<tr><td>Enable Range seeking</td><td><input type="checkbox" id="enableRange"></td></tr>',
            '</table><p><button type="button" id="save">Save</button> <button type="button" id="restart">Restart WebDAV</button> <span id="msg"></span></p></form>',
            '<h3>Recent events</h3>',
            '<div id="events" class="small">loading...</div>',
            '<h3>Connect</h3>',
            '<p>macOS Finder (Cmd+K): <code id="davUrl"></code><br>',
            'Windows Explorer: Map Network Drive to <code id="davUrl2"></code> (or <code id="davNetUse"></code>)<br>',
            'VLC / Kodi: Add WebDAV network source on <code id="davHostPort"></code></p>',
            '<script>',
            'var FIELDS=["user","password","port","root","maxClients","idleSec","streamHwmKb","lockTtlSec"];',
            'function jget(u,cb){fetch(u).then(function(r){return r.json()}).then(cb).catch(function(e){cb({error:String(e)})})}',
            'function renderStatus(s){var el=document.getElementById("status");var ev=document.getElementById("events");',
            'var h=s&&s.ip?s.ip:((location.hostname&&location.hostname!=="127.0.0.1"&&location.hostname!=="localhost")?location.hostname:"TV_IP");',
            'var p=(s&&s.port)||8085;var u="http://"+h+":"+p+"/";',
            'document.getElementById("davUrl").textContent=u;',
            'document.getElementById("davUrl2").textContent=u;',
            'document.getElementById("davNetUse").textContent="net use Z: http://"+h+":"+p+" /user:"+((s&&s.user)||"tv")+" YOUR_PASSWORD";',
            'document.getElementById("davHostPort").textContent=h+":"+p;',
            'if(!s||s.error){el.textContent=s&&s.error?("Error: "+s.error):"no status";if(s&&s.events&&s.events.length)ev.textContent=s.events.join("\\n");return}',
            'el.textContent=u+" · port "+s.port+" · user "+s.user+(s.defaultCreds?" (default credentials)":"")+" · sockets "+s.clients+" · locks "+s.locks+" · buf "+s.streamHwmKb+" KiB · root "+(s.root||"none")+" · up "+s.uptimeSec+"s";',
            'el.textContent+=" · mounts: "+(s.usb&&s.usb.length?s.usb.join(", "):"none");',
            'ev.textContent=s.events&&s.events.length?s.events.join("\\n"):"nothing yet"}',
            'function fill(c){FIELDS.forEach(function(id){var el=document.getElementById(id);if(!el)return;if(id==="password"){el.value="";return}el.value=c[id]!==undefined?c[id]:""});',
            'document.getElementById("readOnly").checked=c.readOnly===true||c.readOnly==="true";',
            'document.getElementById("enableLocks").checked=c.enableLocks!==false&&c.enableLocks!=="false";',
            'document.getElementById("enableRange").checked=c.enableRange!==false&&c.enableRange!=="false";',
            'document.getElementById("pwnote").textContent=c.hasPassword?"A password is set - leave blank to keep it.":"Default credentials active - set a strong password."}',
            'function refreshAll(){jget("status",renderStatus)}',
            'jget("settings",fill);refreshAll();',
            'document.getElementById("usb").onclick=function(){jget("usb",function(d){',
            'if(d&&d.mounts&&d.mounts.length){document.getElementById("root").value=d.mounts[0];',
            'document.getElementById("status").textContent="Mounts: "+d.mounts.join(", ")}',
            'else document.getElementById("status").textContent="No USB mount found - is the drive plugged in?"})};',
            'document.getElementById("restart").onclick=function(){var btn=this;var m=document.getElementById("msg");',
            'btn.disabled=true;m.textContent="Restarting...";',
            'fetch("restart",{method:"POST",headers:{"Content-Type":"text/plain"},body:""})',
            '.then(function(r){return r.json()}).then(function(r){btn.disabled=false;',
            'if(r&&r.ok){m.textContent="Restarted on port "+r.port+".";refreshAll()}',
            'else{m.textContent="Error: "+(r&&r.error?r.error:"unknown");refreshAll()}})',
            '.catch(function(e){btn.disabled=false;m.textContent="Error: "+String(e)})};',
            'function submitSave(){var btn=document.getElementById("save");var m=document.getElementById("msg");',
            'btn.disabled=true;m.textContent="Saving...";',
            'var o={};FIELDS.forEach(function(id){var el=document.getElementById(id);if(el)o[id]=el.value});',
            'o.readOnly=document.getElementById("readOnly").checked;',
            'o.enableLocks=document.getElementById("enableLocks").checked;',
            'o.enableRange=document.getElementById("enableRange").checked;',
            'fetch("settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(o)})',
            '.then(function(r){return r.json()}).then(function(r){btn.disabled=false;',
            'if(r&&r.ok){m.textContent="Saved (port "+(r.port||document.getElementById("port").value)+").";jget("settings",fill);refreshAll()}',
            'else{m.textContent="Error: "+(r&&r.error?r.error:"unknown");refreshAll()}})',
            '.catch(function(e){btn.disabled=false;m.textContent="Error: "+String(e)})};',
            'document.getElementById("save").onclick=submitSave;',
            'document.getElementById("f").onsubmit=function(ev){ev.preventDefault();submitSave();return false};',
            '</script></body></html>'
        ].join('\n');
        if (!resAlive(res)) return;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html, 'utf8'), 'Cache-Control': 'no-store' });
        if (isHead) res.end(); else res.end(html);
    }

    function route(req, res, sub) {
        try {
            sub = String(sub || '').replace(/\?.*$/, '').replace(/^\/+|\/+$/g, '').replace(/^ui\//, '');
            if ((sub === 'ui' || sub === '') && (req.method === 'GET' || req.method === 'HEAD')) { uiPage(res, req.method === 'HEAD'); return true; }
            if (sub === 'status') {
                if (req.method !== 'GET') { sendJson(res, 405, { error: 'GET only' }); return true; }
                sendJson(res, 200, status());
                return true;
            }
            if (sub === 'restart') {
                if (req.method !== 'POST') { sendJson(res, 405, { error: 'POST only' }); return true; }
                log('restart requested');
                start(function (err) {
                    if (err) return sendJson(res, 200, { ok: false, error: err, port: boundPort });
                    sendJson(res, 200, { ok: true, port: boundPort });
                });
                return true;
            }
            if (sub === 'usb') {
                if (req.method !== 'GET') { sendJson(res, 405, { error: 'GET only' }); return true; }
                listMounts(true, function (found) {
                    sendJson(res, 200, { mounts: found, current: rootCache });
                });
                return true;
            }
            if (sub === 'settings' || sub === 'config') {
                if (req.method === 'GET') { sendJson(res, 200, publicCfg()); return true; }
                if (req.method === 'POST') {
                    readBody(req, function (err, body) {
                        if (err) return sendJson(res, 400, { ok: false, error: err });
                        saveSettings(body, res);
                    });
                    return true;
                }
                sendJson(res, 405, { error: 'GET or POST' });
                return true;
            }
            return false;
        } catch (e) {
            try { sendJson(res, 500, { error: String(e && e.message ? e.message : e) }); } catch (e2) {}
            return true;
        }
    }

    return {
        start: start,
        stop: stop,
        status: status,
        route: route
    };
};
