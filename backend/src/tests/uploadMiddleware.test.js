/**
 * Upload middleware over real HTTP: accepted files, refusals, malformed bodies, and interrupted uploads. The interrupted case is a
 * security guard: Multer 1.x kept the file open and the partial file on disk every time a client disconnected half-way, so
 * repeated disconnects could exhaust the server (GHSA-44fp-w29j-9vj5).
 *   node --test src/tests/uploadMiddleware.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const express = require('express');
const { uploadSupportAttachment, uploadProfilePhoto, PROFILE_PHOTO_MAX_BYTES, handleMulterError } = require('../middleware/upload');

const DIR = path.join(__dirname, '../../uploads/support');
const listing = () => (fs.existsSync(DIR) ? fs.readdirSync(DIR) : []);
let server; let base; let existing;

test.before(async () => {
  existing = new Set(listing());
  const app = express();
  const echo = (req, res) => res.json({ file: req.file && { name: req.file.originalname, size: req.file.size, stored: req.file.filename }, body: req.body });
  app.post('/disk', uploadSupportAttachment.single('attachment'), handleMulterError, echo);
  app.post('/memory', uploadProfilePhoto.single('photo'), handleMulterError, echo);
  app.use(handleMulterError);
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.closeAllConnections(); server.close();
  listing().filter((f) => !existing.has(f)).forEach((f) => fs.unlinkSync(path.join(DIR, f)));
});

const post = async (url, field, blob, name, extra = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  form.append(field, blob, name);
  const res = await fetch(base + url, { method: 'POST', body: form });
  return { status: res.status, body: await res.json() };
};
const png = (size = 64) => new Blob([Buffer.alloc(size, 7)], { type: 'image/png' });

test('a valid picture is stored complete, with the other form fields', async () => {
  const r = await post('/disk', 'attachment', png(5000), 'screen.png', { subject: 'Help' });
  assert.equal(r.status, 200);
  assert.equal(r.body.body.subject, 'Help');
  assert.equal(r.body.file.size, 5000);
  assert.equal(fs.statSync(path.join(DIR, r.body.file.stored)).size, 5000);
  assert.match(r.body.file.stored, /^\d+-\d+\.png$/, 'the server chooses the stored name');
});

test('wrong type, wrong field and an oversized photo are refused with 400', async () => {
  assert.equal((await post('/memory', 'photo', new Blob(['x'], { type: 'text/plain' }), 'a.txt')).status, 400);
  assert.equal((await post('/memory', 'other', png(), 'a.png')).status, 400);
  const big = await post('/memory', 'photo', png(PROFILE_PHOTO_MAX_BYTES + 1), 'a.png');
  assert.equal(big.status, 400); assert.equal(big.body.message, 'File too large.');
});

test('malformed multipart bodies are answered with 400 and the server keeps working', async () => {
  const headers = { 'content-type': 'multipart/form-data; boundary=B' };
  for (const body of [
    '--B\r\nContent-Disposition: form-data; name=""; filename="a.png"\r\nContent-Type: image/png\r\n\r\nx\r\n--B--\r\n',
    '--B\r\nContent-Disposition: form-data; name="photo"; filename="a.png"\r\nContent-Type: image/png\r\n\r\nxxxx',
    '--B\r\nContent-Disposition: form-data; name="photo"; filename="a.png"\r\nContent-Type',
  ]) assert.equal((await fetch(`${base}/memory`, { method: 'POST', headers, body })).status, 400);
  assert.equal((await post('/memory', 'photo', png(), 'a.png')).status, 200);
});

test('interrupted uploads leave no partial files behind', async () => {
  const before = listing().length;
  const { port } = server.address();
  for (let i = 0; i < 20; i += 1) {
    await new Promise((done) => {
      const c = net.connect(port, '127.0.0.1', () => {
        c.write(`POST /disk HTTP/1.1\r\nHost: x\r\nContent-Type: multipart/form-data; boundary=B\r\nContent-Length: 900000\r\n\r\n--B\r\nContent-Disposition: form-data; name="attachment"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n${'x'.repeat(70000)}`);
        setTimeout(() => { c.destroy(); done(); }, 15);
      });
      c.on('error', () => {});
    });
  }
  for (let i = 0; i < 50 && listing().length > before; i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(listing().length, before);
});
