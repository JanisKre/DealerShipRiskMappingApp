import type { DealerCase } from "@shared/dealer-case";

/** A questionnaire draft the user started. */
export function newCase(topic: "questionnaire"): DealerCase {
  return {
    id: crypto.randomUUID(),
    topic,
    status: "draft",
    createdAt: new Date().toISOString(),
    createdBy: "person",
  };
}
