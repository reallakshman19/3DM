// Reads a UXML or JSON text as a geometry document. Apart from the compiler, so that a program that
// already has its geometry loads no UXML reader.
import {parseNativeUxmlXml} from './uxml-native-xml.js';
export function geometryDocument(text){
 const source=String(text).trim().replace(/^\uFEFF/,'');
 if(source.startsWith('<'))return parseNativeUxmlXml(source);
 const doc=JSON.parse(source);
 if(!Array.isArray(doc.components))throw Error('Geometry input requires components array');
 return doc;
}
