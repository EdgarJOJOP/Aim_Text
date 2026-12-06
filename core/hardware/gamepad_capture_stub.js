/**
 * gamepad_capture_stub.js — 手柄采集模块 (Gamepad API)
 *
 * 轮询率测量 (v2, 变化计数法):
 * - 浏览器 getGamepads() 快照受渲染帧 (vsync) 节流, 旧版「相邻 timestamp 差值法」
 *   在 rAF 内每帧只调用一次, 测得值≈帧率而非手柄真实轮询率 (125/250/500/1000Hz)。
 * - 本实现改用「独立高频采样 + 变化计数」:
 *     1) 独立高频循环 (setInterval 2ms) 持续调用 navigator.getGamepads(),
 *        不依赖 requestAnimationFrame, 可捕捉帧间多次硬件更新;
 *     2) 变化计数 = timestamp 变化(硬件上报) OR 轴值变化(逐轴容差 0.0001)
 *        —— 轴值变化法补充: 浏览器快照受 vsync 节流时 timestamp 不随每次发包更新,
 *        轴值变化作为发包代理信号, 使 250Hz 手柄在 165Hz 屏不被误测为帧率级;
 *     3) 统计滑动窗口 (400ms) 内变化次数;
 *     4) rate = 窗口内变化次数 / 窗口时长 × 1000 → 帧间多次更新被真实计入;
 *     5) EWMA (α≈0.15) 平滑, 抗抖动; 异常长窗口 (页面后台节流) 直接丢弃;
 *     6) 诚实标注: 测得值若接近浏览器帧率 (≤ 帧率×1.25), 标记 vsyncLimited,
 *        提示「受浏览器刷新率限制, 真实轮询率可能更高」;
 *        玩家可在设置页手动输入已知真实轮询率覆盖测得值。
 * - 理论可测上限 = 1 / 采样间隔 = 500Hz (2ms 采样); 500/1000Hz 手柄测得
 *   值会略低于真实值, 报告按「测得下限」表述。
 */

class GamepadCapture {
  constructor() {
    this.connected = false;
    this.index = -1;
    this.prevButtons = {};
    this.buttons = {};
    this.axes = [0, 0, 0, 0];
    this.prevAxes = [0, 0, 0, 0];
    this.eventTimestamps = [];
    this.id = '';
    this._onConnect = null;
    this._onDisconnect = null;

    // ★ v2 轮询率测量状态 (变化计数法)
    this._tsLastValue = 0;        // 上一次观测到的 gamepad.timestamp
    this._tsChangeCount = 0;      // 当前窗口内 timestamp 变化次数
    this._tsWindowStart = 0;      // 当前窗口起始时间 (performance.now)
    this._pollingRateEwma = 0;    // EWMA 平滑轮询率 (Hz)
    this._frameRateEstimate = 0;  // 浏览器帧率估计 (用于 vsyncLimited 标注)
    this._highFreqTimer = null;
    this._highFreqInterval = 2;   // 高频采样间隔 ms → 理论可测上限 500Hz
    this._vsyncLimited = false;
    this._lastAxesSnapshot = null; // 轴值变化法快照(显式初始化, 首帧跳对比)

    // 兼容旧版: 相邻 timestamp 差值 (仅作参考回退)
    this.gpTimestampDiffs = [];

    this._boundConnect = this._handleConnect.bind(this);
    this._boundDisconnect = this._handleDisconnect.bind(this);
    window.addEventListener('gamepadconnected', this._boundConnect);
    window.addEventListener('gamepaddisconnected', this._boundDisconnect);

    this._estimateFrameRate();
    // 启动独立高频采样循环 (不依赖 rAF, 页面可见时稳定运行)
    var s = this;
    this._highFreqTimer = setInterval(function() { s._sampleOnce(); }, this._highFreqInterval);
  }

  onConnect(fn) { this._onConnect = fn; }
  onDisconnect(fn) { this._onDisconnect = fn; }

