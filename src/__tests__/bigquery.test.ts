/**
 * BigQuery module tests.
 *
 * Strategy:
 *   1. Mock `@google-cloud/bigquery` so no real network calls are made.
 *   2. Test each exported query function by verifying:
 *      - Correct SQL is built (parameterised, no injection).
 *      - Row mapping logic transforms BQ result shapes into the typed output.
 *   3. Exercise internal helpers (toNumber, formatDate, getDrilldownFilter,
 *      getKPIFilter, getBucketFilter) indirectly through the query functions,
 *      plus via a re-export trick for the pure helpers.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

// ─── Mock BigQuery SDK ─────────────────────────────────────────────────────────

const mockQuery = jest.fn();

jest.mock("@google-cloud/bigquery", () => ({
  BigQuery: jest.fn().mockImplementation(() => ({
    query: mockQuery,
  })),
}));

import {
  queryDates,
  queryCovSummary,
  queryDrilldown,
  queryBridge,
  queryKPIListing,
  queryAgreementTimeline,
  queryDataQuality,
  queryBridgeDrilldown,
  queryForecastDecomposition,
  queryQuilamBBLHistory,
  queryDecompositionDrilldown,
} from "@/lib/bigquery";

// ─── Test setup ────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockQuery.mockReset();
});

// ─── Helper behaviour (tested indirectly via query functions) ──────────────────

describe("toNumber (via queryCovSummary row mapping)", () => {
  it("converts BigQuery NUMERIC string to number", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          _snapshot_date: { value: "2026-02-19" },
          total_fundable_opb: "81300000.00",
          total_discounted_rv: "12000000.50",
          sme_fundable: "5000000",
          largest_vendor: "Raylo",
          c_pct: "4.98",
          e_pct: "0.00",
          a_pct: "1.00",
          b_pct: "2.00",
          f_pct: "3.00",
          g_pct: "4.00",
          h_pct: "5.00",
          i_pct: "6.00",
          j_pct: "7.00",
          k_pct: "8.00",
          l_pct: "9.00",
          m_pct: "10.00",
          n_pct: "11.00",
          o_pct: "12.00",
          p_pct: "13.00",
          q_pct: "14.00",
          r_pct: "15.00",
          s_pct: "16.00",
          bb_limit_retained: "70000000",
          bb_limit_assetco: "11300000",
          retained_total_ineligible: "1500000",
          assetco_total_ineligible: "200000",
        },
      ],
    ]);

    const result = await queryCovSummary(20);

    expect(result).toHaveLength(1);
    expect(result[0].total_fundable_opb).toBe(81300000);
    expect(result[0].total_discounted_rv).toBe(12000000.5);
    expect(result[0].c_pct).toBe(4.98);
    expect(result[0].bb_limit_retained).toBe(70000000);
    expect(result[0].bb_limit_assetco).toBe(11300000);
  });

  it("converts null to 0", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          _snapshot_date: { value: "2026-02-19" },
          total_fundable_opb: null,
          total_discounted_rv: null,
          sme_fundable: null,
          largest_vendor: "Raylo",
          c_pct: null,
          e_pct: null,
          a_pct: null,
          b_pct: null,
          f_pct: null,
          g_pct: null,
          h_pct: null,
          i_pct: null,
          j_pct: null,
          k_pct: null,
          l_pct: null,
          m_pct: null,
          n_pct: null,
          o_pct: null,
          p_pct: null,
          q_pct: null,
          r_pct: null,
          s_pct: null,
          bb_limit_retained: null,
          bb_limit_assetco: null,
          retained_total_ineligible: null,
          assetco_total_ineligible: null,
        },
      ],
    ]);

    const result = await queryCovSummary(20);

    expect(result[0].total_fundable_opb).toBe(0);
    expect(result[0].bb_limit_retained).toBe(0);
  });

  it("handles native numbers (no conversion needed)", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          _snapshot_date: "2026-02-19",
          total_fundable_opb: 81300000,
          total_discounted_rv: 12000000,
          sme_fundable: 5000000,
          largest_vendor: "Raylo",
          c_pct: 4.98,
          e_pct: 0,
          a_pct: 1,
          b_pct: 2,
          f_pct: 3,
          g_pct: 4,
          h_pct: 5,
          i_pct: 6,
          j_pct: 7,
          k_pct: 8,
          l_pct: 9,
          m_pct: 10,
          n_pct: 11,
          o_pct: 12,
          p_pct: 13,
          q_pct: 14,
          r_pct: 15,
          s_pct: 16,
          bb_limit_retained: 70000000,
          bb_limit_assetco: 11300000,
          retained_total_ineligible: 1500000,
          assetco_total_ineligible: 200000,
        },
      ],
    ]);

    const result = await queryCovSummary(20);

    expect(result[0].total_fundable_opb).toBe(81300000);
  });
});

describe("formatDate (via queryDates row mapping)", () => {
  it("extracts string from BQ DATE { value: string } wrapper", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        { _snapshot_date: { value: "2026-02-19" } },
        { _snapshot_date: { value: "2026-02-18" } },
      ],
    ]);

    const result = await queryDates();

    expect(result).toEqual(["2026-02-19", "2026-02-18"]);
  });

  it("passes through plain strings", async () => {
    mockQuery.mockResolvedValueOnce([
      [{ _snapshot_date: "2026-02-19" }],
    ]);

    const result = await queryDates();

    expect(result).toEqual(["2026-02-19"]);
  });

  it("handles null dates as empty string", async () => {
    mockQuery.mockResolvedValueOnce([
      [{ _snapshot_date: null }],
    ]);

    const result = await queryDates();

    expect(result).toEqual([""]);
  });
});

// ─── queryDates ────────────────────────────────────────────────────────────────

describe("queryDates", () => {
  it("returns an array of date strings", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        { _snapshot_date: { value: "2026-02-19" } },
        { _snapshot_date: { value: "2026-02-18" } },
        { _snapshot_date: { value: "2026-02-17" } },
      ],
    ]);

    const dates = await queryDates();

    expect(dates).toEqual(["2026-02-19", "2026-02-18", "2026-02-17"]);
  });

  it("returns empty array when no rows", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    const dates = await queryDates();
    expect(dates).toEqual([]);
  });

  it("passes correct SQL and location params", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryDates();

    expect(mockQuery).toHaveBeenCalledTimes(1);
    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.query).toContain("SELECT DISTINCT _snapshot_date");
    expect(callArgs.query).toContain("ORDER BY _snapshot_date DESC");
    expect(callArgs.location).toBe("EU");
    expect(callArgs.maximumBytesBilled).toBe("5000000000");
  });
});

// ─── queryCovSummary ───────────────────────────────────────────────────────────

describe("queryCovSummary", () => {
  it("passes days parameter and maps all covenant fields", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          _snapshot_date: { value: "2026-02-19" },
          total_fundable_opb: "81300000",
          total_discounted_rv: "12000000",
          sme_fundable: "5000000",
          largest_vendor: "Raylo",
          c_pct: "4.98",
          e_pct: "1.00",
          a_pct: "2.00",
          b_pct: "3.00",
          f_pct: "4.00",
          g_pct: "5.00",
          h_pct: "6.00",
          i_pct: "7.00",
          j_pct: "8.00",
          k_pct: "9.00",
          l_pct: "10.00",
          m_pct: "11.00",
          n_pct: "12.00",
          o_pct: "13.00",
          p_pct: "14.00",
          q_pct: "15.00",
          r_pct: "16.00",
          s_pct: "17.00",
          bb_limit_retained: "70000000",
          bb_limit_assetco: "11300000",
          retained_total_ineligible: "1500000",
          assetco_total_ineligible: "200000",
        },
      ],
    ]);

    const result = await queryCovSummary(30);

    expect(mockQuery.mock.calls[0][0].params).toEqual({ days: 30 });
    expect(result[0]._snapshot_date).toBe("2026-02-19");
    expect(result[0].largest_vendor).toBe("Raylo");
    expect(result[0].s_pct).toBe(17);
  });

  it("returns empty array when no data", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    const result = await queryCovSummary(7);
    expect(result).toEqual([]);
  });
});

// ─── queryDrilldown (tests getDrilldownFilter indirectly) ──────────────────────

describe("queryDrilldown", () => {
  const makeDrilldownRow = (overrides: Partial<Record<string, unknown>> = {}) => ({
    agreement_number: "AG-001",
    customer_number: "CU-001",
    transunion_score: "650",
    asset_category: "Phone",
    merchant_name: "Raylo",
    display_name: "iPhone 15",
    for_business: false,
    fundable_receivables_balance: "1234.56",
    total_bbl: "1000.00",
    advance_rate: "1.0",
    ...overrides,
  });

  it("maps row data correctly", async () => {
    mockQuery.mockResolvedValueOnce([[makeDrilldownRow()]]);

    const result = await queryDrilldown("A", "2026-02-19");

    expect(result.covenant).toBe("A");
    expect(result.date).toBe("2026-02-19");
    expect(result.totalCount).toBe(1);
    expect(result.rows[0].agreement_number).toBe("AG-001");
    expect(result.rows[0].fundable_receivables_balance).toBe(1234.56);
    expect(result.rows[0].total_bbl).toBe(1000);
    expect(result.totalBalance).toBe(1234.56);
  });

  it("handles null transunion_score", async () => {
    mockQuery.mockResolvedValueOnce([
      [makeDrilldownRow({ transunion_score: null })],
    ]);

    const result = await queryDrilldown("A", "2026-02-19");
    expect(result.rows[0].transunion_score).toBeNull();
  });

  it("handles null advance_rate as 0", async () => {
    mockQuery.mockResolvedValueOnce([
      [makeDrilldownRow({ advance_rate: null })],
    ]);

    const result = await queryDrilldown("A", "2026-02-19");
    expect(result.rows[0].advance_rate).toBe(0);
  });

  // Test getDrilldownFilter via SQL content for each covenant code
  describe("getDrilldownFilter (via SQL)", () => {
    const covenantFilters: Record<string, string> = {
      A: "transunion_score < 550",
      B: "transunion_score < 570",
      C: "merchant_name = (SELECT merchant_name FROM top_vendor)",
      E: "fundable_receivable_flag = 1",
      F: "asset_category != 'Phone'",
      G: "fundable_receivable_flag = 1",
      H: "exception_receivable_flag = 1",
      I: "fpc_provider != 'MTR'",
      J: "qualifying_equipment_type_flag = 1",
      K: "qualifying_equipment_type_flag = 1 AND transunion_score < 600",
      L: "loan_term_months = 1",
      M: "asset_category = 'Console'",
      N: "asset_category = 'TV'",
      O: "for_business = TRUE",
      P: "for_business = TRUE AND transunion_score < 585",
      Q: "for_business = TRUE AND transunion_score < 600",
      R: "for_business = TRUE AND (transunion_score < 600 OR customer_number IN (SELECT customer_number FROM deal_counts",
      S: "for_business = TRUE AND customer_number IN (SELECT customer_number FROM deal_counts",
    };

    for (const [code, expectedFragment] of Object.entries(covenantFilters)) {
      it(`covenant ${code} includes '${expectedFragment.substring(0, 40)}...'`, async () => {
        mockQuery.mockResolvedValueOnce([[]]);
        await queryDrilldown(code, "2026-02-19");

        const sql: string = mockQuery.mock.calls[0][0].query;
        expect(sql).toContain(expectedFragment);
      });
    }

    it("default filter uses fundable_receivable_flag = 1", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryDrilldown("UNKNOWN", "2026-02-19");

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("fundable_receivable_flag = 1");
    });
  });

  describe("CTE generation", () => {
    it("covenant C includes top_vendor CTE", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryDrilldown("C", "2026-02-19");

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("top_vendor AS");
      expect(sql).not.toContain("deal_counts AS");
    });

    it("covenant R includes deal_counts CTE", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryDrilldown("R", "2026-02-19");

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("deal_counts AS");
      expect(sql).not.toContain("top_vendor AS");
    });

    it("covenant S includes deal_counts CTE", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryDrilldown("S", "2026-02-19");

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("deal_counts AS");
    });

    it("covenant A has no CTEs", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryDrilldown("A", "2026-02-19");

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).not.toContain("WITH ");
    });
  });
});

// ─── queryBridge ───────────────────────────────────────────────────────────────

describe("queryBridge", () => {
  it("maps bridge rows with nullable fields", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        { sort: 1, line: "Opening BBL", retained_bbl: "70000000", assetco_bbl: "11300000", total_bbl: "81300000", cnt: null, avg_bbl: null },
        { sort: 2, line: "(+) Month N Originations", retained_bbl: null, assetco_bbl: null, total_bbl: "226000", cnt: 15, avg_bbl: "15066.67" },
      ],
    ]);

    const result = await queryBridge("2026-02-18", "2026-02-19");

    expect(result).toHaveLength(2);
    expect(result[0].sort).toBe(1);
    expect(result[0].line).toBe("Opening BBL");
    expect(result[0].retained_bbl).toBe(70000000);
    expect(result[0].cnt).toBeNull();
    expect(result[0].avg_bbl).toBeNull();
    expect(result[1].retained_bbl).toBeNull();
    expect(result[1].cnt).toBe(15);
  });

  it("passes date1 and date2 as parameters", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryBridge("2026-02-18", "2026-02-19");

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.params).toEqual({ date1: "2026-02-18", date2: "2026-02-19" });
  });

  it("SQL uses parameterised queries (no string interpolation of dates)", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryBridge("2026-02-18", "2026-02-19");

    const sql: string = mockQuery.mock.calls[0][0].query;
    expect(sql).toContain("@date1");
    expect(sql).toContain("@date2");
    // Should NOT contain the actual date values in the SQL text
    expect(sql).not.toContain("2026-02-18");
    expect(sql).not.toContain("2026-02-19");
  });
});

// ─── queryKPIListing (tests getKPIFilter indirectly) ───────────────────────────

describe("queryKPIListing", () => {
  const makeKPIRow = () => ({
    agreement_number: "AG-100",
    customer_number: "CU-100",
    transunion_score: "700",
    asset_category: "Phone",
    merchant_name: "Raylo",
    display_name: "iPhone 15 Pro",
    for_business: false,
    fundable_receivables_balance: "500.00",
    bbl_retained: "400.00",
    bbl_assetco: "100.00",
    bbl_total: "500.00",
    discounted_rv: "150.00",
    advance_rate: "1.0",
  });

  it("maps KPI listing rows correctly", async () => {
    mockQuery.mockResolvedValueOnce([[makeKPIRow(), makeKPIRow()]]);

    const result = await queryKPIListing("total_fundable_opb", "2026-02-19");

    expect(result.kpi).toBe("total_fundable_opb");
    expect(result.date).toBe("2026-02-19");
    expect(result.totalCount).toBe(2);
    expect(result.totalValue).toBe(1000);
    expect(result.rows[0].bbl_total).toBe(500);
    expect(result.rows[0].discounted_rv).toBe(150);
  });

  it("computes totalValue as sum of bbl_total", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        { ...makeKPIRow(), bbl_total: "300" },
        { ...makeKPIRow(), bbl_total: "700" },
      ],
    ]);

    const result = await queryKPIListing("bb_limit_total", "2026-02-19");
    expect(result.totalValue).toBe(1000);
  });

  describe("getKPIFilter (via SQL)", () => {
    const kpiFilters: Record<string, string> = {
      total_fundable_opb: "fundable_receivable_flag = 1",
      bb_limit_retained: "retained_receivable = 1",
      bb_limit_assetco: "assetco_receivable = 1",
      bb_limit_total: "fundable_receivable_flag = 1",
      total_discounted_rv: "fundable_receivable_flag = 1",
      sme_fundable: "for_business = TRUE",
      retained_total_ineligible: "retained_receivable = 1 AND total_ineligible_balance > 0",
      assetco_total_ineligible: "assetco_receivable = 1 AND total_ineligible_balance > 0",
      total_ineligible: "total_ineligible_balance > 0",
    };

    for (const [key, expectedFragment] of Object.entries(kpiFilters)) {
      it(`${key} filter includes '${expectedFragment}'`, async () => {
        mockQuery.mockResolvedValueOnce([[]]);
        await queryKPIListing(key, "2026-02-19");

        const sql: string = mockQuery.mock.calls[0][0].query;
        expect(sql).toContain(expectedFragment);
      });
    }

    it("unknown KPI key falls back to fundable_receivable_flag = 1", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryKPIListing("unknown_kpi", "2026-02-19");

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("fundable_receivable_flag = 1");
    });
  });
});

// ─── queryAgreementTimeline ────────────────────────────────────────────────────

describe("queryAgreementTimeline", () => {
  it("maps full snapshot rows with all flags", async () => {
    const bqRow: Record<string, unknown> = {
      _snapshot_date: { value: "2026-02-19" },
      agreement_number: "AG-555",
      current_funder_name: "Quilam",
      agreement_started_date: { value: "2026-01-31" },
      settled_date: null,
      principal_net_total_due: "1500.00",
      loan_term_months: 24,
      for_business: "true",
      transunion_score: "680",
      asset_category: "Phone",
      display_name: "iPhone 15",
      merchant_name: "Raylo",
      fpc_provider: "MTR",
      advance_rate: "1.0",
      fundable_receivable_flag: 1,
      eligible_receivable_flag: 1,
      qualifying_receivable_flag: 1,
      exception_receivable_flag: 0,
      ineligible_flag: 0,
      fundable_receivables_balance: "1400",
      bbl_retained: "1200.00",
      bbl_assetco: "200.00",
      bbl_total: "1400.00",
      discounted_rv: "350.00",
      retained_receivable: 1,
      assetco_receivable: 0,
      is_settled_flag: 0,
      rgl_own_book_perch_flag: 1,
      not_greater_than_2_pia_flag: 1,
      not_defaulted_flag: 1,
      transunion_score_flag: 1,
      raylo_score_flag: 1,
      eligible_equipment_type_flag: 1,
      qualifying_equipment_type_flag: 1,
      mandatory_fpa_notification_flag: 0,
      non_enrolment_exclusion_flag: 0,
      max_original_term_36_flag: 1,
      origination_balance_max_flag: 1,
      not_an_employee_flag: 1,
      non_remediated_nosias_flag: 0,
      deceased_flag: 0,
      eligible_fpc_provider_flag: 1,
      eligible_ltd_company_flag: 1,
      asset_return_flag: 0,
      withdrawn_receivable_flag: 0,
      designated_ineligible_flag: 0,
    };

    mockQuery.mockResolvedValueOnce([[bqRow]]);

    const result = await queryAgreementTimeline("AG-555", "2026-02-01", "2026-02-19");

    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    expect(row._snapshot_date).toBe("2026-02-19");
    expect(row.agreement_number).toBe("AG-555");
    expect(row.agreement_started_date).toBe("2026-01-31");
    expect(row.settled_date).toBeNull();
    expect(row.principal_net_total_due).toBe(1500);
    expect(row.for_business).toBe("true");
    expect(row.transunion_score).toBe(680);
    expect(row.bbl_total).toBe(1400);
    expect(row.fundable_receivable_flag).toBe(1);
    expect(row.not_defaulted_flag).toBe(1);
    expect(row.designated_ineligible_flag).toBe(0);
  });

  it("handles null transunion_score and settled_date", async () => {
    const bqRow: Record<string, unknown> = {
      _snapshot_date: "2026-02-19",
      agreement_number: "AG-555",
      current_funder_name: null,
      agreement_started_date: "2026-01-31",
      settled_date: null,
      principal_net_total_due: 1500,
      loan_term_months: 24,
      for_business: null,
      transunion_score: null,
      asset_category: null,
      display_name: null,
      merchant_name: null,
      fpc_provider: null,
      advance_rate: 1,
      fundable_receivable_flag: 1,
      eligible_receivable_flag: 1,
      qualifying_receivable_flag: 1,
      exception_receivable_flag: 0,
      ineligible_flag: 0,
      fundable_receivables_balance: 1400,
      bbl_retained: 1200,
      bbl_assetco: 200,
      bbl_total: 1400,
      discounted_rv: 350,
      retained_receivable: 1,
      assetco_receivable: 0,
      is_settled_flag: 0,
      rgl_own_book_perch_flag: 1,
      not_greater_than_2_pia_flag: 1,
      not_defaulted_flag: 1,
      transunion_score_flag: 1,
      raylo_score_flag: 1,
      eligible_equipment_type_flag: 1,
      qualifying_equipment_type_flag: 1,
      mandatory_fpa_notification_flag: 0,
      non_enrolment_exclusion_flag: 0,
      max_original_term_36_flag: 1,
      origination_balance_max_flag: 1,
      not_an_employee_flag: 1,
      non_remediated_nosias_flag: 0,
      deceased_flag: 0,
      eligible_fpc_provider_flag: 1,
      eligible_ltd_company_flag: 1,
      asset_return_flag: 0,
      withdrawn_receivable_flag: 0,
      designated_ineligible_flag: 0,
    };

    mockQuery.mockResolvedValueOnce([[bqRow]]);

    const result = await queryAgreementTimeline("AG-555", "2026-02-01", "2026-02-19");
    const row = result.rows[0];

    expect(row.transunion_score).toBeNull();
    expect(row.settled_date).toBeNull();
    expect(row.current_funder_name).toBe("");
    expect(row.for_business).toBe("false");
  });

  it("passes parameters correctly (no SQL injection)", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryAgreementTimeline("AG-555'; DROP TABLE --", "2026-02-01", "2026-02-19");

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.params.agreementNumber).toBe("AG-555'; DROP TABLE --");
    expect(callArgs.params.date1).toBe("2026-02-01");
    expect(callArgs.params.date2).toBe("2026-02-19");
    // SQL should use @params, not interpolated values
    expect(callArgs.query).toContain("@agreementNumber");
    expect(callArgs.query).not.toContain("AG-555");
  });
});

// ─── queryDataQuality ──────────────────────────────────────────────────────────

describe("queryDataQuality", () => {
  it("normalises snapshot_date and converts all other fields to numbers", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          _snapshot_date: { value: "2026-02-19" },
          test_duplicate_agreements: "0",
          test_negative_balances: "5",
          test_missing_scores: "12",
        },
      ],
    ]);

    const result = await queryDataQuality(30);

    expect(result).toHaveLength(1);
    expect(result[0]._snapshot_date).toBe("2026-02-19");
    expect(result[0].test_duplicate_agreements).toBe(0);
    expect(result[0].test_negative_balances).toBe(5);
    expect(result[0].test_missing_scores).toBe(12);
  });

  it("passes days parameter", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryDataQuality(60);

    expect(mockQuery.mock.calls[0][0].params).toEqual({ days: 60 });
  });
});

// ─── queryBridgeDrilldown (tests getBucketFilter indirectly) ───────────────────

describe("queryBridgeDrilldown", () => {
  const makeBridgeDrilldownRow = () => ({
    agreement_number: "AG-200",
    agreement_started_date: { value: "2026-02-01" },
    bridge_category: "Origination - Eligible",
    settled_d1: null,
    settled_d2: null,
    ar1: "0",
    ar2: "1.0",
    old_bbl: "0",
    new_bbl: "1200.50",
    d1_fundable_flag: 0,
    d2_fundable_flag: 1,
    principal: "1200.50",
    for_business: false,
    non_enrolment_exclusion_flag: 0,
    asset_category: "Phone",
    merchant_name: "Raylo",
    transunion_score: "650",
    bbl_change: "1200.50",
  });

  it("maps bridge drilldown rows correctly", async () => {
    mockQuery.mockResolvedValueOnce([[makeBridgeDrilldownRow()]]);

    const result = await queryBridgeDrilldown("2026-02-18", "2026-02-19", 2);

    expect(result.bucket).toBe("2");
    expect(result.date1).toBe("2026-02-18");
    expect(result.date2).toBe("2026-02-19");
    expect(result.totalCount).toBe(1);
    expect(result.rows[0].agreement_number).toBe("AG-200");
    expect(result.rows[0].agreement_started_date).toBe("2026-02-01");
    expect(result.rows[0].bbl_change).toBe(1200.5);
    expect(result.totalBblChange).toBe(1200.5);
  });

  it("handles nullable fields (settled_date, for_business, transunion_score)", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          ...makeBridgeDrilldownRow(),
          settled_d1: { value: "2026-02-15" },
          settled_d2: null,
          for_business: null,
          transunion_score: null,
        },
      ],
    ]);

    const result = await queryBridgeDrilldown("2026-02-18", "2026-02-19", 11);
    const row = result.rows[0];

    expect(row.d1_settled_date).toBe("2026-02-15");
    expect(row.d2_settled_date).toBeNull();
    expect(row.for_business).toBeNull();
    expect(row.transunion_score).toBeNull();
  });

  describe("getBucketFilter (via SQL)", () => {
    const bucketFilters: [number, string][] = [
      [2, "bridge_category IN ('Origination - Eligible'"],
      [3, "bridge_category = 'Cooling-off Cancellation'"],
      [4, "bridge_category = 'Other Cancellation'"],
      [5, "bridge_category = 'Amortisation Backbook'"],
      [6, "bridge_category = 'Origination - Eligible'"],
      [7, "bridge_category IN ('Ineligible Origination - SME'"],
      [8, "bridge_category = 'Ineligible Origination - SME'"],
      [9, "bridge_category = 'Ineligible Origination - Other'"],
      [10, "bridge_category = 'Ineligible Origination - Non-SME Mandatory Enrolment'"],
      [11, "bridge_category IN ('Cure'"],
      [12, "bridge_category = 'Cure - Settled Date Removal'"],
      [13, "bridge_category = 'Increase in Ineligibles'"],
      [14, "bridge_category = 'Newly Eligible'"],
    ];

    for (const [sort, expectedFragment] of bucketFilters) {
      it(`sort ${sort} includes '${expectedFragment}'`, async () => {
        mockQuery.mockResolvedValueOnce([[]]);
        await queryBridgeDrilldown("2026-02-18", "2026-02-19", sort);

        const sql: string = mockQuery.mock.calls[0][0].query;
        expect(sql).toContain(expectedFragment);
      });
    }

    it("default sort (1 = Opening BBL) uses 1=0 (not drillable)", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryBridgeDrilldown("2026-02-18", "2026-02-19", 1);

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("1=0");
    });

    it("sort 15 (Closing BBL) uses 1=0 (not drillable)", async () => {
      mockQuery.mockResolvedValueOnce([[]]);
      await queryBridgeDrilldown("2026-02-18", "2026-02-19", 15);

      const sql: string = mockQuery.mock.calls[0][0].query;
      expect(sql).toContain("1=0");
    });
  });

  it("totalBblChange rounds to 2 decimal places", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        { ...makeBridgeDrilldownRow(), bbl_change: "100.456" },
        { ...makeBridgeDrilldownRow(), bbl_change: "200.789" },
      ],
    ]);

    const result = await queryBridgeDrilldown("2026-02-18", "2026-02-19", 2);
    // 100.456 + 200.789 = 301.245 → Math.round(301.245 * 100) / 100 = 301.25
    expect(result.totalBblChange).toBe(301.25);
  });
});

// ─── queryForecastDecomposition ────────────────────────────────────────────────

describe("queryForecastDecomposition", () => {
  it("maps decomposition rows and returns latestDate", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          snapshot_date: "2026-02-18",
          bbl_total: "81000000",
          originations: "226000",
          amortisation: "67000",
          cancellations: "42000",
          defaults: "5000",
          is_weekend: false,
          day_of_week: 3,
        },
        {
          snapshot_date: "2026-02-19",
          bbl_total: "81200000",
          originations: "230000",
          amortisation: "65000",
          cancellations: "38000",
          defaults: "3000",
          is_weekend: false,
          day_of_week: 4,
        },
      ],
    ]);

    const result = await queryForecastDecomposition(365);

    expect(result.rows).toHaveLength(2);
    expect(result.latestDate).toBe("2026-02-19");
    expect(result.rows[0].originations).toBe(226000);
    expect(result.rows[1].bbl_total).toBe(81200000);
    expect(result.rows[0].is_weekend).toBe(false);
    expect(result.rows[1].day_of_week).toBe(4);
  });

  it("uses 15GB bytes billed limit (self-join query)", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryForecastDecomposition(365);

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.maximumBytesBilled).toBe("15000000000");
  });

  it("returns empty latestDate when no rows", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    const result = await queryForecastDecomposition(365);

    expect(result.rows).toEqual([]);
    expect(result.latestDate).toBe("");
  });
});

// ─── queryQuilamBBLHistory ─────────────────────────────────────────────────────

describe("queryQuilamBBLHistory", () => {
  it("maps date and bbl correctly", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        { snapshot_date: "2026-01-31", bbl_total: "81300000.50" },
        { snapshot_date: "2026-02-01", bbl_total: "81400000.25" },
      ],
    ]);

    const result = await queryQuilamBBLHistory();

    expect(result).toHaveLength(2);
    expect(result[0].date).toBe("2026-01-31");
    expect(result[0].bbl).toBe(81300000.5);
    expect(result[1].date).toBe("2026-02-01");
    expect(result[1].bbl).toBe(81400000.25);
  });

  it("uses standard 5GB bytes billed limit", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryQuilamBBLHistory();

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.maximumBytesBilled).toBe("5000000000");
  });
});

// ─── queryDecompositionDrilldown ───────────────────────────────────────────────

describe("queryDecompositionDrilldown", () => {
  it("maps decomposition agreement rows", async () => {
    mockQuery.mockResolvedValueOnce([
      [
        {
          agreement_number: "AG-300",
          driver: "originations",
          amount: "1500.50",
          outstanding_principal: "1400.00",
          principal_and_interest_due: "1600.00",
        },
        {
          agreement_number: "AG-301",
          driver: "amortisation",
          amount: "67.25",
          outstanding_principal: "1332.75",
          principal_and_interest_due: "1532.75",
        },
      ],
    ]);

    const result = await queryDecompositionDrilldown("2026-02-19");

    expect(result).toHaveLength(2);
    expect(result[0].agreement_number).toBe("AG-300");
    expect(result[0].driver).toBe("originations");
    expect(result[0].amount).toBe(1500.5);
    expect(result[1].driver).toBe("amortisation");
    expect(result[1].outstanding_principal).toBe(1332.75);
  });

  it("uses 15GB bytes billed limit", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryDecompositionDrilldown("2026-02-19");

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.maximumBytesBilled).toBe("15000000000");
  });

  it("passes target_date as parameter", async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await queryDecompositionDrilldown("2026-02-19");

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.params).toEqual({ target_date: "2026-02-19" });
  });
});

// ─── Error propagation ─────────────────────────────────────────────────────────

describe("error propagation", () => {
  it("propagates BigQuery errors from queryDates", async () => {
    mockQuery.mockRejectedValueOnce(new Error("BQ timeout: query exceeded 60s"));

    await expect(queryDates()).rejects.toThrow("BQ timeout: query exceeded 60s");
  });

  it("propagates BigQuery errors from queryBridge", async () => {
    mockQuery.mockRejectedValueOnce(new Error("Access denied"));

    await expect(queryBridge("2026-02-18", "2026-02-19")).rejects.toThrow("Access denied");
  });

  it("propagates BigQuery errors from queryForecastDecomposition", async () => {
    mockQuery.mockRejectedValueOnce(new Error("Exceeded maximumBytesBilled"));

    await expect(queryForecastDecomposition(365)).rejects.toThrow("Exceeded maximumBytesBilled");
  });
});

// ─── SQL safety checks ─────────────────────────────────────────────────────────

describe("SQL safety", () => {
  it("all query functions use parameterised queries", async () => {
    // Run every query function and verify no user-provided values appear in SQL
    const calls: Array<{ fn: () => Promise<unknown>; userValues: string[] }> = [
      { fn: () => queryDates(), userValues: [] },
      { fn: () => queryCovSummary(30), userValues: [] },
      { fn: () => queryDrilldown("A", "2026-02-19"), userValues: ["2026-02-19"] },
      { fn: () => queryBridge("2026-02-18", "2026-02-19"), userValues: ["2026-02-18", "2026-02-19"] },
      { fn: () => queryKPIListing("total_fundable_opb", "2026-02-19"), userValues: ["2026-02-19"] },
      { fn: () => queryAgreementTimeline("AG-TEST", "2026-02-01", "2026-02-19"), userValues: ["AG-TEST", "2026-02-01", "2026-02-19"] },
      { fn: () => queryDataQuality(30), userValues: [] },
      { fn: () => queryBridgeDrilldown("2026-02-18", "2026-02-19", 2), userValues: ["2026-02-18", "2026-02-19"] },
    ];

    for (const { fn, userValues } of calls) {
      mockQuery.mockResolvedValueOnce([[]]);
      await fn();

      const sql: string = mockQuery.mock.calls[mockQuery.mock.calls.length - 1][0].query;

      for (const val of userValues) {
        expect(sql).not.toContain(val);
      }
    }
  });
});
