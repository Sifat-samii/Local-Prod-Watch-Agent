import { describe, expect, it } from "vitest";
import {
  aggregateAvailableOrdersByDate,
  mergeAvailableVsRegisteredSeries,
  parseDailyOrderListCsv,
  parseDailyOrderListDate,
} from "@/lib/daily-order-list";

describe("parseDailyOrderListDate", () => {
  it("parses unambiguous DD/MM and MM/DD", () => {
    expect(parseDailyOrderListDate("23/02/2026")).toBe("2026-02-23");
    expect(parseDailyOrderListDate("07/14/2026")).toBe("2026-07-14");
  });

  it("rejects out-of-range years", () => {
    expect(parseDailyOrderListDate("07/20/2021")).toBeNull();
    expect(parseDailyOrderListDate("07/15/2028")).toBeNull();
  });
});

describe("parseDailyOrderListCsv", () => {
  it("skips headers and aggregates valid rows", () => {
    const csv = [
      "Date,Client's Name,Order List,Quantity,2nd QC Start,2nd QC End",
      "23/02/2026,FN,FN 02-20-26_Zea,210,,",
      "07/14/2026,Proper Cloth,Proper Cloth 30107,11,,",
      ",,,,",
      "Date,Client's Name,Order List,Quantity,2nd QC Start,2nd QC End",
      "bad,FN,x,1,,",
    ].join("\n");

    const rows = parseDailyOrderListCsv(csv);
    expect(rows).toEqual([
      {
        workDate: "2026-02-23",
        clientName: "FN",
        orderName: "FN 02-20-26_Zea",
        quantity: 210,
      },
      {
        workDate: "2026-07-14",
        clientName: "Proper Cloth",
        orderName: "Proper Cloth 30107",
        quantity: 11,
      },
    ]);
  });
});

describe("mergeAvailableVsRegisteredSeries", () => {
  it("builds daily series and totals for the inclusive range", () => {
    const available = aggregateAvailableOrdersByDate(
      [
        {
          workDate: "2026-07-14",
          clientName: "A",
          orderName: "o1",
          quantity: 10,
        },
        {
          workDate: "2026-07-14",
          clientName: "B",
          orderName: "o2",
          quantity: 5,
        },
        {
          workDate: "2026-07-16",
          clientName: "C",
          orderName: "o3",
          quantity: 7,
        },
      ],
      "2026-07-14",
      "2026-07-16"
    );
    const registered = new Map([
      ["2026-07-14", { orderCount: 1, fileQuantity: 8 }],
      ["2026-07-15", { orderCount: 2, fileQuantity: 20 }],
    ]);
    const completedFilesByDate = new Map([
      ["2026-07-14", 3],
      ["2026-07-16", 2],
    ]);

    const { series, totals } = mergeAvailableVsRegisteredSeries({
      fromDate: "2026-07-14",
      toDate: "2026-07-16",
      availableByDate: available,
      registeredByDate: registered,
      completedFilesByDate,
    });

    expect(series).toHaveLength(3);
    expect(series[0]).toEqual({
      workDate: "2026-07-14",
      availableOrders: 2,
      availableFiles: 15,
      registeredOrders: 1,
      registeredFiles: 8,
      completedFiles: 3,
    });
    expect(series[1]?.availableOrders).toBe(0);
    expect(series[1]?.registeredOrders).toBe(2);
    expect(totals).toEqual({
      availableOrders: 3,
      availableFiles: 22,
      registeredOrders: 3,
      registeredFiles: 28,
      completedFiles: 5,
    });
  });
});
