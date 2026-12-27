/**
 * Contract between services/mailer.js and the REAL Resend SDK (the other e-mail suites mock the SDK, so an incompatible SDK upgrade
 * would go unnoticed there). The SDK talks to a stand-in server on this machine: no real e-mail is ever sent.
 *   node --test src/tests/mailerResendSdk.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

const KEY = 're_local_test_key';
const FROM = 'LearnIQ <no-reply@send.learniq.study>';
const MESSAGE = { to: 'student@example.com', subject: 'Reset your password – LearnIQ', html: '<p>नमस्ते <a href="https://learniq.example.com/reset?a=1&amp;b=2">Reset</a></p>' };

let server; let seen; let reply; let mailer;

test.before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body: JSON.parse(body) });
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  // the SDK reads its base URL when it is loaded, so this must be set before services/mailer.js is required
  Object.assign(process.env, { RESEND_BASE_URL: `http://127.0.0.1:${server.address().port}`, RESEND_API_KEY: KEY, EMAIL_FROM: FROM, NODE_ENV: 'test' });
  mailer = require('../services/mailer');
});
test.after(() => server.close());
test.beforeEach(() => { seen = []; reply = { status: 200, body: { id: 'local-1' } }; });

test('an accepted message resolves true and reaches Resend with the right key, sender, recipient, subject and HTML', async () => {
  assert.equal(await mailer.sendMail(MESSAGE), true);
  assert.equal(seen.length, 1, 'sent exactly once');
  const [r] = seen;
  assert.equal(`${r.method} ${r.url}`, 'POST /emails');
  assert.equal(r.auth, `Bearer ${KEY}`);
  assert.match(r.type, /application\/json/);
  assert.deepEqual([].concat(r.body.to), [MESSAGE.to]);
  assert.equal(r.body.from, FROM);
  assert.equal(r.body.subject, MESSAGE.subject);
  assert.equal(r.body.html, MESSAGE.html, 'the HTML arrives unchanged (links and Marathi text included)');
});

for (const [status, name] of [[403, 'validation_error'], [422, 'invalid_from_address'], [401, 'invalid_api_key']]) {
  test(`a ${status} ${name} answer is a delivery failure, never reported as sent, and does not leak the key`, async () => {
    reply = { status, body: { statusCode: status, name, message: `refused for ${KEY}` } };
    await assert.rejects(mailer.sendMail(MESSAGE), (e) => {
      assert.equal(e.name, 'MailDeliveryError');
      assert.equal(e.provider, 'resend');
      assert.match(e.message, new RegExp(name));
      assert.equal(e.message.includes(KEY), false);
      return true;
    });
  });
}

test('an unreachable provider is a delivery failure', async () => {
  const dead = http.createServer(); await new Promise((r) => { dead.listen(0, '127.0.0.1', r); });
  const { port } = dead.address(); await new Promise((r) => { dead.close(r); });
  const saved = process.env.RESEND_BASE_URL;
  const out = require('child_process').spawnSync(process.execPath, ['-e', "require('./src/services/mailer').sendMail({to:'a@b.co',subject:'s',html:'h'}).then(()=>console.log('SENT'),(e)=>console.log(e.name))"], {
    cwd: require('path').join(__dirname, '../..'), env: { ...process.env, RESEND_BASE_URL: `http://127.0.0.1:${port}` }, encoding: 'utf8',
  });
  assert.equal(process.env.RESEND_BASE_URL, saved);
  assert.match(out.stdout, /MailDeliveryError/);
});
