# NOVA Local Agent Companion

The companion lets NOVA in the browser edit files and run shell commands in a folder on your computer. The hosted NOVA server never receives local filesystem access.

## Requirements

- Node.js 22 or later
- Docker Desktop or Docker Engine, running

The companion is a single self-contained file that uses only Node's built-in modules. It has no dependencies and does **not** require the NOVA source code.

## Install and start

Download `nova-agent-companion.mjs` from the NOVA site (Settings -> Local Agent Workspace -> Download companion), then run it from any folder:

```sh
node nova-agent-companion.mjs
```

There is nothing to build and no repository to clone. The first run creates `~/NOVA-Workspace` and prints a pairing token. Keep that terminal open, then paste the token into NOVA Settings.

Set another initial folder with:

```sh
node nova-agent-companion.mjs --folder /absolute/path/to/project
```

The chosen folder persists in `~/.nova-agent/config.json`. NOVA Settings can change it while the companion is running. The pairing token is also stored there; protect this file and do not share the token.

## Development from the NOVA checkout

When working on NOVA itself, `npm run agent:companion` starts the same code from the repository. That is for development only - users never need the repository. `public/nova-agent-companion.mjs` is the standalone copy served to users.

## Isolation

The companion listens only on `127.0.0.1`. It requires a bearer token for status, folder changes, and tool execution. Shell commands run in a container with the chosen folder mounted at `/workspace`, resource limits, dropped Linux capabilities, and no-new-privileges. Commands can read and modify anything inside the selected folder, and the container has network access for package installation. Do not connect NOVA to a folder you do not trust the agent to modify.

The container does not mount the host filesystem beyond the selected folder or the Docker socket. Installing or running Docker is a separate user action and is not done by the NOVA website.

## Detected command environment

The companion reports the host OS, release, architecture, and the shell from which the companion was launched. It separately reports Docker's OS/architecture and the command environment used by Agent tools: the configured container image, `/bin/sh` (POSIX), `/workspace`, and Node 22. Commands run in the container, not in the detected host shell; the model receives both profiles so it can choose compatible syntax and avoid assuming host-only utilities are available.