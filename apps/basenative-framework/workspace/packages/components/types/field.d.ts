import type { Registry } from './index.js';

/* Type declarations for the field component subpath — the module
   shape of src/field/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof field.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const field: typeof import('./index.js').field;
/** Bind the field's live validation report under a root (the document by default). Idempotent per root. */
export declare function bindFieldValidation(root?: Document | Element): void;
/** Report one control's validity on its field; returns whether it is valid. */
export declare function reportField(control: HTMLInputElement): boolean;
export default field;
