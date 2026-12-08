export const GRADING_BANDS = [
  { code: 'EE1', label: 'Exceeding Expectations', min: 90, max: 100, points: 8 },
  { code: 'EE2', label: 'Exceeding Expectations', min: 75, max: 89, points: 7 },
  { code: 'ME1', label: 'Meeting Expectations', min: 58, max: 74, points: 6 },
  { code: 'ME2', label: 'Meeting Expectations', min: 41, max: 57, points: 5 },
  { code: 'AE1', label: 'Approaching Expectations', min: 31, max: 40, points: 4 },
  { code: 'AE2', label: 'Approaching Expectations', min: 21, max: 30, points: 3 },
  { code: 'BE1', label: 'Below Expectations', min: 11, max: 20, points: 2 },
  { code: 'BE2', label: 'Below Expectations', min: 0, max: 10, points: 1 }
];

// The percentage is rounded to a whole number before assigning the KJSEA band.
// The displayed mark ranges are the exact integer scores that round into each band.
export function markRanges(totalMarks) {
  const total = Math.max(1, Math.round(Number(totalMarks) || 1));
  return GRADING_BANDS.map((band) => {
    const minMark = Math.max(0, Math.ceil(((band.min - 0.5) / 100) * total - 1e-10));
    const maxMark = Math.min(total, Math.ceil(((band.max + 0.5) / 100) * total - 1e-10) - 1);
    return { ...band, minMark, maxMark, possible: minMark <= maxMark };
  });
}

export function gradeScore(score, totalMarks) {
  const total = Math.max(1, Number(totalMarks) || 1);
  const numeric = Math.min(total, Math.max(0, Number(score) || 0));
  const percentage = Math.round((numeric / total) * 100);
  const band = GRADING_BANDS.find((item) => percentage >= item.min && percentage <= item.max) || GRADING_BANDS.at(-1);
  return { score: numeric, total, percentage, ...band };
}
