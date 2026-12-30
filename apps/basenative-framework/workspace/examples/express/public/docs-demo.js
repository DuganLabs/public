const root = document.querySelector('[data-reference-demo]');
if (root) {
  const runtime = new URL('./basenative.js', import.meta.url);
  runtime.search = new URL(import.meta.url).search;
  const { effect, signal } = await import(runtime.href);
  const count = signal(0);
  const selectedTab = signal(0);
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
  const play = root.querySelector('[data-demo-play]');
  const counter = root.querySelector('[data-demo-count]');
  const announcement = root.querySelector('[data-demo-announcement]');
  const source = root.querySelector('[data-demo-source]');
  const copy = root.querySelector('[data-demo-copy]');
  const copyStatus = root.querySelector('[data-demo-copy-status]');

  play.addEventListener('click', () => count.set((current) => current + 1));
  effect(() => {
    const current = count();
    counter.textContent = String(current);
    if (current > 0) announcement.textContent = 'Play count: ' + current;
  });

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => selectedTab.set(index));
    tab.addEventListener('keydown', (event) => {
      let next;
      switch (event.key) {
        case 'ArrowLeft':
          next = (index + tabs.length - 1) % tabs.length;
          break;
        case 'ArrowRight':
          next = (index + 1) % tabs.length;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = tabs.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      selectedTab.set(next);
      tabs[next].focus();
    });
  }
  effect(() => {
    const active = selectedTab();
    tabs.forEach((tab, index) => {
      const selected = index === active;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[index].hidden = !selected;
    });
  });

  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(source.textContent);
      copyStatus.textContent = 'Copied';
    } catch {
      copyStatus.textContent = 'Clipboard unavailable. Select the example to copy it.';
    }
  });
}

const copyTokens = document.querySelector('[data-copy-tokens]');
const sample = document.querySelector('[data-canvas-sample]');
const theme = document.documentElement;
function updateSample() {
  sample.textContent = getComputedStyle(theme).getPropertyValue('--site-reference-canvas').trim().toUpperCase();
}
updateSample();
new MutationObserver(updateSample).observe(theme, { attributeFilter: ['data-theme'] });

copyTokens.addEventListener('click', async () => {
  const styles = getComputedStyle(theme);
  const names = ['--color-background', '--color-background-grouped', '--color-text-label',
    '--color-text-label-2', '--color-tint', '--color-text-on-tint', '--font-family-display',
    '--font-family-text', '--font-family-mono', '--size-radius-pill'];
  const tokens = ':root {\n' + names.map(name => '  ' + name + ': ' +
    styles.getPropertyValue(name).trim() + ';').join('\n') + '\n}';
  const status = copyTokens.parentElement.querySelector('output');
  const field = copyTokens.parentElement.nextElementSibling;
  try {
    await navigator.clipboard.writeText(tokens);
    field.hidden = true;
    status.textContent = 'Tokens copied';
  } catch {
    field.value = tokens;
    field.hidden = false;
    field.focus();
    field.select();
    status.textContent = 'Copy the selected tokens below.';
  }
});
