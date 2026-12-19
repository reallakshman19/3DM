import {
  AXES_VERSION,
  UxmlAxesError,
  axesBlock,
  readAxes,
  toStored,
  problems
} from '../vendor/uxml-axes/uxml-axes.mjs';
import { LENGTH_UNIT_FACTORS } from './length-units.js';

export const SUPPORTED_UXML_SCHEMA_VERSIONS = Object.freeze(['uxml-topology-v1']);
export const SUPPORTED_UXML_PROFILES = Object.freeze(['UXML-TOPOLOGY-FULL']);

export const UXML_OBJECT_SECTIONS = Object.freeze({
  Header: 'header',
  Units: 'units',
  Adapter: 'adapter'
});

export const UXML_ARRAY_SECTIONS = Object.freeze({
  Sources: 'sources',
  Mappings: 'mappings',
  Pipelines: 'pipelines',
  Components: 'components',
  Anchors: 'anchors',
  Ports: 'ports',
  Segments: 'segments',
  Supports: 'supports',
  TopologyHints: 'topologyHints',
  RayEvidence: 'rayEvidence',
  LossContract: 'lossContract',
  Diagnostics: 'diagnostics'
});

const NAMED_XML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
});

function isValidXmlCodePoint(cp) {
  return (
    cp === 0x9 ||
    cp === 0xa ||
    cp === 0xd ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  );
}

/**
 * Decode XML character and predefined named entities in a single pass.
 * Throws on unknown entity names, malformed references, or unescaped `&`.
 */
export function decodeXmlEntitiesOnce(text, context = 'XML attribute') {
  const input = String(text ?? '');
  let out = '';
  let lastIndex = 0;

  for (let i = 0; i < input.length; i += 1) {
    if (input[i] !== '&') continue;
    const semi = input.indexOf(';', i + 1);
    if (semi === -1) {
      throw new SyntaxError(`Malformed XML entity in ${context}: missing terminating ';'`);
    }
    const ref = input.slice(i + 1, semi);
    if (!ref) {
      throw new SyntaxError(`Empty XML entity reference '&;' in ${context}`);
    }

    let decoded = null;
    if (ref[0] === '#') {
      let cp = NaN;
      if (ref[1] === 'x' || ref[1] === 'X') {
        const hex = ref.slice(2);
        if (!/^[0-9a-fA-F]+$/.test(hex)) {
          throw new SyntaxError(`Invalid hexadecimal XML character reference '&${ref};' in ${context}`);
        }
        cp = Number.parseInt(hex, 16);
      } else {
        const dec = ref.slice(1);
        if (!/^[0-9]+$/.test(dec)) {
          throw new SyntaxError(`Invalid decimal XML character reference '&${ref};' in ${context}`);
        }
        cp = Number.parseInt(dec, 10);
      }
      if (!Number.isInteger(cp) || !isValidXmlCodePoint(cp)) {
        throw new SyntaxError(`Illegal XML code point '&${ref};' in ${context}`);
      }
      decoded = String.fromCodePoint(cp);
    } else if (Object.prototype.hasOwnProperty.call(NAMED_XML_ENTITIES, ref)) {
      decoded = NAMED_XML_ENTITIES[ref];
    } else {
      throw new SyntaxError(`Unsupported XML entity '&${ref};' in ${context}`);
    }

    out += input.slice(lastIndex, i) + decoded;
    i = semi;
    lastIndex = semi + 1;
  }

  return out + input.slice(lastIndex);
}

export function stripLeadingBom(text) {
  const str = String(text ?? '');
  return str.charCodeAt(0) === 0xfeff ? str.slice(1) : str;
}

function skipWs(text, pos) {
  let i = pos;
  while (i < text.length) {
    const ch = text.charCodeAt(i);
    if (ch === 0x20 || ch === 0x9 || ch === 0xa || ch === 0xd) i += 1;
    else break;
  }
  return i;
}

