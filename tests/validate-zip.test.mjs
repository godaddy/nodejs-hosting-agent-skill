import { mkdtempSync, writeFileSync } from 'fs';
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
function zipBytes(entries) {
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
  return Buffer.concat([...locals, dir, end]);
}

function writeZip(entries) {
  const path = join(mkdtempSync(join(tmpdir(), 'validate-zip-')), 'upload.zip');
  writeFileSync(path, zipBytes(entries));
  return path;
}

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
