// Lets node resolve the api lib's extensionless TypeScript imports ('./timing-safe') so the REAL stripe.ts runs in tests.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !/\.[a-z]+$/.test(spec) && ctx.parentURL?.endsWith('.ts')) {
      const u = new URL(`${spec}.ts`, ctx.parentURL);
      if (existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true };
    }
    return next(spec, ctx);
  },
});
