// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderApp, settle } from "@renderer/test/settingsFixtures";
import { PolicyInvalidNotice } from "./ManagedPolicy";

const NOTICE = /Richtliniendatei deiner IT.*ungültig/;

describe("the machine-wide policy", () => {
  it("is asked for again after it could not be read", async () => {
    const first = renderApp(<PolicyInvalidNotice />, {
      api: { getPolicy: () => Promise.reject(new Error("no answer")) },
    });
    await settle();
    expect(screen.queryByText(NOTICE)).toBeNull();
    first.unmount();

    const { api } = renderApp(<PolicyInvalidNotice />, {
      api: {
        getPolicy: async () => ({
          state: "invalid",
          path: "policy.json",
          problem: "not JSON",
          policy: {},
        }),
      },
    });
    await settle();
    expect(api.getPolicy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });
});
