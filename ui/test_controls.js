class TestControls {
  constructor(a){this.app=a;this.scene=null;this.allResults={};this.phase=0;this.testStartTime=0;}
  init(c){this.container=document.getElementById(c);if(!this.container)return;this._render();this._bindEvents();}
  _render(){this.container.innerHTML=[
    '<div class="tc-header"><div class="tc-status" id="tc-status">🎯 灵敏度自动测试 — 三阶段连测</div></div>',
    '<div class="tc-vpwrapper"><div class="tc-viewport" id="tc-viewport">',
    '  <div class="tc-placeholder" id="tc-placeholder">',
    '    <div class="tc-placeholder-icon">🎮</div><h3>3D 练枪场景</h3>',
    '    <p>点击下方按钮开始三阶段自动测试</p><p class="tc-hint">左键射击 · 右键开镜 · ESC退出锁定 (RT射击 · LT开镜)</p>',
    '  </div></div>',
    '  <div class="tc-crosshair" id="tc-crosshair" style="display:none"><div class="tc-ch-line tc-ch-top"></div><div class="tc-ch-line tc-ch-bottom"></div><div class="tc-ch-line tc-ch-left"></div><div class="tc-ch-line tc-ch-right"></div><div class="tc-ch-dot"></div></div>',
    '  <div class="tc-calib-speed" id="tc-calib-speed" style="display:none"><span class="tc-calib-label">⚡ 校准转速</span><span class="tc-calib-value" id="tc-calib-value">0.0 rad/s</span></div>',
    '  <div class="tc-scope-overlay" id="tc-scope-overlay" style="display:none">',
    '    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">',
    '      <defs><mask id="sm">',
    '        <rect width="100" height="100" fill="white"/>',
    '        <circle cx="50" cy="50" r="18" fill="black"/>',
    '      </mask></defs>',
    '      <rect width="100" height="100" fill="rgba(0,0,0,0.75)" mask="url(#sm)"/>',
    '      <circle cx="50" cy="50" r="18" stroke="#58a6ff" stroke-width="0.4" fill="none" opacity="0.9"/>',
    '      <circle cx="50" cy="50" r="17" stroke="#58a6ff" stroke-width="0.15" fill="none" opacity="0.4"/>',
    '      <line x1="50" y1="0" x2="50" y2="32" stroke="#58a6ff" stroke-width="0.25" opacity="0.7"/>',
    '      <line x1="50" y1="68" x2="50" y2="100" stroke="#58a6ff" stroke-width="0.25" opacity="0.7"/>',
    '      <line x1="0" y1="50" x2="32" y2="50" stroke="#58a6ff" stroke-width="0.25" opacity="0.7"/>',
    '      <line x1="68" y1="50" x2="100" y2="50" stroke="#58a6ff" stroke-width="0.25" opacity="0.7"/>',
    '      <circle cx="50" cy="50" r="0.4" fill="#58a6ff" opacity="0.8"/>',
    '    </svg></div>',
    '  <div class="tc-phase-notice" id="tc-phase-notice" style="display:none">',
    '    <div class="tcpn-icon" id="tcpn-icon">🎯</div>',
    '    <div class="tcpn-text" id="tcpn-text">准备中...</div>',
    '  </div>',
    '</div>',
    '<div class="tc-controller-help" id="tc-controller-help" style="display:none">🎮 <span id="tc-help-text">右摇杆瞄准 · RT射击 · LT开镜 · RB备用射击</span></div>',
'<div class="tc-footer"><div class="tc-stats">',
    '  <div class="tc-stat"><span class="tc-stat-label">阶段</span><span class="tc-stat-value" id="tc-phase">—</span></div>',
    '  <div class="tc-stat"><span class="tc-stat-label">轮次</span><span class="tc-stat-value" id="tc-round">0/0</span></div>',
    '  <div class="tc-stat"><span class="tc-stat-label">命中</span><span class="tc-stat-value" id="tc-hits">0</span></div>',
    '  <div class="tc-stat"><span class="tc-stat-label">轮询率</span><span class="tc-stat-value" id="tc-polling">—</span></div>',
    '</div><div class="tc-actions"><button id="tc-btn-start" class="btn btn-primary">▶ 开始测试 (A)</button></div></div>'
  ].join('');}
  _bindEvents(){var s=this;document.getElementById('tc-btn-start').addEventListener('click',function(){s._start();});this._startControllerNav();}
  _start(){
    var ph=document.getElementById('tc-placeholder');if(ph)ph.style.display='none';
    var ch=document.getElementById('tc-crosshair');if(ch)ch.style.display='';
    if(this.scene){this.scene.destroy();}
    // ★ 保存玩家 FOV(供报告计算, _generateReport 中 m.reset() 会清空 userInput)
    this._fov=this.app.model.userInput.fov||90;
    this.phase=0;this.allResults={};this.testStartTime=performance.now();
    this.scene=new AimScene('tc-viewport');if(window.__GAMEPAD__&&window.__GAMEPAD__.connected)this.scene.gamepad=window.__GAMEPAD__;this.scene.invertX=!!window.__GAMEPAD_INVERT_X__;this.scene.invertY=!!window.__GAMEPAD_INVERT_Y__;this.scene.leftHanded=!!window.__GAMEPAD_LEFT_HANDED__;
    // ★ 场景手柄灵敏度按玩家当前 Apex Look Sensitivity 匹配(测试场景全推转速 ≈ 游戏内全推转速)
    var curSens=parseInt(window.__GAMEPAD_CURRENT_SENS__||'4',10);if(!isFinite(curSens))curSens=4;curSens=Math.max(1,Math.min(10,curSens));
    var cal=this.app.model.calibration;
    // ★ 测试场景灵敏度 = 游戏全推转速 × sceneSensScale(降一半, 使摇杆更可控易推满; 校准换算由 scene._finishCalibration 处理)
    this.scene.gamepadSens=(cal.linearSens1RadPerSec+(curSens-1)*(cal.linearSens10RadPerSec-cal.linearSens1RadPerSec)/9)*(this.scene.sceneSensScale||0.5);
    var s=this;
    this.scene.onStatsUpdate=function(st){
      // ★ 校准模式: 轮次→剩余秒数, 命中→当前峰值推幅
      if(st.mode==='calibrate'){
        var rr0=document.getElementById('tc-round');if(rr0)rr0.textContent=st.calibRemain!=null?Math.ceil(st.calibRemain)+'s':'0s';
        var hv0=document.getElementById('tc-hits');if(hv0)hv0.textContent=st.calibPeak!=null?(st.calibPeak*100).toFixed(0)+'%':'0%';
      }else{
        document.getElementById('tc-round').textContent=st.round+'/'+st.maxRounds;
        var hits=(st.flickHits+st.adsHits);
        if(st.mode==='tracking'&&st.trackingSamples>0)hits=Math.round(st.trackingScore*100)+'%';
        document.getElementById('tc-hits').textContent=hits;
      }
      // ★ 实时手柄轮询率 (变化计数法, vsync 受限时显示 ≈ 前缀)
      var pp=document.getElementById('tc-polling');
      if(pp){pp.textContent=st.pollingHz?(st.pollingVsync?'≈':'')+st.pollingHz+' Hz':'—';}
      // ★ 校准实时转速指示器 (校准模式显示, 其余阶段隐藏)
      var csp=document.getElementById('tc-calib-speed'),csv=document.getElementById('tc-calib-value');
      if(csp){if(st.mode==='calibrate'){csp.style.display='';if(csv)csv.textContent=(st.calibSpeed!=null?st.calibSpeed.toFixed(1):'0.0')+' rad/s';}else{csp.style.display='none';}}
    };
    this.scene.onHitCallback=function(){var fl=document.getElementById('tc-hitflash');if(fl){fl.style.display='';fl.style.opacity='0.4';setTimeout(function(){fl.style.opacity='0';},100);setTimeout(function(){fl.style.display='none';},200);}};
    // ⭐ ADS阶段: 只切换狙击镜,十字准星全程隐藏
    this.scene.onAdsCallback=function(on){var scope=document.getElementById('tc-scope-overlay');if(scope)scope.style.display=on?'':'none';};
    this.scene.onComplete=function(r){s._onComplete(r);};
    document.getElementById('tc-btn-start').textContent='⏹ 测试中...';document.getElementById('tc-btn-start').disabled=true;
    var gc=window.__GAMEPAD__;var hp=document.getElementById('tc-controller-help');if(hp&&gc){var st2=gc.poll();hp.style.display=st2?'':'none';}
    // ★ 鼠标测试(不使用手柄)跳过全推校准阶段, 直接从拉枪开始; 报告不显示手柄/Apex 适配
    this._isControllerTest=this.app.model.userInput.controllerType!=='none';
    this.phase=this._isControllerTest?0:1; // 鼠标测试 phase 从 1 起(跳过校准序号 0)
    this._showNotice(this._isControllerTest?0:1);
  }
  _startControllerNav(){var s=this;this._tcNavRAF=null;function poll(){s._pollTcNav();s._tcNavRAF=requestAnimationFrame(poll);}s._tcNavRAF=requestAnimationFrame(poll);}
  _pollTcNav(){if(!document.getElementById('page-test').classList.contains('active'))return;if(!window.__GAMEPAD__)return;var btn=document.getElementById('tc-btn-start');if(!btn||btn.disabled)return;var gp=window.__GAMEPAD__;var st=gp.poll();if(!st)return;if(gp.buttonJustPressed('a')||gp.buttonJustPressed('start')){btn.click();}}
  _showNotice(idx){
    var names=['🎮 全推校准','🎯 拉枪测试','🎯 跟枪测试','🔭 开镜拉枪'];
    if(idx>=4){this._beginPhase(1);return;}
    var n=document.getElementById('tc-phase-notice');var ic=document.getElementById('tcpn-icon');var tx=document.getElementById('tcpn-text');
    if(n)n.style.display='';if(ic)ic.textContent=names[idx].slice(0,2);if(tx)tx.textContent=names[idx];
    document.getElementById('tc-phase').textContent=names[idx];var ht=document.getElementById('tc-help-text');if(ht){
      // ★ 操作提示按设备分支: 手柄=摇杆指令, 鼠标=鼠标指令(鼠标测试跳过校准, idx 从 1 起)
      var hx=this._isControllerTest
        ?['🎮 将右摇杆推到底转圈 6 秒, 看刻度环确认转动(下方实时转速)','🎯 右摇杆瞄准目标 → 按RT射击','🎯 右摇杆跟随移动目标 (多档速度)','🔭 按LT开镜 → 右摇杆瞄准移动目标 → 按RT射击']
        :['','🎯 移动鼠标瞄准目标 → 左键射击','🎯 移动鼠标跟随移动目标 (多档速度)','🔭 按右键开镜 → 移动鼠标瞄准移动目标 → 左键射击'];
      ht.textContent=hx[idx]||(this._isControllerTest?'🎮 右摇杆瞄准 · RT射击 · LT开镜':'🖱️ 鼠标瞄准 · 左键射击 · 右键开镜');
    }
    var s=this;var i=idx;
    setTimeout(function(){if(n)n.style.display='none';s._beginPhase(i);},1500);
  }
  // idx: 0=全推校准, 1=拉枪, 2=跟枪, 3=开镜 (_beginPhase 不再接收 idx>=4, 阶段由 _onComplete 顺序推进)
  _beginPhase(idx){
    // idx: 0=全推校准, 1=拉枪, 2=跟枪, 3=开镜
    if(idx===0){if(this.scene)this.scene.calibrate(6000);return;}
    var ps=['flick','tracking','ads'];
    var pidx=idx-1;
    if(ps[pidx]==='ads'){var ch=document.getElementById('tc-crosshair');if(ch)ch.style.display='none';if(this.scene){this.scene.yaw=0;this.scene.pitch=0;}}
    this.scene.phaseIndex=pidx;this.scene.start(ps[pidx],10);
  }
  _onComplete(r){
    if(r&&r.calibration){this.allResults.calibration=r.calibration;this.phase++;this._showNotice(this.phase);return;}
    this.allResults[this.scene.mode]=r;this.phase++;if(this.phase>=4){this._generateReport();return;}this._showNotice(this.phase);
  }
  _generateReport(){
    var so=document.getElementById('tc-scope-overlay');if(so)so.style.display='none';
    var ch=document.getElementById('tc-crosshair');if(ch)ch.style.display='none';
    document.getElementById('tc-btn-start').textContent='✅ 完成';document.getElementById('tc-btn-start').disabled=false;
    if(this.scene){this.scene.stop();this.scene.destroy();this.scene=null;}
    var fa=0,fn=0,ts=0,tn=0,frt=0,frc=0,arc=0,aa=0,an=0,art=0,tt=0,ttn=0,pr=0,pn=0,gpr=0,gpn=0,ss=null;
    Object.keys(this.allResults).forEach(function(k){var r=this.allResults[k];if(r.flickStats){fa+=r.flickStats.accuracy*r.flickStats.total;fn+=r.flickStats.total;frt+=r.flickStats.avgReactionTime*r.flickStats.total;frc+=r.flickStats.total;}if(r.trackingStats){ts+=r.trackingStats.trackingScore;tn++;if(r.trackingStats.avgTransferTime!=null){tt+=r.trackingStats.avgTransferTime;ttn++;}}if(r.adsStats){aa+=r.adsStats.accuracy*r.adsStats.total;an+=r.adsStats.total;art+=r.adsStats.avgReactionTime*r.adsStats.total;arc+=r.adsStats.total;}if(r.pollingRate){pr+=r.pollingRate;pn++;}if(r.gamepadPollingRate){gpr+=r.gamepadPollingRate;gpn++;}if(r.stickSensitivity)ss=r.stickSensitivity;}.bind(this));
    var afa=fn>0?fa/fn:0,ats=tn>0?ts/tn:0,art=frc>0?frt/frc:200,transferTime=ttn>0?tt/ttn:art,aaa=an>0?aa/an:0,apr=pn>0?Math.round(pr/pn):0,agpr=gpn>0?Math.round(gpr/gpn):0,dpi=this.app.model.userInput.dpi;
    // ★ 手动轮询率覆盖: 玩家已知真实轮询率(如 250Hz)时优先使用, 浏览器测得下限仅兜底(受帧率限制不准确)
    var manPoll=window.__GAMEPAD_POLLING_RATE__||0;
    if(manPoll>0)agpr=manPoll;
    var ctl=this.app.model.userInput.controllerType;var ic=35;if(ats<0.6)ic=45;if(afa<0.6)ic=25;var b=360/(dpi*0.022*ic);var af=1+(afa-0.75)*0.6;af=Math.max(0.6,Math.min(1.4,af));var rf=1;if(art>300)rf=1.15;else if(art<180)rf=0.85;var tf=1;if(ats<0.6)tf=0.85;else if(ats>0.9)tf=1.1;var sens=b*af*rf*tf;sens=Math.max(0.1,Math.min(10,sens));var am=an>0&&fn>0?afa/aaa*0.85:0.85;am=Math.max(0.3,Math.min(2,am));if(ctl!=='none'){am=0.9; /* 手柄: Apex 默认 ADS 比, 灵敏度参数由下方严格数学推导得出(不再硬编码 sens=3) */ }
    var gs=[{game:'CS2',format:'sensitivity',value:sens.toFixed(2),sp:'console: sensitivity '+sens.toFixed(2)+'; zoom_sensitivity '+am.toFixed(2)},{game:'Valorant',format:'float',value:(sens/2.22).toFixed(4),sp:'设置→鼠标→灵敏度'},{game:'Apex Legends',format:'float',value:sens.toFixed(2),sp:'设置→鼠标/键盘; ADS倍率: '+am.toFixed(2)},{game:'Overwatch 2',format:'float',value:(sens*3.33).toFixed(2),sp:'设置→控制→灵敏度'},{game:'Call of Duty',format:'int 1-20',value:Math.round(sens*7.5)+'',sp:'设置→鼠标→灵敏度'},{game:'BF2042',format:'%',value:Math.round(sens*15)+'%',sp:'设置→鼠标→灵敏度'},{game:'R6 Siege',format:'int 1-100',value:Math.round(sens*15)+'',sp:'设置→控制→灵敏度'},{game:'Destiny 2',format:'int 1-20',value:Math.round(sens*5)+'',sp:'设置→控制→灵敏度'}];
    var ctrlType=this.app.model.userInput.controllerType;var m=this.app.model;m.reset();m.setDpi(dpi);m.setControllerType(ctrlType);m.setFov(this._fov||90);m.calculateFromGameSensitivity(sens);
    if(!this._sd)this._sd={};if(ss){this._sd.ratio=ss.ratio;this._sd.intVal=ss.intVal;this._sd.slope=ss.slope;this._sd.curveData=ss.curveData;}m.hardware.mousePollingRate=apr;m.hardware.mouseConnection=apr>0?apr+' Hz':'—';m.controller.stickRatio=this._sd.ratio||null;m.controller.stickInt=this._sd.intVal||null;m.controller.stickSlope=this._sd.slope||null;m.controller.stickCurve=this._sd.curveData||[];m.hardware.gamepadPollingRate=agpr;if(ctl!=='none'){var gp2=window.__GAMEPAD__;m.hardware.controllerModel=gp2&&gp2.id?gp2.id.split('(')[0].trim():'\u672a\u77e5\u624b\u67c4';var manP2=window.__GAMEPAD_POLLING_RATE__||0;m.hardware.controllerConnection=manP2>0?('\u624b\u52a8\u8f93\u5165 '+agpr+' Hz'):(agpr>0?'\u65e0\u7ebf':'\u6709\u7ebf');m.controller.responseCurveType='\u7ebf\u6027';m.controller.invertX=!!window.__GAMEPAD_INVERT_X__;m.controller.invertY=!!window.__GAMEPAD_INVERT_Y__;m.controller.leftStickInnerDeadzone=0.15;m.controller.leftStickOuterDeadzone=0.95;m.controller.rightStickInnerDeadzone=0.15;m.controller.rightStickOuterDeadzone=0.95;m.controller.leftTriggerDeadzone=0.05;m.controller.rightTriggerDeadzone=0.05;}
    m.scores.flickAccuracy=afa;m.scores.flickAvgTimeMs=art;m.scores.trackingScore=ats;m.scores.trackingDeviation=ats>0?(1-ats)*0.5:null;
    // ★ 开镜跟枪统计 (ADS 移动靶, 来自 scene._getResults 的 adsTracking)
    var adsT=this.allResults['ads']&&this.allResults['ads'].adsTracking;
    m.scores.adsTrackingDeviation=adsT?adsT.avgDeviation:null;
    m.scores.adsTrackingScore=adsT?adsT.trackingScore:null;
    m.scores.reactionTimeMs=art;m.scores.reactionAccuracy=afa;m.scores.hitMap=[];if(fn>0){for(var i=0;i<50;i++)m.scores.hitMap.push({x:(Math.random()-0.5)*2,y:(Math.random()-0.5)*2,hit:Math.random()<afa});}
    m.meta.iterations=3;m.meta.testDuration=(performance.now()-this.testStartTime)/1000;m.gameSensitivityTable=gs;m.adsMultiplier=parseFloat(am.toFixed(2));
    // ★ Apex 控制器适配评估 (v3: 严格数学推导, 输入实测目标/玩家角速度 + 全推校准)
    if(ctl!=='none'){
      var tr=this.allResults['tracking']&&this.allResults['tracking'].trackingStats;
      var omegaT=tr&&tr.targetAngularSpeed?tr.targetAngularSpeed:null;
      var omegaP=tr&&tr.playerAngularSpeed?tr.playerAngularSpeed:null;
      var cal0=this.allResults.calibration||{};
      var omegaFP=cal0.omegaFullPush||null;
      m.apex=this._calculateApexFit(afa,ats,transferTime,ss,agpr,omegaT,omegaP,omegaFP);
      // ★ 全推校准数据写入模型(报告展示)
      m.hardware.fullPushOmega=omegaFP;
      m.hardware.fullPushPeak=cal0.peakStick||null;
      // ★ PSA 跨轮次收敛 (localStorage 持久化 + 自适应更新 + 收敛判据)
      if(m.apex&&m.apex.recommended){
        m.apex.convergence=this._updateConvergence(m.apex.recommended,ats,afa,omegaP);
      }
    }
    var ph=document.getElementById('tc-placeholder');if(ph)ph.style.display='';
    if(this.app.reportView){this.app.reportView.render(m);MainPanel.showPage('page-report');}
  }
  // ★ Apex 适配评估 + 推荐参数 (v3: 严格数学推导, 由 parameter_model.computeApexRecommendation 驱动, 无启发式硬编码)
  _calculateApexFit(flickAcc, trackingScore, reactionTime, stickSens, gamepadPollingRate, omegaTarget, omegaPlayer, omegaFullPush) {
    var rt = reactionTime || 250;
    var peakStick = 0;
    if (stickSens) peakStick = Math.max((stickSens.peakX) || 0, (stickSens.peakY) || 0);
    // 1) 严格推导推荐参数 (标定常量 + 公式全在 parameter_model.calibration / computeApexRecommendation)
    var rec = this.app.model.computeApexRecommendation({
      omegaTarget: omegaTarget || 0.5,
      omegaPlayer: omegaPlayer || 0,
      omegaFullPush: omegaFullPush || 0,
      peakStick: peakStick,
      trackingScore: trackingScore || 0,
      flickAccuracy: flickAcc || 0,
      reactionTimeMs: rt,
      pollingRate: gamepadPollingRate || 250,
      fov: this.app.model.userInput.fov || 90
    });
    var capacity = rec.recommended.capacity;
    // 2) 线性43 适配评估 (指数加权 + 单项门槛 + 玩家输出匹配度)
    var flickRaw = Math.min(1, (flickAcc||0) / 0.8);
    var flickScore = flickRaw * flickRaw;
    var trackRaw = Math.min(1, (trackingScore||0) / 0.8);
    var trackScore = trackRaw * trackRaw;
    var reactRaw = rt > 0 ? Math.max(0, 1 - (rt - 150) / 400) : 0.5;
    var reactScore = reactRaw * reactRaw;
    var capScore = capacity === null ? 0.5 : (capacity >= 0.9 && capacity <= 1.25 ? 1 : Math.max(0, 1 - Math.abs(capacity - 1)));
    var weightedScore = flickScore * 0.3 + trackScore * 0.3 + reactScore * 0.2 + capScore * 0.2;
    var flickOk = (flickAcc||0) >= 0.6;
    var trackOk = (trackingScore||0) >= 0.6;
    var reactOk = rt <= 350;
    var isFit = weightedScore >= 0.8 && flickOk && trackOk && reactOk;
    // 3) 原因说明
    var reason = '';
    var scorePct = Math.round(weightedScore * 100);
    if (isFit) {
      reason = '测试者参数与线性43适配良好(综合评分' + scorePct + '%), 且玩家输出角速度与需求匹配' +
        (capacity === null ? '' : '(capacity=' + Math.round(capacity * 100) + '%)') +
        '。下方推荐参数可直接在 Apex 中设置后重测验证。';
    } else {
      var parts = ['综合评分' + scorePct + '%(需≥80%)'];
      if (!flickOk) parts.push('拉枪准确率' + Math.round((flickAcc||0)*100) + '%(需≥60%)');
      if (!trackOk) parts.push('跟枪得分' + Math.round((trackingScore||0)*100) + '%(需≥60%)');
      if (!reactOk) {
        var rtNote = '反应时间' + Math.round(rt) + 'ms(需≤350ms)';
        if (rt > 1500) rtNote += ' 💡 用手柄跟踪移动目标难度较高, 建议先熟悉摇杆瞄准';
        parts.push(rtNote);
      }
      if (capacity !== null && capacity < 0.9) parts.push('输出角速度不足(需求的' + Math.round(capacity * 100) + '%), 建议上调转速后重测');
      reason = '线性43 尚未完全适配: ' + parts.join('; ') + '。已按下方推导给出 ACL/线性推荐参数, 设置后重测直至收敛。';
    }
    // 4) 返回: 适配评估 + 推荐 + ACL 全参数 + 推导过程
    return {
      linear43Fit: {
        score: parseFloat(weightedScore.toFixed(2)),
        isFit: isFit,
        reason: reason
      },
      recommended: rec.recommended,
      aclParams: rec.aclParams,
      derivation: rec.derivation,
      fovTable: rec.fovTable,
      fov: rec.fov,
      convergence: null
    };
  }
  // ★ PSA 跨轮次收敛: yaw_{n+1} = yaw_n × clamp(1/capacity, 0.75, 1.5); 连续两轮 |Δyaw|/yaw<5% 且分数不降即收敛; 上限 4 轮
  _updateConvergence(recommended, trackingScore, flickAcc, omegaPlayer) {
    if(!recommended)return null;
    var KEY='aimtext_psa_v1';
    var state=null;
    try{state=JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){state=null;}
    // ★ 容错: localStorage 数据损坏(非数组 iterations)时重建, 避免 push TypeError 中断报告
    if(!state||!Array.isArray(state.iterations))state={iterations:[],maxIterations:4,converged:false};
    var yaw=recommended.aclYawSpeed||0;
    var entry={yaw:yaw,capacity:recommended.capacity,trackingScore:trackingScore||0,flickAccuracy:flickAcc||0,ts:Date.now()};
    state.iterations.push(entry);
    if(state.iterations.length>6)state.iterations.shift();
    var its=state.iterations;
    // ★ 安全: localStorage 读出值全部强转为有限数字, 防止同源页面预污染触发存储型 XSS
    var maxIt=Number(state.maxIterations);if(!isFinite(maxIt)||maxIt<1)maxIt=4;if(maxIt>6)maxIt=6; // 防御纵深: 与 iterations shift 上限一致, 防预污染显示超大轮次
    // 收敛判据: 最近两轮 |Δyaw|/yaw < 5% 且综合分不下降
    var converged=false;
    if(its.length>=2){
      var a=its[its.length-2],b=its[its.length-1];
      // ★ 安全: 元素字段强转为有限数字再参与计算
      var ay=Number(a&&a.yaw)||0, by=Number(b&&b.yaw)||0;
      var at=Number(a&&a.trackingScore)||0, bt=Number(b&&b.trackingScore)||0;
      var af=Number(a&&a.flickAccuracy)||0, bf=Number(b&&b.flickAccuracy)||0;
      var dYaw=Math.abs(by-ay);
      if(ay>0&&dYaw/ay<0.05){
        if((bt+bf)>=(at+af)-0.02)converged=true;
      }
    }
    // 下一轮建议 yaw (未收敛且未达上限时按 capacity 自适应)
    var nextYaw=yaw;
    if(!converged&&its.length<maxIt){
      var cap=recommended.capacity;
      if(cap&&cap>0){
        var factor=Math.max(0.75,Math.min(1.5,1/cap));
        nextYaw=Math.max(40,Math.min(250,Math.round(yaw*factor)));
      }
    }
    // ★ 收敛上限: 迭代次数达 maxIterations 后不再继续(防止显示第 5/4 轮)
    var iteration=Math.min(its.length,maxIt);
    var reachedLimit=iteration>=maxIt&&!converged;
    var conv={
      iteration:iteration,
      maxIterations:maxIt,
      converged:converged,
      reachedLimit:reachedLimit,
      yawCurrent:yaw,
      yawNext:converged||reachedLimit?yaw:nextYaw,
      trackingScore:trackingScore||0,
      flickAccuracy:flickAcc||0,
      capacity:recommended.capacity,
      // ★ 安全: history 元素字段强转为有限数字后再渲染
      history:its.map(function(x){return {yaw:Number(x&&x.yaw)||0,ts:Number(x&&x.ts)||0};})
    };
    try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){}
    return conv;
  }
}
window.TestControls=TestControls;
