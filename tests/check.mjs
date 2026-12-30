// 計算のチェック。使い方: node tests/check.mjs
// index.html の中の「画面にさわらない部分」だけを読みこんで確かめる。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ctx = vm.createContext({});
for (const [, id, code] of html.matchAll(/<script id="([^"]+)">([\s\S]*?)<\/script>/g)) {
  if (id === 'core' || id === 'figures' || id.startsWith('unit-')) vm.runInContext(code, ctx, { filename: id });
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

// --- わり算: 段階ごとに1000回分（5000問）。答えは、かけ算もわり算も使わず、1つずつ分けて出しなおす ---
{
  const warizan = S.units.find(u => u.id === 'warizan');
  assert.deepEqual(plain(warizan.stages.map(x => x.skill)), ['math.div.meaning', 'math.div.meaning', 'math.div.remainder']);
  const deal = (n, d) => { let k = 0; while (n >= d) { n -= d; k++; } return { k, rest: n }; };
  const KANA = { 1: 'ひとり', 2: 'ふたり', 3: 'さんにん', 4: 'よにん', 5: 'ごにん', 6: 'ろくにん', 7: 'しちにん', 8: 'はちにん', 9: 'きゅうにん' };
  const kana = (t) => { for (const [, n, y] of t.matchAll(/\{(\d+)人\|([^}]+)\}/g)) assert.equal(y, KANA[n]); };
  const fine = (...texts) => { for (const t of texts) { assert.ok(t && !wrongBannedOrBare(t) && !/undefined|NaN/.test(t), t); kana(t); } };
  const range = [[2, 9], [2, 6], [2, 9]];
  warizan.stages.forEach((stage, i) => {
    const seen = new Set(), forms = { share: 0, bag: 0 }, right = [0, 0], items = new Set();
    for (let round = 0; round < 1000; round++) {
      const qs = plain(stage.make());
      assert.equal(qs.length, 5);
      assert.equal(new Set(qs.map(q => `${q.n}/${q.d}`)).size, 5, '同じ回に同じ問題が出ない');
      assert.deepEqual(qs.map(q => q.n), qs.map(q => q.n).sort((a, b) => a - b), '数の小さい順');
      if (i < 2) assert.ok(['share', 'bag'].every(f => qs.filter(q => q.form === f).length >= 2), '2つの形をまぜる');
      for (const q of qs) {
        const { k, rest } = deal(q.n, q.d), [min, max] = range[i], samples = stage.mihon.map(m => m.q);
        assert.ok(!samples.some(m => q.n === m.n && q.d === m.d), 'みほんの問題は出さない');
        assert.ok(q.d >= min && q.d <= max && k >= min && k <= max && q.k === k, JSON.stringify(q));
        i === 2 ? assert.ok(rest >= 1 && rest < q.d) : assert.equal(rest, 0);
        seen.add(`${q.n}/${q.d}`); forms[q.form]++; items.add(q.item);
        const ask = stage.ask(q), steps = stage.steps(q);
        assert.equal(steps.length, 3);
        fine(ask, stage.explain(q), ...steps);
        assert.ok(ask.includes(`${q.item}が ${q.n}こ`));
        if (i === 0) {
          for (let n = 0; n <= 99; n++) assert.equal(stage.check(q, { n }), n === k);
          fine(stage.hint(q, { n: 0 }));
          assert.equal(steps[1], `${q.n}÷${q.d}＝${k}。${q.d}×${k}＝${q.n}で たしかめられるよ`);
        } else if (i === 1) {
          assert.notEqual(q.d, k);
          right[q.right]++;
          // 分ける文は「kこずつ dつ」、ふくろの文は「dこずつ kつ」だけが正しい
          const yes = q.form === 'share' ? [k, q.d] : [q.d, k];
          assert.ok(stage.check(q, { each: yes[0], groups: yes[1] }) && !stage.check(q, { each: yes[1], groups: yes[0] }));
          assert.equal(steps[2], `${yes[0]}こずつ ${yes[1]}つの えだね`);
          fine(stage.hint(q));
        } else {
          for (let bags = 0; bags <= 20; bags++) for (let l = 0; l <= 20; l++) {
            const ok = bags === k && l === rest;
            assert.equal(stage.check(q, { bags, left: l }), ok);
            if (ok) continue;
            const h = stage.hint(q, { bags, left: l });
            fine(h);
            if (bags * q.d + l === q.n) assert.match(h, /もう1ふくろ/, 'あまりが多いだけの答え');
            if (/もう1ふくろ/.test(h)) assert.ok(bags < k && l >= q.d);
            assert.equal(/あっているよ/.test(h), bags === k);
          }
        }
      }
    }
    const all = [63, 19, 0][i];                         // みほんの1つを除いた、式の数
    if (all) assert.equal(seen.size, all, '出るはずの式が全部出る');
    if (i === 1) assert.ok(right.every(n => n > 2000), `正解の左右 ${right}`);
    assert.equal(items.size, 3);
    console.log(`OK わり算 段階${i + 1}: 1000回（分ける ${forms.share}、ふくろ ${forms.bag}、式 ${seen.size}しゅるい）`);
  });
  const lines = plain(warizan.stages.map(x => x.mihon.flatMap(m => [...(m.title ? [m.title] : []), ...m.lines, ...(m.caption ? [m.caption] : [])]).map(l => S.text(l).replace(/<rt>.*?<\/rt>|<[^>]+>/g, ''))));
  assert.deepEqual(lines, [
    ['わける とき', '3の だんで 12に なるのは 3×4', '12÷3＝4', '1人 4こ', '4こずつ 3つ',
      'ふくろに 入れる とき', '3の だんで 12に なるのは 3×4', '12÷3＝4', '4ふくろ', '3こずつ 4つ'],
    ['わける とき', '3人だから、まとまりは 3つ', '1つの まとまりは 4こ', '4こずつ 3つの えだね', '4こずつ 3つ',
      'ふくろに 入れる とき', '1ふくろに 3こだから、1つの まとまりは 3こ', 'まとまりは 4つ', '3こずつ 4つの えだね', '3こずつ 4つ'],
    ['4の だんで 14に いちばん 近いのは 4×3＝12', '14−12＝2', '3ふくろ できて、あまり 2こ'],
  ]);
  // miss の書き方
  const [one, two, three] = warizan.stages, q = { form: 'share', item: 'あめ', n: 24, d: 4, k: 6 };
  assert.deepEqual([one.plain(q), one.plainAnswer({ n: 5 })], ['24÷4', '5']);
  assert.deepEqual([two.plain(q), two.plain({ ...q, form: 'bag' }), two.plainAnswer({ each: 4, groups: 6 })], ['24÷4 ひとりぶん', '24÷4 なんふくろ', '4こずつ6つ']);
  assert.deepEqual([three.plain({ ...q, n: 26 }), three.plainAnswer({ bags: 5, left: 6 })], ['26÷4', '5あまり6']);
  // 図の品物の数
  const icons = (a) => S.groupsHTML({ icon: '●', ...a }).split('●').length - 1;
  assert.equal(icons({ each: 4, groups: 6, left: 2 }), 26);
  // 見せる単元の設定
  assert.deepEqual(plain(S.SHOW), { A: { units: ['tsubun', 'bunsu'], oneIsOkay: true }, B: { units: ['warizan'], oneIsOkay: false } });
}

