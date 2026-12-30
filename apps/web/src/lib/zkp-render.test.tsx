import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProofExecution } from '../app/proof-execution';
import type { Proposal } from './dashboard';

test('proof form starts locked without files and explains public proof vs private witness', () => {
  const proposal = { id: 1n } as Proposal;
  const html = renderToStaticMarkup(<ProofExecution proposal={proposal} disabled={false} onExecute={async () => {}} />);
  assert.match(html, /Proof JSON/);
  assert.match(html, /Public signals JSON/);
  assert.match(html, /Không chọn private.json/);
  assert.match(html, /button disabled/);
  assert.match(html, /không có nghĩa proof đúng/);
});

test('disabled proof form locks both file inputs', () => {
  const html = renderToStaticMarkup(<ProofExecution proposal={{ id: 1n } as Proposal} disabled onExecute={async () => {}} />);
  assert.equal((html.match(/type="file"[^>]*disabled/g) ?? []).length, 2);
});
