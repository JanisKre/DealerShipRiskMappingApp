// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ReplyPhotosSection } from "./ReplyPhotosSection";

const dealer = { id: "d1", name: "Autohaus" } as AnalyzedDealership;

function show(capabilities?: object): {
  readReplyPhotos: ReturnType<typeof vi.fn>;
} {
  const llm = { provider: "openai", model: "gpt-test", hasApiKey: true };
  const readReplyPhotos = vi.fn(async () => ({
    findings: [
      {
        photo: 1,
        questionId: "hailProtection",
        answer: "Hagelnetze sind vorhanden.",
        visible: "Netze über der linken Reihe.",
        certain: false,
      },
    ],
    model: "gpt-test",
  }));
  renderWithProviders(
    <ReplyPhotosSection
      d={dealer}
      questions={[
        { id: "hailProtection", why: "always" },
        { id: "outdoorAtNight", why: "always" },
      ]}
    />,
    {
      api: {
        getSettings: async () => ({ llm, llmCapabilities: capabilities }),
        readReplyPhotos,
      } as never,
    },
  );
  return { readReplyPhotos };
}

const jpeg = (name: string): File =>
  new File([new Uint8Array([0xff, 0xd8])], name, { type: "image/jpeg" });

async function choose(...files: File[]): Promise<void> {
  const input = await waitFor(() => {
    const found = document.querySelector('input[type="file"]');
    if (!found) throw new Error("not shown yet");
    return found;
  });
  fireEvent.change(input, { target: { files } });
}

describe("ReplyPhotosSection", () => {
  it("shows each finding at its photo, with what is uncertain", async () => {
    const { readReplyPhotos } = show();
    await choose(jpeg("a.jpg"), jpeg("b.jpg"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Fotos auswerten" }),
    );
    expect(await screen.findByText("Hagelnetze sind vorhanden.")).toBeTruthy();
    expect(screen.getByText(/Zu sehen: Netze über/)).toBeTruthy();
    expect(screen.getByText("unsicher")).toBeTruthy();
    // The second photo says so when nothing was found.
    expect(screen.getAllByText(/nichts Verwertbares/)).toHaveLength(1);
    // Only questions a photo can speak to are sent.
    const request = readReplyPhotos.mock.calls[0] as unknown as [
      { questions: Array<{ id: string }>; photos: string[] },
    ];
    expect(request[0].questions.map((q) => q.id)).toEqual(["hailProtection"]);
    expect(request[0].photos).toHaveLength(2);

    // Findings name photos by number: removing one clears them.
    fireEvent.click(screen.getByRole("button", { name: "Foto 1 entfernen" }));
    expect(screen.queryByText("Hagelnetze sind vorhanden.")).toBeNull();
  });

  it("takes photos only", async () => {
    show();
    await choose(new File(["x"], "a.pdf", { type: "application/pdf" }));
    expect(
      screen.queryByRole("button", { name: "Fotos auswerten" }),
    ).toBeNull();
  });
});
