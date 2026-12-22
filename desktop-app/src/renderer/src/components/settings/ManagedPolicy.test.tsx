// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { PolicyInvalidNotice } from "./ManagedPolicy";

// The policy is read once per page load (module cache): one status for the
// file. An invalid file is ignored as a whole, so `policy` is empty.
const policyApi = {
  getPolicy: async () => ({
    state: "invalid",
    path: "/Library/Application Support/Dealership Risk Mapping/policy.json",
    policy: {},
    problem: "ai.mode: Invalid option",
  }),
};

describe("PolicyInvalidNotice", () => {
  it("says that an existing policy file is ignored, and why", async () => {
    renderWithProviders(<PolicyInvalidNotice />, { api: policyApi as never });
    const notice = await screen.findByText(/ungültig und wird ignoriert/);
    expect(notice.textContent).toContain(
      "/Library/Application Support/Dealership Risk Mapping/policy.json",
    );
    expect(notice.textContent).toContain("ai.mode: Invalid option");
    expect(notice.textContent).toContain("gelten ihre Einschränkungen nicht");
  });
});
