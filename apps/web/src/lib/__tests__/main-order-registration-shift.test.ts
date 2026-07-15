import { describe, expect, it } from "vitest";
import {
  enrichMainOrder,
  resolveMainOrderRegistrationShift,
} from "@/lib/main-order";

describe("resolveMainOrderRegistrationShift", () => {
  it("uses the earliest-registered category shift", () => {
    const shift = resolveMainOrderRegistrationShift([
      {
        registeredAt: "2026-07-15T10:00:00.000Z",
        shiftId: "shift-b",
        shift: { id: "shift-b", name: "Shift - B" },
      },
      {
        registeredAt: "2026-07-15T08:00:00.000Z",
        shiftId: "shift-a",
        shift: { id: "shift-a", name: "Shift - A" },
      },
    ]);

    expect(shift).toEqual({ id: "shift-a", name: "Shift - A" });
  });

  it("exposes registrationShift on enrichMainOrder", () => {
    const enriched = enrichMainOrder({
      id: "main-1",
      mainFolderName: "Client",
      mainFolderPath: "E:/Client",
      clientName: "Client",
      finalDoneRootPath: null,
      status: "in_progress",
      readyToUploadAt: null,
      categoryOrders: [
        {
          id: "cat-1",
          folderName: "Client - Retouch",
          folderPath: "E:/Client/Retouch",
          clientName: "Client",
          imageCategory: "Retouch",
          orderCategoryName: "Retouch",
          status: "in_progress",
          avgEditMinutes: 10,
          totalImageCount: 2,
          finalDonePath: null,
          registeredAt: "2026-07-15T08:00:00.000Z",
          shiftId: "shift-a",
          shift: { id: "shift-a", name: "Shift - A" },
          assignedDesigners: [],
          assignedQcs: [],
          workflowItems: [],
        },
      ],
    });

    expect(enriched.registrationShift).toEqual({ id: "shift-a", name: "Shift - A" });
  });
});
