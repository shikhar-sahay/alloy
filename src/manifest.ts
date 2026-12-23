import pkg from '../package.json' with { type: 'json' };

/** Host access is optional and requested in context. See docs/PRIVACY.md for why each permission exists. */
export const manifest = {
  manifest_version: 3,
  name: 'Alloy',
  version: pkg.version,
  description: 'Media, unified. Find what is playing and control it from one place.',
  minimum_chrome_version: '116',
  permissions: ['activeTab', 'offscreen', 'scripting', 'sidePanel', 'storage', 'tabCapture'],
  // Asked for in the Downloads view, after saying what it is for. Nothing else needs it.
  optional_permissions: ['downloads'],
  optional_host_permissions: ['http://*/*', 'https://*/*'],
  background: { service_worker: 'background.js', type: 'module' },
  action: {
    default_title: 'Alloy',
    default_popup: 'popup.html',
    default_icon: { 16: 'icons/16.png', 32: 'icons/32.png' },
  },
  side_panel: { default_path: 'sidepanel.html' },
  icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
  commands: {
    _execute_action: { suggested_key: { default: 'Alt+Shift+A' } },
    'toggle-capture': {
      suggested_key: { default: 'Alt+Shift+C' },
      description: 'Turn volume control on or off for this tab',
    },
    'toggle-pip': {
      suggested_key: { default: 'Alt+Shift+P' },
      description: 'Open or close Picture-in-Picture',
    },
  },
  content_security_policy: {
    // connect-src 'none' means no Alloy page can send data anywhere, even by mistake.
    extension_pages:
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'none'; base-uri 'none'; form-action 'none'",
  },
} as const;
