import { buildTimeline, computeTimelineSummary } from "@/lib/timeline";
import { AgreementSnapshotRow } from "@/types";

function makeRow(overrides: Partial<AgreementSnapshotRow> = {}): AgreementSnapshotRow {
  return {
    _snapshot_date: "2026-02-19",
    agreement_number: "AGR-001",
    current_funder_name: "Quilam",
    agreement_started_date: "2025-11-15",
    settled_date: null,
    principal_net_total_due: 600,
    loan_term_months: 24,
    for_business: "false",
    transunion_score: 650,
    asset_category: "Phone",
    display_name: "iPhone 15",
    merchant_name: "Apple via Raylo",
    fpc_provider: "MTR",
    advance_rate: 1.0,
    fundable_receivable_flag: 1,
    eligible_receivable_flag: 1,
    qualifying_receivable_flag: 0,
    exception_receivable_flag: 0,
    ineligible_flag: 0,
    fundable_receivables_balance: 600,
    bbl_retained: 0,
    bbl_assetco: 500,
    bbl_total: 500,
    discounted_rv: 180,
    retained_receivable: 0,
    assetco_receivable: 1,
    is_settled_flag: 0,
    rgl_own_book_perch_flag: 1,
    not_greater_than_2_pia_flag: 1,
    not_defaulted_flag: 1,
    transunion_score_flag: 1,
    raylo_score_flag: 1,
    eligible_equipment_type_flag: 1,
    qualifying_equipment_type_flag: 0,
    mandatory_fpa_notification_flag: 1,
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
    ...overrides,
  };
}

describe("timeline", () => {
  describe("buildTimeline", () => {
    it("returns empty array for no rows", () => {
      expect(buildTimeline([], "2026-01-31")).toEqual([]);
    });

    it("classifies first row with new origination date as New Origination", () => {
      const rows = [makeRow({ _snapshot_date: "2026-02-01", agreement_started_date: "2026-02-01" })];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline).toHaveLength(1);
      expect(timeline[0].movement).toBe("New Origination");
      expect(timeline[0].bblDelta).toBeNull(); // no previous
    });

    it("classifies first row with old origination date as Entered Pool", () => {
      const rows = [makeRow({ _snapshot_date: "2026-02-01", agreement_started_date: "2025-11-15" })];
      const timeline = buildTimeline(rows, "2026-02-01");
      expect(timeline[0].movement).toBe("Entered Pool");
    });

    it("detects Amortisation when BBL changes with same AR", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", bbl_total: 500 }),
        makeRow({ _snapshot_date: "2026-02-02", bbl_total: 497 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("Amortisation");
      expect(timeline[1].bblDelta).toBe(-3);
    });

    it("detects Default when AR drops", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", advance_rate: 1.0 }),
        makeRow({ _snapshot_date: "2026-02-02", advance_rate: 0 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("Default");
    });

    it("detects Cure when AR increases", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", advance_rate: 0 }),
        makeRow({ _snapshot_date: "2026-02-02", advance_rate: 1.0 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("Cure");
    });

    it("detects Cooling-off Cancellation (settled within 14 days of start)", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", settled_date: null, agreement_started_date: "2026-01-25" }),
        makeRow({ _snapshot_date: "2026-02-02", settled_date: "2026-02-02", agreement_started_date: "2026-01-25" }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("Cooling-off Cancellation");
    });

    it("detects Other Cancellation (settled after 14 days)", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", settled_date: null, agreement_started_date: "2025-01-01" }),
        makeRow({ _snapshot_date: "2026-02-02", settled_date: "2026-02-02", agreement_started_date: "2025-01-01" }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("Other Cancellation");
    });

    it("detects eligibility flag changes for goodWhen1 flags", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", advance_rate: 1.0, not_defaulted_flag: 1 }),
        makeRow({ _snapshot_date: "2026-02-02", advance_rate: 0, not_defaulted_flag: 0 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].eligibilityChanges.length).toBeGreaterThan(0);
      const defaultChange = timeline[1].eligibilityChanges.find(
        (c) => c.flag === "not_defaulted_flag"
      );
      expect(defaultChange).toBeDefined();
      expect(defaultChange!.from).toBe(1);
      expect(defaultChange!.to).toBe(0);
      expect(defaultChange!.positive).toBe(false); // losing "not defaulted" is bad
    });

    it("detects eligibility flag changes for badWhen1 flags (goodWhen1=false)", () => {
      // ineligible_flag has goodWhen1: false — going 0→1 is bad, going 1→0 is good
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", ineligible_flag: 1 }),
        makeRow({ _snapshot_date: "2026-02-02", ineligible_flag: 0 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      const ineligibleChange = timeline[1].eligibilityChanges.find(
        (c) => c.flag === "ineligible_flag"
      );
      expect(ineligibleChange).toBeDefined();
      expect(ineligibleChange!.from).toBe(1);
      expect(ineligibleChange!.to).toBe(0);
      expect(ineligibleChange!.positive).toBe(true); // losing ineligible = good
    });

    it("detects Settlement Removed when settled_date goes from set to null", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", settled_date: "2026-01-28" }),
        makeRow({ _snapshot_date: "2026-02-02", settled_date: null }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("Settlement Removed");
      expect(timeline[1].movementDetail).toBe("Settlement Removed");
    });

    it("detects No Change when both rows are settled with same AR", () => {
      // Both settled, same AR — the !prev.settled && !curr.settled amortisation check is skipped
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", settled_date: "2026-01-10", bbl_total: 500 }),
        makeRow({ _snapshot_date: "2026-02-02", settled_date: "2026-01-10", bbl_total: 497 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("No Change");
    });

    it("detects No Change when unsettled with identical BBL", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", bbl_total: 500 }),
        makeRow({ _snapshot_date: "2026-02-02", bbl_total: 500 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      expect(timeline[1].movement).toBe("No Change");
    });
  });

  describe("computeTimelineSummary", () => {
    it("computes correct summary for a multi-day timeline", () => {
      const rows = [
        makeRow({ _snapshot_date: "2026-02-01", bbl_total: 500, fundable_receivable_flag: 1 }),
        makeRow({ _snapshot_date: "2026-02-02", bbl_total: 497, fundable_receivable_flag: 1 }),
        makeRow({ _snapshot_date: "2026-02-03", bbl_total: 0, fundable_receivable_flag: 0, advance_rate: 0 }),
        makeRow({ _snapshot_date: "2026-02-04", bbl_total: 490, fundable_receivable_flag: 1, advance_rate: 1.0 }),
      ];
      const timeline = buildTimeline(rows, "2026-01-31");
      const summary = computeTimelineSummary(timeline);

      expect(summary.daysInRange).toBe(4);
      expect(summary.daysFundable).toBe(3);
      expect(summary.netBblChange).toBe(-10); // 490 - 500
      expect(summary.statusChanges).toBeGreaterThan(0); // Default + Cure at minimum
    });

    it("handles single-day timeline", () => {
      const rows = [makeRow({ _snapshot_date: "2026-02-01", bbl_total: 500 })];
      const timeline = buildTimeline(rows, "2026-01-31");
      const summary = computeTimelineSummary(timeline);

      expect(summary.daysInRange).toBe(1);
      expect(summary.netBblChange).toBe(0);
    });
  });
});
