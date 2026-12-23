/**
 * Addresses a tile server can never legitimately have: this computer
 * (loopback), link-local addresses (169.254.169.254 is the cloud metadata
 * service), unspecified, multicast and reserved ones. Private networks stay
 * allowed: a company WMS on the intranet is a normal setup.
 *
 * One rule for both sides: the settings and the window apply it to the
 * address in the template (`validateTileTemplate`), the main process also
 * to every address the server's name resolves to (custom-tile-fetch.ts).
 */

const DOTTED_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Bytes(address: string): number[] | null {
  const bytes = DOTTED_IPV4.exec(address)?.slice(1).map(Number);
  return bytes?.every((byte) => byte <= 255) ? bytes : null;
}

function isForbiddenIpv4([a, b]: readonly number[]): boolean {
  return (
    a === 0 || // "this network", 0.0.0.0
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local, cloud metadata
    a >= 224 // multicast and reserved
  );
}

/** The eight 16-bit groups of an IPv6 address; null when it is not one. */
function ipv6Groups(address: string): number[] | null {
  let text = address;
  // An IPv4 tail ("::ffff:127.0.0.1") is two groups.
  const tail = /^(.*:)(\d[\d.]*)$/.exec(text);
  if (tail?.[2].includes(".")) {
    const bytes = ipv4Bytes(tail[2]);
    if (!bytes) return null;
    const [a, b, c, d] = bytes;
    text = `${tail[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const [head, rest] = halves.map((half) =>
    half === "" ? [] : half.split(":"),
  );
  const missing = 8 - head.length - (rest?.length ?? 0);
  if (rest ? missing < 1 : missing !== 0) return null;
  const groups = [
    ...head,
    ...(rest ? [...Array<string>(missing).fill("0"), ...rest] : []),
  ];
  return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))
    ? groups.map((group) => Number.parseInt(group, 16))
    : null;
}

/** The IPv4 address an IPv6 address stands for, if it does. */
function embeddedIpv4(groups: readonly number[]): number[] | null {
  const bytesOf = (high: number, low: number): number[] => [
    high >> 8,
    high & 0xff,
    low >> 8,
    low & 0xff,
  ];
  const zero = (count: number): boolean =>
    groups.slice(0, count).every((group) => group === 0);
  const [g0, g1, g2, , , g5, g6, g7] = groups;
  // ::/96 (with :: and ::1 itself) and the mapped ::ffff:0:0/96.
  if (zero(5) && (g5 === 0 || g5 === 0xffff)) return bytesOf(g6, g7);
  // NAT64, 64:ff9b::/96.
  if (g0 === 0x64 && g1 === 0xff9b && groups.slice(2, 6).every((g) => g === 0))
    return bytesOf(g6, g7);
  // 6to4, 2002::/16.
  if (g0 === 0x2002) return bytesOf(g1, g2);
  return null;
}

/**
 * Whether `host` (the `hostname` of a URL, with or without brackets, or a
 * resolved address) must not be asked for tiles. Any other name passes: what
 * it resolves to is only known when it is looked up.
 */
export function isForbiddenTileHost(host: string): boolean {
  const name = host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost")) return true;
  if (name.includes(":")) {
    // Without the interface of a link-local address ("fe80::1%en0").
    const groups = ipv6Groups(name.split("%")[0]);
    if (!groups) return true;
    if ((groups[0] & 0xffc0) === 0xfe80) return true; // link-local
    if (groups[0] >= 0xff00) return true; // multicast
    const ipv4 = embeddedIpv4(groups);
    return ipv4 != null && isForbiddenIpv4(ipv4);
  }
  const ipv4 = ipv4Bytes(name);
  return ipv4 != null && isForbiddenIpv4(ipv4);
}
