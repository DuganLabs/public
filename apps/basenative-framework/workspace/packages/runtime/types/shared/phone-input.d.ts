export interface PhoneInputOptions {
  country?: string;
}
type PhoneInputControl = typeof globalThis extends { HTMLInputElement: { prototype: infer Input } }
  ? Input
  : never;
export function bindPhoneInput(input: PhoneInputControl, options?: PhoneInputOptions): () => void;
export function formatPhoneNumber(value: string, options?: PhoneInputOptions): string;
export function normalizePhoneNumber(value: string, options?: PhoneInputOptions): string | null;
export const phoneInputSource: string;
