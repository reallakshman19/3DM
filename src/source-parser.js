import { parseInputXml } from './parser.js?v=bust-cache-4';
import { looksLikeNativeUxmlXml, stripLeadingBom } from './uxml-native-xml.js?v=bust-cache-4';
import { isUxmlDocument, parseUxmlText, unwrapUxmlDocument } from './uxml-parser.js?v=bust-cache-4';
import {
  looksLikeStagedJsonSource,
  parseStagedJsonSourceContract
} from './stagedjson-source-contract.js?v=bust-cache-4';

export function detectSourceType(text, filename = '') {
  const name = String(filename || '').trim().toLowerCase();
  const body = stripLeadingBom(text).trim();
  if (!body) return { kind: 'unknown', label: 'Unknown', transport: 'none' };

  if (body.startsWith('{') || body.startsWith('[')) {
    try {
      const json = JSON.parse(body);
      const isExplicitStagedSchema = Boolean(
        json && typeof json === 'object' && /^inputxml-managed-stage\//i.test(String(json.schema || ''))
      );
      const uxmlDoc = unwrapUxmlDocument(json);
      if (!isExplicitStagedSchema && isUxmlDocument(uxmlDoc)) {
        return { kind: 'uxml', label: 'UXML', transport: 'json' };
      }
      if (looksLikeStagedJsonSource(json)) {
        return { kind: 'stagedjson', label: 'stagedJson', transport: 'json' };
      }
      if (name.endsWith('.uxml') || name.endsWith('.uxml.json')) {
        return { kind: 'uxml', label: 'UXML', transport: 'json' };
      }
      return { kind: 'json', label: 'JSON', transport: 'json' };
    } catch {
      return { kind: 'json-invalid', label: 'Invalid JSON', transport: 'json' };
    }
  }

  if (body.startsWith('<')) {
    if (looksLikeNativeUxmlXml(body)) {
      return { kind: 'uxml', label: 'UXML', transport: 'xml' };
    }
    const headerSlice = body.slice(0, 8192);
    if (/(?:^|[\s>])<UXML(?:\s|>|\/>|$)/.test(headerSlice)) {
      return { kind: 'uxml', label: 'UXML', transport: 'xml' };
    }
    if (name.endsWith('.uxml') && !/<PIPINGELEMENT\b/i.test(headerSlice)) {
      return { kind: 'uxml', label: 'UXML', transport: 'xml' };
    }
    if (/^<(?:\?xml\b|!|\w+)/i.test(body)) {
      return { kind: 'inputxml', label: 'InputXML', transport: 'xml' };
    }
  }

  return { kind: 'unknown', label: 'Unknown', transport: 'text' };
}

export function parseMarkupSource(text, options = {}) {
  const detected = detectSourceType(text, options.filename || '');
  if (detected.kind === 'stagedjson') {
    const model = parseStagedJsonSourceContract(text, options);
    model.detectedSource = detected;
    return model;
  }
  if (detected.kind === 'uxml') {
    const model = parseUxmlText(text, { ...options, sourceTransport: detected.transport });
    model.detectedSource = detected;
    normalizeUxmlModelForExistingExporters(model);
    return model;
  }
  if (detected.kind === 'inputxml') {
    const model = parseInputXml(text, options);
    model.sourceKind = 'InputXML';
    model.detectedSource = detected;
    return model;
  }
  if (detected.kind === 'json-invalid') {
    throw new Error('Malformed JSON input: unable to parse model file.');
  }
  throw new Error(`Unsupported model source: ${detected.label}. Choose UXML or StagedJSON.`);
}

function normalizeUxmlModelForExistingExporters(model) {
  for (const element of model.elements || []) {
    const props = element.props || {};
    for (const key of ['bore', 'startBore', 'endBore', 'branchBore']) {
      const parsed = numericText(props[key]);
      if (parsed) {
        props[`${key}Raw`] = props[`${key}Raw`] || props[key];
        props[key] = parsed;
      }
    }
  }
  return model;
}

function numericText(value) {
  if (value && typeof value === 'object' && 'value' in value) value = value.value;
  const match = String(value ?? '').match(/-?\d+(?:\.\d+)?/);
  if (!match) return '';
  const n = Number(match[0]);
  return Number.isFinite(n) && n > 0 ? String(n) : '';
}
