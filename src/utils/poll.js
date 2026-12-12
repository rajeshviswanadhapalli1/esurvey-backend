function getPhase(poll, now = new Date()) {
  if (!poll.published) return 'draft';
  if (poll.closedEarly || now > new Date(poll.endsAt)) return 'ended';
  if (now < new Date(poll.startsAt)) return 'scheduled';
  return 'active';
}

function percentages(counts) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total <= 0) return counts.map(() => 0);
  const raw = counts.map((count) => (count / total) * 100);
  const floors = raw.map((value) => Math.floor(value));
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - floors[index] }))
    .sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; i < remainder; i += 1) floors[order[i].index] += 1;
  return floors;
}

function activeFilter(now = new Date()) {
  return {
    published: true,
    closedEarly: false,
    startsAt: { $lte: now },
    endsAt: { $gte: now },
  };
}

module.exports = { getPhase, percentages, activeFilter };