  _getGamepad() {
    var g = navigator.getGamepads();
    if (this.index >= 0 && g[this.index]) return g[this.index];
    for (var i = 0; i < g.length; i++) {
      if (g[i]) { this.index = i; this.connected = true; return g[i]; }
    }
    return null;
  }

  _handleConnect(e) {
    this.connected = true;
    this.index = e.gamepad.index;
    this.id = e.gamepad.id;
    if (this._onConnect) this._onConnect(e.gamepad);
  }
  _handleDisconnect(e) {
    this.connected = false;
    this.index = -1;
    this.id = '';
    if (this._onDisconnect) this._onDisconnect(e.gamepad);
  }

  /**
   * ★ 轮询率采样核心: 读取一次 gamepad.timestamp, 统计变化次数并按窗口结算。
   * 由高频循环 (setInterval) 与 getLivePollingRate()/getPollingRate() 共同驱动。
   */
  _sampleOnce() {
    var g = navigator.getGamepads();
    if (!g) return;
    var gp = (this.index >= 0 && g[this.index]) ? g[this.index] : null;
    if (!gp) {
      for (var i = 0; i < g.length; i++) {
        if (g[i]) { gp = g[i]; this.index = i; this.connected = true; break; }
      }
    }
    if (!gp || !gp.timestamp) return;
    this.connected = true;
    this.id = gp.id;
    var now = performance.now();

    // ★ 变化计数: timestamp 变化(硬件上报)与轴值变化(逐轴容差 0.0001)任一即计一次发包
    //   浏览器 getGamepads() 快照受渲染帧(vsync)节流, timestamp 可能不随每次发包更新;
    //   轴值变化作为补充信号, 使 250Hz 手柄在 165Hz 屏幕上不被误测为帧率级
    var changed = false;
    if (this._tsLastValue !== 0 && gp.timestamp !== this._tsLastValue) changed = true;
    this._tsLastValue = gp.timestamp;
    if (this._lastAxesSnapshot) {
      var ax = gp.axes || [];
      for (var ai = 0; ai < ax.length; ai++) {
        if (Math.abs(ax[ai] - (this._lastAxesSnapshot[ai] || 0)) > 0.0001) { changed = true; break; }
      }
    }
    this._lastAxesSnapshot = (gp.axes || []).slice();
    if (changed) this._tsChangeCount++;

    // —— 窗口结算 (400ms 滑动窗口 + EWMA 平滑) ——
    if (this._tsWindowStart === 0) this._tsWindowStart = now;
    var elapsed = now - this._tsWindowStart;
    if (elapsed >= 400) {
      if (elapsed <= 2000) {
        var rate = elapsed > 0 ? (this._tsChangeCount / elapsed * 1000) : 0;
        if (rate >= 1 && rate <= 2000) {
          if (!this._pollingRateEwma) this._pollingRateEwma = rate;
          else this._pollingRateEwma = this._pollingRateEwma * 0.85 + rate * 0.15;
        }
      }
      // 异常长窗口 (>2s, 页面后台被节流) 直接丢弃, 避免污染
      this._tsChangeCount = 0;
      this._tsWindowStart = now;
    }

    // 兼容旧逻辑: 相邻 timestamp 差值采集 (参考值)
    if (gp.timestamp && this._lastGpTimestamp !== undefined && this._lastGpTimestamp !== null && gp.timestamp !== this._lastGpTimestamp) {
      var diff = gp.timestamp - this._lastGpTimestamp;
      if (diff > 0 && diff < 200) {
        this.gpTimestampDiffs.push(diff);
        if (this.gpTimestampDiffs.length > 500) this.gpTimestampDiffs.shift();
      }
    }
    this._lastGpTimestamp = gp.timestamp;
  }

