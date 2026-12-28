import type { Registry } from './index.js';

/* Type declarations for the choice-group component subpath — the module
   shape of src/choice-group/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof choiceGroup.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const choiceGroup: typeof import('./index.js').choiceGroup;
export default choiceGroup;
