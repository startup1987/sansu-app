// 結果を送るしくみのチェック。使い方: node tests/send.cjs [画面の写真を入れるフォルダ]
// playwright と Chromium と openssl が入っている所で動く（アプリ本体には不要）。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { look, plainText } = require('./look.cjs')(process.argv[2]);

const page0 = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sansu-send-'));

(async () => {
  const receiver = await require('./receiver.cjs')();
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page0); });
  await new Promise(ok => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const errors = [];

  const launch = async (name, viewport = { width: 360, height: 640 }) => {
    const c = await chromium.launchPersistentContext(path.join(temp, name), { viewport, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo', ignoreHTTPSErrors: true, proxy: receiver.proxy });
    const p = c.pages()[0];
    p.on('pageerror', e => errors.push(`${name}: ${e}`));
    await p.clock.install({ time: new Date('2027-01-07T09:00:00+09:00') });
    return [c, p];
  };
  const until = async (what, f) => {
    for (const end = Date.now() + 8000; ; ) {
      if (await f()) return;
      if (Date.now() > end) throw new Error(`待っても変わらない: ${what}`);
      await new Promise(ok => setTimeout(ok, 25));
    }
  };
  const quiet = () => new Promise(ok => setTimeout(ok, 400));    // 余計な通信が来ないか、少し待つ
  const saved = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem('sansu-' + k) ?? '[]'), k);
  const mark = (p) => plainText(p, '.mark');
  const marked = (p, text) => until(text, async () => await p.locator('.mark').count() === 1 && await mark(p) === text);
  const online = (p) => p.evaluate(() => { dispatchEvent(new Event('online')); });
  // 0.1.0 の形の記録
  const old = (n, more = {}) => ({ id: `20261229T1000${String(n % 60).padStart(2, '0')}-${n.toString(16).padStart(4, '0')}`, date: '2026-12-29', time: '10:00', ver: '0.1.0', user: 'A', unit: 'bunsu', stage: 1, skill: 'math.frac.meaning', count: 5, first: 3, final: 5, seconds: 60, miss: [{ q: '3/5', a: '2/5' }], ...more });
  const start = async (p, name, results, more = {}) => {
    await p.goto(url);
    await p.evaluate(([to, results, more]) => {
      localStorage.setItem('sansu-user', '"A"');
      if (to) localStorage.setItem('sansu-send-to', JSON.stringify(to));
      localStorage.setItem('sansu-results', JSON.stringify(results));
      for (const k in more) localStorage.setItem('sansu-' + k, JSON.stringify(more[k]));
    }, [name && receiver.address(name), results, more]);
    await p.reload();
  };
  // 5問とく（段階1。数直線はキーボードで動かす）
  const round = async (p) => {
    if (await p.locator('#home').count()) await p.tap('#home');
    await p.tap('[data-unit="bunsu"][data-stage="1"]');
    for (let i = 0; i < 5; i++) {
      const n = Number(await p.textContent('.ask .big .frac > span'));
      for (let k = 0; k <= n; k++) await p.press('.numline', 'ArrowRight');
      await p.tap('#go'); await p.clock.runFor(700);
      await p.tap('#go'); await p.clock.runFor(700);
    }
    assert.equal(await plainText(p, 'h1'), 'おわり');
  };
  const once = (b, results) => assert.deepEqual(b.rows.map(r => r.id).sort(), results.map(r => r.id).sort(), '全部が1回ずつ');

  const tests = {
    async 送り先の設定() {
      const b = receiver.box('setup'), to = receiver.address('setup');
      const [c, p] = await launch('setup');
      await p.goto(url); await p.tap('[data-pick="A"]');
      assert.equal(await p.locator('.mark').count(), 0, '送り先がなければ、印を出さない');
      await round(p);
      assert.equal(await p.locator('.mark').count(), 0);
      await p.tap('#home'); await p.tap('#parent');
      await look(p, '40-おうちの人へ');
      assert.equal(await p.locator('.counts').count(), 0);
      for (const bad of ['', 'abc', to + '?x=1', to.replace('https', 'http'), to.replace('google.com', 'google.com.example.com')]) {
        await p.fill('#address', bad); await p.tap('#try');
        await until('形', async () => /かたち/.test(await plainText(p, '#tried')));
      }
      assert.deepEqual(b.methods, []);
      for (const mode of ['down', 'html', 'notok']) {
        b.mode = mode;
        await p.fill('#address', to); await p.tap('#try');
        await until('失敗', async () => /つながらなかった/.test(await plainText(p, '#tried')));
      }
      await look(p, '41-つながらない');
      assert.equal(await p.evaluate(() => localStorage.getItem('sansu-send-to')), null, 'つながらなければ保存しない');
      b.mode = 'ok';
      await p.fill('#address', `  ${to} \n`); await p.tap('#try');
      await until('つながった', async () => await p.locator('#change').count() === 1);
      assert.equal(await plainText(p, '#tried'), 'つながったよ');
      await until('とどいた', async () => (await plainText(p, '.counts')) === 'とどいた回1まだの回0さいごにとどいた日時2027-01-0709:00');
      await look(p, '42-せってい-ずみ');
      once(b, await saved(p, 'results'));
      assert.equal(await saved(p, 'send-to'), to);
      const hidden = async () => assert.ok(!(await p.evaluate(() => document.body.querySelector('#app').innerHTML + [...document.querySelectorAll('input')].map(i => i.value))).includes('macros'), 'アドレスを画面に出さない');
      await hidden();
      await p.tap('#change'); await hidden();
      await p.tap('#back');
      assert.equal(await mark(p), 'おくったよ'); await look(p, '43-ホーム-おくったよ');
      await round(p); await marked(p, 'おくったよ'); await look(p, '44-おわり-おくったよ');
      const results = await saved(p, 'results');
      once(b, results);
      const before = b.posts.length;
      await p.reload(); await quiet();
      assert.equal(b.posts.length, before, '送りおわったものは、開き直しても送らない');
      // 送った中身は「けっかをコピー」と同じ形
      const lines = await p.evaluate(() => Sansu.toLines(JSON.parse(localStorage.getItem('sansu-results'))));
      assert.equal(b.rows.map(r => JSON.stringify(r)).join('\n'), lines);
      await c.close();
    },

    async '0.1.0の記録'() {
      const b = receiver.box('old');
      const results = [{ date: '2026-12-27', user: 'A', unit: 'bunsu', stage: 1, count: 5, first: 3, seconds: 60 }];   // id がない、もっと前の形
      for (let i = 0; i < 118; i++) results.push(old(i));
      results.push(old(118, { date: '2026-12-30', first: 4 }), old(119, { date: '2026-12-30', first: 4 }), old(120, { user: 'B' }));
      const [c, p] = await launch('old');
      await start(p, null, results);
      const home = async () => [await plainText(p, '.days'), await p.locator('[data-unit="bunsu"].open').count()];
      assert.deepEqual(await home(), ['ぜんぶで3日', 2]);
      const raw = await p.evaluate(() => localStorage.getItem('sansu-results'));
      await quiet(); assert.deepEqual(b.methods, []);
      await p.evaluate((to) => localStorage.setItem('sansu-send-to', JSON.stringify(to)), receiver.address('old'));
      await p.reload();
      await marked(p, 'おくったよ');
      assert.deepEqual(b.posts.map(x => x.ids.length), [50, 50, 21], '1度に50回分まで。残りは続けて');
      once(b, results.filter(r => r.id));
      assert.ok(b.rows.every(r => r.v === 1 && r.ver === '0.1.0' && Object.keys(r).length === 14));
      assert.equal(await p.evaluate(() => localStorage.getItem('sansu-results')), raw, 'sansu-results は書き換えない');
      assert.deepEqual(await home(), ['ぜんぶで3日', 2]);
      await p.reload(); await quiet(); assert.equal(b.posts.length, 3);
      await c.close();
    },

    async 通信がないとき() {
      const b = receiver.box('offline');
      const [c, p] = await launch('offline');
      await start(p, 'offline', []);
      assert.equal(await mark(p), '', 'まだ何も無ければ、言葉も無い');
      await c.setOffline(true);
      await round(p); await marked(p, 'あとでおくるね'); await look(p, '45-おわり-あとで');
      await round(p); await marked(p, 'あとでおくるね');
      const results = await saved(p, 'results');
      assert.equal(results.length, 2); assert.deepEqual(await saved(p, 'sent'), []);
      await c.setOffline(false);                          // online のお知らせが出て、送られる
      await marked(p, 'おくったよ');
      once(b, results); assert.equal(b.posts.length, 1);
      await c.close();
    },

    async 返事が読めないとき() {
      const b = receiver.box('bad'), results = [old(1), old(2)];
      const [c, p] = await launch('bad');
      b.mode = 'html';
      await start(p, 'bad', results);
      let n = 0;
      for (const mode of ['html', 'notok', 'silent', 'lost']) {
        b.mode = mode;
        if (n) await online(p);
        await until(mode, () => b.posts.length === n + 1);
        await marked(p, 'あとでおくるね'); await quiet();
        assert.equal(b.posts.length, ++n, `${mode}: すぐには繰り返さない`);
        assert.deepEqual([await saved(p, 'sent'), await saved(p, 'refused'), await saved(p, 'results')], [[], [], results], mode);
      }
      assert.equal(b.rows.length, 2, 'lost では、受け取り側には入っている');
      b.mode = 'ok';
      await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });   // 画面に戻ったとき
      await marked(p, 'おくったよ');
      once(b, results); assert.equal(b.posts.length, n + 1);
      await c.close();
    },

    async 三十秒たったとき() {
      const b = receiver.box('slow');
      const [c, p] = await launch('slow');
      b.mode = 'hang';
      await start(p, 'slow', [old(1)]);
      await until('送信', () => b.posts.length === 1);
      assert.equal(await mark(p), '');
      await round(p);                                     // 返事を待っているあいだも遊べる（時計は7秒進む）
      await online(p); await quiet();
      assert.equal(b.posts.length, 1, '同時に2つ送らない');
      await p.clock.runFor(30000);
      await marked(p, 'あとでおくるね');
      assert.deepEqual(await saved(p, 'sent'), []);
      b.mode = 'ok'; await online(p); await marked(p, 'おくったよ');
      once(b, await saved(p, 'results')); assert.equal(b.posts.length, 2);
      await c.close();
    },

    async 途中で閉じたとき() {
      const b = receiver.box('close'), results = Array.from({ length: 60 }, (_, i) => old(i));
      let [c, p] = await launch('close');
      b.mode = 'hang';
      await start(p, 'close', results);
      await until('送信', () => b.posts.length === 1);
      await c.close();
      b.active = 0;                                       // 閉じたので、とちゅうの通信はもうない
      assert.equal(b.rows.length, 50);
      b.mode = 'ok';
      [c, p] = await launch('close');
      await p.goto(url); await marked(p, 'おくったよ');
      assert.deepEqual(await saved(p, 'results'), results);
      assert.deepEqual(b.posts.map(x => x.ids.length), [50, 50, 10]);
      once(b, results);
      await c.close();
    },

    async ことわられたとき() {
      const b = receiver.box('refuse'), results = [old(1), old(2), old(3)];
      b.reject = [results[1].id];
      const [c, p] = await launch('refuse');
      await start(p, 'refuse', results);
      await marked(p, 'おくったよ');
      assert.deepEqual([await saved(p, 'sent'), await saved(p, 'refused')], [[results[0].id, results[2].id], [results[1].id]]);
      await online(p); await p.reload(); await quiet();
      assert.equal(b.posts.length, 1, 'もう送らない');
      await p.tap('#parent');
      assert.match(await plainText(p, '.counts'), /^とどいた回2まだの回0うけとれなかった回1/);
      await look(p, '46-うけとれなかった');
      await c.close();
    },

    // 同じアプリを2つ開き、機会が何度も重なっても、1つずつ送る
    async 同時に送らない() {
      const b = receiver.box('two'), results = Array.from({ length: 120 }, (_, i) => old(i));
      b.delay = 150;
      const [c, p] = await launch('two');
      await start(p, null, results);
      const p2 = await c.newPage();
      await p2.goto(url);
      await p.evaluate((to) => localStorage.setItem('sansu-send-to', JSON.stringify(to)), receiver.address('two'));
      for (let i = 0; i < 5; i++) await Promise.all([online(p), online(p2)]);
      await until('全部', () => b.rows.length === 120); await quiet();
      assert.equal(b.most, 1); assert.equal(b.posts.length, 3);
      once(b, results);
      await c.close();
    },
  };

  // 4つずつ同時に走らせる
  const list = Object.entries(tests);
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (list.length) { const [name, f] = list.shift(); await f(); console.log(`OK 送る: ${name}`); }
  }));

  // どの場面でも守ること
  for (const name of ['setup', 'old', 'offline', 'bad', 'slow', 'close', 'refuse', 'two']) {
    const b = receiver.box(name);
    assert.ok(b.methods.includes('POST') && b.methods.every(m => m === 'POST' || m === 'echo GET'), `${name}: OPTIONS が出ていない ${[...new Set(b.methods)]}`);
    assert.equal(b.most, 1, `${name}: 同時に2つ送らない`);
    for (const { headers, ids, keys } of b.posts) {
      assert.equal(headers['content-type'], 'text/plain;charset=utf-8');
      assert.equal(headers.cookie, undefined); assert.equal(headers.authorization, undefined);
      assert.deepEqual(keys, ['results']); assert.ok(ids.length <= 50 && ids.every(Boolean));
    }
  }
  assert.deepEqual(errors, []);
  console.log('OK 送る: OPTIONS なし・ヘッダー・エラーなし');
  receiver.close(); server.close(); fs.rmSync(temp, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
