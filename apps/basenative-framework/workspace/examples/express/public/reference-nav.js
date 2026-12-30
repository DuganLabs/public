const root = document.documentElement;
const themeButton = document.querySelector('[data-reference-theme]');

if (themeButton) {
  const syncThemeButton = () => {
    themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  };

  themeButton.addEventListener('click', () => {
    const mode = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('bn-theme', mode);
    } catch {
      // Apply the choice for this document even when storage is unavailable.
    }
    root.setAttribute('data-theme-lock', '');
    root.dataset.theme = mode;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', mode === 'dark' ? '#000000' : '#f2f2f7');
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
