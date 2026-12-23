# AGENTS.md — Node.js Hosting

This project is built to deploy on Node.js Hosting, a managed Node.js hosting platform. Use this file as context when helping build, debug, or prepare this app for deployment.

## Platform Overview

Node.js Hosting is a managed Node.js PaaS that supports Node.js applications and static sites. Customers deploy by **uploading a zip** or **connecting a Git repository** in the GoDaddy interface — no Docker, no CI/CD pipelines, no infrastructure config needed. The platform handles SSL, CDN, and server-side compute automatically.

A local `.git` folder does **not** by itself mean the customer uses Git deploy (zip exports often include `.git`). To avoid confusing the customer, we shouldn't make any references to uploading a zip or pushing to a remote Git in messages to the customer unless the customer explicitly asks about that.

## Deployment Flow

1. Customer provides the app via **zip upload** or **Git sync** in the Node.js Hosting UI
2. The platform installs dependencies and builds the app
3. The app is deployed to a private preview environment (requires GoDaddy auth to view)
4. Once ready, the customer can publish the app and connect a custom domain

**Zip upload:** zip the project root, exclude irrelevant files (`node_modules`, build caches, and `.git`), and include a lockfile when possible.

**Git sync:** connect the remote repository, commit the lockfile, do not commit `node_modules` or `.env`.

When guiding a customer to publish changes, describe **both** Git sync and zip upload unless they’ve confirmed which they use.

## Requirements

Audit the project against each item below. Apply the **minimum** changes needed; do not remove existing functionality.

### 1. package.json

The project root must contain a valid `package.json` with at least:

- `"name"` — application name
- `"version"` — semver (e.g. `"1.0.0"`)
- `"main"` — entry-point file (e.g. `"server.js"` or `"index.js"`); the file must exist

```json
{
  "name": "my-app",
  "version": "1.0.0",
  "main": "server.js",
  "scripts": {
    "build": "echo build",
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.18.0"
  }
}
```

Use a real compile command in `"build"` when the stack requires it (Next.js, Vite, TypeScript, etc.). Use `"echo build"` only when nothing needs compiling.