function parseXmlDeclaration(text, pos) {
  const end = text.indexOf('?>', pos + 2);
  if (end === -1) {
    throw new SyntaxError('Malformed XML declaration: missing closing "?>"');
  }
  const inner = text.slice(pos + 2, end);
  if (!/^xml\s+[\s\S]*$/.test(inner)) {
    throw new SyntaxError('Malformed or unsupported XML declaration in native UXML (expected <?xml version="..."?>)');
  }
  const declAttrs = parseTagAttributes(inner.slice(3), '<?xml?>');
  if (!declAttrs.version) {
    throw new SyntaxError('Malformed XML declaration: missing required version attribute');
  }
  return end + 2;
}

function skipComment(text, pos) {
  const end = text.indexOf('-->', pos + 4);
  if (end === -1) {
    throw new SyntaxError('Malformed XML comment: missing closing "-->"');
  }
  const inner = text.slice(pos + 4, end);
  if (inner.includes('--')) {
    throw new SyntaxError('Malformed XML comment: "--" is not permitted inside comments');
  }
  return end + 3;
}

function parseTagAttributes(raw, tagName) {
  const attrs = {};
  const len = raw.length;
  let i = 0;

  while (i < len) {
    i = skipWs(raw, i);
    if (i >= len) break;

    const nameStart = i;
    while (i < len && /[A-Za-z0-9_.:-]/.test(raw[i])) i += 1;
    const name = raw.slice(nameStart, i);
    if (!name || !/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) {
      throw new SyntaxError(`Malformed XML attribute name in <${tagName}>`);
    }
    if (Object.prototype.hasOwnProperty.call(attrs, name)) {
      throw new SyntaxError(`Duplicate XML attribute "${name}" in <${tagName}>`);
    }

    i = skipWs(raw, i);
    if (raw[i] !== '=') {
      throw new SyntaxError(`Malformed XML attribute "${name}" in <${tagName}>: expected '='`);
    }
    i = skipWs(raw, i + 1);

    const quote = raw[i];
    if (quote !== '"' && quote !== "'") {
      throw new SyntaxError(`Malformed XML attribute "${name}" in <${tagName}>: expected quoted value`);
    }
    i += 1;
    const valStart = i;
    while (i < len && raw[i] !== quote) {
      if (raw[i] === '<') {
        throw new SyntaxError(`Unescaped '<' in XML attribute "${name}" of <${tagName}>`);
      }
      i += 1;
    }
    if (i >= len) {
      throw new SyntaxError(`Unterminated XML attribute "${name}" in <${tagName}>`);
    }
    const rawVal = raw.slice(valStart, i);
    i += 1;

    if (i < len && !/\s/.test(raw[i])) {
      throw new SyntaxError(`Missing whitespace after attribute "${name}" in <${tagName}>`);
    }

    attrs[name] = decodeXmlEntitiesOnce(rawVal, `<${tagName} ${name}>`);
  }

  return attrs;
}

/**
 * Find the end '>' of an opening/self-closing tag starting at '<' (`pos`),
 * respecting quoted attribute boundaries.
 */
function readStartTagToken(text, pos) {
  let i = pos + 1;
  const len = text.length;
  while (i < len && /[A-Za-z0-9_.:-]/.test(text[i])) i += 1;
  const name = text.slice(pos + 1, i);
  if (!name || !/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) {
    throw new SyntaxError(`Malformed XML start tag near offset ${pos}`);
  }
  if (i < len && !/[\s/>]/.test(text[i])) {
    throw new SyntaxError(`Malformed XML tag name near <${name}`);
  }

  const attrStart = i;
  let quote = null;
  while (i < len) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '<') {
        throw new SyntaxError(`Unescaped '<' inside attribute of <${name}>`);
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === '<') {
      throw new SyntaxError(`Unexpected '<' inside tag header <${name}>`);
    }
    if (ch === '>') {
      let selfClosing = false;
      let attrEnd = i;
      if (text[i - 1] === '/' && i - 1 >= attrStart) {
        selfClosing = true;
        attrEnd = i - 1;
      }
      const attrRaw = text.slice(attrStart, attrEnd);
      if (attrRaw.trim() && !/^\s/.test(attrRaw)) {
        throw new SyntaxError(`Missing whitespace before attributes in <${name}>`);
      }
      return {
        name,
        attrs: parseTagAttributes(attrRaw, name),
        selfClosing,
        nextPos: i + 1
      };
    }
    i += 1;
  }

  throw new SyntaxError(`Unterminated XML start tag <${name}>`);
}

