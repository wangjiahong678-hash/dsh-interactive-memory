import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

test('fresh adapter skips capture, injection and tool execution', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'im-defaults-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  for (const f of ['index.mjs','lib']) cpSync(new URL(f,import.meta.url),join(dir,f),{recursive:true});
  const {apply} = await import(pathToFileURL(join(dir,'index.mjs')));
  const tools = [];
  let step;
  apply({on:(_,fn)=>{step=fn},inject:(_,fn)=>fn({tools:{register:x=>tools.push(x)}})});
  const decision={kind:'enter',messages:[{source:{kind:'user'},content:[{type:'text',text:'记住：测试示例'}]}]};
  assert.equal(await step({agent:{session:{header:{id:'test'}}}},async()=>decision),decision);
  assert.ok(tools.length);
  for (const tool of tools) assert.equal(await tool.execute({}),'Memory disabled');
  assert.equal(existsSync(join(dir,'.local')),false);
});
