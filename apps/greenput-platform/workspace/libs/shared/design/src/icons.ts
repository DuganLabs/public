// The platform shell installs the BaseNative symbol set once, before boot.
// These aliases keep route names separate from the reusable graphic names.
import { iconReference } from '../../../../../../../libs/basenative/src/icon-reference.js';

export const GP_ICONS = {
  dashboard: iconReference('grid'),
  leads: iconReference('person-add'),
  opportunities: iconReference('graph'),
  customers: iconReference('people'),
  estimates: iconReference('document'),
  jobs: iconReference('calendar'),
  campaigns: iconReference('megaphone'),
  inventory: iconReference('box'),
  vehicles: iconReference('truck'),
  reviews: iconReference('star'),
  reports: iconReference('chart'),
  plugins: iconReference('plug'),
  activity: iconReference('activity'),
  chat: iconReference('chat'),
  settings: iconReference('settings'),
} as const satisfies Record<string, string>;

export type GpIconName = keyof typeof GP_ICONS;

export const GP_ICON_MENU = iconReference('menu');
export const GP_ICON_CLOSE = iconReference('close');
export const GP_ICON_PLUS = iconReference('plus');
export const GP_ICON_CHEVRON_LEFT = iconReference('left');
export const GP_ICON_CHEVRON_RIGHT = iconReference('right');
export const GP_ICON_SEARCH = iconReference('search');
export const GP_ICON_PHONE = iconReference('phone');
export const GP_ICON_MAIL = iconReference('mail');
export const GP_ICON_CHECK = iconReference('check');
export const GP_ICON_SHIELD = iconReference('shield');
export const GP_ICON_CLOCK = iconReference('clock');
export const GP_ICON_PIN = iconReference('pin');
export const GP_ICON_STAR = iconReference('star');
export const GP_ICON_BACK = iconReference('back');
export const GP_ICON_VIDEO = iconReference('video', 20);
export const GP_ICON_SEND = iconReference('arrow-up', 20);
export const GP_ICON_ALERT = iconReference('alert');
