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

// --- 段階2・3: 1000問ずつ ---
// アプリの計算（Frac）は使わず、問題の数だけから答えを出しなおしてくらべる。
// 大きさは 840（2〜8の全部でわりきれる数）を1として、整数で数える。
const UNIT = 840;
const size = (w, n, d) => { assert.equal(UNIT % d, 0); return w * UNIT + n * (UNIT / d); };
const DENS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 15];
const show = (n, d) => `[${n}/${d}]`;
const wrongBannedOrBare = (t) => /だめ|ちがう/.test(t) || /[一-龠]/.test(t.replace(/\{[^{}]+\}/g, ''));

// 入れられる答えを全部ためして、正解と言うもの・言わないものを確かめる
const tryAll = (stage, q, right) => {
  let ok = 0;
  for (const d of DENS) for (let w = 0; w <= 4; w++) for (let n = 0; n <= 32; n++) {
    const a = { w, n, d }, want = right(a);
    assert.equal(stage.check(q, a), want, JSON.stringify({ q, a }));
    if (want) { ok++; assert.ok(!wrongBannedOrBare(stage.note(q, a))); }
    else assert.ok(!wrongBannedOrBare(stage.hint(q, a)) && !/undefined|NaN/.test(stage.hint(q, a)));
  }
  assert.ok(ok > 0, `正解できない問題 ${JSON.stringify(q)}`);
};

{
  const stage = bunsu.stages[1];
  const seen = { mixed: 0, improper: 0 };
  for (let round = 0; round < 200; round++) {
    const qs = stage.make();
    assert.equal(qs.length, 5);
    assert.equal(new Set(qs.map(q => q.d)).size, 5);
    assert.ok(qs.filter(q => q.to === 'mixed').length >= 2 && qs.filter(q => q.to === 'improper').length >= 2);
    for (const q of qs) {
      seen[q.to]++;
      assert.ok(q.d >= 2 && q.d <= 8);
      const text = stage.explain(q);
      if (q.to === 'mixed') {
        assert.ok(q.n > q.d && q.n % q.d !== 0, '1より大きく、整数にならない仮分数');
        let w = 0, n = q.n;                          // わり算を使わず、1つぶんずつ取り出す
        while (n >= q.d) { n -= q.d; w++; }
        assert.ok(text.endsWith(`、${w}${show(n, q.d)}だよ。`), text);
        tryAll(stage, q, a => size(a.w, a.n, a.d) === size(0, q.n, q.d) && a.w >= 1 && a.n >= 1 && a.n < a.d);
      } else {
        assert.ok(q.w >= 1 && q.n >= 1 && q.n < q.d);
        let n = q.n;
        for (let i = 0; i < q.w; i++) n += q.d;
        assert.ok(text.endsWith(`、${show(n, q.d)}だよ。`) && text.includes(`＝${n}こ`), text);
        tryAll(stage, q, a => size(a.w, a.n, a.d) === size(q.w, q.n, q.d));
      }
    }
  }
  assert.equal(seen.mixed + seen.improper, 1000);
  console.log(`OK 段階2: 1000問（仮→帯 ${seen.mixed}、帯→仮 ${seen.improper}）`);
}
{
  const stage = bunsu.stages[2];
  const seen = { '+': 0, '-': 0, zero: 0, one: 0 };
  for (let round = 0; round < 200; round++) {
    const qs = stage.make();
    assert.equal(qs.length, 5);
    assert.equal(new Set(qs.map(q => q.d)).size, 5);
    assert.ok(qs.filter(q => q.op === '+').length >= 2 && qs.filter(q => q.op === '-').length >= 2);
    assert.ok(qs.filter(q => (q.op === '+' ? q.a + q.b : q.a - q.b) % q.d === 0).length <= 1, '答えが0か1の問題は1回に1問まで');
    for (const q of qs) {
      seen[q.op]++;
      assert.ok(q.d >= 2 && q.d <= 8 && q.a >= 1 && q.b >= 1);
      const answer = q.op === '+' ? size(0, q.a, q.d) + size(0, q.b, q.d) : size(0, q.a, q.d) - size(0, q.b, q.d);
      assert.ok(answer >= 0, '答えは0以上');
      const n = answer / (UNIT / q.d);
      if (n === 0) seen.zero++;
      if (n === q.d) seen.one++;
      const end = n === 0 ? '0' : n === q.d ? `${show(n, q.d)}、つまり 1` : show(n, q.d);
      const text = stage.explain(q);
      assert.ok(text.endsWith(`＝${n}こで、${end}だよ。`), text);
      tryAll(stage, q, a => size(a.w, a.n, a.d) === answer);
    }
  }
  assert.equal(seen['+'] + seen['-'], 1000);
  assert.ok(seen.zero > 0 && seen.one > 0);
  console.log(`OK 段階3: 1000問（たし算 ${seen['+']}、ひき算 ${seen['-']}、答えが0 ${seen.zero}、答えが1 ${seen.one}）`);
}
// 約分の表示
{
  const [, two, three] = bunsu.stages;
  const note = (stage, q, w, n, d) => stage.note(q, { w, n, d });
  const plus = { op: '+', a: 1, b: 3, d: 8 };
  assert.match(note(three, plus, 0, 4, 8), /約分.*\[1\/2\]$/);
  assert.match(note(three, plus, 0, 1, 2), /^<br>\[1\/2\]も おなじ/);
  assert.equal(note(three, { op: '+', a: 1, b: 2, d: 5 }, 0, 3, 5), '');
  assert.match(note(three, { op: '+', a: 3, b: 3, d: 4 }, 0, 6, 4), /こうなるよ。 \[3\/2\]$/);
  assert.match(note(three, { op: '+', a: 3, b: 3, d: 4 }, 1, 2, 4), /こうなるよ。 1\[1\/2\]$/);
  assert.equal(note(three, { op: '+', a: 1, b: 4, d: 5 }, 1, 0, 1), '');
  assert.match(note(two, { to: 'mixed', n: 10, d: 4 }, 2, 2, 4), /こうなるよ。 2\[1\/2\]$/);
  console.log('OK 約分の表示');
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
