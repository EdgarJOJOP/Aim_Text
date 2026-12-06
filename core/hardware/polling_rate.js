/**
 * polling_rate.js — 轮询率估计(纯函数, 可在 Node 里逐分支验证)
 *
 * 为什么需要它：
 *   旧实现用「事件总数 ÷ 从第一次移动到测试结束的总时长」，把瞄准停顿、换靶间隔、思考时间
 *   全算进了分母 → 40 轮的长测试会把 1000Hz 鼠标测成几十 Hz。手柄侧则用 2ms 定时采样计数，
 *   上限 500Hz，1000Hz 手柄只能测出 500 并被当成真实值。
 *
 * 这里改成「看相邻事件的时间间隔分布」：
 *   - 硬件以固定周期发包，间隔会在 1/轮询率 附近形成一个尖峰；
 *   - 停顿/掉帧产生的大间隔(>50ms)整段丢弃，不进入分母；
 *   - 取最密集的那个间隔簇的均值，再吸附到最近的常见档位(125/250/500/1000/2000/4000/8000)，
 *     只有相对误差 ≤10% 才吸附，否则报原始值并标 raw。
 *
 * ★ 8K(8000Hz)支持：
 *   8000Hz 的包间隔是 0.125ms，能不能测出来取决于浏览器给事件时间戳的"量子"(时间戳最小步长)：
 *   - 时间戳分辨率 5µs   → 0.125ms = 25 个量子，可以分辨 → 直接给出 8000Hz；
 *   - 时间戳分辨率 0.1ms  → 0.125ms 只能落在 0.1/0.2 两个格子里，物理上分辨不出 8K。
 *   所以这里先估计量子 q，再用「间隔 < 3q」判定"分辨率不足"，此时不编造精确值，
 *   而是给一个可证明的下界(1000/(中心间隔+q))，并在文案里提示"可手动填写已知轮询率"。
 *   手填值由上层(测试报告)以 source=manual 优先采用。
 */
