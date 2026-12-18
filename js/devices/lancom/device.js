/*
 * Device module: LANCOM routers running LCOS (configuration file .lcf, saved with LANconfig or
 * WEBconfig). Parser: ./parser.js (RouterLens.lancom), field names and value meanings:
 * ./schema.js (RouterLens.lancomSchema), shared UI: ./ui.js (RouterLens.lancomUi),
 * views: ./views/*.js (device 'lancom').
 */
(function (root) {
  'use strict';

  const RouterLens = root.RouterLens;

  RouterLens.devices.register({
    id: 'lancom',
    label: 'LANCOM LCOS',
    fileLabel: 'a LANCOM configuration (.lcf)',
    category: 'Router',
    extensions: ['.lcf'],
    // Binary so the module can pick the text encoding itself (LCF is mostly Windows-1252).
    binary: true,
    open: function (buffer, file) {
      const text = RouterLens.lancom.decodeText(buffer);
      if (!RouterLens.lancom.detect(text)) return null;
      try {
        return RouterLens.lancom.parseConfig(text);
      } catch (err) {
        throw new Error('Could not parse "' + file.name + '": ' + err.message);
      }
    },
    hostname: function (config) { return config.get('2.1') || config.meta.name || null; },
  });
})(window);
