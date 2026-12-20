import fs from 'node:fs';
import {compileGeometryRvm,geometryDocument} from './src/geometry-rvm-compiler.js';
const [input,optionsFile,outputBase]=process.argv.slice(2);
if(!input||!optionsFile||!outputBase){console.error('Usage: node scripts-geometry-export.mjs input.uxml options.json output-base');process.exit(2);}
const result=compileGeometryRvm(geometryDocument(fs.readFileSync(input,'utf8')),JSON.parse(fs.readFileSync(optionsFile,'utf8')));
fs.writeFileSync(outputBase+'.audit.json',JSON.stringify(result.audit,null,2));
if(result.rvm){fs.writeFileSync(outputBase+'.rvm',Buffer.from(result.rvm));fs.writeFileSync(outputBase+'.att',result.att);}
console.log(JSON.stringify({complete:result.audit.complete,counts:result.audit.counts,rvmBytes:result.rvm?.byteLength||0}));
if(!result.rvm)process.exitCode=1;
