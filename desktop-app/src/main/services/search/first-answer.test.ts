import { describe, expect, it } from "vitest";
import { firstAccepted } from "./first-answer";

/** A promise that never settles: a service that is down. */
const never = <T>(): Promise<T> => new Promise<T>(() => {});

describe("firstAccepted", () => {
  it("takes an accepted answer without waiting for a lookup that hangs", async () => {
    const answer = await firstAccepted(
      [never<number>(), Promise.resolve(7)],
      (value) => value > 0,
    );
    expect(answer).toEqual({ accepted: 7 });
  });

  it("does not wait for a failed lookup either", async () => {
    const answer = await firstAccepted(
      [Promise.reject(new Error("down")), never<number>(), Promise.resolve(3)],
      (value) => value > 0,
    );
    expect(answer.accepted).toBe(3);
  });

  it("returns every outcome in lookup order when nothing is accepted", async () => {
    const slow = new Promise<number>((resolve) => setTimeout(resolve, 5, 0));
    const answer = await firstAccepted(
      [slow, Promise.reject(new Error("down")), Promise.resolve(-1)],
      (value) => value > 0,
    );
    expect(answer.accepted).toBeUndefined();
    expect(
      "outcomes" in answer &&
        answer.outcomes.map((outcome) =>
          outcome.status === "fulfilled" ? outcome.value : "failed",
        ),
    ).toEqual([0, "failed", -1]);
  });

  it("answers at once for no lookups", async () => {
    expect(await firstAccepted<number>([], () => true)).toEqual({
      outcomes: [],
    });
  });
});
