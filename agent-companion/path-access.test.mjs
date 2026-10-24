import assert from 'node:assert/strict';
import test from 'node:test';

import { isPathInsideRoot, mountedWorkspaceRoot, resolveRuntimeHomeDirectory, toMountedWorkspacePath, workspaceMountInfo } from './path-access.mjs';

test('parent directories are mounted so sibling folders stay reachable', () => {
  assert.equal(mountedWorkspaceRoot('/home/elliot/Documents/NOVA'), '/home/elliot/Documents');
  assert.equal(workspaceMountInfo('/home/elliot/Documents/NOVA').relativePathFromMount, 'NOVA');
  assert.equal(isPathInsideRoot('/home/elliot/Documents', '/home/elliot/Documents/other-folder'), true);
  assert.equal(isPathInsideRoot('/home/elliot/Documents', '/home/elliot/elsewhere'), false);
  assert.equal(toMountedWorkspacePath('/home/elliot/Documents/NOVA', '/home/elliot/Documents/NOVA/src'), '/workspace/NOVA/src');
  assert.equal(toMountedWorkspacePath('/home/elliot/Documents/NOVA', '/home/elliot/Documents/notes.md'), '/workspace/notes.md');
});

test('sudo-launched companions prefer the invoking user home directory over /root', () => {
  assert.equal(resolveRuntimeHomeDirectory({ HOME: '/root', SUDO_USER: 'elliot' }), '/home/elliot');
  assert.equal(resolveRuntimeHomeDirectory({ HOME: '/root', SUDO_USER: 'root' }), '/root');
});
