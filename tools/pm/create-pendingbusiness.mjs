#!/usr/bin/env node
// Create pendingbusiness-app on BaseNative 3.x scaffolding

import { writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Repo root: DUGANLABS_REPO if set, otherwise derived from this script's location.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = process.env.DUGANLABS_REPO || repoRoot;
const basePath = path.join(dir, 'apps/pendingbusiness/private');

console.log('Creating pendingbusiness-app on BaseNative 3.x scaffolding...\n');

// Create workspace directory structure
const workspacePath = path.join(basePath, 'workspace');
const appsPath = path.join(workspacePath, 'apps');
const sitePath = path.join(appsPath, 'site');

// Ensure directories exist
try {
  mkdirSync(sitePath, { recursive: true });
  console.log('OK: Created workspace/app/site directory structure');
} catch (e) {
  console.log(`WARNING: Could not create directories: ${e.message}`);
}

// Create base site package.json with BaseNative dependencies
const sitePkg = `
{
  "name": "@pendingbusiness-app/site",
  "version": "1.0.0",
  "type": "module",
  "dependencies": {
    "@basenative/components": "^3.0.0",
    "@basenative/core": "^3.0.0"
  },
  "devDependencies": {
    "eslint": "^8.57.0"
  }
}
`;

try {
  writeFileSync(path.join(sitePath, 'package.json'), sitePkg);
  console.log('OK: Created site/package.json with BaseNative 3.x dependencies');
} catch (e) {
  console.log(`ERROR writing package.json: ${e.message}`);
}

// Create basic site index.html placeholder
const indexHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Pending Business App</title>
</head>
<body>
  <script type="module" src="/index.js"></script>
</body>
</html>`;

try {
  writeFileSync(path.join(sitePath, 'index.html'), indexHtml);
  console.log('OK: Created site/index.html placeholder');
} catch (e) {
  console.log(`ERROR writing index.html: ${e.message}`);
}

// Create index.js entry point
const indexPath = path.join(sitePath, 'index.js');
const indexJs = `import { render } from '/src/render.js';
import styles from '/src/styles.css';

document.addEventListener('DOMContentLoaded', () => {
  render();
});
`;

try {
  writeFileSync(indexPath, indexJs);
  console.log('OK: Created site/index.js entry point');
} catch (e) {
  console.log(`ERROR writing index.js: ${e.message}`);
}

console.log('\n--- pendingbusiness-app creation summary ---');
console.log('Status: CREATED');
console.log('- Workspace structure at apps/pendingbusiness/private/workspace/');
console.log('- Site app with BaseNative 3.x dependencies');
console.log('- Next: migrate T4BS-Game to this scaffolding or create custom brief');

export {};
