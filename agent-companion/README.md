# NOVA Local Agent Companion

The companion lets NOVA in the browser edit files and run shell commands in a folder on your computer. The hosted NOVA server never receives local filesystem access.

## Requirements

- Node.js 22 or later
- Docker Desktop or Docker Engine, running
- The NOVA source checkout (until the companion is published as an installable package)

## Install and start

From a NOVA source checkout, install the companion command:

```sh
npm install --global ./agent-companion
```

Then start it:

```sh
nova-agent-companion
```

The first run creates `~/NOVA-Workspace` and prints a pairing token. Keep that terminal running. Open NOVA Settings, paste the token, test the connection, and choose the absolute folder path to share. The first command may download the configured Docker image.

For development from the NOVA checkout, `npm run agent:companion` starts the same companion without a global install.

Set another initial folder with:

```sh
npm run agent:companion -- --folder /absolute/path/to/project
```

The chosen folder persists in `~/.nova-agent/config.json`. NOVA Settings can change it while the companion is running. The pairing token is also stored there; protect this file and do not share the token.

## Isolation

The companion listens only on `127.0.0.1`. It requires a bearer token for status, folder changes, and tool execution. Shell commands run in a container with the chosen folder mounted at `/workspace`, resource limits, dropped Linux capabilities, and no-new-privileges. Commands can read and modify anything inside the selected folder, and the container has network access for package installation. Do not connect NOVA to a folder you do not trust the agent to modify.

The container does not mount the host filesystem beyond the selected folder or the Docker socket. Installing or running Docker is a separate user action and is not done by the NOVA website.

## Detected command environment

The companion reports the host OS, release, architecture, and the shell from which the companion was launched. It separately reports Docker's OS/architecture and the command environment used by Agent tools: the configured container image, `/bin/sh` (POSIX), `/workspace`, and Node 22. Commands run in the container, not in the detected host shell; the model receives both profiles so it can choose compatible syntax and avoid assuming host-only utilities are available.