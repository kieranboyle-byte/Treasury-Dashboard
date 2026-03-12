"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { ForecastRunResponse, ForecastPoint, ReforecastVarianceRow } from "@/types";
import FanChart from "@/components/FanChart";
import ForecastKPIGrid from "@/components/ForecastKPIGrid";
import VarianceTable from "@/components/VarianceTable";
import ComponentDecomposition from "@/components/ComponentDecomposition";
import ModelDiagnostics from "@/components/ModelDiagnostics";
import DataMaturityBar from "@/components/DataMaturityBar";
import CollapsiblePanel from "@/components/CollapsiblePanel";
import ComingSoon from "@/components/ComingSoon";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { useEntity } from "@/contexts/EntityContext";
import { useFetch } from "@/hooks/useFetch";
import { formatCurrencyCompact } from "@/lib/formatters";

function ModelSummaryPanel({ forecast, backtest }: { forecast: ForecastRunResponse["forecast"]; backtest: ForecastRunResponse["backtest"] }) {
  const fc = forecast.forecast;
  const diag = forecast.diagnostics;
  const actual = forecast.actual;
  const numDrivers = Object.keys(diag.coefficients).length;
  const bblToday = actual.length > 0 ? actual[actual.length - 1].bbl : 0;
  const p50_30 = fc.length >= 30 ? fc[29].p50 : fc[fc.length - 1]?.p50 ?? 0;
  const p50_90 = fc.length >= 90 ? fc[89].p50 : fc[fc.length - 1]?.p50 ?? 0;
  const p50_120 = fc.length >= 120 ? fc[119].p50 : fc[fc.length - 1]?.p50 ?? 0;
  const change30 = bblToday > 0 ? ((p50_30 - bblToday) / bblToday * 100).toFixed(1) : "0";
  const change90 = bblToday > 0 ? ((p50_90 - bblToday) / bblToday * 100).toFixed(1) : "0";

  const metrics = backtest?.metrics;

  // Avg R2
  const r2Values = Object.values(diag.rSquared);
  const avgR2 = r2Values.length > 0 ? (r2Values.reduce((a, b) => a + b, 0) / r2Values.length).toFixed(2) : "N/A";

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg p-6 space-y-5 text-sm text-slate-300 leading-relaxed">
      <div>
        <h3 className="text-base font-semibold text-white mb-2">What This Page Shows</h3>
        <p>
          This page forecasts the <span className="text-white font-medium">Borrowing Base Level (BBL)</span> —
          the total outstanding principal balance of the loan portfolio — over the next {fc.length} days.
          The forecast is generated using a quantitative model trained on {diag.trainingDays} days of
          historical portfolio data.
        </p>
      </div>

      <div>
        <h3 className="text-base font-semibold text-white mb-2">Current Position</h3>
        <p>
          Today&apos;s BBL is <span className="text-white font-medium">{formatCurrencyCompact(bblToday)}</span>.
          The model projects <span className="text-white font-medium">{formatCurrencyCompact(p50_30)}</span> at
          30 days ({change30}%) and <span className="text-white font-medium">{formatCurrencyCompact(p50_90)}</span> at
          90 days ({change90}%). The 120-day endpoint is <span className="text-white font-medium">{formatCurrencyCompact(p50_120)}</span>.
        </p>
      </div>

      <div>
        <h3 className="text-base font-semibold text-white mb-2">How the Model Works</h3>
        <p className="mb-2">
          The BBL is driven by four types of daily movements: <span className="text-green-400">originations</span> (new
          loans added), <span className="text-red-400">amortisation</span> (scheduled repayments),{" "}
          <span className="text-orange-400">cancellations</span> (early terminations), and{" "}
          <span className="text-purple-400">defaults</span> (non-performing write-offs). Each movement type is
          further disaggregated by loan term (12m, 24m, 36m, monthly rolling, monitor), giving{" "}
          <span className="text-white font-medium">{numDrivers} independent statistical models</span>.
        </p>
        <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2">
          <li><span className="text-slate-300">Ridge Regression</span> — Each driver is modelled with L2-regularised
            regression using 19 features (day-of-week, monthly seasonality, lagged values, book size, trend)</li>
          <li><span className="text-slate-300">Monte Carlo Simulation</span> — 10,000 future paths are generated
            using Geometric Brownian Motion to capture uncertainty around the central forecast</li>
          <li><span className="text-slate-300">GARCH(1,1) Volatility</span> — Time-varying volatility captures
            periods of calm vs turbulence in portfolio movements</li>
          <li><span className="text-slate-300">Regime Switching (HMM)</span> — A 2-state Hidden Markov Model detects
            whether the portfolio is in a growth or contraction regime, adjusting volatility accordingly</li>
          <li><span className="text-slate-300">Jump Diffusion (Merton)</span> — Rare large shocks (outlier events)
            are modelled separately from normal daily variation</li>
          <li><span className="text-slate-300">Correlated Drivers (Cholesky)</span> — Cross-driver correlations ensure
            that when one term bucket moves, related buckets move realistically</li>
          <li><span className="text-slate-300">Bayesian Calibration</span> — The model is calibrated to Quilam&apos;s
            actual growth rate using Bayesian updating of the drift parameter</li>
        </ul>
      </div>

      <div>
        <h3 className="text-base font-semibold text-white mb-2">Reading the Chart</h3>
        <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2">
          <li><span className="text-white">White line</span> — Actual observed BBL</li>
          <li><span className="text-amber-400">Amber dashed line</span> — Forecast median (P50 of 10,000 MC paths)</li>
          <li><span className="text-slate-300">Base Case toggle</span> — Deterministic path using mean component rates with adjustable scenario sliders</li>
        </ul>
      </div>

      <div>
        <h3 className="text-base font-semibold text-white mb-2">Model Quality</h3>
        <p>
          The model is in <span className="text-white font-medium">Phase {diag.phase}</span> with
          an average R{"\u00B2"} of <span className="text-white font-medium">{avgR2}</span> across
          all {numDrivers} drivers.
          {metrics && metrics.mape != null && (
            <> Backtest accuracy: MAE of <span className="text-white font-medium">{formatCurrencyCompact(metrics.mae)}</span>,
            MAPE of <span className="text-white font-medium">{metrics.mape.toFixed(1)}%</span>,
            directional accuracy of <span className="text-white font-medium">{((metrics.directionalAccuracy ?? 0) * 100).toFixed(0)}%</span>.</>
          )}
        </p>
      </div>

      <div>
        <h3 className="text-base font-semibold text-white mb-2">Page Sections</h3>
        <ul className="list-disc list-inside space-y-1 text-slate-400 ml-2">
          <li><span className="text-slate-300">KPI Grid</span> — Headline BBL figures at 30/60/90 day horizons plus backtest accuracy metrics</li>
          <li><span className="text-slate-300">Component Decomposition</span> — Daily breakdown of all four movement types with drill-down to individual agreements. Export Model CSV provides the full disaggregated dataset</li>
          <li><span className="text-slate-300">Actuals vs. Forecast</span> — Day-by-day comparison of what was forecast vs what actually happened</li>
          <li><span className="text-slate-300">Risk Analytics</span> — Downside risk quantification (worst-case loss scenarios), scenario analysis (origination freeze, default spike, etc.), and forecast calibration status</li>
          <li><span className="text-slate-300">Model Diagnostics</span> — Per-driver regression coefficients, R{"\u00B2"} scores, residual statistics, regime detection, jump parameters, and top driver correlations</li>
        </ul>
      </div>

      <div className="pt-2 border-t border-slate-700">
        <a href="/forecast/methodology" className="text-amber-400 hover:text-amber-300 text-sm">
          View full methodology and data pipeline →
        </a>
      </div>
    </div>
  );
}

