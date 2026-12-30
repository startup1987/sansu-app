// 通分の画面のチェック。使い方: node tests/tsubun.cjs [画面の写真を入れるフォルダ]
// playwright と Chromium が入っている所で動く（アプリ本体には不要）。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), http = require('http');
const { look, plainText } = require('./look.cjs')(process.argv[2]);

const page0 = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const SIZES = [[{ width: 360, height: 640 }, 'スマホ'], [{ width: 820, height: 1180 }, 'iPadたて'], [{ width: 1180, height: 820 }, 'iPadよこ'], [{ width: 1024, height: 768 }, 'iPad小よこ']];

(async () => {
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page0); });
  await new Promise(ok => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(), errors = [];
  const open = async (user, results = [], viewport = SIZES[0][0]) => {
    const p = await (await browser.newContext({ viewport, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo' })).newPage();
    p.on('pageerror', e => errors.push(String(e)));
    await p.clock.install({ time: new Date('2027-01-07T09:00:00+09:00') });
    await p.goto(url);
    await p.evaluate(([user, results]) => { localStorage.setItem('sansu-user', JSON.stringify(user)); localStorage.setItem('sansu-results', JSON.stringify(results)); }, [user, results]);
    await p.reload();
    return p;
  };
  const start = '[data-unit="tsubun"][data-stage="1"]';
  const go = async (p) => { await p.tap('#go'); await p.clock.runFor(700); };
  const enter = async (p, a) => {
    for (const k of ['w', 'n', 'd']) if (k in a) {
      await p.tap(`[data-box="${k}"]`);
      for (let i = 0; i < 2; i++) await p.tap('[data-key="del"]');
      for (const c of String(a[k])) await p.tap(`[data-key="${c}"]`);
    }
  };
  const read = async (p) => {
    const [x, y] = await p.$$eval('.eq .left .frac', l => l.map(e => [...e.children].map(s => +s.textContent)));
    const op = (await plainText(p, '.eq .left')).includes('＋') ? '+' : '-';
    const bd = x[1] * y[1], l = x[0] * y[1], r = y[0] * x[1];
    return { op, x, y, n: op === '+' ? l + r : l - r, d: bd, text: `${x.join('/')}${op}${y.join('/')}` };
  };
  // 約分して小さくしてから入れる
  const small = ({ n, d }) => { for (let i = d; i > 1; i--) if (n % i === 0 && d % i === 0) return { n: n / i, d: d / i }; return { n, d }; };

  const tests = {
    async 前の版の記録() {
      const rec = (user, unit, stage, first, more = {}) => ({ id: `${user}${unit}${stage}${Math.random()}`, date: '2027-01-05', time: '10:00', ver: '0.3.0', user, unit, stage, skill: 'x', count: 5, first, final: 5, seconds: 60, miss: [], ...more });
      const old = [{ date: '2026-12-27', user: 'A', unit: 'bunsu', stage: 1, count: 5, first: 3, seconds: 60 },
        rec('A', 'bunsu', 1, 4, { ver: '0.1.0', date: '2026-12-28' }), rec('A', 'bunsu', 1, 1, { count: 2, final: 2, miss: [{ q: '3/5', a: '2/5' }] }), rec('A', 'bunsu', 1, 5, { ver: '0.2.0' }),
        rec('B', 'warizan', 1, 4), rec('B', 'warizan', 1, 0, { count: 1, final: 1, date: '2027-01-06' }), rec('B', 'warizan', 1, 4, { date: '2027-01-06' }), rec('B', 'warizan', 2, 5, { miss: [{ q: '24÷4 ひとりぶん', a: '4こずつ6つ' }] })];
      const p = await open('A', old), raw = await p.evaluate(() => localStorage.getItem('sansu-results'));
      const stages = () => p.$$eval('.stage', l => l.map(b => `${b.dataset.unit}${b.dataset.stage}${b.disabled ? '' : '○'}`));
      assert.deepEqual(await stages(), ['tsubun1○', 'bunsu1○', 'bunsu2○', 'bunsu3'], '通分は分数より上。最初から開いている');
      assert.equal(await plainText(p, '.days'), 'ぜんぶで3日');
      const lines = (await p.evaluate(() => Sansu.toLines(JSON.parse(localStorage.getItem('sansu-results'))))).split('\n').map(l => JSON.parse(l));
      assert.deepEqual(lines, old.map(r => ({ v: 1, id: r.id ?? '', date: r.date, time: r.time ?? '', child: r.user, app: 'sansu-app', ver: r.ver ?? '', skill: r.skill ?? '', stage: `${r.unit}-${r.stage}`, count: r.count, first: r.first, final: r.final ?? null, seconds: 60, miss: r.miss ?? [] })));
      await look(p, '70-A-ホーム');
      await p.tap('#who'); await p.tap('[data-pick="B"]');
      assert.deepEqual(await stages(), ['warizan1○', 'warizan2○', 'warizan3'], 'Bに通分は出ない');
      assert.ok(!/通分/.test(await plainText(p, '#app')));
      assert.equal(await plainText(p, '.days'), 'ぜんぶで2日2日つづいているよ');
      assert.equal(await p.evaluate(() => localStorage.getItem('sansu-results')), raw);
    },

    async 一回通す() {
      const p = await open('A'), miss = [];
      await p.tap(start);
      assert.equal(await p.locator('#see').count(), 0, 'みほんは、わり算だけ');
      assert.equal(await plainText(p, '.paper'), '紙に書いてもいいよ');
      for (let i = 0; i < 5; i++) {
        const q = await read(p), a = small(q);
        if (i === 1 || i === 2) {                         // (a) の間違い: 分母をかけた数 ÷ 最小公倍数
          let L = 1; while (L % q.x[1] || L % q.y[1]) L++;
          for (let t = 0; t < i; t++) { await enter(p, { n: q.n, d: L }); await go(p); if (!t) assert.match(await plainText(p, '.say'), /かけよう/); }
          miss.push({ q: q.text, a: `${q.n}/${L}` });
        }
        if (i !== 2) { await enter(p, a); await go(p); assert.match(await plainText(p, '.say'), /せいかい/); }
        else assert.match(await plainText(p, '.say'), /こたえはこうなるよ.*＝/);
        await go(p);
      }
      assert.equal(await plainText(p, 'h1'), 'おわり');
      assert.equal(await p.locator('.animal').count(), 0);
      await p.tap('#again'); const q = await read(p); await enter(p, small(q)); await go(p); await p.tap('#stop');
      assert.match(await plainText(p, '.end'), /きょうは1もんできたね/);
      const r = await p.evaluate(() => JSON.parse(localStorage.getItem('sansu-results')));
      assert.deepEqual(r.map(x => [x.unit, x.stage, x.skill, x.ver, x.count, x.first, x.final, x.miss]), [
        ['tsubun', 1, 'math.frac.addsub_unlike', '0.4.0', 5, 3, 4, miss], ['tsubun', 1, 'math.frac.addsub_unlike', '0.4.0', 1, 1, 1, []]]);
    },

    // 図や文が大きくなる問題を、いろいろな画面で見る
    async 見た目() {
      const list = [
        ['前の間違い', { op: '+', a: 1, b: 4, c: 7, d: 12 }, [{ n: 10, d: 3 }, { n: 10, d: 12 }], /4に3をかけて12にしたね。上の1にもおなじ3をかけよう/, /せいかい.*約分するとこうなるよ。56/],
        ['5/6', { op: '+', a: 1, b: 4, c: 7, d: 12 }, [{ n: 5, d: 6 }], /せいかい.*56もおなじ大きさだよ/],
        ['両方', { op: '+', a: 5, b: 8, c: 5, d: 12 }, [{ n: 25, d: 6 }, { n: 1, d: 24 }], /8に3を.*12に2を/, /こたえはこうなるよ.*2524/],
        ['ひき算', { op: '-', a: 7, b: 8, c: 1, d: 12 }, [{ n: 23, d: 24 }, { w: 1, n: 1, d: 24 }], /しるし/, /1924/],
        ['2だん', { op: '+', a: 7, b: 8, c: 1, d: 12 }, [{ n: 1, d: 12 }, { n: 2, d: 12 }], /まず分母を/, /2324/],
        ['帯分数', { op: '+', a: 5, b: 6, c: 7, d: 9 }, [{ w: 1, n: 22, d: 36 }], /せいかい.*11118/],
      ];
      await Promise.all(SIZES.map(async ([size, tag]) => {
        const p = await open('A', [], size);
        await look(p, `71-${tag}-ホーム`);
        for (const [name, q, answers, ...says] of list) {
          await p.reload();
          await p.evaluate((q) => { Sansu.units.find(u => u.id === 'tsubun').stages[0].make = () => Array(5).fill(q); }, q);
          await p.tap(start);
          const file = `72-${tag}-${name.replace('/', '_')}`;
          await look(p, `${file}-1もんだい`);
          for (const [i, a] of answers.entries()) { await enter(p, a); await go(p); assert.match(await plainText(p, '.say'), says[i], name); await look(p, `${file}-${i + 2}こたえ`); }
        }
      }));
    },
  };
  await Promise.all(Object.entries(tests).map(async ([name, f]) => { await f(); console.log(`OK 通分: ${name}`); }));
  assert.deepEqual(errors, []);
  console.log('OK 通分: エラーなし');
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
