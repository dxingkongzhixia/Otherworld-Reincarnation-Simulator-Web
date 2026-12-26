// Verify docs/magic-regions/*.md:
// 1) every backticked numeric event id exists in the merged magic world;
// 2) every region doc covers all overlay long-line event ids for its continent;
// 3) README links all five region docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ window: {} });
for (const path of ['data/magic.js', 'core/engine/engine-core.js']) {
  vm.runInContext(fs.readFileSync(new URL('../web/' + path, import.meta.url), 'utf8'), ctx);
}
const { World } = ctx.window.IsekaiCore;
const world = new World(ctx.window.__WORLD_MAGIC__);
const exists = (id) => world.events.has(Number(id)) || world.events.has(String(id));

const DIR = new URL('../docs/magic-regions/', import.meta.url);
const block = (start) => [0, 1, 2, 3, 4, 5, 6, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32].map((n) => start + n);
const docs = [
  { file: 'central-continent.md', name: '中央大陆', ids: [...block(9021200), ...block(9021800)] },
  { file: 'north-continent.md', name: '北大陆', ids: [9021000, 9021001, 9021002, 9021003, 9021004, 9021005, 9021006, 9021010, 9021011, 9021012, 9021013, 9021020, 9021021, 9021022, 9021030, 9021031, 9021032, 9021040, 9021041, 9021042] },
  { file: 'south-continent.md', name: '南大陆', ids: [9021100, 9021101, 9021102, 9021103, 9021104, 9021105, 9021106, 9021110, 9021111, 9021112, 9021113, 9021120, 9021121, 9021122, ...block(9021700)] },
  { file: 'west-continent.md', name: '西大陆', ids: [...block(9021500), ...block(9021600)] },
  { file: 'east-continent.md', name: '东大陆', ids: [...block(9021300), ...block(9021400)] },
];

const readme = fs.readFileSync(new URL('README.md', DIR), 'utf8');
let cited = 0;
for (const doc of docs) {
  assert.ok(readme.includes('(' + doc.file + ')'), `README must link ${doc.file}`);
  const text = fs.readFileSync(new URL(doc.file, DIR), 'utf8');
  for (const id of doc.ids) {
    assert.ok(text.includes('`' + id + '`'), `${doc.file} must index long-line event ${id}`);
  }
  const ids = new Set([...text.matchAll(/`(\d{6,7})`/g)].map((m) => m[1]));
  for (const id of ids) {
    cited++;
    assert.ok(exists(id), `${doc.file} cites missing event id ${id}`);
  }
  assert.ok(text.includes('## 四、人物') || text.includes('## 四、人物'), `${doc.file} must have character section`);
  assert.ok(text.includes('待整理'), `${doc.file} must record open canon issues`);
}
console.log(`PASS magic region docs: ${docs.length} region docs, ${cited} cited ids checked, all long-line events indexed`);