export default function ForecastPage() {
  const { entity, entityLabel } = useEntity();
  const { data, isLoading, error, refetch, mutate } = useFetch<ForecastRunResponse>(
    "/api/forecast/run?horizon=60"
  );
  const [previousForecast, setPreviousForecast] = useState<ForecastPoint[] | undefined>(undefined);
  const [reforecastVariance, setReforecastVariance] = useState<ReforecastVarianceRow[] | undefined>(undefined);
  const [isReforecasting, setIsReforecasting] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const reforecastAbortRef = useRef<AbortController | null>(null);

  // Abort in-flight reforecast on unmount
  useEffect(() => {
    return () => { reforecastAbortRef.current?.abort(); };
  }, []);

  const handleReforecast = useCallback(async () => {
    reforecastAbortRef.current?.abort();
    const controller = new AbortController();
    reforecastAbortRef.current = controller;

    setIsReforecasting(true);
    try {
      const res = await fetch("/api/forecast/run?horizon=60&reforecast=true", {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const newData: ForecastRunResponse = await res.json();

      // Store previous forecast line if returned by API
      if (newData.previousForecast) {
        setPreviousForecast(newData.previousForecast);
      }

      // Store reforecast variance data
      if (newData.reforecastVariance) {
        setReforecastVariance(newData.reforecastVariance);
      }

      // Update useFetch data directly — avoids a redundant second fetch + UI flash
      mutate(newData);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      console.error("Reforecast failed:", err);
    } finally {
      setIsReforecasting(false);
    }
  }, [mutate]);

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  if (isLoading && !data) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <Spinner />
        <p className="text-sm text-slate-400">Running forecast model...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-20">
        <ErrorBanner
          message={`Failed to load forecast: ${error}`}
          onRetry={refetch}
        />
      </div>
    );
  }

  if (!data) {
    return (
      <p className="text-center py-20 text-slate-500">
        No forecast data available.
      </p>
    );
  }

  const { forecast, backtest } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold text-white">Borrowing Base Forecast</h1>
          <button
            onClick={() => setShowSummary((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
              showSummary
                ? "bg-blue-600 text-white"
                : "bg-slate-800 border border-slate-600 text-slate-400 hover:text-white hover:bg-slate-700"
            }`}
            title="Model summary and methodology"
          >
            {showSummary ? "Hide Summary" : "Summary"}
          </button>
          <button
            onClick={() => setShowDiagnostics((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
              showDiagnostics
                ? "bg-blue-600 text-white"
                : "bg-slate-800 border border-slate-600 text-slate-400 hover:text-white hover:bg-slate-700"
            }`}
            title="Model diagnostics"
          >
            {showDiagnostics ? "Hide Diagnostics" : "Diagnostics"}
          </button>
        </div>
        <button
          onClick={handleReforecast}
          disabled={isReforecasting}
          className={`shrink-0 px-4 py-2 text-sm font-medium rounded-md transition-colors ${
            isReforecasting
              ? "bg-slate-700 text-slate-500 cursor-not-allowed"
              : "bg-amber-600 hover:bg-amber-500 text-white"
          }`}
        >
          {isReforecasting ? (
            <span className="flex items-center gap-2">
              <Spinner className="h-3.5 w-3.5" />
              Reforecasting...
            </span>
          ) : (
            "Reforecast"
          )}
        </button>
      </div>

      {showSummary && <ModelSummaryPanel forecast={forecast} backtest={backtest} />}
      {showDiagnostics && <ModelDiagnostics diagnostics={forecast.diagnostics} />}

      <DataMaturityBar
        phase={forecast.diagnostics.phase}
        trainingDays={forecast.diagnostics.trainingDays}
      />

      <FanChart
        actual={forecast.actual}
        forecast={forecast.forecast}
        previousForecast={previousForecast}
        components={forecast.components}
        forecastAccuracy={forecast.forecastAccuracy}
        dailyDriverPredictions={forecast.dailyDriverPredictions}
        trainingData={data.trainingData}
      />

      <ForecastKPIGrid forecast={forecast} backtest={backtest} />

      <CollapsiblePanel title="Component Decomposition" defaultOpen>
        <ComponentDecomposition
          components={forecast.components}
          actual={forecast.actual}
          trainingData={data.trainingData}
          forecast={forecast.forecast}
          dailyDriverPredictions={forecast.dailyDriverPredictions}
        />
      </CollapsiblePanel>

      <CollapsiblePanel title="Actuals vs. Forecast">
        <VarianceTable
          variance={backtest?.variance ?? []}
          reforecastVariance={reforecastVariance}
        />
      </CollapsiblePanel>

    </div>
  );
}
