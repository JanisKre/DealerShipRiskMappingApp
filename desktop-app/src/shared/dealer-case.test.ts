import { describe, expect, it } from "vitest";
import {
  DEALER_CASES_MAX,
  addDays,
  isMailAddress,
  isOverdue,
  lastContact,
  mailLink,
  markSent,
  needsAction,
  openCase,
  withCase,
  type DealerCase,
} from "./dealer-case";
import { finishedRadarEvents, type HailEventSummary } from "./hail-events";

const draft = (patch: Partial<DealerCase> = {}): DealerCase => ({
  id: "c1",
  topic: "questionnaire",
  status: "draft",
  createdAt: "2026-12-01T08:00:00Z",
  createdBy: "person",
  ...patch,
});

describe("dealer cases", () => {
  it("sets a due day when sent and moves it with a reminder", () => {
    const sent = markSent(draft(), "2026-12-01T09:00:00Z", "2026-12-01");
    expect(sent).toMatchObject({ status: "sent", dueAt: "2026-12-15" });
    expect(isOverdue(sent, "2026-12-15")).toBe(false);
    expect(isOverdue(sent, "2026-12-16")).toBe(true);
    const again = markSent(sent, "2026-12-16T09:00:00Z", "2026-12-16");
    expect(again).toMatchObject({
      sentAt: "2026-12-01T09:00:00Z",
      remindedAt: "2026-12-16T09:00:00Z",
      dueAt: "2026-12-30",
    });
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("asks for the user's step only where it is theirs", () => {
    const today = "2026-12-10";
    expect(needsAction(draft(), today)).toBe(true);
    expect(needsAction(draft({ status: "answered" }), today)).toBe(true);
    expect(needsAction(draft({ status: "closed" }), today)).toBe(false);
    expect(
      needsAction(draft({ status: "sent", dueAt: "2026-12-20" }), today),
    ).toBe(false);
  });

  it("finds the open case and the last address, and keeps open ones at the limit", () => {
    const cases = [
      draft({ id: "a", status: "closed", contact: "info@autohaus.example" }),
      draft({ id: "b" }),
    ];
    expect(openCase(cases, "questionnaire")?.id).toBe("b");
    expect(openCase(cases, "hail")).toBeUndefined();
    expect(lastContact(cases)).toBe("info@autohaus.example");
    let list: DealerCase[] = [draft({ id: "open" })];
    for (let i = 0; i < DEALER_CASES_MAX + 5; i++)
      list = withCase(list, draft({ id: `${i}`, status: "closed" }));
    expect(list).toHaveLength(DEALER_CASES_MAX);
    expect(list[0].id).toBe("open");
    expect(withCase(list, draft({ id: "open", contact: "x" }))[0].contact).toBe(
      "x",
    );
  });

  it("takes one plain address only", () => {
    expect(isMailAddress("info@autohaus.example")).toBe(true);
    for (const bad of [
      "a@b.example,c@d.example",
      "a@b.example?bcc=c@d.example",
      "a@b.example&cc=x",
      "a%2Cb@c.example",
      "kein Kontakt",
      "a@b",
    ])
      expect(isMailAddress(bad)).toBe(false);
  });

  it("escapes the address, so that it cannot end or split the link", () => {
    expect(isMailAddress("a#b/c+d@b.example")).toBe(true);
    expect(mailLink("a#b/c+d@b.example", "S", "B").href).toBe(
      "mailto:a%23b%2Fc%2Bd@b.example?subject=S&body=B",
    );
  });

  it("escapes the text and leaves a too long one out", () => {
    const link = mailLink(
      "a@b.example",
      "Rückfragen & mehr",
      "1. Ja?\n2. Nein",
    );
    expect(link.complete).toBe(true);
    expect(link.href).toBe(
      "mailto:a@b.example?subject=R%C3%BCckfragen%20%26%20mehr&body=1.%20Ja%3F%0D%0A2.%20Nein",
    );
    const long = mailLink("a@b.example", "S", "ä".repeat(2_000));
    expect(long).toEqual({
      href: "mailto:a@b.example?subject=S",
      complete: false,
    });
  });
});

describe("finishedRadarEvents", () => {
  const H = 3_600_000;
  const event = (id: string, end: number, source = "radar"): HailEventSummary =>
    ({ id, source, start: end - H, end }) as HailEventSummary;

  it("leaves out what can still grow, what is old and what is not radar", () => {
    const now = 100 * H;
    expect(
      finishedRadarEvents(
        [
          event("late", now - H),
          event("b", now - 10 * H),
          event("a", now - 20 * H),
          event("old", now - 90 * H),
          event("drawn", now - 10 * H, "drawn"),
        ],
        now,
        now - 50 * H,
      ).map((e) => e.id),
    ).toEqual(["a", "b"]);
  });
});
