#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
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

function runCommand(command, args) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: process.env,
  });

  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }

  process.exit(result.status ?? 0);
}

function main() {
  const command = process.argv[2] || 'dev';
  const args = process.argv.slice(3);
  const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
  const port = parsePort(args, process.env);

  if (!shouldUseSudo(args, process.env)) {
    runCommand(process.execPath, [nextBin, command, ...args]);
  }

  console.warn(`Port ${port} requires elevated privileges; you may be prompted for your sudo password.`);
  runCommand('sudo', ['-S', '--', process.execPath, nextBin, command, ...args]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
