/*
 * Field names and value meanings for the LCOS settings RouterLens renders.
 *
 * LCF files only contain numeric menu IDs and raw values (enum codes, bit masks). The labels
 * below follow the LCOS 10.50 menu reference (Setup tree, "SNMP ID" numbering); enum codes and
 * bit positions follow the LCOS MIB (LCOS-MIB, enterprise 2356.11). Only tables and scalars that
 * the views use are described here; unknown columns are still listed as "Column <n>" so a detail
 * view never silently drops a setting.
 *
 * Pure module: browser global RouterLens.lancomSchema + module.exports for tests.
 */
(function (root) {
  'use strict';

  /* ---------- Value decoders ---------- */

  const NO_YES = { 0: 'No', 1: 'Yes' };
  // Some LCOS settings store "Yes" as 0 (the MIB lists eYes(0), eNo(1)).
  const YES_NO = { 0: 'Yes', 1: 'No' };
  const OFF_ON = { 0: 'Off', 1: 'On' };
  const AUTH_TYPES = { 1: 'RSA signature', 2: 'Pre-shared key', 9: 'ECDSA-256', 10: 'ECDSA-384', 11: 'ECDSA-521', 14: 'Digital signature' };
  const ID_TYPES = { 0: 'No identity', 1: 'IPv4 address', 2: 'Domain name (FQDN)', 3: 'E-mail address (FQUN)', 5: 'IPv6 address', 9: 'Distinguished name (ASN.1 DN)', 11: 'Key ID' };
  const CFG_MODES = { 0: 'Off', 1: 'Client', 2: 'Server' };
  const CONNECTOR = { 0: 'Auto', 1: '10 Mbit/s half duplex', 2: '10 Mbit/s full duplex', 3: '100 Mbit/s half duplex', 4: '100 Mbit/s full duplex', 5: 'Auto (max. 10 Mbit/s)', 6: '1000 Mbit/s full duplex', 7: 'Auto (max. 100 Mbit/s)', 255: 'Power down' };
  const MDI = { 0: 'Auto', 1: 'MDI', 2: 'MDIX' };
  const CLOCK_ROLE = { 0: 'Slave preferred', 1: 'Master', 2: 'Slave', 4: 'Master preferred' };
  const FLOW_CONTROL = { 0: 'Auto', 1: 'On', 2: 'Off' };
  const ACCESS = { 0: 'No', 1: 'Read/write', 4: 'Read only', 16: 'VPN only' };

  /**
   * LCOS interface codes (Setup > TCP-IP > Network list > Interface and others).
   * Code ranges per the LCOS MIB; e.g. 1536 = BRG-1, 768 = P2P-1-1, 1024 = WLAN-1-2.
   */
  function ifaceName(code) {
    const n = Number(code);
    if (!Number.isFinite(n) || String(code).trim() === '') return code;
    if (n >= 256 && n <= 271) return 'LAN-' + (n - 255);
    if (n >= 512 && n <= 515) return 'WLAN-' + (n - 511);
    if (n >= 768 && n <= 773) return 'P2P-1-' + (n - 767);
    if (n >= 774 && n <= 779) return 'P2P-2-' + (n - 773);
    if (n >= 799 && n <= 808) return 'P2P-1-' + (n - 792);
    if (n >= 831 && n <= 840) return 'P2P-2-' + (n - 824);
    if (n >= 1024 && n <= 1030) return 'WLAN-1-' + (n - 1022);
    if (n >= 1031 && n <= 1037) return 'WLAN-2-' + (n - 1029);
    if (n >= 1072 && n <= 1079) return 'WLAN-1-' + (n - 1063);
    if (n >= 1104 && n <= 1111) return 'WLAN-2-' + (n - 1095);
    if (n >= 1536 && n <= 1551) return 'BRG-' + (n - 1535);
    if (n >= 1792 && n <= 1823) return 'WLC-TUNNEL-' + (n - 1791);
    if (n === 1824) return 'WLC-TUNNEL-AUTOWDS';
    if (n >= 2048 && n <= 2055) return 'BUNDLE-' + (n - 2047);
    if (n >= 2304 && n <= 2319) return 'GRE-TUNNEL-' + (n - 2303);
    if (n >= 2560 && n <= 2575) return 'L2TP-ETHERNET-' + (n - 2559);
    if (n >= 2816 && n <= 2823) return 'XDSL-' + (n - 2815);
    if (n === 0) return 'None';
    if (n === 65535) return 'Any';
    return 'Interface ' + code;
  }

  /** Ethernet port allocation (Setup > Interfaces > Ethernet ports > Allocation). */
  function allocationName(code) {
    const n = Number(code);
    if (n >= 0 && n <= 15) return 'LAN-' + (n + 1);
    if (n >= 512 && n <= 520) return 'DSL-' + (n - 511);
    return { 65533: 'Idle', 65534: 'Monitor', 65535: 'Power down' }[n] || 'Allocation ' + code;
  }

  function ethernetPortName(code) {
    const n = Number(code);
    if (n >= 2 && n <= 15) return 'ETH-' + (n - 1);
    return { 0: 'Unknown', 1: 'Uplink', 16: 'WAN', 17: 'WAN-1', 18: 'WAN-2', 32: 'SFP-1', 33: 'SFP-2' }[n] || 'Port ' + code;
  }

  function bridgeGroupName(code) {
    const n = Number(code);
    if (n >= 0 && n <= 15) return 'BRG-' + (n + 1);
    if (n === 255) return 'None';
    return code;
  }

  /**
   * SNMP BITS value: bit 0 is the most significant bit of a field `width` bits wide,
   * so bit b has the integer value 2^(width - 1 - b).
   */
  function bits(width, names) {
    return { width: width, names: names };
  }

  function decodeBits(spec, raw) {
    const value = Number(raw);
    if (!Number.isFinite(value) || String(raw).trim() === '') return raw;
    const set = [];
    Object.keys(spec.names).map(Number).sort(function (a, b) { return a - b; }).forEach(function (bit) {
      const mask = Math.pow(2, spec.width - 1 - bit);
      if (Math.floor(value / mask) % 2 === 1) set.push(spec.names[bit]);
    });
    return set.length ? set.join(', ') : 'None';
  }

  const DH_GROUPS = bits(32, { 21: 'DH19', 22: 'DH20', 23: 'DH21', 24: 'DH28', 25: 'DH29', 26: 'DH30', 27: 'DH2', 28: 'DH5', 29: 'DH14', 30: 'DH15', 31: 'DH16' });
  const IKEV2_CIPHERS = bits(32, { 25: 'AES-GCM-128', 26: 'AES-GCM-192', 27: 'AES-GCM-256', 28: '3DES', 29: 'AES-CBC-128', 30: 'AES-CBC-192', 31: 'AES-CBC-256' });
  const IKEV2_INTEG = bits(32, { 27: 'MD5', 28: 'SHA-1', 29: 'SHA-256', 30: 'SHA-384', 31: 'SHA-512' });
  const SIG_HASHES = bits(8, { 4: 'SHA-1', 5: 'SHA-256', 6: 'SHA-384', 7: 'SHA-512' });
  const PPP_AUTH = bits(8, { 2: 'MS-CHAPv2', 3: 'MS-CHAP', 4: 'CHAP', 5: 'PAP' });
  const PPP_RIGHTS = bits(8, { 3: 'IPv6', 6: 'NetBIOS', 7: 'IP' });

  /* ---------- Tables ---------- */

  // Column spec: [column, label, decoder?]. A decoder is an enum object, a function, or a bits() spec.
  const TABLES = {
    /* LAN / IP */
    '2.7.30': { title: 'IPv4 network', path: 'Setup > TCP-IP > Network list', cols: [
      ['1', 'Network name'], ['2', 'IP address'], ['3', 'Netmask'], ['4', 'VLAN ID'],
      ['5', 'Interface', ifaceName], ['6', 'Source check', { 0: 'Loose', 1: 'Strict' }],
      ['7', 'Address type', { 0: 'Disabled', 1: 'Intranet', 2: 'DMZ' }], ['8', 'Interface tag'],
      ['9', 'Comment'], ['10', 'Proxy ARP', NO_YES], ['11', 'Forwarding', NO_YES], ['12', 'MTU'],
    ] },
    '2.10.20': { title: 'DHCP network', path: 'Setup > DHCP > Network list', cols: [
      ['1', 'Network name'], ['11', 'DHCP server', { 0: 'Off', 1: 'On', 2: 'Auto', 4: 'Client mode', 16: 'Relay' }],
      ['2', 'Pool start'], ['3', 'Pool end'], ['4', 'Netmask'], ['5', 'Broadcast address'],
      ['6', 'Gateway'], ['7', 'DNS server'], ['8', 'DNS backup'], ['9', 'NBNS server'], ['10', 'NBNS backup'],
      ['12', 'Broadcast bit', NO_YES], ['13', 'Relay server 1'], ['17', 'Relay server 2'], ['18', 'Relay server 3'],
      ['19', 'Relay server 4'], ['22', 'Loopback address'], ['14', 'Cache', NO_YES], ['15', 'Adaptation', NO_YES],
      ['16', 'Cluster', NO_YES], ['20', 'Max. lease (min)'], ['21', 'Default lease (min)'], ['23', 'Suppress ARP check', NO_YES],
    ] },
    '2.23.30': { title: 'Ethernet port', path: 'Setup > Interfaces > Ethernet ports', cols: [
      ['1', 'Port', ethernetPortName], ['4', 'Allocation', allocationName], ['2', 'Connector', CONNECTOR],
      ['5', 'MDI mode', MDI], ['3', 'Private mode', NO_YES], ['6', 'Clock role', CLOCK_ROLE],
      ['7', 'Downshift', NO_YES], ['8', 'Power saving', NO_YES], ['9', 'Flow control', FLOW_CONTROL],
    ] },
    '2.20.11': { title: 'Bridge port', path: 'Setup > LAN-Bridge > Port data', cols: [
      ['2', 'Port'], ['3', 'Active', NO_YES], ['5', 'Bridge group', bridgeGroupName], ['9', 'Private mode', NO_YES],
      ['6', 'DHCP limit'], ['7', 'Point-to-point port', { 0: 'Auto', 1: 'Yes', 2: 'No' }],
    ] },
    '2.23.21': { title: 'LAN interface', path: 'Setup > Interfaces > LAN interfaces', cols: [
      ['1', 'Interface', function (c) { return 'LAN-' + c; }], ['7', 'Active', YES_NO], ['2', 'Connector', CONNECTOR],
      ['3', 'MDI mode', MDI], ['5', 'Clock role', CLOCK_ROLE], ['6', 'MTU'], ['8', 'Tx limit (kbit/s)'],
      ['9', 'Rx limit (kbit/s)'], ['10', 'Power saving', NO_YES], ['11', 'Flow control', FLOW_CONTROL],
    ] },

    /* WAN */
    '2.2.19': { title: 'DSL broadband peer', path: 'Setup > WAN > DSL-Broadband-Peers', cols: [
      ['1', 'Remote site'], ['5', 'Layer name'], ['3', 'Hold time (s)'], ['9', 'AC name'], ['10', 'Service name'],
      ['11', 'ATM VPI'], ['12', 'ATM VCI'], ['14', 'DSL ports'], ['16', 'VLAN ID'],
      ['15', 'MAC type', { 0: 'Local', 1: 'Global', 2: 'User defined' }], ['13', 'User defined MAC'],
      ['17', 'Priority mapping', { 0: 'Off', 1: '1TR112', 2: 'DSCP' }], ['19', 'IPv6 profile'],
      ['21', 'S-VLAN ID'], // LCOS 10.72+
    ] },
    '2.2.5': { title: 'PPP', path: 'Setup > WAN > PPP', cols: [
      ['1', 'Remote site'], ['6', 'User name'], ['3', 'Password'], ['2', 'Authentication (request)', PPP_AUTH],
      ['11', 'Authentication (response)', PPP_AUTH], ['10', 'Rights', PPP_RIGHTS], ['4', 'LCP echo interval (s)'],
      ['5', 'LCP echo retries'], ['7', 'Conf'], ['8', 'Fail'], ['9', 'Term'],
    ] },
    '2.2.4': { title: 'WAN layer', path: 'Setup > WAN > Layer', cols: [
      ['1', 'Layer name'], ['2', 'Encapsulation', { 0: 'Ethernet', 1: 'LLC-MUX', 3: 'LLC (Ethernet)', 4: 'VC-MUX', 255: 'Transparent' }],
      ['3', 'Layer 3', { 4: 'PPP', 5: 'APPP', 6: 'SC-PPP', 7: 'SC-APPP', 8: 'SC-TRANS', 9: 'DHCP', 255: 'Transparent' }],
      ['4', 'Layer 2', { 0: 'X.75/LAPB', 1: 'Transparent', 5: 'PPPoE' }],
      ['5', 'L2 options', { 0: 'Compression', 1: 'Channel bundling', 2: 'Bundling + compression', 255: 'None' }],
      ['6', 'Layer 1', { 0: 'HDLC 64k', 1: 'HDLC 56k', 2: 'AAL-5', 3: 'V.110 9600', 4: 'Ethernet', 6: 'Serial', 9: 'VDSL', 67: 'V.110 19200', 131: 'V.110 38400' }],
    ] },
    '2.2.20': { title: 'WAN IP parameters', path: 'Setup > WAN > IP-List', cols: [
      ['1', 'Remote site'], ['2', 'IP address'], ['3', 'Netmask'], ['4', 'Gateway'], ['5', 'DNS server'],
      ['6', 'DNS backup'], ['7', 'NBNS server'], ['8', 'NBNS backup'], ['9', 'Masquerading IP address'],
    ] },
    '2.23.4': { title: 'DSL interface', path: 'Setup > Interfaces > DSL', cols: [
      ['1', 'Interface', { 2049: 'DSL-1', 2050: 'DSL-2', 2051: 'DSL-3', 2052: 'DSL-4', 2053: 'DSL-5', 8193: 'ADSL', 16385: 'VDSL', 16386: 'VDSL-2' }],
      ['2', 'Active', { 0: 'No', 16: 'Yes' }], ['6', 'Mode', { 0: 'Auto', 1: 'Exclusive' }], ['16', 'Upstream rate (kbit/s)'],
      ['17', 'Extra overhead (bytes)'], ['18', 'Downstream rate (kbit/s)'], ['23', 'LAN interface', ifaceName], ['24', 'VLAN ID'],
    ] },
    '2.23.8': { title: 'VDSL interface', path: 'Setup > Interfaces > VDSL', cols: [
      ['1', 'Interface', { 16385: 'VDSL', 16386: 'VDSL-2' }],
      ['2', 'Protocol', { 0: 'Off', 8: 'Auto', 20: 'ADSL1', 21: 'ADSL2', 22: 'ADSL2+', 31: 'ADSL2 Annex M', 32: 'ADSL2+ Annex M', 35: 'ADSL2 Annex J', 36: 'ADSL2+ Annex J', 37: 'ADSL2 Annex L', 40: 'VDSL', 41: 'ADSL' }],
      ['16', 'Upstream rate (kbit/s)'], ['18', 'Downstream rate (kbit/s)'],
      ['25', 'Handshake', { 0: 'Chipset default', 1: 'V.43 if needed', 2: 'V.43 enabled', 3: 'V.43 disabled' }],
    ] },
    '2.23.41.1': { title: 'Mobile profile', path: 'Setup > Interfaces > Mobile > Profiles', cols: [
      ['1', 'Profile'], ['3', 'APN'], ['4', 'Network'], ['2', 'PIN'],
      ['5', 'Network selection', { 0: 'Auto', 1: 'Manual', 2: 'Semi-automatic', 4: 'Quality' }],
      ['6', 'Mode', { 0: 'Auto', 1: '3G only', 2: '2G only', 8: '4G only', 11: '3G/2G', 12: '4G/3G', 13: '4G/2G' }],
      ['9', 'PDP type', { 0: 'IPv4', 2: 'IPv6', 3: 'IPv4v6' }], ['11', 'LTE attach', { 0: 'Immediate', 1: 'Delayed' }],
      ['7', 'QoS downstream (kbit/s)'], ['8', 'QoS upstream (kbit/s)'],
    ] },

    /* VPN: IKEv2 */
    '2.19.36.1': { title: 'IKEv2 peer', path: 'Setup > VPN > IKEv2 > Peers', cols: [
      ['1', 'Peer'], ['2', 'Active', NO_YES], ['4', 'Remote gateway'], ['3', 'Hold time (s)'], ['5', 'Routing tag'],
      ['6', 'Encryption profile'], ['7', 'Authentication profile'], ['8', 'General profile'], ['9', 'Lifetimes profile'],
      ['10', 'IKE-CFG', CFG_MODES], ['18', 'IPv4 CFG pool'], ['19', 'IPv6 CFG pool'], ['24', 'CFG client profile'],
      ['22', 'Split DNS profile'], ['25', 'Auto-IP profile'], ['11', 'Rule creation', { 0: 'Auto', 1: 'Manual' }],
      ['12', 'IPv4 rules'], ['13', 'IPv6 rules'], ['14', 'Routing'], ['15', 'RADIUS authorization'],
      ['16', 'RADIUS accounting'], ['20', 'IPv4 profile'], ['21', 'IPv6 profile'], ['23', 'HSVPN profile'], ['17', 'Comment'],
    ] },
    '2.19.36.2': { title: 'IKEv2 encryption profile', path: 'Setup > VPN > IKEv2 > Encryption', cols: [
      ['1', 'Name'], ['2', 'DH groups', DH_GROUPS], ['3', 'PFS', NO_YES], ['4', 'IKE SA ciphers', IKEV2_CIPHERS],
      ['5', 'IKE SA integrity', IKEV2_INTEG], ['6', 'Child SA ciphers', IKEV2_CIPHERS], ['7', 'Child SA integrity', IKEV2_INTEG],
    ] },
    '2.19.36.3.1': { title: 'IKEv2 authentication profile', path: 'Setup > VPN > IKEv2 > Auth > Parameter', cols: [
      ['1', 'Name'], ['2', 'Local authentication', AUTH_TYPES], ['13', 'Local signature profile'],
      ['3', 'Local ID type', ID_TYPES], ['4', 'Local ID'], ['5', 'Local password / PSK'],
      ['6', 'Remote authentication', AUTH_TYPES], ['14', 'Remote signature profile'], ['16', 'Remote EAP profile'],
      ['7', 'Remote ID type', ID_TYPES], ['8', 'Remote ID'], ['9', 'Remote password / PSK'],
      ['10', 'Additional remote ID list'], ['11', 'Local certificate'], ['12', 'Remote certificate ID check', NO_YES],
      ['15', 'OCSP check', NO_YES], ['17', 'CRL check', NO_YES],
    ] },
    '2.19.36.3.4': { title: 'Digital signature profile', path: 'Setup > VPN > IKEv2 > Auth > Digital-Signature-Profiles', cols: [
      ['1', 'Name'], ['2', 'Method', { 1: 'RSASSA-PSS', 2: 'RSASSA-PKCS1-v1_5' }], ['3', 'Hash algorithms', SIG_HASHES],
    ] },
    '2.19.36.4': { title: 'IKEv2 general profile', path: 'Setup > VPN > IKEv2 > General', cols: [
      ['1', 'Name'], ['2', 'DPD inactivity timeout (s)'], ['4', 'SSL encapsulation', NO_YES], ['5', 'IPCOMP', NO_YES],
      ['6', 'Encapsulation mode', { 1: 'Tunnel' }], ['7', 'Encapsulation', { 0: 'None', 1: 'UDP', 2: 'SSL' }], ['8', 'Destination port'],
    ] },
    '2.19.36.5': { title: 'IKEv2 lifetimes profile', path: 'Setup > VPN > IKEv2 > Lifetimes', cols: [
      ['1', 'Name'], ['2', 'IKE SA lifetime (s)'], ['3', 'IKE SA lifetime (KB)'], ['4', 'Child SA lifetime (s)'], ['5', 'Child SA lifetime (KB)'],
    ] },
    '2.19.36.7.1': { title: 'IKE-CFG IPv4 pool', path: 'Setup > VPN > IKEv2 > IKE-CFG > IPv4', cols: [
      ['1', 'Name'], ['2', 'Pool start'], ['3', 'Pool end'], ['4', 'Primary DNS'], ['5', 'Secondary DNS'],
    ] },
    '2.19.35.1': { title: 'IPv4 VPN rule', path: 'Setup > VPN > Networks > IPv4-Rules', cols: [
      ['1', 'Name'], ['2', 'Local networks'], ['3', 'Remote networks'],
    ] },
    '2.19.35.3': { title: 'IPv6 VPN rule', path: 'Setup > VPN > Networks > IPv6-Rules', cols: [
      ['1', 'Name'], ['2', 'Local networks'], ['3', 'Remote networks'],
    ] },

    /* VPN: IKEv1 */
    '2.19.9': { title: 'IKEv1 peer', path: 'Setup > VPN > VPN peers', cols: [
      ['1', 'Peer'], ['8', 'Remote gateway'], ['2', 'Extranet address'], ['4', 'VPN layer (connection parameters)'],
      ['5', 'Dynamic VPN', { 0: 'No', 1: 'B channel', 2: 'D channel', 4: 'ICMP', 8: 'UDP' }], ['6', 'Hold time (s)'],
      ['7', 'IKE exchange', { 0: 'Main mode', 1: 'Aggressive mode' }], ['9', 'Rule creation', { 0: 'Auto', 1: 'Manual', 2: 'Off' }],
      ['10', 'DPD inactivity timeout (s)'], ['11', 'IKE-CFG', CFG_MODES], ['12', 'XAUTH', CFG_MODES],
      ['13', 'SSL encapsulation', NO_YES], ['15', 'Routing tag'], ['16', 'OCSP check', NO_YES],
      ['17', 'IPv4 rules'], ['18', 'IPv6 rules'], ['19', 'IPv4 profile'], ['20', 'IPv6 profile'],
    ] },
    '2.19.7': { title: 'IKEv1 connection parameters', path: 'Setup > VPN > Layer', cols: [
      ['1', 'Name'], ['4', 'IKE (DH) group'], ['3', 'PFS group'], ['5', 'IKE proposal list'], ['6', 'IPsec proposal list'], ['7', 'IKE key / PSK'],
    ] },
    '2.19.4.11': { title: 'IKE proposal', path: 'Setup > VPN > Proposals > IKE', cols: [
      ['1', 'Name'], ['2', 'Encryption', { 1: 'DES-CBC', 3: 'Blowfish-CBC', 5: '3DES-CBC', 6: 'CAST128-CBC', 7: 'AES-CBC', 42: 'NULL' }],
      ['3', 'Key length'], ['4', 'Hash', { 1: 'MD5', 2: 'SHA-1', 4: 'SHA-256', 5: 'SHA-384', 6: 'SHA-512' }],
      ['5', 'Authentication', { 1: 'Pre-shared key', 3: 'RSA signature' }], ['6', 'Lifetime (s)'], ['7', 'Lifetime (KB)'],
    ] },
    '2.19.4.12': { title: 'IPsec proposal', path: 'Setup > VPN > Proposals > IPsec', cols: [
      ['1', 'Name'], ['2', 'Encapsulation', { 1: 'Tunnel', 2: 'Transport' }],
      ['3', 'ESP encryption', { 0: 'None', 2: 'DES-CBC', 3: '3DES-CBC', 6: 'CAST128-CBC', 7: 'Blowfish-CBC', 11: 'NULL', 12: 'AES-CBC' }],
      ['4', 'Key length'], ['5', 'ESP authentication', { 0: 'None', 1: 'HMAC-MD5', 2: 'HMAC-SHA1', 5: 'HMAC-SHA256', 6: 'HMAC-SHA384', 7: 'HMAC-SHA512' }],
      ['6', 'AH authentication', { 0: 'None', 1: 'HMAC-MD5', 2: 'HMAC-SHA1', 5: 'HMAC-SHA256', 6: 'HMAC-SHA384', 7: 'HMAC-SHA512' }],
      ['7', 'IPCOMP', { 0: 'None', 2: 'Deflate', 3: 'LZS' }], ['8', 'Lifetime (s)'], ['9', 'Lifetime (KB)'],
    ] },
    '2.19.4.9': { title: 'IKE proposal list', path: 'Setup > VPN > Proposals > IKE-Proposal-Lists', cols: [
      ['1', 'Name'], ['2', 'Proposal 1'], ['3', 'Proposal 2'], ['4', 'Proposal 3'], ['5', 'Proposal 4'],
      ['6', 'Proposal 5'], ['7', 'Proposal 6'], ['8', 'Proposal 7'], ['9', 'Proposal 8'],
    ] },
    '2.19.4.10': { title: 'IPsec proposal list', path: 'Setup > VPN > Proposals > IPSEC-Proposal-Lists', cols: [
      ['1', 'Name'], ['2', 'Proposal 1'], ['3', 'Proposal 2'], ['4', 'Proposal 3'], ['5', 'Proposal 4'],
      ['6', 'Proposal 5'], ['7', 'Proposal 6'], ['8', 'Proposal 7'], ['9', 'Proposal 8'],
    ] },

    /* Firewall / NAT / routing */
    '2.8.10.2': { title: 'Firewall rule', path: 'Setup > IP-Router > Firewall > Rules', cols: [
      ['1', 'Name'], ['10', 'Active', YES_NO], ['9', 'Priority'], ['2', 'Protocol'], ['3', 'Source'], ['4', 'Destination'],
      ['7', 'Action'], ['8', 'Linked', NO_YES], ['11', 'VPN rule', NO_YES], ['12', 'Stateful', YES_NO],
      ['15', 'Source tag'], ['14', 'Routing tag'], ['16', 'Load balancer policy'], ['17', 'Load balancer switchover', NO_YES],
      ['13', 'Comment'],
    ] },
    '2.8.10.1': { title: 'Firewall object', path: 'Setup > IP-Router > Firewall > Objects', cols: [['1', 'Name'], ['2', 'Definition']] },
    '2.8.10.4': { title: 'Firewall action', path: 'Setup > IP-Router > Firewall > Action table', cols: [['1', 'Name'], ['2', 'Definition']] },
    '2.8.9.4': { title: 'Port forwarding', path: 'Setup > IP-Router > 1-N-NAT > Service table', cols: [
      ['5', 'Active', YES_NO], ['8', 'Protocol', { 0: 'TCP + UDP', 1: 'TCP', 2: 'UDP' }], ['1', 'Port from'], ['3', 'Port to'],
      ['2', 'Intranet address'], ['4', 'Map port'], ['7', 'Remote site'], ['9', 'WAN address'], ['6', 'Comment'],
    ] },
    '2.8.2': { title: 'IPv4 route', path: 'Setup > IP-Router > IP-Routing-Table', cols: [
      ['1', 'IP address'], ['2', 'Netmask'], ['6', 'Active', { 0: 'Yes (sticky)', 1: 'No', 2: 'Semi (conditional)' }],
      ['3', 'Router (peer or IP)'], ['4', 'Distance'], ['9', 'Administrative distance'],
      ['5', 'Masquerading', { 0: 'Off', 1: 'On', 2: 'Intranet only' }], ['8', 'Routing tag'], ['7', 'Comment'],
    ] },
    '2.70.12.1': { title: 'IPv6 route', path: 'Setup > IPv6 > Router > Routing table', cols: [
      ['1', 'Prefix'], ['6', 'Active', YES_NO], ['3', 'Router (peer or IPv6)'], ['2', 'Routing tag'],
      ['5', 'Administrative distance'], ['4', 'Comment'], // 'Active': LCOS 10.72+
    ] },

    /* System */
    '2.11.15': { title: 'Management access', path: 'Setup > Config > Access table', cols: [
      ['1', 'Interface', { 1: 'LAN', 2: 'WAN', 3: 'WLAN' }], ['4', 'HTTP', ACCESS], ['6', 'HTTPS', ACCESS], ['8', 'SSH', ACCESS],
      ['2', 'Telnet', ACCESS], ['7', 'Telnet-SSL', ACCESS], ['3', 'TFTP', ACCESS], ['5', 'SNMP', ACCESS], ['9', 'SNMPv3', ACCESS],
      ['10', 'Config sync', ACCESS],
    ] },
    '2.26.11': { title: 'NTP server', path: 'Setup > NTP > RQ-Address', cols: [
      ['1', 'Server'], ['2', 'Loopback address'], ['3', 'Authentication', NO_YES], ['4', 'Key ID'],
    ] },
  };

  /* ---------- Scalars ---------- */

  const SCALARS = {
    '2.1': ['Device name'],
    '2.9.3': ['Administrator'],
    '2.9.4': ['Location'],
    '2.17.1': ['DNS server', NO_YES],
    '2.17.2': ['Domain'],
    '2.17.14': ['DNS forwarder', NO_YES],
    '2.7.7': ['DNS server (default)'],
    '2.7.8': ['DNS server (backup)'],
    '2.14.1': ['Time source', { 0: 'None', 1: 'ISDN', 2: 'NTP', 3: 'GPS' }],
    '2.14.10': ['Time zone', function (v) {
      const n = Number(v);
      if (!Number.isFinite(n)) return v;
      const offset = n > 127 ? n - 256 : n;
      return 'UTC' + (offset >= 0 ? '+' : '') + offset;
    }],
    '2.14.11': ['Daylight saving time', { 0: 'No', 1: 'Yes', 2: 'Automatic (EU)', 3: 'Automatic (Russia)', 4: 'Automatic (USA)', 255: 'User defined' }],
    '2.8.10.11': ['Firewall', NO_YES],
    '2.8.10.15': ['Stealth mode', { 0: 'Off', 1: 'Always', 2: 'WAN', 3: 'Default route' }],
    '2.8.10.14': ['Ping block', { 0: 'Off', 1: 'Always', 2: 'WAN', 3: 'Default route' }],
    '2.8.10.16': ['Authentication port', { 0: 'Closed', 1: 'Stealth' }],
    '2.8.10.8': ['Max. half-open connections'],
    '2.8.10.12': ['Port scan threshold'],
    '2.19.8': ['VPN', NO_YES],
    '2.19.16': ['NAT traversal', NO_YES],
    '2.19.27': ['SSL encapsulation allowed', NO_YES],
    '2.19.24': ['Max. concurrent connections'],
    '2.7.1': ['TCP/IP', NO_YES],
    '2.8.1': ['IP router', NO_YES],
  };

  /* ---------- Decoding helpers ---------- */

  function applyDecoder(decoder, raw) {
    if (raw === undefined || raw === null) return raw;
    if (!decoder) return raw;
    if (typeof decoder === 'function') return decoder(raw);
    if (decoder.width) return decodeBits(decoder, raw);
    return Object.prototype.hasOwnProperty.call(decoder, raw) ? decoder[raw] : raw;
  }

  function columnSpec(tableId, col) {
    const table = TABLES[tableId];
    if (!table) return null;
    return table.cols.find(function (c) { return c[0] === String(col); }) || null;
  }

  /** Display label of a table column ("Column <n>" if unknown). */
  function label(tableId, col) {
    const spec = columnSpec(tableId, col);
    return spec ? spec[1] : 'Column ' + col;
  }

  /** Decoded display value of a table cell (raw value if the column has no decoder). */
  function decode(tableId, col, raw) {
    const spec = columnSpec(tableId, col);
    return applyDecoder(spec && spec[2], raw);
  }

  function decodeScalar(id, raw) {
    const spec = SCALARS[id];
    return applyDecoder(spec && spec[1], raw);
  }

  function scalarLabel(id) {
    return SCALARS[id] ? SCALARS[id][0] : id;
  }

  /**
   * Every column of a row as [{ col, label, value, raw, encrypted }], in menu-reference order
   * first and unknown columns after (sorted by number). Encrypted values are never returned:
   * their `value` is "Set (stored encrypted)" or "" when empty.
   */
  function describe(tableId, row) {
    const table = TABLES[tableId];
    const known = table ? table.cols.map(function (c) { return c[0]; }) : [];
    const extra = Object.keys(row)
      .filter(function (k) { return k !== '_index' && known.indexOf(k) === -1; })
      .sort(function (a, b) { return Number(a) - Number(b) || a.localeCompare(b); });
    const encryptedCols = row._encrypted || {};
    return known.concat(extra)
      .filter(function (col) { return row[col] !== undefined; })
      .map(function (col) {
        const raw = row[col];
        const encrypted = !!encryptedCols[col];
        return {
          col: col,
          label: label(tableId, col),
          raw: encrypted ? undefined : raw,
          encrypted: encrypted,
          value: encrypted ? (raw ? 'Set (stored encrypted)' : '') : decode(tableId, col, raw),
        };
      });
  }

  /** Builds an object of decoded values keyed by column number, convenient for views. */
  function decodeRow(tableId, row) {
    const out = { _index: row._index };
    describe(tableId, row).forEach(function (f) { out[f.col] = f.value; });
    return out;
  }

  /** "255.255.255.0" -> 24; returns null for non-contiguous or invalid masks. */
  function maskToPrefix(mask) {
    if (typeof mask !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}$/.test(mask)) return null;
    const bitsStr = mask.split('.').map(function (o) { return Number(o).toString(2).padStart(8, '0'); }).join('');
    if (!/^1*0*$/.test(bitsStr)) return null;
    return bitsStr.indexOf('0') === -1 ? 32 : bitsStr.indexOf('0');
  }

  const api = {
    TABLES: TABLES,
    SCALARS: SCALARS,
    ifaceName: ifaceName,
    allocationName: allocationName,
    ethernetPortName: ethernetPortName,
    bridgeGroupName: bridgeGroupName,
    decodeBits: decodeBits,
    label: label,
    decode: decode,
    decodeScalar: decodeScalar,
    scalarLabel: scalarLabel,
    describe: describe,
    decodeRow: decodeRow,
    maskToPrefix: maskToPrefix,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.RouterLens) root.RouterLens.lancomSchema = api;
})(typeof window !== 'undefined' ? window : null);
