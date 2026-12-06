/**
 * batch_optimizer.js — 多批次穷举优化器 (v1)
 *
 * 目的：把「多轮 / 多批次不同参数的射击测试」变成可复现、可比较、可搜索的数据集，
 *       并在其上给出当前数据支持的最优参数、可信度，以及"下一批该测什么"。
 *
 * 三层能力：
 *   1) 记录层 addBatch()：每批测试落成一条不可变记录（参数快照 + 指标 + 设备/设置 + 批次号）。
 *   2) 拟合层 fit()：可加线性响应面 score ≈ b0 + Σ β(参数=取值)，岭回归求解；
 *      参数之间不做"必须只变一个"的强假设，任意非正交测点也能用。
 *   3) 搜索层 search()：在离散步进网格上穷举所有候选组合（不是梯度/启发式），
 *      取预测分最高者，并给出与次优的差距（margin）作为可信度依据。
 *
 * 明确边界（写进报告，不隐藏）：
 *   - 拟合是"可加、无交互"的近似；若真实交互强，预测会偏乐观，故 margin 小时判为低可信。
 *   - 网格是离散的（ACL 参数本身也是整数步进），搜索是对该离散空间的全枚举。
 *   - 评分权重可配置，默认沿用项目原有的 0.3/0.3/0.2/0.2 口径（准确率/跟枪/反应/容量）。
 */
