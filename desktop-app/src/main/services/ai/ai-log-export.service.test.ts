import { describe, expect, it, vi } from "vitest";
import type { AiLogDetail } from "@shared/ai-log";

vi.mock("electron", () => ({ app: {}, dialog: {} }));
vi.mock("../../db/ai-log.repo", () => ({ allAiLogEntries: () => [] }));

import {
  AI_LOG_CSV_COLUMNS,
  aiLogCsv,
  aiLogFileName,
  aiLogJson,
} from "./ai-log-export.service";

const ENTRY: AiLogDetail = {
  id: 7,
  kind: "model",
  at: "2026-12-01T10:00:00.000Z",
  feature: "llm:evidenceMemo",
  provider: "openai",
  model: "gpt-alias",
  resolvedModel: "gpt-alias-2026-10-01",
  endpointHost: "api.openai.com",
  local: false,
  status: "ok",
  durationMs: 1234,
  requestChars: 40,
  responseChars: 20,
  imageCount: 0,
  inputTokens: 300,
  outputTokens: 20,
  promptId: "evidenceMemo@1",
  promptHash: "0123456789abcdef",
  siteId: "site-1",
  request: 'system: rules\nuser: "facts"; more',
  response: '=HYPERLINK("x")',
};

describe("AI record book CSV export", () => {
  it("writes one header and one row per entry with every field", () => {
    const csv = aiLogCsv([ENTRY]);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toBe(AI_LOG_CSV_COLUMNS.join(";"));
    // Every field of an entry has a column.
    for (const key of Object.keys(ENTRY))
      expect(AI_LOG_CSV_COLUMNS).toContain(key);
    expect(csv).toContain(
      "7;model;2026-12-01T10:00:00.000Z;llm:evidenceMemo;openai;gpt-alias;gpt-alias-2026-10-01;api.openai.com;false;ok;1234;40;20;0;300;20;;evidenceMemo@1;0123456789abcdef;site-1;;",
    );
  });

  it("quotes line breaks and separators and neutralises formulas", () => {
    const csv = aiLogCsv([ENTRY]);
    expect(csv).toContain('"system: rules\nuser: ""facts""; more"');
    // A leading "=" would run as a formula in a spreadsheet.
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it("names the file after the day and the format", () => {
    const now = new Date("2026-12-14T08:00:00Z");
    expect(aiLogFileName(now)).toBe("ai-record-book-2026-12-14.json");
    expect(aiLogFileName(now, "csv")).toBe("ai-record-book-2026-12-14.csv");
  });

  it("keeps the JSON export's document shape", () => {
    const doc = JSON.parse(
      aiLogJson([ENTRY], new Date("2026-12-14T08:00:00Z"), "0.7.0"),
    ) as { kind: string; entries: AiLogDetail[]; appVersion: string };
    expect(doc.kind).toBe("dealership-risk-mapping/ai-record-book");
    expect(doc.appVersion).toBe("0.7.0");
    expect(doc.entries).toEqual([ENTRY]);
  });
});
