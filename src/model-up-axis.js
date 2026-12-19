/**
 * The one answer to "which way is up" for a parsed model.
 *
 * A UXML always stores Z up (contract uxml-axes/1). An InputXML keeps the axes of its own file, which
 * the parser reads from NORTH into model.verticalAxis. Supports never decide it: a restraint along Z
 * says nothing about the vertical axis of the plant.
 */
export function modelUpAxis(model) {
  if (String(model?.sourceKind || '').toUpperCase() === 'UXML') return '+Z';
  return model?.verticalAxis === '+Z' ? '+Z' : '+Y';
}

export function modelUpVector(model) {
  return modelUpAxis(model) === '+Z' ? [0, 0, 1] : [0, 1, 0];
}
