/*
 * LANCOM routing: IPv4 routing table (Setup > IP-Router > IP-Routing-Table) and IPv6 routing table
 * (Setup > IPv6 > Router > Routing table), each with search, filters and a per-row detail panel.
 */
(function (root) {
  'use strict';

  const RouterLens = root.RouterLens;
  const ui = RouterLens.ui;
  const h = ui.h;
  const schema = RouterLens.lancomSchema;
  const lui = RouterLens.lancomUi;

  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>' +
    '<path d="m8.6 13.5 6.8 4"/><path d="m15.4 6.5-6.8 4"/></svg>';

  const ACTIVE_CLASS = { 0: 'pill-on', 1: 'pill-off', 2: 'pill-info' };

  function isIp(value) {
    return /^[\d.]+$/.test(value) || /^[0-9a-f]*:[0-9a-f:]*$/i.test(value);
  }

  /** Router column: a remote site name (WAN / VPN peer) as chip, an IP address as code. */
  function routerCell(value) {
    if (ui.isUnset(value)) return lui.dash();
    if (value === '0.0.0.0' || value === '::') return h('span', { class: 'muted', title: 'Packets to this destination are discarded' }, value + ' (reject)');
    return isIp(value) ? h('code', null, value) : lui.nameChip(value);
  }

  function destination(row) {
    if (row['1'] === '255.255.255.255' && row['2'] === '0.0.0.0') return 'Default route';
    return lui.cidr(row['1'], row['2']);
  }

  function peerKind(config, name) {
    const has = function (table) { return config.table(table).some(function (r) { return r['1'] === name; }); };
    if (has('2.19.36.1')) return 'IKEv2 VPN';
    if (has('2.19.9')) return 'IKEv1 VPN';
    if (has('2.2.19')) return 'DSL broadband';
    if (has('2.2.2')) return 'Dial-up';
    return '';
  }

  function ipv4Card(config) {
    const items = config.table('2.8.2').map(function (row) {
      const kind = isIp(row['3'] || '') ? '' : peerKind(config, row['3']);
      return {
        row: row,
        kind: kind,
        search: lui.searchText('2.8.2', row) + ' ' + destination(row) + ' ' + kind,
        detail: function () {
          return h('div', { class: 'detail-panel' }, ui.detailGroup('Route', lui.settingRows('2.8.2', row).concat([['Remote site type', kind || undefined]])));
        },
      };
    });
    return lui.ruleTable({
      title: 'IPv4 routes',
      subtitle: schema.TABLES['2.8.2'].path,
      noun: 'routes',
      empty: 'No IPv4 routes in this file.',
      items: items,
      columns: [
        { label: 'Active', filter: 'select', value: function (it) { return schema.decode('2.8.2', '6', it.row['6']); },
          cell: function (it) { return h('span', { class: 'pill ' + (ACTIVE_CLASS[it.row['6']] || 'pill-off') }, schema.decode('2.8.2', '6', it.row['6'])); } },
        { label: 'Destination', filter: 'text', value: function (it) { return destination(it.row); }, cell: function (it) { return h('code', null, destination(it.row)); } },
        { label: 'Router', filter: 'text', value: function (it) { return it.row['3'] || ''; }, cell: function (it) { return routerCell(it.row['3']); } },
        { label: 'Type', filter: 'select', value: function (it) { return it.kind; }, cell: function (it) { return lui.textOrDash(it.kind); } },
        { label: 'Distance', cell: function (it) { return it.row['4'] || '0'; } },
        { label: 'Masquerading', cell: function (it) { return it.row['5'] === '0' ? lui.dash() : schema.decode('2.8.2', '5', it.row['5']); } },
        { label: 'Tag', cell: function (it) { return it.row['8'] && it.row['8'] !== '0' ? it.row['8'] : lui.dash(); } },
        { label: 'Comment', filter: 'text', value: function (it) { return it.row['7'] || ''; }, cell: function (it) { return lui.textOrDash(it.row['7']); } },
      ],
    });
  }

  function ipv6Card(config) {
    // The 'Active' column exists from LCOS 10.72 on.
    const hasActive = config.table('2.70.12.1').some(function (row) { return '6' in row; });
    const items = config.table('2.70.12.1').map(function (row) {
      return {
        row: row,
        search: lui.searchText('2.70.12.1', row),
        detail: function () { return h('div', { class: 'detail-panel' }, ui.detailGroup('Route', lui.settingRows('2.70.12.1', row))); },
      };
    });
    return lui.ruleTable({
      title: 'IPv6 routes',
      subtitle: schema.TABLES['2.70.12.1'].path,
      noun: 'routes',
      empty: 'No IPv6 routes in this file.',
      items: items,
      columns: (hasActive ? [
        { label: 'Active', filter: 'select', value: function (it) { return schema.decode('2.70.12.1', '6', it.row['6']); },
          cell: function (it) { return h('span', { class: 'pill ' + (it.row['6'] === '0' ? 'pill-on' : 'pill-off') }, schema.decode('2.70.12.1', '6', it.row['6'])); } },
      ] : []).concat([
        { label: 'Prefix', filter: 'text', value: function (it) { return it.row['1'] || ''; }, cell: function (it) { return h('code', null, it.row['1'] || ui.EMPTY); } },
        { label: 'Router', filter: 'text', value: function (it) { return it.row['3'] || ''; }, cell: function (it) { return routerCell(it.row['3']); } },
        { label: 'Tag', cell: function (it) { return it.row['2'] && it.row['2'] !== '0' ? it.row['2'] : lui.dash(); } },
        { label: 'Comment', filter: 'text', value: function (it) { return it.row['4'] || ''; }, cell: function (it) { return lui.textOrDash(it.row['4']); } },
      ]),
    });
  }

  function render(config) {
    return h('div', { class: 'routing' }, ipv4Card(config), ipv6Card(config));
  }

  RouterLens.views.register({ id: 'routing', label: 'Routing', icon: ICON, device: 'lancom', render: render });
})(window);
