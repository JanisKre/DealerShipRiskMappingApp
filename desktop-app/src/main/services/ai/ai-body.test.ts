import { describe, expect, it } from "vitest";
import { AI_BODY_MAX_BYTES, aiJson, aiText, streamLimit } from "./ai-body";

/** A body that never ends, as a broken or hostile server could send. */
function endless(): { response: Response; sent: () => number } {
  const chunk = new Uint8Array(1024 * 1024).fill(32);
  let sent = 0;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    }),
  );
  return { response, sent: () => sent };
}

describe("reading an AI server's answer", () => {
  it("reads an ordinary answer", async () => {
    await expect(aiJson(new Response('{"a":"ü"}'))).resolves.toEqual({
      a: "ü",
    });
    await expect(aiText(new Response("Grüße"))).resolves.toBe("Grüße");
  });

  it("stops at the limit instead of filling the memory", async () => {
    for (const read of [aiText, aiJson]) {
      const { response, sent } = endless();
      await expect(read(response)).rejects.toThrow("too large");
      expect(sent()).toBeLessThan(AI_BODY_MAX_BYTES * 1.5);
    }
  });

  it("adds up the chunks of a stream", () => {
    const within = streamLimit(10);
    within(new Uint8Array(6));
    within(new Uint8Array(4));
    expect(() => within(new Uint8Array(1))).toThrow("too large");
  });
});
