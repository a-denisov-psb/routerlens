/*
 * Helpers shared by the LANCOM views: a decoded model of the config (networks, ports, VPN peers,
 * routes) built once per file, chips for networks / peers, and an expandable, searchable table.
 */
(function (root) {
  'use strict';

  const RouterLens = root.RouterLens;
  const ui = RouterLens.ui;
  const h = ui.h;
  const schema = RouterLens.lancomSchema;

  const NET_COLORS = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d', '#dc2626'];
  const UNSET_IP = /^(0\.0\.0\.0|::)?$/;

  function isUnsetIp(value) {
    return value === undefined || UNSET_IP.test(value);
  }

  function cidr(ip, mask) {
    if (ui.isUnset(ip)) return ip;
    const prefix = schema.maskToPrefix(mask);
    return prefix === null ? ui.formatCidr(ip, mask) : ip + '/' + prefix;
  }

  function dash() {
    return h('span', { class: 'muted' }, ui.EMPTY);
  }

  function textOrDash(value) {
    return ui.isUnset(value) ? dash() : value;
  }

  /** Lists of names separated by commas and/or spaces ("anyhost netbios", "A,B"). */
  function splitList(value) {
    return ui.isUnset(value) ? [] : String(value).split(/[\s,]+/).filter(Boolean);
  }

  /* ---------- Model ---------- */

  const cache = new WeakMap();

  function model(config) {
    if (cache.has(config)) return cache.get(config);

    const networks = config.table('2.7.30').map(function (row, i) {
      const d = schema.decodeRow('2.7.30', row);
      return {
        row: row,
        name: row['1'],
        ip: row['2'],
        mask: row['3'],
        vlan: row['4'],
        iface: d['5'],
        type: d['7'],
        disabled: row['7'] === '0',
        comment: row['9'],
        color: NET_COLORS[i % NET_COLORS.length],
      };
    });
    const netsByName = {};
    networks.forEach(function (n) { netsByName[n.name] = n; });

    const dhcpByNet = {};
    config.table('2.10.20').forEach(function (row) { dhcpByNet[row['1']] = row; });

    // Physical port -> logical LAN interface (allocation) -> bridge group (LAN bridge port data).
    const bridgeByPort = {};
    config.table('2.20.11').forEach(function (row) { bridgeByPort[row['2']] = row; });
    const lanIfaces = {};
    config.table('2.23.21').forEach(function (row) { lanIfaces['LAN-' + row['1']] = row; });

    const ports = config.table('2.23.30').map(function (row) {
      const allocation = schema.decode('2.23.30', '4', row['4']);
      const bridge = bridgeByPort[allocation];
      const group = bridge && bridge['5'] !== undefined ? schema.bridgeGroupName(bridge['5']) : null;
      const ifaceNames = [allocation, group].filter(function (n) { return n && n !== 'None'; });
      return {
        row: row,
        name: schema.decode('2.23.30', '1', row['1']),
        allocation: allocation,
        bridgeGroup: group && group !== 'None' ? group : null,
        lanIface: lanIfaces[allocation] || null,
        networks: networks.filter(function (n) { return ifaceNames.indexOf(n.iface) !== -1; }),
      };
    });

    const routes = config.table('2.8.2');
    const routesByPeer = {};
    routes.forEach(function (r) {
      const peer = r['3'];
      if (ui.isUnset(peer) || /^[\d.:]+$/.test(peer)) return;
      (routesByPeer[peer] = routesByPeer[peer] || []).push(r);
    });

    const m = {
      networks: networks,
      netsByName: netsByName,
      dhcpByNet: dhcpByNet,
      ports: ports,
      routes: routes,
      routesByPeer: routesByPeer,
      byName: function (tableId, name) {
        return config.table(tableId).find(function (r) { return r['1'] === name; }) || null;
      },
    };
    cache.set(config, m);
    return m;
  }

  /* ---------- Chips ---------- */

  function netChip(net) {
    return h('span', { class: 'chip', style: { '--chip': net.color }, title: net.comment || null },
      h('span', { class: 'chip-dot' }), net.name);
  }

  /** A plain name chip (VPN peer, WAN remote site, interface) without a known color. */
  function nameChip(name, title) {
    if (ui.isUnset(name)) return dash();
    return h('span', { class: 'chip', title: title || null }, h('span', { class: 'chip-dot' }), name);
  }

  /* ---------- Generic "all settings" rendering ---------- */

  /** kv rows for every column of a table row (schema order, unknown columns last). */
  function settingRows(tableId, row, skip) {
    return schema.describe(tableId, row)
      .filter(function (f) { return !skip || skip.indexOf(f.col) === -1; })
      .map(function (f) {
        return [f.label, f.encrypted ? (f.value ? h('span', { class: 'muted' }, f.value) : '') : f.value];
      });
  }

  /** A modal detail group with all settings of a referenced profile row (or a "not found" note). */
  function profileGroup(title, tableId, row, name) {
    if (!row) {
      return ui.detailGroup(title, [['Profile', name ? name + ' (not found in this file)' : '']]);
    }
    return ui.detailGroup(title + (row['1'] ? ' · ' + row['1'] : ''), settingRows(tableId, row, ['1']));
  }

  /* ---------- Expandable, searchable table ---------- */

  /**
   * Card with a table whose rows expand to a detail panel. Global search covers every string in
   * `item.search`; each column can carry its own filter (text input or select of distinct values).
   *
   * @param {{
   *   title: string, items: Array<{search: string, detail: function(): Node}>, noun: string,
   *   columns: Array<{label: string, cell: function(*): *, filter?: 'text'|'select', value?: function(*): string}>,
   *   empty: string, className?: string
   * }} opts
   */
  function ruleTable(opts) {
    const items = opts.items;
    if (!items.length) return ui.card({ title: opts.title, className: opts.className, body: ui.emptyNote(opts.empty) });

    const search = h('input', { type: 'search', class: 'rule-search', placeholder: 'Search all fields…', 'aria-label': 'Search all fields' });
    const count = h('span', { class: 'rule-count' });
    const filters = opts.columns.map(function (col) {
      if (!col.filter) return null;
      if (col.filter === 'select') {
        const values = Array.from(new Set(items.map(function (it) { return col.value(it); }).filter(function (v) { return v !== ''; }))).sort();
        return h('select', { class: 'rule-filter', 'aria-label': 'Filter by ' + col.label.toLowerCase() },
          h('option', { value: '' }, 'All'), values.map(function (v) { return h('option', { value: v }, v); }));
      }
      return h('input', { type: 'text', class: 'rule-filter', placeholder: '…', 'aria-label': 'Filter by ' + col.label.toLowerCase() });
    });

    const entries = items.map(function (item) {
      let detailBuilt = false;
      const detailCell = h('td', { colspan: String(opts.columns.length) });
      const detail = h('tr', { class: 'row-detail', hidden: true }, detailCell);
      const tr = h('tr', { tabindex: '0', role: 'button', 'aria-expanded': 'false' },
        opts.columns.map(function (col) { return h('td', { class: col.className || null }, col.cell(item)); }));

      function toggle() {
        if (!detailBuilt) {
          detailCell.appendChild(item.detail());
          detailBuilt = true;
        }
        const open = detail.hidden;
        detail.hidden = !open;
        tr.classList.toggle('open', open);
        tr.setAttribute('aria-expanded', String(open));
      }
      tr.addEventListener('click', toggle);
      tr.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        toggle();
      });
      return { item: item, tr: tr, detail: detail, text: String(item.search || '').toLowerCase() };
    });

    function apply() {
      const q = search.value.trim().toLowerCase();
      let visible = 0;
      entries.forEach(function (entry) {
        let match = !q || entry.text.indexOf(q) !== -1;
        opts.columns.forEach(function (col, i) {
          const f = filters[i];
          if (!match || !f || !f.value) return;
          const v = String(col.value(entry.item));
          match = col.filter === 'select' ? v === f.value : v.toLowerCase().indexOf(f.value.trim().toLowerCase()) !== -1;
        });
        entry.tr.hidden = !match;
        if (!match) {
          entry.detail.hidden = true;
          entry.tr.classList.remove('open');
          entry.tr.setAttribute('aria-expanded', 'false');
        } else {
          visible++;
        }
      });
      count.textContent = visible === entries.length ? entries.length + ' ' + opts.noun : visible + ' / ' + entries.length + ' ' + opts.noun;
    }

    [search].concat(filters.filter(Boolean)).forEach(function (el) {
      el.addEventListener('input', apply);
      el.addEventListener('change', apply);
    });
    apply();

    const hasFilters = filters.some(Boolean);
    const table = h('table', { class: 'table table-expand' },
      h('thead', null,
        h('tr', null, opts.columns.map(function (col) { return h('th', null, col.label); })),
        hasFilters ? h('tr', { class: 'rule-filter-row' }, filters.map(function (f) { return h('th', null, f); })) : null),
      h('tbody', null, entries.map(function (e) { return [e.tr, e.detail]; })));

    return ui.card({
      title: opts.title,
      subtitle: opts.subtitle,
      className: opts.className,
      body: [h('div', { class: 'rule-toolbar' }, search, count), h('div', { class: 'table-wrap' }, table)],
    });
  }

  /** Text of every decoded column, for full-text search. */
  function searchText(tableId, row) {
    return schema.describe(tableId, row)
      .filter(function (f) { return !f.encrypted; })
      .map(function (f) { return f.value + ' ' + f.raw; })
      .join(' ');
  }

  RouterLens.lancomUi = {
    model: model,
    cidr: cidr,
    isUnsetIp: isUnsetIp,
    dash: dash,
    textOrDash: textOrDash,
    splitList: splitList,
    netChip: netChip,
    nameChip: nameChip,
    settingRows: settingRows,
    profileGroup: profileGroup,
    ruleTable: ruleTable,
    searchText: searchText,
  };
})(window);
