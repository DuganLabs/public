/** The scoped icon reset stylesheet (`reset.css`) as a string, for inlining via `criticalCss`. */
export const iconResetCss: string;

/** Frozen map of icon names to their SVG markup strings (Workers-safe). */
export const icons: Readonly<Record<string, string>>;

/** Look up an icon SVG markup string by name. */
export function getIcon(name: string): string | undefined;
