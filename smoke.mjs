import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {InteractiveMemory} from './lib/hooks.mjs';
globalThis.fetch = async () => { throw Error('Network disabled'); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'im-test-'));
try {
  const open = () => new InteractiveMemory({dir, autoCapture:false, oldClient:null});
  const m = open();
  const save = () => m.handleUserTurn({session:'demo',text:'记住：示例项目交接使用纯文本代码块'});
  await save();
  await save();
  assert.equal(m.store.active().length,1);
  const next = open();
  const result = await next.handleUserTurn({session:'other',text:'示例项目交接'});
  assert.match(result.injection, /纯文本代码块/);
  next.forget(next.store.active()[0].id);
  assert.equal(open().store.active().length,0);
  console.log('PASS save, deduplicate, reload, recall, archive');
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