The platform runs **install → `run build` → `run start`** using the package manager for your project (see [Package managers](#package-managers)).

### Package managers

Node.js Hosting supports **npm**, **pnpm**, and **yarn**. The platform picks the tool from your lockfile or `packageManager` field in `package.json`:

| Lockfile / signal | Package manager |
|-------------------|-----------------|
| `pnpm-lock.yaml` | pnpm |
| `yarn.lock` | yarn |
| `package-lock.json` (or no lockfile) | npm |
| `"packageManager": "pnpm@9.0.0"` (etc.) | As specified (Corepack) |

**Include the lockfile in your upload** so installs are reproducible. Locally, use whichever tool you prefer — the `scripts` in `package.json` are the same:

```bash
# npm
npm install && npm run build && npm start

# pnpm
pnpm install && pnpm run build && pnpm start

# yarn (Berry: yarn install / yarn build / yarn start)
yarn install && yarn build && yarn start
```

On the platform, this is equivalent to: **install → run `build` → run `start`**.

**Registry:** Include a project-root `.npmrc` with `registry=https://registry.npmjs.org/` so the platform install does not inherit a private registry. If your lockfile contains non-public registry URLs, delete it and reinstall locally after adding `.npmrc`.

### 2. Build and start scripts

Both scripts are required:

- `"build"` — compiles or bundles the app (or `"echo build"` if there is no compile step)
- `"start"` — starts the production server (e.g. `"node server.js"`, `"next start"`)

The file referenced by `start` (when using `node <file>`) must exist. Framework commands (`next start`, `nuxt start`, etc.) are allowed when documented in [Framework Setup Examples](#framework-setup-examples).

### 3. Port binding

The app must listen on the port from the `PORT` environment variable, not a hardcoded port.

```javascript
const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
```

### 4. Dependencies

All **runtime** dependencies must be in `"dependencies"`. Do **not** upload `node_modules` — the platform runs install automatically. Production installs omit `devDependencies`.

### 5. Environment variables

Read secrets, API keys, and external URLs from `process.env.VARIABLE_NAME`. Do not hard-code sensitive values. Configure values in the Node.js Hosting UI after upload. Never include `.env` in the upload.

### 6. Vite apps (if applicable)

The platform updates allowed-hosts for Vite automatically. Ensure dev and preview servers still respect `process.env.PORT`.

### 7. File-size limit

Keep the upload zip under **100 MB**. Exclude `node_modules`, build caches (`.next`, `dist`, etc.), and other large generated folders.

### Static Sites

For static sites with no server-side logic, include a simple server that serves the static files:

```javascript
const express = require('express');
const path = require('path');
const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port);
```

## Supported Frameworks

Node.js Hosting supports any Node.js application or framework that can run via the `start` script in `package.json` (with npm, pnpm, or yarn). This includes but is not limited to:

- Express.js
- Next.js
- Fastify
- Nuxt.js
- Remix
- Nest.js
- Hono
- Koa
- Static sites served via a Node.js server

If your framework produces a production build and can start via a `"start"` script, it will work on Node.js Hosting.

## Single Application Per Upload

Node.js Hosting expects a single application per upload. Monorepos and multi-app setups are not supported unless a single `start` script at the root boots everything the app needs.

If your project is a monorepo, extract the specific app you want to deploy into its own folder with its own `package.json` and upload that folder instead.

For example, if your repo has a structure like `packages/api` and `packages/web`, upload just `packages/web` as a standalone project with its own complete `package.json` and `start` script.

## Project Structure

The platform is flexible with structure. As long as the root contains a valid `package.json` with a `start` script, the app will deploy. A typical structure looks like:

```
my-app/
├── package.json        # name, version, main, build, start
├── server.js           # Entry point (matches "main" / start script)
├── public/             # Static assets (if applicable)
│   ├── index.html
│   ├── styles.css
│   └── script.js
├── routes/             # API routes (if applicable)
├── views/              # Templates (if applicable)
├── .env.example        # Document required env vars (do not upload .env)
└── CLAUDE.md           # This file
```

### 8. Network connectivity

Only outbound **HTTP (80)** and **HTTPS (443)** are allowed from the container, plus **GoDaddy managed MySQL**. Do not rely on arbitrary outbound ports or external databases on non-standard ports (e.g. remote PostgreSQL on 5432) — those connections are blocked. Use HTTPS APIs or the platform database.

### 9. Database (if the app uses one)

The platform provides managed **MySQL**. Credentials are injected as environment variables:

- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`

Read these from `process.env`. Use the **`mysql2`** package and **parameterized queries** — never interpolate user input into SQL strings.

#### Connecting over TLS

TLS to the database is optional: the app turns it on in its database client. Connect with `ssl: { rejectUnauthorized: true }`. This checks the certificate chain against Node's built-in CA store, so no CA file is needed. Without an `ssl` option the connection is unencrypted and not reliable: it can fail to sign in with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`.

- Do not turn on hostname checks (`verifyIdentity`). `DB_HOST` is an IP address and the platform offers no database hostname, so they fail (for example with `HANDSHAKE_SSL_ERROR`). Do not add a `ca` file.
- If a certificate-chain error remains after that, fall back to `ssl: { rejectUnauthorized: false }`. It encrypts the connection but skips the certificate check.
- Do not set `allowPublicKeyRetrieval: true`.
- Use `mysql2`, not the legacy `mysql` package. `mysql` fails with `ER_NOT_SUPPORTED_AUTH_MODE`, and so do ORMs that wrap it (older Sequelize or TypeORM setups).
- Prisma `P1011` ("IP address mismatch"): Prisma checks the database hostname, and the platform offers none. With Prisma's native MySQL connector, do not remove `sslaccept` from the URL if it is the only TLS option there (the others are `sslcert`, `sslidentity` and `sslpassword`): Prisma then connects without TLS. With a Prisma driver adapter, TLS comes from the underlying driver's own `ssl` option, not from these URL parameters. No supported Prisma TLS setting has been verified, so do not invent one. Tell the user to contact support.

External databases on arbitrary hosts/ports are not reachable unless exposed over HTTPS (e.g. some serverless providers). Otherwise migrate to platform MySQL or an HTTPS-accessible service.

#### One database across preview and publish

The **preview** and **publish** environments run against the same database, and the platform sets the `DB_*` values identically in both, so preview cannot be pointed at a separate database.

- **Writes from preview are writes to the published app's data.** A test submission in preview inserts a real row.
- **Do not insert sample or admin rows at startup.** On a shared database that silently writes into live data on every restart.
- **Changes to the shared database affect both environments immediately, wherever they are made.** Add columns nullable or with a default, and save renames and drops for the publish that ships the code expecting them.

The platform runs install, build, then start and nothing else, so **startup is the only hook your code gets**. Any schema tooling works there, with two things to get right:

- **Re-runnability.** `CREATE TABLE IF NOT EXISTS` is idempotent, so it survives restarts and two instances booting at once. A column addition is not: MySQL has no `IF NOT EXISTS` inside `ALTER TABLE`, so a bare `ADD COLUMN` fails on the next boot. Use a migration library like Knex, whose ledger table plus a lock (MySQL `GET_LOCK`) covers both, or check `information_schema.COLUMNS` first.
- **Fail loudly.** If a schema step fails, log it and exit rather than serve against a half-applied schema. A failed preview start leaves the published app running. A failed publish start takes the site down until the previous version is restored; on first publish, the placeholder page appears. Restoring the previous version does not roll back schema changes.

**Local development:** you can run MySQL locally and point the `DB_*` variables at it, which keeps test data out of the shared database. The TLS settings above are for the managed database. A MySQL you run yourself often uses a self-signed certificate, which fails `rejectUnauthorized: true`. When you point `DB_*` at your own MySQL, leave `ssl` out or trust that certificate.

### 10. Email (if the app sends mail)

Node.js Hosting exposes a transactional email gateway at **`http://127.0.0.1:2525/api/email/send`** inside the container. `POST` JSON to it; the gateway handles SMTP, sender identity, and delivery. Do **not** import `nodemailer` and do **not** connect to external SMTP relays — outbound SMTP is not routable from the container.

Copy the `sendEmail()` helper from the skill's email recipe (`skills/godaddy-nodejs-hosting/email.md`) into `src/server/email.ts` and call it from your route handlers. Omit `from` by default (the gateway picks the canonical sender). Store fixed recipient addresses (e.g. contact-form admin) in Node.js Hosting environment variables — do not hardcode. Do not surface raw gateway errors to end-users.

## Environment Variables

- `PORT` is provided automatically. Always use `process.env.PORT`.
- Set other variables through the Node.js Hosting UI after upload.
- Never upload `.env` files.

## What the Platform Handles

You do not need to configure or worry about:

- SSL/TLS certificates — provisioned automatically
- CDN — included out of the box
- Process management — the platform manages restarts and uptime
- Server infrastructure — fully managed compute

## Deploying from AI Coding Tools

Many customers build their apps using AI-powered tools like Replit, Lovable, Bolt, Cursor, or Claude. These apps can be deployed on Node.js Hosting, but often need small adjustments before they're ready.

### How to get your code onto Node.js Hosting

1. Export or download your project as a zip from the AI tool
2. Unzip the folder locally
3. Check and fix the common issues below
4. Upload the folder through the Node.js Hosting UI

### Common issues and fixes

**Missing or incomplete `package.json`**
Some AI tools don't generate a complete `package.json`. Make sure yours exists in the root and includes a `"start"` script. If it's missing, create one:

```json
{
  "name": "my-app",
  "version": "1.0.0",
  "main": "server.js",
  "scripts": {
    "build": "echo build",
    "start": "node server.js"
  },
  "dependencies": {}
}
```

Then run `npm install`, `pnpm install`, or `yarn install` locally to generate the correct dependencies and lockfile.

**Hardcoded ports**
AI tools often hardcode a port like `3000` or `8080`. Replace any hardcoded port with `process.env.PORT`:

```javascript
// Before (common in AI-generated code)
app.listen(3000);

// After (ready for Node.js Hosting)
app.listen(process.env.PORT || 3000);
```

**Dependencies in the wrong place**
AI tools sometimes put production dependencies under `"devDependencies"`. Move anything the app needs at runtime into `"dependencies"`.

**Missing entry point**
Make sure the file referenced in your `"start"` script actually exists. AI tools sometimes generate a `main.js` but the start script points to `index.js`, or vice versa.

**Replit-specific files**
Replit projects often include `.replit` and `replit.nix` config files. These are not needed and can be removed before upload. Focus on having a clean `package.json` with the correct `"start"` script.

**Lovable / Bolt exports**
These tools often export frontend-only apps with no server. If your export doesn't include a server file, add a simple one to serve your static files:

```javascript
const express = require('express');
const path = require('path');
const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'dist')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(port);
```

Make sure to add `express` to your dependencies, for example:

```bash
npm install express --save
# or: pnpm add express
# or: yarn add express
```

### Quick validation

Before uploading, run this locally with **your** package manager to confirm everything works:

```bash
# npm
npm install && npm run build && npm start

# pnpm
pnpm install && pnpm run build && pnpm start

# yarn
yarn install && yarn build && yarn start
```

If install, build, and start succeed locally, the app is ready for Node.js Hosting.

## Framework Setup Examples

### Express.js
Ensure `express` is in `dependencies`, set `"main"` to your server file, `"build": "echo build"` (or `tsc` if TypeScript), and `"start": "node server.js"`.

### Next.js

**Standard Next.js** (SSR, API routes, server features): use `next build` as the `build` script and `next start` as the `start` script:

```json
{
  "scripts": {
    "build": "next build",
    "start": "next start"
  }
}
```

Next.js apps work out of the box with server-side rendering, API routes, and static generation.

**Static export** (`output: 'export'` in `next.config.*`): keep `next build`, but replace `next start` with a small Express server that serves the static export directory. Default is `out/`; if `distDir` is set in `next.config.*`, serve that folder instead. Node.js Hosting requires a Node `start` process; export mode produces static files only — there is no Next.js server to run.

```json
{
  "scripts": {
    "build": "next build",
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.18.0"
  }
}
```

```javascript
const express = require('express');
const path = require('path');
const app = express();
const port = process.env.PORT || 3000;

// Match distDir in next.config (default 'out')
app.use(express.static(path.join(__dirname, 'out')));
app.listen(port);
```

### Nuxt.js
Similar to Next.js — build then start:

```json
{
  "scripts": {
    "build": "nuxt build",
    "start": "node .output/server/index.mjs"
  }
}
```

### Remix
```json
{
  "scripts": {
    "build": "remix build",
    "start": "remix-serve build"
  }
}
```

### Fastify
Same pattern as Express — bind to `process.env.PORT` and use `0.0.0.0` as the host:

```javascript
fastify.listen({ port: process.env.PORT || 3000, host: '0.0.0.0' });
```

### Nest.js
```json
{
  "scripts": {
    "build": "nest build",
    "start": "node dist/main"
  }
}
```

## Pre-Upload Checklist

Before uploading to Node.js Hosting, verify:

- [ ] Root `package.json` with `name`, `version`, and `main` (file exists)
- [ ] `scripts.build` and `scripts.start` defined
- [ ] Runtime deps in `"dependencies"`; **no** `node_modules` in the zip
- [ ] App listens on `process.env.PORT`; no hardcoded listen ports
- [ ] Secrets via `process.env`; no `.env` in upload
- [ ] Zip under 100 MB (exclude caches and `node_modules`)
- [ ] Runs locally: install → build → start (npm, pnpm, or yarn)
- [ ] Lockfile in upload when possible
- [ ] `.npmrc` at project root with `registry=https://registry.npmjs.org/`. Lockfile `resolved` URLs must be public npm
- [ ] Outbound traffic uses HTTP/HTTPS only; DB uses platform MySQL env vars + `mysql2` if applicable

## Troubleshooting

### App won't start
- Check that `"start"` script exists in `package.json`
- Make sure the entry point file referenced in `"start"` actually exists
- Verify all dependencies are listed under `"dependencies"`

### Port errors
- Never hardcode a port number — always use `process.env.PORT`
- For frameworks that need a host, bind to `0.0.0.0` not `localhost`

### Missing modules
- Ensure all required packages are in `"dependencies"`, not `"devDependencies"`
- Production installs omit `devDependencies` (npm, pnpm, and yarn all respect this for deploy)

### Build failures
- If the app needs a build step (TypeScript, Next.js, etc.), add a `"build"` script
- Check that build output paths match what the `"start"` script expects

### GoDaddy CLI

GoDaddy ships a CLI (`gddy`) that drives Node.js Hosting from the terminal: uploading a new version, deploying to **preview** or **publish**, managing secrets, and reading platform logs. Logs are the fastest way to see why a deploy failed, covering install and build output for the deploy itself and the app's own stdout and stderr for a crash after the app starts.

- [Setup and authentication](https://developer.godaddy.com/llms.mdx/api-users/cli/set-up)
- [Hosting commands](https://developer.godaddy.com/llms.mdx/api-users/cli/reference)
- [godaddy/cli on GitHub](https://github.com/godaddy/cli): the source of truth for what the CLI can currently do

## Getting Help

If you run into issues deploying, reach out through the Node.js Hosting interface or contact GoDaddy support.