  /**
   * ★ 浏览器帧率估计 (rAF 间隔中位数), 用于 vsyncLimited 标注。
   */
  _estimateFrameRate() {
    var s = this;
    var times = [], last = 0;
    function tick(t) {
      if (last) times.push(t - last);
      last = t;
      if (times.length >= 60) {
        var d = times.slice().sort(function(a, b) { return a - b; });
        var mid = d[Math.floor(d.length / 2)];
        s._frameRateEstimate = mid > 0 ? 1000 / mid : 0;
        return;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  poll() {
    var gp = this._getGamepad();
    if (!gp) { this.connected = false; return null; }
    this.connected = true;
    this.id = gp.id;

    // 顺手做一次轮询率采样 (高频循环之外再补一刀, 提高捕捉率)
    this._sampleOnce();

    this.prevAxes = this.axes.slice();
    this.prevButtons = {};
    for (var k in this.buttons) this.prevButtons[k] = this.buttons[k];

    var deadZone = 0.15;
    this.axes = [
      Math.abs(gp.axes[0]) < deadZone ? 0 : gp.axes[0],
      Math.abs(gp.axes[1]) < deadZone ? 0 : gp.axes[1],
      Math.abs(gp.axes[2]) < deadZone ? 0 : gp.axes[2],
      Math.abs(gp.axes[3]) < deadZone ? 0 : gp.axes[3]
    ];

    var map = {
      a: 0, b: 1, x: 2, y: 3,
      lb: 4, rb: 5, lt: 6, rt: 7,
      back: 8, start: 9, l3: 10, r3: 11,
      up: 12, down: 13, left: 14, right: 15
    };
    this.buttons = {};
    var changed = false;
    for (var name in map) {
      var idx = map[name];
      var val = idx < gp.buttons.length ? gp.buttons[idx].pressed : false;
      this.buttons[name] = val;
      if (val !== this.prevButtons[name]) changed = true;
    }

    if (changed) {
      this.eventTimestamps.push(performance.now());
      if (this.eventTimestamps.length > 500) this.eventTimestamps.shift();
    }

    return {
      connected: this.connected,
      axes: this.axes,
      buttons: this.buttons,
      id: gp.id,
      index: gp.index
    };
  }

  buttonJustPressed(name) {
    return this.buttons[name] && !this.prevButtons[name];
  }

  buttonJustReleased(name) {
    return !this.buttons[name] && this.prevButtons[name];
  }

  axisJustActive(axisIndex, positive) {
    var cur = this.axes[axisIndex];
    var prev = this.prevAxes[axisIndex];
    var threshold = 0.5;
    if (positive) return cur > threshold && prev <= threshold;
    else return cur < -threshold && prev >= -threshold;
  }

  /**
   * ★ 实时轮询率 (EWMA 平滑, 供 UI 每帧读取)。
   * @returns {object|null} { hz, vsyncLimited, frameRate, note }
   *   - hz: 测得轮询率 (测得下限)
   *   - vsyncLimited: 测得值接近浏览器帧率时 true
   *   - note: 给用户的中文说明
   */
  getLivePollingRate() {
    this._sampleOnce();
    var rate = this._pollingRateEwma;
    if (!rate) return null;
    var hz = Math.round(rate);
    var fr = this._frameRateEstimate || 60;
    var vsyncLimited = hz <= Math.round(fr * 1.25);
    return {
      hz: hz,
      vsyncLimited: vsyncLimited,
      frameRate: Math.round(fr),
      note: vsyncLimited
        ? ('受浏览器刷新率限制(≈' + Math.round(fr) + 'Hz), 真实轮询率可能更高')
        : null
    };
  }

  /**
   * ★ 轮询率信息(带来源与限制标记)。
   *   优先用 gamepad.timestamp 的相邻间隔做"密集簇"估计(能分辨 250/500, 1000 只能标 ≥);
   *   数据不够时退回 2ms 采样计数法(上限 500Hz, 必须标 limited)。
   * @returns {{hz:number, source:string, limited:boolean, reliability:string, meta:object|null}|null}
   */
  getPollingRateInfo() {
    if (typeof PollingRate !== 'undefined' && this.gpTimestampDiffs && this.gpTimestampDiffs.length >= 8) {
      var r = PollingRate.estimateFromDiffs(this.gpTimestampDiffs);
      if (r && r.ok) {
        return { hz: r.hz, source: 'timestamp-diff', limited: r.limited, reliability: r.reliability, meta: r };
      }
    }
    if (this._pollingRateEwma) {
      var hz = Math.round(this._pollingRateEwma);
      return {
        hz: hz, source: 'change-count', limited: hz >= 480,
        reliability: hz >= 480 ? 'medium' : 'high', meta: null
      };
    }
    return null;
  }

  /**
   * ★ 报告用轮询率 (优先间隔估计, 回退变化计数/相邻差值)。
   * @returns {number|null} Hz
   */
  getPollingRate() {
    this._sampleOnce();
    var info = this.getPollingRateInfo();
    if (info) return info.hz;
    // 回退: 基于 gamepad.timestamp 相邻差值 (旧法)
    if (this.gpTimestampDiffs.length >= 5) {
      var d = this.gpTimestampDiffs.slice().sort(function(a, b) { return a - b; });
      var st = Math.floor(d.length * 0.1);
      var en = Math.ceil(d.length * 0.9);
      var mid = d.slice(st, en);
      var avg = mid.reduce(function(a, b) { return a + b; }, 0) / mid.length;
      return avg > 0 ? Math.round(1000 / avg) : null;
    }
    // 回退: performance.now() 事件时间戳法
    if (this.eventTimestamps.length < 5) return null;
    var t = this.eventTimestamps;
    var d2 = [];
    for (var i = 1; i < t.length; i++) {
      var diff = t[i] - t[i - 1];
      if (diff > 0) d2.push(diff);
    }
    if (d2.length < 4) return null;
    d2.sort(function(a, b) { return a - b; });
    var st2 = Math.floor(d2.length * 0.1);
    var en2 = Math.ceil(d2.length * 0.9);
    var mid2 = d2.slice(st2, en2);
    var avg2 = mid2.reduce(function(a, b) { return a + b; }, 0) / mid2.length;
    return avg2 > 0 ? Math.round(1000 / avg2) : null;
  }

  /**
   * ★ 兼容旧接口: 基于相邻 timestamp 差值的硬件轮询率 (参考值)。
   */
  getHardwarePollingRate() {
    if (this.gpTimestampDiffs.length < 5) return null;
    var d = this.gpTimestampDiffs.slice();
    d.sort(function(a, b) { return a - b; });
    var st = Math.floor(d.length * 0.1);
    var en = Math.ceil(d.length * 0.9);
    var mid = d.slice(st, en);
    var avg = mid.reduce(function(a, b) { return a + b; }, 0) / mid.length;
    return avg > 0 ? Math.round(1000 / avg) : null;
  }

  /**
   * ★ 兼容旧接口: 基于 poll() 调用频率的轴事件轮询率 (参考值)。
   */
  getAxisPollingRate() {
    if (this.eventTimestamps.length < 5) return null;
    var t = this.eventTimestamps;
    var d = [];
    for (var i = 1; i < t.length; i++) {
      var diff = t[i] - t[i - 1];
      if (diff > 0) d.push(diff);
    }
    if (d.length < 4) return null;
    d.sort(function(a, b) { return a - b; });
    var st = Math.floor(d.length * 0.1);
    var en = Math.ceil(d.length * 0.9);
    var mid = d.slice(st, en);
    var avg = mid.reduce(function(a, b) { return a + b; }, 0) / mid.length;
    return avg > 0 ? Math.round(1000 / avg) : null;
  }

  destroy() {
    if (this._highFreqTimer) clearInterval(this._highFreqTimer);
    this._highFreqTimer = null;
    window.removeEventListener('gamepadconnected', this._boundConnect);
    window.removeEventListener('gamepaddisconnected', this._boundDisconnect);
  }
}

window.GamepadCapture = GamepadCapture;
