"use client";

import { useState } from "react";
import Link from "next/link";

function Section({
  title,
  step,
  defaultOpen = false,
  children,
}: {
  title: string;
  step: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="relative">
      {/* Connector line */}
      {step > 1 && (
        <div className="absolute left-1/2 -top-6 w-px h-6 bg-slate-600" />
      )}
      {step < 6 && (
        <div className="absolute left-1/2 -bottom-6 w-px h-6 bg-slate-600" />
      )}
      {/* Arrow */}
      {step > 1 && (
        <div className="absolute left-1/2 -translate-x-1/2 -top-3 text-slate-500 text-xs">
          ▼
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full bg-slate-800 border border-slate-600 rounded-lg p-4 text-left hover:border-slate-500 transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex items-center justify-center w-7 h-7 rounded-full bg-amber-600/20 text-amber-400 text-xs font-bold">
              {step}
            </span>
            <h3 className="text-sm font-semibold text-white">{title}</h3>
          </div>
          <span className="text-slate-400 text-sm select-none">
            {open ? "▾" : "▸"}
          </span>
        </div>
      </button>

      {open && (
        <div className="mt-2 bg-slate-900 border border-slate-700 rounded-lg p-5 space-y-4 text-sm text-slate-300 leading-relaxed">
          {children}
        </div>
      )}
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono text-amber-400 text-xs bg-slate-800 px-1.5 py-0.5 rounded">
      {children}
    </code>
  );
}

function ColumnTable({
  columns,
}: {
  columns: { name: string; description: string }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-700">
            <th className="text-left py-1.5 pr-4 text-slate-400 font-medium">
              Column
            </th>
            <th className="text-left py-1.5 text-slate-400 font-medium">
              Description
            </th>
          </tr>
        </thead>
        <tbody>
          {columns.map((col) => (
            <tr key={col.name} className="border-b border-slate-800">
              <td className="py-1.5 pr-4 font-mono text-amber-400 whitespace-nowrap">
                {col.name}
              </td>
              <td className="py-1.5 text-slate-400">{col.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MethodologyPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/forecast"
          className="text-slate-400 hover:text-white text-sm transition-colors"
        >
          ← Back to Forecast
        </Link>
      </div>
      <div>
        <h1 className="text-2xl font-bold text-white">
          Forecast Methodology
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Data pipeline from BigQuery to the BBL forecast output
        </p>
      </div>

      {/* Pipeline */}
      <div className="space-y-12">
        {/* Stage 1: Data Sources */}
        <Section title="Data Sources" step={1} defaultOpen>
          <p>
            The forecast model consumes data from two BigQuery tables — one for
            historical training (Honeybear) and one for live BBL actuals
            (Quilam).
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
            {/* Honeybear */}
            <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-3 space-y-2">
              <h4 className="text-xs font-semibold text-green-400 uppercase tracking-wide">
                Honeybear Data Tape
              </h4>
              <p className="text-xs text-slate-500 font-mono break-all">
                raylo-production.dbt_production.reports_honey_bear_data_tape_snapshot
              </p>
              <p className="text-xs text-slate-400">
                ~500 days of daily agreement-level snapshots. Provides the
                training history for all 20 ML driver models.
              </p>
              <ColumnTable
                columns={[
                  {
                    name: "_snapshot_date",
                    description: "Daily snapshot date (T-1 convention)",
                  },
                  {
                    name: "agreement_number",
                    description: "Unique agreement identifier",
                  },
                  {
                    name: "outstanding_principal_net",
                    description:
                      "Outstanding principal balance (standard terms)",
                  },
                  {
                    name: "current_default_status",
                    description: "Default flag (0 = performing, 1 = defaulted)",
                  },
                  {
                    name: "loan_term_months",
                    description:
                      "Term bucket: 1 = MR, 12/24/36 = standard terms",
                  },
                  {
                    name: "interest_rate",
                    description: "Annual interest rate (%)",
                  },
                  {
                    name: "settled_date",
                    description:
                      "Date agreement was settled/cancelled (NULL if active)",
                  },
                  {
                    name: "asset_category",
                    description:
                      "Device type (Monitor, Phone, TV, Console, etc.)",
                  },
                  {
                    name: "agreement_started_date",
                    description: "Origination date",
                  },
                  {
                    name: "original_residual_value_amount",
                    description: "Device residual value at origination",
                  },
                  {
                    name: "original_principal_interest_installment_net",
                    description: "Monthly payment amount",
                  },
                  {
                    name: "monthly_rolling_financed_outstanding_principal_net",
                    description: "Balance for monthly rolling agreements",
                  },
                ]}
              />
            </div>

            {/* Quilam */}
            <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-3 space-y-2">
              <h4 className="text-xs font-semibold text-blue-400 uppercase tracking-wide">
                Quilam PPR Snapshots
              </h4>
              <p className="text-xs text-slate-500 font-mono break-all">
                raylo-production.finance.quilam_ppr_daily_snapshot
              </p>
              <p className="text-xs text-slate-400">
                Daily BBL snapshots from the Quilam facility. Used as the
                actual BBL line and starting point for the Monte Carlo
                roll-forward.
              </p>
              <ColumnTable
                columns={[
                  {
                    name: "_snapshot_date",
                    description: "Daily snapshot date",
                  },
                  {
                    name: "borrowing_base_limit_retained_receivables",
                    description: "BBL for retained pool",
                  },
                  {
                    name: "borrowing_base_limit_assetco_receivables",
                    description: "BBL for assetco pool",
                  },
                  {
                    name: "fundable_receivable_flag",
                    description: "1 = fundable (included in BBL)",
                  },
                ]}
              />
              <div className="mt-2 bg-slate-900 rounded p-2">
                <p className="text-xs text-slate-500 font-mono">
                  BBL = SUM(retained + assetco) WHERE fundable = 1
                </p>
              </div>
            </div>
          </div>
        </Section>

        {/* Stage 2: Decomposition */}
        <Section title="Decomposition Query" step={2}>
          <p>
            The decomposition query performs a <strong className="text-white">daily self-join</strong> on
            the Honeybear data tape: each agreement on snapshot day D is paired
            with the same agreement on day D-1. By comparing these pairs, we
            detect four types of daily movements.
          </p>

          <h4 className="text-white font-medium mt-3">
            Term Classification
          </h4>
          <div className="bg-slate-800 rounded p-3 font-mono text-xs text-slate-300 space-y-1 mt-1">
            <p>
              <Code>asset_category = &apos;Monitor&apos;</Code> → <span className="text-blue-400">monitor</span>
            </p>
            <p>
              <Code>loan_term_months = 1</Code> → <span className="text-blue-400">monthly_rolling</span>
            </p>
            <p>
              <Code>loan_term_months = 12</Code> → <span className="text-blue-400">standard_12m</span>
            </p>
            <p>
              <Code>loan_term_months = 24</Code> → <span className="text-blue-400">standard_24m</span>
            </p>
            <p>
              <Code>loan_term_months = 36</Code> → <span className="text-blue-400">standard_36m</span>
            </p>
          </div>

          <h4 className="text-white font-medium mt-4">
            BBL Value per Agreement Type
          </h4>
          <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2 mt-1">
            <li>
              <span className="text-slate-300">Monitor:</span> Present Value of
              remaining monthly payments (PV annuity formula using{" "}
              <Code>interest_rate</Code> and remaining months)
            </li>
            <li>
              <span className="text-slate-300">Monthly Rolling:</span>{" "}
              <Code>monthly_rolling_financed_outstanding_principal_net</Code>
            </li>
            <li>
              <span className="text-slate-300">Standard (12m/24m/36m):</span>{" "}
              <Code>outstanding_principal_net</Code>
            </li>
          </ul>

          <h4 className="text-white font-medium mt-4">Movement Detection</h4>
          <div className="overflow-x-auto mt-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-left py-1.5 pr-4 text-slate-400 font-medium">
                    Movement
                  </th>
                  <th className="text-left py-1.5 text-slate-400 font-medium">
                    Detection Logic
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-800">
                  <td className="py-1.5 pr-4 text-green-400 font-medium">
                    Origination
                  </td>
                  <td className="py-1.5 text-slate-400">
                    Agreement exists today but not yesterday (
                    <Code>prev_agreement IS NULL</Code>), and not already settled
                  </td>
                </tr>
                <tr className="border-b border-slate-800">
                  <td className="py-1.5 pr-4 text-red-400 font-medium">
                    Amortisation
                  </td>
                  <td className="py-1.5 text-slate-400">
                    Same agreement, not settled, not defaulted, and{" "}
                    <Code>prev_bv &gt; curr_bv</Code> (balance decreased via
                    scheduled repayment)
                  </td>
                </tr>
                <tr className="border-b border-slate-800">
                  <td className="py-1.5 pr-4 text-orange-400 font-medium">
                    Cancellation
                  </td>
                  <td className="py-1.5 text-slate-400">
                    <Code>settled_date</Code> appears (early termination) OR
                    agreement disappears entirely from snapshot
                  </td>
                </tr>
                <tr className="border-b border-slate-800">
                  <td className="py-1.5 pr-4 text-purple-400 font-medium">
                    Default
                  </td>
                  <td className="py-1.5 text-slate-400">
                    <Code>current_default_status</Code> flips 0→1 (net of
                    cures where 1→0)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-500 mt-3">
            Each movement is computed per term bucket, producing 20 daily driver
            time series. Per-term origination metrics (AOV, monthly payment,
            device RV, yield) are also extracted.
          </p>
        </Section>

        {/* Stage 3: 20 ML Drivers */}
        <Section title="20 Ridge Regression Models" step={3}>
          <p>
            Each of the 20 movement-by-term combinations is modelled
            independently with L2-regularised ridge regression.
          </p>

          <h4 className="text-white font-medium mt-3">Driver Grid</h4>
          <div className="overflow-x-auto mt-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-left py-1.5 pr-3 text-slate-400 font-medium" />
                  <th className="text-center py-1.5 px-2 text-slate-400 font-medium">
                    12m
                  </th>
                  <th className="text-center py-1.5 px-2 text-slate-400 font-medium">
                    24m
                  </th>
                  <th className="text-center py-1.5 px-2 text-slate-400 font-medium">
                    36m
                  </th>
                  <th className="text-center py-1.5 px-2 text-slate-400 font-medium">
                    MR
                  </th>
                  <th className="text-center py-1.5 px-2 text-slate-400 font-medium">
                    Monitor
                  </th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    label: "Originations",
                    color: "text-green-400",
                    type: "rate",
                    winsorised: true,
                  },
                  {
                    label: "Amortisation",
                    color: "text-red-400",
                    type: "rate",
                    winsorised: false,
                  },
                  {
                    label: "Cancellations",
                    color: "text-orange-400",
                    type: "rate",
                    winsorised: false,
                  },
                  {
                    label: "Defaults",
                    color: "text-purple-400",
                    type: "level",
                    winsorised: true,
                  },
                ].map((row) => (
                  <tr key={row.label} className="border-b border-slate-800">
                    <td className={`py-1.5 pr-3 font-medium ${row.color}`}>
                      {row.label}
                    </td>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <td
                        key={i}
                        className="text-center py-1.5 px-2 text-slate-500"
                      >
                        <span className="text-slate-300">{row.type}</span>
                        {row.winsorised && (
                          <span className="text-slate-600 ml-1">[1,99]</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            <strong className="text-slate-400">rate</strong> = daily % of BBL.{" "}
            <strong className="text-slate-400">level</strong> = absolute daily
            amount. <strong className="text-slate-400">[1,99]</strong> =
            winsorised at 1st/99th percentile to limit outlier influence.
          </p>

          <h4 className="text-white font-medium mt-4">
            19 Features per Model
          </h4>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1 mt-1 text-xs text-slate-400">
            <div>
              <span className="text-slate-500">Calendar:</span>{" "}
              is_weekend, is_saturday, is_monday, is_month_end, is_month_start
            </div>
            <div>
              <span className="text-slate-500">Cyclical:</span>{" "}
              dow_sin/cos, dom_sin/cos, month_sin/cos
            </div>
            <div>
              <span className="text-slate-500">Trend:</span>{" "}
              linear_trend (0→1)
            </div>
            <div>
              <span className="text-slate-500">AR Lags:</span>{" "}
              lag_1, lag_7, lag_28
            </div>
            <div>
              <span className="text-slate-500">Rolling:</span>{" "}
              roll_7d_mean, roll_28d_mean, roll_7d_std
            </div>
            <div>
              <span className="text-slate-500">Scale:</span>{" "}
              prev_bbl (normalised)
            </div>
          </div>

          <h4 className="text-white font-medium mt-4">Phase-Adaptive</h4>
          <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2 mt-1 text-xs">
            <li>
              <span className="text-slate-300">Phase 0 (&lt;30 days):</span>{" "}
              Per-DOW weighted means only (no regression)
            </li>
            <li>
              <span className="text-slate-300">Phase 1 (30-60 days):</span>{" "}
              Ridge with lambda=1.0, restricted to 8 core features
            </li>
            <li>
              <span className="text-slate-300">Phase 2 (60+ days):</span>{" "}
              Ridge with lambda=10.0, all 19 features, exponential recency weighting
            </li>
          </ul>
        </Section>

        {/* Stage 4: Monte Carlo */}
        <Section title="Monte Carlo Simulation" step={4}>
          <p>
            The deterministic component predictions are combined into a
            stochastic simulation with 10,000 future paths.
          </p>

          <h4 className="text-white font-medium mt-3">Two-Pass Calibration</h4>
          <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2 mt-1 text-xs">
            <li>
              <span className="text-slate-300">Pass 1:</span> Run all 20 driver
              models forward through the horizon → raw component-level daily
              predictions
            </li>
            <li>
              <span className="text-slate-300">Pass 2:</span> Calibrate to
              observed per-DOW net daily change + monthly seasonality
              multipliers + book growth factor
            </li>
          </ul>

          <h4 className="text-white font-medium mt-4">Stochastic Layers</h4>
          <div className="space-y-3 mt-1">
            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Geometric Brownian Motion (GBM)
              </h5>
              <p className="text-xs text-slate-500 mt-1 font-mono">
                log(BBL[t]/BBL[t-1]) = drift - sigma^2/2 + sigma * Z
              </p>
              <p className="text-xs text-slate-400 mt-1">
                10,000 paths with drift from the calibrated deterministic
                trajectory. Z ~ N(0,1) via Box-Muller transform.
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                GARCH(1,1) Volatility
              </h5>
              <p className="text-xs text-slate-500 mt-1 font-mono">
                sigma^2[t] = omega + alpha * epsilon^2[t-1] + beta *
                sigma^2[t-1]
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Time-varying volatility captures clustering — high-vol periods
                follow high-vol periods. Fitted via grid search with constraint
                alpha + beta &lt; 1.
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Regime Switching (2-State HMM)
              </h5>
              <p className="text-xs text-slate-400 mt-1">
                Hidden Markov Model detects <span className="text-green-400">growth</span> vs{" "}
                <span className="text-red-400">contraction</span> regimes from
                historical log-returns. Each regime has its own drift and
                volatility. Estimated via Baum-Welch EM algorithm. MC paths can
                switch regimes mid-forecast via probabilistic transitions.
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Jump Diffusion (Merton Model)
              </h5>
              <p className="text-xs text-slate-500 mt-1 font-mono">
                dS/S = (mu - lambda*k)dt + sigma*dW + J*dN
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Rare large shocks (month-end batch processing, marketing
                campaigns) modelled as a Poisson jump process. Jump frequency
                and magnitude estimated from training data outliers (&gt;3
                sigma residuals). Drift-compensated so jumps add tail risk
                without biasing P50.
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Correlated Drivers (Cholesky Decomposition)
              </h5>
              <p className="text-xs text-slate-400 mt-1">
                20x20 historical correlation matrix computed from training
                residuals. Cholesky decomposition (L = cholesky(Sigma))
                transforms independent random numbers into correlated
                innovations — if 12m originations drop in a MC path, 24m and
                36m drop too.
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Bayesian Drift Calibration
              </h5>
              <p className="text-xs text-slate-400 mt-1">
                Conjugate normal-normal Bayesian update blends the Honeybear
                training drift (prior) with Quilam observed drift (likelihood)
                to produce a posterior drift estimate. Ensures the
                Honeybear-trained model tracks Quilam&apos;s actual book
                dynamics.
              </p>
            </div>
          </div>
        </Section>

        {/* Stage 5: Output */}
        <Section title="Forecast Output" step={5}>
          <p>
            The Monte Carlo simulation produces a distribution of BBL paths at
            each forecast horizon day. Key outputs:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
            <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-3 space-y-2">
              <h4 className="text-xs font-semibold text-amber-400 uppercase tracking-wide">
                Fan Chart Percentiles
              </h4>
              <ul className="text-xs text-slate-400 space-y-0.5">
                <li>P10 / P90 — 80% confidence interval</li>
                <li>P25 / P75 — 50% confidence interval</li>
                <li>P50 — Median forecast (central estimate)</li>
              </ul>
            </div>

            <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-3 space-y-2">
              <h4 className="text-xs font-semibold text-amber-400 uppercase tracking-wide">
                Component Decomposition
              </h4>
              <ul className="text-xs text-slate-400 space-y-0.5">
                <li>Per-driver daily amounts for all 20 drivers</li>
                <li>Aggregate originations, amortisation, cancellations, defaults</li>
                <li>Agreement-level drill-down per day</li>
              </ul>
            </div>

            <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-3 space-y-2">
              <h4 className="text-xs font-semibold text-amber-400 uppercase tracking-wide">
                Per-Term Metrics
              </h4>
              <ul className="text-xs text-slate-400 space-y-0.5">
                <li>AOV — Average order value per term bucket</li>
                <li>Monthly payment — Per agreement per term</li>
                <li>Device RV — Residual value at origination</li>
                <li>Yield — Blended interest rate (%)</li>
              </ul>
            </div>

            <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-3 space-y-2">
              <h4 className="text-xs font-semibold text-amber-400 uppercase tracking-wide">
                Risk Analytics
              </h4>
              <ul className="text-xs text-slate-400 space-y-0.5">
                <li>VaR / CVaR at 95% and 99% confidence</li>
                <li>Covenant breach probability at 30/60/90/120 days</li>
                <li>Stress scenarios (origination freeze, default spike, etc.)</li>
              </ul>
            </div>
          </div>
        </Section>

        {/* Stage 6: Continuous Learning */}
        <Section title="Continuous Learning" step={6}>
          <p>
            The model automatically improves as new data arrives daily. Three
            mechanisms drive this:
          </p>

          <div className="space-y-3 mt-3">
            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Full Retrain on Each Run
              </h5>
              <p className="text-xs text-slate-400 mt-1">
                Every forecast run re-queries BigQuery for the latest data and
                fits all 20 ridge regression models fresh. New Quilam BBL
                actuals automatically update the per-DOW growth averages and
                Bayesian drift calibration. The API cache has a 5-minute TTL,
                so new data is picked up promptly.
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Self-Correction (EWMA Bias Learning)
              </h5>
              <p className="text-xs text-slate-400 mt-1">
                On each reforecast, the model compares its previous predictions
                against what actually happened. Per-driver, per-DOW errors are
                computed and fed into an exponential weighted moving average
                (alpha = 0.15). Systematic biases self-correct within 3-4
                reforecast cycles. A cold-start guard requires 3+ observations
                before applying corrections.
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono">
                correction[t] = (1 - alpha) * correction[t-1] + alpha * avgError
              </p>
            </div>

            <div className="bg-slate-800/50 rounded p-3">
              <h5 className="text-xs font-semibold text-slate-300">
                Phase Progression
              </h5>
              <p className="text-xs text-slate-400 mt-1">
                As Quilam accumulates more history, the model automatically
                upgrades its complexity:
              </p>
              <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2 mt-2 text-xs">
                <li>
                  <span className="text-amber-400">Phase 0</span> (&lt;30
                  days) — Per-DOW weighted means only. No regression.
                </li>
                <li>
                  <span className="text-amber-400">Phase 1</span> (30-60
                  days) — Ridge regression with 8 core features, lambda = 1.0
                </li>
                <li>
                  <span className="text-amber-400">Phase 2</span> (60+
                  days) — Full 19-feature ridge regression, lambda = 10.0,
                  exponential recency weighting
                </li>
              </ul>
              <p className="text-xs text-slate-500 mt-2">
                The current phase is shown on the forecast page via the Data
                Maturity Bar.
              </p>
            </div>
          </div>

          <div className="mt-4 bg-slate-800 border border-slate-700 rounded p-3">
            <p className="text-xs text-slate-400">
              <span className="text-white font-medium">Result:</span> With each
              new day of Quilam data, per-DOW estimates become more precise
              (currently ~3 observations per DOW, eventually 70+), seasonal
              patterns emerge, self-correction biases stabilise, and the model
              transitions to more sophisticated regression features.
            </p>
          </div>
        </Section>
      </div>

      {/* Footer */}
      <div className="text-center text-xs text-slate-600 py-4">
        Model trained on Honeybear historical data, calibrated to Quilam BBL actuals via Bayesian drift update.
      </div>
    </div>
  );
}
