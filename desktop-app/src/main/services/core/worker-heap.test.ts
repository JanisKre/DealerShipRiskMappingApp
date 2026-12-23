import { describe, expect, it } from "vitest";
import { workerHeapArgs } from "./worker-heap";

describe("workerHeapArgs", () => {
  it("passes the limit to V8, not as a Node option the process ignores", () => {
    expect(workerHeapArgs(1024)).toEqual([
      "--js-flags=--max-old-space-size=1024",
    ]);
  });
});
