// 互动记忆 · 隔离原型 store（追加式事件日志，可恢复归档，不依赖 Hindsight 抽取）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const norm = (s) => (s || '').replace(/\s+/g, '').toLowerCase();
export const hashText = (s) => crypto.createHash('sha256').update(norm(s)).digest('hex').slice(0, 16);

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'im-events.jsonl');
    this.records = new Map();
    this.seq = 0;
    this.version = '0';
    this.error = null;
    fs.mkdirSync(dir, { recursive: true });
    this.load();
  }

  load() {
    this.records = new Map();
    this.seq = 0;
    if (!fs.existsSync(this.file)) { this.version = '0'; return; }
    const lines = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
    for (const line of lines) {
      let ev;
      try { ev = JSON.parse(line); } catch { this.error = `bad event line at seq ${this.seq}`; continue; }
      this.seq = Math.max(this.seq, ev.seq ?? 0);
      this.fold(ev);
    }
    this.version = this.computeVersion();
  }

  computeVersion() {
    const data = fs.existsSync(this.file) ? fs.readFileSync(this.file) : Buffer.alloc(0);
    return crypto.createHash('sha1').update(data).digest('hex').slice(0, 12);
  }

  fold(ev) {
    const now = Date.now();
    const r = this.records.get(ev.id);
    switch (ev.op) {
      case 'add':
        this.records.set(ev.id, {
          id: ev.id, cat: ev.cat, text: ev.text, quote: ev.quote ?? ev.text,
          source: ev.source || null, status: ev.status || 'active',
          ttlDays: ev.ttlDays ?? null, confirmed: !!ev.confirmed,
          reason: ev.reason || null, supersedes: ev.supersedes || null,
          createdAt: ev.ts, updatedAt: ev.ts, pinned: false,
        });
        break;
      case 'update':
        if (r) { r.text = ev.text; r.quote = ev.quote ?? ev.text; r.updatedAt = ev.ts; r.cat = ev.cat || r.cat; }
        break;
      case 'archive': if (r) { r.status = 'archived'; r.updatedAt = ev.ts; } break;
      case 'restore': if (r) { r.status = 'active'; r.updatedAt = ev.ts; } break;
      case 'expire': if (r) { r.status = 'expired'; r.updatedAt = ev.ts; } break;
      case 'confirm': if (r) { r.status = 'active'; r.confirmed = true; r.updatedAt = ev.ts; } break;
      case 'pin': if (r) { r.pinned = true; r.updatedAt = ev.ts; } break;
      case 'unpin': if (r) { r.pinned = false; r.updatedAt = ev.ts; } break;
      default: break;
    }
    // 到期在读取时判定（不写事件）
    for (const rec of this.records.values()) {
      if (rec.status === 'active' && rec.ttlDays != null && now > rec.createdAt + rec.ttlDays * 86400_000) {
        rec.status = 'expired';
      }
    }
  }

  append(ev) {
    this.seq += 1;
    const full = { seq: this.seq, ts: Date.now(), ...ev };
    fs.appendFileSync(this.file, JSON.stringify(full) + '\n', 'utf8');
    this.fold(full);
    this.version = this.computeVersion();
    return full;
  }

  get(id) { return this.records.get(id) || null; }
  all() { return [...this.records.values()]; }
  active() { return this.all().filter((r) => r.status === 'active'); }
}
