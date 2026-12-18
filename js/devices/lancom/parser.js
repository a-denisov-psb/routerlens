/*
 * Parser for LANCOM LCOS configuration files (.lcf, as saved by LANconfig / WEBconfig).
 *
 * An LCF file addresses every setting by its numeric menu ID (the "SNMP ID" of the LCOS menu
 * reference), not by name:
 *
 *   (Konfiguration von 'NAME' vom 15.12.2026)          header: device name and export date
 *   [LANCOM 1783VAW (over ISDN)] v10.50.1482 / ...     header: model and firmware
 *   [TYPE: LCF; VERSION: 1.00; ...]
 *     {VPN}                                            section label (cosmetic)
 *     1.2.19.8 = 1                                     scalar value
 *     <1.2.7.30>                                       table header
 *       (1.2.7.30.1.2) = 192.168.1.1                   table cell: <table>.<row>.<column>
 *       (1.2.2.5.2.3) == 72574353                      "==": value stored encrypted/obfuscated
 *   {Secrets}
 *     2.2 = 4005...                                    device data (serial number, MAC, hashes)
 *   [END: LCF;]
 *
 * The leading "1." of every ID is dropped, so IDs match the menu reference ("2.7.30" =
 * Setup > TCP-IP > Network list). Values stay raw (enum codes are numbers); ./schema.js turns
 * them into labels. Pure module: browser global RouterLens.lancom + module.exports for tests.
 */
