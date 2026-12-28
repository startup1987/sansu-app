// 計算のチェック。使い方: node tests/check.mjs
// index.html の中の「画面にさわらない部分」だけを読みこんで確かめる。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ctx = vm.createContext({});
for (const [, id, code] of html.matchAll(/<script id="([^"]+)">([\s\S]*?)<\/script>/g)) {
  if (id === 'core' || id.startsWith('unit-')) vm.runInContext(code, ctx, { filename: id });
}
const S = ctx.Sansu;
const plain = (v) => JSON.parse(JSON.stringify(v));
const bunsu = S.units.find(u => u.id === 'bunsu');

// --- 段階1: 1000問 ---
{
  const stage = bunsu.stages[0], seen = new Set();
  for (let round = 0; round < 200; round++) {
    const qs = stage.make();
    assert.equal(qs.length, 5);
    assert.equal(new Set(qs.map(q => `${q.n}/${q.d}`)).size, 5, '同じ問題が1回の中に2度出ない');
    for (const q of qs) {
      seen.add(`${q.n}/${q.d}`);
      assert.ok(Number.isInteger(q.n) && q.d >= 2 && q.d <= 8 && q.n > 0 && q.n < q.d);
      // アプリの判定とは別のやり方（位置を小数でくらべる）で確かめる。正解のめもりは1つだけ
      for (let k = 0; k <= q.d; k++) {
        const right = Math.abs(k / q.d - q.n / q.d) < 1e-9;
        assert.equal(stage.check(q, { n: k, d: q.d }), right);
        if (!right) assert.ok(stage.hint(q, { n: k, d: q.d }).length > 0);
      }
    }
  }
  assert.equal(seen.size, 28, '分母2〜8の分数28こが全部出る');
  console.log('OK 段階1: 1000問');
}

// --- 分数 ---
assert.ok(S.Frac.equal({ n: 2, d: 4 }, { n: 1, d: 2 }));
assert.ok(!S.Frac.equal({ n: 2, d: 5 }, { n: 1, d: 2 }));
assert.deepEqual(plain(S.Frac.reduce({ n: 6, d: 8 })), { n: 3, d: 4 });
assert.deepEqual(plain(S.Frac.reduce({ n: 0, d: 8 })), { n: 0, d: 1 });
console.log('OK 分数の計算');

// --- 日数 ---
const st = (dates, today) => plain(S.streak(dates, today));
assert.deepEqual(st([], '2027-01-01'), { days: 0, broken: false });
assert.deepEqual(st(['2027-01-01', '2027-01-01'], '2027-01-01'), { days: 1, broken: false }, '1日に何回やっても1日');
assert.deepEqual(st(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01'), { days: 3, broken: false }, '年をまたぐ');
assert.deepEqual(st(['2026-12-30', '2026-12-31'], '2027-01-01'), { days: 2, broken: false }, 'きょうがまだでも、きのうまでの日数');
assert.deepEqual(st(['2026-12-30'], '2027-01-01'), { days: 0, broken: true }, 'とぎれた');
assert.deepEqual(st(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01'), { days: 3, broken: false }, 'うるう年');
console.log('OK つづいた日数');

// --- 段階を開ける条件 ---
const res = (...firsts) => firsts.map(first => ({ user: 'A', unit: 'bunsu', stage: 1, first }));
const open2 = (r, user = 'A') => S.isOpen(r, user, 'bunsu', 2);
assert.ok(S.isOpen([], 'A', 'bunsu', 1));
assert.ok(!open2([]) && !open2(res(5)) && !open2(res(4, 3, 4)) && !open2(res(3, 3)));
assert.ok(open2(res(4, 4)) && open2(res(2, 5, 4)));
assert.ok(open2(res(4, 4, 0)), '一度開いたら閉じない');
assert.ok(!open2(res(4, 4), 'B'), 'AとBは別');
assert.ok(!S.isOpen(res(4, 4), 'A', 'bunsu', 3));
console.log('OK 段階を開ける条件');

// --- 書き出し ---
assert.equal(S.toLines([
  { date: '2027-01-01', user: 'A', unit: 'bunsu', stage: 1, count: 5, first: 4, seconds: 93 },
  { date: '2027-01-02', user: 'B', unit: 'bunsu', stage: 1, count: 5, first: 5, seconds: 60 },
]), '2027-01-01,A,分数,1,5,4,93\n2027-01-02,B,分数,1,5,5,60');
console.log('OK 書き出しの形');
