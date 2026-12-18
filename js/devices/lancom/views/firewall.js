/*
 * LANCOM firewall: IPv4 firewall rules (Setup > IP-Router > Firewall > Rules) with per-column
 * filters, full-text search and a detail panel that resolves the referenced objects and actions;
 * below it the object and action tables and the port forwardings (1-N-NAT service table).
 */
(function (root) {
  'use strict';

  const RouterLens = root.RouterLens;
  const ui = RouterLens.ui;
  const h = ui.h;
  const schema = RouterLens.lancomSchema;
  const lui = RouterLens.lancomUi;

  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 3l7 3.5v5c0 4.6-3 8.6-7 9.5-4-.9-7-4.9-7-9.5v-5z"/><path d="m9 12 2 2 4-4"/></svg>';

  const PROTOCOLS = { 1: 'ICMP', 6: 'TCP', 17: 'UDP', 41: 'IPv6', 47: 'GRE', 50: 'ESP', 51: 'AH', 58: 'ICMPv6', 108: 'IPCOMP', 112: 'VRRP' };

  /**
   * Best-effort plain-text reading of an LCOS firewall object / action definition, e.g.
   * "TCP %S80" -> "TCP · port 80", "%a10.0.0.0 %m255.0.0.0" -> "address 10.0.0.0 · mask 255.0.0.0".
   * Unknown tokens are kept as they are.
   */
  function explain(definition, kind) {
    if (ui.isUnset(definition)) return '';
    const parts = [];
    String(definition).split(/\s+/).filter(Boolean).forEach(function (token) {
      token.split(/(?=[%@])/).forEach(function (t) {
        let m;
        if (t === '%A') parts.push('accept');
        else if (t === '%D') parts.push('drop');
        else if (t === '%R') parts.push('reject');
        else if (t === '@C') parts.push('connect filter');
        else if (t === '@I') parts.push('internet filter');
        else if (t === '%L') parts.push('local networks');
        else if ((m = /^%Xc(.+)$/.exec(t))) parts.push('content filter profile ' + m[1]);
        else if (kind === 'object' && (m = /^%a(.+)$/.exec(t))) parts.push('address ' + m[1]);
        else if (kind === 'object' && (m = /^%m(.+)$/.exec(t))) parts.push('mask ' + m[1]);
        else if ((m = /^%P(\d+)$/.exec(t))) parts.push('protocol ' + (PROTOCOLS[m[1]] || m[1]));
        else if ((m = /^%S(.+)$/.exec(t))) parts.push('port ' + m[1]);
        else parts.push(t.replace(/,$/, ''));
      });
    });
    return parts.join(' · ');
  }

  function protocolBadges(value) {
    const items = lui.splitList(value);
    if (!items.length) return lui.dash();
    return items.map(function (p) {
      const key = p.toLowerCase();
      return ui.protocolBadge(['tcp', 'udp', 'icmp', 'esp'].indexOf(key) !== -1 ? key : (key === 'any' ? 'all' : p));
    });
  }

  function objectChips(value) {
    const items = lui.splitList(value);
    if (!items.length) return lui.dash();
    return h('div', { class: 'lc-chip-list' }, items.map(function (n) {
      return h('span', { class: 'chip lc-chip-object' }, h('span', { class: 'chip-dot' }), n.toUpperCase());
    }));
  }

  const ACTION_CLASS = { accept: 'lc-badge-accept', drop: 'lc-badge-deny', reject: 'lc-badge-deny' };

  function actionBadge(name, actions) {
    if (ui.isUnset(name)) return lui.dash();
    const action = actions[name.toUpperCase()];
    const meaning = action ? explain(action['2'], 'action') : '';
    const verdict = /\b(accept|drop|reject)\b/.exec(meaning);
    return h('span', { class: 'badge ' + (verdict ? ACTION_CLASS[verdict[1]] : 'badge-other'), title: meaning || null }, name.toUpperCase());
  }

  function lookup(rows) {
    const map = {};
    rows.forEach(function (r) { if (r['1']) map[r['1'].toUpperCase()] = r; });
    return map;
  }

  /* ---------- Rules ---------- */

  function resolvedRows(value, objects) {
    return lui.splitList(value).map(function (n) {
      const obj = objects[n.toUpperCase()];
      if (!obj) return [n, explain(n, 'object')];
      return [n.toUpperCase(), h('span', null, h('code', null, obj['2'] || ui.EMPTY), obj['2'] ? h('span', { class: 'muted' }, ' – ' + explain(obj['2'], 'object')) : null)];
    });
  }

  function ruleDetail(rule, objects, actions) {
    const action = actions[(rule['7'] || '').toUpperCase()];
    return h('div', { class: 'detail-panel' }, [
      ui.detailGroup('Rule', lui.settingRows('2.8.10.2', rule)),
      ui.detailGroup('Protocol objects', resolvedRows(rule['2'], objects)),
      ui.detailGroup('Source objects', resolvedRows(rule['3'], objects)),
      ui.detailGroup('Destination objects', resolvedRows(rule['4'], objects)),
      action ? ui.detailGroup('Action', [[action['1'], h('span', null, h('code', null, action['2'] || ui.EMPTY), ' ', h('span', { class: 'muted' }, explain(action['2'], 'action')))]]) : null,
    ].filter(Boolean));
  }

  function rulesCard(config) {
    const objects = lookup(config.table('2.8.10.1'));
    const actions = lookup(config.table('2.8.10.4'));
    const items = config.table('2.8.10.2').map(function (rule) {
      const resolved = lui.splitList([rule['2'], rule['3'], rule['4']].join(' ')).map(function (n) {
        const o = objects[n.toUpperCase()];
        return o ? o['2'] + ' ' + explain(o['2'], 'object') : '';
      }).join(' ');
      return {
        rule: rule,
        active: rule['10'] === '0',
        search: lui.searchText('2.8.10.2', rule) + ' ' + resolved,
        detail: function () { return ruleDetail(rule, objects, actions); },
      };
    });
    items.sort(function (a, b) { return Number(b.rule['9'] || 0) - Number(a.rule['9'] || 0); });

    return lui.ruleTable({
      title: 'Firewall rules',
      subtitle: 'Sorted by priority (highest first)',
      className: 'card-firewall',
      noun: 'rules',
      empty: 'No firewall rules in this file.',
      items: items,
      columns: [
        { label: 'Prio', className: 'muted', cell: function (it) { return it.rule['9'] || '0'; } },
        { label: 'Active', filter: 'select', value: function (it) { return it.active ? 'Active' : 'Inactive'; }, cell: function (it) { return ui.statusPill(it.active ? '1' : '0'); } },
        { label: 'Name', filter: 'text', value: function (it) { return it.rule['1'] || ''; }, cell: function (it) { return h('strong', null, it.rule['1']); } },
        { label: 'Protocol', filter: 'text', value: function (it) { return it.rule['2'] || ''; }, cell: function (it) { return protocolBadges(it.rule['2']); } },
        { label: 'Source', filter: 'text', value: function (it) { return it.rule['3'] || ''; }, cell: function (it) { return objectChips(it.rule['3']); } },
        { label: 'Destination', filter: 'text', value: function (it) { return it.rule['4'] || ''; }, cell: function (it) { return objectChips(it.rule['4']); } },
        { label: 'Action', filter: 'select', value: function (it) { return (it.rule['7'] || '').toUpperCase(); }, cell: function (it) { return actionBadge(it.rule['7'], actions); } },
        { label: 'Comment', filter: 'text', value: function (it) { return it.rule['13'] || ''; }, cell: function (it) { return lui.textOrDash(it.rule['13']); } },
      ],
    });
  }

  /* ---------- Objects / actions ---------- */

  function definitionTable(config, tableId, title, kind) {
    const rows = config.table(tableId);
    if (!rows.length) return ui.card({ title: title, body: ui.emptyNote('None in this file.') });
    const table = h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Definition'), h('th', null, 'Meaning'))),
      h('tbody', null, rows.map(function (r) {
        return h('tr', null,
          h('td', null, h('strong', null, r['1'])),
          h('td', null, ui.isUnset(r['2']) ? lui.dash() : h('code', null, r['2'])),
          h('td', { class: 'muted' }, explain(r['2'], kind) || ui.EMPTY));
      })));
    return ui.card({ title: title, body: h('div', { class: 'table-wrap' }, table) });
  }

  /* ---------- Port forwarding ---------- */

  function portForwardingCard(config) {
    const items = config.table('2.8.9.4').map(function (row) {
      return {
        row: row,
        active: row['5'] !== '1',
        search: lui.searchText('2.8.9.4', row),
        detail: function () { return h('div', { class: 'detail-panel' }, ui.detailGroup('Port forwarding', lui.settingRows('2.8.9.4', row))); },
      };
    });
    function ports(r) { return r['3'] && r['3'] !== r['1'] && r['3'] !== '0' ? r['1'] + '–' + r['3'] : r['1']; }
    return lui.ruleTable({
      title: 'Port forwarding',
      subtitle: 'Setup > IP-Router > 1-N-NAT > Service table',
      noun: 'entries',
      empty: 'No port forwardings in this file.',
      items: items,
      columns: [
        { label: 'Active', filter: 'select', value: function (it) { return it.active ? 'Active' : 'Inactive'; }, cell: function (it) { return ui.statusPill(it.active ? '1' : '0'); } },
        { label: 'Protocol', cell: function (it) { return schema.decode('2.8.9.4', '8', it.row['8']) || ui.EMPTY; } },
        { label: 'Ports', filter: 'text', value: function (it) { return ports(it.row) || ''; }, cell: function (it) { return lui.textOrDash(ports(it.row)); } },
        { label: 'Intranet address', filter: 'text', value: function (it) { return it.row['2'] || ''; }, cell: function (it) { return lui.textOrDash(it.row['2']); } },
        { label: 'Map port', cell: function (it) { return it.row['4'] && it.row['4'] !== '0' ? it.row['4'] : lui.dash(); } },
        { label: 'Remote site', cell: function (it) { return lui.textOrDash(it.row['7']); } },
        { label: 'Comment', filter: 'text', value: function (it) { return it.row['6'] || ''; }, cell: function (it) { return lui.textOrDash(it.row['6']); } },
      ],
    });
  }

  function statusLine(config) {
    const on = config.get('2.8.10.11');
    if (on === undefined) return null;
    return h('div', { class: 'lc-fw-status' },
      h('span', null, 'Firewall '), ui.flag(on === '1' ? '1' : '0'),
      config.get('2.8.10.15') !== undefined ? h('span', { class: 'muted' }, ' · Stealth mode: ' + schema.decodeScalar('2.8.10.15', config.get('2.8.10.15'))) : null,
      config.get('2.8.10.14') !== undefined ? h('span', { class: 'muted' }, ' · Ping block: ' + schema.decodeScalar('2.8.10.14', config.get('2.8.10.14'))) : null);
  }

  function render(config) {
    return h('div', { class: 'firewall' },
      statusLine(config),
      rulesCard(config),
      portForwardingCard(config),
      h('div', { class: 'grid lc-grid-2' },
        definitionTable(config, '2.8.10.1', 'Objects', 'object'),
        definitionTable(config, '2.8.10.4', 'Actions', 'action')));
  }

  RouterLens.views.register({ id: 'firewall', label: 'Firewall', icon: ICON, device: 'lancom', render: render });
})(window);
