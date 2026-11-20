/**
 * @param {string} yyyymmdd e.g. `20050104`
 * @returns {string | null} YYYY-MM-DD, or null when it isn't a real calendar day
 */
export const isoDate = (yyyymmdd) => {
  if (!/^\d{8}$/.test(yyyymmdd)) {
    return null;
  }

  const [year, month, day] = [yyyymmdd.slice(0, 4), yyyymmdd.slice(4, 6), yyyymmdd.slice(6, 8)].map(
    Number,
  );
  const check = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === (month ?? 0) - 1 &&
    check.getUTCDate() === day;

  return real ? `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}` : null;
};
