import {
  AgreementSnapshotRow,
  TimelineDay,
  TimelineSummary,
  MovementType,
  EligibilityChange,
} from "@/types";

// goodWhen1 = true means 1 is the "good" state (e.g. fundable, not defaulted)
// goodWhen1 = false means 1 is the "bad" state (e.g. ineligible, asset returned)
const ELIGIBILITY_FLAGS: { key: keyof AgreementSnapshotRow; label: string; goodWhen1: boolean }[] = [
  { key: "fundable_receivable_flag", label: "Fundable", goodWhen1: true },
  { key: "eligible_receivable_flag", label: "Eligible", goodWhen1: true },
  { key: "ineligible_flag", label: "Ineligible", goodWhen1: false },
  { key: "is_settled_flag", label: "Settled", goodWhen1: true },
  { key: "rgl_own_book_perch_flag", label: "Own Book / Perch", goodWhen1: true },
  { key: "not_greater_than_2_pia_flag", label: "PIA \u2264 2", goodWhen1: true },
  { key: "not_defaulted_flag", label: "Not Defaulted", goodWhen1: true },
  { key: "transunion_score_flag", label: "TU Score Eligible", goodWhen1: true },
  { key: "raylo_score_flag", label: "Raylo Score Eligible", goodWhen1: true },
  { key: "eligible_equipment_type_flag", label: "Eligible Equipment", goodWhen1: true },
  { key: "qualifying_equipment_type_flag", label: "Qualifying Equipment", goodWhen1: true },
  { key: "mandatory_fpa_notification_flag", label: "FPA Notification", goodWhen1: true },
  { key: "non_enrolment_exclusion_flag", label: "Non-Enrolment Exclusion", goodWhen1: false },
  { key: "max_original_term_36_flag", label: "Term \u2264 36m", goodWhen1: true },
  { key: "origination_balance_max_flag", label: "Balance \u2264 Max", goodWhen1: true },
  { key: "not_an_employee_flag", label: "Not Employee", goodWhen1: true },
  { key: "non_remediated_nosias_flag", label: "Non-Remediated NOSIAs", goodWhen1: false },
  { key: "deceased_flag", label: "Deceased", goodWhen1: false },
  { key: "eligible_fpc_provider_flag", label: "Eligible FPC Provider", goodWhen1: true },
  { key: "eligible_ltd_company_flag", label: "Eligible Ltd Company", goodWhen1: true },
  { key: "asset_return_flag", label: "Asset Returned", goodWhen1: false },
  { key: "withdrawn_receivable_flag", label: "Withdrawn", goodWhen1: false },
  { key: "designated_ineligible_flag", label: "Designated Ineligible", goodWhen1: false },
];

function detectEligibilityChanges(
  prev: AgreementSnapshotRow,
  curr: AgreementSnapshotRow
): EligibilityChange[] {
  const changes: EligibilityChange[] = [];
  for (const { key, label, goodWhen1 } of ELIGIBILITY_FLAGS) {
    const from = prev[key] as number;
    const to = curr[key] as number;
    if (from !== to) {
      // Positive = moving towards the "good" state
      const positive = goodWhen1 ? to > from : to < from;
      changes.push({ flag: key as string, label, from, to, positive });
    }
  }
  return changes;
}

function classifyMovement(
  prev: AgreementSnapshotRow | null,
  curr: AgreementSnapshotRow,
  date1: string
): { movement: MovementType; detail: string } {
  if (!prev) {
    if (curr.agreement_started_date >= date1) {
      return { movement: "New Origination", detail: "New Origination" };
    }
    return { movement: "Entered Pool", detail: "Entered Pool" };
  }

  // Settlement appeared
  if (!prev.settled_date && curr.settled_date) {
    const started = new Date(curr.agreement_started_date);
    const settled = new Date(curr.settled_date);
    const daysDiff = Math.round(
      (settled.getTime() - started.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysDiff <= 14) {
      return { movement: "Cooling-off Cancellation", detail: "Cooling-off Cancellation" };
    }
    return { movement: "Other Cancellation", detail: "Other Cancellation" };
  }

  // Settlement removed
  if (prev.settled_date && !curr.settled_date) {
    return { movement: "Settlement Removed", detail: "Settlement Removed" };
  }

  // AR increased = Cure
  if (curr.advance_rate > prev.advance_rate) {
    return {
      movement: "Cure",
      detail: `Cure (AR ${(prev.advance_rate * 100).toFixed(0)}% \u2192 ${(curr.advance_rate * 100).toFixed(0)}%)`,
    };
  }

  // AR decreased = Default
  if (curr.advance_rate < prev.advance_rate) {
    return {
      movement: "Default",
      detail: `Default (AR ${(prev.advance_rate * 100).toFixed(0)}% \u2192 ${(curr.advance_rate * 100).toFixed(0)}%)`,
    };
  }

  // Same AR, no settlement changes
  if (!prev.settled_date && !curr.settled_date) {
    const delta = curr.bbl_total - prev.bbl_total;
    if (Math.abs(delta) > 0.01) {
      return { movement: "Amortisation", detail: "Amortisation" };
    }
  }

  return { movement: "No Change", detail: "No Change" };
}

export function buildTimeline(
  rows: AgreementSnapshotRow[],
  date1: string
): TimelineDay[] {
  if (rows.length === 0) return [];

  const timeline: TimelineDay[] = [];

  for (let i = 0; i < rows.length; i++) {
    const curr = rows[i];
    const prev = i > 0 ? rows[i - 1] : null;
    const { movement, detail } = classifyMovement(prev, curr, date1);
    const eligibilityChanges = prev
      ? detectEligibilityChanges(prev, curr)
      : [];
    const bblDelta = prev !== null ? curr.bbl_total - prev.bbl_total : null;

    timeline.push({
      snapshot: curr,
      movement,
      movementDetail: detail,
      bblDelta: bblDelta !== null ? Math.round(bblDelta * 100) / 100 : null,
      eligibilityChanges,
    });
  }

  return timeline;
}

export function computeTimelineSummary(timeline: TimelineDay[]): TimelineSummary {
  const daysInRange = timeline.length;
  const daysFundable = timeline.filter(
    (d) => d.snapshot.fundable_receivable_flag === 1
  ).length;
  const totalAmortisation = timeline
    .filter((d): d is TimelineDay & { bblDelta: number } =>
      d.movement === "Amortisation" && d.bblDelta !== null && d.bblDelta < 0
    )
    .reduce((sum, d) => sum + d.bblDelta, 0);
  const netBblChange =
    daysInRange >= 2
      ? timeline[daysInRange - 1].snapshot.bbl_total - timeline[0].snapshot.bbl_total
      : 0;
  const statusChanges = timeline.filter(
    (d) => d.movement !== "No Change" && d.movement !== "Amortisation"
  ).length;

  return {
    daysInRange,
    daysFundable,
    totalAmortisation: Math.round(totalAmortisation * 100) / 100,
    netBblChange: Math.round(netBblChange * 100) / 100,
    statusChanges,
  };
}
