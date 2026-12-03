export enum IdempotencyRequestType {
  ManualVisibilityScan = "MANUAL_VISIBILITY_SCAN"
};

interface IdempotencyState {
  paramsFingerprint: string,
  idempotencyKey: string,
}

function getLocalStorageKey(
  requestType: IdempotencyRequestType,
  identifiers: Array<string | undefined>,
): string {
  const flatIds = identifiers.filter(id => !!id).sort().join('-');
  return `${requestType.toString()}:${flatIds}`;
}

function canonicalize(obj: unknown): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(canonicalize).join(',') + ']';
  }

  const record = obj as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const pairs = sortedKeys
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`);

  return '{' + pairs.join(',') + '}';
}

async function sha256(message: string): Promise<string> {
  // 1. Encode the string into a Uint8Array
  const msgBuffer = new TextEncoder().encode(message);

  // 2. Hash the message (returns an ArrayBuffer)
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);

  // 3. Convert the buffer to a hex string (matching Node's .digest("hex"))
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getIdempotencyState(
  requestType: IdempotencyRequestType,
  identifiers: Array<string | undefined>,
  params?: Record<string, unknown>
): Promise<IdempotencyState> {
  // Sort params +   // Hash params into fingerprint
  const normalizedParams = canonicalize(params)
  const fingerprint = await sha256(normalizedParams);

  // Create localStorage key = requestType.toString():combined identifiers
  const localStorageKey = getLocalStorageKey(requestType, identifiers);

  // Read value o from localStorage
  const value = localStorage.getItem(localStorageKey);

  const persistAndReturn = (fingerprint: string) => {
    const newValue = {
      paramsFingerprint: fingerprint,
      idempotencyKey: crypto.randomUUID(),
    };
    localStorage.setItem(localStorageKey, JSON.stringify(newValue));
    return newValue;
  }

  if (!value) {
    return persistAndReturn(fingerprint);
  }

  const valueJson = JSON.parse(value) as IdempotencyState;
  if (valueJson.paramsFingerprint !== fingerprint) {
    return persistAndReturn(fingerprint);
  }

  return valueJson;
}

export function clearIdempotencyState(
  requestType: IdempotencyRequestType,
  identifiers: Array<string | undefined>,
): void {
  const localStorageKey = getLocalStorageKey(requestType, identifiers);
  localStorage.removeItem(localStorageKey);
}