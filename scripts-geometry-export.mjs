import fs from 'node:fs';
import {compileGeometryRvm} from './src/geometry-rvm-compiler.js';
import {geometryDocument} from './src/geometry-document.js';
import {importGlbGeometry} from './src/geometry-glb-import.js';
const [input,optionsFile,outputBase]=process.argv.slice(2);
if(!input||!optionsFile||!outputBase){console.error('Usage: node scripts-geometry-export.mjs input.uxml options.json output-base');process.exit(2);}
const options=JSON.parse(fs.readFileSync(optionsFile,'utf8'));
const source=/\.glb$/i.test(input)?importGlbGeometry(fs.readFileSync(input),options.glbImport||{}):geometryDocument(fs.readFileSync(input,'utf8'));
const result=compileGeometryRvm(source,options);
fs.writeFileSync(outputBase+'.audit.json',JSON.stringify(result.audit,null,2));
if(result.rvm){fs.writeFileSync(outputBase+'.rvm',Buffer.from(result.rvm));fs.writeFileSync(outputBase+'.att',result.att);}
console.log(JSON.stringify({complete:result.audit.complete,counts:result.audit.counts,rvmBytes:result.rvm?.byteLength||0}));
if(!result.rvm)process.exitCode=1;
