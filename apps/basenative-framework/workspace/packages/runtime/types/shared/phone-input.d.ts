export interface PhoneInputOptions {
  country?: string;
}
type PhoneInputControl = typeof globalThis extends { HTMLInputElement: { prototype: infer Input } }
  ? Input
  : never;
export interface PhoneInputBindingOptions extends PhoneInputOptions {
  formatInitial?: boolean;
  onReset?: (value: string) => void;
}
export function bindPhoneInput(input: PhoneInputControl, options?: PhoneInputBindingOptions): () => void;
export function formatPhoneNumber(value: string, options?: PhoneInputOptions): string;
export function normalizePhoneNumber(value: string, options?: PhoneInputOptions): string | null;
export const phoneInputSource: string;
