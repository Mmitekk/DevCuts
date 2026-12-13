// DevCuts manifest builder — scans media/ and writes data/manifest.json
// Usage: node tools/build-manifest.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA_DIR = path.join(ROOT, 'media');
const OUT_FILE = path.join(ROOT, 'data', 'manifest.json');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v']);

function isHiddenOrIgnored(name) {
  return name.startsWith('.') || name === 'Thumbs.db';
}

function getKind(ext) {
  const lower = ext.toLowerCase();
  if (IMAGE_EXTS.has(lower)) return 'image';
  if (VIDEO_EXTS.has(lower)) return 'video';
  return null;
}

function humanTitle(filename) {
  const base = path.basename(filename, path.extname(filename));
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || filename;
}

// Read image dimensions from headers without external dependencies
function readImageDimensions(filePath, ext) {
  try {
    const lower = ext.toLowerCase();
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const data = buf.subarray(0, bytesRead);

    if (lower === '.png' && data.length >= 24) {
      if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
        return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
      }
    }

    if (lower === '.gif' && data.length >= 10) {
      if (data.subarray(0, 3).toString('ascii') === 'GIF') {
        return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
      }
    }

    if ((lower === '.jpg' || lower === '.jpeg') && data.length >= 4) {
      let i = 2;
      while (i + 9 < data.length) {
        if (data[i] !== 0xff) break;
        const marker = data[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { width: data.readUInt16BE(i + 7), height: data.readUInt16BE(i + 5) };
        }
        const len = data.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }

    if (lower === '.webp' && data.length >= 30) {
      if (data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP') {
        const chunk = data.subarray(12, 16).toString('ascii');
        if (chunk === 'VP8 ' && data.length >= 30) {
          return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
        }
        if (chunk === 'VP8L' && data.length >= 25) {
          const b = data.readUInt32LE(21);
          return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
        }
        if (chunk === 'VP8X' && data.length >= 30) {
          const w = 1 + (data[24] | (data[25] << 8) | (data[26] << 16));
          const h = 1 + (data[27] | (data[28] << 8) | (data[29] << 16));
          return { width: w, height: h };
        }
      }
    }
  } catch {
    // ignore unreadable dimensions
  }
  return null;
}

// Parse timestamp from common screenshot/recording filenames (e.g. "2026-12-10 010111" or "2026-12-10_01-01-11")
function parseDateFromFilename(filename) {
  const m = /(\d{4})-(\d{2})-(\d{2})[ _T-](\d{2})[:-]?(\d{2})[:-]?(\d{2})/.exec(filename);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const compact = /(\d{4})(\d{2})(\d{2})[ _-](\d{2})(\d{2})(\d{2})/.exec(filename);
  if (compact) {
    const iso = `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z`;
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

// Get last commit timestamp for a relative path; fallback to file mtime
function getGitTimestampMap() {
  const map = new Map();
  try {
    const out = execFileSync(
      'git',
      ['-c', 'core.quotepath=false', 'log', '--name-only', '--format=__TS__%cI', '--', 'media/'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
    );
    let currentTs = null;
    for (const rawLine of out.split(/\r?\n/)) {
      const line = rawLine.trim().replace(/^"(.*)"$/, '$1');
      if (!line) continue;
      if (line.startsWith('__TS__')) {
        currentTs = line.slice(6);
      } else if (currentTs && !map.has(line)) {
        map.set(line, currentTs);
      }
    }
  } catch {
    // git not available or no commits yet
  }
  return map;
}

function encodeWebPath(relPosix) {
  return relPosix.split('/').map(encodeURIComponent).join('/');
}

function buildFileEntry(absPath, relPosix, gitTsMap) {
  const ext = path.extname(absPath);
  const kind = getKind(ext);
  if (!kind) return null;

  const stat = fs.statSync(absPath);
  const filename = path.basename(absPath);
  const addedAt = parseDateFromFilename(filename) || gitTsMap.get(relPosix) || stat.mtime.toISOString();
  const dims = kind === 'image' ? readImageDimensions(absPath, ext) : null;

  return {
    id: crypto.createHash('sha1').update(relPosix).digest('hex').slice(0, 12),
    kind,
    title: humanTitle(absPath),
    filename: path.basename(absPath),
    ext: ext.toLowerCase().replace(/^\./, ''),
    src: encodeWebPath(relPosix),
    path: relPosix,
    size: stat.size,
    width: dims ? dims.width : null,
    height: dims ? dims.height : null,
    addedAt,
  };
}

function collectFilesRecursive(dirAbs, dirRelPosix, gitTsMap, out = []) {
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  for (const entry of entries) {
    if (isHiddenOrIgnored(entry.name)) continue;
    const childAbs = path.join(dirAbs, entry.name);
    const childRel = `${dirRelPosix}/${entry.name}`;
    if (entry.isDirectory()) {
      collectFilesRecursive(childAbs, childRel, gitTsMap, out);
    } else if (entry.isFile()) {
      const item = buildFileEntry(childAbs, childRel, gitTsMap);
      if (item) out.push(item);
    }
  }
  return out;
}

export function buildManifest() {
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }

  const gitTsMap = getGitTimestampMap();
  const items = [];
  const topEntries = fs.readdirSync(MEDIA_DIR, { withFileTypes: true });

  for (const entry of topEntries) {
    if (isHiddenOrIgnored(entry.name)) continue;
    const absPath = path.join(MEDIA_DIR, entry.name);
    const relPosix = `media/${entry.name}`;

    if (entry.isFile()) {
      const fileItem = buildFileEntry(absPath, relPosix, gitTsMap);
      if (fileItem) items.push(fileItem);
    } else if (entry.isDirectory()) {
      const children = collectFilesRecursive(absPath, relPosix, gitTsMap);
      if (!children.length) continue;

      children.sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt) || a.filename.localeCompare(b.filename, 'ru'));
      const latestAt = children.reduce(
        (max, c) => (new Date(c.addedAt) > new Date(max) ? c.addedAt : max),
        children[0].addedAt
      );
      const imageCount = children.filter((c) => c.kind === 'image').length;
      const videoCount = children.filter((c) => c.kind === 'video').length;

      items.push({
        id: 'col-' + crypto.createHash('sha1').update(relPosix).digest('hex').slice(0, 10),
        kind: 'collection',
        title: entry.name,
        path: relPosix,
        addedAt: latestAt,
        count: children.length,
        imageCount,
        videoCount,
        previews: children.slice(0, 4).map((c) => ({
          kind: c.kind,
          src: c.src,
          width: c.width,
          height: c.height,
        })),
        items: children,
      });
    }
  }

  items.sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt) || a.title.localeCompare(b.title, 'ru'));

  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    stats: {
      total: items.length,
      images: items.filter((i) => i.kind === 'image').length,
      videos: items.filter((i) => i.kind === 'video').length,
      collections: items.filter((i) => i.kind === 'collection').length,
    },
    items,
  };

  const hashBase = JSON.stringify(payload.items);
  payload.hash = crypto.createHash('sha1').update(hashBase).digest('hex').slice(0, 16);

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = buildManifest();
  console.log(
    `[DevCuts] manifest built: ${manifest.stats.total} cards ` +
    `(${manifest.stats.images} images, ${manifest.stats.videos} videos, ${manifest.stats.collections} collections), ` +
    `hash=${manifest.hash}`
  );
}
