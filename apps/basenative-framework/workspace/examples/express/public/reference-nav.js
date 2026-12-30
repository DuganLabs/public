const root = document.documentElement;
const themeButton = document.querySelector('[data-reference-theme]');

if (themeButton) {
  const syncThemeButton = () => {
    themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  };

  themeButton.addEventListener('click', () => {
    const mode = root.dataset.theme === 'dark' ? 'light' : 'dark';
    document.dispatchEvent(new CustomEvent('bn:appearance', { detail: mode }));
  });
  new MutationObserver(syncThemeButton).observe(root, { attributeFilter: ['data-theme'] });
  syncThemeButton();
  themeButton.hidden = false;
}

const subnav = document.querySelector('aside[data-variant="subnav"]');
const rail = document.querySelector('[data-reference-rail]');

if (subnav && rail) {
  const sectionLinks = rail.querySelectorAll('a[href^="#"]');
  const syncCurrentSection = () => {
    const hash = subnav.querySelector('a[aria-current]')?.getAttribute('href');
    for (const link of sectionLinks) {
      if (link.getAttribute('href') === hash) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  };
  new MutationObserver(syncCurrentSection).observe(subnav, {
    attributeFilter: ['aria-current'],
    subtree: true,
  });
  syncCurrentSection();
}
