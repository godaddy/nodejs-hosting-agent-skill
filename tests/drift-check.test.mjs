import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const REQUIRED_IN_AGENTS = [
  'process.env.PORT',
  'scripts',
  'start',
  'scripts.build',
  '"main"',
  'devDependencies',
  'node_modules',
  'mysql2',
  'DB_HOST',
  'rejectUnauthorized',
  '127.0.0.1:2525',
  '100 MB',
  'Node.js Hosting',
  'pnpm',
  'yarn',
];

const REQUIRED_IN_CONTRACT = [
  'contractVersion: 3',
  'process.env.PORT',
  'scripts.start',
  'scripts.build',
  'main',
  'mysql2',
  'DB_HOST',
  '127.0.0.1:2525',
  'pnpm',
  'yarn',
];

test('AGENTS.md contains required contract phrases', () => {
  const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  for (const phrase of REQUIRED_IN_AGENTS) {
    assert.ok(agents.includes(phrase), `AGENTS.md missing: ${phrase}`);
  }
});

test('contract.md contains required rules', () => {
  const contract = readFileSync(
    join(root, 'skills/godaddy-nodejs-hosting/contract.md'),
    'utf8',
  );
  for (const phrase of REQUIRED_IN_CONTRACT) {
    assert.ok(contract.includes(phrase), `contract.md missing: ${phrase}`);
  }
});

test('AGENTS.md and contract.md both reference PORT binding', () => {
  const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  const contract = readFileSync(
    join(root, 'skills/godaddy-nodejs-hosting/contract.md'),
    'utf8',
  );
  assert.ok(agents.includes('process.env.PORT'));
  assert.ok(contract.includes('process.env.PORT'));
});

test('MySQL guidance connects over TLS and never advises removing sslaccept', () => {
  const files = [
    'AGENTS.md',
    'skills/godaddy-nodejs-hosting/SKILL.md',
    'skills/godaddy-nodejs-hosting/examples.md',
    'skills/godaddy-nodejs-hosting/troubleshooting.md',
  ];
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    // Removing the only TLS option in a Prisma URL silently turns TLS off.
    assert.doesNotMatch(text, /(?<!not )remove[^.\n]*sslaccept/i, `${file} advises removing sslaccept`);
  }
  const examples = readFileSync(join(root, 'skills/godaddy-nodejs-hosting/examples.md'), 'utf8');
  const recipeStart = examples.indexOf('## managed-mysql');
  assert.ok(recipeStart >= 0, 'examples.md has no managed-mysql section');
  const dbSnippet = examples.slice(recipeStart).match(/\*\*db\.js[\s\S]*?```javascript\n([\s\S]*?)```/);
  assert.ok(dbSnippet, 'managed-mysql recipe has no db.js snippet');
  assert.ok(dbSnippet[1].includes('ssl: { rejectUnauthorized: true }'), 'db.js snippet has no ssl option');
});

test('Prisma P1011 guidance warns about losing TLS and escalates to support', () => {
  for (const file of ['AGENTS.md', 'skills/godaddy-nodejs-hosting/SKILL.md', 'skills/godaddy-nodejs-hosting/troubleshooting.md']) {
    const text = readFileSync(join(root, file), 'utf8');
    assert.ok(text.includes('sslaccept'), `${file} has no Prisma sslaccept guidance`);
  }
  for (const file of ['AGENTS.md', 'skills/godaddy-nodejs-hosting/troubleshooting.md']) {
    const text = readFileSync(join(root, file), 'utf8');
    assert.ok(text.includes('P1011'), `${file} has no P1011 entry`);
    assert.ok(text.includes('connects without TLS'), `${file} does not say Prisma then connects without TLS`);
    assert.match(text, /contact support/i, `${file} does not escalate to support`);
  }
});
