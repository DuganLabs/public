import type { ComponentDef, Registry } from './index.js';

/* Type declarations for the popover component subpath — the module
   shape of src/popover/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: ComponentDef['create'];
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const popover: ComponentDef;
export default popover;
