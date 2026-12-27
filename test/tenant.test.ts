import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeError, findKey, isValidKey, scrub } from '../src/tms/tenantKey.ts';

test('finds a key at the top level or nested', () => {
  assert.equal(findKey({ api_key: 'abcd1234efgh' }), 'abcd1234efgh');
  assert.equal(findKey({ data: { tenant: { Token: 'abcd1234efgh' } } }), 'abcd1234efgh');
  assert.equal(findKey({ tenants: [{ key: 'abcd1234efgh' }] }), 'abcd1234efgh');
  assert.equal(findKey({ key_prefix: 'abc', id: 'x' }), null);
});

test('rejects keys that could corrupt .env or a header', () => {
  assert.ok(isValidKey('sk_test_abc123XYZ'));
  for (const bad of ['', 'short', 'has space here', 'line\nbreak1234', 'x'.repeat(600)]) assert.equal(isValidKey(bad), false);
});

test('error text is redacted', () => {
  const out = describeError({ error: 'bad key sk_live_9f8e7d6c5b4a phone 98765 43210 mail a@b.com Bearer abc.def', api_key: 'sk_secret_000111222' });
  for (const secret of ['9f8e7d', '43210', 'a@b.com', 'abc.def', 'sk_secret']) assert.ok(!out.includes(secret), secret);
  assert.equal(scrub('upstream database timeout'), 'upstream database timeout');
});
