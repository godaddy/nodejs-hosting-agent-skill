import { cpSync, mkdtempSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { tmpdir } from 'os';
import { join } from 'path';
import { deflateRawSync } from 'zlib';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listZipEntries,
  runValidation,
} from '../skills/godaddy-nodejs-hosting/scripts/validate-paas.mjs';

// Minimal zip writer: deflated entries, a DOS "made by" host like PowerShell 5.1's Compress-Archive.
function zipBytes(entries, comment = Buffer.alloc(0)) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, body] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = deflateRawSync(Buffer.from(body));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...locals, dir, end, comment]);
}

function writeZip(entries) {
  const path = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'upload.zip');
  writeFileSync(path, zipBytes(entries));
  return path;
}

const VALIDATOR = fileURLToPath(
  new URL('../skills/godaddy-nodejs-hosting/scripts/validate-paas.mjs', import.meta.url),
);

const PKG = '{"name":"app","version":"1.0.0","main":"server.js","scripts":{"start":"node server.js"}}';

test('listZipEntries returns entry names in order', () => {
  const names = listZipEntries(zipBytes([['package.json', PKG], ['public/index.html', 'hi']]));
  assert.deepEqual(names, ['package.json', 'public/index.html']);
});

test('zip with forward-slash paths passes', () => {
  const { exitCode, errors } = runValidation([
    writeZip([['package.json', PKG], ['public/', ''], ['public/index.html', 'hi']]),
  ]);
  assert.deepEqual(errors, []);
  assert.equal(exitCode, 0);
});

test('zip with backslash paths fails with E012 and counts every entry', () => {
  const { exitCode, errors } = runValidation([
    writeZip([
      ['package.json', PKG],
      ['public\\', ''],
      ['public\\index.html', 'hi'],
      ['public\\assets\\css\\store.css', 'h1{}'],
    ]),
  ]);
  assert.equal(exitCode, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].id, 'E012');
  assert.match(errors[0].message, /^3 zip entries use backslash/);
  assert.match(errors[0].message, /public\\/);
});

test('one backslash entry is reported in the singular', () => {
  const { errors } = runValidation([writeZip([['package.json', PKG], ['src\\app.js', '']])]);
  assert.match(errors[0].message, /^1 zip entry uses backslash/);
});

test('a file that is not a zip fails with E011', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'upload.zip');
  writeFileSync(path, 'not a zip');
  const { exitCode, errors } = runValidation([path]);
  assert.equal(exitCode, 1);
  assert.equal(errors[0].id, 'E011');
});

test('a zip whose directory offset is wrong fails with E011', () => {
  const bytes = zipBytes([['package.json', PKG]]);
  bytes.writeUInt32LE(1, bytes.length - 6);
  const path = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'upload.zip');
  writeFileSync(path, bytes);
  const { errors } = runValidation([path]);
  assert.equal(errors[0].id, 'E011');
});

test('a ZIP64 archive fails with E011 rather than miscounting', () => {
  const bytes = zipBytes([['package.json', PKG]]);
  bytes.writeUInt16LE(0xffff, bytes.length - 12);
  const path = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'upload.zip');
  writeFileSync(path, bytes);
  const { errors } = runValidation([path]);
  assert.equal(errors[0].id, 'E011');
  assert.match(errors[0].message, /ZIP64/);
});

test('a missing zip path fails with E011', () => {
  const { exitCode, errors } = runValidation([join(tmpdir(), 'does-not-exist-validate.zip')]);
  assert.equal(exitCode, 1);
  assert.equal(errors[0].id, 'E011');
});

test('a zip whose comment contains the footer signature still passes', () => {
  // A decoy footer in the comment that would point at garbage if it were trusted.
  const decoy = Buffer.alloc(22);
  decoy.writeUInt32LE(0x06054b50, 0);
  decoy.writeUInt16LE(1, 8);
  decoy.writeUInt16LE(1, 10);
  decoy.writeUInt32LE(46, 12);
  decoy.writeUInt32LE(0, 16);
  const comment = Buffer.concat([Buffer.from('built by tool '), decoy, Buffer.from(' end')]);
  const path = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'upload.zip');
  writeFileSync(path, zipBytes([['package.json', PKG], ['public/index.html', 'hi']], comment));
  const { exitCode, errors } = runValidation([path]);
  assert.deepEqual(errors, []);
  assert.equal(exitCode, 0);
});

test('a project directory named app.zip is validated as a project', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'app.zip');
  cpSync(fileURLToPath(new URL('fixtures/express/', import.meta.url)), dir, { recursive: true });
  for (const input of [dir, pathToFileURL(dir).href]) {
    assert.deepEqual(runValidation([input]).errors, [], input);
    const cli = spawnSync(process.execPath, [VALIDATOR, input], { encoding: 'utf8' });
    assert.ok(cli.status === 0 || cli.status === 2, `${input} exit ${cli.status}: ${cli.stderr}`);
    assert.doesNotMatch(cli.stderr, /E011/);
  }
});
