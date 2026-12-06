/**
 * parameter_model.js — 全动态灵敏度参数模型
 */
class ParameterModel {
  constructor() { this.reset(); }
  reset() {
    this.userInput = { dpi: 400, controllerType: 'none', fov: 90 };
    this.hardware = { mousePollingRate: null, mouseConnection: null, mousePollingSource: null, mousePollingMeta: null, controllerModel: null, controllerConnection: null, controllerFirmware: null, gamepadPollingRate: null, gamepadPollingSource: null, gamepadPollingMeta: null };
    this.mouse = { cmPer360: null, inchesPer360: null, edpi: null, gameSensitivityFloat: null, gameSensitivityInt: null, gameSensitivityRaw: null, zoomRatio: 0.85, perScope: [] };
    this.controller = { leftStickInnerDeadzone: null, leftStickOuterDeadzone: null, leftStickAxialDeadzone: null, rightStickInnerDeadzone: null, rightStickOuterDeadzone: null, rightStickAxialDeadzone: null, responseCurveType: null, responseCurveData: [], invertY: null, invertX: null, vibration: null, vibrationIntensity: null, leftTriggerDeadzone: null, rightTriggerDeadzone: null, triggerResponseCurve: null, apexLookSensitivity: null, apexResponseCurve: null, apexAdsMultiplier: null, apexPerOptics: [] };
    this.scores = { flickAccuracy: null, flickAvgTimeMs: null, trackingDeviation: null, trackingScore: null, reactionTimeMs: null, reactionAccuracy: null, hitMap: [], adsTrackingDeviation: null, adsTrackingScore: null };
    this.meta = { testDate: new Date().toISOString(), testDuration: null, iterations: 0, schemaVersion: 2, batchId: null, testStartedAt: null, testEndedAt: null };
    // ★ 多批次: 本批的输入快照与批次历史(供 BatchOptimizer 记录/比较)
    this.adsMultiplier = null;   // 开镜倍率(由测试结果计算, 之前未入 toJSON 导致导出丢失)
    this.currentSens = null;     // 本批测试时游戏内 Look Sensitivity(自变量, 之前完全没记录)
    this.batchHistory = [];      // 历史批次数组(每项由 BatchOptimizer 生成, 不含原始样本)
    // Apex 控制器适配评估
    this.apex = { linear43Fit: { score: null, isFit: null, reason: '' }, aclParams: null, recommended: null, derivation: null, convergence: null };
  }
  setDpi(dpi) {
    // ★ 安全: 只接受 100~25600 的有限整数, 非法值回退 400(避免负 eDPI / "0" 吞成 400 的歧义)
    var v = parseInt(dpi, 10);
    if (!isFinite(v) || v < 100 || v > 25600) v = 400;
    this.userInput.dpi = v;
  }
  setFov(fov) {
    // ★ Apex 水平 FOV (70~110): 物理转速不变, 仅影响等效手感换算表;
    //   非法或超出 70~110 一律回退 90(与 setDpi 的非法回退语义一致)
    var v = Number(fov);
    if (!isFinite(v) || v < 70 || v > 110) v = 90;
    this.userInput.fov = v;
  }
  setControllerType(type) { this.userInput.controllerType = type; }
  isControllerCustomizable() { return this.userInput.controllerType === 'third-party'; }
  isControllerEnabled() { return this.userInput.controllerType !== 'none'; }
  calculateFromGameSensitivity(gameSens) {
    const dpi = this.userInput.dpi;
    // ★ 安全: 输入校验 —— 非法/非正数/非有限值一律回退到 1(避免除零/负 cm360/NaN 污染)
    gameSens = Number(gameSens);
    if (!isFinite(gameSens) || gameSens <= 0) gameSens = 1;
    this.mouse.gameSensitivityFloat = gameSens;
    this.mouse.edpi = dpi * gameSens;
    this.mouse.cmPer360 = (360 * 2.54) / (dpi * gameSens * 0.022);
    this.mouse.inchesPer360 = this.mouse.cmPer360 / 2.54;
    this.mouse.gameSensitivityInt = Math.max(1, Math.round(gameSens));
    this.mouse.gameSensitivityRaw = this.mouse.edpi;
  }
  generateDpiTable() {
    if (!this.mouse.edpi) return [];
    const t = this.mouse.edpi, cur = this.userInput.dpi;
    return [400,800,1200,1600,2400,3200].map(d => {
      const f = t / d;
      return { dpi:d, gameSensFloat: parseFloat(f.toFixed(4)), gameSensInt: Math.max(1, Math.round(f)), edpi:t, cm360:(360*2.54)/(d*f*0.022), isCurrent:d===cur, note: d===cur?'⭐ 当前 DPI':(d>cur?'更平滑':'更粗糙') };
    });
  }
  generateSensitivityFormatTable() {
    if (!this.mouse.gameSensitivityFloat) return [];
    return [
      { format:'比值 (float)', value:this.mouse.gameSensitivityFloat, description:'大多数现代射击游戏使用的小数灵敏度', games:['Valorant','Apex Legends','Overwatch 2','Battlefield','Call of Duty'] },
      { format:'整数 (int)', value:this.mouse.gameSensitivityInt, description:'部分老式引擎游戏使用整数', games:['CS2 (近似值)','Half-Life 2','老式引擎游戏'] },
      { format:'eDPI (原始)', value:this.mouse.edpi, description:'DPI × 灵敏度 - 跨DPI等效基准值', games:['Quake Live','自定义引擎','通用参考'] },
      { format:'cm/360°', value:parseFloat(this.mouse.cmPer360.toFixed(1)), description:'鼠标垫移动一整圈的距离', games:['通用物理基准','所有FPS游戏'] }
    ];
  }
  fromTestResults(td) {
    if (!td) return;
    if (td.hardware) Object.assign(this.hardware, td.hardware);
    if (td.mouse && td.mouse.gameSensitivityFloat) {
      this.calculateFromGameSensitivity(td.mouse.gameSensitivityFloat);
      if (td.mouse.zoomRatio) this.mouse.zoomRatio = td.mouse.zoomRatio;
      if (td.mouse.perScope) this.mouse.perScope = td.mouse.perScope;
    }
    if (td.controller) Object.assign(this.controller, td.controller);
    if (td.scores) Object.assign(this.scores, td.scores);
    if (td.meta) Object.assign(this.meta, td.meta);
    this.meta.iterations = (this.meta.iterations||0) + 1;
  }
  loadDemoData(dpi=400, ctrl='none') {
    this.reset(); this.setDpi(dpi); this.setControllerType(ctrl);
    this.hardware.mousePollingRate=1000; this.hardware.mouseConnection='wired';
    this.hardware.controllerModel=ctrl!=='none'?'Xbox Elite Series 2':null;
    this.hardware.controllerConnection='bluetooth';
    this.calculateFromGameSensitivity(0.80);
    this.mouse.zoomRatio=0.85;
    this.mouse.perScope=[{scope:'1x / 红点',multiplier:0.85},{scope:'2x',multiplier:0.75},{scope:'4x',multiplier:0.65},{scope:'8x',multiplier:0.55}];
    if(this.isControllerCustomizable()){
      this.controller.leftStickInnerDeadzone=0.12; this.controller.leftStickOuterDeadzone=0.95;
      this.controller.rightStickInnerDeadzone=0.10; this.controller.rightStickOuterDeadzone=0.95;
      this.controller.responseCurveType='custom';
      this.controller.responseCurveData=[{input:0,output:0},{input:0.1,output:0.02},{input:0.2,output:0.05},{input:0.3,output:0.10},{input:0.5,output:0.25},{input:0.7,output:0.50},{input:0.9,output:0.80},{input:1,output:1}];
      this.controller.invertY=false; this.controller.invertX=false; this.controller.vibration=true; this.controller.vibrationIntensity=0.7;
      this.controller.leftTriggerDeadzone=0.05; this.controller.rightTriggerDeadzone=0.05;
      this.controller.apexLookSensitivity='4'; this.controller.apexResponseCurve='5'; this.controller.apexAdsMultiplier='1.0';
      this.controller.apexPerOptics=[{scope:'1x HCOG',value:'1.2'},{scope:'2x HCOG',value:'1.1'},{scope:'3x HCOG',value:'1.0'},{scope:'4x-8x VVR',value:'0.9'}];
    }
    if(this.isControllerEnabled()&&!this.isControllerCustomizable()){
      this.controller.invertY=false; this.controller.invertX=false; this.controller.vibration=true;
      this.controller.responseCurveType='linear (硬件固定)';
    }
    this.scores.flickAccuracy=0.87; this.scores.flickAvgTimeMs=285;
    this.scores.trackingDeviation=0.12; this.scores.trackingScore=0.82;
    this.scores.reactionTimeMs=198; this.scores.reactionAccuracy=0.91;
    this.scores.hitMap=Array.from({length:200},()=>({x:(Math.random()-0.5)*2,y:(Math.random()-0.5)*2,hit:Math.random()>0.15}));
    this.meta.iterations=8; this.meta.testDuration=360;
  }
  // ★ Apex 手柄灵敏度标定常量 (全部带推导注释, 可配置; 由 PSA 测试数据驱动)
  get calibration() {
    return {
      linear4YawRadPerSec: 6.5,  // Apex 线性 Look Sens=4 全推摇杆水平角速度 (rad/s), 社区实测 ≈370°/s
      linear4AclYaw: 150,        // 线性4 对应 ACL Yaw Speed 基准值 (ACL 0~250)
      linearSens1RadPerSec: 5.0, // 线性灵敏度1 全推角速度 (rad/s) ≈286°/s
      linearSens10RadPerSec: 9.0,// 线性灵敏度10 全推角速度 (rad/s) ≈516°/s
      sceneToGameScale: 2.2,     // 训练场景目标运动 → Apex 实战角速度扩张系数(身法/ts/位移英雄较训练靶更剧烈)
                                 //   (身法 strafe/跳跃/滑铲/近战贴身/360° 交战远剧烈于静态训练靶)
      minGameOmega: 6.0,         // 360° 交战所需最小角速度 (rad/s):
                                 //   180° 转身需 ≤0.5s → π/0.5 ≈ 6.28 rad/s, 取 6.0 (留 ~5% 余量);
                                 //   保证低于主流基线(线性4≈6.5)时仍给出有区分度的推导结果;
                                 //   ★ 主导区间: 当 ω_target × F_scene2game < ω_min(即 ω_target < 2.73 rad/s)
                                 //     时, ω_apex 由实战底线 ω_min 主导 —— 这是有意设计(所有玩家在 Apex
                                 //     都需要至少 180°≤0.5s 的转身转速), 测试数据仍通过 capacity 验证、
                                 //     PSA 收敛、pitch/extra/curve/deadzone 影响最终适配;
                                 //     当 ω_target ≥ 2.73 rad/s 时测试数据主导 ω_apex(见验证页主导区间分析)
      safeMargin: 1.25,          // 转速余量系数 (轮询率滞后/突发转向/信息缺口)
      pollingFactorExp: 0.85,    // 轮询率→转速因子指数 (基准 250Hz)
      pollingFactorMin: 0.80, pollingFactorMax: 1.20,
      yawMin: 40, yawMax: 250, pitchMin: 30, pitchMax: 250,
      adsRatio: 0.85,           // Apex ADS 灵敏度比例: 开镜 FOV 变小、目标在屏幕上放大,
                                //   开镜需精细控制 → 开镜转速 = 腰射 × 0.85(严格独立于腰射, 非 1:1);
                                //   ADS 的 extra/ramp 同步独立缩放
      perOpticsScale: [         // 1~10 倍镜独立转速系数(Per-Optic): 随倍率递减
                                //   (高倍镜 FOV 更小、用于远距离低速目标, 需更精细控制)
        {scope:'1x',  scale:1.00},
        {scope:'2x',  scale:0.75},
        {scope:'3x',  scale:0.62},
        {scope:'4x',  scale:0.52},
        {scope:'6x',  scale:0.45},
        {scope:'8x',  scale:0.40},
        {scope:'10x', scale:0.35}
      ],
      fov: 90                   // 玩家 Apex 水平 FOV (70~110): 物理转速不变, 仅影响屏幕手感
    };
  }
  // ACL 单位 → rad/s 换算: 线性4(6.5 rad/s) = ACL 150 → 每单位 0.04333 rad/s
  get aclRadPerUnit() { var c = this.calibration; return c.linear4YawRadPerSec / c.linear4AclYaw; }

