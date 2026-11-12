#!/usr/bin/env node

import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function parsePort(args, env = process.env) {
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if ((argument === '--port' || argument === '-p') && args[index + 1]) {
      const port = Number(args[index + 1]);
      return Number.isFinite(port) ? port : 3000;
    }

    if (argument.startsWith('--port=')) {
      const port = Number(argument.slice('--port='.length));
      return Number.isFinite(port) ? port : 3000;
    }
  }

  const envPort = Number(env.PORT ?? env.NEXT_PORT ?? env.npm_config_port ?? 3000);
  return Number.isFinite(envPort) ? envPort : 3000;
}

export function shouldUseSudo(args, env = process.env) {
  const forceSudo = env.NOVA_PROMPT_SUDO === '1' || env.NOVA_PROMPT_SUDO === 'true' || env.REQUIRE_SUDO === '1' || env.REQUIRE_SUDO === 'true';
  if (forceSudo) return true;

  const port = parsePort(args, env);
  return port > 0 && port < 1024;
}

function main() {
  const command = process.argv[2] || 'dev';
  const args = process.argv.slice(3);
  const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
  const port = parsePort(args, process.env);

  const elevated = shouldUseSudo(args, process.env);
  const executable = elevated ? 'sudo' : process.execPath;
  const executableArgs = elevated
    ? ['-S', '--', process.execPath, nextBin, command, ...args]
    : [nextBin, command, ...args];

  if (elevated) {
    console.warn(`Port ${port} requires elevated privileges; you may be prompted for your sudo password.`);
  }

  let child = null;
  let restarting = false;
  let shuttingDown = false;

  const startNext = () => {
    const childEnv = { ...process.env, NOVA_DEV_BOOTSTRAP_PID: String(process.pid) };
    child = spawn(executable, executableArgs, {
      stdio: 'inherit',
      env: childEnv,
    });

    child.once('error', (error) => {
      console.error(error.message);
      process.exitCode = 1;
    });

    child.once('exit', (code, signal) => {
      child = null;
      if (restarting && !shuttingDown) {
        restarting = false;
        startNext();
        return;
      }
      if (shuttingDown) return process.exit(signal ? 1 : (code ?? 0));
      process.exit(signal ? 1 : (code ?? 0));
    });
  };

  const restartSignal = process.platform === 'win32' ? 'SIGBREAK' : 'SIGUSR2';
  process.on(restartSignal, () => {
    if (!child || restarting || shuttingDown) return;
    restarting = true;
    const childToRestart = child;
    childToRestart.kill('SIGTERM');
    const forceTimer = setTimeout(() => childToRestart.kill('SIGKILL'), 5000);
    forceTimer.unref();
  });

  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    child?.kill(signal);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  startNext();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
