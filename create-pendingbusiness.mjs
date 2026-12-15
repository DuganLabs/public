#!/usr/bin/env node
// Create scaffolding for pendingbusiness-app on BaseNative 3.x

import { writeFileSync, mkdirSync, existsSync } from 'fs';

const dir = 'C:/Users/warre/chief/DuganLabs';
const appDir = `${dir}/apps/pendingbusiness/private`;
const siteDir = `${appDir}/workspace/apps/site`;

// Create directory structure if not present
if (!existsSync(siteDir)) {
  mkdirSync(siteDir, { recursive: true });
} else {
  console.log(`Directory ${siteDir} already exists`);
}

// Write package.json with BaseNative 3.x dependencies
writeFileSync(
  `${siteDir}/package.json`,
  JSON.stringify({
    name: '@pendingbusiness-app/site',
    version: '1.0.0',
    type: 'module',
    dependencies: {
      '@basenative/components': '^3.0.0',
      '@basenative/core': '^3.0.0'
    },
    devDependencies: {
      'eslint': '^8.57.0'
    }
  }, null, 2) + '\n'
);

console.log(`Created package.json at ${siteDir}/package.json`);

// Create basic index.html placeholder
writeFileSync(
  `${siteDir}/index.html`,
  `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>PendingBusiness App</title>
</head>
<body>
  <div id="root"></div>
</body>
</html>`
);

console.log(`Created index.html at ${siteDir}/index.html`);

// Create a basic .lintsrc for ds-lint baseline
writeFileSync(
  `${appDir}/.lintsrc`,
  JSON.stringify({
    rules: {
      'bn4-design-system-convention': 'strict',
      'base-native-via-bn-registry-only': true,
      'no-inline-css-or-js': false
    }
  }, null, 2) + '\n'
);

console.log(`Created .lintsrc at ${appDir}/.lintsrc`);

console.log('\nScaffolding complete for pendingbusiness-app on BaseNative 3.x');