function readEndTagToken(text, pos) {
  let i = pos + 2;
  const len = text.length;
  while (i < len && /[A-Za-z0-9_.:-]/.test(text[i])) i += 1;
  const name = text.slice(pos + 2, i);
  if (!name || !/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) {
    throw new SyntaxError(`Malformed XML end tag near offset ${pos}`);
  }
  i = skipWs(text, i);
  if (text[i] !== '>') {
    throw new SyntaxError(`Malformed XML end tag </${name}>`);
  }
  return { name, nextPos: i + 1 };
}

function scanPrologToRoot(rawText) {
  const text = stripLeadingBom(rawText);
  let pos = skipWs(text, 0);
  let seenXmlDecl = false;

  while (pos < text.length) {
    if (text.startsWith('<?', pos)) {
      if (seenXmlDecl) return { error: 'Duplicate XML declaration in native UXML' };
      try {
        pos = parseXmlDeclaration(text, pos);
      } catch (err) {
        return { error: err.message };
      }
      seenXmlDecl = true;
      pos = skipWs(text, pos);
      continue;
    }
    if (text.startsWith('<!--', pos)) {
      try {
        pos = skipComment(text, pos);
      } catch (err) {
        return { error: err.message };
      }
      pos = skipWs(text, pos);
      continue;
    }
    break;
  }

  return { text, rootPos: pos };
}

export function looksLikeNativeUxmlXml(rawText) {
  const stripped = stripLeadingBom(rawText).trimStart();
  if (!stripped.startsWith('<')) return false;
  const scanned = scanPrologToRoot(stripped);
  if (scanned.error) return false;
  const rest = scanned.text.slice(scanned.rootPos);
  return /^<UXML(?:\s|>|\/>)/.test(rest);
}

