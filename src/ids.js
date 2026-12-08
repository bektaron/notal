// R1: id = YYYYMMDDTHHMMSSZ- + 4 chars of 0-9a-z. Clock and random source are parameters.
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function randomSuffix() {
  const buf = new Uint8Array(4);
  globalThis.crypto.getRandomValues(buf);
  let s = '';
  for (const b of buf) s += ALPHABET[b % 36];
  return s;
}

export function stamp(date) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return (
    p(date.getUTCFullYear(), 4) + p(date.getUTCMonth() + 1) + p(date.getUTCDate()) +
    'T' + p(date.getUTCHours()) + p(date.getUTCMinutes()) + p(date.getUTCSeconds()) + 'Z'
  );
}

// existing: Set or array of ids already in the store. Redraws until the id is new.
export function makeId({ clock = () => new Date(), random = randomSuffix } = {}, existing = []) {
  const taken = existing instanceof Set ? existing : new Set(existing);
  const prefix = stamp(clock());
  for (let i = 0; i < 100000; i++) {
    const id = prefix + '-' + random();
    if (!taken.has(id)) return id;
  }
  throw new Error('no free id');
}