// --- 通分: 1000回分（5000問）。大きさは 720（分母の全部でわりきれる数）を1として、整数で数える ---
{
  const tsubun = S.units.find(u => u.id === 'tsubun'), [stage] = tsubun.stages;
  assert.equal(tsubun.stages.length, 1);
  assert.equal(stage.skill, 'math.frac.addsub_unlike');
  const PAIRS = '2-4 2-6 2-8 2-10 2-12 3-6 3-9 3-12 4-6 4-8 4-10 4-12 5-10 6-8 6-9 6-12 8-12'.split(' ');
  const part = (n, d) => { assert.equal(720 % d, 0); return n * (720 / d); };
  const lcm = (b, d) => { let m = 1; while (m % b || m % d) m++; return m; };
  const lowest = (n, d) => { for (let i = 2; i <= n; i++) if (n % i === 0 && d % i === 0) return false; return true; };
  const plainText = (t) => S.text(t).replace(/<rt>.*?<\/rt>/g, '').replace(/<span class="frac"[^>]*><span>(\d+)<\/span><span>(\d+)<\/span><\/span>/g, '$1/$2').replace(/<br>/g, '\n').replace(/<[^>]+>/g, '');
  const SECOND = /おなじ \d+を かけよう/;
  const seen = {}, ops = { '+': 0, '-': 0 }, hints = {};
  let both = 0;
  const judge = (q) => {
    const L = lcm(q.b, q.d), go = (x, y) => q.op === '+' ? x + y : x - y, x = part(q.a, q.b), y = part(q.c, q.d);
    return { L, right: go(x, y), other: q.op === '+' ? Math.abs(x - y) : x + y, a: go(q.a * q.d, q.c * q.b), b: go(q.a * q.b, q.c * q.d) };
  };
  for (let round = 0; round < 1000; round++) {
    const qs = plain(stage.make());
    assert.equal(qs.length, 5);
    const pairs = qs.map(q => [q.b, q.d].sort((x, y) => x - y).join('-'));
    assert.equal(new Set(pairs).size, 5, '同じ回に、同じ分母の組が出ない');
    assert.ok(['+', '-'].every(op => qs.filter(q => q.op === op).length >= 2), 'たし算とひき算をまぜる');
    for (const [i, q] of qs.entries()) {
      assert.ok(PAIRS.includes(pairs[i]), pairs[i]);
      ops[q.op]++; seen[pairs[i] + q.op] = true;
      assert.ok(q.a >= 1 && q.a < q.b && q.c >= 1 && q.c < q.d && lowest(q.a, q.b) && lowest(q.c, q.d), JSON.stringify(q));
      assert.ok(q.a * q.d <= 99 && q.c * q.b <= 99 && q.a * q.d + q.c * q.b <= 99);
      const { L, right, other, a, b } = judge(q);
      assert.ok(L <= 24 && right > 0);
      // 入れられる答えをためす。判定と、ヒントの順番
      for (const d of new Set([q.b, q.d, L, 2 * L <= 48 && 720 % (2 * L) === 0 ? 2 * L : L, 2, 3, 5])) for (let w = 0; w <= 1; w++) for (let n = 0; n <= 99; n++) {
        const v = w * 720 + part(n, d), ans = { w, n, d }, ok = v === right;
        assert.equal(stage.check(q, ans), ok, JSON.stringify({ q, ans }));
        if (ok) { assert.ok(!wrongBannedOrBare(stage.note(q, ans))); continue; }
        const h = stage.hint(q, ans), kind = v === other ? 1 : v === part(a, L) || v === part(b, L) ? 2 : 3;
        assert.ok(!wrongBannedOrBare(h) && !/undefined|NaN/.test(h), h);
        assert.equal(/しるしだよ/.test(h) ? 1 : SECOND.test(plainText(h)) ? 2 : /まず/.test(h) ? 3 : 0, kind, JSON.stringify({ q, ans, h }));
        hints[kind] = true;
      }
      // (a) の答えは、どの問題でも正解にならず、2番のヒントが出る。分子は2けたまで
      assert.ok(a > 0 && a <= 99);
      assert.ok(!stage.check(q, { w: 0, n: a, d: L }));
      const lines = plainText(stage.hint(q, { w: 0, n: a, d: L })).split('\n');
      const want = [[q.a, q.b], [q.c, q.d]].filter(([, d]) => d !== L).map(([n, d]) => `${d}に ${L / d}を かけて ${L}に したね。上の ${n}にも おなじ ${L / d}を かけよう。`);
      assert.deepEqual(lines, want);
      if (want.length === 2) both++;
      // 答えを見せる3行
      const line = (n, d) => d === L ? `${n}/${d}は そのまま` : `${n}/${d} → 上と 下に ${L / d}を かけて ${n * L / d}/${L}`;
      const end = `${q.a * L / q.b}/${L}${q.op === '+' ? '＋' : '−'}${q.c * L / q.d}/${L}＝${right * L / 720}/${L}`;
      assert.deepEqual(plain(stage.steps(q)).map(plainText), [line(q.a, q.b), line(q.c, q.d), end]);
      assert.equal(plainText(stage.explain(q)), end);
    }
  }
  assert.equal(Object.keys(seen).length, PAIRS.length * 2, '分母の組が、たし算でもひき算でも全部出る');
  assert.deepEqual(Object.keys(hints), ['1', '2', '3']);
  assert.ok(both > 0);
  // 前にあった間違い
  const q = { op: '+', a: 1, b: 4, c: 7, d: 12 };
  assert.ok(!stage.check(q, { w: 0, n: 10, d: 3 }));
  for (const n of [[10, 3], [40, 12]]) assert.equal(plainText(stage.hint(q, { w: 0, n: n[0], d: n[1] })), '4に 3を かけて 12に したね。上の 1にも おなじ 3を かけよう。');
  assert.ok(stage.check(q, { w: 0, n: 10, d: 12 }) && stage.check(q, { w: 0, n: 5, d: 6 }));
  assert.match(plainText(stage.note(q, { w: 0, n: 10, d: 12 })), /約分すると こうなるよ。 5\/6$/);
  assert.equal(plainText(stage.hint(q, { w: 0, n: 1, d: 3 })), '＋の しるしだよ。たしてみよう。');
  assert.equal(plainText(stage.hint(q, { w: 0, n: 8, d: 16 })), 'まず 分母を そろえよう。4と 12なら、12に そろえられるよ。');
  assert.equal(stage.plain(q), '1/4+7/12');
  assert.equal(S.plain({ w: 0, n: 10, d: 3 }), '10/3');
  console.log(`OK 通分: 1000回（たし算 ${ops['+']}、ひき算 ${ops['-']}、両方の分母をかえる ${both}）`);
}

