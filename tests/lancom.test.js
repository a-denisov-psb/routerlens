'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { detect, decodeText, parseConfig, normalizeId } = require('../js/devices/lancom/parser.js');
const schema = require('../js/devices/lancom/schema.js');
const wago = require('../js/devices/wago-switch/parser.js');
const planet = require('../js/devices/planet-switch/parser.js');

const ref = (...p) => fs.readFileSync(path.join(__dirname, '..', 'reference', ...p), 'latin1');
const example = ref('lancom', 'example_config.lcf');
const insysExample = ref('insys', 'example_config.txt');

const mini = [
  "(Konfiguration von 'TEST' vom 01.02.2026)",
  '[LANCOM 1781EF+] v10.80.0100 / 01.01.2026 01.01.26',
  '[TYPE: LCF; VERSION: 1.00; HASHTYPE: none;]',
  '  {Setup}',
  '    1.2.1 = TEST',
  '    <1.2.7.30>',
  '      (1.2.7.30.1.1) = INTRANET',
  '      (1.2.7.30.1.2) = 192.168.1.1',
  '      (1.2.7.30.1.5) = 1536',
  '    1.2.9.3 == 0011223344',
  '    <1.2.2.5>',
  '      (1.2.2.5.1.1) = INTERNET',
  '      (1.2.2.5.1.3) == AABBCCDD',
  '    garbage line',
  '  {Secrets}',
  '    2.2 = 4000000000',
  '    2.4 = LANCOM 1781EF+',
  '    2.7 = $1$hash',
  '[END: LCF;]',
].join('\r\n');

test('detects LCF files and nothing else', () => {
  assert.equal(detect(example), true);
  assert.equal(detect(mini), true);
  assert.equal(detect(insysExample), false);
  assert.equal(detect('hello world'), false);
  // The other text parsers must not pick up an LCF file either.
  assert.equal(wago.detect(example), false);
  assert.equal(planet.detect(example), false);
});

test('decodes Windows-1252 and UTF-8 files', () => {
  const latin = Buffer.from('1.2.1 = M\xfcnster', 'latin1');
  const utf8 = Buffer.from('1.2.1 = Münster', 'utf8');
  assert.equal(decodeText(latin), '1.2.1 = Münster');
  assert.equal(decodeText(utf8), '1.2.1 = Münster');
});

test('normalizes menu IDs', () => {
  assert.equal(normalizeId('1.2.7.30'), '2.7.30');
});

test('parses header, scalars, tables and encrypted flags', () => {
  const c = parseConfig(mini);
  assert.equal(c.meta.name, 'TEST');
  assert.equal(c.meta.model, 'LANCOM 1781EF+');
  assert.equal(c.meta.firmware, '10.80.0100');
  assert.equal(c.get('2.1'), 'TEST');
  assert.equal(c.isEncrypted('2.9.3'), true);
  assert.equal(c.isEncrypted('2.1'), false);
  const nets = c.table('2.7.30');
  assert.equal(nets.length, 1);
  assert.equal(nets[0]['1'], 'INTRANET');
  assert.equal(nets[0]['5'], '1536');
  assert.equal(c.table('2.2.5')[0]._encrypted['3'], true);
  assert.deepEqual(c.table('9.9.9'), []);
  assert.equal(c.warnings.length, 1);
  assert.equal(c.warnings[0].message, 'Unrecognized line');
});

test('keeps device info from {Secrets} but drops credential hashes', () => {
  const c = parseConfig(mini);
  assert.equal(c.deviceInfo.get('2.2'), '4000000000');
  assert.equal(c.deviceInfo.has('2.7'), false);
  assert.equal(c.get('2.7'), undefined);
});

test('decodes interfaces, bits and inverted flags', () => {
  assert.equal(schema.ifaceName(256), 'LAN-1');
  assert.equal(schema.ifaceName(1536), 'BRG-1');
  assert.equal(schema.ifaceName(774), 'P2P-2-1');
  assert.equal(schema.ifaceName(65535), 'Any');
  assert.equal(schema.decode('2.19.36.2', '2', '196'), 'DH28, DH29, DH14');
  assert.equal(schema.decode('2.19.36.2', '4', '17'), 'AES-GCM-256, AES-CBC-256');
  assert.equal(schema.decode('2.8.2', '6', '0'), 'Yes (sticky)');
  assert.equal(schema.decode('2.8.2', '6', '1'), 'No');
  assert.equal(schema.maskToPrefix('255.255.255.0'), 24);
  assert.equal(schema.maskToPrefix('255.0.255.0'), null);
});

test('never exposes encrypted values', () => {
  const c = parseConfig(mini);
  const peer = c.table('2.2.5')[0];
  const item = schema.describe('2.2.5', peer).find((d) => d.col === '3');
  assert.equal(item.encrypted, true);
  assert.equal(item.raw, undefined);
  assert.doesNotMatch(String(item.value), /AABBCCDD/);
});

test('parses the reference configuration', () => {
  const c = parseConfig(example);
  assert.equal(c.warnings.length, 0);
  assert.equal(c.get('2.1'), 'EXAMPLE_SITE_01');
  assert.equal(c.meta.model, 'LANCOM 1783VAW (over ISDN)');
  assert.deepEqual(c.table('2.7.30').map((r) => r['1']), ['INTRANET', 'SERVICEZUGANG', 'DMZ']);
  assert.equal(c.table('2.19.36.1').length, 7);
  assert.equal(c.table('2.8.2').length, 9);
  assert.equal(c.table('2.8.10.2').length, 2);
  assert.deepEqual([...c.deviceInfo.keys()].sort(), ['2.2', '2.3', '2.4', '2.5']);
});

test('decodes columns added in LCOS 10.72', () => {
  assert.equal(schema.label('2.70.12.1', '6'), 'Active');
  assert.equal(schema.decode('2.70.12.1', '6', '0'), 'Yes');
  assert.equal(schema.label('2.2.19', '21'), 'S-VLAN ID');
  assert.equal(schema.decode('2.2.4', '6', '2'), 'AAL-5');
});
