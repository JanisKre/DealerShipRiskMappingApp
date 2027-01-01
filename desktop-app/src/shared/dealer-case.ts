import { z } from "zod";

/**
 * Contact with a dealership as a small case (docs/agentic-workflows.md): the
 * questions about the location, or a letter after hail. The app sends
 * nothing: it opens the user's own mail program with the text, and the user
 * says when the message has gone out. Address and reply are the user's
 * working material, like the notes: they never go to an AI provider on their
 * own and leave the app in a file only together with the notes.
 */
export const DEALER_CASE_TOPICS = ["questionnaire", "hail"] as const;
export const DEALER_CASE_STATUSES = [
  "draft",
  "sent",
  "answered",
  "closed",
] as const;

/** Characters of a stored reply. */
export const DEALER_REPLY_MAX_CHARS = 12_000;
export const DEALER_CONTACT_MAX_CHARS = 200;
/** Kept per location; closed ones make room first. */
export const DEALER_CASES_MAX = 20;
/** Days until an answer is due, unless the user picks a date. */
export const DEALER_CASE_DUE_DAYS = 14;

export const DealerCaseSchema = z.object({
  id: z.string().min(1).max(80),
  topic: z.enum(DEALER_CASE_TOPICS),
  status: z.enum(DEALER_CASE_STATUSES),
  createdAt: z.string().max(40),
  /** Drafted by a rule (the hail watch) instead of a person. */
  createdBy: z.enum(["person", "rule"]),
  contact: z.string().max(DEALER_CONTACT_MAX_CHARS).optional(),
  sentAt: z.string().max(40).optional(),
  /** Calendar day (YYYY-MM-DD) the answer is due. */
  dueAt: z.string().max(10).optional(),
  /** The last reminder; the due date moves with it. */
  remindedAt: z.string().max(40).optional(),
  answeredAt: z.string().max(40).optional(),
  closedAt: z.string().max(40).optional(),
  reply: z.string().max(DEALER_REPLY_MAX_CHARS).optional(),
  /** `hail`: the radar event that reached the location. */
  event: z
    .object({
      id: z.string().max(80),
      /** Local calendar day (YYYY-MM-DD). */
      date: z.string().max(10),
      hailClass: z.enum(["mixed", "hail", "large"]),
      distanceKm: z.number().nonnegative(),
    })
    .optional(),
});
export type DealerCase = z.infer<typeof DealerCaseSchema>;
export type DealerCaseTopic = DealerCase["topic"];

export const DealerCasesSchema = z.array(DealerCaseSchema).max(100);

/** The case of this topic that is still going on; the newest one. */
export function openCase(
  cases: readonly DealerCase[] | undefined,
  topic: DealerCaseTopic,
): DealerCase | undefined {
  return cases?.findLast((c) => c.topic === topic && c.status !== "closed");
}

/** The address used last at this location. */
export function lastContact(
  cases: readonly DealerCase[] | undefined,
): string | undefined {
  return cases?.findLast((c) => c.contact)?.contact;
}

/** Waiting for an answer past its due day (`today`: YYYY-MM-DD, local). */
export function isOverdue(c: DealerCase, today: string): boolean {
  return c.status === "sent" && c.dueAt != null && c.dueAt < today;
}

/** Whether the next step is the user's: send, remind, or read the answer. */
export function needsAction(c: DealerCase, today: string): boolean {
  return c.status === "draft" || c.status === "answered" || isOverdue(c, today);
}

/** YYYY-MM-DD `days` after a calendar day. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Sent, or sent again as a reminder: the answer is due from that day on. */
export function markSent(
  c: DealerCase,
  at: string,
  today: string,
  dueAt: string = addDays(today, DEALER_CASE_DUE_DAYS),
): DealerCase {
  return c.sentAt
    ? { ...c, status: "sent", remindedAt: at, dueAt }
    : { ...c, status: "sent", sentAt: at, dueAt };
}

/** Adds or replaces a case; closed ones are dropped first at the limit. */
export function withCase(
  cases: readonly DealerCase[] | undefined,
  next: DealerCase,
): DealerCase[] {
  const list = cases?.some((c) => c.id === next.id)
    ? cases.map((c) => (c.id === next.id ? next : c))
    : [...(cases ?? []), next];
  let surplus = list.length - DEALER_CASES_MAX;
  if (surplus <= 0) return list;
  return list.filter((c) => c.status !== "closed" || surplus-- <= 0);
}

/**
 * One plain address. No separators, "?" or "&": they would add recipients or
 * fields to the mail link.
 */
export function isMailAddress(text: string): boolean {
  return /^[^\s@,;:?&%<>"']+@[^\s@,;:?&%<>"']+\.[^\s@,;:?&%<>"'.]+$/.test(text);
}

/** Longest mail link every mail program and system takes. */
export const MAIL_LINK_MAX_CHARS = 1_900;

/**
 * The link that opens the user's mail program with the message. A text too
 * long for a link is left out (`complete` false): it is copied instead.
 */
export function mailLink(
  contact: string,
  subject: string,
  body: string,
): { href: string; complete: boolean } {
  // Each part encoded (RFC 6068): a "#" or "/" is valid in an address, but
  // would end or split the link.
  const at = contact.lastIndexOf("@");
  const to = `${encodeURIComponent(contact.slice(0, at))}@${encodeURIComponent(contact.slice(at + 1))}`;
  const head = `mailto:${to}?subject=${encodeURIComponent(subject)}`;
  const href = `${head}&body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`;
  return href.length <= MAIL_LINK_MAX_CHARS
    ? { href, complete: true }
    : { href: head, complete: false };
}
