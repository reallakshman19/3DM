import assert from 'node:assert/strict';
import fs from 'node:fs';
import { managedStageUiSource } from './managed-stage-ui-source.mjs';

const appSource = fs.readFileSync('src/app.js', 'utf8');
const sampleController = fs.readFileSync('src/managed-stage-bm-cii-json-sample-controller.js', 'utf8');
const managedController = managedStageUiSource;

assert.match(appSource, /3DMarkupViewerApi\.v1/);
assert.match(appSource, /__THREED_MARKUP_VIEWER__/);
assert.match(appSource, /__viewerApi/);
assert.match(appSource, /__3D_MARKUP_VIEWER_RUNTIME__/);
assert.match(appSource, /setModelRoot\(root, options = \{\}\)/);
assert.match(appSource, /clearModelRoot\(\)/);
assert.match(appSource, /getModelRoot\(\)/);
assert.match(appSource, /selectObject\(target\)/);
assert.match(appSource, /viewer:model-loaded/);

assert.match(sampleController, /ManagedStageBmCiiJsonSampleController\.v/);
assert.match(managedController, /api\?\.setModelRoot/);
assert.match(managedController, /showManagedStagePreview/);
assert.match(managedController, /clearManagedStagePreview/);

console.log('managed-stage viewer API bridge exposes setModelRoot and selectObject for bundled JSON preview');
