import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmationText, pollDonation, webhookReasons } from './fiat-ui';

test('confirmation copy distinguishes source without claiming real money', () => {
  assert.match(confirmationText('sepay'), /tự động.*SePay Test mode/);
  assert.match(confirmationText('manual'), /thủ công/);
  for (const source of ['sepay', 'manual', null] as const) assert.match(confirmationText(source), /không xác nhận tiền thật/);
  assert.equal(webhookReasons.unmatched_code, 'Không khớp mã yêu cầu');
  assert.equal(webhookReasons.amount_mismatch, 'Số tiền không khớp');
});

test('polling pauses in hidden tabs and stops after confirmation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let visible = false;
  let calls = 0;
  const updates: string[] = [];
  const stop = pollDonation({ visible: () => visible, read: async () => { calls++; return { status: 'confirmed' }; }, update: value => updates.push(value.status), failed: () => assert.fail() });
  t.mock.timers.tick(5000); await Promise.resolve();
  assert.equal(calls, 0);
  visible = true;
  t.mock.timers.tick(5000); await Promise.resolve();
  assert.deepEqual(updates, ['confirmed']);
  t.mock.timers.tick(60000); await Promise.resolve();
  assert.equal(calls, 1);
  stop();
});

test('polling backs off on errors and recovers without overlapping requests', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  let errors = 0;
  const stop = pollDonation({ visible: () => true, read: async () => { if (++calls === 1) throw new Error(); return { status: 'pending' }; }, update: () => {}, failed: () => { errors++; } });
  t.mock.timers.tick(5000); await Promise.resolve();
  assert.equal(errors, 1);
  t.mock.timers.tick(5000); await Promise.resolve();
  assert.equal(calls, 1);
  t.mock.timers.tick(5000); await Promise.resolve();
  assert.equal(calls, 2);
  t.mock.timers.tick(5000); await Promise.resolve();
  assert.equal(calls, 3);
  stop();
});

test('disposing a poll aborts request and ignores stale responses', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolve!: (value: { status: string }) => void;
  let signal: AbortSignal | undefined;
  let calls = 0;
  const stop = pollDonation({ visible: () => true, read: s => { calls++; signal = s; return new Promise<{ status: string }>(done => { resolve = done; }); }, update: () => assert.fail('stale update'), failed: () => assert.fail() });
  t.mock.timers.tick(5000);
  t.mock.timers.tick(5000);
  assert.equal(calls, 1);
  stop();
  assert.equal(signal?.aborted, true);
  resolve({ status: 'confirmed' }); await Promise.resolve();
  t.mock.timers.tick(60000);
  assert.equal(calls, 1);
});
