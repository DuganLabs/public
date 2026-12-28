import type { Registry } from './index.js';

/* Type declarations for the calendar component subpath — the module
   shape of src/calendar/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof calendar.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const calendar: typeof import('./index.js').calendar;
export default calendar;
