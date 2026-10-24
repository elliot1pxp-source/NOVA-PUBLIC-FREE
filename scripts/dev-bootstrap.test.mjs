import assert from 'node:assert/strict';
import test from 'node:test';

import { shouldUseSudo } from './dev-bootstrap.mjs';

test('uses sudo for privileged ports', () => {
  assert.equal(shouldUseSudo(['dev', '--port', '80']), true);
  assert.equal(shouldUseSudo(['dev', '--port=443']), true);
  assert.equal(shouldUseSudo(['dev'], { PORT: '8080' }), false);
  assert.equal(shouldUseSudo(['dev'], { PORT: '80' }), true);
  assert.equal(shouldUseSudo(['dev'], { PORT: '3000' }), false);
});
