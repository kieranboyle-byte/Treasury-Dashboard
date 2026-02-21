import {
  formatCurrency,
  formatCurrencyDecimal,
  formatPercent,
  formatHeadroom,
  formatCount,
  formatDisplayDate,
  formatCurrencyCompact,
  formatCurrencyAxis,
  formatDateTick,
  formatDriverLabel,
} from "@/lib/formatters";

describe("formatters", () => {
  describe("formatCurrency", () => {
    it("formats large numbers with commas and no decimals", () => {
      expect(formatCurrency(83837861)).toBe("£83,837,861");
    });

    it("formats zero", () => {
      expect(formatCurrency(0)).toBe("£0");
    });

    it("formats negative numbers", () => {
      expect(formatCurrency(-5000)).toBe("-£5,000");
    });
  });

  describe("formatCurrencyDecimal", () => {
    it("formats with 2 decimal places", () => {
      expect(formatCurrencyDecimal(1234.5)).toBe("£1,234.50");
    });

    it("formats whole numbers with .00", () => {
      expect(formatCurrencyDecimal(500)).toBe("£500.00");
    });

    it("formats zero", () => {
      expect(formatCurrencyDecimal(0)).toBe("£0.00");
    });
  });

  describe("formatPercent", () => {
    it("formats to 2 decimal places with % suffix", () => {
      expect(formatPercent(4.98)).toBe("4.98%");
    });

    it("formats zero", () => {
      expect(formatPercent(0)).toBe("0.00%");
    });

    it("formats large percentages", () => {
      expect(formatPercent(110.22)).toBe("110.22%");
    });
  });

  describe("formatHeadroom", () => {
    it("formats positive headroom with + prefix", () => {
      expect(formatHeadroom(5.02)).toBe("+5.02pp");
    });

    it("formats negative headroom without extra sign", () => {
      expect(formatHeadroom(-1.58)).toBe("-1.58pp");
    });

    it("formats zero headroom", () => {
      expect(formatHeadroom(0)).toBe("+0.00pp");
    });
  });

  describe("formatCount", () => {
    it("formats with commas", () => {
      expect(formatCount(7301)).toBe("7,301");
    });

    it("formats zero", () => {
      expect(formatCount(0)).toBe("0");
    });
  });

  describe("formatCurrencyCompact", () => {
    it("formats millions with 1 decimal", () => {
      expect(formatCurrencyCompact(81_300_000)).toBe("£81.3M");
    });

    it("formats thousands with no decimal", () => {
      expect(formatCurrencyCompact(226_000)).toBe("£226k");
    });

    it("formats small values as plain pounds", () => {
      expect(formatCurrencyCompact(800)).toBe("£800");
      expect(formatCurrencyCompact(42)).toBe("£42");
    });

    it("formats negative millions", () => {
      expect(formatCurrencyCompact(-1_500_000)).toBe("-£1.5M");
    });
  });

  describe("formatCurrencyAxis", () => {
    it("formats millions with 0 decimals", () => {
      expect(formatCurrencyAxis(81_000_000)).toBe("£81M");
    });

    it("formats thousands", () => {
      expect(formatCurrencyAxis(226_000)).toBe("£226k");
    });

    it("formats small values as plain pounds", () => {
      expect(formatCurrencyAxis(800)).toBe("£800");
      expect(formatCurrencyAxis(42)).toBe("£42");
    });
  });

  describe("formatDateTick", () => {
    it("formats ISO date to short tick", () => {
      expect(formatDateTick("2026-02-03")).toMatch(/3 Feb/);
    });

    it("formats double-digit day", () => {
      expect(formatDateTick("2026-01-15")).toMatch(/15 Jan/);
    });
  });

  describe("formatDriverLabel", () => {
    it("converts snake_case to Title Case", () => {
      expect(formatDriverLabel("net_ineligibles")).toBe("Net Ineligibles");
    });

    it("handles single word", () => {
      expect(formatDriverLabel("originations")).toBe("Originations");
    });
  });

  describe("non-finite inputs", () => {
    it("formatCurrency returns em dash for NaN", () => {
      expect(formatCurrency(NaN)).toBe("—");
    });
    it("formatCurrency returns em dash for Infinity", () => {
      expect(formatCurrency(Infinity)).toBe("—");
    });
    it("formatCurrencyCompact returns em dash for NaN", () => {
      expect(formatCurrencyCompact(NaN)).toBe("—");
    });
    it("formatPercent returns em dash for NaN", () => {
      expect(formatPercent(NaN)).toBe("—");
    });
    it("formatCount returns em dash for Infinity", () => {
      expect(formatCount(Infinity)).toBe("—");
    });
    it("formatHeadroom returns em dash for NaN", () => {
      expect(formatHeadroom(NaN)).toBe("—");
    });
    it("formatCurrencyAxis returns em dash for -Infinity", () => {
      expect(formatCurrencyAxis(-Infinity)).toBe("—");
    });
  });

  describe("formatDisplayDate", () => {
    it("formats ISO date to en-GB display format", () => {
      const result = formatDisplayDate("2026-02-19");
      expect(result).toBe("19 Feb 2026");
    });

    it("formats Jan 31", () => {
      const result = formatDisplayDate("2026-01-31");
      expect(result).toBe("31 Jan 2026");
    });

    it("formats single-digit days", () => {
      const result = formatDisplayDate("2026-03-01");
      expect(result).toBe("1 Mar 2026");
    });
  });
});
