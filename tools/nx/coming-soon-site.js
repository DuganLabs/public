// Local Nx plugin: every apps/<name>/content.json is a standard coming-soon site.
// Infers its check/build/serve/deploy targets so the 11 site project.json files
// only carry identity (name, tags, implicitDependencies). Values in a project.json
// still win, so a site can override any target.
// Build inputs come from nx.json targetDefaults (production, ^production).
const { dirname, basename } = require('node:path');

/** @type {import('nx/src/project-graph/plugins').CreateNodes} */
exports.createNodes = [
  '{apps/*,apps/*/www}/content.json',
  async (files) =>
    files.map((file) => {
      const root = dirname(file);
      const name = basename(root) === 'www' ? basename(dirname(root)) : basename(root);
      return [
        file,
        {
          projects: {
            [root]: {
              targets: {
                check: {
                  executor: 'nx:run-commands',
                  cache: true,
                  inputs: [
                    '{projectRoot}/content.json',
                    '{workspaceRoot}/libs/coming-soon/src/content.js',
                    '{workspaceRoot}/tools/scripts/check-content.mjs',
                  ],
                  options: { command: `node tools/scripts/check-content.mjs ${root}/content.json` },
                },
                build: {
                  executor: 'nx:run-commands',
                  cache: true,
                  dependsOn: ['check'],
                  outputs: [`{workspaceRoot}/dist/apps/${name}`],
                  options: { command: `node tools/deploy/build-worker.mjs ${name}` },
                },
                serve: {
                  executor: 'nx:run-commands',
                  continuous: true,
                  options: {
                    command: `pnpm exec wrangler dev -c ${root}/wrangler.toml -c services/leads/wrangler.toml --persist-to .wrangler/state`,
                  },
                },
                deploy: {
                  executor: 'nx:run-commands',
                  dependsOn: ['build'],
                  options: { command: `bash tools/deploy/deploy.sh ${name} {args.stage}`, args: '--stage=staging' },
                },
              },
            },
          },
        },
      ];
    }),
];