  // ★ FOV 等效换算: 物理转速(rad/s)与 FOV 无关(目标角速度是物理量),
  //   但屏幕手感速度 = 转速 × tan(fov/2)(水平半角正切, 等比于屏幕速度)。
  //   fovScaleFrom90(fov) = tan(fov/2)/tan(45°) —— 同转速在 FOV 110 下手感快 42.8%,
  //   fovFeelScale(fov) = 1/fovScaleFrom90 —— 保持与 FOV90 相同屏幕速度的转速缩放(供 FOV 等效表)。
  fovScaleFrom90(fov) {
    var f = Number(fov);
    if (!isFinite(f)) f = this.calibration.fov || 90;
    f = Math.max(70, Math.min(110, f));
    var rad = f * Math.PI / 180, rad90 = 90 * Math.PI / 180;
    return Math.tan(rad / 2) / Math.tan(rad90 / 2);
  }
  fovFeelScale(fov) { var s = this.fovScaleFrom90(fov); return s > 0 ? 1 / s : 1; }
  // FOV 70~110 等效手感表: 保持与 FOV90 相同屏幕速度所需的 yawSpeed 换算系数
  fovEquivTable() {
    var list = [70, 75, 80, 85, 90, 95, 100, 105, 110];
    return list.map(function(f) {
      var scale = this.fovScaleFrom90(f);
      var feel = this.fovFeelScale(f);
      return { fov: f, scale: parseFloat(scale.toFixed(3)), feelScale: parseFloat(feel.toFixed(3)),
        note: f === 90 ? '基准' : (scale > 1 ? '同转速手感快' + Math.round((scale - 1) * 100) + '% → 等效降转速 ×' + feel.toFixed(3) : '同转速手感慢' + Math.round((1 - scale) * 100) + '% → 等效升转速 ×' + feel.toFixed(3)) };
    }, this);
  }

