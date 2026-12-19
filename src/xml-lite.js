import { decodeXmlEntitiesOnce, stripLeadingBom } from './uxml-native-xml.js';

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;
const ATTRIBUTE = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

class XmlLiteNode {
  constructor(tagName, attributes = new Map()) {
    this.tagName = tagName;
    this.attributes = attributes;
    this.childNodes = [];
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  getElementsByTagName(name) {
    const hits = [];
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (typeof child === 'string') continue;
        if (child.tagName === name) hits.push(child);
        visit(child);
      }
    };
    visit(this);
    return hits;
  }

  get textContent() {
    return this.childNodes.map((child) => (typeof child === 'string' ? child : child.textContent)).join('');
  }
}

/**
 * Parses XML into the few read-only DOM methods the InputXML reader uses. The browser has DOMParser;
 * Node (the batch CLI and the tests) does not. Malformed XML is refused, never repaired.
 */
export function parseXmlLite(xmlText) {
  const text = stripLeadingBom(xmlText);
  const root = new XmlLiteNode('#document');
  const stack = [root];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (!match) throw new SyntaxError(`Invalid XML near character ${at}.`);
    const [, cdata, closeName, openName, rawAttributes, selfClosing, rawText] = match;
    const parent = stack[stack.length - 1];
    if (openName) {
      const attributes = new Map();
      for (const [, name, doubleQuoted, singleQuoted] of rawAttributes.matchAll(ATTRIBUTE)) {
        if (attributes.has(name)) throw new SyntaxError(`Invalid XML: duplicate attribute "${name}" in <${openName}>.`);
        attributes.set(name, decodeXmlEntitiesOnce(doubleQuoted ?? singleQuoted, `<${openName}>`));
      }
      if (parent === root && root.childNodes.length) throw new SyntaxError('Invalid XML: more than one root element.');
      const node = new XmlLiteNode(openName, attributes);
      parent.childNodes.push(node);
      if (!selfClosing) stack.push(node);
    } else if (closeName) {
      if (parent.tagName !== closeName) throw new SyntaxError(`Invalid XML: </${closeName}> does not close <${parent.tagName}>.`);
      stack.pop();
    } else if (cdata !== undefined || rawText !== undefined) {
      const value = cdata ?? decodeXmlEntitiesOnce(rawText, `<${parent.tagName}> text`);
      if (parent !== root) parent.childNodes.push(value);
      else if (value.trim()) throw new SyntaxError('Invalid XML: text outside the root element.');
    }
  }
  if (stack.length > 1) throw new SyntaxError(`Invalid XML: <${stack[stack.length - 1].tagName}> is not closed.`);
  if (!root.childNodes.length) throw new SyntaxError('Invalid XML: no root element.');
  return root;
}

/** DOMParser where there is one, otherwise the reader above. Throws on malformed XML either way. */
export function parseXmlDocument(xmlText) {
  if (typeof globalThis.DOMParser !== 'function') return parseXmlLite(xmlText);
  const doc = new globalThis.DOMParser().parseFromString(stripLeadingBom(xmlText), 'application/xml');
  const error = doc.querySelector('parsererror');
  if (error) throw new Error(`Invalid XML: ${error.textContent.slice(0, 220)}`);
  return doc;
}
