// Resolve the shared owner and docs preference before the first paint.
(function () {
  const key = 'bn:appearance';
  const root = document.documentElement;
  const theme = document.querySelector('meta[name="theme-color"]');
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const explicit = (mode) => mode === 'light' || mode === 'dark';

  function storedMode() {
    try {
      const mode = localStorage.getItem(key);
      const legacy = localStorage.getItem('bn-theme');
      if (legacy !== null) {
        if (!explicit(mode) && explicit(legacy)) localStorage.setItem(key, legacy);
        localStorage.removeItem('bn-theme');
      }
      return explicit(mode) ? mode : legacy;
    } catch {
      return null;
    }
  }

  function apply(mode) {
    root.toggleAttribute('data-theme-lock', explicit(mode));
    root.dataset.theme = explicit(mode) ? mode : dark.matches ? 'dark' : 'light';
    theme?.setAttribute('content', root.dataset.theme === 'dark' ? '#121212' : '#f9f9f9');
    for (const radio of document.querySelectorAll(
      '#site-tabs-more input[name="site-appearance"]',
    )) {
      radio.checked = radio.value === (explicit(mode) ? mode : 'system');
    }
  }

  document.addEventListener('bn:appearance', (event) => {
    const mode = event.detail;
    if (!explicit(mode) && mode !== 'system') return;
    apply(mode);
    try {
      if (explicit(mode)) localStorage.setItem(key, mode);
      else localStorage.removeItem(key);
    } catch {
      // The selection still applies for this document.
    }
  });

  if (location.hostname === 'private.basenative.com') {
    // The gateway reserves / for the owner hub and mounts this site's home at /site.
    document.addEventListener('DOMContentLoaded', () => {
      for (const link of document.querySelectorAll('a[href="/"]')) link.href = '/site';
      for (const list of document.querySelectorAll('#site-tabs-more, #reference-more-links ul, body > aside[data-variant="sidebar"] nav section:last-child ul')) {
        const item = document.createElement('li');
        const hub = document.createElement('a');
        hub.href = '/';
        hub.textContent = 'Private hub';
        item.append(hub);
        list.append(item);
      }
    });
  }
  apply(storedMode());
  const followDevice = () => {
    if (!root.hasAttribute('data-theme-lock')) apply('system');
  };
  if (dark.addEventListener) dark.addEventListener('change', followDevice);
  else dark.addListener(followDevice);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) apply(storedMode());
  });
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key === key) apply(storedMode());
  });
})();
