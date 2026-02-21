"use client";

import type { ForecastDiagnostics, DriverName } from "@/types";
import { formatDriverLabel, formatDisplayDate } from "@/lib/formatters";

interface ModelDiagnosticsProps {
  diagnostics: ForecastDiagnostics;
}

function r2BadgeClass(r2: number): string {
  if (r2 > 0.5) return "bg-green-500/20 text-green-400 border-green-500/30";
  if (r2 >= 0.2) return "bg-amber-500/20 text-amber-400 border-amber-500/30";
  return "bg-red-500/20 text-red-400 border-red-500/30";
}

/** Format small coefficients with enough significant digits to be readable. */
function formatCoeff(value: number): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  // Use scientific notation for very small values
  if (abs < 0.0001) return value.toExponential(2);
  // Use 6 decimal places for small rate-type coefficients
  if (abs < 0.01) return value.toFixed(6);
  return value.toFixed(4);
}

export default function ModelDiagnostics({
  diagnostics,
}: ModelDiagnosticsProps) {
  const driverNames = Object.keys(diagnostics.coefficients) as DriverName[];

  const formatPaths = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(0)}k` : String(n));

  return (
    <div className="space-y-6">
      {/* Model metadata */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-400">
        <span>Phase: <span className="text-slate-200">{diagnostics.phase}</span></span>
        <span>Training Days: <span className="text-slate-200">{diagnostics.trainingDays}</span></span>
        <span>Last Retrained: <span className="text-slate-200">{formatDisplayDate(diagnostics.lastRetrained)}</span></span>
        <span>Block Length: <span className="text-slate-200">{diagnostics.blockLength}</span></span>
        <span>Paths: <span className="text-slate-200">{formatPaths(diagnostics.paths)}</span></span>
      </div>

      {/* Regime-Switching HMM */}
      {diagnostics.regime && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-200">Regime Detection (2-State HMM)</h4>
          <div className="bg-slate-800/50 rounded-md p-3">
            <div className="flex items-center gap-3 mb-2">
              <div className={`w-2.5 h-2.5 rounded-full ${diagnostics.regime.currentRegimeProb > 0.5 ? "bg-green-500" : "bg-amber-500"}`} />
              <span className="text-xs text-slate-300">
                Current regime: <span className="font-semibold text-slate-100">{diagnostics.regime.currentRegimeProb > 0.5 ? "Growth" : "Contraction"}</span>
                {" "}({(Math.max(diagnostics.regime.currentRegimeProb, 1 - diagnostics.regime.currentRegimeProb) * 100).toFixed(0)}% confidence)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-slate-500 uppercase text-[10px] mb-1">Growth State</p>
                <p className="text-slate-300">Drift: <span className="tabular-nums text-slate-100">{((diagnostics.regime.drifts[0] ?? 0) * 100).toFixed(4)}%</span></p>
                <p className="text-slate-300">Vol: <span className="tabular-nums text-slate-100">{((diagnostics.regime.vols[0] ?? 0) * 100).toFixed(4)}%</span></p>
              </div>
              <div>
                <p className="text-slate-500 uppercase text-[10px] mb-1">Contraction State</p>
                <p className="text-slate-300">Drift: <span className="tabular-nums text-slate-100">{((diagnostics.regime.drifts[1] ?? 0) * 100).toFixed(4)}%</span></p>
                <p className="text-slate-300">Vol: <span className="tabular-nums text-slate-100">{((diagnostics.regime.vols[1] ?? 0) * 100).toFixed(4)}%</span></p>
              </div>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Transition: P(G→C) = {((1 - (diagnostics.regime.transitionMatrix[0]?.[0] ?? 1)) * 100).toFixed(1)}%,
              P(C→G) = {((1 - (diagnostics.regime.transitionMatrix[1]?.[1] ?? 1)) * 100).toFixed(1)}%
            </div>
          </div>
        </div>
      )}

      {/* Jump-Diffusion Parameters */}
      {diagnostics.jump && diagnostics.jump.lambda > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-200">Jump-Diffusion (Merton)</h4>
          <div className="bg-slate-800/50 rounded-md p-3">
            <div className="grid grid-cols-4 gap-4 text-xs">
              <div>
                <p className="text-slate-500 uppercase text-[10px]">Jump Intensity</p>
                <p className="text-slate-100 tabular-nums">{(diagnostics.jump.lambda * 100).toFixed(1)}% / day</p>
              </div>
              <div>
                <p className="text-slate-500 uppercase text-[10px]">Mean Jump</p>
                <p className="text-slate-100 tabular-nums">{(diagnostics.jump.muJ * 100).toFixed(3)}%</p>
              </div>
              <div>
                <p className="text-slate-500 uppercase text-[10px]">Jump Vol</p>
                <p className="text-slate-100 tabular-nums">{(diagnostics.jump.sigmaJ * 100).toFixed(3)}%</p>
              </div>
              <div>
                <p className="text-slate-500 uppercase text-[10px]">Outliers Detected</p>
                <p className="text-slate-100 tabular-nums">{diagnostics.jump.outlierCount}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top Driver Correlations */}
      {diagnostics.correlationSample && diagnostics.correlationSample.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-200">Top Driver Correlations (Cholesky)</h4>
          <div className="bg-slate-800/50 rounded-md overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-slate-400 uppercase px-3 py-2 text-left font-semibold">Driver 1</th>
                  <th className="text-slate-400 uppercase px-3 py-2 text-left font-semibold">Driver 2</th>
                  <th className="text-slate-400 uppercase px-3 py-2 text-right font-semibold">Correlation</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics.correlationSample.map((c, i) => (
                  <tr key={i} className="border-b border-slate-700/50">
                    <td className="px-3 py-1.5 text-slate-300">{formatDriverLabel(c.driver1 as DriverName)}</td>
                    <td className="px-3 py-1.5 text-slate-300">{formatDriverLabel(c.driver2 as DriverName)}</td>
                    <td className={`px-3 py-1.5 text-right tabular-nums font-medium ${c.corr > 0.5 ? "text-green-400" : c.corr < -0.3 ? "text-red-400" : "text-slate-100"}`}>
                      {c.corr.toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {driverNames.map((driver) => {
        const coeffs = diagnostics.coefficients[driver];
        const r2 = diagnostics.rSquared[driver];
        const residuals = diagnostics.residualStats[driver];

        return (
          <div key={driver} className="space-y-2">
            {/* Driver header */}
            <div className="flex items-center gap-3">
              <h4 className="text-sm font-semibold text-slate-200">
                {formatDriverLabel(driver)}
              </h4>
              <span
                className={`text-xs font-medium px-2 py-0.5 rounded border ${r2BadgeClass(r2 ?? 0)}`}
              >
                R&sup2; = {(r2 ?? 0).toFixed(3)}
              </span>
            </div>

            {/* Coefficients table */}
            <div className="bg-slate-800/50 rounded-md overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-700">
                    <th className="text-slate-400 uppercase px-3 py-2 text-left font-semibold">
                      Feature
                    </th>
                    <th className="text-slate-400 uppercase px-3 py-2 text-right font-semibold">
                      Value
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(coeffs).map(([feature, value]) => (
                    <tr key={feature} className="border-b border-slate-700/50">
                      <td className="px-3 py-1.5 text-slate-300">
                        {feature}
                      </td>
                      <td className="px-3 py-1.5 text-slate-100 text-right tabular-nums">
                        {formatCoeff(value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Residual statistics */}
            {residuals && (
              <div className="flex gap-6 text-xs text-slate-400">
                <span>
                  Mean:{" "}
                  <span className="text-slate-200 tabular-nums">
                    {formatCoeff(residuals.mean)}
                  </span>
                </span>
                <span>
                  Std Dev:{" "}
                  <span className="text-slate-200 tabular-nums">
                    {formatCoeff(residuals.stddev)}
                  </span>
                </span>
                <span>
                  Skewness:{" "}
                  <span className="text-slate-200 tabular-nums">
                    {residuals.skewness.toFixed(4)}
                  </span>
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
