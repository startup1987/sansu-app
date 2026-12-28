// 受け取り側のまねをするサーバー（テスト専用。結果は外に出ない）
//   POST https://script.google.com/macros/s/なまえ/exec
//     → 302 → GET https://script.googleusercontent.com/macros/echo?… で返事
// ブラウザの通信は、ここで作る中継（proxy）を通す。この2つの名前だけをこのサーバーへつなぎ、
// ほかは全部ことわるので、まちがっても本物へは送らない。
// 「なまえ」ごとに別の受け取り側になる。mode で、うまくいかない場面を作る:
//   ok       ふつう。同じ id は1回しか足さない
//   html     返事が JSON ではない（足さない）       notok  返事が ok:false（足さない）
//   down     つながらない                         hang   受け取って足すが、返事をしない
//   lost     足したのに、返事が読めない             silent ok だが、どの id も書いていない
const http = require('http'), net = require('net'), https = require('https'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

module.exports = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sansu-cert-'));
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const boxes = {}, replies = [];
  // rows 足した行 / posts きた通信 / reject ことわる id / methods きた通信の種類
  const box = (name) => boxes[name] ??= { mode: 'ok', delay: 0, rows: [], posts: [], pings: 0, reject: [], methods: [], active: 0, most: 0 };

  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (q, r) => {
    const url = new URL(q.url, 'https://x'), host = q.headers.host;
    if (host === 'script.googleusercontent.com') {
      const { b, type, body } = replies[url.searchParams.get('n')];
      b.methods.push(`echo ${q.method}`);
      r.on('close', () => b.active--);
      if (body === null) return;                           // hang
      r.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' });
      return r.end(body);
    }
    const b = box(url.pathname.split('/')[3]);
    b.methods.push(q.method);
    if (q.method !== 'POST') { r.writeHead(405); return r.end(); }     // 本物も OPTIONS には答えない
    if (b.mode === 'down') return q.socket.destroy();
    let text = '';
    q.on('data', d => { text += d; });
    q.on('end', () => {
      b.most = Math.max(b.most, ++b.active);
      const data = JSON.parse(text);
      let answer = { ok: true };
      if (data.ping) b.pings++;
      else {
        b.posts.push({ headers: q.headers, ids: data.results.map(x => x.id), keys: Object.keys(data) });
        if (!['html', 'notok', 'silent'].includes(b.mode)) for (const x of data.results) {
          if (!b.reject.includes(x.id) && !b.rows.some(y => y.id === x.id)) b.rows.push(x);
        }
        answer = { ok: true, received: data.results.map(x => x.id).filter(id => !b.reject.includes(id)), rejected: data.results.map(x => x.id).filter(id => b.reject.includes(id)) };
        if (b.mode === 'silent') answer = { ok: true, received: [], rejected: [] };
      }
      const page = '<!doctype html><title>エラー</title>';
      const reply = { html: ['text/html', page], lost: ['text/html', page], notok: ['application/json', '{"ok":false}'], hang: ['', null] }[b.mode] ?? ['application/json', JSON.stringify(answer)];
      const n = replies.push({ b, type: reply[0], body: reply[1] }) - 1;
      setTimeout(() => {
        r.writeHead(302, { location: `https://script.googleusercontent.com/macros/echo?n=${n}`, 'access-control-allow-origin': '*' });
        r.end();
      }, b.delay);
    });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const relay = http.createServer((q, r) => { r.writeHead(403); r.end(); });
  const open = new Set();
  relay.on('connect', (q, from) => {
    open.add(from); from.on('error', () => {}); from.on('close', () => open.delete(from));
    if (!['script.google.com:443', 'script.googleusercontent.com:443'].includes(q.url)) return from.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const to = net.connect(server.address().port, '127.0.0.1', () => { from.write('HTTP/1.1 200 OK\r\n\r\n'); from.pipe(to).pipe(from); });
    to.on('error', () => from.destroy()); from.on('close', () => to.destroy());
  });
  await new Promise(ok => relay.listen(0, '127.0.0.1', ok));
  return {
    box,
    address: (name) => `https://script.google.com/macros/s/${name}/exec`,
    proxy: { server: `http://127.0.0.1:${relay.address().port}`, bypass: 'localhost' },
    close() { open.forEach(x => x.destroy()); relay.close(); server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
};
