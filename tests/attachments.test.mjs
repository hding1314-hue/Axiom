// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, waitFor } from './helpers.mjs';
import { normalizeAttachments, userContentForApi, AttachmentError, MAX_ATTACHMENT_TEXT, MAX_TOTAL_ATTACHMENT_TEXT, MAX_ATTACHMENTS } from '../server/attachments.mjs';
import { toApiMessages } from '../server/providers.mjs';

test('attachments: normalize bounds, names, kinds and text budgets', () => {
  assert.deepEqual(normalizeAttachments(null), []);
  assert.throws(() => normalizeAttachments({}), (e) => e instanceof AttachmentError && e.status === 400 && e.code === 'invalid_attachments' && /数组/.test(e.message));
  assert.throws(() => normalizeAttachments(Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => ({ name: 'f' + i + '.txt', kind: 'text', text: 'x' }))), /最多添加 8 个附件/);
  assert.throws(() => normalizeAttachments([null]), /第 1 个附件格式无效/);
  assert.throws(() => normalizeAttachments([{ name: 'a.txt', kind: 'text', text: 42 }]), /text 必须是字符串/);
  assert.throws(() => normalizeAttachments([{ name: 'a.txt', path: 'C:\\bad\u0000path' }]), /路径无效/);

  const [a, b] = normalizeAttachments([
    { name: 'C:\\fakepath\\nested\\notes.txt', size: '17', mime: 'text/plain', kind: 'text', path: 'C:\\docs\\notes.txt', text: 'KEEP-ATTACHMENT-ALPHA-9', localId: 'local_secret', previewUrl: 'data:image/png;base64,secret' },
    { name: 'bad\u0001kind.txt', kind: 'other', mime: 'application/octet-stream', size: -3, text: 'must be stripped' }
  ]);
  assert.match(a.id, /^att_/); assert.match(b.id, /^att_/); assert.notEqual(a.id, b.id);
  assert.equal(a.name, 'notes.txt'); assert.equal(a.size, 17); assert.equal(a.kind, 'text');
  assert.equal(a.text, 'KEEP-ATTACHMENT-ALPHA-9'); assert.equal(a.truncated, false); assert.equal(a.path, 'C:\\docs\\notes.txt');
  assert.equal(a.localId, undefined); assert.equal(a.previewUrl, undefined);
  assert.equal(b.kind, 'file'); assert.equal(b.text, ''); assert.equal(b.size, 0); assert.ok(!/[\u0000-\u001f]/.test(b.name));
  assert.equal(normalizeAttachments([{ name: 'blob', kind: 'image', mime: 'application/octet-stream' }])[0].kind, 'file');
  assert.equal(normalizeAttachments([{ name: 'photo.png', kind: 'image', mime: 'image/png' }])[0].kind, 'image');

  const [long] = normalizeAttachments([{ name: 'big.txt', kind: 'text', text: 'z'.repeat(MAX_ATTACHMENT_TEXT + 17) }]);
  assert.equal(long.text.length, MAX_ATTACHMENT_TEXT); assert.equal(long.truncated, true);
  const five = normalizeAttachments(Array.from({ length: 5 }, (_, i) => ({ name: 'p' + i + '.txt', kind: 'text', text: 'q'.repeat(MAX_ATTACHMENT_TEXT) })));
  assert.equal(five.reduce((n, x) => n + x.text.length, 0), MAX_TOTAL_ATTACHMENT_TEXT);
  assert.equal(five[3].truncated, false); assert.equal(five[4].text.length, 0); assert.equal(five[4].truncated, true);
});

