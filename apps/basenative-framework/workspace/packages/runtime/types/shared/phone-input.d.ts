export interface PhoneInputOptions {
  country?: string;
}
export function bindPhoneInput(input: HTMLInputElement, options?: PhoneInputOptions): () => void;
export function formatPhoneNumber(value: string, options?: PhoneInputOptions): string;
export function normalizePhoneNumber(value: string, options?: PhoneInputOptions): string | null;
export const phoneInputSource: string;
