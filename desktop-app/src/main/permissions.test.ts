import { describe, expect, it, vi } from "vitest";
import { denyWindowPermissions } from "./permissions";

describe("denyWindowPermissions", () => {
  it("answers requests and mere checks with no", () => {
    const setPermissionRequestHandler = vi.fn();
    const setPermissionCheckHandler = vi.fn();
    denyWindowPermissions({
      setPermissionRequestHandler,
      setPermissionCheckHandler,
    });

    const answer = vi.fn();
    setPermissionRequestHandler.mock.calls[0][0](null, "media", answer);
    expect(answer).toHaveBeenCalledWith(false);
    for (const permission of ["media", "local-fonts", "clipboard-read"])
      expect(
        setPermissionCheckHandler.mock.calls[0][0](null, permission, ""),
      ).toBe(false);
  });
});