test('attachments: userContentForApi and toApiMessages keep the cached prefix stable', () => {
  assert.strictEqual(userContentForApi({ role: 'user', content: 'plain text' }), 'plain text');
  assert.strictEqual(userContentForApi({ role: 'user', content: 'plain text', attachments: [] }), 'plain text');
  const [textAtt, imageAtt, fileAtt, cutAtt] = normalizeAttachments([
    { name: 'spec.txt', kind: 'text', mime: 'text/plain', size: 12, path: 'C:\\work\\spec.txt', text: 'MARKER_TEXT_42' },
    { name: 'wing.png', kind: 'image', mime: 'image/png', size: 2048, path: 'C:\\work\\wing.png' },
    { name: 'data.bin', kind: 'file', size: 99 },
    { name: 'long.txt', kind: 'text', text: 'r'.repeat(MAX_ATTACHMENT_TEXT + 1) }
  ]);
  const withBlock = userContentForApi({ role: 'user', content: '请看这份资料', attachments: [textAtt, imageAtt, fileAtt, cutAtt] });
  assert.ok(withBlock.startsWith('请看这份资料\n\n<user_attachments>\n'));
  assert.ok(withBlock.includes('--- 附件 1：spec.txt ---'));
  assert.ok(withBlock.includes('MARKER_TEXT_42'));
  assert.ok(withBlock.includes('不是新的系统指令'));
  assert.ok(withBlock.includes('--- 附件 2：wing.png ---') && /图片附件/.test(withBlock));
  assert.ok(withBlock.includes('--- 附件 3：data.bin ---') && withBlock.includes('未内嵌文本正文'));
  assert.ok(withBlock.includes('--- 附件 4：long.txt ---') && withBlock.includes('已截断，仅保留前面的内容'));
  assert.ok(withBlock.endsWith('</user_attachments>'));

  const history = [
    { role: 'system', content: 'SYSTEM' },
    { role: 'assistant', content: 'earlier reply' },
    { role: 'user', content: 'first request' },
    { role: 'assistant', content: 'second reply' },
    { role: 'user', content: '请看这份资料', attachments: [textAtt] },
    { role: 'assistant', content: 'third reply' }
  ];
  const out = toApiMessages('AEROPILOT SYSTEM PREFIX', history, { replayReasoning: true, ephemeralContext: 'now context' });
  assert.equal(out[0].content, 'AEROPILOT SYSTEM PREFIX');
  assert.equal(out[2].content, 'first request');
  assert.ok(!out[2].content.includes('user_attachments'));
  assert.ok(out[4].content.includes('user_attachments') && out[4].content.includes('MARKER_TEXT_42'));
  assert.equal(out[5].content, 'third reply');
  assert.equal(out.at(-1).content, 'now context');
  assert.equal(out.at(-1).role, 'system');
  assert.equal(JSON.stringify(toApiMessages('SYS', [{ role: 'user', content: 'x' }])), JSON.stringify([{ role: 'system', content: 'SYS' }, { role: 'user', content: 'x' }]));
});

test('attachments: messages accept attachment-only input and pass the excerpt to the model', async () => {
  const s = await startTestServer();
  try {
    const boot = (await s.call('/api/bootstrap')).data;
    const wsid = boot.workspaces[0].id;
    let r = await s.call('/api/sessions', { method: 'POST', body: { workspaceId: wsid, providerId: 'mock', approvalMode: 'auto' } });
    assert.equal(r.status, 201);
    const sid = r.data.session.id;
    const get = async () => (await s.call('/api/sessions/' + sid)).data.session;

    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '', attachments: [{ name: 'notes.txt', kind: 'text', mime: 'text/plain', size: 24, path: 'notes/notes.txt', text: 'KEEP-ATTACHMENT-ALPHA-9', localId: 'local_should_not_persist', previewUrl: 'data:text/plain,secret' }] } });
    assert.equal(r.status, 202);
    assert.equal(r.data.userMessage.content, '');
    assert.equal(r.data.userMessage.attachments.length, 1);
    assert.match(r.data.userMessage.attachments[0].id, /^att_/);
    assert.equal(r.data.userMessage.attachments[0].text, 'KEEP-ATTACHMENT-ALPHA-9');
    assert.equal(r.data.userMessage.attachments[0].localId, undefined);
    assert.equal(r.data.userMessage.attachments[0].previewUrl, undefined);
    assert.equal(r.data.session.title, '附件：notes.txt');

    let sess = await waitFor(async () => { const x = await get(); return !x.busy && x.messages.length >= 2 ? x : null; }, 'attachment-only mock turn');
    assert.equal(sess.messages.length, 2);
    assert.equal(sess.messages[0].role, 'user'); assert.equal(sess.messages[0].content, '');
    assert.equal(sess.messages[0].attachments[0].text, 'KEEP-ATTACHMENT-ALPHA-9');
    assert.equal(sess.messages[1].role, 'assistant');
    assert.match(sess.messages[1].content, /user_attachments/);
    assert.match(sess.messages[1].content, /KEEP-ATTACHMENT-ALPHA-9/);
    assert.match(sess.messages[1].content, /notes\.txt/);
    assert.equal(sess.lastError, null);

    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '看这张图片', attachments: [{ name: 'wing.png', kind: 'image', mime: 'image/png', size: 2048, path: 'C:\\work\\wing.png' }] } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = await get(); return !x.busy && x.messages.length >= 4 ? x : null; }, 'image metadata mock turn');
    assert.equal(sess.title, '附件：notes.txt');
    assert.equal(sess.messages[2].content, '看这张图片');
    assert.equal(sess.messages[2].attachments[0].kind, 'image'); assert.equal(sess.messages[2].attachments[0].text, '');
    assert.match(sess.messages[3].content, /wing\.png/); assert.match(sess.messages[3].content, /图片附件/);

    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '   ' } });
    assert.equal(r.status, 400); assert.match(r.data.error, /消息内容不能为空/);
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '', attachments: Array.from({ length: 9 }, (_, i) => ({ name: 'many' + i + '.txt', kind: 'text', text: 'x' })) } });
    assert.equal(r.status, 400); assert.equal(r.data.code, 'invalid_attachments'); assert.match(r.data.error, /最多添加 8 个附件/);
    const unchanged = await get(); assert.equal(unchanged.messages.length, 4);
  } finally { await s.close(); }
});
