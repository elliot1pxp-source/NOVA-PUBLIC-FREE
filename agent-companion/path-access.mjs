import os from 'node:os';
import path from 'node:path';

export function resolveRuntimeHomeDirectory(env = process.env) {
  const explicitHome = typeof env.HOME === 'string' && env.HOME.trim().length > 0 ? env.HOME.trim() : '';
  if (explicitHome && explicitHome !== '/root') return explicitHome;

  const sudoUser = typeof env.SUDO_USER === 'string' ? env.SUDO_USER.trim() : '';
  if (sudoUser && sudoUser !== 'root') {
    const homeForUser = process.platform === 'darwin' ? path.join('/Users', sudoUser) : path.join('/home', sudoUser);
    if (homeForUser && homeForUser !== '/root') return homeForUser;
  }

  if (explicitHome) return explicitHome;
  return os.homedir();
}

export function mountedWorkspaceRoot(workspace) {
  const resolved = path.resolve(workspace || '/');
  if (resolved === '/') return '/';
  return path.dirname(resolved);
}

export function workspaceMountInfo(workspace) {
  const resolvedWorkspace = path.resolve(workspace || '/');
  const mountedRoot = mountedWorkspaceRoot(resolvedWorkspace);
  return {
    workspace: resolvedWorkspace,
    mountedRoot,
    relativePathFromMount: path.relative(mountedRoot, resolvedWorkspace) || '.',
  };
}

export function isPathInsideRoot(root, candidate) {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function toMountedWorkspacePath(workspace, candidate) {
  const { mountedRoot } = workspaceMountInfo(workspace);
  const resolvedCandidate = path.resolve(candidate);
  if (!isPathInsideRoot(mountedRoot, resolvedCandidate)) {
    throw new Error('Path escapes the mounted workspace root.');
  }
  const relative = path.relative(mountedRoot, resolvedCandidate);
  return path.join('/workspace', relative === '' ? '.' : relative).split(path.sep).join('/');
}
