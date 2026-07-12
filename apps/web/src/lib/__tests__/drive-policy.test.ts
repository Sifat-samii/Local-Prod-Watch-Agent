import { describe, expect, it } from "vitest";
import {
  getWindowsDriveLetter,
  isAllowedTrackedDrive,
  validateTrackedDrive,
} from "../drive-policy";

describe("drive policy", () => {
  it("allows production Z drive and local D/E test drives", () => {
    expect(isAllowedTrackedDrive("Z:\\_Share Work\\Order")).toBe(true);
    expect(isAllowedTrackedDrive("D:\\Production Tracker Test\\Order")).toBe(true);
    expect(isAllowedTrackedDrive("E:\\Production Tracker Test\\Order")).toBe(true);
  });

  it("rejects C drive and non-drive paths", () => {
    expect(isAllowedTrackedDrive("C:\\Users\\mahmu\\Desktop\\Order")).toBe(false);
    expect(validateTrackedDrive("C:\\Users\\mahmu\\Desktop\\Order").ok).toBe(false);
    expect(validateTrackedDrive("\\\\server\\share\\Order").ok).toBe(false);
  });

  it("normalizes drive letters", () => {
    expect(getWindowsDriveLetter("z:/_Share Work/Order")).toBe("Z");
  });
});
