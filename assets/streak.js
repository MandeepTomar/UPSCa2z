/* UPSC A2Z — streak engine. Pure functions, no storage: the streak is always re-derived
   from the set of active days, so it is identical on every device and can't drift.
   Days are LOCAL calendar days (so a midnight-IST test counts for the right day, DST-safe). */
(function () {
  var MS = 864e5;
  var MILESTONES = [3, 7, 14, 30, 50, 100, 150, 200, 365, 500, 1000];
  var FREEZE_EVERY = 7, FREEZE_MAX = 2;

  function dayNum(d) { var x = new Date(d); return Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / MS); }

  // days: array of day numbers; today: day number.
  // Rules: a day with a test extends the streak. Every 7th consecutive day earns a freeze (max 2).
  // A missed day auto-spends a freeze if you have one, otherwise the streak resets.
  // Today never breaks a streak — it is still open.
  function compute(days, today) {
    var set = {}, list;
    (days || []).forEach(function (d) { d = +d; if (isFinite(d) && d <= today) set[d] = 1; });
    list = Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
    var r = { current: 0, longest: 0, freezes: 0, frozen: {}, set: set, totalDays: list.length,
              activeToday: !!set[today], atRisk: false, hitMilestone: null, next: MILESTONES[0], prev: 0 };
    if (!list.length) return r;
    var streak = 0, fr = 0, longest = 0;
    for (var d = list[0]; d <= today; d++) {
      if (set[d]) {
        streak++; if (streak > longest) longest = streak;
        if (streak % FREEZE_EVERY === 0) fr = Math.min(FREEZE_MAX, fr + 1);
      } else if (d === today) {
        // still open
      } else if (fr > 0 && streak > 0) { fr--; r.frozen[d] = 1; }
      else streak = 0;
    }
    r.current = streak; r.longest = longest; r.freezes = fr;
    r.atRisk = streak > 0 && !r.activeToday;
    if (r.activeToday && MILESTONES.indexOf(streak) !== -1) r.hitMilestone = streak;
    for (var i = 0; i < MILESTONES.length; i++) { if (MILESTONES[i] > streak) { r.next = MILESTONES[i]; break; } r.prev = MILESTONES[i]; r.next = null; }
    return r;
  }

  // The last 7 local days ending today, oldest first: [{n, label, state}]
  function week(res, today) {
    var out = [], L = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    for (var d = today - 6; d <= today; d++) {
      var dow = new Date(d * MS).getUTCDay();
      out.push({ n: d, label: L[dow], state: res.set[d] ? 'done' : res.frozen[d] ? 'frozen' : d === today ? 'today' : 'miss' });
    }
    return out;
  }

  function msLeftToday() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1) - n; }

  window.U2ZStreak = { dayNum: dayNum, compute: compute, week: week, msLeftToday: msLeftToday, MILESTONES: MILESTONES };
})();
