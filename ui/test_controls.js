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
    this._startedAt=new Date().toISOString();this._sd=null;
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
    // ★ 每批重复次数: 表现为「每阶段轮数 = 10 × N」(而不是把 4 个阶段整跑 N 遍)
    this._repeats=Math.max(1,Math.min(5,parseInt(window.__REPEAT_COUNT__||'1',10)||1));
    this._roundsPerStage=10*this._repeats;
    this._repeatTarget=this._repeats;this._repeatIndex=1;this._repeatAcc=[];
    if(this.scene&&window.__SCENE_SEED__)this.scene.setSeed(window.__SCENE_SEED__);
    this.phase=this._isControllerTest?0:1; // 鼠标测试 phase 从 1 起(跳过校准序号 0)
    this._showNotice(this._isControllerTest?0:1);
  }
  /** 销毁: 停掉导航 RAF, 避免每次开始都叠加一个永久循环 */
  destroy(){
    if(this._tcNavRAF!==null&&this._tcNavRAF!==undefined){if(typeof cancelAnimationFrame==='function')cancelAnimationFrame(this._tcNavRAF);this._tcNavRAF=null;}
    if(this.scene){this.scene.destroy();this.scene=null;}
    this._repeatAcc=[];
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
    this.scene.phaseIndex=pidx;
    // ★ 轮数 = 10 × 每批重复次数(重复次数不再表现为"整轮再跑一遍")
    this.scene.start(ps[pidx],this._roundsPerStage||10);
  }
  _onComplete(r){
    if(r&&r.calibration){this.allResults.calibration=r.calibration;this.phase++;this._showNotice(this.phase);return;}
    this.allResults[this.scene.mode]=r;this.phase++;
    if(this.phase>=4){this._generateReport();return;}
    this._showNotice(this.phase);
  }
  /**
   * ★ 各游戏换算表(纯函数): 按 GameProfiles 声明的范围钳制, 避免出现 COD=75 / BF=150% 这类超出可设范围的值。
   * @param {number} sens 以 CS2/Apex 口径的灵敏度
   * @param {number} am 开镜倍率
   */
  _buildGameTable(sens,am){
    var rng=this._gameRanges();
    var clampV=function(k,v,dec){var r=rng[k];var x=v;if(r&&isFinite(r.min)&&isFinite(r.max))x=Math.max(r.min,Math.min(r.max,v));return dec===0?Math.round(x):parseFloat(x.toFixed(dec));};
    return [
      {game:'CS2',format:'sensitivity',value:clampV('CS2',sens,2).toFixed(2),sp:'console: sensitivity '+clampV('CS2',sens,2).toFixed(2)+'; zoom_sensitivity '+am.toFixed(2)},
      {game:'Valorant',format:'float',value:clampV('VAL',sens/2.22,4).toFixed(4),sp:'设置→鼠标→灵敏度'},
      {game:'Apex Legends',format:'float',value:clampV('APEX',sens,2).toFixed(2),sp:'设置→鼠标/键盘; ADS倍率: '+am.toFixed(2)},
      {game:'Overwatch 2',format:'float',value:clampV('OW2',sens*3.33,2).toFixed(2),sp:'设置→控制→灵敏度'},
      {game:'Call of Duty',format:'int 1-20',value:clampV('COD',sens*7.5,0)+'',sp:'设置→鼠标→灵敏度'},
      {game:'BF2042',format:'%',value:clampV('BF2042',Math.round(sens*15),0)+'%',sp:'设置→鼠标→灵敏度'},
      {game:'R6 Siege',format:'int 1-100',value:clampV('R6S',sens*15,0)+'',sp:'设置→控制→灵敏度'},
      {game:'Destiny 2',format:'int 1-20',value:clampV('D2',sens*5,0)+'',sp:'设置→控制→灵敏度'}
    ];
  }
  /** 从 GameProfiles 里解析各游戏灵敏度的可设范围(min/max), 用于钳制换算值 */
  _gameRanges(){
    var out={},ps=this.app.profiles&&this.app.profiles.getAll?this.app.profiles.getAll():[];
    for(var i=0;i<ps.length;i++){
      var r=ps[i].sensitivityFormat&&ps[i].sensitivityFormat.range||'';
      // 兼容 "1~100"、"0.01~20.00"、"1%~100%" 三种写法(首尾都可带 %)
      var m=/^\s*(-?[\d.]+%?)\s*[~\-]\s*(-?[\d.]+%?)/.exec(r);
      if(m)out[ps[i].shortName]={min:parseFloat(String(m[1]).replace('%','')),max:parseFloat(String(m[2]).replace('%',''))};
    }
    return out;
  }
  _generateReport(){
    var so=document.getElementById('tc-scope-overlay');if(so)so.style.display='none';
    var ch=document.getElementById('tc-crosshair');if(ch)ch.style.display='none';
    document.getElementById('tc-btn-start').textContent='✅ 完成';document.getElementById('tc-btn-start').disabled=false;
    if(this.scene){this.scene.stop();this.scene.destroy();this.scene=null;}
    var fa=0,fn=0,ts=0,tn=0,frt=0,frc=0,arc=0,aa=0,an=0,art=0,tt=0,ttn=0,pr=0,pn=0,gpr=0,gpn=0,ss=null,prMeta=null,gpMeta=null;
    Object.keys(this.allResults).forEach(function(k){var r=this.allResults[k];if(r.flickStats){fa+=r.flickStats.accuracy*r.flickStats.total;fn+=r.flickStats.total;frt+=(r.flickStats.medianReactionTime!=null?r.flickStats.medianReactionTime:r.flickStats.avgReactionTime)*r.flickStats.total;frc+=r.flickStats.total;}if(r.trackingStats){ts+=r.trackingStats.trackingScore;tn++;if(r.trackingStats.avgTransferTime!=null){tt+=r.trackingStats.avgTransferTime;ttn++;}}if(r.adsStats){aa+=r.adsStats.accuracy*r.adsStats.total;an+=r.adsStats.total;art+=r.adsStats.avgReactionTime*r.adsStats.total;arc+=r.adsStats.total;}if(r.pollingRate){pr+=r.pollingRate;pn++;if(r.pollingMeta)prMeta=r.pollingMeta;}if(r.gamepadPollingRate){gpr+=r.gamepadPollingRate;gpn++;if(r.gamepadPollingMeta)gpMeta=r.gamepadPollingMeta;}if(r.stickSensitivity)ss=r.stickSensitivity;}.bind(this));
    var afa=fn>0?fa/fn:0,ats=tn>0?ts/tn:0,art=frc>0?frt/frc:200,transferTime=ttn>0?tt/ttn:art,aaa=an>0?aa/an:0,apr=pn>0?Math.round(pr/pn):0,agpr=gpn>0?Math.round(gpr/gpn):0,dpi=this.app.model.userInput.dpi;
    // ★ 手动轮询率覆盖: 玩家已知真实轮询率(如 250Hz)时优先使用, 浏览器测得下限仅兜底(受帧率限制不准确)
    var manPoll=window.__GAMEPAD_POLLING_RATE__||0;
    if(manPoll>0)agpr=manPoll;
    // ★ 鼠标手填: 8K 鼠标在浏览器里受时间戳分辨率限制测不准, 必须允许玩家直接声明
    var manMouse=window.__MOUSE_POLLING_RATE__||0;
    if(manMouse>0){apr=manMouse;prMeta=(typeof PollingRate!=='undefined')?PollingRate.fromDeclared(manMouse,'manual'):{ok:true,hz:manMouse,source:'manual',reliability:'declared'};}
    // ★ 轮询率来源与可靠度: 手动/实测/受限(≥)/未测到, 报告里必须写清楚, 不能把 250 假设当实测
    var gpSource=manPoll>0?'manual':(gpMeta?(gpMeta.limited?'measured-limited':'measured'):(agpr>0?'measured':'none'));
    var mouseSource=manMouse>0?'manual':(prMeta?(prMeta.limited?'measured-limited':(prMeta.fallback?'fallback':'measured')):(apr>0?'measured':'none'));
    if(mouseSource==='measured-limited')apr=null; // 分辨率不足时不展示伪精确值, 只给下界
    var ctl=this.app.model.userInput.controllerType;var ic=35;if(ats<0.6)ic=45;if(afa<0.6)ic=25;var b=360/(dpi*0.022*ic);var af=1+(afa-0.75)*0.6;af=Math.max(0.6,Math.min(1.4,af));var rf=1;if(art>300)rf=1.15;else if(art<180)rf=0.85;var tf=1;if(ats<0.6)tf=0.85;else if(ats>0.9)tf=1.1;var sens=b*af*rf*tf;sens=Math.max(0.1,Math.min(10,sens));var am=an>0&&fn>0?afa/aaa*0.85:0.85;am=Math.max(0.3,Math.min(2,am));if(ctl!=='none'){am=0.9; /* 手柄: Apex 默认 ADS 比, 灵敏度参数由下方严格数学推导得出(不再硬编码 sens=3) */ }
    var gs=this._buildGameTable(sens,am);
    var ctrlType=this.app.model.userInput.controllerType;var m=this.app.model;m.reset();m.setDpi(dpi);m.setControllerType(ctrlType);m.setFov(this._fov||90);m.calculateFromGameSensitivity(sens);
    if(!this._sd)this._sd={};if(ss){this._sd.ratio=ss.ratio;this._sd.intVal=ss.intVal;this._sd.slope=ss.slope;this._sd.curveData=ss.curveData;}m.hardware.mousePollingRate=apr;m.hardware.mouseConnection=apr>0?apr+' Hz':'—';m.hardware.mousePollingLowerBound=(prMeta&&prMeta.lowerBoundHz)||null;m.controller.stickRatio=this._sd.ratio||null;m.controller.stickInt=this._sd.intVal||null;m.controller.stickSlope=this._sd.slope||null;m.controller.stickCurve=this._sd.curveData||[];m.hardware.gamepadPollingRate=agpr;m.hardware.mousePollingSource=mouseSource;m.hardware.gamepadPollingSource=gpSource;m.hardware.mousePollingMeta=prMeta;m.hardware.gamepadPollingMeta=gpMeta;if(ctl!=='none'){var gp2=window.__GAMEPAD__;m.hardware.controllerModel=gp2&&gp2.id?gp2.id.split('(')[0].trim():'\u672a\u77e5\u624b\u67c4';var manP2=window.__GAMEPAD_POLLING_RATE__||0;m.hardware.controllerConnection=manP2>0?('\u624b\u52a8\u8f93\u5165 '+agpr+' Hz'):(agpr>0?'\u65e0\u7ebf':'\u6709\u7ebf');m.controller.responseCurveType='\u7ebf\u6027';m.controller.invertX=!!window.__GAMEPAD_INVERT_X__;m.controller.invertY=!!window.__GAMEPAD_INVERT_Y__;m.controller.leftStickInnerDeadzone=0.15;m.controller.leftStickOuterDeadzone=0.95;m.controller.rightStickInnerDeadzone=0.15;m.controller.rightStickOuterDeadzone=0.95;m.controller.leftTriggerDeadzone=0.05;m.controller.rightTriggerDeadzone=0.05;}
    m.scores.flickAccuracy=afa;m.scores.flickAvgTimeMs=art;m.scores.trackingScore=ats;m.scores.trackingDeviation=ats>0?(1-ats)*0.5:null;
    // ★ 开镜跟枪统计 (ADS 移动靶, 来自 scene._getResults 的 adsTracking)
    var adsT=this.allResults['ads']&&this.allResults['ads'].adsTracking;
    m.scores.adsTrackingDeviation=adsT?adsT.avgDeviation:null;
    m.scores.adsTrackingScore=adsT?adsT.trackingScore:null;
    m.scores.reactionTimeMs=art;m.scores.reactionAccuracy=afa;
    // ★ 命中分布改为真实落点(准心与目标的角偏差), 不再用 Math.random 伪造; 见 _buildHitMap
    m.scores.hitMap=this._buildHitMap();m.scores.hitMapSource='measured';
    // ★ 本批自变量与真实批次信息(此前完全没记录, 导致多批无法比较)
    m.currentSens=parseInt(window.__GAMEPAD_CURRENT_SENS__||'0',10)||null;
    m.meta.testDate=this._startedAt||m.meta.testDate;
    m.meta.iterations=Object.keys(this.allResults).length;m.meta.testDuration=(performance.now()-this.testStartTime)/1000;m.gameSensitivityTable=gs;m.adsMultiplier=parseFloat(am.toFixed(2));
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
    // ★ 多批次记录 + 穷举优化(BatchOptimizer): 每批落一条不可变记录, 并给出当前最优与下一批该测什么
    this._recordBatch(m,afa,ats,art,fn,tn,am,agpr,dpi,ctl);
    if(this.app.reportView){this.app.reportView.render(m);MainPanel.showPage('page-report');}
  }
  /** 合并 N 遍同参数测试(加权平均); 射击样本拼接后供真实落点图使用 */
  _mergeResults(list){
    var keys={},i,k;
    for(i=0;i<list.length;i++)for(k in list[i])keys[k]=1;
    var out={};
    for(var key in keys){
      // 校准不是统计块: 取可靠度最高的一遍
      if(key==='calibration'){
        var pick=null;
        for(i=0;i<list.length;i++){var cc=list[i].calibration;if(cc&&(!pick||cc.reliability==='high'))pick=cc;}
        if(pick)out.calibration=pick;
        continue;
      }
      var stages=[];
      for(i=0;i<list.length;i++){var r=list[i][key];if(r)stages.push(r);}
      if(stages.length)out[key]=this._mergeStage(stages);
    }
    return out;
  }
  _mergeStage(stages){
    var n=stages.length;
    var num=function(v){return (typeof v==='number'&&isFinite(v))?v:null;};
    var wavg=function(get,weight){var s=0,w=0;for(var j=0;j<n;j++){var v=num(get(stages[j]));var kk=weight?num(weight(stages[j])):1;if(v!==null&&kk!==null&&kk>0){s+=v*kk;w+=kk;}}return w>0?s/w:null;};
    var sum=function(get){var s=0,any=false;for(var j=0;j<n;j++){var v=num(get(stages[j]));if(v!==null){s+=v;any=true;}}return any?s:null;};
    var maxOf=function(get){var m=null;for(var j=0;j<n;j++){var v=num(get(stages[j]));if(v!==null&&(m===null||v>m))m=v;}return m;};
    // 校准已在 _mergeResults 里单独处理; 这里只合并射击/跟枪统计块
    var out={};
    ['flickStats','adsStats'].forEach(function(bk){
      if(!stages.some(function(s){return s[bk];}))return;
      var total=sum(function(s){return s[bk]&&s[bk].total;})||0;
      var hits=sum(function(s){return s[bk]&&s[bk].hits;})||0;
      var med=wavg(function(s){return s[bk]&&s[bk].medianReactionTime;},function(s){return s[bk]&&s[bk].hits;});
      if(med===null)med=wavg(function(s){return s[bk]&&s[bk].medianReactionTime;});
      out[bk]={
        total:total,hits:hits,accuracy:total>0?hits/total:0,
        avgReactionTime:wavg(function(s){return s[bk]&&s[bk].avgReactionTime;},function(s){return s[bk]&&s[bk].total;})||0,
        medianReactionTime:med,
        timeoutShots:sum(function(s){return s[bk]&&s[bk].timeoutShots;})||0,
        avgAimTime:wavg(function(s){return s[bk]&&s[bk].avgAimTime;},function(s){return s[bk]&&s[bk].hits;})
      };
    });
    var trk=function(field){return function(s){return s.trackingStats&&s.trackingStats[field];};};
    if(stages.some(function(s){return s.trackingStats;})){
      var dev=wavg(trk('avgDeviation'),trk('samples'));
      out.trackingStats={
        samples:sum(trk('samples'))||0,
        avgDeviation:dev,
        maxDeviation:maxOf(trk('maxDeviation')),
        timeOnTarget:wavg(trk('timeOnTarget')),
        trackingScore:dev===null?0:Math.max(0,Math.min(1,1-dev*2)),
        avgTransferTime:wavg(trk('avgTransferTime')),
        rounds:sum(trk('rounds'))||0,
        engagedRounds:sum(trk('engagedRounds'))||0,
        unreachedRounds:sum(trk('unreachedRounds'))||0,
        targetAngularSpeed:wavg(trk('targetAngularSpeed')),
        playerAngularSpeed:wavg(trk('playerAngularSpeed')),
        frameSamples:sum(trk('frameSamples'))||0,
        avgDeviationFrame:wavg(trk('avgDeviationFrame')),
        timeOnTargetRelative:wavg(trk('timeOnTargetRelative'))
      };
    }
    var atrk=function(field){return function(s){return s.adsTracking&&s.adsTracking[field];};};
    if(stages.some(function(s){return s.adsTracking;})){
      var adev=wavg(atrk('avgDeviation'),atrk('samples'));
      out.adsTracking={
        samples:sum(atrk('samples'))||0,
        avgDeviation:adev,
        maxDeviation:maxOf(atrk('maxDeviation')),
        timeOnTarget:wavg(atrk('timeOnTarget')),
        trackingScore:adev===null?0:Math.max(0,Math.min(1,1-adev*2))
      };
    }
    var pr=wavg(function(s){return s.pollingRate;});if(pr!==null)out.pollingRate=Math.round(pr);
    var gpr=wavg(function(s){return s.gamepadPollingRate;});if(gpr!==null)out.gamepadPollingRate=Math.round(gpr);
    var ss=null;for(var si=0;si<n;si++)if(stages[si].stickSensitivity)ss=stages[si].stickSensitivity;
    if(ss)out.stickSensitivity=ss;
    var shots=function(field){var a=[];for(var j=0;j<n;j++){var arr=stages[j][field];if(arr&&arr.length)a=a.concat(arr);}return a.slice(-500);};
    out.flickShots=shots('flickShots');out.adsShots=shots('adsShots');
    out.trackingSampleCount=sum(function(s){return s.trackingSampleCount;})||0;
    return out;
  }
  /**
   * ★ 把一批测试按轮次切成 N 块(每块 10 轮), 用块间离散度估计噪声 → 标准误。
   * 这样"重复次数=4"只表现为每阶段 40 轮, 不必把 4 个阶段整跑 4 遍。
   * 分块按射击/样本出现的顺序等分(每轮最多一次射击, 顺序即轮次)。
   */
  _blockScores(){
    var N=Math.max(1,this._repeats||1),opt=this.app.optimizer;
    if(N<2||!opt)return [];
    var r=this.allResults||{},scores=[];
    var flick=(r.flick&&r.flick.flickShots)||[];
    var ads=(r.ads&&r.ads.adsShots)||[];
    var trk=((r.tracking&&r.tracking.trackingSamples)||[]).filter(function(s){return s.m!=='ads';});
    var slice=function(arr,k){
      var out=[],n=arr.length;
      for(var i=0;i<n;i++){if(Math.min(N-1,Math.floor(i*N/n))===k)out.push(arr[i]);}
      return out;
    };
    for(var k=0;k<N;k++){
      var fs=slice(flick,k),as=slice(ads,k),ts=slice(trk,k);
      var fa=0,fn=0,rt=[];
      var eat=function(list){for(var i=0;i<list.length;i++){var s=list[i];fn++;if(s.hit){fa++;if(s.reactionTime!=null)rt.push(s.reactionTime);}}};
      eat(fs);eat(as);
      var dev=ts.length?ts.reduce(function(a,b){return a+(b.deviation||0);},0)/ts.length:null;
      var metrics={
        flickAccuracy:fn>0?fa/fn:null,
        trackingScore:dev===null?null:Math.max(0,Math.min(1,1-dev*2)),
        reactionTimeMs:rt.length?rt.sort(function(a,b){return a-b;})[Math.floor(rt.length/2)]:null,
        capacity:null
      };
      var sc=opt.score({metrics:metrics});
      if(sc.score!==null&&isFinite(sc.score))scores.push(sc.score);
    }
    return scores;
  }
  /** 单遍测试的综合指标(用于复测的标准差) */
  _passMetrics(acc){
    var fa=0,fn=0,ts=0,tn=0,frt=0,frc=0;
    for(var k in acc){var r=acc[k];if(!r||r.calibration)continue;
      if(r.flickStats&&r.flickStats.total>0){fa+=r.flickStats.accuracy*r.flickStats.total;fn+=r.flickStats.total;frt+=(r.flickStats.medianReactionTime!=null?r.flickStats.medianReactionTime:r.flickStats.avgReactionTime)*r.flickStats.total;frc+=r.flickStats.total;}
      if(r.trackingStats){ts+=r.trackingStats.trackingScore||0;tn++;}
    }
    var cap=null,c=acc.calibration;
    if(c&&c.omegaFullPush!=null){var tg=(acc.tracking&&acc.tracking.trackingStats&&acc.tracking.trackingStats.targetAngularSpeed)||1;cap=c.omegaFullPush/Math.max(6,tg*2.2);}
    return {flickAccuracy:fn>0?fa/fn:null,trackingScore:tn>0?ts/tn:null,reactionTimeMs:frc>0?frt/frc:null,capacity:cap};
  }
  /** 样本标准差 */
  _std(arr){
    if(!arr||arr.length<2)return null;
    var m=arr.reduce(function(a,b){return a+b;},0)/arr.length;
    var v=arr.reduce(function(a,b){return a+(b-m)*(b-m);},0)/(arr.length-1);
    return Math.sqrt(v);
  }
  /**
   * ★ 真实落点分布: 用每次射击时准心与目标的角偏差(aimOffset)归一化到 [-1,1]。
   * 1 = 半个水平 FOV。含未命中样本; 无 aimOffset(旧数据)时跳过, 绝不用随机数填充。
   */
  _buildHitMap(max){
    max=max||400;
    var out=[],fov=this._fov||90,half=fov*Math.PI/360;
    var arr=this.allResults||{};
    for(var k in arr){
      var res=arr[k];if(!res)continue;
      var push=function(shots,ads){
        if(!shots)return;
        for(var i=0;i<shots.length&&out.length<max;i++){
          var s=shots[i],o=s&&s.aimOffset;
          if(!o)continue;
          out.push({x:Math.max(-1,Math.min(1,o.yaw/half)),y:Math.max(-1,Math.min(1,o.pitch/half)),hit:!!s.hit,ads:!!ads,reactionTime:s.reactionTime==null?null:Math.round(s.reactionTime)});
        }
      };
      push(res.flickShots,false);push(res.adsShots,true);
    }
    return out;
  }
  /**
   * ★ 批次记录: 把本批参数快照 + 指标 + 设备/设置写入 BatchOptimizer,
   * 并把「当前最优 / 下一步建议」挂到 m.apex.optimizer 供报告渲染。
   * 没有 ACL 参数(鼠标模式)时不记录——那类批次无法参与 ACL 搜索, 记进去只会污染拟合。
   */
  _recordBatch(m,afa,ats,art,fn,tn,am,agpr,dpi,ctl){
    var BO=(typeof BatchOptimizer!=='undefined')?BatchOptimizer:window.BatchOptimizer;
    if(!BO||!m.apex||!m.apex.aclParams||typeof this.app.optimizer==='undefined'||!this.app.optimizer)return;
    try{
      var acl=m.apex.aclParams;
      var params={yawSpeed:acl.yawSpeed,pitchSpeed:acl.pitchSpeed,yawExtra:acl.yawExtra,deadzone:acl.deadzone,responseCurve:acl.responseCurve,rampUpTime:acl.rampUpTime};
      var opt=this.app.optimizer;
      // ★ 复测离散度来自"同一批里的 N 个轮次块", 不再需要整轮重跑
      var blockScores=this._blockScores();
      var rec=opt.addBatch({
        params:params,
        metrics:{flickAccuracy:afa,trackingScore:ats,reactionTimeMs:art,capacity:m.apex.recommended?m.apex.recommended.capacity:null,flickSamples:fn,trackingSamples:tn,
          repeats:this._repeats||1,scoreSd:this._std(blockScores),blocks:blockScores.length},
        settings:{dpi:dpi,controllerType:ctl,fov:this._fov||90,inGameSens:m.currentSens,adsMultiplier:am,pollingRate:agpr,controllerModel:m.hardware.controllerModel},
        startedAt:this._startedAt,endedAt:new Date().toISOString()
      });
      if(opt.batches.length>200)opt.batches.splice(0,opt.batches.length-200);
      var sum=opt.summary(),srch=opt.search(),nxt=opt.planNext();
      m.apex.optimizer={
        schemaVersion:opt.schemaVersion,
        batchId:rec.batch?rec.batch.batchId:null,
        errors:rec.errors||[],
        summary:sum,
        search:{ok:srch.ok,best:srch.best,ranked:srch.ranked,evaluated:srch.evaluated,confidence:srch.confidence,confidenceReason:srch.confidenceReason,margin:srch.margin,testedMargin:srch.testedMargin,requiredMargin:srch.requiredMargin,se:srch.se,seDiff:srch.seDiff,reason:srch.reason||null},
        next:nxt
      };
      m.batchHistory=opt.exportJSON().batches.slice(-50);
      try{localStorage.setItem('aimtext_batches_v1',JSON.stringify(opt.exportJSON()));}catch(e){}
    }catch(e){
      if(window.console&&console.warn)console.warn('[BatchOptimizer] 批次记录失败',e);
      m.apex.optimizer={error:String(e&&e.message||e)};
    }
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
