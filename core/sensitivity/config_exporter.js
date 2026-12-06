class ConfigExporter {
  constructor() { this.model = null; }
  // ★ HTML 转义兜底(与 report_view._esc 一致, 防外部字段进入导出 HTML)
  esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  setModel(m) { this.model = m; }
  toJSON(pretty=true) { return this.model ? JSON.stringify(this.model.toJSON(), null, pretty?2:0) : '{}'; }
  async copyJSON() {
    try { await navigator.clipboard.writeText(this.toJSON()); return true; }
    catch(e) {
      try { const t=document.createElement('textarea'); t.value=this.toJSON(); document.body.appendChild(t); t.select(); document.execCommand('copy'); document.body.removeChild(t); return true; }
      catch(e2) { return false; }
    }
  }
  toHTML() {
    if(!this.model) return '<html><body><p>无数据</p></body></html>';
    const d=this.model.toJSON(), m=d.mouse, h=d.hardware, sc=d.scores, ctr=d.controller;
    const msr=d.sensitivityFormats.map(f=>`<tr><td>${f.format}</td><td>${typeof f.value==='number'?f.value.toFixed(4):f.value}</td><td>${f.description}</td><td>${f.games.join(', ')}</td></tr>`).join('');
    const dpiR=d.dpiTable.map(r=>`<tr${r.isCurrent?' class="hl"':''}><td>${r.dpi}</td><td>${r.gameSensFloat}</td><td>${r.gameSensInt}</td><td>${r.edpi}</td><td>${r.cm360.toFixed(1)}</td><td>${r.note}</td></tr>`).join('');
    const sR=(m.perScope||[]).map(s=>`<tr><td>${s.scope}</td><td>${s.multiplier}</td></tr>`).join('');
    const ctrR=d.userInput.controllerType!=='none'?`<h3>🎮 手柄参数</h3><table><tr><th>参数</th><th>值</th></tr>${h.gamepadPollingRate?`<tr><td>手柄轮询率 (测得下限)</td><td>${h.gamepadPollingRate} Hz</td></tr>`:''}${h.fullPushOmega!=null?`<tr><td>全推校准转速</td><td>${this.esc(h.fullPushOmega)} rad/s</td></tr>`:''}${h.fullPushPeak!=null?`<tr><td>全推峰值推幅</td><td>${this.esc(h.fullPushPeak)}</td></tr>`:''}${ctr.responseCurveType?`<tr><td>响应曲线</td><td>${ctr.responseCurveType}</td></tr>`:''}${ctr.invertY!==null?`<tr><td>Y轴反转</td><td>${ctr.invertY?'是':'否'}</td></tr>`:''}${ctr.invertX!==null?`<tr><td>X轴反转</td><td>${ctr.invertX?'是':'否'}</td></tr>`:''}${ctr.leftStickInnerDeadzone!==null?`<tr><td>左摇杆内死区</td><td>${ctr.leftStickInnerDeadzone}</td></tr>`:''}${ctr.rightStickInnerDeadzone!==null?`<tr><td>右摇杆内死区</td><td>${ctr.rightStickInnerDeadzone}</td></tr>`:''}</table>`:'';
    const recR=(d.apex&&d.apex.recommended)?`<h3>📐 推荐灵敏度参数 (严格推导)</h3><table><tr><th>参数</th><th>值</th></tr><tr><td>推荐线性 Look Sensitivity</td><td>${d.apex.recommended.linearLook}</td></tr><tr><td>推荐 ACL Yaw Speed</td><td>${d.apex.recommended.aclYawSpeed}</td></tr><tr><td>推荐 ACL Pitch Speed</td><td>${d.apex.recommended.aclPitchSpeed}</td></tr><tr><td>所需转速 ω_req</td><td>${d.apex.recommended.yawRadPerSec} rad/s</td></tr></table>`:'';
    const convR=(d.apex&&d.apex.convergence)?`<h3>🔄 PSA 收敛</h3><table><tr><th>项</th><th>值</th></tr><tr><td>轮次</td><td>${d.apex.convergence.iteration}/${d.apex.convergence.maxIterations}</td></tr><tr><td>状态</td><td>${d.apex.convergence.converged?'已收敛':(d.apex.convergence.reachedLimit?'已达上限':'收敛中')}</td></tr><tr><td>当前推荐 ACL Yaw</td><td>${d.apex.convergence.yawCurrent}</td></tr><tr><td>下一轮建议 ACL Yaw</td><td>${d.apex.convergence.yawNext}</td></tr></table>`:'';
    const derR=(d.apex&&d.apex.derivation&&d.apex.derivation.steps)?`<h3>🧮 推导过程</h3><table><tr><th>步骤</th><th>公式</th><th>代入值</th><th>结果</th></tr>${d.apex.derivation.steps.map(function(s,i){return `<tr><td>${i+1}. ${s.label}</td><td>${s.formula}</td><td>${s.values}</td><td>${s.result}</td></tr>`;}).join('')}</table>`:'';
    // ★ 多批次记录(与 JSON 导出同一份数据), 便于跨批次对照与复盘
    const batchR=(d.batches&&d.batches.length)?`<h3>🧪 多批次记录 (最近 10 批)</h3><table><tr><th>批次</th><th>Yaw</th><th>Pitch</th><th>死区</th><th>曲线</th><th>综合分</th></tr>${d.batches.slice(-10).map(function(b){var p=b.params||{};return `<tr><td>${this.esc(b.batchId)}</td><td>${this.esc(p.yawSpeed)}</td><td>${this.esc(p.pitchSpeed)}</td><td>${this.esc(p.deadzone)}</td><td>${this.esc(p.responseCurve)}</td><td>${b.score!=null?(b.score*100).toFixed(1)+'%':'—'}</td></tr>`;},this).join('')}</table>`:'';
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>PSA 灵敏度测试报告</title><style>body{font-family:-apple-system,sans-serif;max-width:900px;margin:40px auto;padding:20px;color:#222}h1{font-size:1.8rem;border-bottom:2px solid #333;padding-bottom:10px}h2{font-size:1.3rem;margin-top:30px}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{padding:8px 12px;text-align:left;border-bottom:1px solid #ddd}th{background:#f5f5f5}.hl{background:#e8f4ff;font-weight:600}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:16px 0}.mi{background:#f9f9f9;padding:12px;border-radius:6px}.lbl{font-size:0.8rem;color:#666}.val{font-size:1.2rem;font-weight:700}@media print{body{margin:0;padding:15px}}</style></head><body><h1>🎯 灵敏度测试报告</h1><p>测试日期: ${d.meta.testDate?new Date(d.meta.testDate).toLocaleString('zh-CN'):'—'}</p><div class="meta"><div class="mi"><div class="lbl">DPI</div><div class="val">${d.userInput.dpi}</div></div><div class="mi"><div class="lbl">轮询率</div><div class="val">${h.mousePollingRate||'—'} Hz</div></div><div class="mi"><div class="lbl">cm/360°</div><div class="val">${m.cmPer360?m.cmPer360.toFixed(1):'—'} cm</div></div><div class="mi"><div class="lbl">eDPI</div><div class="val">${m.edpi||'—'}</div></div></div><h2>🖱️ 鼠标灵敏度</h2><h3>灵敏度格式对照</h3><table><tr><th>格式</th><th>值</th><th>说明</th><th>适用游戏</th></tr>${msr}</table><h3>DPI 等效换算</h3><table><tr><th>DPI</th><th>比值</th><th>整数</th><th>eDPI</th><th>cm/360°</th><th>备注</th></tr>${dpiR}</table>${sR?`<h3>开镜灵敏度</h3><table><tr><th>倍镜</th><th>系数</th></tr>${sR}</table>`:''}${ctrR}${recR}${convR}${derR}${batchR}<h2>📈 测试成绩</h2><table><tr><th>项目</th><th>成绩</th></tr><tr><td>拉枪准确率</td><td>${sc.flickAccuracy!==null?(sc.flickAccuracy*100).toFixed(0)+'%':'—'}</td></tr><tr><td>跟枪得分</td><td>${sc.trackingScore!==null?(sc.trackingScore*100).toFixed(0)+'%':'—'}</td></tr><tr><td>平均反应时间</td><td>${sc.reactionTimeMs!==null?sc.reactionTimeMs+' ms':'—'}</td></tr></table><p style="margin-top:40px;color:#999;font-size:0.85rem;text-align:center;">由 Aim Text 生成</p></body></html>`;
  }
  downloadHTML() {
    const b=new Blob([this.toHTML()],{type:'text/html;charset=utf-8'});
    const u=URL.createObjectURL(b), a=document.createElement('a');
    a.href=u; a.download=`aim-text-report-${Date.now()}.html`; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(u);
  }
  print() { window.print(); }
  getPreviewText() {
    if(!this.model) return '暂无数据';
    // ★ 与「复制 JSON」完全同源: 预览就是真实导出结构的截断, 不再另造一套 schema
    const full=JSON.stringify(this.model.toJSON(),null,2);
    return full.length>6000?(full.slice(0,6000)+'\n…\n(完整内容请用「复制 JSON」)'):full;
  }
}
window.ConfigExporter = ConfigExporter;
