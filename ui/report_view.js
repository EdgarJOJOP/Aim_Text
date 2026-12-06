class ReportView {
  constructor(app) { this.app=app; this.charts={}; this._bindTabs(); this._bindExportButtons(); }
  render(model) {
    this.model=model; this.app.exporter.setModel(model);
    this.renderOverview(model);
    if(model.isControllerEnabled()){this.renderController(model);this._hideTab('tab-mouse');this._showTab('tab-controller');this._showTab('tab-apex');this.renderApex(model);}
    else{this.renderMouseSensitivity(model);this._showTab('tab-mouse');this._hideTab('tab-controller');this._hideTab('tab-apex');}
    this.renderScores(model);
    this.renderExportPreview(model);
    setTimeout(()=>this.renderCharts(model),100);
  }
  _bindTabs() {
    document.querySelectorAll('#report-tabs .tab').forEach(tab=>{
      tab.addEventListener('click',()=>{
        document.querySelectorAll('#report-tabs .tab').forEach(t=>t.classList.remove('active'));
        tab.classList.add('active');
        const id=tab.dataset.tab;
        document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));
        const pane=document.getElementById(id);
        if(pane) pane.classList.add('active');
      });
    });
  }
  _bindExportButtons() {
    const j=document.getElementById('btn-export-json'), h=document.getElementById('btn-export-html'), p=document.getElementById('btn-print');
    if(j) j.addEventListener('click',()=>this._onExportJSON());
    if(h) h.addEventListener('click',()=>this._onExportHTML());
    if(p) p.addEventListener('click',()=>this._onExportPrint());
    document.querySelectorAll('.btn-export').forEach(b=>{
      b.addEventListener('click',()=>{
        const f=b.dataset.format;
        if(f==='json') this._onExportJSON();
        else if(f==='html') this._onExportHTML();
        else if(f==='print') this._onExportPrint();
      });
    });
  }
  async _onExportJSON() {
    const ok=await this.app.exporter.copyJSON();
    this.app.mainPanel.showToast(ok?'JSON 已复制':'复制失败','success');
  }
  _onExportHTML() { this.app.exporter.downloadHTML(); this.app.mainPanel.showToast('HTML 已下载','success'); }
  _onExportPrint() { this.app.exporter.print(); }
  renderOverview(model) {
    const d=model.toJSON(), hw=d.hardware, ui=d.userInput;
    this._set('ov-date',d.meta.testDate?new Date(d.meta.testDate).toLocaleString('zh-CN'):'—');
    this._set('ov-device',ui.controllerType!=='none'?'手柄':'鼠标');
    this._set('ov-dpi',ui.controllerType!=='none'?'—':ui.dpi+' DPI');
    this._set('ov-polling', this._pollingText(hw, ui.controllerType !== 'none'));
    const cm={'none':'未使用','xbox':'Xbox','playstation':'PS','third-party':'第三方','unsure':'未识别'};
    this._set('ov-controller',cm[ui.controllerType]||'—');
  }
  /**
   * ★ 轮询率显示: 带来源与限制标记, 不再只给一个裸数字
   *   manual / measured-limited(≥ + 分辨率不足) / measured / fallback(旧法兜底) / none(未测到)
   *   8K 鼠标在时间戳分辨率 0.1ms 的浏览器里测不出精确值, 这里直接提示"手动填写"。
   */
  _pollingText(hw, isCtrl){
    var hz = isCtrl ? hw.gamepadPollingRate : hw.mousePollingRate;
    var src = isCtrl ? hw.gamepadPollingSource : hw.mousePollingSource;
    var meta = isCtrl ? hw.gamepadPollingMeta : hw.mousePollingMeta;
    var limited = !!(meta && meta.limited);
    var lb = meta && meta.lowerBoundHz;
    if(src==='manual') return (hz!=null?hz+' Hz':'—')+'（手动输入）';
    if(limited){
      var q = meta && meta.quantumMs;
      var lower = lb ? ('≥'+lb+' Hz') : (hz?('≥'+hz+' Hz'):'无法分辨');
      var why = (q && q>=0.05) ? ('时间戳分辨率 '+q+'ms，8K 请手动填写') : '受采样上限，真实可能更高';
      return lower + '（' + why + '）';
    }
    if(hz==null||hz===0) return '未测到' + (isCtrl?' (可手动填写)':' (8K 等可手动填写)');
    var tag = src==='fallback' ? '兜底估计' : src==='measured' ? '实测' : '';
    var rel = meta && meta.reliability;
    if(rel==='low') tag = tag ? tag+' · 样本少' : '样本少';
    return tag ? hz+' Hz（'+tag+'）' : hz+' Hz';
  }
  renderMouseSensitivity(model) {
    const m=model.mouse, d=model.toJSON();
    this._set('ms-cm360',m.cmPer360?m.cmPer360.toFixed(1)+' cm':'—');
    this._set('ms-in360',m.inchesPer360?m.inchesPer360.toFixed(1)+' in':'—');
    this._set('ms-edpi',(m.edpi!=null&&isFinite(m.edpi))?String(m.edpi):'—');
    const fc=document.getElementById('sensitivity-format-table');
    if(fc) {
      const f=d.sensitivityFormats;
      if(!f.length) fc.innerHTML='<p style="color:var(--text-muted)">暂无数据</p>';
      else {
        let h='<table><thead><tr><th>格式</th><th>推荐值</th><th>说明</th><th>适用游戏</th></tr></thead><tbody>';
        f.forEach(x=>{h+='<tr><td><strong>'+x.format+'</strong></td><td>'+(typeof x.value==='number'?x.value.toFixed(4):x.value)+'</td><td>'+x.description+'</td><td style="font-size:0.82rem">'+x.games.join(', ')+'</td></tr>';});
        h+='</tbody></table>'; fc.innerHTML=h;
      }
    }
    const dc=document.getElementById('dpi-table');
    if(dc) {
      const t=d.dpiTable;
      if(!t.length) dc.innerHTML='<p style="color:var(--text-muted)">暂无数据</p>';
      else {
        let h='<table><thead><tr><th>DPI</th><th>比值灵敏度</th><th>整数灵敏度</th><th>eDPI</th><th>cm/360</th><th>备注</th></tr></thead><tbody>';
        t.forEach(r=>{h+='<tr class="'+(r.isCurrent?'highlight-row':'')+'"><td>'+r.dpi+'</td><td>'+r.gameSensFloat+'</td><td>'+r.gameSensInt+'</td><td>'+r.edpi+'</td><td>'+r.cm360.toFixed(1)+'</td><td>'+r.note+'</td></tr>';});
        h+='</tbody></table>'; dc.innerHTML=h;
      }
    }
    var gs=d.gameSensitivityTable||[];
    var gc=document.getElementById('game-sensitivity-table');
    if(gc){
      if(!gs.length){gc.innerHTML='<p style="color:var(--text-muted)">暂无数据</p>';}
      else{
        var h='<table><thead><tr><th>游戏</th><th>格式</th><th>推荐值</th><th>设置路径</th></tr></thead><tbody>';
        gs.forEach(function(g){h+='<tr><td><strong>'+g.game+'</strong></td><td>'+g.format+'</td><td style="font-family:var(--font-mono);color:var(--accent);font-weight:600">'+g.value+'</td><td style="font-size:0.8rem;color:var(--text-muted)">'+g.sp+'</td></tr>';});
        h+='</tbody></table>';gc.innerHTML=h;
      }
    }
    const sc=document.getElementById('scope-table');
    if(sc) {
      var adsM=model.adsMultiplier||m.zoomRatio;
      var p=m.perScope;
      if(!p||!p.length){
        var h='<p style="color:var(--text-secondary);font-size:0.85rem;margin-bottom:8px;">开镜灵敏度系数 (ADS倍率)</p>';
        h+='<table><thead><tr><th>参数</th><th>值</th></tr></thead><tbody>';
        h+='<tr><td>PSA优化ADS倍率</td><td style="font-weight:600;color:var(--accent)">'+adsM.toFixed(2)+'</td></tr>';
        h+='</tbody></table>';sc.innerHTML=h;
      }else{
        var h='<p style="color:var(--text-secondary);font-size:0.85rem;margin-bottom:8px;">开镜灵敏度系数</p><table><thead><tr><th>倍镜</th><th>系数</th></tr></thead><tbody>';
        p.forEach(function(s){h+='<tr><td>'+s.scope+'</td><td>'+(s.multiplier*adsM).toFixed(2)+'</td></tr>';});
        h+='</tbody></table>';sc.innerHTML=h;
      }
    }
  }
  renderController(model) {
    const c=document.getElementById('controller-content');
    if(!c) return;
    const d=model.toJSON(), ctr=d.controller;
    if(!model.isControllerEnabled()) {
      c.innerHTML='<div class="empty-state"><div class="empty-icon">🎮</div><p>未启用控制器测试</p></div>';
      return;
    }
    let h='<div class="info-grid" style="margin-bottom:20px"><div class="info-item"><span class="info-label">响应曲线</span><span class="info-value">'+(ctr.responseCurveType||'—')+'</span></div><div class="info-item"><span class="info-label">摇杆灵敏度比值</span><span class="info-value">'+(ctr.stickRatio!=null&&!isNaN(ctr.stickRatio)?ctr.stickRatio.toFixed(2):'—')+'</span></div><div class="info-item"><span class="info-label">摇杆整数灵敏度</span><span class="info-value">'+(ctr.stickInt!=null&&!isNaN(ctr.stickInt)?ctr.stickInt:'—')+'</span></div><div class="info-item"><span class="info-label">有效斜率</span><span class="info-value">'+(ctr.stickSlope!=null&&!isNaN(ctr.stickSlope)?ctr.stickSlope.toFixed(4):'—')+'</span></div><div class="info-item"><span class="info-label">手柄轮询率</span><span class="info-value">'+(this._pollingText(d.hardware,true))+'</span></div></div>';
    h+='<p style="font-size:0.8rem;color:var(--text-muted);margin-top:-8px">💡 轮询率由高频采样+timestamp 变化计数法测得, 浏览器内无法超出渲染帧限制时显示为帧率量级(受刷新率限制, 真实值可能更高)。</p>';
    // ★ 全推校准实测数据 (玩家推满转圈测得; 数值经 _esc 转义兜底)
    if(d.hardware.fullPushOmega!=null){
      h+='<div class="info-grid" style="margin:12px 0"><div class="info-item"><span class="info-label">全推校准转速 ω_fullpush</span><span class="info-value">'+this._esc(d.hardware.fullPushOmega)+' rad/s</span></div>';
      h+='<div class="info-item"><span class="info-label">全推峰值推幅</span><span class="info-value">'+this._esc(d.hardware.fullPushPeak!=null?d.hardware.fullPushPeak.toFixed(2):'—')+'</span></div></div>';
    }
    h+='<div class="card" style="background:var(--bg-primary)"><div class="card-body"><div class="info-grid" style="grid-template-columns:repeat(2,1fr)"><div class="info-item"><span class="info-label">Y轴反转</span><span class="info-value">'+(ctr.invertY?'是':'否')+'</span></div><div class="info-item"><span class="info-label">X轴反转</span><span class="info-value">'+(ctr.invertX?'是':'否')+'</span></div></div></div></div>';
    h+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px;margin-top:16px">';
    h+='<div class="card" style="background:var(--bg-primary);margin:0"><div class="card-header">🕹️ 左摇杆</div><div class="card-body"><div class="info-item"><span class="info-label">内死区</span><span class="info-value">'+(ctr.leftStickInnerDeadzone||'—')+'</span></div><div class="info-item"><span class="info-label">外死区</span><span class="info-value">'+(ctr.leftStickOuterDeadzone||'—')+'</span></div></div></div>';
    h+='<div class="card" style="background:var(--bg-primary);margin:0"><div class="card-header">🕹️ 右摇杆</div><div class="card-body"><div class="info-item"><span class="info-label">内死区</span><span class="info-value">'+(ctr.rightStickInnerDeadzone||'—')+'</span></div><div class="info-item"><span class="info-label">外死区</span><span class="info-value">'+(ctr.rightStickOuterDeadzone||'—')+'</span></div></div></div>';
    h+='<div class="card" style="background:var(--bg-primary);margin:0"><div class="card-header">🔫 扳机</div><div class="card-body"><div class="info-item"><span class="info-label">左扳机死区</span><span class="info-value">'+(ctr.leftTriggerDeadzone||'—')+'</span></div><div class="info-item"><span class="info-label">右扳机死区</span><span class="info-value">'+(ctr.rightTriggerDeadzone||'—')+'</span></div></div></div>';
    h+='</div>';
    c.innerHTML=h;
  }
  _hideTab(id){var t=document.querySelector('.tab[data-tab='+id+']');if(t)t.style.display='none';}
  _showTab(id){var t=document.querySelector('.tab[data-tab='+id+']');if(t)t.style.display='';}
  renderApex(model) {
    var ac=document.getElementById('apex-content');
    if(!ac) return;
    var d=model.toJSON(), ctr=d.controller, apx=model.apex;
    var s=d.scores;
    // 线性43标准
    var std={lookSens:4,adsSens:3,curve:'线性 (Response Curve 0)'};
    // 测试者当前参数
    var cur={lookSens:(model.currentSens!=null?model.currentSens:(ctr.apexLookSensitivity||'—')),adsSens:(ctr.apexAdsMultiplier!=null?ctr.apexAdsMultiplier:(model.adsMultiplier!=null?model.adsMultiplier:'—')),curve:ctr.responseCurveType||'—'};
    // 综合适配判断
    var fit=apx&&apx.linear43Fit;
    var isFit=fit&&fit.isFit;
    var score=fit&&fit.score;
    var reason=fit&&fit.reason;
    var h='';
    // 线性43标准对照卡
    h+='<div class="card" style="background:var(--bg-primary);margin-bottom:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">🎯 线性43 标准对照</h4>';
    h+='<div class="info-grid" style="grid-template-columns:repeat(3,1fr)"><div class="info-item"><span class="info-label">标准视线灵敏度</span><span class="info-value">'+std.lookSens+'</span></div>';
    h+='<div class="info-item"><span class="info-label">标准ADS灵敏度</span><span class="info-value">'+std.adsSens+'</span></div>';
    h+='<div class="info-item"><span class="info-label">标准响应曲线</span><span class="info-value">'+std.curve+'</span></div></div></div></div>';
    // 测试者参数 + 适配结果
    h+='<div class="card" style="background:var(--bg-primary);margin-bottom:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">📊 你的参数</h4>';
    h+='<div class="info-grid" style="grid-template-columns:repeat(3,1fr)"><div class="info-item"><span class="info-label">当前视线灵敏度</span><span class="info-value">'+cur.lookSens+'</span></div>';
    h+='<div class="info-item"><span class="info-label">当前ADS灵敏度</span><span class="info-value">'+cur.adsSens+'</span></div>';
    h+='<div class="info-item"><span class="info-label">当前响应曲线</span><span class="info-value">'+cur.curve+'</span></div></div>';
    // 适配评分
    if(score!==null){
      var pct=Math.round(score*100);
      var color=pct>=70?'var(--success)':(pct>=40?'#d29922':'var(--danger)');
      h+='<div style="margin-top:16px;padding:12px;background:rgba(0,0,0,0.2);border-radius:8px"><div style="display:flex;justify-content:space-between;align-items:center"><span style="font-weight:600">线性43 适配度</span><span style="font-size:1.4rem;font-weight:700;color:'+color+'">'+pct+'%</span></div>';
      h+='<div style="margin-top:8px;height:8px;background:rgba(255,255,255,0.1);border-radius:4px;overflow:hidden"><div style="height:100%;width:'+pct+'%;background:'+color+';border-radius:4px;transition:width 0.5s"></div></div></div>';
      // 结论
      if(isFit!==null){
        var icon=isFit?'✅':'⚠️';
        var label=isFit?'适合线性43':'建议使用ACL';
        var bg=isFit?'rgba(63,185,80,0.15)':'rgba(210,153,34,0.15)';
        var bd=isFit?'1px solid rgba(63,185,80,0.3)':'1px solid rgba(210,153,34,0.3)';
        h+='<div style="margin-top:12px;padding:12px;background:'+bg+';border:'+bd+';border-radius:8px;text-align:center;font-size:1.1rem;font-weight:600">'+icon+' '+label+'</div>';
        if(reason) h+='<p style="margin-top:8px;font-size:0.85rem;color:var(--text-muted)">'+reason+'</p>';
      }
    }
    h+='</div></div>';
    // ★ 推荐灵敏度参数 (严格数学推导)
    var rec=apx&&apx.recommended;
    if(rec){
      h+='<div class="card" style="background:var(--bg-primary);margin-bottom:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">📐 推荐灵敏度参数 (严格推导)</h4>';
      h+='<div class="info-grid" style="grid-template-columns:repeat(2,1fr)">';
      h+='<div class="info-item"><span class="info-label">推荐线性 Look Sensitivity</span><span class="info-value">'+(rec.linearLook!=null?rec.linearLook:'—')+'</span></div>';
      h+='<div class="info-item"><span class="info-label">推荐 ACL Yaw Speed</span><span class="info-value">'+(rec.aclYawSpeed!=null?rec.aclYawSpeed:'—')+'</span></div>';
      h+='<div class="info-item"><span class="info-label">推荐 ACL Pitch Speed</span><span class="info-value">'+(rec.aclPitchSpeed!=null?rec.aclPitchSpeed:'—')+'</span></div>';
      h+='<div class="info-item"><span class="info-label">所需转速 ω_req</span><span class="info-value">'+(rec.yawRadPerSec!=null?rec.yawRadPerSec+' rad/s':'—')+'</span></div>';
      if(rec.capacity!=null) h+='<div class="info-item"><span class="info-label">玩家输出/需求 (capacity)</span><span class="info-value">'+Math.round(rec.capacity*100)+'%</span></div>';
      if(apx.fov) h+='<div class="info-item"><span class="info-label">你的 Apex FOV</span><span class="info-value">'+apx.fov+'° (物理转速不变)</span></div>';
      h+='</div></div></div>';
    }
    // ★ FOV 等效手感表 (物理转速不变, 各 FOV 保持与 90 相同屏幕速度的转速换算)
    var fovT=apx&&apx.fovTable;
    if(fovT&&fovT.length){
      h+='<div class="card" style="background:var(--bg-primary);margin-bottom:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">🔭 FOV 等效手感换算 (70~110)</h4>';
      h+='<p style="font-size:0.8rem;color:var(--text-muted);margin-bottom:8px">推荐转速是物理角速度, 与 FOV 无关; 但屏幕手感速度 ∝ tan(FOV/2)。下表为保持与 FOV 90 相同屏幕速度所需的 yawSpeed 等效调整。</p>';
      h+='<div class="table-wrap"><table><thead><tr><th>FOV</th><th>屏幕速度比</th><th>等效转速系数</th><th>说明</th></tr></thead><tbody>';
      fovT.forEach(function(fr){
        var hl=fr.fov===apx.fov?' style="font-weight:700;color:var(--accent)"':'';
        h+='<tr'+hl+'><td>'+fr.fov+'°</td><td>×'+fr.scale+'</td><td>×'+fr.feelScale+'</td><td style="font-size:0.8rem;color:var(--text-muted)">'+(fr.fov===90?'基准':'')+'</td></tr>';
      });
      h+='</tbody></table></div></div></div>';
    }
    // ★ PSA 收敛状态卡 (多轮迭代, localStorage 持久化)
    var conv=apx&&apx.convergence;
    if(conv){
      h+='<div class="card" style="background:var(--bg-primary);margin-bottom:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">🔄 PSA 收敛状态</h4>';
      var cIcon=conv.converged?'✅':(conv.reachedLimit?'⛔':'⏳');
      var cLabel=conv.converged?'已收敛':(conv.reachedLimit?'已达上限 (第 '+conv.iteration+'/'+conv.maxIterations+' 轮)':'收敛中 (第 '+conv.iteration+'/'+conv.maxIterations+' 轮)');
      var cColor=conv.converged?'var(--success)':'#d29922';
      h+='<div class="info-grid" style="grid-template-columns:repeat(2,1fr)">';
      h+='<div class="info-item"><span class="info-label">状态</span><span class="info-value" style="color:'+cColor+'">'+cIcon+' '+cLabel+'</span></div>';
      h+='<div class="info-item"><span class="info-label">当前推荐 ACL Yaw</span><span class="info-value">'+conv.yawCurrent+'</span></div>';
      h+='<div class="info-item"><span class="info-label">下一轮建议 ACL Yaw</span><span class="info-value">'+(conv.converged?'保持 '+conv.yawNext:'→ '+conv.yawNext)+'</span></div>';
      if(conv.history&&conv.history.length>1){
        var histTxt=conv.history.map(function(x){return x.yaw;}).join(' → ');
        h+='<div class="info-item" style="grid-column:1/-1"><span class="info-label">历史推荐迭代</span><span class="info-value">'+histTxt+'</span></div>';
      }
      h+='</div>';
      h+=conv.converged
        ?'<p style="margin-top:10px;font-size:0.85rem;color:var(--text-muted)">✅ 已收敛: 请在 Apex 中设置推荐参数并再测一轮确认分数稳定。</p>'
        :(conv.reachedLimit
          ?'<p style="margin-top:10px;font-size:0.85rem;color:var(--text-muted)">⛔ 已达 '+conv.maxIterations+' 轮上限, 采用当前推荐值('+conv.yawCurrent+')。若仍觉不准, 可清除 localStorage(aimtext_psa_v1) 后重新测试。</p>'
          :'<p style="margin-top:10px;font-size:0.85rem;color:var(--text-muted)">⏳ 尚未收敛: 请在 Apex 中按「下一轮建议 ACL Yaw」设置后重新测试, 系统将自动更新收敛状态(最多 '+conv.maxIterations+' 轮)。</p>');
      h+='</div></div>';
    }
    // 如果适配度低，显示ACL参数
    if(apx&&apx.aclParams){
      var acl=apx&&apx.aclParams;
      var aclCard=document.getElementById('apex-acl-card');
      var aclContent=document.getElementById('apex-acl-content');
      if(aclCard) aclCard.style.display='';
      if(aclContent&&acl){
        var ah='<h4 style="margin:0 0 12px 0">🎯 Hipfire (腰射)</h4><div class="info-grid" style="grid-template-columns:repeat(2,1fr)">';
        ah+='<div class="info-item"><span class="info-label">左右移动速度 (0-250)</span><span class="info-value">'+(acl.yawSpeed||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">上下移动速度 (0-250)</span><span class="info-value">'+(acl.pitchSpeed||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">转向额外左右移动 (0-250)</span><span class="info-value">'+(acl.yawExtra||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">转向额外上下移动 (0-250)</span><span class="info-value">'+(acl.pitchExtra||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">转向启动时间 (百分比)</span><span class="info-value">'+(acl.rampUpTime||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">转向启动延迟 (百分比)</span><span class="info-value">'+(acl.rampUpDelay||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">死角 (百分比)</span><span class="info-value">'+(acl.rightDeadzone||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">外部阈值 (百分比)</span><span class="info-value">'+(acl.outerThreshold||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">响应曲线 (1-30，越大越锁但是也越慢)</span><span class="info-value">'+(acl.responseCurve||'—')+'</span></div></div>';
        ah+='<h4 style="margin:16px 0 12px 0">🔭 ADS (开镜)</h4><div class="info-grid" style="grid-template-columns:repeat(2,1fr)">';
        ah+='<div class="info-item"><span class="info-label">ADS左右移动速度 (0-250)</span><span class="info-value">'+(acl.adsYawSpeed||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">ADS上下移动速度 (0-250)</span><span class="info-value">'+(acl.adsPitchSpeed||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">ADS转向额外左右 (0-250)</span><span class="info-value">'+(acl.adsYawExtra||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">ADS转向额外上下 (0-250)</span><span class="info-value">'+(acl.adsPitchExtra||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">ADS转向启动时间 (百分比)</span><span class="info-value">'+(acl.adsRampUpTime||'—')+'</span></div>';
        ah+='<div class="info-item"><span class="info-label">ADS转向启动延迟 (百分比)</span><span class="info-value">'+(acl.adsRampUpDelay||'—')+'</span></div></div>';
        // ★ 倍镜独立推荐 (Per-Optic): 1x~10x 各倍镜独立 yaw/pitch
        if(acl.perOptics&&acl.perOptics.length){
          ah+='<h4 style="margin:16px 0 12px 0">🎯 倍镜独立推荐 (Per-Optic, 1x~10x)</h4><div class="table-wrap"><table><thead><tr><th>倍镜</th><th>左右移动速度</th><th>上下移动速度</th></tr></thead><tbody>';
          acl.perOptics.forEach(function(o){
            ah+='<tr><td>'+this._esc(o.scope)+'</td><td>'+this._esc(o.yawSpeed)+'</td><td>'+this._esc(o.pitchSpeed)+'</td></tr>';
          }, this); // ★ forEach 第二参数传 this, 保证 _esc 绑定(普通函数回调下 this 会丢失)
          ah+='</tbody></table></div>';
        }
        ah+='<div style="margin-top:16px;padding:12px;background:rgba(210,153,34,0.1);border:1px solid rgba(210,153,34,0.3);border-radius:8px"><p style="margin:0;font-size:0.9rem">💡 <strong>提示：</strong>Hipfire(腰射)与 ADS(开镜)为独立推导参数(开镜 = 腰射 × 0.85), 倍镜独立推荐按倍率递减。请在Apex设置 → 控制器 → 高级视角控制(ACL)中按以上数值设置，之后可再次测试验证。</p></div>';
        aclContent.innerHTML=ah;
      }else if(aclContent){
        aclContent.innerHTML='<p style="color:var(--text-muted)">ACL参数加载中...</p>';
      }
    }else{
      var aclCard2=document.getElementById('apex-acl-card');
      if(aclCard2) aclCard2.style.display='none';
    }
    // ★ 推导过程展示 (公式 + 代入值 + 结果, 可验证)
    var der=apx&&apx.derivation;
    if(der&&der.steps&&der.steps.length){
      h+='<div class="card" style="background:var(--bg-primary);margin-top:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">🧮 推导过程 (公式 + 代入值 + 结果)</h4>';
      h+='<div class="table-wrap"><table><thead><tr><th>步骤</th><th>公式</th><th>代入值</th><th>结果</th></tr></thead><tbody>';
      der.steps.forEach(function(st2,i){
        h+='<tr><td>'+(i+1)+'. '+st2.label+'</td><td style="font-family:var(--font-mono);font-size:0.8rem">'+st2.formula+'</td><td style="font-size:0.8rem;color:var(--text-muted)">'+st2.values+'</td><td style="font-family:var(--font-mono);font-weight:600">'+st2.result+'</td></tr>';
      });
      h+='</tbody></table></div>';
      if(der.verdict) h+='<p style="margin-top:10px;font-size:0.85rem;color:var(--text-muted)">💬 '+der.verdict+'</p>';
      h+='</div></div>';
    }
    // ★ 多批次穷举优化 (BatchOptimizer): 批次统计 + 当前最优 + 下一批建议 + 可信度
    //   数据只来自真实测试批次; 没有记录时不显示, 绝不填充演示数据
    var opt=apx&&apx.optimizer;
    if(opt){
      var fmtP=function(p){
        if(!p)return '—';
        return ['yawSpeed','pitchSpeed','yawExtra','deadzone','responseCurve','rampUpTime']
          .map(function(k){return k+'='+(p[k]==null?'—':p[k]);}).join(' ');
      };
      h+='<div class="card" style="background:var(--bg-primary);margin-top:16px"><div class="card-body"><h4 style="margin:0 0 12px 0">🧪 多批次穷举优化</h4>';
      if(opt.error){
        h+='<p style="color:var(--danger);font-size:0.85rem">批次记录失败: '+this._esc(opt.error)+'</p>';
      }else{
        var sm=opt.summary||{},sr=opt.search||{};
        h+='<div class="info-grid" style="grid-template-columns:repeat(4,1fr)">';
        h+='<div class="info-item"><span class="info-label">已记录批次</span><span class="info-value">'+(sm.totalBatches||0)+'</span></div>';
        h+='<div class="info-item"><span class="info-label">平均综合分</span><span class="info-value">'+(sm.meanScore==null?'—':(sm.meanScore*100).toFixed(1)+'%')+'</span></div>';
        h+='<div class="info-item"><span class="info-label">搜索可信度</span><span class="info-value">'+(sr.confidence||'—')+'</span></div>';
        h+='<div class="info-item"><span class="info-label">枚举组合数</span><span class="info-value">'+(sr.evaluated||0)+'</span></div></div>';
        if(sr.best){
          h+='<p style="margin-top:10px;font-size:0.85rem">当前最优参数: <b>'+this._esc(fmtP(sr.best.params))+'</b>'+
             (sr.best.predicted!=null?'（预测综合分 '+(sr.best.predicted*100).toFixed(1)+'%'+(sr.margin!=null?'，领先次优 '+(sr.margin*100).toFixed(1)+' 个百分点':'')+'）':'')+'</p>';
        }
        if(opt.next){
          h+='<p style="margin-top:6px;font-size:0.85rem;color:var(--text-muted)">下一批建议 ['+this._esc(opt.next.action)+']'+
             (opt.next.params?'：'+this._esc(fmtP(opt.next.params)):'')+' —— '+this._esc(opt.next.reason||'')+'</p>';
        }
        // ★ 复测统计: 每个参数组合跑了 n 遍、均值 ± 95% 置信区间, 用于判断"分数差是不是噪声"
        var cfg=(sm.configTable||[]).slice().sort(function(a,b){return (b.mean||0)-(a.mean||0);}).slice(0,6);
        if(cfg.length){
          h+='<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>参数组合</th><th>重复</th><th>均值</th><th>95% 区间</th></tr></thead><tbody>';
          cfg.forEach(function(c2){
            h+='<tr><td style="font-family:var(--font-mono);font-size:0.78rem">'+this._esc(fmtP(c2.params))+'</td>'+
               '<td>'+this._esc(c2.n)+'</td><td>'+(c2.mean==null?'—':(c2.mean*100).toFixed(1)+'%')+'</td>'+
               '<td>'+(c2.ci95==null?'—':'±'+(c2.ci95*100).toFixed(1)+'%')+'</td></tr>';
          },this);
          h+='</tbody></table></div>';
        }
        if(sr.seDiff!=null){
          h+='<p style="margin-top:6px;font-size:0.8rem;color:var(--text-muted)">显著性门槛: 领先 ≥ '+
             (Math.max(0.02,1.96*sr.seDiff)*100).toFixed(1)+' 个百分点才算真的更好（复测标准误 '+(sr.seDiff*100).toFixed(1)+'%）</p>';
        }
        if(sr.confidenceReason){
          h+='<p style="margin-top:6px;font-size:0.8rem;color:var(--text-muted)">可信度依据: '+this._esc(sr.confidenceReason)+'</p>';
        }
        h+='<p style="margin-top:6px;font-size:0.78rem;color:var(--text-muted)">💡 最优参数由已记录的批次做可加响应面拟合 + 离散网格全枚举得出；批次越少、参数变化越单一，可信度越低。</p>';
      }
      h+='</div></div>';
    }
    ac.innerHTML=h;
  }
  renderScores(model) {
    const s=model.scores;
    this._set('sc-flick',s.flickAccuracy!==null?(s.flickAccuracy*100).toFixed(1)+'%':'—');
    this._set('sc-tracking',s.trackingDeviation!==null?s.trackingDeviation.toFixed(3):'—');
    this._set('sc-reaction',s.reactionTimeMs!==null?s.reactionTimeMs+' ms':'—');
    this._set('sc-ads-track',s.adsTrackingScore!==null?(s.adsTrackingScore*100).toFixed(1)+'%':'—');
  }
  renderExportPreview(model) {
    const el=document.getElementById('export-preview-code');
    if(el) el.textContent=this.app.exporter.getPreviewText();
  }
  renderCharts(model) {
    this._renderCurveChart(model); this._renderHitmap(model);
  }
  _renderCurveChart(model) {
    const c=document.getElementById('curve-chart');
    if(!c) return;
    // ★ 真实链路写的是 controller.stickCurve([{input,output}]), demo 写的是 responseCurveData;
    //   两者都映射成 Chart.js 需要的 {x,y}, 此前键名不匹配导致曲线图恒为空
    const raw=(model.controller.stickCurve&&model.controller.stickCurve.length)?model.controller.stickCurve:model.controller.responseCurveData;
    if(!raw||!raw.length) return;
    const data=raw.map(function(p){ return (p&&p.x!=null)?{x:Number(p.x),y:Number(p.y)}:{x:Number(p.input),y:Number(p.output)}; })
                  .filter(function(p){ return isFinite(p.x)&&isFinite(p.y); });
    if(!data.length) return;
    if(this.charts.curve) this.charts.curve.destroy();
    this.charts.curve=new Chart(c.getContext('2d'),{
      type:'scatter',
      data:{datasets:[
        {label:'你的响应曲线',data:data,showLine:true,borderColor:'#58a6ff',backgroundColor:'#58a6ff',pointRadius:4,tension:0.3},
        {label:'线性（参考）',data:[{x:0,y:0},{x:0.25,y:0.25},{x:0.5,y:0.5},{x:0.75,y:0.75},{x:1,y:1}],showLine:true,borderColor:'#8b949e',backgroundColor:'#8b949e',borderDash:[5,5],pointRadius:0}
      ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#8b949e'}}},scales:{x:{title:{display:true,text:'摇杆输入',color:'#8b949e'},min:0,max:1,grid:{color:'#30363d'},ticks:{color:'#8b949e'}},y:{title:{display:true,text:'游戏输出',color:'#8b949e'},min:0,max:1,grid:{color:'#30363d'},ticks:{color:'#8b949e'}}}}
    });
  }
  _renderHitmap(model) {
    const c=document.getElementById('hitmap-canvas');
    if(!c) return;
    const hits=model.scores.hitMap;
    if(!hits||!hits.length) return;
    if(this.charts.hitmap) this.charts.hitmap.destroy();
    const hd=hits.filter(h=>h.hit).map(h=>({x:h.x,y:h.y}));
    const md=hits.filter(h=>!h.hit).map(h=>({x:h.x,y:h.y}));
    this.charts.hitmap=new Chart(c.getContext('2d'),{
      type:'scatter',
      data:{datasets:[
        {label:'命中',data:hd,backgroundColor:'#3fb950',pointRadius:3},
        {label:'未命中',data:md,backgroundColor:'#f85149',pointRadius:3}
      ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#8b949e'}},title:{display:true,text:'🎯 命中分布图',color:'#8b949e'}},scales:{x:{min:-1,max:1,grid:{color:'#30363d'},ticks:{color:'#8b949e'}},y:{min:-1,max:1,grid:{color:'#30363d'},ticks:{color:'#8b949e'}}}}
    });
  }
  // ★ HTML 转义兜底(防未来外部字段进入 innerHTML 时的存储型 XSS; 当前数据源全内部生成)
  _esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  _set(id,text) { const el=document.getElementById(id); if(el) el.textContent=text; }
}
window.ReportView = ReportView;
