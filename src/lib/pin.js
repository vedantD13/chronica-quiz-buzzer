/**
 * Generates a 6-digit numeric PIN not present in existingPins.
 */
export function generateUniqueSixDigitPin(existingPins = new Set()) {
  const existing = existingPins instanceof Set ? existingPins : new Set(existingPins);

  for (let attempt = 0; attempt < 200; attempt += 1) {
    let value;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      value = 100000 + (buf[0] % 900000);
    } else {
      value = 100000 + Math.floor(Math.random() * 900000);
    }
    const pin = String(value);
    if (!existing.has(pin)) {
      return pin;
    }
  }

  throw new Error('Unable to generate a unique 6-digit PIN.');
}

export function isValidSixDigitPin(pin) {
  return typeof pin === 'string' && /^[0-9]{6}$/.test(pin.trim());
}
