// One 24-unit stroke set. Application chrome references these symbols by
// semantic name. Brand marks and illustrations have separate artwork.
const shapes = {
  'diamond': '<path d="m12 3 9 9-9 9-9-9Z"/>',
  'backspace': '<path d="M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-7-7Z M11 9l6 6m0-6-6 6"/>',
  'square': '<rect x="3" y="3" width="18" height="18" rx="4"/>',
  'square-check': '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m7.5 12 3 3 6-6"/>',
  'check': '<path d="M20 6 9 17l-5-5"/>',
  'lock': '<rect x="4" y="10.5" width="16" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  'shield': '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.3 7.5 9.5 4.4-1.2 7.5-4.9 7.5-9.5V6L12 3Z"/>',
  'spark': '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  'inbox': '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6H3v-6l2.5-8Z"/>',
  'calendar': '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  'card': '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
  'clock': '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  'layers': '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
  'trend': '<path d="M3 17 9 11l4 4 8-8"/><path d="M15 7h6v6"/>',
  'exit': '<path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10m5-13 5 5-5 5m5-5H9"/>',
  'outward': '<path d="M6 18 18 6M7 6h11v11"/>',
  'down': '<path d="m6 9 6 6 6-6"/>',
  'pages': '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M9 9v11"/>',
  'folder': '<path d="M3 7V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 3h18"/>',
  'article': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  'arrow': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'grid': '<path d="M4 13h6v7H4zM4 4h6v5H4zM14 4h6v7h-6zM14 15h6v5h-6"/>',
  'person-add': '<path d="M16 20v-1.5A3.5 3.5 0 0 0 12.5 15h-5A3.5 3.5 0 0 0 4 18.5V20"/><circle cx="10" cy="8" r="3.4"/><path d="M18 5v6M21 8h-6"/>',
  'graph': '<path d="M4 19V6M4 19h16"/><path d="M8 15l4-5 3 3 5-6"/>',
  'people': '<circle cx="9" cy="8" r="3.2"/><path d="M3 20v-1.2A3.8 3.8 0 0 1 6.8 15h4.4A3.8 3.8 0 0 1 15 18.8V20"/><path d="M16.5 5.3a3.2 3.2 0 0 1 0 5.4M18 15h.4a3.6 3.6 0 0 1 3.6 3.6V20"/>',
  'document': '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h4"/>',
  'megaphone': '<path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1Z"/><path d="M17 9.5a4 4 0 0 1 0 5M19.5 7a7.5 7.5 0 0 1 0 10"/>',
  'box': '<path d="M3 8l9-4 9 4v8l-9 4-9-4Z"/><path d="M3 8l9 4 9-4M12 12v8"/>',
  'truck': '<path d="M2 16V9h11v7M13 11h4l4 4v1h-8"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  'star': '<path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8Z"/>',
  'chart': '<path d="M4 20V5M4 20h16"/><rect x="7" y="12" width="3" height="5"/><rect x="12.5" y="8" width="3" height="9"/><rect x="18" y="14" width="3" height="3"/>',
  'plug': '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v5a6 6 0 0 1-12 0Z"/><path d="M12 19v2"/>',
  'activity': '<path d="M3 12h4l3 7 4-14 3 7h4"/>',
  'chat': '<path d="M20 14a2 2 0 0 1-2 2H8l-4 3V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2Z"/><path d="M8 9h8M8 12h5"/>',
  'settings': '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.2M12 19.3v2.2M21.5 12h-2.2M4.7 12H2.5M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6M18.7 18.7l-1.6-1.6M6.9 6.9 5.3 5.3"/>',
  'menu': '<path d="M4 7h16M4 12h16M4 17h16"/>',
  'close': '<path d="M6 6l12 12M18 6 6 18"/>',
  'plus': '<path d="M12 5v14M5 12h14"/>',
  'search': '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  'phone': '<path d="M21 16.9v2.6a2 2 0 0 1-2.2 2 19.5 19.5 0 0 1-8.5-3A19.2 19.2 0 0 1 4.4 12 19.5 19.5 0 0 1 1.4 3.4 2 2 0 0 1 3.4 1.2H6a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.7a2 2 0 0 1-.4 2.1L7 8.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.4c.9.3 1.8.5 2.7.6a2 2 0 0 1 1.7 2Z"/>',
  'mail': '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m3 6 8.4 5.6a1.8 1.8 0 0 0 2 0L22 6"/>',
  'pin': '<path d="M20 10.3c0 5.3-8 11.5-8 11.5s-8-6.2-8-11.5a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>',
  'system': '<path d="M3 4h18v13H3zM8 21h8m-4-4v4"/>',
  'light': '<path d="M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  'dark': '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/>',
  'left': '<path d="m15 6-6 6 6 6"/>',
  'right': '<path d="m9 6 6 6-6 6"/>',
  'up': '<path d="m6 15 6-6 6 6"/>',
  'back': '<path d="M19 12H5m6-6-6 6 6 6"/>',
  'video': '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 5-3v10l-5-3"/>',
  'arrow-up': '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  'help': '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1.2-1.5 2.5m0 3v.1"/>',
  'bolt': '<path d="M14 2 4 14h7l-1 8 10-12h-7Z"/>',
  'heart': '<path d="M12 21 4 13C-2 7 6 0 12 6c6-6 14 1 8 7Z"/>',
  'alert': '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.15"/>',
};

export const pickerIcons = ['left', 'right', 'up', 'down', 'calendar', 'clock', 'close', 'check'];
export function iconSprite(names = Object.keys(shapes)) {
  const symbols = [...new Set(names)].map(name => {
    if (!Object.hasOwn(shapes, name)) throw new TypeError('Unknown icon');
    return `<symbol id="bn-icon-${name}" viewBox="0 0 24 24">${shapes[name]}</symbol>`;
  }).join('');
  return symbols ? `<svg data-bn="icon-sprite" aria-hidden="true" focusable="false" width="0" height="0" display="none" xmlns="http://www.w3.org/2000/svg">${symbols}</svg>` : '';
}

// Existing site renderers without a sprite keep their original API.
const svg = (d, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const icons = Object.fromEntries(["check","lock","shield","spark","inbox","calendar","card","clock","layers","trend","arrow"].map(
  name => [name, size => svg(shapes[name], size)]));
export const icon = (name, size) => (icons[name] ?? icons.spark)(size);
