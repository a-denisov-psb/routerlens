/*
 * LANCOM dashboard: system, firewall status, management access, Ethernet ports, one card per
 * IPv4 network (with its DHCP server), WAN remote sites and VPN peers. Every VPN peer card opens
 * a dialog with all settings of the peer and of the profiles it references.
 */
(function (root) {
  'use strict';

  const RouterLens = root.RouterLens;
  const ui = RouterLens.ui;
  const h = ui.h;
  const schema = RouterLens.lancomSchema;
  const lui = RouterLens.lancomUi;

  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/>' +
    '<rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>';

  function render(config) {
    const m = lui.model(config);
    return h('div', { class: 'dashboard' },
      h('div', { class: 'grid' },
        systemCard(config),
        firewallCard(config),
        accessCard(config),
        portsCard(m)),
      lanSection(config, m),
      wanSection(config, m),
      vpnSection(config, m));
  }

  /* ---------- System ---------- */

  function formatMac(mac) {
    return /^[0-9a-f]{12}$/i.test(mac || '') ? mac.match(/../g).join(':').toLowerCase() : mac;
  }

  function systemCard(config) {
    const meta = config.meta;
    const ntp = config.table('2.26.11').map(function (r) { return r['1']; }).filter(function (s) { return !ui.isUnset(s); });
    const timezone = config.get('2.14.10');
    const dst = config.get('2.14.11');
    const body = ui.kvList([
      ['Device name', config.get('2.1')],
      ['Model', meta.model],
      ['Firmware', config.deviceInfo.get('2.5') || meta.firmware],
      ['Serial number', config.deviceInfo.get('2.2')],
      ['MAC address', formatMac(config.deviceInfo.get('2.3'))],
      ['Config saved', meta.date],
      ['Domain', config.get('2.17.2')],
      ['Location', config.get('2.9.4')],
      ['Administrator', config.get('2.9.3')],
      ['Time zone', timezone === undefined ? undefined : schema.decodeScalar('2.14.10', timezone) +
        (dst !== undefined && dst !== '0' ? ' · DST: ' + schema.decodeScalar('2.14.11', dst) : '')],
      ['Time source', config.get('2.14.1') === undefined ? undefined : schema.decodeScalar('2.14.1', config.get('2.14.1'))],
      ['NTP servers', ntp.length ? ntp.join(', ') : undefined],
    ]);
    return ui.card({ title: 'System', className: 'card-system', body: body || ui.emptyNote('No system settings in this file.') });
  }

  /* ---------- Firewall status ---------- */

  function scalarFlag(config, id, onValue) {
    const v = config.get(id);
    if (v === undefined) return undefined;
    return ui.flag(v === (onValue || '1') ? '1' : '0');
  }

  function firewallCard(config) {
    const rules = config.table('2.8.10.2');
    const active = rules.filter(function (r) { return r['10'] === '0'; }).length;
    const services = config.table('2.8.9.4');
    const v = function (id) { return config.get(id) === undefined ? undefined : schema.decodeScalar(id, config.get(id)); };
    const body = ui.kvList([
      ['Firewall', scalarFlag(config, '2.8.10.11')],
      ['Rules', rules.length ? active + ' active / ' + rules.length : undefined],
      ['Stealth mode', v('2.8.10.15')],
      ['Ping block', v('2.8.10.14')],
      ['Port forwardings', services.length ? String(services.length) : undefined],
      ['VPN', scalarFlag(config, '2.19.8')],
      ['NAT traversal', scalarFlag(config, '2.19.16')],
    ]);
    return ui.card({ title: 'Firewall & VPN', body: body || ui.emptyNote('No firewall settings in this file.') });
  }

  /* ---------- Management access ---------- */

  const ACCESS_COLS = ['4', '6', '8', '2', '7', '5', '9'];
  const ACCESS_CLASS = { 0: 'pill-off', 1: 'pill-on', 4: 'pill-info', 16: 'pill-info' };

  function accessCard(config) {
    const rows = config.table('2.11.15');
    if (!rows.length) return ui.card({ title: 'Management access', body: ui.emptyNote('No access table in this file.') });
    const cols = ACCESS_COLS.filter(function (c) { return rows.some(function (r) { return r[c] !== undefined; }); });
    const table = h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'From'), cols.map(function (c) { return h('th', null, schema.label('2.11.15', c)); }))),
      h('tbody', null, rows.map(function (r) {
        return h('tr', null,
          h('td', null, schema.decode('2.11.15', '1', r['1'])),
          cols.map(function (c) {
            if (r[c] === undefined) return h('td', null, lui.dash());
            return h('td', null, h('span', { class: 'pill ' + (ACCESS_CLASS[r[c]] || 'pill-off') }, schema.decode('2.11.15', c, r[c])));
          }));
      })));
    return ui.card({ title: 'Management access', className: 'card-access', body: h('div', { class: 'table-wrap' }, table) });
  }

  /* ---------- Ports ---------- */

  function portsCard(m) {
    if (!m.ports.length) return ui.card({ title: 'Ports', body: ui.emptyNote('No Ethernet ports in this file.') });
    const rows = m.ports.map(function (p) {
      const lanActive = p.lanIface ? p.lanIface['7'] === '0' : true;
      return h('tr', null,
        h('td', { class: 'port-cell' }, h('span', { class: 'port-badge' }, p.name)),
        h('td', null, p.allocation, !lanActive ? [' ', h('span', { class: 'pill pill-off' }, 'Off')] : null),
        h('td', null, p.bridgeGroup || lui.dash()),
        h('td', null, p.networks.length ? p.networks.map(lui.netChip) : lui.dash()),
        h('td', { class: 'muted' }, schema.decode('2.23.30', '2', p.row['2']) || ui.EMPTY));
    });
    const table = h('table', { class: 'table' },
      h('thead', null, h('tr', null,
        h('th', null, 'Port'), h('th', null, 'Interface'), h('th', null, 'Bridge'), h('th', null, 'Networks'), h('th', null, 'Link'))),
      h('tbody', null, rows));
    return ui.card({ title: 'Ports', className: 'card-ports', body: h('div', { class: 'table-wrap' }, table) });
  }

  /* ---------- IPv4 networks ---------- */

  function lanSection(config, m) {
    const cards = m.networks.map(function (net) { return netCard(config, m, net); });
    return ui.section('IP networks', cards.length,
      cards.length ? h('div', { class: 'grid' }, cards) : ui.emptyNote('No IPv4 networks configured.'));
  }

  function dhcpValue(dhcp) {
    if (!dhcp) return undefined;
    if (dhcp['11'] === '0') return ui.flag('0');
    const mode = schema.decode('2.10.20', '11', dhcp['11']);
    let detail = null;
    if (dhcp['11'] === '1' || dhcp['11'] === '2') {
      detail = lui.isUnsetIp(dhcp['2']) ? 'automatic pool' : dhcp['2'] + ' – ' + dhcp['3'];
    } else if (dhcp['11'] === '16' && !lui.isUnsetIp(dhcp['13'])) {
      detail = 'to ' + dhcp['13'];
    }
    return h('div', { class: 'dhcp-range' }, ui.flag('1'), ' ', [mode === 'On' ? null : mode, detail].filter(Boolean).join(' · '));
  }

  function netCard(config, m, net) {
    const ports = m.ports.filter(function (p) { return p.networks.indexOf(net) !== -1; }).map(function (p) { return p.name; });
    const hasAddress = !lui.isUnsetIp(net.ip);
    const dhcp = m.dhcpByNet[net.name];
    return ui.card({
      title: net.name,
      subtitle: net.comment || null,
      accent: net.color,
      inactive: net.disabled,
      aside: h('span', { class: 'pill ' + (net.disabled ? 'pill-off' : 'pill-info') }, net.type || ui.EMPTY),
      body: [
        hasAddress
          ? h('ul', { class: 'addr-list' }, h('li', { class: 'addr' },
            h('code', { class: 'addr-ip' }, lui.cidr(net.ip, net.mask)),
            h('span', { class: 'addr-mask' }, net.mask)))
          : ui.emptyNote('No IPv4 address configured (0.0.0.0).'),
        ui.kvList([
          ['Interface', net.iface],
          ['VLAN ID', net.vlan === undefined ? undefined : (net.vlan === '0' ? 'untagged' : net.vlan)],
          ['DHCP server', dhcpValue(dhcp)],
          ['Ports', m.ports.length ? ports.join(', ') : undefined],
          ['Interface tag', net.row['8'] && net.row['8'] !== '0' ? net.row['8'] : undefined],
          ['Source check', schema.decode('2.7.30', '6', net.row['6'])],
          ['MTU', net.row['12']],
        ]),
        ui.moreLink(function () {
          ui.openModal({
            title: net.name,
            subtitle: 'IPv4 network · all settings',
            body: [
              ui.detailGroup('Network (' + schema.TABLES['2.7.30'].path + ')', lui.settingRows('2.7.30', net.row, ['1'])),
              dhcp ? ui.detailGroup('DHCP server (' + schema.TABLES['2.10.20'].path + ')', lui.settingRows('2.10.20', dhcp, ['1'])) : null,
            ].filter(Boolean),
          });
        }),
      ],
    });
  }

  /* ---------- WAN ---------- */

  function routeTarget(r) {
    if (r['1'] === '255.255.255.255' && r['2'] === '0.0.0.0') return 'Default route';
    return lui.cidr(r['1'], r['2']);
  }

  function routeList(routes) {
    if (!routes || !routes.length) return undefined;
    return h('div', { class: 'lc-chip-list' }, routes.map(function (r) {
      const active = r['6'] !== '1';
      return h('code', { class: 'lc-route' + (active ? '' : ' muted'), title: active ? null : 'Route inactive' }, routeTarget(r));
    }));
  }

  function layerSummary(layer) {
    if (!layer) return undefined;
    const d = schema.decodeRow('2.2.4', layer);
    return [d['6'], d['4'], d['3']].filter(function (v) { return v && v !== 'Transparent'; }).join(' · ') || layer['1'];
  }

  function wanSection(config, m) {
    const cards = [];

    config.table('2.2.19').forEach(function (peer) {
      if (peer['1'] === 'DEFAULT') return;
      const name = peer['1'];
      const ppp = m.byName('2.2.5', name);
      const layer = m.byName('2.2.4', peer['5']);
      const ipList = m.byName('2.2.20', name);
      const routes = m.routesByPeer[name];
      const masq = (routes || []).some(function (r) { return r['5'] === '1' || r['5'] === '2'; });
      cards.push(ui.card({
        title: name,
        subtitle: 'DSL broadband peer' + (layer ? ' · ' + layerSummary(layer) : ''),
        body: [
          ui.kvList([
            ['Layer', peer['5']],
            ['User name', ppp ? ppp['6'] : undefined],
            ['Password', ppp && ppp['3'] !== undefined ? (ppp['3'] ? h('span', { class: 'muted' }, 'Set (stored encrypted)') : '') : undefined],
            ['Hold time', peer['3'] === undefined ? undefined : (peer['3'] === '9999' ? 'Permanent (9999)' : peer['3'] + ' s')],
            ['VLAN ID', peer['16'] && peer['16'] !== '0' ? peer['16'] : undefined],
            ['DSL ports', ui.isUnset(peer['14']) ? undefined : peer['14']],
            ['IP address', ipList && !lui.isUnsetIp(ipList['2']) ? lui.cidr(ipList['2'], ipList['3']) : undefined],
            ['Routes', routeList(routes)],
            ['Masquerading', routes ? ui.flag(masq ? '1' : '0') : undefined],
          ]),
          ui.moreLink(function () {
            ui.openModal({
              title: name,
              subtitle: 'WAN remote site · all settings',
              body: [
                ui.detailGroup('DSL broadband peer', lui.settingRows('2.2.19', peer, ['1'])),
                ppp ? ui.detailGroup('PPP', lui.settingRows('2.2.5', ppp, ['1'])) : null,
                layer ? lui.profileGroup('Layer', '2.2.4', layer) : null,
                ipList ? ui.detailGroup('IP parameters', lui.settingRows('2.2.20', ipList, ['1'])) : null,
              ].filter(Boolean),
            });
          }),
        ],
      }));
    });

    const dslCard = dslInterfacesCard(config);
    if (dslCard) cards.push(dslCard);

    return ui.section('WAN', cards.length,
      cards.length ? h('div', { class: 'grid' }, cards) : ui.emptyNote('No WAN remote sites configured.'));
  }

  function dslInterfacesCard(config) {
    const dsl = config.table('2.23.4');
    const vdsl = config.table('2.23.8');
    if (!dsl.length && !vdsl.length) return null;
    const rows = [];
    vdsl.forEach(function (r) {
      rows.push([schema.decode('2.23.8', '1', r['1']), r['2'] !== '0', 'Protocol: ' + schema.decode('2.23.8', '2', r['2'])]);
    });
    dsl.forEach(function (r) {
      rows.push([schema.decode('2.23.4', '1', r['1']), r['2'] === '16', schema.decode('2.23.4', '6', r['6']) ? 'Mode: ' + schema.decode('2.23.4', '6', r['6']) : '']);
    });
    const table = h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Interface'), h('th', null, 'Active'), h('th', null, 'Settings'))),
      h('tbody', null, rows.map(function (r) {
        return h('tr', null, h('td', null, r[0]), h('td', null, ui.flag(r[1] ? '1' : '0')), h('td', { class: 'muted' }, r[2] || ui.EMPTY));
      })));
    return ui.card({ title: 'DSL interfaces', body: h('div', { class: 'table-wrap' }, table) });
  }

  /* ---------- VPN ---------- */

  function vpnRules(m, names, tableId) {
    return lui.splitList(names).map(function (name) { return { name: name, row: m.byName(tableId, name) }; });
  }

  function ruleNetworks(rules) {
    const items = rules.filter(function (r) { return r.row; });
    if (!items.length) return undefined;
    return h('div', null, items.map(function (r) {
      return h('div', { class: 'lc-vpn-rule' },
        h('code', null, r.row['2'] || ui.EMPTY), ' ↔ ', h('code', null, r.row['3'] || ui.EMPTY),
        h('span', { class: 'muted' }, ' (' + r.name + ')'));
    }));
  }

  function gatewayText(value) {
    return lui.isUnsetIp(value) ? 'Dynamic (incoming only)' : value;
  }

  function vpnSection(config, m) {
    const cards = [];
    config.table('2.19.36.1').forEach(function (peer) { cards.push(ikev2Card(config, m, peer)); });
    config.table('2.19.9').forEach(function (peer) { cards.push(ikev1Card(config, m, peer)); });
    // The DEFAULT entries hold the settings for not (yet) identified peers; show them last.
    cards.sort(function (a, b) { return (a.dataset.default === '1') - (b.dataset.default === '1'); });
    return ui.section('VPN', cards.length,
      cards.length ? h('div', { class: 'grid' }, cards) : ui.emptyNote('No VPN peers configured.'));
  }

  function ikev2Card(config, m, peer) {
    const name = peer['1'];
    const isDefault = name === 'DEFAULT';
    const auth = m.byName('2.19.36.3.1', peer['7']);
    const enc = m.byName('2.19.36.2', peer['6']);
    const pool = ui.isUnset(peer['18']) ? null : m.byName('2.19.36.7.1', peer['18']);
    const rules4 = vpnRules(m, peer['12'], '2.19.35.1');
    const routes = m.routesByPeer[name];
    const active = peer['2'] === '1';

    const authText = auth ? (function () {
      const local = schema.decode('2.19.36.3.1', '2', auth['2']);
      const remote = schema.decode('2.19.36.3.1', '6', auth['6']);
      return local === remote ? local : local + ' / ' + remote;
    })() : undefined;
    const cfg = peer['10'] && peer['10'] !== '0'
      ? schema.decode('2.19.36.1', '10', peer['10']) + (pool ? ' · pool ' + pool['2'] + ' – ' + pool['3'] : (peer['18'] ? ' · ' + peer['18'] : ''))
      : undefined;

    const card = ui.card({
      title: name,
      subtitle: ['IKEv2', peer['17']].filter(function (s) { return !ui.isUnset(s); }).join(' · '),
      inactive: !active,
      aside: ui.statusPill(active ? '1' : '0'),
      body: [
        ui.kvList([
          ['Remote gateway', isDefault ? undefined : gatewayText(peer['4'])],
          ['Authentication', authText],
          ['Local ID', auth && !ui.isUnset(auth['4']) ? auth['4'] : undefined],
          ['Remote ID', auth && !ui.isUnset(auth['8']) ? auth['8'] : undefined],
          ['IKE SA', enc ? schema.decode('2.19.36.2', '4', enc['4']) + ' · ' + schema.decode('2.19.36.2', '5', enc['5']) : undefined],
          ['DH groups', enc ? schema.decode('2.19.36.2', '2', enc['2']) : undefined],
          ['IKE-CFG', cfg],
          ['Networks', ruleNetworks(rules4)],
          ['Routes', routeList(routes)],
          ['Hold time', peer['3'] && peer['3'] !== '0' ? (peer['3'] === '9999' ? 'Permanent (9999)' : peer['3'] + ' s') : undefined],
        ]),
        ui.moreLink(function () {
          ui.openModal({ title: name, subtitle: 'IKEv2 peer · all settings', body: ikev2Detail(config, m, peer) });
        }),
      ],
    });
    card.dataset.default = isDefault ? '1' : '0';
    return card;
  }

  function ikev2Detail(config, m, peer) {
    const auth = m.byName('2.19.36.3.1', peer['7']);
    const sigProfiles = auth && (auth['2'] === '14' || auth['6'] === '14')
      ? [auth['13'], auth['14']].filter(function (n, i, a) { return !ui.isUnset(n) && a.indexOf(n) === i; })
      : [];
    const groups = [
      ui.detailGroup('Peer (' + schema.TABLES['2.19.36.1'].path + ')', lui.settingRows('2.19.36.1', peer, ['1'])),
      lui.profileGroup('Encryption', '2.19.36.2', m.byName('2.19.36.2', peer['6']), peer['6']),
      lui.profileGroup('Authentication', '2.19.36.3.1', auth, peer['7']),
    ];
    sigProfiles.forEach(function (n) { groups.push(lui.profileGroup('Signature profile', '2.19.36.3.4', m.byName('2.19.36.3.4', n), n)); });
    groups.push(lui.profileGroup('General', '2.19.36.4', m.byName('2.19.36.4', peer['8']), peer['8']));
    groups.push(lui.profileGroup('Lifetimes', '2.19.36.5', m.byName('2.19.36.5', peer['9']), peer['9']));
    if (!ui.isUnset(peer['18'])) groups.push(lui.profileGroup('IKE-CFG IPv4 pool', '2.19.36.7.1', m.byName('2.19.36.7.1', peer['18']), peer['18']));
    vpnRules(m, peer['12'], '2.19.35.1').forEach(function (r) { groups.push(lui.profileGroup('IPv4 rule', '2.19.35.1', r.row, r.name)); });
    vpnRules(m, peer['13'], '2.19.35.3').forEach(function (r) { groups.push(lui.profileGroup('IPv6 rule', '2.19.35.3', r.row, r.name)); });
    groups.push(routesGroup(m.routesByPeer[peer['1']]));
    return groups.filter(Boolean);
  }

  function routesGroup(routes) {
    if (!routes || !routes.length) return null;
    return ui.detailGroup('Routes via this peer', routes.map(function (r) {
      return [routeTarget(r), [schema.decode('2.8.2', '6', r['6']), ui.isUnset(r['7']) ? null : r['7']].filter(Boolean).join(' · ')];
    }));
  }

  function ikev1Card(config, m, peer) {
    const name = peer['1'];
    const layer = m.byName('2.19.7', peer['4']);
    const routes = m.routesByPeer[name];
    const card = ui.card({
      title: name,
      subtitle: 'IKEv1',
      body: [
        ui.kvList([
          ['Remote gateway', name === 'DEFAULT' ? undefined : gatewayText(peer['8'])],
          ['IKE exchange', schema.decode('2.19.9', '7', peer['7'])],
          ['Connection parameters', peer['4']],
          ['IKE group', layer ? 'DH' + layer['4'] : undefined],
          ['PFS group', layer ? (layer['3'] === '0' ? 'Off' : 'DH' + layer['3']) : undefined],
          ['Networks', ruleNetworks(vpnRules(m, peer['17'], '2.19.35.1'))],
          ['Routes', routeList(routes)],
          ['Hold time', peer['6'] && peer['6'] !== '0' ? (peer['6'] === '9999' ? 'Permanent (9999)' : peer['6'] + ' s') : undefined],
        ]),
        ui.moreLink(function () {
          ui.openModal({ title: name, subtitle: 'IKEv1 peer · all settings', body: ikev1Detail(m, peer, layer) });
        }),
      ],
    });
    card.dataset.default = name === 'DEFAULT' ? '1' : '0';
    return card;
  }

  function proposalGroups(m, listTable, proposalTable, listName, title) {
    const list = m.byName(listTable, listName);
    if (!list) return [];
    const groups = [lui.profileGroup(title + ' list', listTable, list)];
    ['2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (c) {
      if (ui.isUnset(list[c])) return;
      groups.push(lui.profileGroup(title, proposalTable, m.byName(proposalTable, list[c]), list[c]));
    });
    return groups;
  }

  function ikev1Detail(m, peer, layer) {
    let groups = [
      ui.detailGroup('Peer (' + schema.TABLES['2.19.9'].path + ')', lui.settingRows('2.19.9', peer, ['1'])),
      lui.profileGroup('Connection parameters', '2.19.7', layer, peer['4']),
    ];
    if (layer) {
      groups = groups.concat(proposalGroups(m, '2.19.4.9', '2.19.4.11', layer['5'], 'IKE proposal'));
      groups = groups.concat(proposalGroups(m, '2.19.4.10', '2.19.4.12', layer['6'], 'IPsec proposal'));
    }
    vpnRules(m, peer['17'], '2.19.35.1').forEach(function (r) { groups.push(lui.profileGroup('IPv4 rule', '2.19.35.1', r.row, r.name)); });
    vpnRules(m, peer['18'], '2.19.35.3').forEach(function (r) { groups.push(lui.profileGroup('IPv6 rule', '2.19.35.3', r.row, r.name)); });
    groups.push(routesGroup(m.routesByPeer[peer['1']]));
    return groups.filter(Boolean);
  }

  RouterLens.views.register({ id: 'dashboard', label: 'Dashboard', icon: ICON, device: 'lancom', render: render });
})(window);
