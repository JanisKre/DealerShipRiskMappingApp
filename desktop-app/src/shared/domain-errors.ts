/**
 * The errors of the analysis and the exports that the user reads. The main
 * process throws a code with parameters, the window translates it
 * (`errorReason` in renderer/lib/notify.ts, texts under
 * `common.domainErrors`). IPC carries only an error's message, so the code
 * travels in it, followed by an English sentence for the logs:
 *
 *   GEOCODE_NOT_FOUND {"address":"…"}: Address could not be resolved: …
 *
 * Portfolios keep these messages (`pendingErrors`), the older ones without a
 * code; `parseDomainError` recognises both.
 */

export const DOMAIN_ERROR_CODES = [
  /** No geocoder hit for the address. */
  "GEOCODE_NOT_FOUND",
  /** The address is a post-office box and names no site. */
  "ADDRESS_PO_BOX",
  /** The input has neither coordinates nor an address. */
  "NO_LOCATION",
  /** The inference process ended before it answered. */
  "DETECTOR_EXITED",
  /** The inference process did not answer in time. */
  "DETECTOR_TIMEOUT",
  /** The detection model could not be loaded. */
  "DETECTOR_LOAD_FAILED",
  /** The detector was shut down while it counted (model change, quit). */
  "DETECTOR_STOPPED",
  /** The step needs a vehicle detection model and none is installed. */
  "DETECTOR_MISSING",
  /** The stored count has no vehicle positions to compare. */
  "NO_VEHICLE_POSITIONS",
  /** The step needs the hail model and none is installed. */
  "HAIL_MODEL_MISSING",
  /** A hail model file is missing, damaged or of another format. */
  "HAIL_MODEL_INVALID",
  /** The hail engine's process ended before it answered. */
  "HAIL_ENGINE_STOPPED",
  /** The step reads the stored portfolio, and there is none. */
  "PORTFOLIO_NOT_SAVED",
  /** A service did not answer in time. */
  "SERVICE_TIMEOUT",
  /** A service could not be reached. */
  "SERVICE_UNREACHABLE",
  /** A service answered with an HTTP error status. */
  "SERVICE_FAILED",
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];
export type DomainErrorParams = Record<string, string>;

export interface ParsedDomainError {
  code: DomainErrorCode;
  params: DomainErrorParams;
}

/** A name or address in an error stays short: the store cuts messages. */
const PARAM_MAX = 200;

export function domainErrorMessage(
  code: DomainErrorCode,
  sentence: string,
  params: DomainErrorParams = {},
): string {
  const short = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [
      key,
      value.slice(0, PARAM_MAX),
    ]),
  );
  const json = Object.keys(short).length ? ` ${JSON.stringify(short)}` : "";
  return `${code}${json}: ${sentence}`;
}

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    sentence: string,
    params: DomainErrorParams = {},
  ) {
    super(domainErrorMessage(code, sentence, params));
    this.name = "DomainError";
  }
}

/** Messages of the HTTP client (`HttpRequestError`), read below. */
export const HTTP_TIMED_OUT = "HTTP request timed out";
export const HTTP_FAILED = "HTTP request failed";

/**
 * English texts without a code: what portfolios stored before the codes
 * existed, and the HTTP client's messages. The HTTP ones count only as the
 * whole message, because a service may add its own detail around them.
 */
const TEXTS: Array<[RegExp, DomainErrorCode, string?]> = [
  [/Address could not be resolved(?:: (.*))?/s, "GEOCODE_NOT_FOUND", "address"],
  [
    /Address is a post-office box and names no site(?:: (.*))?/s,
    "ADDRESS_PO_BOX",
    "address",
  ],
  [/No location for '(.*)' \(neither coordinates/s, "NO_LOCATION", "name"],
  [
    /Vehicle count failed \(model ([^)]*)\): .*(?:in time|within|timed out)/s,
    "DETECTOR_TIMEOUT",
    "model",
  ],
  [
    /Vehicle count failed \(model ([^)]*)\): .*(?:load|start)/s,
    "DETECTOR_LOAD_FAILED",
    "model",
  ],
  [/Vehicle count failed \(model ([^)]*)\)/, "DETECTOR_EXITED", "model"],
  [/A vehicle detection model is required/, "DETECTOR_MISSING"],
  [/The detection has no vehicle positions/, "NO_VEHICLE_POSITIONS"],
  [
    /The portfolio (?:to export is not saved|must be saved before)/,
    "PORTFOLIO_NOT_SAVED",
  ],
  [new RegExp(`^${HTTP_TIMED_OUT}$`), "SERVICE_TIMEOUT"],
  [new RegExp(`^${HTTP_FAILED}$`), "SERVICE_UNREACHABLE"],
  [new RegExp(`^${HTTP_FAILED} \\((\\d+)\\)$`), "SERVICE_FAILED", "status"],
];

const CODED = new RegExp(
  `(?<![A-Z_])(${DOMAIN_ERROR_CODES.join("|")})(?: (\\{(?:[^"}]|"(?:[^"\\\\]|\\\\.)*")*\\}))?: `,
);

function readParams(json: string | undefined): DomainErrorParams {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value !== "object" || value === null) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

/** The code and parameters in an error message; null for any other text. */
export function parseDomainError(message: string): ParsedDomainError | null {
  const text = message
    .replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, "")
    .trim();
  const coded = CODED.exec(text);
  if (coded)
    return {
      code: coded[1] as DomainErrorCode,
      params: readParams(coded[2]),
    };
  for (const [pattern, code, param] of TEXTS) {
    const match = pattern.exec(text);
    if (match)
      return {
        code,
        params: param && match[1] ? { [param]: match[1].trim() } : {},
      };
  }
  return null;
}

/** The address names no place the geocoder knows: the user corrects it. */
export function isAddressNotFound(message: string): boolean {
  return parseDomainError(message)?.code === "GEOCODE_NOT_FOUND";
}
