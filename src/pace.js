// Frame pacing: stop the splat renderer from re-sorting when nothing has moved.
//
// Spark draws splats back to front, in an order it works out by reading every splat's distance back
// from the GPU, sorting in a worker and uploading the result. With 4.5 million splats on this floor
// each of those rounds stalls the page for 50 to 70 ms. Spark starts a new round whenever the splats
// are re-shaded, and this game re-shades them every frame (the monitors flicker, the dark follows
// your eyes), so it was sorting back to back, about three stalls a second, even when you stood
// perfectly still. Measured 2026-11-19 in a real-time run: one frame in ten took 20 to 70 ms, and
// none of that time was in the game's own update or drawing.
//
// The order is by distance from your eyes (sortRadial), so it only changes when something MOVES:
// you, or one of the things that walk the floor. Turning your head changes nothing. So: a new sort
// only when one of the watched points has moved more than its distance since the last one, when
// the set of splats itself has changed (something shown or hidden), or when `maxAge` ms have gone
// by (small things drift: dust, a bag swinging).
//
// How far is far enough: checked with the lights on (the harshest test) by freezing the order and
// stepping the camera 0.45 m and 1.2 m down the corridor: no visible difference from a fresh sort.
// So the camera gets 0.4 m (`move`); things that walk about among the walls get less (`others`).
//
//   steadySort(spark, () => [camera.position, bill?.anim.root.pos, ...])   // the first is the camera; null entries are fine
//
// window.__pace reports what it is doing: { sorts, skipped, last }.
export function steadySort(spark, points, o = {}) {
  const move2 = (o.move ?? 0.4) ** 2, others2 = (o.others ?? 0.15) ** 2, maxAge = o.maxAge ?? 3000, minGap = o.minGap ?? 0;
  const last = [], stats = { sorts: 0, skipped: 0, last: 0, on: true, ms: 0, rounds: [] };      // ms: how long the last round took, start to finish; rounds: the last few
  let lastAt = 0, lastMap = null;
  const sort = spark.driveSort.bind(spark);
  spark.driveSort = function () {
    // already sorting, nothing to sort, or switched off: Spark's own logic decides
    if (!stats.on) { const was = spark.sorting, run = sort(); if (!was && spark.sorting) stats.sorts++; return run; }      // switched off (for comparing): Spark's own pace, still counted
    if (spark.sorting || !spark.sortDirty) return sort();
    const now = performance.now(), map = spark.current?.mappingVersion, pts = points();
    let moved = lastAt === 0 || map !== lastMap;
    for (let i = 0; i < pts.length && !moved; i++) {
      const p = pts[i], q = last[i];
      if (!p !== !q) moved = true;                                             // it appeared, or went
      else if (p && (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 > (i ? others2 : move2)) moved = true;
    }
    if ((!moved && now - lastAt < maxAge) || (map === lastMap && now - lastAt < minGap)) { stats.skipped++; return Promise.resolve(); }
    const run = sort();
    if (spark.sorting) {                                                       // it really did start one (it sets this before its first await)
      lastAt = now; lastMap = map; stats.sorts++; stats.last = now;
      run.then(() => { stats.ms = performance.now() - now; stats.rounds.push(Math.round(stats.ms)); if (stats.rounds.length > 12) stats.rounds.shift(); }, () => {});
      for (let i = 0; i < pts.length; i++) { const p = pts[i]; last[i] = p ? { x: p.x, y: p.y, z: p.z } : null; }
      last.length = pts.length;
    }
    return run;
  };
  return stats;
}
