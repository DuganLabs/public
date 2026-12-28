import type { Registry } from './index.js';

/* Type declarations for the command-palette component subpath — the module
   shape of src/command-palette/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof commandPalette.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const commandPalette: typeof import('./index.js').commandPalette;
export default commandPalette;