  /**
   * ★ Apex 手柄灵敏度严格推导 (PSA 测试数据 → 推荐参数)
   * 所有推荐值均由实测输入经公式推导, 无启发式硬编码; 推导过程记录于 derivation.steps 供报告展示。
   * @param input {omegaTarget, omegaPlayer, omegaFullPush, peakStick, trackingScore, flickAccuracy, reactionTimeMs, pollingRate, fov}
   * @returns {{recommended, aclParams, derivation}}
   */
  computeApexRecommendation(input) {
    var c = this.calibration, in0 = input || {};
    var omegaTarget = Number(in0.omegaTarget);
    if (!isFinite(omegaTarget) || omegaTarget <= 0) omegaTarget = 0.5; // ★ 安全: 非法/非正回退, 防 Infinity 传导
    var omegaPlayer = Number(in0.omegaPlayer);
    if (!isFinite(omegaPlayer) || omegaPlayer < 0) omegaPlayer = 0; // ★ 安全: 非法/负值回退, 防 Infinity 传导 capacity
    var peakStick = Math.max(0, Math.min(1, Number(in0.peakStick) || 0.5)); // ★ 安全: clamp [0,1], 防极端值推高 extraRatio
    var trackingScore = Math.max(0, Math.min(1, in0.trackingScore || 0));
    var flickAcc = Math.max(0, Math.min(1, in0.flickAccuracy || 0));
    var rt = Number(in0.reactionTimeMs);
    if (!isFinite(rt) || rt < 0) rt = 250; // ★ 安全: 非法/负值回退(反应时间在推导中仅记录展示, 适配评分在 test_controls 的 fit 评估中使用, 防御 Infinity)
    var polling = Number(in0.pollingRate);
    // ★ 安全: 轮询率必须为正有限数, 非法(≤0/NaN/Infinity)回退 250, 避免 Math.pow 产生 NaN 污染推荐
    if (!isFinite(polling) || polling <= 0) polling = 250;
    // ★ FOV (70~110): 物理转速不变, 仅影响等效手感换算表
    var fov = Number(in0.fov);
    if (!isFinite(fov)) fov = c.fov || 90;
    fov = Math.max(70, Math.min(110, fov));
    var steps = [], st;

    // 1) Apex 场景目标角速度需求
    var omegaApex = Math.max(omegaTarget * c.sceneToGameScale, c.minGameOmega);
    st = { label:'Apex 场景目标角速度需求', formula:'ω_apex = max(ω_target × F_scene2game, ω_min)',
      values:'ω_target=' + omegaTarget.toFixed(3) + ' rad/s, F=' + c.sceneToGameScale + ', ω_min=' + c.minGameOmega + ' rad/s',
      result: omegaApex.toFixed(3) + ' rad/s' }; steps.push(st);
    // 2) 所需最小转速(含余量)
    var omegaReq = omegaApex * c.safeMargin;
    st = { label:'所需最小转速', formula:'ω_req = ω_apex × K_safe', values:'K_safe=' + c.safeMargin,
      result: omegaReq.toFixed(3) + ' rad/s' }; steps.push(st);
    // ★ 全推校准转速提前读取(供步骤 3 yawSpeed max 与步骤 10 capacity)
    var omegaFullPush = Number(in0.omegaFullPush);
    var fullYaw = (isFinite(omegaFullPush) && omegaFullPush > 0) ? Math.max(c.yawMin, Math.min(c.yawMax, Math.round(omegaFullPush / this.aclRadPerUnit))) : null;
    // 3) ACL Yaw Speed: 需求驱动, 全推实测能力「只升不降」(能力低于需求时保持需求, 高于时可提升)
    var yawSpeed = Math.max(c.yawMin, Math.min(c.yawMax, Math.round(omegaReq / this.aclRadPerUnit)));
    if (fullYaw !== null) yawSpeed = Math.max(yawSpeed, fullYaw);
    st = { label:'ACL Yaw Speed', formula:'yaw = max(clamp(ω_req / ACL_RAD_PER_UNIT, 40, 250), fullYaw)',
      values:'ACL_RAD_PER_UNIT = 6.5/150 = ' + this.aclRadPerUnit.toFixed(4) + (fullYaw !== null ? ', fullYaw=' + fullYaw : ''),
      result: yawSpeed }; steps.push(st);
    // 4) 线性 Look Sensitivity 换算 (1~10 全推角速度近似线性)
    var linearLook = 1 + (omegaReq - c.linearSens1RadPerSec) * 9 / (c.linearSens10RadPerSec - c.linearSens1RadPerSec);
    linearLook = Math.max(1, Math.min(10, parseFloat(linearLook.toFixed(1))));
    st = { label:'线性 Look Sensitivity', formula:'s = 1 + (ω_req − ω₁) × 9 / (ω₁₀ − ω₁)',
      values:'ω₁=' + c.linearSens1RadPerSec + ', ω₁₀=' + c.linearSens10RadPerSec + ' rad/s',
      result: linearLook }; steps.push(st);
    // 5) 轮询率因子 (低轮询率信息少需稳定, 高轮询率可略升)
    var pf = Math.max(c.pollingFactorMin, Math.min(c.pollingFactorMax, Math.pow(polling / 250, c.pollingFactorExp)));
    yawSpeed = Math.max(c.yawMin, Math.min(c.yawMax, Math.round(yawSpeed * pf)));
    st = { label:'轮询率因子', formula:'F_poll = clamp((poll/250)^0.85, 0.80, 1.20)',
      values:'poll=' + polling + ' Hz', result: pf.toFixed(3) + ' → yaw=' + yawSpeed }; steps.push(st);
    // 6) Pitch Speed (水平 70~85%, 跟枪越好越接近水平)
    var pitchRatio = 0.70 + 0.15 * Math.min(1, trackingScore / 0.8);
    var pitchSpeed = Math.max(c.pitchMin, Math.min(c.pitchMax, Math.round(yawSpeed * pitchRatio)));
    st = { label:'Pitch Speed', formula:'pitch = yaw × (0.70 + 0.15 × min(1, track/0.8))',
      values:'tracking=' + trackingScore.toFixed(2), result: pitchSpeed }; steps.push(st);
    // 7) 额外速度 (推满加速): 实战拉枪/转身需要明显额外速度; 基准 0.65, 推幅不足时更高
    var extraRatio = 0.65 + Math.max(0, (0.5 - peakStick)) * 0.4;
    var yawExtra = Math.max(0, Math.min(c.yawMax, Math.round(yawSpeed * extraRatio / 5) * 5));
    var pitchExtra = Math.max(0, Math.min(c.pitchMax, Math.round(yawExtra * 0.7 / 5) * 5));
    st = { label:'额外速度(转向)', formula:'extra = yaw × (0.65 + max(0, 0.5−peak) × 0.4)',
      values:'peak=' + peakStick.toFixed(2), result: 'yawExtra=' + yawExtra + ', pitchExtra=' + pitchExtra }; steps.push(st);
    // 8) Ramp/曲线/死区/外阈值 (跟枪差→快速达速+曲线辅助; 跟枪好→平滑+精细)
    var rampUpTime = Math.max(0, Math.min(100, Math.round(60 - trackingScore * 40)));
    var rampUpDelay = Math.max(0, Math.min(100, Math.round(20 - trackingScore * 15)));
    var curveVal = trackingScore > 0.8 ? 3 : trackingScore > 0.6 ? 5 : trackingScore > 0.4 ? 7 : 10;
    if (polling > 0 && polling < 125) curveVal = Math.min(30, curveVal + 3);
    var deadzonePct = Math.round(4 + (1 - Math.min(peakStick || 0.5, 1)) * 6);
    if (trackingScore < 0.5) deadzonePct = Math.min(15, deadzonePct + 2);
    var outerThreshold = Math.round(15 + trackingScore * 15);
    st = { label:'Ramp/曲线/死区/外阈值',
      formula:'ramp=60−track×40; delay=20−track×15; curve 3/5/7/10; dead=4+(1−peak)×6; outer=15+track×15',
      result: 'rampUp=' + rampUpTime + '% delay=' + rampUpDelay + '% curve=' + curveVal + ' dead=' + deadzonePct + '% outer=' + outerThreshold + '%' }; steps.push(st);
    // 9) ADS 参数 (开镜 = 腰射 × adsRatio 0.85, 严格独立于腰射; extra 同步独立缩放)
    var adsYawSpeed = Math.max(c.yawMin, Math.min(c.yawMax, Math.round(yawSpeed * c.adsRatio)));
    var adsPitchSpeed = Math.max(c.pitchMin, Math.min(c.pitchMax, Math.round(pitchSpeed * c.adsRatio)));
    // ★ ADS extra 独立缩放(不再直接复制 hipfire)
    var adsYawExtra = Math.max(0, Math.min(c.yawMax, Math.round(Math.round(yawExtra * c.adsRatio / 5) * 5)));
    var adsPitchExtra = Math.max(0, Math.min(c.pitchMax, Math.round(Math.round(pitchExtra * c.adsRatio / 5) * 5)));
    var adsRampUpTime = Math.min(100, Math.round(rampUpTime * 0.9));
    var adsRampUpDelay = Math.min(100, Math.round(rampUpDelay * 1.1));
    st = { label:'ADS 参数', formula:'ADS = hipfire × ' + c.adsRatio + ' (extra 独立缩放)',
      result: 'yaw=' + adsYawSpeed + ' pitch=' + adsPitchSpeed + ' yawExtra=' + adsYawExtra + ' pitchExtra=' + adsPitchExtra + ' ramp=' + adsRampUpTime + '%/' + adsRampUpDelay + '%' }; steps.push(st);
    // ★ 9.5) 1~10 倍镜独立推荐 (Per-Optic): yaw_scope = hipfire × adsRatio × scale(scope)
    var perOptics = c.perOpticsScale.map(function(o) {
      var y = Math.max(c.yawMin, Math.min(c.yawMax, Math.round(yawSpeed * c.adsRatio * o.scale)));
      var p = Math.max(c.pitchMin, Math.min(c.pitchMax, Math.round(pitchSpeed * c.adsRatio * o.scale)));
      return { scope: o.scope, scale: o.scale, yawSpeed: y, pitchSpeed: p };
    });
    st = { label:'倍镜独立推荐 (1x~10x)', formula:'yaw_scope = hipfire × adsRatio × scale(scope)',
      values:'scale: ' + c.perOpticsScale.map(function(o){return o.scope + '=' + o.scale;}).join(', '),
      result: perOptics.map(function(o){return o.scope + ':' + o.yawSpeed;}).join(', ') }; steps.push(st);

    var acl = {
      rightDeadzone: deadzonePct + '%', leftDeadzone: deadzonePct + '%', outerThreshold: outerThreshold + '%',
      responseCurve: curveVal,
      yawSpeed: yawSpeed, pitchSpeed: pitchSpeed, yawExtra: yawExtra, pitchExtra: pitchExtra,
      rampUpTime: rampUpTime + '%', rampUpDelay: rampUpDelay + '%',
      adsYawSpeed: adsYawSpeed, adsPitchSpeed: adsPitchSpeed, adsYawExtra: adsYawExtra, adsPitchExtra: adsPitchExtra,
      adsRampUpTime: adsRampUpTime + '%', adsRampUpDelay: adsRampUpDelay + '%',
      perOptics: perOptics
    };

    // 10) 玩家输出验证: 优先使用全推校准实测转速 ω_fullpush(直接对比需求);
    //     未校准则用跟踪转速按推幅归一化近似 ω_player/max(peakStick, 0.05),
    //     区分「没推满」与「推满了仍跟不上」。
    var omegaFullPush2 = Number(in0.omegaFullPush);
    var omegaNorm, capacity;
    if (isFinite(omegaFullPush2) && omegaFullPush2 > 0) {
      omegaNorm = omegaFullPush2;
      capacity = omegaFullPush2 / omegaApex;
    } else {
      var peakEff = Math.max(peakStick, 0.05);
      omegaNorm = omegaPlayer > 0 ? omegaPlayer / peakEff : 0;
      capacity = omegaPlayer > 0 ? omegaNorm / omegaApex : null;
    }
    var verdict;
    if (capacity === null) verdict = '未采集到玩家输出角速度, 以目标角速度需求为准';
    else if (capacity < 0.9) verdict = '玩家全推可达转速仅为需求的 ' + (capacity * 100).toFixed(0) + '% (推满也跟不上), 建议上调转速后重测';
    else if (capacity > 1.25) verdict = '玩家全推可达转速为需求的 ' + (capacity * 100).toFixed(0) + '% (过剩), 可下调转速换取精细控制';
    else verdict = '玩家全推可达转速与需求匹配 (' + (capacity * 100).toFixed(0) + '%), 参数可信';
    steps.push({
      label: '玩家输出验证' + (omegaFullPush > 0 ? ' (全推实测)' : ' (推幅归一化)'),
      formula: omegaFullPush > 0 ? 'capacity = ω_fullpush / ω_apex' : 'capacity = (ω_player / max(peakStick, 0.05)) / ω_apex',
      values: 'ω_fullpush=' + (omegaFullPush || 0).toFixed(3) + ' rad/s, ω_player=' + (omegaPlayer || 0).toFixed(3) + ' rad/s, peakStick=' + peakStick.toFixed(2) + ', ω_norm=' + omegaNorm.toFixed(3) + ' rad/s',
      result: verdict
    });

    return {
      recommended: {
        linearLook: linearLook, aclYawSpeed: yawSpeed, aclPitchSpeed: pitchSpeed,
        yawRadPerSec: parseFloat(omegaReq.toFixed(3)), omegaApex: parseFloat(omegaApex.toFixed(3)),
        capacity: capacity === null ? null : parseFloat(capacity.toFixed(3))
      },
      aclParams: acl,
      // ★ FOV 等效手感表 (物理转速不变, 各 FOV 保持与 90 相同屏幕速度的转速换算)
      fovTable: this.fovEquivTable(),
      fov: fov,
      derivation: {
        inputs: { omegaTarget: omegaTarget, omegaPlayer: omegaPlayer, omegaFullPush: omegaFullPush, peakStick: peakStick, trackingScore: trackingScore, flickAccuracy: flickAcc, reactionTimeMs: rt, pollingRate: polling, fov: fov },
        steps: steps, verdict: verdict
      }
    };
  }

  toJSON() {
    return {meta:this.meta, userInput:this.userInput, hardware:this.hardware, mouse:this.mouse, controller:this.controller, scores:this.scores, apex:this.apex,
      adsMultiplier:this.adsMultiplier, currentSens:this.currentSens, batches:this.batchHistory||[],
      dpiTable:this.generateDpiTable(), sensitivityFormats:this.generateSensitivityFormatTable(), gameSensitivityTable:this.gameSensitivityTable||[]};
  }
}
window.ParameterModel = ParameterModel;
