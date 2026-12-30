// 画面のテストで使う道具
const assert = require('node:assert/strict');
const path = require('path');

module.exports = (shots) => {
  // どの画面でも守ること: ふりがな、使わない言葉、大きさ、よこにはみ出さない
  const look = async (p, name) => {
    const r = await p.evaluate(() => {
      const bare = [], w = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const n = w.currentNode; if (/[一-龠]/.test(n.data) && !n.parentElement.closest('ruby,textarea')) bare.push(n.data.trim()); }
      const small = [...document.querySelectorAll('#app button')].filter(b => b.getClientRects().length && !b.closest('.locked') && (b.offsetHeight < 48 || b.offsetWidth < 48)).map(b => b.textContent);
      const go = document.getElementById('go'), action = document.querySelector('.action');
      const over = [...document.querySelectorAll('.card, .action, dialog[open], svg.groups, svg.tapes, .eq, .keys, .where')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > innerWidth + 1); }).map(e => e.className.baseVal ?? e.className);
      return { bare, small, text: document.body.innerText, wide: document.documentElement.scrollWidth > innerWidth, below: go ? go.getBoundingClientRect().bottom - innerHeight : 0,
        covered: !!go && !!document.querySelector('.say .card') && document.querySelector('.say .card').getBoundingClientRect().bottom > action.getBoundingClientRect().top, over };
    });
    assert.deepEqual(r.bare, [], `${name}: ふりがなのない漢字`);
    assert.deepEqual(r.small, [], `${name}: 小さいボタン`);
    assert.deepEqual(r.over, [], `${name}: はみ出している`);
    assert.ok(!r.wide, `${name}: よこにはみ出している`);
    assert.ok(!/だめ|ダメ|ちがう|違う|順位|残り|のこり時間/.test(r.text), `${name}: 使わない言葉`);
    assert.ok(!/秒|びょう|点数|てんすう|もんせいかい|せいかいは/.test(r.text) && !/\d+\s*もん\s*せいかい/.test(r.text), `${name}: 正解数や秒数`);
    assert.ok(r.below <= 0, `${name}: こたえるボタンが画面の下にはみ出している`);
    assert.ok(!r.covered, `${name}: ボタンが説明の文にかぶっている`);
    if (shots) await new Promise(ok => setTimeout(ok, 600));
    if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  const plainText = (p, sel) => p.$eval(sel, e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ''); });
  return { look, plainText };
};