// --- 分数 ---
assert.ok(S.Frac.equal({ n: 2, d: 4 }, { n: 1, d: 2 }));
assert.ok(!S.Frac.equal({ n: 2, d: 5 }, { n: 1, d: 2 }));
assert.deepEqual(plain(S.Frac.reduce({ n: 6, d: 8 })), { n: 3, d: 4 });
assert.deepEqual(plain(S.Frac.reduce({ n: 0, d: 8 })), { n: 0, d: 1 });
console.log('OK 分数の計算');

// --- 日数 ---
const days = (dates, today) => plain(S.countDays(dates, today));
assert.deepEqual(days([], '2027-01-01'), { total: 0, streak: 0 });
assert.deepEqual(days(['2027-01-01', '2027-01-01'], '2027-01-01'), { total: 1, streak: 1 }, '1日に何回やっても1日');
assert.deepEqual(days(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01'), { total: 3, streak: 3 }, '年をまたぐ');
assert.deepEqual(days(['2026-12-30', '2026-12-31'], '2027-01-01'), { total: 2, streak: 2 }, 'きょうがまだでも、きのうまで続いている');
assert.deepEqual(days(['2026-12-29', '2026-12-30'], '2027-01-01'), { total: 2, streak: 0 }, 'とぎれても、ぜんぶの日数は減らない');
assert.deepEqual(days(['2026-12-01', '2026-12-31', '2027-01-01'], '2027-01-01'), { total: 3, streak: 2 });
assert.deepEqual(days(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01'), { total: 3, streak: 3 }, 'うるう年');
assert.match(S.text(S.daysText(2)), /2<\/span>日<rt>ふつか<\/rt>/);
assert.match(S.text(S.daysText(11)), /11<\/span><ruby>日<rt>にち<\/rt>/);
console.log('OK 日数');

// --- 段階を開ける条件 ---
const res = (...firsts) => firsts.map(first => ({ user: 'A', unit: 'bunsu', stage: 1, first }));
const open2 = (r, user = 'A') => S.isOpen(r, user, 'bunsu', 2);
assert.ok(S.isOpen([], 'A', 'bunsu', 1));
assert.ok(!open2([]) && !open2(res(5)) && !open2(res(4, 3, 4)) && !open2(res(3, 3)));
assert.ok(open2(res(4, 4)) && open2(res(2, 5, 4)));
assert.ok(open2(res(4, 4, 0)), '一度開いたら閉じない');
assert.ok(!open2(res(4, 4), 'B'), 'AとBは別');
assert.ok(!S.isOpen(res(4, 4), 'A', 'bunsu', 3));
const part = (count, first) => ({ user: 'A', unit: 'bunsu', stage: 1, count, first });
assert.ok(open2([part(5, 4), part(2, 0), part(5, 4)]), '途中で終えた回は飛ばす');
assert.ok(!open2([part(4, 4), part(4, 4), part(4, 4)]) && !open2([part(5, 4), part(4, 4)]), '途中で終えた回では開かない');
assert.ok(!open2([part(5, 4), part(2, 2), part(5, 3)]));
console.log('OK 段階を開ける条件');

// --- 記録と書き出し ---
// skill は、画面の名前や段階の番号が変わっても変えない
assert.deepEqual(plain(bunsu.stages.map(x => x.skill)), ['math.frac.meaning', 'math.frac.mixed', 'math.frac.addsub_like']);
assert.match(S.VERSION, /^\d+\.\d+\.\d+$/);
{
  const at = new Date(2026, 11, 28, 16, 30, 12);
  assert.deepEqual(plain(S.stamp(at, () => 0xa3f9 / 0x10000)), { id: '20261228T163012-a3f9', date: '2026-12-28', time: '16:30' });
  assert.deepEqual(plain(S.stamp(new Date(2027, 0, 2, 3, 4, 5), () => 0)), { id: '20270102T030405-0000', date: '2027-01-02', time: '03:04' });

  // 問題と答えの文字
  const q = (i, v) => bunsu.stages[i].plain(v);
  assert.equal(q(0, { n: 3, d: 5 }), '3/5');
  assert.equal(q(1, { to: 'mixed', n: 9, d: 4 }), '9/4');
  assert.equal(q(1, { to: 'improper', w: 2, n: 1, d: 4 }), '2 1/4');
  assert.equal(q(2, { op: '+', a: 7, b: 3, d: 8 }), '7/8+3/8');
  assert.equal(q(2, { op: '-', a: 7, b: 3, d: 8 }), '7/8-3/8');
  assert.equal(S.plain({ n: 0, d: 5 }), '0/5');
  assert.equal(S.plain({ w: 0, n: 14, d: 16 }), '14/16');
  assert.equal(S.plain({ w: 1, n: 6, d: 8 }), '1 6/8');
  assert.equal(S.plain({ w: 0, n: 0, d: 1 }), '0');

  // 決めた形と、項目の順番まで同じか
  const now = { id: '20261228T163012-a3f9', date: '2026-12-28', time: '16:30', ver: '0.1.0', user: 'A', unit: 'bunsu', stage: 1, skill: 'math.frac.meaning', count: 5, first: 4, final: 5, seconds: 83, miss: [{ q: '3/5', a: '2/5' }] };
  const line = '{"v":1,"id":"20261228T163012-a3f9","date":"2026-12-28","time":"16:30","child":"A","app":"sansu-app","ver":"0.1.0","skill":"math.frac.meaning","stage":"bunsu-1","count":5,"first":4,"final":5,"seconds":83,"miss":[{"q":"3/5","a":"2/5"}]}';
  assert.equal(S.toLines([now]), line);
  // 前の形の記録がまざっていても、1回1行。無い項目は空
  const old = { date: '2026-12-27', user: 'B', unit: 'bunsu', stage: 2, count: 5, first: 3, seconds: 60 };
  assert.equal(S.toLines([old, now]), '{"v":1,"id":"","date":"2026-12-27","time":"","child":"B","app":"sansu-app","ver":"","skill":"","stage":"bunsu-2","count":5,"first":3,"final":null,"seconds":60,"miss":[]}\n' + line);
  assert.equal(S.toLines([]), '');
  assert.equal(Object.keys(JSON.parse(S.toLines([{}]))).length, 14);
}
console.log('OK 記録と書き出しの形');

// --- 送り先の形と、まだ送っていない結果 ---
{
  const good = 'https://script.google.com/macros/s/AbC-1_z/exec';
  for (const s of [good, `  ${good}\n`]) assert.equal(S.sendAddress(s), good);
  for (const s of ['', null, undefined, good + '/', good + '?a=1', good + '#a', good.replace('https', 'http'), good.replace('/exec', '/dev'),
    good.replace('script.google.com', 'script.google.com.example.com'), good.replace('script.', 'xscript.'), 'x' + good, good + '\n' + good,
    'https://script.google.com/macros/s//exec', 'https://script.google.com/macros/s/a b/exec', 'https://script.google.com/macros/s/あ/exec',
    'https://script.google.com/a/macros/s/abc/exec', 'https://a@script.google.com/macros/s/abc/exec']) assert.equal(S.sendAddress(s), null, String(s));

  const list = [{ id: 'a' }, { date: 'idなし' }, { id: '' }, { id: 'b' }, { id: 'c' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(plain(S.unsent(list, ['a'], ['b'])).map(x => x.id), ['c', 'd']);
  assert.deepEqual(plain(S.unsent([], [], [])), []);
}
console.log('OK 送り先の形・まだ送っていない結果');
