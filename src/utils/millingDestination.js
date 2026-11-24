export const MILLING_DESTINATIONS = ['HPCO', 'VMC', 'First Farmers'];
export const DEFAULT_MILLING_DESTINATION = MILLING_DESTINATIONS[0];
export const MILLING_DESTINATION_MAX_LENGTH = 60;

// Keep in sync with the fallback API validator in server/lotValidation.js.
export function normalizeMillingDestination(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return null;

  const name = value.replace(/\p{Cc}/gu, (character) => /\s/u.test(character) ? ' ' : '')
    .replace(/\s+/gu, ' ').trim();
  if (name.length > MILLING_DESTINATION_MAX_LENGTH) return null;

  return MILLING_DESTINATIONS.find((preset) => preset.toLowerCase() === name.toLowerCase()) ?? name;
}
