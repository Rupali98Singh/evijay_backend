const asDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const inclusiveEnd = (value) => {
  const date = asDate(value);
  if (!date) return null;

  if (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  ) {
    date.setUTCHours(23, 59, 59, 999);
  }

  return date;
};

const addActiveCalendarDays = (days, from, toExclusive) => {
  if (toExclusive <= from) return;

  const day = new Date(from);
  day.setUTCHours(0, 0, 0, 0);

  while (day < toExclusive) {
    days.add(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
};

export const getAssignmentActiveIntervals = (
  assignment,
  requestedFrom = null,
  requestedTo = null
) => {
  const start = asDate(assignment.startDate);
  const end = inclusiveEnd(assignment.endDate);
  if (!start || !end || start > end) return [];

  const from = requestedFrom ? asDate(requestedFrom) : start;
  const to = requestedTo ? asDate(requestedTo) : end;
  if (!from || !to || from > to) return [];

  const windowStart = new Date(Math.max(start.getTime(), from.getTime()));
  const windowEnd = new Date(Math.min(end.getTime(), to.getTime()));
  if (windowEnd < windowStart) return [];
  const windowEndExclusive = new Date(windowEnd.getTime() + 1);

  const history = (assignment.statusHistory || [])
    .map((item) => ({ status: item.status, changedAt: asDate(item.changedAt) }))
    .filter((item) => item.changedAt)
    .sort((left, right) => left.changedAt - right.changedAt);

  if (history.length === 0) {
    return assignment.status === "Active"
      ? [{ from: windowStart, toExclusive: windowEndExclusive }]
      : [];
  }

  const intervals = [];
  let status = history[0].status;
  let cursor = windowStart;

  for (const event of history) {
    if (event.changedAt <= windowStart) {
      status = event.status;
      continue;
    }

    if (event.changedAt >= windowEndExclusive) break;

    if (status === "Active") {
      intervals.push({ from: cursor, toExclusive: event.changedAt });
    }

    cursor = event.changedAt;
    status = event.status;
  }

  if (status === "Active") {
    intervals.push({ from: cursor, toExclusive: windowEndExclusive });
  }

  return intervals;
};

export const getAssignmentActiveDays = (assignment, now = new Date()) => {
  const intervals = getAssignmentActiveIntervals(assignment, null, now);
  const days = new Set();
  intervals.forEach((interval) =>
    addActiveCalendarDays(days, interval.from, interval.toExclusive)
  );
  return days.size;
};

export const getAssignmentEndOfDay = (value) => inclusiveEnd(value);
