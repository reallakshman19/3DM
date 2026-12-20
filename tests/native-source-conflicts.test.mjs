import fs from 'node:fs';
import assert from 'node:assert/strict';
import {geometryDocument,compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {nativeGeometryConflicts} from '../src/native-source-conflicts.js';
const source=geometryDocument(fs.readFileSync(new URL('../samples/WT01_C2.uxml',import.meta.url),'utf8'));
const c=source.components.find(x=>x.type==='PIPE'&&x.derived.engineeringGeometry.odMm>0),od=c.derived.engineeringGeometry.odMm;
for(const value of [od+' mm',od/1000+' m',od/25.4+' in']){const good=structuredClone(c);good.rawAttributes.odMm=value;assert.equal(nativeGeometryConflicts(good).filter(r=>r.field==='odMm').length,0);}
for(const value of ['1 mm','1 furlong',null,'not a dimension','1 in']){const bad=structuredClone(source);bad.components.find(x=>x.id===c.id).rawAttributes.odMm=value;const records=nativeGeometryConflicts(bad.components.find(x=>x.id===c.id));assert.ok(records.some(r=>r.field==='odMm'&&r.typedValue===od));const result=compileGeometryRvm(bad,{originMm:[0,0,0],roles:['physical'],profile:'hybrid',materialId:0});assert.ok(result.audit.sourceCoverage.rows.find(x=>x.uid===c.id).issues.some(x=>JSON.stringify(x).includes('Conflicting duplicate source field')));}
console.log('Actual original WT01 raw/typed conflict, explicit unknown, unit equivalence and native audit warning passed.');
