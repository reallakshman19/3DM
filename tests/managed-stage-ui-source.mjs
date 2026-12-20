import fs from 'node:fs';

/** The managed-stage workflow panel: the controller and the modules it is split into. */
export const MANAGED_STAGE_UI_FILES = Object.freeze([
  'src/managed-stage-json-ui-controller.js',
  ...fs.readdirSync(new URL('../src/', import.meta.url))
    .filter((name) => /^managed-stage-ui-.*\.js$/.test(name))
    .map((name) => `src/${name}`)
]);

/** All of its source text, for the tests that check what the panel does or does not contain. */
export const managedStageUiSource = MANAGED_STAGE_UI_FILES
  .map((file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
  .join('\n');
