/** Public route projection consumed by the GreenPut workspace allocator. */
export const TENANT_EXPERIENCES: Readonly<
  Record<string, { readonly routes: readonly { readonly hostname: string }[] }>
>;
