// 画面のチェック。使い方: node tests/browser.cjs [画面の写真を入れるフォルダ]
// playwright と Chromium が入っている所で動く（アプリ本体には不要）。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const shots = process.argv[2];
const page0 = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sansu-'));
const PHONE = { width: 360, height: 640 }, IPAD = { width: 820, height: 1180 };

(async () => {
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page0); });
  await new Promise(ok => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const outside = [], errors = [];

  // 毎回ブラウザごと立ち上げ直す（保存先のフォルダだけ同じ）
  const launch = async (viewport, at) => {
    const c = await chromium.launchPersistentContext(profile, { viewport, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo', locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
    const p = c.pages()[0];
    p.on('pageerror', e => errors.push(String(e)));
    p.on('request', r => { if (!r.url().startsWith(url) && !r.url().startsWith('data:')) outside.push(r.url()); });
    await p.clock.install({ time: new Date(at) });
    await p.goto(url);
    return [c, p];
  };

  // どの画面でも守ること: ふりがな、使わない言葉、大きさ、よこにはみ出さない
  const look = async (p, name) => {
    const r = await p.evaluate(() => {
      const bare = [], w = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const n = w.currentNode; if (/[一-龠]/.test(n.data) && !n.parentElement.closest('ruby,textarea')) bare.push(n.data.trim()); }
      const small = [...document.querySelectorAll('#app button')].filter(b => b.offsetParent && (b.offsetHeight < 48 || b.offsetWidth < 48)).map(b => b.textContent);
      const go = document.getElementById('go');
      return { bare, small, text: document.body.innerText, wide: document.documentElement.scrollWidth > innerWidth, below: go ? go.getBoundingClientRect().bottom - innerHeight : 0,
        covered: !!go && !!document.querySelector('.say .card') && document.querySelector('.say .card').getBoundingClientRect().bottom > go.getBoundingClientRect().top };
    });
    assert.deepEqual(r.bare, [], `${name}: ふりがなのない漢字`);
    assert.deepEqual(r.small, [], `${name}: 小さいボタン`);
    assert.ok(!r.wide, `${name}: よこにはみ出している`);
    assert.ok(!/だめ|ダメ|ちがう|違う|順位|残り|のこり時間/.test(r.text), `${name}: 使わない言葉`);
    assert.ok(r.below <= 0, `${name}: こたえるボタンが画面の下にはみ出している`);
    assert.ok(!r.covered, `${name}: ボタンが説明の文にかぶっている`);
    if (shots) await new Promise(ok => setTimeout(ok, 600));
    if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  const plainText = (p, sel) => p.$eval(sel, e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ''); });
  const wait = (p) => p.clock.runFor(700);
  const question = (p) => p.$eval('.ask .big .frac', e => ({ n: +e.children[0].textContent, d: +e.children[1].textContent }));
  // 数直線の k/d の場所を指でタップする（図は よこ360、線は 26〜334）
  const tap = async (p, k, d) => { const b = await p.locator('.numline').boundingBox(); await p.touchscreen.tap(b.x + b.width * (26 + 308 * k / d) / 360, b.y + b.height * .6); };
  const go = async (p) => { await p.tap('#go'); await wait(p); };
  // wrongs[i] = i問目で まちがえる回数
  const round = async (p, wrongs, names = {}) => {
    const missed = [];
    for (let i = 0; i < 5; i++) {
      const q = await question(p);
      if (names[`q${i}`]) await look(p, names[`q${i}`]);
      for (let t = 0; t < wrongs[i]; t++) {
        const k = (q.n + 1 + t) % (q.d + 1);
        await tap(p, k, q.d); await go(p);
        if (t === 0) { missed.push(q); assert.ok(await p.isDisabled('#go'), 'まちがえたあとは、選び直すまで押せない'); }
        if (names[`w${i}${t}`]) await look(p, names[`w${i}${t}`]);
      }
      if (wrongs[i] < 2) { await tap(p, q.n, q.d); if (names[`p${i}`]) await look(p, names[`p${i}`]); await go(p); assert.match(await plainText(p, '.say'), /せいかい/); }
      else assert.match(await plainText(p, '.say'), /こたえはここだよ/);
      if (names[`a${i}`]) await look(p, names[`a${i}`]);
      await p.clock.runFor(3000);
      await go(p);
    }
    assert.match(await plainText(p, 'h1'), /おわり/);
    return missed;
  };
  const saved = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem('sansu-' + k)), k);

  // --- 1日目（日本時間の朝。世界標準時ではまだ前の日） ---
  let [c, p] = await launch(PHONE, '2026-12-31T07:30:00+09:00');
  await p.evaluate(() => { localStorage.setItem('other-app', 'さわらない'); });
  await look(p, '01-えらぶ');
  await p.tap('[data-pick="A"]');
  await look(p, '02-ホーム-はじめ');
  await p.tap('.stage.open');
  const missed = await round(p, [0, 1, 2, 0, 0], { q0: '03-もんだい', p0: '03b-えらんだ', a0: '04-せいかい', w10: '05-ヒント', a2: '06-こたえ' });
  await look(p, '07-おわり');
  assert.equal(await plainText(p, '.streak strong'), '1日');
  let results = await saved(p, 'results');
  assert.equal(results.length, 1);
  assert.deepEqual({ ...results[0], seconds: 0 }, { date: '2026-12-31', user: 'A', unit: 'bunsu', stage: 1, count: 5, first: 3, seconds: 0 });
  assert.ok(results[0].seconds >= 15 && results[0].seconds < 60, `秒数 ${results[0].seconds}`);
  assert.deepEqual((await saved(p, 'misses')).map(m => m.q), missed);
  await c.close();
  console.log('OK 1回通す・1日目・まちがえた問題の保存');

  // --- 開き直す。次の日（年をまたぐ） ---
  [c, p] = await launch(PHONE, '2027-01-01T20:00:00+09:00');
  assert.equal(await plainText(p, '#who b'), 'A', '選んだAが残っている');
  assert.equal(await plainText(p, '.streak strong'), '1日');
  assert.deepEqual(await saved(p, 'results'), results);
  await p.tap('.stage.open'); await round(p, [0, 0, 0, 0, 1]);
  assert.equal(await plainText(p, '.streak strong'), '2日');
  await p.tap('#again'); await round(p, [0, 0, 0, 0, 0]);
  assert.match(await plainText(p, '.end'), /つぎの段階/);
  assert.equal(await plainText(p, '.streak strong'), '2日', '同じ日に2回でも1日');
  await look(p, '08-おわり-段階クリア');
  await p.tap('#home');
  await p.tap('#copy');
  const lines = (await p.evaluate(() => navigator.clipboard.readText())).split('\n');
  assert.equal(lines.length, 3);
  for (const l of lines) assert.match(l, /^\d{4}-\d\d-\d\d,[AB],分数,1,5,[0-5],\d+$/);
  assert.deepEqual(lines.map(l => l.split(',')[5]), ['3', '4', '5']);
  await look(p, '09-ホーム-2日');
  // やめる: 結果には入らない
  await p.tap('.stage.open'); await p.tap('#quit'); await look(p, '10-やめる'); await p.tap('#leave');
  assert.equal((await saved(p, 'results')).length, 3);
  // Bに かえる: Aの日数は出ない
  await p.tap('#who'); await p.tap('[data-pick="B"]');
  assert.equal(await plainText(p, '.streak strong'), '1日目から');
  await p.tap('#who'); await p.tap('[data-pick="A"]');
  await c.close();
  console.log('OK 開き直し・日数・書き出し・AとBの切りかえ');

  // --- 間があいた日。iPadの大きさ ---
  [c, p] = await launch(IPAD, '2027-01-05T09:00:00+09:00');
  assert.equal(await plainText(p, '.streak strong'), 'また1日目から');
  await look(p, '11-iPad-ホーム');
  await p.tap('.stage.open');
  await round(p, [0, 0, 0, 0, 0], { q0: '12-iPad-もんだい', a0: '13-iPad-せいかい' });
  assert.equal(await plainText(p, '.streak strong'), '1日');
  const keys = await p.evaluate(() => Object.keys(localStorage));
  assert.ok(keys.every(k => k === 'other-app' || k.startsWith('sansu-')), keys.join());
  assert.equal(await p.evaluate(() => localStorage.getItem('other-app')), 'さわらない');
  // 分母8のめもり9こを、指で全部選べる（いちばんせまいスマホ）
  await p.setViewportSize({ width: 320, height: 568 });
  await p.evaluate(() => { window.got = []; Sansu.numberLine(document.querySelector('.end'), 8, k => got.push(k)); });
  for (let k = 0; k <= 8; k++) await tap(p, k, 8);
  assert.deepEqual(await p.evaluate(() => got), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  await c.close();
  console.log('OK とぎれた日・iPad・ほかのアプリの記録・めもりのタップ');

  // --- 保存できない端末でも止まらず、知らせる ---
  const b = await chromium.launch();
  p = await b.newPage({ viewport: PHONE });
  p.on('pageerror', e => errors.push(String(e)));
  await p.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('いっぱい'); }; });
  await p.goto(url); await p.click('[data-pick="B"]');
  assert.match(await plainText(p, '.notice'), /のこせない/);
  // こわれた記録があっても止まらず、中身は別の名前でとっておく
  const p2 = await b.newPage({ viewport: PHONE });
  p2.on('pageerror', e => errors.push(String(e)));
  await p2.addInitScript(() => { if (!sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem('sansu-user', '"A"'); localStorage.setItem('sansu-results', '[{こわれた'); } });
  await p2.goto(url);
  assert.equal(await plainText(p2, '#who b'), 'A');
  assert.equal(await p2.evaluate(() => localStorage.getItem('sansu-results-broken')), '[{こわれた');
  await b.close();
  console.log('OK 保存できないとき・記録がこわれているとき');

  assert.deepEqual(errors, []);
  assert.deepEqual(outside, [], '外への通信');
  console.log('OK エラーなし・外への通信なし');
  server.close(); fs.rmSync(profile, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
