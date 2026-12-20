// ASME B36.10 outside diameters (mm) keyed separately by imperial NPS and metric DN to avoid '20' (DN20 vs NPS 20) collisions.
export const ASME_NPS_OD_MM = Object.freeze({
  '0.5': 21.3, '1/2': 21.3,
  '0.75': 26.7, '3/4': 26.7,
  '1': 33.4,
  '1.25': 42.2, '1-1/4': 42.2,
  '1.5': 48.3, '1-1/2': 48.3,
  '2': 60.3,
  '2.5': 73.0, '2-1/2': 73.0,
  '3': 88.9,
  '4': 114.3,
  '5': 141.3,
  '6': 168.3,
  '8': 219.1,
  '10': 273.1,
  '12': 323.9,
  '14': 355.6,
  '16': 406.4,
  '18': 457.2,
  '20': 508.0,
  '24': 609.6
});

export const DN_OD_MM = Object.freeze({
  '15': 21.3,
  '20': 26.7,
  '25': 33.4,
  '32': 42.2,
  '40': 48.3,
  '50': 60.3,
  '65': 73.0,
  '80': 88.9,
  '100': 114.3,
  '125': 141.3,
  '150': 168.3,
  '200': 219.1,
  '250': 273.1,
  '300': 323.9,
  '350': 355.6,
  '400': 406.4,
  '450': 457.2,
  '500': 508.0,
  '600': 609.6
});

/**
 * Outside diameter (mm) of a pipe whose bore is given as text: "114.3", "114.3mm", "4in", "1-1/2\"".
 * Inches name a nominal size, not a measurement: NPS 4 is 114.3 mm across. Undefined when the size is not a standard one.
 */
export function pipeOdFromBoreMm(bore) {
  const text = String(bore?.value ?? bore ?? '').trim();
  const inches = /^([\d./-]+)\s*(?:in|inch|inches|")$/i.exec(text);
  if (inches) return ASME_NPS_OD_MM[inches[1]];
  const mm = /^(\d+(?:\.\d+)?)\s*(?:mm)?$/i.exec(text);
  return mm ? Number(mm[1]) : undefined;
}
