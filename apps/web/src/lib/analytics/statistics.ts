export type DistributionSummary = {
  sampleSize: number;
  average: number | null;
  median: number | null;
  p75: number | null;
  p90: number | null;
};

export type TargetMetricInput = {
  actualMinutes: number | null;
  targetMinutes: number | null;
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function percentile(values: readonly number[], percentileValue: number): number | null {
  const eligible = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (eligible.length === 0) return null;
  const bounded = Math.min(1, Math.max(0, percentileValue));
  const index = (eligible.length - 1) * bounded;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return round(eligible[lower]!);
  const weight = index - lower;
  return round(eligible[lower]! * (1 - weight) + eligible[upper]! * weight);
}

export function summarizeDistribution(values: readonly number[]): DistributionSummary {
  const eligible = values.filter(Number.isFinite);
  return {
    sampleSize: eligible.length,
    average:
      eligible.length === 0
        ? null
        : round(eligible.reduce((sum, value) => sum + value, 0) / eligible.length),
    median: percentile(eligible, 0.5),
    p75: percentile(eligible, 0.75),
    p90: percentile(eligible, 0.9),
  };
}

export function summarizeTargets(inputs: readonly TargetMetricInput[]) {
  const eligible = inputs.filter(
    (input): input is { actualMinutes: number; targetMinutes: number } =>
      input.actualMinutes != null &&
      Number.isFinite(input.actualMinutes) &&
      input.actualMinutes >= 0 &&
      input.targetMinutes != null &&
      Number.isFinite(input.targetMinutes) &&
      input.targetMinutes >= 0
  );
  const achieved = eligible.filter((input) => input.actualMinutes <= input.targetMinutes).length;
  const earnedStandardMinutes = round(
    eligible.reduce((sum, input) => sum + input.targetMinutes, 0)
  );
  const elapsedMinutes = round(
    eligible.reduce((sum, input) => sum + input.actualMinutes, 0)
  );

  return {
    eligibleFiles: eligible.length,
    achievedFiles: achieved,
    achievementRatePercent:
      eligible.length === 0 ? null : round((achieved / eligible.length) * 100),
    earnedStandardMinutes,
    elapsedMinutes,
    elapsedEfficiencyPercent:
      eligible.length === 0 || elapsedMinutes <= 0
        ? null
        : round((earnedStandardMinutes / elapsedMinutes) * 100),
  };
}

