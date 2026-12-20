// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startTestServer } from './helpers.mjs';
import { decodeImageDataUrl, storeUploadedImage, imageAttachmentDataUrl, AttachmentError, MAX_IMAGE_INPUT_BYTES } from '../server/attachments.mjs';
import { toApiMessages, streamChat } from '../server/providers.mjs';
import { providerSupportsImageInput } from '../server/deepseek.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
const PNG_URL = 'data:image/png;base64,' + PNG.toString('base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

test('pasted images: decode PNG/JPEG by content signature and reject invalid or oversized payloads', () => {
  const png = decodeImageDataUrl(PNG_URL);
  assert.equal(png.mime, 'image/png'); assert.equal(png.ext, 'png'); assert.ok(png.buffer.equals(PNG));
  const jpgUrl = 'data:image/jpeg;base64,' + JPG.toString('base64');
  const jpg = decodeImageDataUrl(jpgUrl); assert.equal(jpg.mime, 'image/jpeg'); assert.equal(jpg.ext, 'jpg'); assert.ok(jpg.buffer.equals(JPG));
  assert.throws(() => decodeImageDataUrl('data:image/png;base64,AAAA'), (e) => e instanceof AttachmentError && /文件头/.test(e.message));
  assert.throws(() => decodeImageDataUrl('data:image/png;base64,'), /base64/);
  assert.throws(() => decodeImageDataUrl('data:image/gif;base64,' + PNG.toString('base64')), /PNG 或 JPEG/);
  assert.throws(() => decodeImageDataUrl('data:image/png;base64,@@@'), /base64/);
  assert.throws(() => decodeImageDataUrl(null), AttachmentError);
  const huge = 'data:image/png;base64,' + 'A'.repeat(Math.ceil((MAX_IMAGE_INPUT_BYTES + 9) / 3) * 4);
  assert.throws(() => decodeImageDataUrl(huge), /8 MB/);
});

test('pasted images: persist under dataDir/pasted-images and rebuild a data URL only for real images', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aeropilot-pasted-image-'));
  try {
    const saved = storeUploadedImage(dir, PNG_URL);
    assert.equal(path.dirname(saved.path), path.join(dir, 'pasted-images'));
    assert.match(path.basename(saved.path), /^clip_.*\.png$/);
    assert.equal(saved.size, PNG.length); assert.equal(saved.mime, 'image/png');
    assert.ok(fs.readFileSync(saved.path).equals(PNG));
    assert.equal(imageAttachmentDataUrl({ kind: 'image', path: saved.path }), PNG_URL);
    assert.equal(imageAttachmentDataUrl({ kind: 'text', path: saved.path }), '');
    assert.equal(imageAttachmentDataUrl({ kind: 'image', path: path.join(dir, 'missing.png') }), '');
    const bad = path.join(dir, 'bad.png'); fs.writeFileSync(bad, 'not a PNG');
    assert.equal(imageAttachmentDataUrl({ kind: 'image', path: bad }), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('vision input: only includeImages requests carry image_url blocks, while default text-only prefixes remain strings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aeropilot-vision-'));
  try {
    const saved = storeUploadedImage(dir, PNG_URL);
    const image = { id: 'att_x', name: 'clip.png', kind: 'image', mime: 'image/png', size: PNG.length, path: saved.path };
    const history = [ { role: 'assistant', content: 'earlier' }, { role: 'user', content: '请看这张图片', attachments: [image] }, { role: 'assistant', content: 'done' } ];
    const plain = toApiMessages('SYS', history);
    assert.equal(typeof plain[2].content, 'string'); assert.match(plain[2].content, /<user_attachments>/);
    assert.ok(!JSON.stringify(plain).includes('image_url'));
    const vision = toApiMessages('SYS', history, { includeImages: true });
    assert.ok(Array.isArray(vision[2].content)); assert.equal(vision[2].content.length, 2);
    assert.equal(vision[2].content[0].type, 'text'); assert.match(vision[2].content[0].text, /<user_attachments>/);
    assert.equal(vision[2].content[1].type, 'image_url'); assert.equal(vision[2].content[1].image_url.url, PNG_URL);
    assert.equal(typeof vision[1].content, 'string'); assert.equal(typeof vision[3].content, 'string');
    const noImage = toApiMessages('SYS', history, { includeImages: true });
    assert.ok(Array.isArray(noImage[2].content));
    const textOnly = toApiMessages('SYS', [{ role: 'user', content: 'hello' }], { includeImages: true });
    assert.equal(typeof textOnly[1].content, 'string');
    assert.equal(providerSupportsImageInput({ id: 'deepseek', kind: 'api', model: 'deepseek-flash' }), true);
    assert.equal(providerSupportsImageInput({ id: 'deepseek', kind: 'api', model: 'deepseek-v4-pro' }), false);
    assert.equal(providerSupportsImageInput({ id: 'deepseek', kind: 'mock', model: 'deepseek-flash' }), false);
    assert.equal(providerSupportsImageInput({ id: 'openai', kind: 'api', model: 'deepseek-flash', baseUrl: 'https://example.com/v1' }), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('pasted images: upload API persists the decoded bytes and rejects invalid payloads', async () => {
  const s = await startTestServer();
  try {
    const r = await s.call('/api/attachments/images', { method: 'POST', body: { dataUrl: PNG_URL } });
    assert.equal(r.status, 201); assert.equal(r.data.ok, true); assert.equal(r.data.mime, 'image/png'); assert.equal(r.data.size, PNG.length);
    assert.ok(path.isAbsolute(r.data.path)); assert.equal(path.dirname(r.data.path), path.join(s.sandbox.dataDir, 'pasted-images'));
    assert.ok(fs.readFileSync(r.data.path).equals(PNG));
    const bad = await s.call('/api/attachments/images', { method: 'POST', body: { dataUrl: 'data:image/png;base64,AAAA' } });
    assert.equal(bad.status, 400); assert.match(bad.data.error, /图片|PNG/);
    const missing = await s.call('/api/attachments/images', { method: 'POST', body: {} }); assert.equal(missing.status, 400);
  } finally { await s.close(); }
});

test('vision request body: DeepSeek Flash receives an image_url block while Pro stays text-only', async () => {
  const captured = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c); captured.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 123, completion_tokens: 1, total_tokens: 124, prompt_cache_hit_tokens: 20 } }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aeropilot-vision-stream-'));
  try {
    const saved = storeUploadedImage(dir, PNG_URL);
    const base = { id: 'deepseek', kind: 'openai-compatible', apiDialect: 'deepseek', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1' };
    const messages = [{ role: 'user', content: 'look at this', attachments: [{ kind: 'image', name: 'clip.png', mime: 'image/png', size: PNG.length, path: saved.path }] }];
    for await (const ev of streamChat({ provider: { ...base, model: 'deepseek-flash' }, apiKey: 'test-key', systemPrompt: 'SYS', messages, tools: [] })) {}
    const flashUser = captured[0].messages.at(-1);
    assert.equal(flashUser.role, 'user'); assert.ok(Array.isArray(flashUser.content));
    assert.equal(flashUser.content[0].type, 'text'); assert.match(flashUser.content[0].text, /<user_attachments>/);
    assert.equal(flashUser.content[1].type, 'image_url'); assert.equal(flashUser.content[1].image_url.url, PNG_URL);
    for await (const ev of streamChat({ provider: { ...base, model: 'deepseek-v4-pro' }, apiKey: 'test-key', systemPrompt: 'SYS', messages, tools: [] })) {}
    const proUser = captured[1].messages.at(-1);
    assert.equal(typeof proUser.content, 'string'); assert.match(proUser.content, /<user_attachments>/); assert.ok(!proUser.content.includes('image_url'));
  } finally { await new Promise(r => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); }
});
