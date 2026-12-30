// わり算、みほん、途中で終わる形のチェック。使い方: node tests/warizan.cjs [画面の写真を入れるフォルダ]
// playwright と Chromium と openssl が入っている所で動く（アプリ本体には不要）。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), http = require('http');
const { look, plainText } = require('./look.cjs')(process.argv[2]);

const page0 = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const PHONE = { width: 360, height: 640 }, TALL = { width: 820, height: 1180 }, WIDE = { width: 1180, height: 820 }, SMALLPAD = { width: 1024, height: 768 };
const ANIMALS = ['うさぎ', 'ねこ', 'いぬ', 'ぞう', 'きつね', 'ひつじ', 'ハムスター'];

(async () => {
  const receiver = await require('./receiver.cjs')();
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page0); });
  await new Promise(ok => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch({ proxy: receiver.proxy }), errors = [];

  const open = async (user, results = [], { viewport = PHONE, to } = {}) => {
    const c = await browser.newContext({ viewport, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo', ignoreHTTPSErrors: true });
    const p = await c.newPage();
    p.on('pageerror', e => errors.push(String(e)));
    await p.clock.install({ time: new Date('2027-01-07T09:00:00+09:00') });
    await p.goto(url);
    await p.evaluate(([user, results, to]) => {
      localStorage.setItem('sansu-user', JSON.stringify(user));
      localStorage.setItem('sansu-results', JSON.stringify(results));
      if (to) localStorage.setItem('sansu-send-to', JSON.stringify(to));
    }, [user, results, to]);
    await p.reload();
    return p;
  };
  const saved = (p, k = 'results') => p.evaluate(k => JSON.parse(localStorage.getItem('sansu-' + k) ?? '[]'), k);
  const rec = (user, unit, stage, first = 5, more = {}) => ({ id: Math.random().toString(16).slice(2), date: '2027-01-06', time: '10:00', ver: '0.2.0', user, unit, stage, skill: 'x', count: 5, first, final: 5, seconds: 60, miss: [], ...more });
  const go = async (p) => { await p.tap('#go'); await p.clock.runFor(700); };
  const title = (p) => plainText(p, 'h1');
  // 数字のわくに入れる
  const enter = async (p, list) => {
    for (const [i, n] of list.entries()) {
      await p.tap(`[data-box="${i}"]`);
      for (let k = 0; k < 2; k++) await p.tap('[data-key="del"]');
      for (const ch of String(n)) await p.tap(`[data-key="${ch}"]`);
    }
  };
  // 画面の文から、ここで計算する
  const read = async (p) => {
    const t = await plainText(p, 'main .ask'), n = +t.match(/が(\d+)こ/)[1], share = /人で/.test(t);
    const d = +(share ? t.match(/(\d+)人で/) : t.match(/1ふくろに(\d+)こずつ/))[1];
    return { n, d, share, k: Math.floor(n / d), left: n % d };
  };
  // わり算の1問に答える。wrong 回まちがえる
  const answer = async (p, wrong = 0) => {
    const q = await read(p), pick = await p.locator('.pick').count(), boxes = await p.locator('.box').count();
    const give = async (ok) => {
      if (pick) {
        const want = q.share === ok ? `${q.k}こずつ ${q.d}つ` : `${q.d}こずつ ${q.k}つ`;
        await p.tap(`[data-pic]:has(svg[aria-label="${want}の え"])`);
      } else await enter(p, boxes === 2 ? [ok ? q.k : q.k - 1, ok ? q.left : q.left + q.d] : [ok ? q.k : q.k + 1]);
      await go(p);
    };
    for (let t = 0; t < wrong; t++) await give(false);
    if (wrong < 2) { await give(true); assert.match(await plainText(p, '.say'), /せいかい/); }
    else assert.match(await plainText(p, '.say'), /こたえはこうなるよ/);
    return q;
  };
  // 分数の段階1に答える
  const answerA = async (p, right = true) => {
    const n = Number(await p.textContent('.ask .big .frac > span'));
    for (let t = 0; t < (right ? 1 : 2); t++) {
      await p.press('.numline', 'ArrowRight');
      if (right) for (let k = 0; k < n; k++) await p.press('.numline', 'ArrowRight');
      await go(p);
    }
  };
  const round = async (p, wrongs = [0, 0, 0, 0, 0]) => {
    for (const w of wrongs) { await answer(p, w); await go(p); }
    assert.equal(await title(p), 'おわり');
  };

  const tests = {
    async 前の版の記録() {
      const old = [];
      for (const [ver, date] of [['0.1.0', '2026-12-29'], ['0.2.0', '2027-01-05']]) for (const user of ['A', 'B']) {
        old.push(rec(user, 'bunsu', 1, 4, { ver, date }), rec(user, 'bunsu', 2, 3, { ver, date, miss: [{ q: '9/4', a: '2 2/4' }] }));
      }
      old.push(rec('A', 'bunsu', 1, 4, { ver: '0.2.0', date: '2027-01-06' }));
      const p = await open('A', old);
      const raw = await p.evaluate(() => localStorage.getItem('sansu-results'));
      assert.equal(await plainText(p, '.days'), 'ぜんぶで3日2日つづいているよ');
      assert.deepEqual(await p.$$eval('.stage', l => l.map(b => [b.dataset.unit, !b.disabled])), [['tsubun', true], ['bunsu', true], ['bunsu', true], ['bunsu', false]], 'Aには通分と分数。開いている段階も前と同じ');
      assert.ok(!/わり算/.test(await plainText(p, '#app')));
      assert.match(await plainText(p, '.plan'), /^1かい5もん。5もんでおわりいそがしい日は1もんでもいいよ$/);
      await look(p, '50-A-ホーム');
      const lines = (await p.evaluate(() => Sansu.toLines(JSON.parse(localStorage.getItem('sansu-results'))))).split('\n').map(l => JSON.parse(l));
      assert.deepEqual(lines, old.map(r => ({ v: 1, id: r.id, date: r.date, time: r.time, child: r.user, app: 'sansu-app', ver: r.ver, skill: r.skill, stage: `${r.unit}-${r.stage}`, count: 5, first: r.first, final: 5, seconds: 60, miss: r.miss })));
      await p.tap('#who'); await p.tap('[data-pick="B"]');
      assert.equal(await plainText(p, '.days'), 'ぜんぶで2日', '出さない単元（分数）の記録も、日数に入る');
      assert.deepEqual(await p.$$eval('.stage', l => l.map(b => [b.dataset.unit, !b.disabled])), [['warizan', true], ['warizan', false], ['warizan', false]]);
      assert.ok(!/分数|通分/.test(await plainText(p, '#app')));
      assert.equal(await plainText(p, '.plan'), '1かい5もん。5もんでおわり', '「1もんでもいいよ」はAだけ');
      await look(p, '51-B-ホーム');
      assert.equal(await p.evaluate(() => localStorage.getItem('sansu-results')), raw);
    },

    // 段階ごとに、みほんは2回目まで。途中で終えた回は数えない
    async みほん() {
      const p = await open('B', [...[1, 1, 2, 2].map(s => rec('B', 'warizan', s))]);
      await p.tap('[data-stage="1"]'); assert.equal(await p.locator('#try-it').count(), 0, '2回終えた段階では、自動で出ない');
      assert.equal(await p.locator('#see').count(), 1);
      const q = await read(p), base = [];
      const p2 = await open('B', [rec('B', 'warizan', 1), rec('B', 'warizan', 1, 2, { count: 2 })]);
      for (const auto of [true, false]) {
        await p2.tap('[data-stage="1"]');
        assert.equal(await p2.locator('#try-it').count(), auto ? 1 : 0, '5問終えた回だけ数える');
        if (!auto) break;
        assert.match(await plainText(p2, '.action'), /^このあと5もんやってみる$/);
        assert.equal((await saved(p2)).length, 2, 'みほんを見ただけでは、何も残らない');
        const animal = await p2.getAttribute('.animal', 'aria-label');
        await p2.tap('#try-it');
        assert.equal(await plainText(p2, '.where small'), '5もんのうち1もんめ');
        // 答えを入れかけても、まちがえたあとでも、みほんで変わらない
        const x = await read(p2);
        await enter(p2, [x.k + 1]);
        await p2.tap('#see'); await look(p2, '52-みほん-とちゅう'); await p2.tap('#close');
        assert.equal(await p2.textContent('.box'), String(x.k + 1));
        await answer(p2, 1); await go(p2);
        for (let i = 0; i < 4; i++) { await p2.tap('#see'); await p2.tap('#close'); await answer(p2); await go(p2); }
        const last = (await saved(p2)).at(-1);
        assert.deepEqual([last.count, last.first, last.final, last.miss, last.skill, last.ver], [5, 4, 5, [{ q: `${x.n}÷${x.d}`, a: String(x.k + 1) }], 'math.div.meaning', '0.4.0']);
        assert.deepEqual(Object.keys(last).sort(), ['count', 'date', 'final', 'first', 'id', 'miss', 'seconds', 'skill', 'stage', 'time', 'unit', 'user', 'ver'], '記録の形は変えない');
        assert.equal(await p2.getAttribute('.animal', 'aria-label'), animal, 'みほんと「おわり」は同じ動物');
        await p2.tap('#home');
      }
      // 分数には、みほんも動物も出ない
      const a = await open('A');
      await a.tap('[data-unit="bunsu"][data-stage="1"]');
      assert.deepEqual([await a.locator('#go').count(), await a.locator('#see').count()], [1, 0]);
    },

    async 三つの段階を通す() {
      const p = await open('B'), animals = [];
      const play = async (stage, wrongs) => {
        await p.tap(`[data-stage="${stage}"]`);
        if (await p.locator('#try-it').count()) await p.tap('#try-it');
        await round(p, wrongs);
        animals.push(await p.getAttribute('.animal', 'aria-label'));
        const end = await plainText(p, '.end');
        await p.tap('#home');
        return end;
      };
      await play(1, [0, 1, 0, 0, 0]);
      assert.match(await play(1, [0, 0, 0, 0, 2]), /段階2がひらいたよ/);
      await play(2, [2, 0, 0, 0, 0]);
      assert.match(await play(2, [0, 0, 0, 0, 0]), /段階3がひらいたよ/);
      await play(3, [1, 2, 0, 0, 0]);
      for (let i = 0; i < 3; i++) await play(1);
      assert.deepEqual(animals, [...ANIMALS, ANIMALS[0]], '毎回、順番に変わる');
      const r = await saved(p);
      assert.deepEqual(r.slice(0, 5).map(x => [x.unit, x.stage, x.skill, x.first, x.final, x.miss.length]), [
        ['warizan', 1, 'math.div.meaning', 4, 5, 1], ['warizan', 1, 'math.div.meaning', 4, 4, 1],
        ['warizan', 2, 'math.div.meaning', 4, 4, 1], ['warizan', 2, 'math.div.meaning', 5, 5, 0], ['warizan', 3, 'math.div.remainder', 3, 4, 2]]);
      assert.match(r[2].miss[0].q, /^\d+÷\d (ひとりぶん|なんふくろ)$/); assert.match(r[2].miss[0].a, /^\dこずつ\dつ$/);
      for (const m of r[4].miss) { assert.match(m.q, /^\d+÷\d$/); assert.match(m.a, /^\dあまり\d+$/); }
      assert.deepEqual((await saved(p, 'misses')).map(m => m.skill), ['math.div.meaning', 'math.div.meaning', 'math.div.meaning', 'math.div.remainder', 'math.div.remainder']);
    },

    // 途中で終えた回。Bで「ここまで」、Aで「やめる」
    async 途中で終わる() {
      const b = receiver.box('part');
      const p = await open('B', [rec('B', 'warizan', 1), rec('B', 'warizan', 1)].map(r => ({ ...r, id: undefined })), { to: receiver.address('part') });
      await p.tap('[data-stage="1"]');
      await p.tap('#quit'); await p.tap('#leave');
      assert.equal(await title(p), 'さんすう');
      await p.tap('[data-stage="1"]'); await answerWrongOnce(p);
      await p.tap('#quit'); await p.tap('#leave');
      assert.equal((await saved(p)).length, 2, '1問も終えずにやめると、何も増えない');
      assert.equal(await title(p), 'さんすう');
      await p.tap('[data-stage="1"]');
      assert.equal(await p.locator('#stop').count(), 0, '問題のとちゅうでは出さない');
      const q = await answer(p, 1); await look(p, '53-ここまで-小');
      await go(p); await answer(p);
      await p.tap('#stop');
      assert.match(await plainText(p, '.end'), /^おわり.*きょうは2もんできたねぜんぶで2日2日つづいているよ/);
      await look(p, '54-おわり-2もん');
      const mine = (await saved(p)).slice(2);
      assert.deepEqual(mine.map(r => [r.count, r.first, r.final, r.miss]), [[2, 1, 2, [{ q: `${q.n}÷${q.d}`, a: String(q.k + 1) }]]]);
      for (const end = Date.now() + 8000; await plainText(p, '.mark') !== 'おくったよ';) { assert.ok(Date.now() < end, '自動で送られる'); await new Promise(ok => setTimeout(ok, 25)); }
      assert.deepEqual(b.rows.map(r => [r.id, r.child, r.stage, r.count, r.first, r.final]), [[mine[0].id, 'B', 'warizan-1', 2, 1, 2]]);
      assert.ok(b.methods.every(m => m === 'POST' || m === 'echo GET'));

      const a = await open('A');
      await a.tap('[data-unit="bunsu"][data-stage="1"]');
      await answerA(a); await go(a); await answerA(a, false); await go(a);
      await a.press('.numline', 'ArrowRight');
      if (await a.textContent('.ask .big .frac > span') !== '0') await go(a);          // 3問目は1回まちがえたまま
      await a.tap('#quit'); await a.tap('#leave');
      assert.match(await plainText(a, '.end'), /きょうは2もんできたねぜんぶで1日/);
      assert.equal(await a.locator('.animal').count(), 0, '動物は、わり算だけ');
      assert.deepEqual((await saved(a)).map(r => [r.count, r.first, r.final, r.miss.length]), [[2, 1, 1, 1]], '3問目は入れない');
      // 5問目を終えてから「やめる」でも、5問の回になる
      await a.tap('#again');
      for (let i = 0; i < 5; i++) { await answerA(a); if (i < 4) { assert.equal(await a.locator('#stop').count(), 1); await go(a); } }
      assert.equal(await a.locator('#stop').count(), 0, '5問目には出さない');
      await a.tap('#quit'); await a.tap('#leave');
      assert.match(await plainText(a, '.end'), /5もん、さいごまでできたね/);
      assert.deepEqual((await saved(a)).map(r => r.count), [2, 5]);
      // 4問以上正解、途中、4問以上正解 の順でも開く
      await a.tap('#again'); await answerA(a); await a.tap('#stop'); await a.tap('#again');
      for (let i = 0; i < 5; i++) { await answerA(a); await go(a); }
      assert.match(await plainText(a, '.end'), /段階2がひらいたよ/);
      assert.deepEqual((await saved(a)).map(r => r.count), [2, 5, 1, 5]);
    },

    async 五分たったとき() {
      for (const [user, size, tag] of [['A', PHONE, 'スマホ'], ['B', PHONE, 'スマホ'], ['B', WIDE, 'iPadよこ']]) {
        const p = await open(user, [rec('B', 'warizan', 1), rec('B', 'warizan', 1)], { viewport: size });
        await p.tap(`[data-unit="${user === 'A' ? 'bunsu' : 'warizan'}"][data-stage="1"]`);
        const one = user === 'A' ? answerA : answer;
        await one(p); assert.equal(await p.locator('.rest').count(), 0); await go(p);
        await p.clock.runFor(5 * 60 * 1000);
        assert.ok(!/だいじょうぶ|ここまで/.test(await plainText(p, '#app')), '問題のとちゅうでは何も出さない');
        await one(p);
        assert.match(await plainText(p, '.action'), /^ここでおわってだいじょうぶきょうはここまでつぎへ$/);
        const h = await p.$$eval('.action button', l => l.map(b => b.offsetHeight));
        assert.ok(h[0] >= 68 && h[0] >= h[1] - 1, '大きいボタン');
        await look(p, `55-五分-${user}-${tag}`);
        await p.tap('#stop'); assert.match(await plainText(p, '.end'), /きょうは2もんできたね/);
      }
    },

    // 図や文がいちばん大きくなる問題を、いろいろな画面で見る
    async 見た目() {
      const q = (form, n, d, item = 'クッキー') => ({ form, item, n, d, k: Math.floor(n / d), right: 1 });
      const list = [[1, q('share', 72, 8), 'わける'], [1, q('bag', 81, 9), 'ふくろ'], [1, q('share', 14, 7, 'いちご'), '7人'],
        [2, q('share', 30, 5), 'わける'], [2, q('bag', 30, 5, 'いちご'), 'ふくろ'], [2, q('bag', 12, 2, 'あめ'), '小さい'],
        [3, q('bag', 89, 9), '大きい'], [3, q('bag', 26, 4), 'ふつう'], [3, q('bag', 5, 2), '小さい']];
      await Promise.all([[PHONE, 'スマホ'], [TALL, 'iPadたて'], [WIDE, 'iPadよこ'], [SMALLPAD, 'iPad小よこ']].map(async ([viewport, tag]) => {
        const p = await open('B', [1, 1, 2, 2].map(s => rec('B', 'warizan', s)), { viewport });
        await look(p, `60-${tag}-ホーム`);
        for (const stage of [1, 2, 3]) {
          await p.evaluate((s) => { localStorage.setItem('sansu-results', JSON.stringify(JSON.parse(localStorage.getItem('sansu-results')).filter(r => r.stage !== s || s < 3))); }, stage);
          await p.reload();
          if (stage < 3) await p.evaluate(() => { Sansu.fullRounds0 = Sansu.fullRounds; Sansu.fullRounds = () => []; });
          await p.tap(`[data-stage="${stage}"]`);
          await look(p, `61-${tag}-みほん${stage}`);
          assert.ok(await p.$eval('#try-it', b => b.getBoundingClientRect().bottom <= innerHeight), 'やってみるが見える');
          // 段階1と2は2つ。2つ目の見出しも、はじめから見える
          const heads = await p.$$eval('main.mihon h2', l => l.map(h => [h.textContent, h.getBoundingClientRect().bottom]));
          assert.equal(heads.length, stage < 3 ? 2 : 0);
          const top = await p.$eval('.action', e => e.getBoundingClientRect().top);
          if (stage < 3) assert.ok(heads[1][1] <= top, `${tag} 2つ目の見出しが見える ${heads[1][1]} ${top}`);
          await p.evaluate(() => scrollTo(0, 1e5));
          assert.ok(await p.evaluate(() => document.querySelector('main.mihon').getBoundingClientRect().bottom <= document.querySelector('.action').getBoundingClientRect().top + 1), '下まで動かせば全部見える');
          await look(p, `61-${tag}-みほん${stage}-下`);
        }
        for (const [stage, x, name] of list) for (const wrong of [0, 2]) {
          await p.reload();
          await p.evaluate(([s, x]) => { Sansu.fullRounds = () => [1, 2]; Sansu.units.find(u => u.id === 'warizan').stages[s - 1].make = () => Array(5).fill(x); }, [stage, x]);
          await p.tap(`[data-stage="${stage}"]`);
          if (!wrong) await look(p, `62-${tag}-${stage}${name}-1もんだい`);
          await answer(p, wrong);
          await look(p, `62-${tag}-${stage}${name}-${wrong ? '3こたえ' : '2せいかい'}`);
        }
      }));
    },
  };
  const answerWrongOnce = async (p) => { const q = await read(p); await enter(p, [q.k + 1]); await go(p); };

  await Promise.all(Object.entries(tests).map(async ([name, f]) => { await f(); console.log(`OK わり算: ${name}`); }));
  assert.deepEqual(errors, []);
  console.log('OK わり算: エラーなし');
  await browser.close(); receiver.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
