class MainPanel {
  constructor(app) { this.app = app; this._device = 'mouse'; this._bindDeviceToggle(); this._bindSetupPage(); this._bindReportNav(); this._startSetupNav(); }
  /**
   * ★ 设备切换: 鼠标模式只显示鼠标参数(DPI), 手柄模式只显示手柄参数(手柄类型/操作/当前灵敏度/轮询率)。
   * 两种模式共用的 FOV / 重复次数 / 随机种子始终可见。
   */
  _bindDeviceToggle() {
    var tabs = document.querySelectorAll('.device-tab');
    for (var i = 0; i < tabs.length; i++) {
      (function (tab, self) {
        tab.addEventListener('click', function () { self._setDevice(tab.getAttribute('data-device')); });
      })(tabs[i], this);
    }
    this._setDevice('mouse');
  }
  _setDevice(dev) {
    this._device = (dev === 'controller') ? 'controller' : 'mouse';
    var tabs = document.querySelectorAll('.device-tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-device') === this._device;
      if (tabs[i].classList) tabs[i].classList.toggle('active', on);
    }
    var panels = document.querySelectorAll('[data-device-panel]');
    for (var j = 0; j < panels.length; j++) {
      var show = panels[j].getAttribute('data-device-panel') === this._device;
      if ('hidden' in panels[j]) panels[j].hidden = !show;
      if (panels[j].style) panels[j].style.display = show ? '' : 'none';
    }
    var btn = document.getElementById('btn-start-test');
    if (btn) btn.textContent = this._device === 'controller' ? '🎮 开始手柄灵敏度测试 (A)' : '🎯 开始鼠标灵敏度测试 (A)';
    var hint = document.getElementById('device-hint-text');
    if (hint) hint.textContent = this._device === 'controller'
      ? '🎮 当前：手柄模式 · 点「鼠标测试」可切回鼠标参数'
      : '🖱️ 当前：鼠标模式 · 点「手柄测试」可切换到手柄参数';
    return this._device;
  }
  static showPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const page = document.getElementById(pageId);
    if (page) page.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  _bindSetupPage() {
    const btn = document.getElementById('btn-start-test');
    if (!btn) return;
    btn.addEventListener('click', () => {
      try {
      // ★ file:// 双击打开且没联网时, Three.js 会加载失败: 提前给可读提示, 而不是点开始后白屏
      if (typeof THREE === 'undefined') {
        this.showToast('⚠️ 3D 库(Three.js)未加载：请联网后刷新页面再试', 'error', 6000);
        return;
      }
      const dpi = this._getDpi(), ctrl = this._getControllerType();
      if (!dpi || dpi < 100 || dpi > 25600) {
        this.showToast('⚠️ 请输入有效的 DPI 值（100~25600）', 'error');
        return;
      }
      const app = this.app;
      app.model.setDpi(dpi);
      app.model.setControllerType(ctrl);
      app.model.setFov(this._getFov());
      window.__GAMEPAD_INVERT_X__=document.getElementById('invert-x')?document.getElementById('invert-x').checked:false;window.__GAMEPAD_INVERT_Y__=document.getElementById('invert-y')?document.getElementById('invert-y').checked:false;var hm=document.querySelector('input[name="hand-mode"]:checked');window.__GAMEPAD_LEFT_HANDED__=hm&&hm.value==='left';
      var cs=document.getElementById('current-sens');
      var csV=cs?(parseInt(cs.value,10)||4):4;
      window.__GAMEPAD_CURRENT_SENS__=Math.max(1,Math.min(10,csV));
      // ★ 手柄真实轮询率(可选): 玩家已知时填写, 覆盖浏览器测得下限值(浏览器受帧率限制无法精确测量)
      var pr=document.getElementById('polling-rate-input');
      var prV=pr?parseInt(pr.value,10):0;
      var prOk=isFinite(prV)&&prV>=1&&prV<=1000;
      window.__GAMEPAD_POLLING_RATE__=prOk?prV:0;
      if(pr&&pr.value&&!prOk)this.showToast('⚠️ 轮询率需在 1~1000 Hz 之间', 'error');
      // ★ 鼠标手填轮询率(8K 鼠标在浏览器里测不准, 以手填为准)
      var mp=document.getElementById('mouse-polling-input');
      var mpV=mp?parseInt(mp.value,10):0;
      var mpOk=isFinite(mpV)&&mpV>=1&&mpV<=8000;
      window.__MOUSE_POLLING_RATE__=mpOk?mpV:0;
      if(mp&&mp.value&&!mpOk)this.showToast('⚠️ 鼠标轮询率需在 1~8000 Hz 之间', 'error');
      // ★ 每阶段轮数 = 10 × 该值(不是重跑整个流程), 1~5
      var rp=document.getElementById('repeat-input');
      var rpV=rp?(parseInt(rp.value,10)||1):1;
      window.__REPEAT_COUNT__=Math.max(1,Math.min(5,rpV));
      // ★ 场景随机种子(可选): 填了同一个种子, 每遍/每次的目标序列一致, 便于复现
      var sd=document.getElementById('scene-seed-input');
      var sdV=sd&&sd.value!==''?parseInt(sd.value,10):NaN;
      window.__SCENE_SEED__=isFinite(sdV)?(sdV>>>0):null;
      // ★ 先销毁旧实例(其导航 RAF 与场景监听不会随覆盖自动回收)
      if(app.testControls&&typeof app.testControls.destroy==='function'){try{app.testControls.destroy();}catch(e2){console.warn('[MainPanel] 旧 TestControls 销毁失败',e2);}}
      app.testControls = new TestControls(app);
      app.testControls.init('test-controls-container');
      MainPanel.showPage('page-test');
      } catch(e) { console.error('[MainPanel] btn error:', e); }    });
  }
  _getDpi() { const i = document.getElementById('dpi-input'); return i ? parseInt(i.value) : 400; }
  _getFov() { const i = document.getElementById('fov-input'); return i ? parseInt(i.value) : 90; }
  _getControllerType() {
    // 鼠标模式一律 none(即使手柄参数面板里选过类型, 也不影响鼠标流程)
    if (this._device === 'mouse') return 'none';
    const s = document.querySelector('input[name="controller-type"]:checked');
    return s ? s.value : 'xbox';
  }
  _bindReportNav() {
    const btn = document.getElementById('btn-back-setup');
    if (btn) btn.addEventListener('click', () => MainPanel.showPage('page-setup'));
  }
  showToast(msg, type = 'info', dur = 3000) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.className = 'toast ' + type; t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), dur);
  }  _startSetupNav() {
    var s = this;
    this._navFocusIndex = -1;
    this._navCooldown = 0;
    this._navRAF = null;
    this._navItems = function() {
      var items = [];
      var r1=document.querySelectorAll('input[name="controller-type"]');for(var i=0;i<r1.length;i++){if(r1[i].parentElement)items.push(r1[i].parentElement);}
      var invx=document.getElementById('invert-x');var invy=document.getElementById('invert-y');if(invx&&invx.parentElement)items.push(invx.parentElement);if(invy&&invy.parentElement)items.push(invy.parentElement);
      var r2=document.querySelectorAll('input[name="hand-mode"]');for(var i=0;i<r2.length;i++){if(r2[i].parentElement)items.push(r2[i].parentElement);}
      var b = document.getElementById('btn-start-test');
      if (b) items.push(b);
      return items;
    };
    function poll() {
      s._pollNav();
      s._navRAF = requestAnimationFrame(poll);
    }
    s._navRAF = requestAnimationFrame(poll);
  }
  _pollNav() {
    if (!document.getElementById('page-setup').classList.contains('active')) return;
    if (!window.__GAMEPAD__) return;
    var gp = window.__GAMEPAD__;
    var state = gp.poll();
    if (!state) return;
    var items = this._navItems();
    if (items.length === 0) return;
    var now = performance.now();
    var curEl=this._navFocusIndex>=0?items[this._navFocusIndex]:null;
    var isCb=curEl&&curEl.querySelector('input[type="checkbox"]');
    if(now-this._navCooldown>250){
      if(isCb){var cbs=[];for(var ci=0;ci<items.length;ci++){if(items[ci].querySelector('input[type="checkbox"]'))cbs.push(ci);}var cidx=cbs.indexOf(this._navFocusIndex);
      if((gp.axisJustActive(0,false)||state.axes[0]<-0.5||gp.buttonJustPressed('left'))&&cbs.length){this._navFocusIndex=cbs[Math.max(0,cidx-1)];this._navCooldown=now;this._applyNavFocus(items);}
      if((gp.axisJustActive(0,true)||state.axes[0]>0.5||gp.buttonJustPressed('right'))&&cbs.length){this._navFocusIndex=cbs[Math.min(cbs.length-1,cidx+1)];this._navCooldown=now;this._applyNavFocus(items);}}
      if(gp.axisJustActive(1,false)||state.axes[1]<-0.5||gp.buttonJustPressed('up')){this._navFocusIndex=Math.max(0,this._navFocusIndex-1);this._navCooldown=now;this._applyNavFocus(items);}
      if(gp.axisJustActive(1,true)||state.axes[1]>0.5||gp.buttonJustPressed('down')){this._navFocusIndex=Math.min(items.length-1,this._navFocusIndex+1);this._navCooldown=now;this._applyNavFocus(items);}
    }
    if (gp.buttonJustPressed('a') || gp.buttonJustPressed('start')) {
      if (this._navFocusIndex >= 0 && this._navFocusIndex < items.length) {
        var el = items[this._navFocusIndex];
        if (el.tagName === 'BUTTON') {
          el.click();
        } else {
          var rb = el.querySelector('input[type="radio"]');var cb = el.querySelector('input[type="checkbox"]');if(cb){cb.checked=!cb.checked;cb.dispatchEvent(new Event('change',{bubbles:true}));window.__GAMEPAD_INVERT_X__=document.getElementById('invert-x').checked;window.__GAMEPAD_INVERT_Y__=document.getElementById('invert-y').checked;return;}
          if (rb) { rb.checked = true; rb.dispatchEvent(new Event('change', { bubbles: true })); }
        }
      }
    }
  }
  _applyNavFocus(items) {
    for (var i = 0; i < items.length; i++) {
      items[i].style.outline = (i === this._navFocusIndex) ? '2px solid #0969da' : '';
      items[i].style.outlineOffset = (i === this._navFocusIndex) ? '2px' : '';
    }
    if (this._navFocusIndex >= 0 && this._navFocusIndex < items.length) {
      items[this._navFocusIndex].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
}
window.MainPanel = MainPanel;