(function (root) {
  'use strict';

  var STANDARD = [125, 250, 500, 1000, 2000, 4000, 8000];
  var MIN_INTERVAL_MS = 0.02;   // 同一微秒内重复时间戳/重复包, 丢弃(< 20µs)
  var MAX_INTERVAL_MS = 50;     // 停顿/掉帧, 丢弃
  var SNAP_TOLERANCE = 0.10;
  var COARSE_GRID_MS = 0.1;     // 浏览器常见的时间戳粒度(未开启跨源隔离时)
  var COARSE_MAX_PERIOD = 0.45; // 周期小于此值且看不到 0.1ms 以下的细节 → 判定为分辨率不足

  function round1(v) { return Math.round(v * 10) / 10; }
  function round2(v) { return Math.round(v * 100) / 100; }
  function round4(v) { return Math.round(v * 10000) / 10000; }

  function median(arr) {
    if (!arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  /**
   * 数据里是否存在"0.1ms 网格之外的细节"。
   * 8K 的间隔是 0.125ms：如果时间戳被夹到 0.1ms，所有间隔都会落在 0.1/0.2/0.3 上；
   * 如果分辨率足够(5µs)，就会出现 0.125 这种不在 0.1 网格上的值。
   */
  function hasSubGridDetail(diffs) {
    for (var i = 0; i < diffs.length; i++) {
      var r = diffs[i] / COARSE_GRID_MS;
      if (Math.abs(r - Math.round(r)) > 0.02) return true;
    }
    return false;
  }

  /** 取最密集的间隔簇；桶宽按中位数的 5%，避免抖动被粗桶切碎 */
  function densestCluster(diffs, binW) {
    if (!diffs || !diffs.length) return null;
    binW = binW || Math.max(0.005, median(diffs) * 0.05);
    var bin = {}, i, k;
    for (i = 0; i < diffs.length; i++) {
      k = Math.round(diffs[i] / binW);
      bin[k] = (bin[k] || 0) + 1;
    }
    var bestK = null, bestC = -1;
    for (var kk in bin) {
      if (bin[kk] > bestC) { bestC = bin[kk]; bestK = Number(kk); }
    }
    if (bestK === null) return null;
    var center = bestK * binW;
    var tol = Math.max(binW, center * 0.15);
    var sum = 0, n = 0;
    for (i = 0; i < diffs.length; i++) {
      if (Math.abs(diffs[i] - center) <= tol) { sum += diffs[i]; n++; }
    }
    if (!n) return null;
    return { modeMs: sum / n, count: n, share: n / diffs.length, centerMs: center, binW: binW };
  }

  /**
   * @param {number[]} timestamps 事件时间戳(ms, 可为 performance.now / event.timeStamp)
   * @param {{minSamples?:number}} [opts]
   * @returns {{ok:boolean, reason?:string, hz?:number|null, rawHz?:number, modeMs?:number,
   *            samples?:number, limited?:boolean, limitReason?:string, lowerBoundHz?:number|null,
   *            quantumMs?:number, snappedTo?:number|null, errorPct?:number,
   *            reliability?:string, clusterShare?:number}}
   */
  function estimate(timestamps, opts) {
    opts = opts || {};
    var minSamples = opts.minSamples || 8;
    if (!timestamps || !timestamps.length) return { ok: false, reason: '没有时间戳样本' };
    var ts = [];
    for (var i = 0; i < timestamps.length; i++) {
      var v = Number(timestamps[i]);
      if (isFinite(v)) ts.push(v);
    }
    if (ts.length < 2) return { ok: false, reason: '有效时间戳不足' };
    ts.sort(function (a, b) { return a - b; });
    var diffs = [], dups = 0;
    for (var j = 1; j < ts.length; j++) {
      var d = ts[j] - ts[j - 1];
      if (d < MIN_INTERVAL_MS) { dups++; continue; }
      if (d <= MAX_INTERVAL_MS) diffs.push(d);
    }
    if (diffs.length < minSamples) return { ok: false, reason: '有效间隔样本不足(' + diffs.length + ')' };
    var subGrid = hasSubGridDetail(diffs);
    var cluster = densestCluster(diffs);
    if (!cluster) return { ok: false, reason: '间隔分布无稳定簇' };
    var modeMs = cluster.modeMs;
    var rawHz = 1000 / modeMs;
    // ★ 分辨率判定: 周期低于 0.45ms(>2200Hz) 且数据里看不到 0.1ms 网格以下的细节
    //   → 浏览器时间戳被夹在 0.1ms，8000Hz(0.125ms) 与 10000Hz(0.1ms) 无法区分
    var coarse = !subGrid && modeMs < COARSE_MAX_PERIOD;
    var limited = coarse || modeMs < 3 * MIN_INTERVAL_MS;
    var limitReason = coarse ? 'clock-resolution' : (limited ? 'sampling-cap' : null);
    var quantum = subGrid ? 0.005 : COARSE_GRID_MS;
    // 可证明下界: 真间隔最长为 (中心+粒度)，对应频率下界
    var lowerBoundHz = limited ? Math.round(1000 / (modeMs + quantum)) : null;
    var snappedTo = null, bestErr = Infinity;
    for (var s = 0; s < STANDARD.length; s++) {
      var err = Math.abs(rawHz - STANDARD[s]) / STANDARD[s];
      if (err <= SNAP_TOLERANCE && err < bestErr) { bestErr = err; snappedTo = STANDARD[s]; }
    }
    var hz = snappedTo || Math.round(rawHz);
    var rel = 'low';
    if (cluster.count >= 200 && cluster.share >= 0.5) rel = 'high';
    else if (cluster.count >= 50 && cluster.share >= 0.35) rel = 'medium';
    return {
      ok: true,
      hz: limited ? null : hz,          // 分辨率不足时不编造精确值
      rawHz: round1(rawHz),
      modeMs: round4(modeMs),
      quantumMs: quantum,
      samples: diffs.length,
      droppedDup: dups,
      limited: limited,
      limitReason: limitReason,
      lowerBoundHz: lowerBoundHz,
      snappedTo: limited ? null : snappedTo,
      errorPct: (!limited && snappedTo) ? round1(bestErr * 100) : null,
      reliability: rel,
      clusterShare: round2(cluster.share)
    };
  }

  /** 直接给间隔(ms)时用, 例如 gamepad.timestamp 的相邻差值 */
  function estimateFromDiffs(diffs, opts) {
    if (!diffs || !diffs.length) return { ok: false, reason: '没有间隔样本' };
    var ts = [0];
    for (var i = 0; i < diffs.length; i++) {
      var d = Number(diffs[i]);
      if (!isFinite(d)) continue;
      ts.push(ts[ts.length - 1] + Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, d)));
    }
    var r = estimate(ts, opts);
    if (r.ok) r.source = 'intervals';
    return r;
  }

  /** 人话描述(报告/提示用) */
  function describe(r) {
    if (!r || !r.ok) return '未测到';
    if (r.limited) {
      var lb = r.lowerBoundHz ? ('≥' + r.lowerBoundHz + ' Hz') : (r.hz ? ('≥' + r.hz + ' Hz') : '无法分辨');
      var q = r.quantumMs ? ('时间戳分辨率 ' + r.quantumMs + 'ms') : '采样上限';
      return lb + '（' + q + '，' + (r.quantumMs >= 0.05 ? '8K 需手动填写' : '真实可能更高') + '）';
    }
    var tag = r.reliability === 'high' ? '（稳定）' : r.reliability === 'medium' ? '（一般）' : '（样本少，仅供参考）';
    return String(r.hz) + ' Hz' + tag;
  }

  /** 手填值 → 统一的结果对象(供报告/批次使用) */
  function fromDeclared(hz, source) {
    var v = Number(hz);
    if (!isFinite(v) || v <= 0 || v > 8000) return { ok: false, reason: '手填值无效(1~8000)' };
    return {
      ok: true, hz: Math.round(v), rawHz: Math.round(v), limited: false,
      reliability: 'declared', source: source || 'manual', samples: null,
      quantumMs: null, lowerBoundHz: null, snappedTo: null, errorPct: null
    };
  }

  var PollingRate = {
    STANDARD: STANDARD,
    MIN_INTERVAL_MS: MIN_INTERVAL_MS,
    MAX_INTERVAL_MS: MAX_INTERVAL_MS,
    SNAP_TOLERANCE: SNAP_TOLERANCE,
    MAX_HZ: 8000,
    estimate: estimate,
    estimateFromDiffs: estimateFromDiffs,
    describe: describe,
    fromDeclared: fromDeclared,
    _densestCluster: densestCluster,
    _hasSubGridDetail: hasSubGridDetail,
    _median: median
  };

  root.PollingRate = PollingRate;
  if (typeof module !== 'undefined' && module.exports) module.exports = PollingRate;
})(typeof window !== 'undefined' ? window : globalThis);
