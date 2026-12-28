// 画面のチェック。使い方: node tests/browser.cjs [画面の写真を入れるフォルダ]
// playwright と Chromium が入っている所で動く（アプリ本体には不要）。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const shots = process.argv[2];
const page0 = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sansu-'));
const PHONE = { width: 360, height: 640 }, IPAD = { width: 820, height: 1180 };

(async () => {
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page0); });
  await new Promise(ok => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/`;
  const outside = [], errors = [];

  // 毎回ブラウザごと立ち上げ直す（保存先のフォルダだけ同じ）
  const launch = async (viewport, at, profile = 'flow') => {
    const c = await chromium.launchPersistentContext(path.join(temp, profile), { viewport, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo', locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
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
      const small = [...document.querySelectorAll('#app button')].filter(b => b.offsetParent && !b.closest('.locked') && (b.offsetHeight < 48 || b.offsetWidth < 48)).map(b => b.textContent);
      const go = document.getElementById('go');
      return { bare, small, text: document.body.innerText, wide: document.documentElement.scrollWidth > innerWidth, below: go ? go.getBoundingClientRect().bottom - innerHeight : 0,
        covered: !!go && !!document.querySelector('.say .card') && document.querySelector('.say .card').getBoundingClientRect().bottom > go.getBoundingClientRect().top };
    });
    assert.deepEqual(r.bare, [], `${name}: ふりがなのない漢字`);
    assert.deepEqual(r.small, [], `${name}: 小さいボタン`);
    assert.ok(!r.wide, `${name}: よこにはみ出している`);
    assert.ok(!/だめ|ダメ|ちがう|違う|順位|残り|のこり時間/.test(r.text), `${name}: 使わない言葉`);
    assert.ok(!/秒|びょう|点数|てんすう|もんせいかい|せいかいは/.test(r.text) && !/\d+\s*もん\s*せいかい/.test(r.text), `${name}: 正解数や秒数`);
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

  // 数字のボタンで答える
  const press = async (p, box, n) => {
    await p.tap(`[data-box="${box}"]`);
    for (let i = 0; i < 2; i++) await p.tap('[data-key="del"]');
    for (const c of String(n)) await p.tap(`[data-key="${c}"]`);
  };
  const enter = async (p, a) => { for (const k of ['w', 'n', 'd']) if (k in a) await press(p, k, a[k]); };

  // 1日目から順に、同じ保存先で続ける
  const flow = async () => {
  // --- 1日目（日本時間の朝。世界標準時ではまだ前の日） ---
  let [c, p] = await launch(PHONE, '2026-12-31T07:30:00+09:00');
  await p.evaluate(() => { localStorage.setItem('other-app', 'さわらない'); });
  await look(p, '01-えらぶ');
  await p.tap('[data-pick="A"]');
  await look(p, '02-ホーム-はじめ');
  await p.tap('[data-stage="1"]');
  const missed = await round(p, [0, 1, 2, 0, 0], { q0: '03-もんだい', p0: '03b-えらんだ', a0: '04-せいかい', w10: '05-ヒント', a2: '06-こたえ' });
  await look(p, '07-おわり');
  assert.equal(await plainText(p, '.days'), 'ぜんぶで1日', '1日だけなら、続いている日数は出さない');
  let results = await saved(p, 'results');
  assert.equal(results.length, 1);
  assert.match(results[0].id, /^20261231T0730\d\d-[0-9a-f]{4}$/);
  // round() は、まず正解の1つ右（はしなら0）をタップしてまちがえる
  const miss = missed.map(q => ({ q: `${q.n}/${q.d}`, a: `${(q.n + 1) % (q.d + 1)}/${q.d}` }));
  assert.deepEqual({ ...results[0], id: '', seconds: 0 }, { id: '', date: '2026-12-31', time: '07:30', ver: '0.1.0', user: 'A', unit: 'bunsu', stage: 1, skill: 'math.frac.meaning', count: 5, first: 3, final: 4, seconds: 0, miss });
  assert.ok((await saved(p, 'misses')).every(m => m.id === results[0].id && m.skill === 'math.frac.meaning'));
  assert.ok(results[0].seconds >= 15 && results[0].seconds < 60, `秒数 ${results[0].seconds}`);
  assert.deepEqual((await saved(p, 'misses')).map(m => m.q), missed);
  await c.close();
  console.log('OK 1回通す・1日目・まちがえた問題の保存');

  // --- 開き直す。次の日（年をまたぐ） ---
  [c, p] = await launch(PHONE, '2027-01-01T20:00:00+09:00');
  assert.equal(await plainText(p, '#who b'), 'A', '選んだAが残っている');
  assert.equal(await plainText(p, '.days'), 'ぜんぶで1日');
  assert.deepEqual(await saved(p, 'results'), results);
  await p.tap('[data-stage="1"]'); await round(p, [0, 0, 0, 0, 1]);
  assert.equal(await plainText(p, '.days'), 'ぜんぶで2日2日つづいているよ');
  await p.tap('#again'); await round(p, [0, 0, 0, 0, 0]);
  assert.match(await plainText(p, '.end'), /段階2がひらいたよ/);
  assert.equal(await plainText(p, '.days'), 'ぜんぶで2日2日つづいているよ', '同じ日に2回でも1日');
  await look(p, '08-おわり-段階クリア');
  await p.tap('#home');
  await p.tap('#copy');
  const copied = async (p) => (await p.evaluate(() => navigator.clipboard.readText())).split('\n').map(l => JSON.parse(l));
  const lines = await copied(p);
  assert.deepEqual(lines.map(l => [l.child, l.stage, l.first, l.final, l.miss.length]), [['A', 'bunsu-1', 3, 4, 2], ['A', 'bunsu-1', 4, 5, 1], ['A', 'bunsu-1', 5, 5, 0]]);
  assert.equal(new Set(lines.map(l => l.id)).size, 3, 'idは重ならない');
  await look(p, '09-ホーム-2日');
  assert.equal(await p.locator('.stage.open').count(), 2, '段階2が開いて、段階3はまだ');
  // やめる: 結果には入らない
  await p.tap('[data-stage="1"]'); await p.tap('#quit'); await look(p, '10-やめる'); await p.tap('#leave');
  assert.equal((await saved(p, 'results')).length, 3);
  // Bに かえる: Aの日数は出ない
  await p.tap('#who'); await p.tap('[data-pick="B"]');
  assert.equal(await plainText(p, '.days'), 'ぜんぶで0日');
  await p.tap('#who'); await p.tap('[data-pick="A"]');
  await c.close();
  console.log('OK 開き直し・日数・書き出し・AとBの切りかえ');

  // --- 間があいた日。iPadの大きさ ---
  [c, p] = await launch(IPAD, '2027-01-05T09:00:00+09:00');
  assert.equal(await plainText(p, '.days'), 'ぜんぶで2日', 'とぎれても減らない。とぎれたことは言わない');
  await look(p, '11-iPad-ホーム');
  await p.tap('[data-stage="1"]');
  await round(p, [0, 0, 0, 0, 0], { q0: '12-iPad-もんだい', a0: '13-iPad-せいかい' });
  assert.equal(await plainText(p, '.days'), 'ぜんぶで3日');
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

  // --- 段階2と3。実際に数字のボタンで答える ---
  // 問題を画面の式から読みとって、ここで計算する
  const solve = async (p) => {
    const f = await p.$$eval('.eq .left .frac', l => l.map(e => ({ n: +e.children[0].textContent, d: +e.children[1].textContent })));
    const left = await plainText(p, '.eq .left');
    if (f.length === 2) return { n: left.includes('＋') ? f[0].n + f[1].n : f[0].n - f[1].n, d: f[0].d };
    if (await p.locator('[data-box="w"]').count()) return { w: Math.floor(f[0].n / f[0].d), n: f[0].n % f[0].d, d: f[0].d };
    return { n: parseInt(await p.$eval('.eq .left', e => e.firstChild.data)) * f[0].d + f[0].n, d: f[0].d };
  };
  const roundEq = async (p, wrongs) => {
    for (let i = 0; i < 5; i++) {
      const a = await solve(p);
      for (let t = 0; t < wrongs[i]; t++) { await enter(p, { ...a, n: a.n + 1 + t }); await go(p); }
      if (wrongs[i] < 2) { await enter(p, a); await go(p); assert.match(await plainText(p, '.say'), /せいかい/); }
      else {
        assert.match(await plainText(p, '.say'), /こたえはこうなるよ/);
        if (a.n) assert.equal(await p.textContent('[data-box="n"]'), String(a.n), '正しい答えが わくに出る');
      }
      await go(p);
    }
    assert.match(await plainText(p, 'h1'), /おわり/);
  };
  [c, p] = await launch(PHONE, '2027-01-06T09:00:00+09:00');
  await p.tap('[data-stage="2"]');
  await roundEq(p, [0, 1, 0, 0, 0]);
  await p.tap('#again'); await roundEq(p, [0, 0, 2, 0, 0]);
  assert.match(await plainText(p, '.end'), /段階3がひらいたよ/);
  await p.tap('#home');
  assert.equal(await p.locator('.stage.open').count(), 3);
  await look(p, '14-ホーム-ぜんぶ');
  await p.tap('[data-stage="3"]');
  await roundEq(p, [0, 1, 2, 0, 0]);
  results = await saved(p, 'results');
  assert.deepEqual(results.slice(-3).map(r => [r.skill, r.first, r.final, r.miss.length]), [['math.frac.mixed', 4, 5, 1], ['math.frac.mixed', 4, 4, 1], ['math.frac.addsub_like', 3, 4, 2]]);
  for (const m of results.at(-1).miss) assert.match(m.q, /^\d+\/\d[+-]\d+\/\d$/);
  assert.deepEqual((await saved(p, 'misses')).slice(-4).map(m => [m.stage, Object.keys(m.answer).join('')]), [[2, 'wnd'], [2, 'wnd'], [3, 'wnd'], [3, 'wnd']]);
  await c.close();
  console.log('OK 段階2と3を通す・段階3が開く');

  };

  // 図や文がいちばん大きくなる問題を見る
  const biggest = async (size, tag) => {
    const [c, p] = await launch(size, '2027-01-07T09:00:00+09:00', tag);
    await p.evaluate(() => {
      localStorage.setItem('sansu-user', '"A"');
      localStorage.setItem('sansu-results', JSON.stringify([1, 1, 2, 2].map(stage => ({ date: '2027-01-06', user: 'A', unit: 'bunsu', stage, count: 5, first: 5, seconds: 60 }))));
    });
    const show = async (stage, q, tries, name) => {
      await p.goto(url);
      await p.evaluate(([i, q]) => { Sansu.units[0].stages[i].make = () => Array(5).fill(q); }, [stage - 1, q]);
      await p.tap(`[data-stage="${stage}"]`);
      await look(p, `${tag}-${name}-1もんだい`);
      for (const [i, a] of tries.entries()) { await enter(p, a); if (i === 0) await look(p, `${tag}-${name}-2いれた`); await go(p); await look(p, `${tag}-${name}-3こたえ${i + 1}`); }
      return plainText(p, '.say');
    };
    assert.match(await show(2, { to: 'mixed', n: 30, d: 8 }, [{ w: 2, n: 14, d: 8 }, { w: 3, n: 6, d: 8 }], '21'), /約分するとこうなるよ。334/);
    await show(2, { to: 'improper', w: 3, n: 7, d: 8 }, [{ n: 10, d: 8 }, { n: 32, d: 8 }], '22');
    await show(3, { op: '+', a: 7, b: 7, d: 8 }, [{ n: 14, d: 16 }, { w: 1, n: 6, d: 8 }], '31');
    await show(3, { op: '-', a: 15, b: 7, d: 8 }, [{ n: 22, d: 8 }, { w: 2 }], '32');
    assert.match(await show(3, { op: '-', a: 3, b: 3, d: 5 }, [{ w: 0 }], '33'), /せいかい.*0だよ/);
    assert.match(await show(3, { op: '+', a: 1, b: 4, d: 5 }, [{ n: 5, d: 5 }], '34'), /つまり1だよ/);
    // 分母が0や、わくが足りないときは押せない
    await p.goto(url); await p.tap('[data-stage="2"]');
    await p.tap('[data-key="1"]'); assert.ok(await p.isDisabled('#go'));
    await p.goto(url); await p.tap('[data-stage="3"]');
    await enter(p, { n: 1, d: 0 }); assert.ok(await p.isDisabled('#go'));
    await c.close();
    console.log(`OK 段階2と3の見た目（${tag}）`);
  };

  // --- 保存できない端末でも止まらず、知らせる ---
  const broken = async () => {
  // 前の形の記録が残っている端末: 段階も日数もそのまま。新しい記録とまぜて書き出せる
  {
    const [c, p] = await launch(PHONE, '2027-01-07T09:00:00+09:00', 'old');
    await p.evaluate(() => {
      const old = (date) => ({ date, user: 'A', unit: 'bunsu', stage: 1, count: 5, first: 5, seconds: 60 });
      localStorage.setItem('sansu-user', '"A"');
      localStorage.setItem('sansu-results', JSON.stringify([old('2027-01-01'), old('2027-01-06')]));
      localStorage.setItem('sansu-misses', JSON.stringify([{ date: '2027-01-01', user: 'A', unit: 'bunsu', stage: 1, q: { n: 1, d: 2 }, answer: { n: 0, d: 2 } }]));
    });
    await p.reload();
    assert.equal(await plainText(p, '.days'), 'ぜんぶで2日');
    assert.equal(await p.locator('.stage.open').count(), 2);
    await p.tap('[data-stage="1"]'); await round(p, [1, 0, 0, 0, 0]); await p.tap('#home');
    // 自動でコピーできない端末と同じように、文字を出させて読む（クリップボードは flow が使っている）
    await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error()); });
    await p.tap('#copy');
    const lines = (await p.inputValue('.result-text')).split('\n').map(l => JSON.parse(l));
    assert.deepEqual(lines.map(l => [l.id === '', l.skill, l.final]), [[true, '', null], [true, '', null], [false, 'math.frac.meaning', 5]]);
    assert.equal((await saved(p, 'misses')).length, 2);
    await c.close();
  }
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: PHONE });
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
  console.log('OK 前の形の記録・保存できないとき・記録がこわれているとき');
  };

  await Promise.all([flow(), biggest(PHONE, 'スマホ'), biggest(IPAD, 'iPad'), broken()]);

  assert.deepEqual(errors, []);
  assert.deepEqual(outside, [], '外への通信');
  console.log('OK エラーなし・外への通信なし');
  server.close(); fs.rmSync(temp, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
