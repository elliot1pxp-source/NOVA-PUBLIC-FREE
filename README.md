# NOVA

NOVA is a self-hostable AI chat app built with Next.js. This guide covers running it locally on Ubuntu or Arch Linux.

## Requirements

- Node.js 22.x
- npm (included with Node.js)
- Git
- OpenSSL, used below to generate local secrets

## Install Node.js

### Ubuntu

Install system tools, then install Node.js 22 with [nvm](https://github.com/nvm-sh/nvm):

```bash
sudo apt update
sudo apt install -y ca-certificates curl git openssl
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash
```

Open a new terminal, then run:

```bash
nvm install 22
nvm use 22
node --version
npm --version
```

The Node version should start with `v22.`.

### Arch Linux

Install Git, Node.js 22 LTS, npm, and OpenSSL:

```bash
sudo pacman -Syu --needed git nodejs-lts-jod npm openssl
node --version
npm --version
```

The Node version should start with `v22.`. The ArchWiki lists `nodejs-lts-jod` as the Node.js 22 LTS package: [Node.js on Arch Linux](https://wiki.archlinux.org/title/Node.js).

## Clone and install

```bash
git clone https://github.com/elliot1pxp-source/NOVA-PUBLIC-FREE.git
cd NOVA-PUBLIC-FREE
npm ci
```

`npm ci` installs the versions recorded in `package-lock.json`.

## Configure a local install

Create `.env.local` in the repository root. This enables local file storage, developer mode, and the admin console. The secrets are generated locally and `.env.local` is ignored by Git.

Run this once for a new checkout:

```bash
umask 077
cat > .env.local <<EOF
LOCAL=true
DEVELOPER_MODE=true
ADMIN_KEY=$(openssl rand -hex 32)
FREE_TIER_SIGNING_SECRET=$(openssl rand -hex 32)
NOVA_ENCRYPTION_KEY=$(openssl rand -hex 32)
EOF
```

Keep these values private. Keep `NOVA_ENCRYPTION_KEY` unchanged after saving provider settings; NOVA uses it to encrypt local settings. Local data is stored under `~/.nova-data/`, so no Redis service is needed for a personal install.

To configure provider credentials through environment variables instead of the admin console, add your own provider endpoints and API keys to `.env.local`:

```dotenv
MAIN_BASED_URL=https://api.kilo.ai/api/gateway
MAIN_BASED_URL_KEY=your-primary-provider-api-key
FALLBACK_BASED_URL=https://api.kilo.ai/api/gateway
FALLBACK_API_KEY=your-fallback-provider-api-key
```

Replace the example endpoints and key placeholders with values from your provider. For remote/shared storage, set `LOCAL=false` and add your own Upstash Redis credentials:

```dotenv
UPSTASH_REDIS_REST_URL=https://your-database.upstash.io
UPSTASH_REDIS_REST_TOKEN=your-upstash-rest-token
```

Upstash credentials are not needed while `LOCAL=true`; local data is saved on disk.

## Start NOVA

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Stop the server with `Ctrl+C`.

To configure an AI provider, open the admin console at `http://localhost:3000/gihreheiedjvdkvhdkjpp1/login`, sign in with the `ADMIN_KEY` from `.env.local`, and enter your provider endpoint and API key. Provider credentials are stored encrypted in local storage.

## Production build

```bash
npm run build
npm start
```

The server listens on port `3000` by default. Set `PORT` to use a different port, for example `PORT=4000 npm start`.

## Optional: Local Agent Companion

The companion lets NOVA work with a selected local folder. It is optional and requires Docker Engine to be installed and running.

```bash
npm run agent:companion
```

See [agent-companion/README.md](agent-companion/README.md) for companion details.