(function (root) {
  'use strict';

  var SCHEMA_VERSION = 1;

  var DEFAULT_WEIGHTS = { accuracy: 0.30, tracking: 0.30, reaction: 0.20, capacity: 0.20 };

  // ACL 参数的可搜索维度（只放真正能在 Apex ACL 里独立设置的量）
  var PARAM_SPECS = {
    yawSpeed:      { min: 40,  max: 250, step: 5,    label: 'Yaw Speed' },
    pitchSpeed:    { min: 30,  max: 250, step: 5,    label: 'Pitch Speed' },
    yawExtra:      { min: 0,   max: 250, step: 5,    label: '额外速度(转向)' },
    deadzone:      { min: 0,   max: 15,  step: 1,    label: '死区 %' },
    responseCurve: { min: 3,   max: 30,  step: 1,    label: '响应曲线' },
    rampUpTime:    { min: 0,   max: 100, step: 5,    label: 'Ramp 时间 %' }
  };

  var MAX_CANDIDATES_PER_PARAM = 5;   // 每个维度的候选上限 → 搜索空间 ≤ 5^6 = 15625，全枚举

  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function clamp01(v) {
    if (!isFinite(v)) return 0;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }
  function median(arr) {
    if (!arr.length) return null;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var i = s.length >> 1;
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  }
  function mean(arr) {
    if (!arr.length) return null;
    var t = 0;
    for (var i = 0; i < arr.length; i++) t += arr[i];
    return t / arr.length;
  }
  function sd(arr) {
    if (arr.length < 2) return 0;
    var m = mean(arr), t = 0;
    for (var i = 0; i < arr.length; i++) t += (arr[i] - m) * (arr[i] - m);
    return Math.sqrt(t / (arr.length - 1));
  }
  function uniq(arr) {
    var out = [], seen = {};
    for (var i = 0; i < arr.length; i++) {
      var k = String(arr[i]);
      if (!seen[k]) { seen[k] = 1; out.push(arr[i]); }
    }
    return out;
  }
  /** 网格上离 v 最近的合法值（用于把越界/任意值吸附到可设置档位）。 */
  function snapToGrid(spec, v) {
    var n = Math.round((v - spec.min) / spec.step);
    var snapped = spec.min + n * spec.step;
    return Math.max(spec.min, Math.min(spec.max, Math.round(snapped * 1000) / 1000));
  }

  // ────────────────────────── 线性方程组 (部分主元高斯消元) ──────────────────────────
  function solveLinear(A, b) {
    var n = b.length, i, j, k;
    var M = [], row;
    for (i = 0; i < n; i++) {
      row = A[i].slice();
      row.push(b[i]);
      M.push(row);
    }
    for (i = 0; i < n; i++) {
      // 选主元
      var piv = i, best = Math.abs(M[i][i]);
      for (k = i + 1; k < n; k++) {
        if (Math.abs(M[k][i]) > best) { best = Math.abs(M[k][i]); piv = k; }
      }
      if (best < 1e-12) return null; // 奇异 → 调用方回退
      if (piv !== i) { var tmp = M[i]; M[i] = M[piv]; M[piv] = tmp; }
      var d = M[i][i];
      for (j = i; j <= n; j++) M[i][j] /= d;
      for (k = 0; k < n; k++) {
        if (k === i) continue;
        var f = M[k][i];
        if (!f) continue;
        for (j = i; j <= n; j++) M[k][j] -= f * M[i][j];
      }
    }
    var x = [];
    for (i = 0; i < n; i++) x.push(M[i][n]);
    return x;
  }

  class BatchOptimizer {
    /**
     * @param {{weights?:object, grid?:object, maxCandidatesPerParam?:number, now?:function}} opts
     */
    constructor(opts) {
      opts = opts || {};
      this.schemaVersion = SCHEMA_VERSION;
      this.weights = Object.assign({}, DEFAULT_WEIGHTS, opts.weights || {});
      this.paramSpecs = Object.assign({}, PARAM_SPECS, opts.grid || {});
      this.paramNames = Object.keys(this.paramSpecs);
      this.maxCandidates = opts.maxCandidatesPerParam || MAX_CANDIDATES_PER_PARAM;
      this.now = opts.now || function () { return Date.now(); };
      this.batches = [];
      this._seq = 0;
      this._lastFit = null;
    }

    // ────────────────────────── 1) 记录层 ──────────────────────────

    /** 一批测试在模型里的「设备+设置」指纹：不同配置的批次不互相比较。 */
    static makeKey(settings) {
      var s = settings || {};
      var parts = [
        'dpi=' + (num(s.dpi) || 0),
        'ctl=' + (s.controllerType || 'none'),
        'fov=' + (num(s.fov) || 0),
        'sens=' + (num(s.inGameSens) || 0)
      ];
      return parts.join('|');
    }

    /**
     * 记录一批测试。
     * @param {object} input {params, metrics, settings, batchId?, startedAt?, endedAt?, note?}
     * @returns {{ok:boolean, batch:object|null, errors:string[]}}
     */
    addBatch(input) {
      var errors = [];
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return { ok: false, batch: null, errors: ['batch 必须是对象'] };
      }
      var params = this._normalizeParams(input.params || input.aclParams, errors);
      var metrics = this._normalizeMetrics(input.metrics || input.scores || input, errors);
      var settings = this._normalizeSettings(input.settings || {}, errors);

      this._seq += 1;
      var batch = {
        schemaVersion: SCHEMA_VERSION,
        batchId: String(input.batchId || ('B' + String(this._seq).padStart(3, '0') + '-' + this.now().toString(36))),
        key: BatchOptimizer.makeKey(settings),
        startedAt: input.startedAt || null,
        endedAt: input.endedAt || null,
        recordedAt: this.now(),
        settings: settings,
        params: params,
        metrics: metrics,
        note: input.note || ''
      };
      var sc = this.score(batch);
      batch.score = sc.score;
      batch.scoreParts = sc.parts;
      this.batches.push(batch);
      this._lastFit = null;
      return { ok: errors.length === 0, batch: batch, errors: errors };
    }

    _normalizeParams(src, errors) {
      var out = {};
      var s = src && typeof src === 'object' ? src : {};
      for (var i = 0; i < this.paramNames.length; i++) {
        var name = this.paramNames[i];
        var v = num(s[name]);
        if (v === null) {
          // Apex ACL 里 deadzone 常以 "8%" 字符串出现
          if (typeof s[name] === 'string') v = num(String(s[name]).replace('%', ''));
        }
        var spec = this.paramSpecs[name];
        if (v === null) {
          errors.push('参数 ' + name + ' 缺失或非数值');
          out[name] = null;
          continue;
        }
        if (v < spec.min || v > spec.max) {
          errors.push('参数 ' + name + '=' + v + ' 超出 [' + spec.min + ',' + spec.max + ']，已钳制');
        }
        var snapped = snapToGrid(spec, Math.max(spec.min, Math.min(spec.max, v)));
        if (Math.abs(snapped - v) > 1e-9) {
          errors.push('参数 ' + name + '=' + v + ' 不在 ' + spec.step + ' 步进档位上，已吸附到 ' + snapped);
        }
        out[name] = snapped;
      }
      // 保留未参与搜索的附加参数（如 pitchExtra / outerThreshold），不参与拟合
      var extra = {};
      for (var k in s) {
        if (this.paramNames.indexOf(k) < 0) {
          var n2 = num(s[k]);
          if (n2 !== null) extra[k] = n2;
        }
      }
      out.__extra = extra;
      return out;
    }

    _normalizeMetrics(src, errors) {
      var s = src && typeof src === 'object' ? src : {};
      var m = {
        flickAccuracy: num(s.flickAccuracy),
        trackingScore: num(s.trackingScore),
        trackingDeviation: num(s.trackingDeviation),
        reactionTimeMs: num(s.reactionTimeMs),
        capacity: num(s.capacity),
        // 样本量用于置信区间与 Wilson 下界（有就更好，没有也能算）
        flickSamples: num(s.flickSamples || s.flickTotal),
        trackingSamples: num(s.trackingSamples),
        // ★ 复测: 同一参数组合重复跑了几遍 + 各遍综合分的标准差(用于算标准误/显著性)
        repeats: num(s.repeats),
        scoreSd: num(s.scoreSd),
        blocks: num(s.blocks)
      };
      if (m.flickAccuracy !== null) m.flickAccuracy = clamp01(m.flickAccuracy);
      if (m.trackingScore !== null) m.trackingScore = clamp01(m.trackingScore);
      // 兼容：只给了 trackingDeviation 时反推 trackingScore（与 scene.js 口径一致: score = clamp(1-2*dev)）
      if (m.trackingScore === null && m.trackingDeviation !== null) {
        m.trackingScore = clamp01(1 - 2 * m.trackingDeviation);
      }
      if (m.trackingDeviation === null && m.trackingScore !== null) {
        m.trackingDeviation = (1 - m.trackingScore) / 2;
      }
      if (m.flickAccuracy === null && m.trackingScore === null && m.reactionTimeMs === null) {
        errors.push('指标全为空，该批次无法参与评分');
      }
      return m;
    }

    _normalizeSettings(src, errors) {
      var s = src || {};
      return {
        dpi: num(s.dpi),
        controllerType: s.controllerType || 'none',
        fov: num(s.fov),
        inGameSens: num(s.inGameSens !== undefined ? s.inGameSens : s.gameSensitivityFloat),
        adsMultiplier: num(s.adsMultiplier),
        pollingRate: num(s.pollingRate),
        pollingSource: s.pollingSource || null,
        controllerModel: s.controllerModel || null,
        playerId: s.playerId || null
      };
    }

    // ────────────────────────── 2) 评分 ──────────────────────────

    /**
     * 综合评分（0~1），缺失分项按剩余权重重新归一，全缺失返回 null。
     * @returns {{score:number|null, parts:object, usedWeights:object}}
     */
    score(batch) {
      var m = (batch && batch.metrics) || {};
      var w = this.weights;
      var parts = { accuracy: null, tracking: null, reaction: null, capacity: null };
      if (m.flickAccuracy !== null && m.flickAccuracy !== undefined) parts.accuracy = clamp01(m.flickAccuracy);
      if (m.trackingScore !== null && m.trackingScore !== undefined) parts.tracking = clamp01(m.trackingScore);
      if (m.reactionTimeMs !== null && m.reactionTimeMs !== undefined) {
        // 150ms → 1 分, 500ms 及更慢 → 0 分（线性），与项目原"反应时间"口径一致
        parts.reaction = clamp01(1 - (m.reactionTimeMs - 150) / 350);
      }
      if (m.capacity !== null && m.capacity !== undefined) {
        var c = m.capacity;
        parts.capacity = (c >= 0.9 && c <= 1.25) ? 1 : clamp01(1 - Math.abs(c - 1));
      }
      var map = { accuracy: w.accuracy, tracking: w.tracking, reaction: w.reaction, capacity: w.capacity };
      var sum = 0, used = 0, usedWeights = {};
      for (var k in parts) {
        if (parts[k] !== null) { sum += parts[k] * map[k]; used += map[k]; usedWeights[k] = map[k]; }
      }
      return { score: used > 0 ? sum / used : null, parts: parts, usedWeights: usedWeights };
    }

    /** 只取某一配置指纹的批次（跨设备/跨 FOV 不混比）。 */
    batchesFor(key) {
      if (!key) return this.batches.slice();
      return this.batches.filter(function (b) { return b.key === key; });
    }

    /** 参数组合的签名（用于复测分组） */
    _signature(p) {
      return this.paramNames.map(function (n) { return n + '=' + (p ? p[n] : undefined); }).join(',');
    }

    /**
     * 按「参数组合」分组的复测统计：n 为该组合的实际重复次数，
     * withinSd 来自每批自带的 scoreSd（同一参数重复跑多遍），没有复测则为 null。
     * @returns {Array<{signature,params,n,mean,withinSd,se,ci95}>}
     */
    configStats(key) {
      var rows = this.batchesFor(key).filter(function (b) { return b.score !== null; });
      var groups = {};
      for (var i = 0; i < rows.length; i++) {
        var b = rows[i], sig = this._signature(b.params);
        if (!groups[sig]) groups[sig] = { params: this.cleanParams(b.params), scores: [], n: 0, ss: 0, df: 0 };
        var g = groups[sig];
        var reps = Math.max(1, Math.round(num(b.metrics && b.metrics.repeats) || 1));
        g.scores.push(b.score);
        g.n += reps;
        if (reps > 1 && isFinite(b.metrics.scoreSd)) { g.ss += b.metrics.scoreSd * b.metrics.scoreSd * (reps - 1); g.df += reps - 1; }
      }
      var out = [];
      for (var k in groups) {
        var gg = groups[k];
        var m = mean(gg.scores);
        var within = gg.df > 0 ? Math.sqrt(gg.ss / gg.df) : null;
        var se = within !== null ? within / Math.sqrt(gg.n) : (gg.scores.length > 1 ? sd(gg.scores) / Math.sqrt(gg.scores.length) : null);
        out.push({
          signature: k, params: gg.params, n: gg.n, mean: m,
          withinSd: within === null ? null : parseFloat(within.toFixed(4)),
          se: se === null ? null : parseFloat(se.toFixed(4)),
          ci95: se === null ? null : parseFloat((1.96 * se).toFixed(4))
        });
      }
      return out;
    }

    /** 复测带来的平均标准误(用于判"相差多少才算真的不一样") */
    meanSe(key) {
      var st = this.configStats(key).filter(function (c) { return c.se !== null; });
      if (!st.length) return null;
      return mean(st.map(function (c) { return c.se; }));
    }

    // ────────────────────────── 3) 拟合层 ──────────────────────────

    /**
     * 岭回归拟合可加响应面：score ≈ b0 + Σ β_{p,v}·1[param_p = v]（以各参数众数值为参考类）。
     * @returns {{ok:boolean, coef:object, base:number, lambda:number, n:number, cols:number, r2:number|null, reason?:string}}
     */
    fit(key) {
      var rows = this.batchesFor(key).filter(function (b) { return b.score !== null && isFinite(b.score); });
      var reasons = [];
      if (rows.length === 0) return { ok: false, reason: '没有可评分的批次', n: 0 };
      if (rows.length === 1) {
        return { ok: false, reason: '仅 1 个批次，无法估计参数效应', n: 1, base: rows[0].score, coef: {} };
      }
      // 每个参数选参考类 = 观测最多的取值（并列取较小值，保证确定性）
      var ref = {};
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        var counts = {}, bestV = null, bestC = -1;
        for (var r = 0; r < rows.length; r++) {
          var v = rows[r].params[p];
          if (v === null || v === undefined) continue;
          counts[v] = (counts[v] || 0) + 1;
        }
        var keys = Object.keys(counts).map(Number).sort(function (a, b) { return a - b; });
        for (var k = 0; k < keys.length; k++) {
          if (counts[keys[k]] > bestC) { bestC = counts[keys[k]]; bestV = keys[k]; }
        }
        ref[p] = bestV;
      }
      // 构造设计矩阵
      var cols = [];   // {param, value}
      var colIndex = {};
      for (var p2 = 0; p2 < this.paramNames.length; p2++) {
        var name = this.paramNames[p2];
        var vals = uniq(rows.map(function (b) { return b.params[name]; }).filter(function (x) { return x !== null && x !== undefined; }));
        for (var vi = 0; vi < vals.length; vi++) {
          if (vals[vi] === ref[name]) continue;
          var ck = name + '=' + vals[vi];
          colIndex[ck] = cols.length;
          cols.push({ param: name, value: vals[vi] });
        }
      }
      if (cols.length === 0) {
        return { ok: false, reason: '所有批次的参数取值都相同，没有可估计的效应', n: rows.length, base: mean(rows.map(function (b) { return b.score; })), coef: {} };
      }
      var dim = cols.length + 1; // 截距 + 各列
      var A = [], bvec = [];
      for (var a = 0; a < dim; a++) { A.push(new Array(dim).fill(0)); bvec.push(0); }
      for (var ri = 0; ri < rows.length; ri++) {
        var x = [1];
        for (var ci = 0; ci < cols.length; ci++) {
          var c2 = cols[ci];
          x.push(rows[ri].params[c2.param] === c2.value ? 1 : 0);
        }
        for (var i2 = 0; i2 < dim; i2++) {
          for (var j2 = 0; j2 < dim; j2++) A[i2][j2] += x[i2] * x[j2];
          bvec[i2] += x[i2] * rows[ri].score;
        }
      }
      var lambda = 0.01 * rows.length; // 轻度岭，防参数共线导致的奇异
      for (var d2 = 1; d2 < dim; d2++) A[d2][d2] += lambda; // 截距不惩罚
      var beta = solveLinear(A, bvec);
      if (!beta) {
        return { ok: false, reason: '设计矩阵奇异（参数完全共线），回退到观测最优', n: rows.length, base: mean(rows.map(function (q) { return q.score; })), coef: {} };
      }
      var coef = {};
      for (var c3 = 0; c3 < cols.length; c3++) {
        coef[cols[c3].param + '=' + cols[c3].value] = beta[c3 + 1];
      }
      // 每个参数已测取值上的效应（参考类=0），用于未测取值的插值预测
      var obs = {}, eff = {};
      for (var p3 = 0; p3 < this.paramNames.length; p3++) {
        var pn = this.paramNames[p3];
        var vals3 = uniq(rows.map(function (b) { return b.params[pn]; }).filter(function (x) { return x !== null && x !== undefined; })).sort(function (a, b) { return a - b; });
        obs[pn] = vals3;
        eff[pn] = {};
        for (var v3 = 0; v3 < vals3.length; v3++) {
          eff[pn][vals3[v3]] = (vals3[v3] === ref[pn]) ? 0 : (coef[pn + '=' + vals3[v3]] || 0);
        }
      }
      // R²（拟合优度，仅作可信度参考）
      var yhat = [];
      for (var r3 = 0; r3 < rows.length; r3++) yhat.push(this._predictWith(beta, cols, ref, rows[r3].params));
      var ybar = mean(rows.map(function (q) { return q.score; }));
      var sst = 0, sse = 0;
      for (var r4 = 0; r4 < rows.length; r4++) {
        sst += (rows[r4].score - ybar) * (rows[r4].score - ybar);
        sse += (rows[r4].score - yhat[r4]) * (rows[r4].score - yhat[r4]);
      }
      var r2 = sst > 1e-12 ? 1 - sse / sst : null;
      this._lastFit = {
        ok: true, base: beta[0], coef: coef, ref: ref, cols: cols, obs: obs, eff: eff,
        n: rows.length, colsCount: cols.length, lambda: lambda, r2: r2
      };
      if (rows.length <= cols.length) reasons.push('批次数(' + rows.length + ') ≤ 待估参数数(' + cols.length + ')，拟合偏乐观');
      if (r2 !== null && r2 < 0.3) reasons.push('拟合优度低(R²=' + r2.toFixed(2) + ')，结论仅供参考');
      this._lastFit.reasons = reasons;
      return this._lastFit;
    }

    _predictWith(beta, cols, ref, params) {
      var v = beta[0];
      for (var i = 0; i < cols.length; i++) {
        if (params[cols[i].param] === cols[i].value) v += beta[i + 1];
      }
      return v;
    }

    /**
     * 未测取值的效应：在已测点之间线性插值，超出范围按端点平推（不外推出"虚假增益"）。
     * 这样搜索不会把"没测过的档位"当成和参考类一样好而乱跳。
     */
    _effectAt(fit, param, v) {
      var obs = fit && fit.obs && fit.obs[param];
      if (!obs || !obs.length) return 0;
      var eff = fit.eff[param];
      if (v <= obs[0]) return eff[obs[0]];
      if (v >= obs[obs.length - 1]) return eff[obs[obs.length - 1]];
      for (var i = 0; i < obs.length - 1; i++) {
        if (v >= obs[i] && v <= obs[i + 1]) {
          var t = (v - obs[i]) / (obs[i + 1] - obs[i]);
          return eff[obs[i]] * (1 - t) + eff[obs[i + 1]] * t;
        }
      }
      return 0;
    }

    /** 到已测点的最小距离（用于同分时优先选"测过/邻近"的参数，而不是远处未测区）。 */
    _distance(fit, params) {
      var d = 0;
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        var obs = fit.obs && fit.obs[p];
        if (!obs || !obs.length) continue;
        var best = Infinity;
        for (var j = 0; j < obs.length; j++) best = Math.min(best, Math.abs(params[p] - obs[j]));
        d += best;
      }
      return d;
    }

    /** 用最近一次 fit() 预测一组参数的分数；未拟合返回 null。 */
    predict(params) {
      var f = this._lastFit;
      if (!f || !f.ok) return null;
      var v = f.base;
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        if (params[p] === null || params[p] === undefined) continue;
        v += this._effectAt(f, p, params[p]);
      }
      return v;
    }

    // ────────────────────────── 4) 搜索层 ──────────────────────────

    /**
     * 为每个参数生成候选值。
     * ★ 只在「已测范围内」插值：范围外的档位模型无法可靠预测，交给 planNext 去实测，
     *   避免把未测的远端当成"和参考类一样好"而产生大量同分假并列。
     */
    candidates(key) {
      var rows = this.batchesFor(key);
      var out = {};
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        var spec = this.paramSpecs[p];
        var observed = uniq(rows.map(function (b) { return b.params[p]; }).filter(function (x) { return x !== null && x !== undefined; })).sort(function (a, b) { return a - b; });
        if (observed.length === 0) {
          out[p] = [snapToGrid(spec, Math.round((spec.min + spec.max) / 2))];
          continue;
        }
        if (observed.length === 1) {
          out[p] = [observed[0]]; // 只测过一个值 → 无法插值，搜索阶段不臆测
          continue;
        }
        var lo = observed[0], hi = observed[observed.length - 1];
        var set = observed.slice();
        observed.forEach(function (v) {
          if (v - spec.step >= lo && set.indexOf(v - spec.step) < 0) set.push(v - spec.step);
          if (v + spec.step <= hi && set.indexOf(v + spec.step) < 0) set.push(v + spec.step);
        });
        set = set.filter(function (v) { return v >= lo && v <= hi; });
        set.sort(function (a, b) { return a - b; });
        if (set.length > this.maxCandidates) {
          // 已测值优先，再按与已测中心距离由近到远补
          var center = median(observed);
          set.sort(function (a, b) {
            var ao = observed.indexOf(a) >= 0 ? 0 : 1, bo = observed.indexOf(b) >= 0 ? 0 : 1;
            if (ao !== bo) return ao - bo;
            return Math.abs(a - center) - Math.abs(b - center) || a - b;
          });
          set = set.slice(0, this.maxCandidates).sort(function (a, b) { return a - b; });
        }
        out[p] = set;
      }
      return out;
    }

    /**
     * 穷举搜索：对 candidates() 的笛卡尔积全枚举，返回预测分最高的若干组合。
     * @returns {{ok:boolean, best:object|null, ranked:Array, evaluated:number, reason?:string, confidence:string, margin:number|null}}
     */
    search(key) {
      var fit = this.fit(key);
      if (!fit.ok) {
        // 退化路径：数据不足时，直接取已测批次里分数最高的一组参数
        var rows = this.batchesFor(key).filter(function (b) { return b.score !== null; });
        if (!rows.length) return { ok: false, reason: fit.reason, best: null, ranked: [], evaluated: 0, confidence: 'none', margin: null };
        var bestRow = rows.slice().sort(function (a, b) { return b.score - a.score; })[0];
        return {
          ok: true, best: { params: Object.assign({}, bestRow.params), predicted: bestRow.score, batchId: bestRow.batchId },
          ranked: rows.slice().sort(function (a, b) { return b.score - a.score; }).slice(0, 5).map(function (b) { return { params: b.params, predicted: b.score, batchId: b.batchId }; }),
          evaluated: rows.length, confidence: 'low', margin: null, reason: '数据不足，回退到「已测最优」：' + fit.reason
        };
      }
      var cand = this.candidates(key);
      var names = this.paramNames;
      var total = 1;
      for (var i = 0; i < names.length; i++) total *= cand[names[i]].length;
      var ranked = [];
      var idx = new Array(names.length).fill(0);
      for (var n = 0; n < total; n++) {
        var params = {};
        for (var j = 0; j < names.length; j++) params[names[j]] = cand[names[j]][idx[j]];
        ranked.push({ params: params, predicted: this.predict(params), distance: this._distance(fit, params) });
        // 进位
        for (var k = names.length - 1; k >= 0; k--) {
          idx[k]++;
          if (idx[k] < cand[names[k]].length) break;
          idx[k] = 0;
        }
      }
      ranked.sort(function (a, b) {
        if (b.predicted !== a.predicted) return b.predicted - a.predicted;
        return a.distance - b.distance; // 同分时优先离已测点近的参数（更可信），避免跳到未测远端
      });
      var best = ranked[0], second = ranked[1] || null;
      var margin = second ? best.predicted - second.predicted : null;
      // ★ 「实测领先度」: 预测最优 相对 所有已实测的、参数不同的批次里最高的那个。
      //   相邻档位之间天然只差千分之几，用 margin 判"可信"会把所有结论都判低;
      //   真正该问的是"推荐组合是否打赢了我实际测过的所有组合"。
      var rows = this.batchesFor(key).filter(function (b) { return b.score !== null; });
      var self = this;
      var competitors = rows.filter(function (b) {
        for (var i = 0; i < self.paramNames.length; i++) {
          var n = self.paramNames[i];
          if (b.params[n] !== best.params[n]) return true;
        }
        return false;
      }).map(function (b) { return b.score; });
      var testedMargin = competitors.length ? best.predicted - Math.max.apply(null, competitors) : null;
      // ★ 复测标准误: 差多少才算"真的不一样" = max(2 个百分点, 1.96×两均值差的标准误)
      var se = this.meanSe(key);
      var seDiff = se === null ? null : Math.sqrt(2) * se;
      var required = seDiff === null ? 0.02 : Math.max(0.02, 1.96 * seDiff);
      var conf = this._confidence(key, fit, testedMargin, ranked.length, seDiff);
      var confReason;
      if (testedMargin === null) confReason = '只有一个参数组合被测试过，没有可比对手';
      else if (testedMargin >= required) confReason = '领先已测最好成绩 ' + (testedMargin * 100).toFixed(1) + ' 个百分点，超过门槛 ' + (required * 100).toFixed(1) + '%';
      else confReason = '领先已测最好成绩只有 ' + (testedMargin * 100).toFixed(1) + ' 个百分点，低于当前噪声门槛 ' +
        (required * 100).toFixed(1) + '%（需要更大参数步长或更多复测才能分开）';
      return { ok: true, best: best, ranked: ranked.slice(0, 5), evaluated: total, confidence: conf, confidenceReason: confReason,
        margin: margin, testedMargin: testedMargin, requiredMargin: required, se: se, seDiff: seDiff, fit: { r2: fit.r2, n: fit.n } };
    }

    _confidence(key, fit, margin, evaluated, seDiff) {
      var rows = this.batchesFor(key).filter(function (b) { return b.score !== null; });
      var varied = 0, reps = 0;
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        var vals = uniq(rows.map(function (b) { return b.params[p]; }).filter(function (x) { return x !== null && x !== undefined; }));
        if (vals.length >= 2) varied++;
      }
      for (var r = 0; r < rows.length; r++) reps = Math.max(reps, Math.round(num(rows[r].metrics && rows[r].metrics.repeats) || 1));
      var allVaried = varied === this.paramNames.length;
      // ★ "够不够显著": 有复测就用 1.96×SE 做门槛, 没复测退回 2 个百分点
      var need = 0.02;
      if (seDiff !== null && isFinite(seDiff)) need = Math.max(0.02, 1.96 * seDiff);
      if (rows.length >= 6 && allVaried && margin !== null && margin >= need && (fit.r2 === null || fit.r2 >= 0.3)) return 'high';
      if (rows.length >= 3 && margin !== null && margin >= need) return 'medium';
      return 'low';
    }
    /** 只保留参与搜索的参数（去掉 __extra 等附加字段）。 */
    cleanParams(p) {
      var out = {};
      if (!p) return out;
      for (var i = 0; i < this.paramNames.length; i++) out[this.paramNames[i]] = p[this.paramNames[i]];
      return out;
    }

    // ────────────────────────── 5) 下一步该测什么 ──────────────────────────

    /**
     * 给出下一批建议：优先补齐"从未变化过"的参数（否则该参数的最优无从谈起），
     * 其次在众数（margin 小）时做 A/B 复测，最后做最优点的确认复测。
     * @returns {{action:string, params:object|null, reason:string, expected:string}}
     */
    planNext(key) {
      var rows = this.batchesFor(key).filter(function (b) { return b.score !== null; });
      if (rows.length === 0) {
        return { action: 'baseline', params: null, reason: '还没有任何批次，先按当前推荐参数完整跑一批', expected: '建立基线' };
      }
      var missing = [];
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        var vals = uniq(rows.map(function (b) { return b.params[p]; }).filter(function (x) { return x !== null && x !== undefined; }));
        if (vals.length < 2) missing.push({ param: p, values: vals });
      }
      if (missing.length) {
        var target = missing[0];
        var spec = this.paramSpecs[target.param];
        var base = target.values.length ? target.values[0] : Math.round((spec.min + spec.max) / 2);
        // 优先往边界方向探，用一步来测出该参数的斜率
        var probe = Math.min(spec.max, base + spec.step * Math.max(2, Math.round((spec.max - spec.min) / spec.step / 4)));
        var params = this.cleanParams(rows[rows.length - 1].params);
        params[target.param] = probe;
        return {
          action: 'explore', params: params,
          reason: target.param + ' 只测过 ' + (target.values.length ? target.values[0] : '无') + '，无法判断它是否影响成绩；先把它单独改到 ' + probe + ' 跑一批',
          expected: '得到该参数的首次斜率估计'
        };
      }
      var s = this.search(key);
      if (s.ok && s.best) {
        var lead = (s.testedMargin !== null) ? s.testedMargin : s.margin;
        if (lead !== null && lead < 0.02) {
          // 与已测对手分不开 → 拿「次优候选」去做真正的 A/B（若它只差一个参数），否则复测最优
          var challenger = null;
          if (s.ranked && s.ranked[1]) {
            var diffs = 0;
            for (var q = 0; q < this.paramNames.length; q++) {
              if (s.ranked[1].params[this.paramNames[q]] !== s.best.params[this.paramNames[q]]) diffs++;
            }
            if (diffs === 1) challenger = s.ranked[1].params;
          }
          return {
            action: 'ab', params: this.cleanParams(challenger || s.best.params),
            reason: '预测最优相对已测最好成绩只领先 ' + (lead * 100).toFixed(1) + '%，数据分不开；用' +
              (challenger ? '次优候选' : '最优参数再跑一批') + '做 A/B',
            expected: '缩小最优/次优的置信区间'
          };
        }
        var same = true;
        for (var j = 0; j < this.paramNames.length; j++) {
          var nm = this.paramNames[j];
          if (s.best.params[nm] !== rows[rows.length - 1].params[nm]) { same = false; break; }
        }
        if (same) {
          return { action: 'confirm', params: Object.assign({}, s.best.params), reason: '当前参数已是预测最优，再跑一批确认稳定性', expected: '重复性检验' };
        }
        return {
          action: 'exploit', params: Object.assign({}, s.best.params),
          reason: '预测最优参数与当前批次不同（预测分 +' + ((s.best.predicted - rows[rows.length - 1].score) * 100).toFixed(1) + '%），下一批按它测',
          expected: '验证预测增益是否成立'
        };
      }
      return { action: 'baseline', params: null, reason: '搜索失败，先补数据', expected: '—' };
    }

    // ────────────────────────── 6) 汇总 / 导入导出 ──────────────────────────

    summary(key) {
      var rows = this.batchesFor(key);
      var scored = rows.filter(function (b) { return b.score !== null; });
      var byScore = scored.slice().sort(function (a, b) { return b.score - a.score; });
      var cfg = this.configStats(key);
      var maxRepeats = 0, withReps = 0;
      for (var i = 0; i < cfg.length; i++) {
        maxRepeats = Math.max(maxRepeats, cfg[i].n);
        if (cfg[i].n > 1) withReps++;
      }
      return {
        schemaVersion: SCHEMA_VERSION,
        totalBatches: rows.length,
        scoredBatches: scored.length,
        configs: cfg.length,
        maxRepeats: maxRepeats,
        configsWithRepeats: withReps,
        meanScore: mean(scored.map(function (b) { return b.score; })),
        sdScore: sd(scored.map(function (b) { return b.score; })),
        best: byScore[0] ? { batchId: byScore[0].batchId, score: byScore[0].score, params: Object.assign({}, byScore[0].params) } : null,
        worst: byScore.length ? { batchId: byScore[byScore.length - 1].batchId, score: byScore[byScore.length - 1].score } : null,
        configTable: cfg,
        paramsCovered: this._coveredParams(rows),
        weights: Object.assign({}, this.weights)
      };
    }

    _coveredParams(rows) {
      var out = {};
      for (var i = 0; i < this.paramNames.length; i++) {
        var p = this.paramNames[i];
        var vals = uniq(rows.map(function (b) { return b.params[p]; }).filter(function (x) { return x !== null && x !== undefined; }));
        out[p] = { distinct: vals.length, values: vals.sort(function (a, b) { return a - b; }) };
      }
      return out;
    }

    exportJSON() {
      return {
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date(this.now()).toISOString(),
        weights: this.weights,
        grid: this.paramSpecs,
        batches: this.batches.map(function (b) {
          return {
            schemaVersion: b.schemaVersion, batchId: b.batchId, key: b.key,
            startedAt: b.startedAt, endedAt: b.endedAt, recordedAt: b.recordedAt,
            settings: b.settings, params: b.params, metrics: b.metrics, score: b.score, note: b.note
          };
        })
      };
    }

    static fromJSON(obj) {
      var bo = new BatchOptimizer(obj && obj.weights ? { weights: obj.weights } : {});
      if (!obj || typeof obj !== 'object') return bo;
      var arr = Array.isArray(obj.batches) ? obj.batches : [];
      for (var i = 0; i < arr.length; i++) {
        var b = arr[i];
        if (!b || typeof b !== 'object') continue;
        bo.addBatch({
          batchId: b.batchId, params: b.params, metrics: b.metrics, settings: b.settings,
          startedAt: b.startedAt, endedAt: b.endedAt, note: b.note
        });
      }
      return bo;
    }
  }

  BatchOptimizer.PARAM_SPECS = PARAM_SPECS;
  BatchOptimizer.DEFAULT_WEIGHTS = DEFAULT_WEIGHTS;
  BatchOptimizer.SCHEMA_VERSION = SCHEMA_VERSION;

  root.BatchOptimizer = BatchOptimizer;
  if (typeof module !== 'undefined' && module.exports) module.exports = { BatchOptimizer: BatchOptimizer };
})(typeof window !== 'undefined' ? window : globalThis);
