/**
 * Display-ready labels for admin-facing timestamps.
 *
 * The Admin pages print these strings directly, so responses carry a
 * human-readable label next to the machine-readable ISO value. Labels are
 * rendered in UTC on purpose: the dashboard KPIs and charts use UTC
 * day-aligned windows, and a local-time label would let "Today" disagree with
 * the counts it sits beside.
 */

const TIME = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

const MONTH_DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const MONTH_DAY_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function toDate(value) {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

/** "09:00 AM", or "" for an absent timestamp. */
function displayTime(value) {
  const date = toDate(value);
  return date ? TIME.format(date) : "";
}

/** "Nov 27, 2026", or "" for an absent timestamp. */
function displayDate(value) {
  const date = toDate(value);
  return date ? MONTH_DAY_YEAR.format(date) : "";
}

/**
 * "Today, 10:24 AM" / "Yesterday, 11:30 PM" / "Nov 25, 09:10 AM".
 * `now` is injectable so tests are deterministic.
 */
function displayDateTime(value, now = new Date()) {
  const date = toDate(value);
  if (!date) return "";

  const today = dayKey(now);
  const day = dayKey(date);
  const yesterday = dayKey(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1))
  );

  const time = TIME.format(date);
  if (day === today) return `Today, ${time}`;
  if (day === yesterday) return `Yesterday, ${time}`;
  return `${MONTH_DAY.format(date)}, ${time}`;
}

module.exports = {
  displayTime,
  displayDate,
  displayDateTime,
};