function parseJsonPayload(jsonText, context) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new SyntaxError(`Malformed JSON payload in ${context}: ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new SyntaxError(`Expected JSON object payload in ${context}`);
  }
  return parsed;
}

function readObjectSectionPayload(tagName, attrs) {
  if (Object.prototype.hasOwnProperty.call(attrs, 'data')) {
    return parseJsonPayload(attrs.data, `<${tagName} data="...">`);
  }
  const entries = Object.entries(attrs);
  return entries.length ? Object.fromEntries(entries) : null;
}

/**
 * Parse CAD-editor native UXML XML stream (<UXML schemaVersion="uxml-topology-v1" ...>)
 * strictly as data into a normalized plain JS UXML topology document.
 */
export function parseNativeUxmlXml(rawText) {
  const source = stripLeadingBom(rawText);
  if (!source.trim()) {
    throw new SyntaxError('Empty native UXML document');
  }

  const len = source.length;
  let pos = skipWs(source, 0);
  let seenXmlDecl = false;
  let rootTagSeen = false;
  let rootClosed = false;

  const doc = {
    schemaVersion: '',
    profile: '',
    header: null,
    units: null,
    adapter: null,
    sources: [],
    mappings: [],
    pipelines: [],
    components: [],
    anchors: [],
    ports: [],
    segments: [],
    supports: [],
    topologyHints: [],
    rayEvidence: [],
    lossContract: [],
    diagnostics: []
  };

  const stack = [];
  const seenObjectSections = new Set();
  const seenArraySections = new Set();

  while (pos < len) {
    const ch = source[pos];
    if (ch !== '<') {
      const nextTag = source.indexOf('<', pos);
      const between = nextTag === -1 ? source.slice(pos) : source.slice(pos, nextTag);
      if (between.trim()) {
        throw new SyntaxError(
          rootClosed
            ? `Unexpected trailing content after </UXML>: "${between.trim().slice(0, 40)}"`
            : `Unexpected character data outside UXML elements: "${between.trim().slice(0, 40)}"`
        );
      }
      pos = nextTag === -1 ? len : nextTag;
      continue;
    }

    if (source.startsWith('<!--', pos)) {
      pos = skipComment(source, pos);
      continue;
    }

    if (source.startsWith('<?', pos)) {
      if (rootTagSeen || seenXmlDecl) {
        throw new SyntaxError('XML processing instructions are only permitted once before <UXML>');
      }
      pos = parseXmlDeclaration(source, pos);
      seenXmlDecl = true;
      continue;
    }

    if (source.startsWith('<!', pos)) {
      if (/^<!DOCTYPE\b/i.test(source.slice(pos))) {
        throw new SyntaxError('DTD <!DOCTYPE> declarations are forbidden in native UXML');
      }
      if (/^<!ENTITY\b/i.test(source.slice(pos))) {
        throw new SyntaxError('External or internal <!ENTITY> declarations are forbidden in native UXML');
      }
      if (source.startsWith('<![CDATA[', pos)) {
        throw new SyntaxError('CDATA sections are not supported in native UXML');
      }
      throw new SyntaxError('XML declaration constructs (<!...>) are forbidden in native UXML');
    }

    if (source.startsWith('</', pos)) {
      const endTok = readEndTagToken(source, pos);
      pos = endTok.nextPos;
      const top = stack.pop();
      if (!top || top !== endTok.name) {
        throw new SyntaxError(
          top
            ? `Malformed UXML: expected closing tag </${top}>, got </${endTok.name}>`
            : `Malformed UXML: unexpected closing tag </${endTok.name}>`
        );
      }
      if (endTok.name === 'UXML') {
        rootClosed = true;
      }
      continue;
    }

    if (rootClosed) {
      throw new SyntaxError('Unexpected element after closing </UXML>');
    }

    const tok = readStartTagToken(source, pos);
    pos = tok.nextPos;

    if (!rootTagSeen) {
      if (tok.name !== 'UXML') {
        throw new SyntaxError(`Unsupported XML root <${tok.name}>: expected <UXML>`);
      }
      rootTagSeen = true;
      const schemaVersion = tok.attrs.schemaVersion || '';
      if (!SUPPORTED_UXML_SCHEMA_VERSIONS.includes(schemaVersion)) {
        throw new SyntaxError(
          schemaVersion
            ? `Unsupported UXML schemaVersion "${schemaVersion}" (expected ${SUPPORTED_UXML_SCHEMA_VERSIONS.join(', ')})`
            : 'Missing required schemaVersion attribute on <UXML>'
        );
      }
      const hasProfile = Object.prototype.hasOwnProperty.call(tok.attrs, 'profile');
      const profile = hasProfile ? tok.attrs.profile : '';
      if (!profile || !SUPPORTED_UXML_PROFILES.includes(profile)) {
        throw new SyntaxError(
          profile
            ? `Unsupported UXML profile "${profile}" (expected ${SUPPORTED_UXML_PROFILES.join(', ')})`
            : 'Missing required profile attribute on <UXML>'
        );
      }
      doc.schemaVersion = schemaVersion;
      doc.profile = profile;
      if (tok.selfClosing) {
        rootClosed = true;
      } else {
        stack.push('UXML');
      }
      continue;
    }

    const parent = stack[stack.length - 1];
    if (parent === 'UXML') {
      if (Object.prototype.hasOwnProperty.call(UXML_OBJECT_SECTIONS, tok.name)) {
        const key = UXML_OBJECT_SECTIONS[tok.name];
        if (seenObjectSections.has(tok.name)) {
          throw new SyntaxError(`Duplicate <${tok.name}> section in native UXML`);
        }
        seenObjectSections.add(tok.name);
        const payload = readObjectSectionPayload(tok.name, tok.attrs);
        if (payload) doc[key] = payload;
        if (!tok.selfClosing) {
          stack.push(tok.name);
        }
        continue;
      }

      if (Object.prototype.hasOwnProperty.call(UXML_ARRAY_SECTIONS, tok.name)) {
        if (seenArraySections.has(tok.name)) {
          throw new SyntaxError(`Duplicate <${tok.name}> section in native UXML`);
        }
        seenArraySections.add(tok.name);
        if (!tok.selfClosing) {
          stack.push(tok.name);
        }
        continue;
      }

      throw new SyntaxError(`Unsupported section <${tok.name}> inside <UXML>`);
    }

    if (Object.prototype.hasOwnProperty.call(UXML_ARRAY_SECTIONS, parent)) {
      if (tok.name !== 'Item') {
        throw new SyntaxError(`Unexpected element <${tok.name}> inside <${parent}>: expected <Item data="..."/>`);
      }
      if (!Object.prototype.hasOwnProperty.call(tok.attrs, 'data')) {
        throw new SyntaxError(`Missing required "data" attribute on <Item> inside <${parent}>`);
      }
      const key = UXML_ARRAY_SECTIONS[parent];
      const itemIndex = doc[key].length;
      doc[key].push(parseJsonPayload(tok.attrs.data, `<${parent}><Item[${itemIndex}]>`));
      if (!tok.selfClosing) {
        stack.push('Item');
      }
      continue;
    }

    throw new SyntaxError(`Unexpected child element <${tok.name}> inside <${parent}>`);
  }

  if (!rootTagSeen) {
    throw new SyntaxError('Missing <UXML> root element');
  }
  if (stack.length > 0 || !rootClosed) {
    throw new SyntaxError(`Malformed UXML: unclosed element(s) ${stack.map((t) => `<${t}>`).join(', ')}`);
  }

  return doc;
}

function cloneJsonValue(value) {
  return JSON.parse(JSON.stringify(value));
}

function escapeXmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function turnVectorWithUp(value, up) {
  if (!value) return value;
  if (Array.isArray(value) && value.length >= 3) {
    const x = Number(value[0]);
    const y = Number(value[1]);
    const z = Number(value[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      const turned = toStored({ x, y, z }, up);
      return [turned.x, turned.y, turned.z, ...value.slice(3)];
    }
    return value;
  }
  if (typeof value === 'object') {
    const x = Number(value.x ?? value.X);
    const y = Number(value.y ?? value.Y);
    const z = Number(value.z ?? value.Z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return toStored({ x, y, z }, up);
    }
  }
  return value;
}

/**
 * Ensures doc satisfies uxml-axes/1 write rules without modifying existing header.axes,
 * unknown header fields, or unknown support kinds (such as LIMITSTOP / HANGER).
 */
export function prepareUxmlDocumentForAxesWrite(doc, options = {}) {
  if (!doc || typeof doc !== 'object') {
    throw new Error('Invalid UXML document: expected object.');
  }
  const out = cloneJsonValue(doc);
  const axesInfo = readAxes(out);
  if (!axesInfo.stated) {
    const baseHeader = out.header && typeof out.header === 'object' && !Array.isArray(out.header)
      ? out.header
      : {};
    out.header = {
      ...baseHeader,
      axes: options.axesBlock || axesBlock(options.format || 'UXML without axes', '+Z', options.plantNorth ?? null)
    };
  }
  storeCoordinatesInMm(out);
  return out;
}

/**
 * header.axes promises millimetres. Points of a document in another unit are converted; lengths and
 * bores keep their numbers, with the unit they were in written out, because they used to inherit it.
 */
function storeCoordinatesInMm(doc) {
  const stated = String(doc.units?.coordinates ?? '').trim();
  if (!stated) return;
  const factor = LENGTH_UNIT_FACTORS[stated.toUpperCase()];
  if (!factor) throw new Error(`Unsupported unit "${stated}" in Units.coordinates.`);
  if (factor === 1) return;
  for (const item of [...(doc.anchors || []), ...(doc.ports || [])]) {
    const { point } = item || {};
    if (Array.isArray(point)) item.point = point.map((value) => Number(value) * factor);
    else if (point && typeof point === 'object') {
      item.point = { ...point, x: Number(point.x) * factor, y: Number(point.y) * factor, z: Number(point.z) * factor };
    }
  }
  doc.units = { ...doc.units, coordinates: 'MM', length: doc.units.length || stated, bore: doc.units.bore || stated };
}

/**
 * Turns all UXML coordinates and direction vectors from source vertical axis ('+Y' or '+Z')
 * into canonical stored axes ('+Z' up, X/Y level, mm) and records header.axes.
 */
export function convertSourceTopologyToStoredUxml(doc, options = {}) {
  if (!doc || typeof doc !== 'object') {
    throw new Error('Invalid UXML topology document: expected object.');
  }
  const up = options.up || doc?.header?.axes?.source?.up || '+Z';
  const format = options.format || doc?.header?.axes?.source?.format || doc?.header?.createdBy || 'UXML';
  const plantNorth = options.plantNorth !== undefined ? options.plantNorth : (doc?.header?.axes?.source?.plantNorth ?? null);
  const block = axesBlock(format, up, plantNorth);
  const out = cloneJsonValue(doc);
  const baseHeader = out.header && typeof out.header === 'object' && !Array.isArray(out.header)
    ? out.header
    : {};
  out.header = { ...baseHeader, axes: block };
  out.schemaVersion = out.schemaVersion || SUPPORTED_UXML_SCHEMA_VERSIONS[0];
  out.profile = out.profile || SUPPORTED_UXML_PROFILES[0];

  for (const anchor of out.anchors || []) {
    if (anchor && anchor.point) anchor.point = turnVectorWithUp(anchor.point, up);
  }
  for (const port of out.ports || []) {
    if (!port || typeof port !== 'object') continue;
    if (port.point) port.point = turnVectorWithUp(port.point, up);
    if (port.direction) port.direction = turnVectorWithUp(port.direction, up);
    if (port.normal) port.normal = turnVectorWithUp(port.normal, up);
  }
  for (const comp of out.components || []) {
    if (!comp || typeof comp !== 'object') continue;
    for (const key of ['direction', 'axisVector', 'operatorDir', 'branchDirection']) {
      if (comp[key]) comp[key] = turnVectorWithUp(comp[key], up);
    }
    const eng = comp.derived?.engineeringGeometry;
    if (eng && typeof eng === 'object') {
      for (const key of ['operatorDir', 'branchDirection', 'bendNormal']) {
        if (eng[key]) eng[key] = turnVectorWithUp(eng[key], up);
      }
    }
  }
  for (const sup of out.supports || []) {
    if (!sup || typeof sup !== 'object') continue;
    const rows = [sup.restraint, ...(sup.restraint?.additionalRestraints || []), ...(sup.restraints || [])];
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue;
      if (r.vector) r.vector = turnVectorWithUp(r.vector, up);
      if (r.reference) r.reference = turnVectorWithUp(r.reference, up);
    }
  }

  return out;
}

/**
 * Serializes a uxml-topology-v1 document back to native <UXML> XML while enforcing
 * uxml-axes/1 header.axes persistence and lossless section preservation.
 */
export function serializeNativeUxmlXml(doc, options = {}) {
  const prepared = prepareUxmlDocumentForAxesWrite(doc, options);
  const schemaVersion = String(prepared.schemaVersion || SUPPORTED_UXML_SCHEMA_VERSIONS[0]);
  const profile = String(prepared.profile || SUPPORTED_UXML_PROFILES[0]);
  if (!SUPPORTED_UXML_SCHEMA_VERSIONS.includes(schemaVersion)) {
    throw new SyntaxError(`Unsupported UXML schemaVersion "${schemaVersion}" for native XML export`);
  }
  if (!SUPPORTED_UXML_PROFILES.includes(profile)) {
    throw new SyntaxError(`Unsupported UXML profile "${profile}" for native XML export`);
  }

  const lines = [`<UXML schemaVersion="${escapeXmlAttr(schemaVersion)}" profile="${escapeXmlAttr(profile)}">`];
  for (const [tagName, key] of Object.entries(UXML_OBJECT_SECTIONS)) {
    if (prepared[key] && typeof prepared[key] === 'object') {
      lines.push(`  <${tagName} data="${escapeXmlAttr(JSON.stringify(prepared[key]))}"/>`);
    }
  }
  for (const [tagName, key] of Object.entries(UXML_ARRAY_SECTIONS)) {
    const arr = Array.isArray(prepared[key]) ? prepared[key] : [];
    if (!arr.length) {
      lines.push(`  <${tagName}></${tagName}>`);
    } else {
      lines.push(`  <${tagName}>`);
      for (const item of arr) {
        lines.push(`    <Item data="${escapeXmlAttr(JSON.stringify(item))}"/>`);
      }
      lines.push(`  </${tagName}>`);
    }
  }
  lines.push('</UXML>');
  return lines.join('\n');
}

export { AXES_VERSION, UxmlAxesError, axesBlock, readAxes, toStored, problems };
