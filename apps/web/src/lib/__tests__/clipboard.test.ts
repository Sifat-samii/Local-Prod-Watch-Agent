import { afterEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard } from "@/lib/clipboard";

describe("copyTextToClipboard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses navigator.clipboard when it succeeds", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await expect(copyTextToClipboard("C:\\Orders\\Main")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("C:\\Orders\\Main");
  });

  it("falls back to execCommand when clipboard API is unavailable", async () => {
    vi.stubGlobal("navigator", {});

    const textarea = {
      value: "",
      style: {} as CSSStyleDeclaration,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
    };
    const appendChild = vi.fn();
    const removeChild = vi.fn();
    const createElement = vi.fn().mockReturnValue(textarea);
    const execCommand = vi.fn().mockReturnValue(true);

    vi.stubGlobal("document", {
      createElement,
      body: { appendChild, removeChild },
      execCommand,
    });

    await expect(copyTextToClipboard("\\\\server\\share\\order")).resolves.toBe(true);
    expect(createElement).toHaveBeenCalledWith("textarea");
    expect(textarea.value).toBe("\\\\server\\share\\order");
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(removeChild).toHaveBeenCalledWith(textarea);
  });

  it("falls back to execCommand when clipboard API rejects on HTTP LAN", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    const textarea = {
      value: "",
      style: {} as CSSStyleDeclaration,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
    };
    const execCommand = vi.fn().mockReturnValue(true);

    vi.stubGlobal("document", {
      createElement: vi.fn().mockReturnValue(textarea),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      execCommand,
    });

    await expect(copyTextToClipboard("C:\\Orders\\Category")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalled();
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("returns false for empty text", async () => {
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await expect(copyTextToClipboard("   ")).resolves.toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});