(function (root) {
  'use strict';

  const TABLE_RE = /^<(\d+(?:\.\d+)*)>$/;
  const CELL_RE = /^\((\d+(?:\.\d+)*)\) (==?)(?: (.*))?$/;
  const SCALAR_RE = /^(\d+(?:\.\d+)*) (==?)(?: (.*))?$/;
  const SECTION_RE = /^\{(.*)\}$/;

  // {Secrets} entries that are plain device data: 2.2 serial number, 2.3 MAC address,
  // 2.4 model, 2.5 firmware. Everything else there (password hashes, keys) is dropped.
  const DEVICE_INFO_IDS = ['2.2', '2.3', '2.4', '2.5'];

  /** True when the text looks like an LCF export (header or end marker present). */
  function detect(text) {
    if (typeof text !== 'string') return false;
    const head = text.slice(0, 4096);
    return /^\[TYPE:\s*LCF\b/m.test(head) || /^\[END:\s*LCF;?\]/m.test(text.slice(-256));
  }

  /** "1.2.7.30" -> "2.7.30" (menu reference numbering). */
  /**
   * LCF files are usually saved in Windows-1252 (umlauts in comments), newer ones may be UTF-8.
   * Decodes the raw file bytes: UTF-8 when valid, Windows-1252 otherwise.
   */
  function decodeText(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (err) {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }

  function normalizeId(id) {
    return id.indexOf('1.') === 0 ? id.slice(2) : id;
  }

  function parseHeader(lines, meta) {
    lines.forEach(function (line) {
      let m = /^\((?:Konfiguration von|Configuration of|Configuration from)?\s*'(.*)'\s*(?:vom|from|of)?\s*([\d./-]+)?\)$/i.exec(line);
      if (m) {
        meta.name = m[1];
        if (m[2]) meta.date = m[2];
        return;
      }
      m = /^\[(.+?)\]\s*v?(\d[\w.]*)\s*\/\s*([\d.]+)/.exec(line);
      if (m && line.indexOf('[TYPE:') !== 0 && line.indexOf('[END:') !== 0) {
        meta.model = m[1];
        meta.firmware = m[2];
        meta.firmwareDate = m[3];
        return;
      }
      m = /^\[TYPE:\s*(.*)\]$/.exec(line);
      if (m) {
        m[1].split(';').forEach(function (part) {
          const kv = /^\s*([A-Z]+):\s*(.*?)\s*$/.exec(part);
          if (kv && kv[1] === 'VERSION') meta.lcfVersion = kv[2];
        });
      }
    });
  }

  /**
   * @param {string} text LCF file content
   * @returns {{
   *   meta: {name?: string, date?: string, model?: string, firmware?: string, firmwareDate?: string, lcfVersion?: string},
   *   scalars: Map<string, string>, tables: Map<string, Array<object>>, encrypted: Set<string>,
   *   deviceInfo: Map<string, string>, warnings: Array<{line: number, message: string, text: string}>,
   *   get: function(string): (string|undefined), table: function(string): Array<object>,
   *   isEncrypted: function(string): boolean
   * }}
   */
  function parseConfig(text) {
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
    const meta = {};
    const scalars = new Map();
    const tables = new Map();
    const encrypted = new Set();
    const deviceInfo = new Map();
    const warnings = [];

    const header = [];
    let bodyStarted = false;
    let section = null;
    let table = null; // { id, rows: Map<rowIndex, row> } of the last <table> header
    const rowMaps = new Map(); // table id -> Map(row index -> row object)

    function rowOf(tableId, index) {
      let rows = rowMaps.get(tableId);
      if (!rows) {
        rows = new Map();
        rowMaps.set(tableId, rows);
        tables.set(tableId, []);
      }
      let row = rows.get(index);
      if (!row) {
        row = { _index: index };
        Object.defineProperty(row, '_encrypted', { value: {}, enumerable: false });
        rows.set(index, row);
        tables.get(tableId).push(row);
      }
      return row;
    }

    lines.forEach(function (raw, i) {
      const lineNo = i + 1;
      const line = raw.replace(/\s+$/, '');
      const trimmed = line.trim();
      if (!trimmed) return;

      if (!bodyStarted && /^[([]/.test(line) && !/^\s/.test(raw)) {
        if (/^\[END:/.test(trimmed)) return;
        header.push(trimmed);
        return;
      }
      if (/^\[END:/.test(trimmed)) return;
      bodyStarted = true;

      let m = SECTION_RE.exec(trimmed);
      if (m) {
        section = m[1];
        table = null;
        return;
      }

      m = TABLE_RE.exec(trimmed);
      if (m) {
        table = normalizeId(m[1]);
        return;
      }

      m = CELL_RE.exec(trimmed);
      if (m) {
        if (!table) {
          warnings.push({ line: lineNo, message: 'Table cell outside of a table', text: trimmed });
          return;
        }
        const id = normalizeId(m[1]);
        if (id.indexOf(table + '.') !== 0) {
          warnings.push({ line: lineNo, message: 'Cell does not belong to table ' + table, text: trimmed });
          return;
        }
        const rest = id.slice(table.length + 1).split('.');
        if (rest.length < 2) {
          warnings.push({ line: lineNo, message: 'Cell without column', text: trimmed });
          return;
        }
        const row = rowOf(table, Number(rest[0]));
        const col = rest.slice(1).join('.');
        row[col] = m[3] === undefined ? '' : m[3];
        if (m[2] === '==') row._encrypted[col] = true;
        return;
      }

      m = SCALAR_RE.exec(trimmed);
      if (m) {
        table = null;
        const value = m[3] === undefined ? '' : m[3];
        if (section === 'Secrets') {
          // Not settings: device data and credential hashes. Only the device data is kept.
          if (DEVICE_INFO_IDS.indexOf(m[1]) !== -1) deviceInfo.set(m[1], value);
          return;
        }
        const id = normalizeId(m[1]);
        scalars.set(id, value);
        if (m[2] === '==') encrypted.add(id);
        return;
      }

      warnings.push({ line: lineNo, message: 'Unrecognized line', text: trimmed });
    });

    parseHeader(header, meta);
    if (!meta.model && deviceInfo.get('2.4')) meta.model = deviceInfo.get('2.4');
    if (deviceInfo.get('2.5')) meta.firmwareFull = deviceInfo.get('2.5');

    return {
      meta: meta,
      scalars: scalars,
      tables: tables,
      encrypted: encrypted,
      deviceInfo: deviceInfo,
      warnings: warnings,
      /** Scalar value by menu ID ("2.1"), undefined when not in the file. */
      get: function (id) { return scalars.get(id); },
      /** Rows of a table by menu ID ("2.7.30"); columns are keyed by their number ("1", "2", …). */
      table: function (id) { return tables.get(id) || []; },
      /** True when the scalar was stored encrypted ("=="). */
      isEncrypted: function (id) { return encrypted.has(id); },
    };
  }

  const api = { detect: detect, decodeText: decodeText, parseConfig: parseConfig, normalizeId: normalizeId };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.RouterLens) root.RouterLens.lancom = Object.assign(root.RouterLens.lancom || {}, api);
})(typeof window !== 'undefined' ? window : null);
