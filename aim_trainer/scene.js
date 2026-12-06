class AimScene {
  constructor(cid){this.invertX=!!window.__GAMEPAD_INVERT_X__;this.invertY=!!window.__GAMEPAD_INVERT_Y__;this.leftHanded=!!window.__GAMEPAD_LEFT_HANDED__;
    this.container=document.getElementById(cid);
    this.scene=null;this.camera=null;this.renderer=null;this.clock=new THREE.Clock();
    this.yaw=0;this.pitch=0;this.isLocked=false;this.sensitivity=0.002;
    this.targets=[];this.activeTarget=null;
    this.running=false;this.mode=null;this.round=0;this.maxRounds=10;
    this.flickShots=[];this.trackingSamples=[];this.trackingTransfers=[];this.adsShots=[];
    this.testStartTime=0;this.targetSpawnTime=0;this.targetTimeout=8;
    this.onStatsUpdate=null;this.onComplete=null;this.onHitCallback=null;this.onAdsCallback=null;
    this.mouseEventTimes=[];this.rawEventCount=0;this._pollingTimeStart=0;
    this.gamepad=null;
    this.gamepadSens=6.5; // 场景手柄灵敏度 (rad/s per 单位推幅, 默认线性4 全推转速), 由 TestControls 按玩家当前 Apex 设置校准
    this.sceneSensScale=0.5; // 测试场景灵敏度缩放(用户反馈测试时灵敏度太高, 降一半使摇杆更可控易推满); 校准测得的转速按 1/scale 换算回游戏全推转速
    this._calibStart=0;this._calibDuration=0;this.calibrationResult=null; // 全推校准状态
    this.gamepadTimestamps=[];this.aimSamples=[];this.aimSamplesX=[];this.aimSamplesY=[];this.peakStickX=0;this.peakStickY=0;this.sampleCount=0;
    this.isAds=false;
    this.trackingElapsed=0;this.trackingDuration=5;
    // ★ 跟枪接触状态机:准心接触目标后才开始采样与计时
    this.trackingEngaged=false;this.trackingTransferMs=null;
    this.targetAngleSeries=[];this.aimAngleSeries=[];this.engagedRounds=0;this.unreachedRounds=0;
    // ★ 可复现随机源: 未设置种子时仍用 Math.random(保持旧行为), 设置后全部场景随机走 PRNG
    this._seed=null;this._rng=Math.random;
    // ★ 生命周期: 保存 RAF 句柄与事件处理器引用, destroy() 时精确回收(此前每测一次泄漏一个渲染循环)
    this._rafId=null;this._destroyed=false;this._handlers=null;
    // ★ 逐帧跟枪采样(时间加权): 旧指标只在"鼠标移动/摇杆非零"时采样, 停手不打时样本消失导致偏差偏小
    this.trackingFrameSamples=[];
  }
  /** 固定随机种子 → 目标位置/大小/漂移间隔全部可复现(同种子同序列) */
  setSeed(seed){
    var n=Number(seed);
    if(!isFinite(n)){this._seed=null;this._rng=Math.random;return this;}
    this._seed=(n>>>0);this._rng=AimScene.mulberry32(this._seed);
    return this;
  }
  /** mulberry32 PRNG(纯函数, 供 AimScene 与 AimTarget 共用) */
  static mulberry32(a){
    var s=a>>>0;
    return function(){
      s=(s+0x6D2B79F5)>>>0;
      var t=Math.imul(s^(s>>>15),1|s);
      t=(t+Math.imul(t^(t>>>7),61|t))^t;
      return ((t^(t>>>14))>>>0)/4294967296;
    };
  }
  /** 生成一个靶的位姿/大小(纯函数, 便于用固定 rng 做可复现性测试) */
  _sampleSpawn(rnd){
    var r=(rnd||this._rng);
    return {x:(r()-0.5)*6,y:(r()-0.5)*3+0.5,z:-(3+r()*4),size:0.2+r()*0.2};
  }
  init(){
    if(this.initialized)return; // 防重复初始化(calibrate 200ms 重试路径安全)
    var c=this.container,w=c.clientWidth,h=c.clientHeight;
    if(w===0||h===0){var s=this;this._initRetryTimer=setTimeout(function(){s.init();},50);return;}
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color(0x0d1117);
    this.camera=new THREE.PerspectiveCamera(90,w/h,0.1,50);this.camera.position.set(0,0.5,0);this.camera.rotation.order='YXZ';
    this.renderer=new THREE.WebGLRenderer({antialias:true});this.renderer.setSize(w,h);this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
    // ★ 只移除已有 canvas, 保留覆盖层 DOM(准心/转速指示器/开镜遮罩/阶段提示) —— 此前 bug: while(removeChild) 清空容器导致校准阶段只剩 DOM 准心
    for(var ci0=c.children.length-1;ci0>=0;ci0--){if(c.children[ci0].tagName==='CANVAS')c.removeChild(c.children[ci0]);}
    c.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.AmbientLight(0x8080a0,0.8));var dl=new THREE.DirectionalLight(0xffffff,1.0);dl.position.set(5,10,5);this.scene.add(dl);
    this.scene.add(new THREE.HemisphereLight(0x8888ff,0x444422,0.4));
    var g=new THREE.GridHelper(20,20,0x444466,0x333355);g.position.y=-0.5;this.scene.add(g);
    // ★ 全推校准参照物: 360° 刻度环 + 12 条刻度线 + 顶部方向标记, 校准模式显示
    //   让玩家在灰色背景中清晰看到准心移动量(随视角转动)
    this.calibRing=new THREE.Mesh(
      new THREE.RingGeometry(2.8,3.0,64),
      new THREE.MeshBasicMaterial({color:0x58a6ff,side:THREE.DoubleSide,transparent:true,opacity:0.25})
    );
    this.calibRing.position.set(0,0,-6);
    this.scene.add(this.calibRing);
    this.calibTicks=[];
    for(var ti=0;ti<12;ti++){
      var ang=ti/12*Math.PI*2;
      var len=(ti%3===0)?0.55:0.28;
      var p1=new THREE.Vector3(Math.cos(ang)*2.6,Math.sin(ang)*2.6,0);
      var p2=new THREE.Vector3(Math.cos(ang)*(2.6+len),Math.sin(ang)*(2.6+len),0);
      var tick=new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([p1,p2]),
        new THREE.LineBasicMaterial({color:0x58a6ff})
      );
      tick.position.z=-6;
      this.scene.add(tick);
      this.calibTicks.push(tick);
    }
    // 顶部方向标记(0° 处加粗红点, 作为转动参照)
    this.calibMark=new THREE.Mesh(
      new THREE.SphereGeometry(0.12,12,12),
      new THREE.MeshBasicMaterial({color:0xff5555})
    );
    this.calibMark.position.set(0,2.6,-6);
    this.scene.add(this.calibMark);
    this._setCalibRingVisible(false);
    this._bindEvents();var s=this;
    this._resizeHandler=function(){var w2=s.container.clientWidth,h2=s.container.clientHeight;if(w2>0&&h2>0){s.camera.aspect=w2/h2;s.camera.updateProjectionMatrix();s.renderer.setSize(w2,h2);}};
    window.addEventListener('resize',this._resizeHandler);this.initialized=true;this._animate();
  }
  _bindEvents(){
    var s=this,h={};
    h.click=function(){if(!s.isLocked&&s.running)s.renderer.domElement.requestPointerLock();};
    h.lock=function(){s.isLocked=document.pointerLockElement===s.renderer.domElement;};
    h.move=function(e){
      if(!s.isLocked||!s.running)return;
      var ces=e.getCoalescedEvents&&e.getCoalescedEvents()||[e];
      var now=performance.now();
      if(!s._pollingTimeStart)s._pollingTimeStart=now;
      s.rawEventCount+=ces.length;
      for(var ci=0;ci<ces.length;ci++){
        var ce=ces[ci];
        // ★ 记录每个合并事件自己的硬件时间戳(ce.timeStamp), 供"间隔分布"估计轮询率;
        //   旧实现只在每次回调压一个 performance.now(), 且用总时长做分母, 停顿会拉低结果
        var ets=Number(ce.timeStamp);
        s.mouseEventTimes.push(isFinite(ets)&&ets>0?ets:now);
        if(s.mouseEventTimes.length>4000)s.mouseEventTimes.shift();
        s.yaw-=ce.movementX*s.sensitivity;s.pitch-=ce.movementY*s.sensitivity;
        s.pitch=Math.max(-Math.PI/2.2,Math.min(Math.PI/2.2,s.pitch));
        if(s.activeTarget&&!s.activeTarget.hit&&s.activeTarget.type==='moving'){
          if(!s.trackingEngaged)s._checkTrackingEngage();
          if(s.trackingEngaged){
            var d=new THREE.Vector3(0,0,-1),e2=new THREE.Euler(s.pitch,s.yaw,0,'YXZ');d.applyEuler(e2);
            var t=s.activeTarget.getPos().clone().sub(s.camera.position);
            var dist=t.length();
            s.trackingSamples.push({deviation:d.angleTo(t.normalize()),timestamp:performance.now(),m:s.mode});
            s._recordTargetAngle(t,dist);
            s.aimAngleSeries.push({az:s.yaw,el:s.pitch,t:performance.now()});if(s.aimAngleSeries.length>4000)s.aimAngleSeries.shift();
          }
        }else if(s.activeTarget&&!s.activeTarget.hit){s._trackAimContact();}
      }
    };
    h.down=function(e){
      if(!s.isLocked||!s.running)return;
      // ★ 只在 ADS 阶段允许切镜: flick 阶段右键过去会把命中分流进 adsShots, 并把视角瞬间清零
      if(e.button===2){if(s.mode!=='ads')return;s._toggleAds();return;}
      if(e.button===0)s._fireShot();
    };
    h.ctx=function(e){e.preventDefault();};
    this.renderer.domElement.addEventListener('click',h.click);
    document.addEventListener('pointerlockchange',h.lock);
    document.addEventListener('pointermove',h.move);
    document.addEventListener('mousedown',h.down);
    document.addEventListener('contextmenu',h.ctx);
    this._handlers=h;
  }
  /** 切镜(开/关); 仅 ads 阶段生效 */
  _toggleAds(){
    this.isAds=!this.isAds;
    if(this.onAdsCallback)this.onAdsCallback(this.isAds);
    if(this.isAds){this.yaw=0;this.pitch=0;}
  }
  /**
   * ★ 真实落点：当前准心(yaw/pitch)与目标方位/俯仰的角偏差(rad)。
   * 供报告用真实射击落点绘制命中分布，替代此前 Math.random 生成的假数据。
   */
  _aimOffset(){
    if(!this.activeTarget||!this.camera)return null;
    var p=this.activeTarget.getPos(),c=this.camera.position;
    var dx=p.x-c.x,dy=p.y-c.y,dz=p.z-c.z;
    var az=Math.atan2(dx,-dz),el=Math.atan2(dy,Math.sqrt(dx*dx+dz*dz));
    var wrap=function(a){return ((a+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;};
    return{yaw:wrap(az-this.yaw),pitch:el-this.pitch};
  }
  _fireShot(){
    if(!this.activeTarget||this.activeTarget.hit)return;
    var d=new THREE.Vector3(0,0,-1),e=new THREE.Euler(this.pitch,this.yaw,0,'YXZ');d.applyEuler(e);
    var r=new THREE.Raycaster(this.camera.position,d,0.1,20),hits=r.intersectObject(this.activeTarget.mesh);
    var now=performance.now(),age=this.activeTarget.getAge(),tType=this.activeTarget.type;
    var aimOff=this._aimOffset();
    if(hits.length>0){
      // ★ 移动球命中分流: ADS(开镜拉枪)模式 → 记录+标记 hit+切下一轮(轮次+1);
      //   tracking(跟枪)模式 → 持续跟踪不切目标
      if(tType==='moving'){
        if(this.mode==='ads'){
          var aimTime=this._aimContactTime?(now-this._aimContactTime):(age*1000);
          // ads 标志记录是否开镜命中(报告统计开镜命中率); 未开镜命中也切换, 保证流程不卡死
          this.adsShots.push({hit:true,reactionTime:age*1000,aimTime:aimTime,ads:this.isAds,targetPos:this.activeTarget.getPos().clone(),timestamp:now,aimOffset:aimOff});
          this.activeTarget.onHit();
          if(this.onHitCallback)this.onHitCallback();
          this._nextTarget(); // 轮次 +1
          return;
        }
        // tracking: 转移时间已在首次接触时记录(_checkTrackingEngage),此处仅视觉反馈
        if(this.onHitCallback)this.onHitCallback();
        return;
      }
      this.activeTarget.onHit();if(this.onHitCallback)this.onHitCallback();
      if(tType==='static'){
        // ★ 接触→命中瞄准耗时:首次接触(准心进目标角半径)到命中的时间
        var aimTime=this._aimContactTime?(now-this._aimContactTime):(age*1000);
        // ★ 按阶段分流(不再按 isAds): flick 阶段即便误触右键, 命中仍计入拉枪统计
        if(this.mode==='ads')this.adsShots.push({hit:true,reactionTime:age*1000,aimTime:aimTime,ads:this.isAds,targetPos:this.activeTarget.getPos().clone(),timestamp:now,aimOffset:aimOff});
        else this.flickShots.push({hit:true,reactionTime:age*1000,aimTime:aimTime,targetPos:this.activeTarget.getPos().clone(),hitPos:hits[0].point.clone(),timestamp:now,aimOffset:aimOff});
      }
      this._nextTarget();
    }else if(tType==='moving'&&this.mode==='ads'){
      // ★ ADS 开镜拉枪未命中: 记录 miss 并推进下一轮(拉枪语义, 使开镜命中率统计有意义)
      this.adsShots.push({hit:false,reactionTime:age*1000,aimTime:null,ads:this.isAds,targetPos:this.activeTarget.getPos().clone(),timestamp:now,aimOffset:aimOff});
      this._nextTarget();
    }else if(tType==='static'&&this.mode!=='ads'){
      this.flickShots.push({hit:false,reactionTime:age*1000,aimTime:null,targetPos:this.activeTarget.getPos().clone(),timestamp:now,aimOffset:aimOff});
    }
  }
  _nextTarget(){
    if(this.activeTarget){this.activeTarget.removeFrom(this.scene);var i=this.targets.indexOf(this.activeTarget);if(i>=0)this.targets.splice(i,1);this.activeTarget=null;}
    if(this.mode==='tracking'){
      if(this.round>=this.maxRounds){this._finishScenario();return;}
      this.round++;this.trackingElapsed=0;this.trackingEngaged=false;this.trackingTransferMs=null;this._spawn('moving',15,(this.round-1)%4);
      return;
    }
    if(this.round>=this.maxRounds){this._finishScenario();return;}
    this.round++;
    // ★ ADS 阶段: 开镜拉枪移动球(中快档 2, 8s 超时与拉枪一致), 命中即切由 _fireShot 分流处理
    if(this.mode==='ads'){this.trackingElapsed=0;this.trackingEngaged=false;this.trackingTransferMs=null;this._spawn('moving',8,2);}
    else this._spawn('static',8);
    if(this.mode==='ads'){this.isAds=false;this.yaw=0;this.pitch=0;if(this.onAdsCallback)this.onAdsCallback(false);}
  }
  _spawn(type,timeout,speedLevel){
    var sp=this._sampleSpawn();
    var target=new AimTarget(type,new THREE.Vector3(sp.x,sp.y,sp.z),sp.size,0,speedLevel,this._rng);
    this.targets.push(target);this.scene.add(target.mesh);this.scene.add(target.ring);
    this.activeTarget=target;this.targetSpawnTime=performance.now();this.targetTimeout=timeout||8;
    this._aimContactTime=null; // 每个新目标重置接触计时
    this._emitStats();
  }
  start(mode,rounds){
    if(this.running)return;
    if(!this.initialized){this.init();var s=this;setTimeout(function(){s.start(mode,rounds);},200);return;}
    this.flickShots=[];this.trackingSamples=[];this.trackingTransfers=[];this.adsShots=[];this.mouseEventTimes=[];this.rawEventCount=0;this._pollingTimeStart=0;
    // ★ 重置摇杆采集(校准阶段的满推样本不得残流进测试统计)
    this.aimSamplesX=[];this.aimSamplesY=[];this.peakStickX=0;this.peakStickY=0;this.sampleCount=0;
    this.targetAngleSeries=[];this.aimAngleSeries=[];this.engagedRounds=0;this.unreachedRounds=0;this.trackingEngaged=false;this.trackingTransferMs=null;this.trackingFrameSamples=[];
    this.round=1;this.mode=mode||'flick';this.maxRounds=rounds||10;
    this.isAds=false;
    this.clock=new THREE.Clock();
    this.running=true;this.testStartTime=performance.now();
    if(!this.isLocked)this.renderer.domElement.requestPointerLock();
    if(this.mode==='ads'){this.yaw=0;this.pitch=0;}
    if(this.mode==='tracking'){this.trackingElapsed=0;this.trackingEngaged=false;this.trackingTransferMs=null;this._spawn('moving',15,0);}
    else if(this.mode==='ads'){this.trackingElapsed=0;this.trackingEngaged=false;this.trackingTransferMs=null;this._spawn('moving',8,2);}
    else this._spawn('static',8);
    this._emitStats();
  }
  stop(){this.running=false;this.mode=null;this._clear();this._setCalibRingVisible(false);if(this.renderer&&document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();}
  _clear(){for(var i=0;i<this.targets.length;i++)this.targets[i].removeFrom(this.scene);this.targets=[];this.activeTarget=null;}
  _finishScenario(){this.running=false;this._clear();if(this.onComplete)this.onComplete(this._getResults());}
  /** 逐帧记录准心-目标夹角(rad)与目标角半径, 用于时间加权指标 */
  _sampleTrackingFrame(){
    if(!this.activeTarget||!this.camera)return;
    var d=new THREE.Vector3(0,0,-1),e=new THREE.Euler(this.pitch,this.yaw,0,'YXZ');d.applyEuler(e);
    var t=this.activeTarget.getPos().clone().sub(this.camera.position);var dist=t.length();if(dist<0.001)return;
    var dev=d.angleTo(t.normalize());
    this.trackingFrameSamples.push({deviation:dev,thetaR:this.activeTarget.getAngularRadius(this.camera.position),t:performance.now()});
    if(this.trackingFrameSamples.length>4000)this.trackingFrameSamples.shift();
  }
  /** 中位数(保留 1 位小数), 空数组返回 null */
  _median(arr){
    if(!arr||!arr.length)return null;
    var s=arr.slice().sort(function(a,b){return a-b;}),m=s.length>>1;
    var v=s.length%2?s[m]:(s[m-1]+s[m])/2;
    return parseFloat(v.toFixed(1));
  }
  _getResults(){
    var r={flickStats:null,trackingStats:null,adsStats:null,pollingRate:null,gamepadPollingRate:null};
    // ★ 鼠标轮询率: 用相邻事件间隔的"密集簇"估计(停顿/换靶的整段间隔会被丢弃),
    //   不再用「事件总数 ÷ 含空闲总时长」——那会把 40 轮长测试里的 1000Hz 测成几十 Hz
    var pr=(typeof PollingRate!=='undefined')?PollingRate.estimate(this.mouseEventTimes):null;
    if(pr&&pr.ok){r.pollingRate=pr.hz;r.pollingMeta=pr;}
    else if(this.mouseEventTimes.length>2){
      var t=this.mouseEventTimes,d=[];for(var i=1;i<t.length;i++)d.push(t[i]-t[i-1]);d.sort(function(a,b){return a-b;});
      var st=Math.floor(d.length*0.1),en=Math.ceil(d.length*0.9),mid=d.slice(st,en);
      var avg=mid.reduce(function(a,b){return a+b;},0)/mid.length;
      r.pollingRate=avg>0?Math.round(1000/avg):null;
      r.pollingMeta={ok:r.pollingRate!==null,reason:pr?pr.reason:'无估计模块',samples:d.length,limited:false,reliability:'low',fallback:true};
    }
    if(this.flickShots.length>0){var h=this.flickShots.filter(function(s){return s.hit;}).length;var aimArr=this.flickShots.filter(function(s){return s.aimTime!=null;}).map(function(s){return s.aimTime;});
      // ★ 中位反应时间只取命中样本: 平均值会被 8s 超时的未命中样本拉到秒级
      var hitRt=this.flickShots.filter(function(s){return s.hit;}).map(function(s){return s.reactionTime;});
      r.flickStats={total:this.flickShots.length,hits:h,accuracy:h/this.flickShots.length,avgReactionTime:this.flickShots.length?this.flickShots.reduce(function(a,s){return a+s.reactionTime;},0)/this.flickShots.length:0,medianReactionTime:this._median(hitRt),timeoutShots:this.flickShots.filter(function(s){return s.timeout;}).length,avgAimTime:aimArr.length?aimArr.reduce(function(a,b){return a+b;},0)/aimArr.length:null};}
    // ★ 跟枪统计仅用 tracking 阶段样本(过滤 ads 阶段, 避免开镜数据污染); ads 阶段另计独立统计
    var trkSamples=this.trackingSamples.filter(function(x){return x.m!=='ads';});
    var adsSamples=this.trackingSamples.filter(function(x){return x.m==='ads';});
    if(adsSamples.length>0){var ade=adsSamples.map(function(s){return s.deviation;}),aav=ade.reduce(function(a,b){return a+b;},0)/ade.length;r.adsTracking={samples:adsSamples.length,avgDeviation:aav,maxDeviation:Math.max.apply(null,ade),timeOnTarget:ade.filter(function(d){return d<0.2;}).length/ade.length,trackingScore:Math.max(0,Math.min(1,1-aav*2))};}
    if(trkSamples.length>0){var de=trkSamples.map(function(s){return s.deviation;}),av=de.reduce(function(a,b){return a+b;},0)/de.length;var transAvg=this.trackingTransfers.length>0?this.trackingTransfers.reduce(function(a,b){return a+b;},0)/this.trackingTransfers.length:null;r.trackingStats={samples:trkSamples.length,avgDeviation:av,maxDeviation:Math.max.apply(null,de),timeOnTarget:de.filter(function(d){return d<0.2;}).length/de.length,trackingScore:Math.max(0,Math.min(1,1-av*2)),avgTransferTime:transAvg,rounds:this.engagedRounds+this.unreachedRounds,engagedRounds:this.engagedRounds,unreachedRounds:this.unreachedRounds,targetAngularSpeed:this._estimateTargetAngularSpeed(),playerAngularSpeed:this._estimatePlayerAngularSpeed()};}
    else if(this.mode==='tracking'){r.trackingStats={samples:0,avgDeviation:null,maxDeviation:null,timeOnTarget:0,trackingScore:0,avgTransferTime:null,rounds:this.engagedRounds+this.unreachedRounds,engagedRounds:this.engagedRounds,unreachedRounds:this.unreachedRounds,targetAngularSpeed:null,playerAngularSpeed:null};}
    // ★ 逐帧(时间加权)跟枪指标: 目标角半径归一化的命中率, 与输入事件采样解耦
    if(r.trackingStats&&this.trackingFrameSamples&&this.trackingFrameSamples.length){
      var fr=this.trackingFrameSamples;
      var frameAvg=fr.reduce(function(a,b){return a+b.deviation;},0)/fr.length;
      var relOn=fr.filter(function(x){return x.deviation<=x.thetaR;}).length/fr.length;
      r.trackingStats.frameSamples=fr.length;
      r.trackingStats.avgDeviationFrame=parseFloat(frameAvg.toFixed(4));
      r.trackingStats.timeOnTargetRelative=parseFloat(relOn.toFixed(4));
    }
    if(this.adsShots.length>0){var h2=this.adsShots.filter(function(s){return s.hit;}).length;var aimArr2=this.adsShots.filter(function(s){return s.aimTime!=null;}).map(function(s){return s.aimTime;});
      var hitRt2=this.adsShots.filter(function(s){return s.hit;}).map(function(s){return s.reactionTime;});
      r.adsStats={total:this.adsShots.length,hits:h2,accuracy:h2/this.adsShots.length,avgReactionTime:this.adsShots.length?this.adsShots.reduce(function(a,s){return a+s.reactionTime;},0)/this.adsShots.length:0,medianReactionTime:this._median(hitRt2),timeoutShots:this.adsShots.filter(function(s){return s.timeout;}).length,avgAimTime:aimArr2.length?aimArr2.reduce(function(a,b){return a+b;},0)/aimArr2.length:null};}
    // ★ 改用 GamepadCapture 的轮询率信息(优先 timestamp 间隔估计, 并带受限/可靠性标记)
    if(window.__GAMEPAD__){var gpi=window.__GAMEPAD__.getPollingRateInfo?window.__GAMEPAD__.getPollingRateInfo():null;if(gpi){r.gamepadPollingRate=gpi.hz;r.gamepadPollingMeta=gpi;}else{r.gamepadPollingRate=window.__GAMEPAD__.getPollingRate();}}if(this.aimSamplesX.length>0||this.aimSamplesY.length>0){var cs=function(d){if(!d||d.length<1)return null;var s=d.slice().sort(function(a,b){return Math.abs(a.i)-Math.abs(b.i);});var st=Math.floor(s.length*0.1),en=Math.ceil(s.length*0.9),mid=s.slice(st,en);var si=0,so=0,sio=0,sii=0;for(var i=0;i<mid.length;i++){var ai=Math.abs(mid[i].i),ao=Math.abs(mid[i].o);si+=ai;so+=ao;sio+=ai*ao;sii+=ai*ai;}var n=mid.length,sRatio=si>0?(so/n)/(si/n)*100:0,sSlope=sii>0?sio/sii:0;var segs=[],segSize=Math.max(1,Math.floor(s.length/8));for(var si2=0;si2<8;si2++){var a2=si2*segSize,b2=Math.min((si2+1)*segSize,s.length);if(a2>=s.length)break;var ssi=0,sso=0,sc2=0;for(var j2=a2;j2<b2;j2++){ssi+=Math.abs(s[j2].i);sso+=Math.abs(s[j2].o);sc2++;}segs.push({input:sc2?ssi/sc2:0,output:sc2?sso/sc2:0});}return{ratio:parseFloat(sRatio.toFixed(2)),intVal:Math.round(sRatio*15),slope:parseFloat(sSlope.toFixed(4)),curveData:segs,samples:s.length};};var sx=cs(this.aimSamplesX),sy=cs(this.aimSamplesY);if(sx||sy){r.stickSensitivity=sx||sy;r.stickSensitivity.ratioX=sx?sx.ratio:null;r.stickSensitivity.ratioY=sy?sy.ratio:null;r.stickSensitivity.peakX=parseFloat(this.peakStickX.toFixed(2));r.stickSensitivity.peakY=parseFloat(this.peakStickY.toFixed(2));r.stickSensitivity.totalSamples=this.sampleCount;}}
    // ★ 原始射击样本（含未命中与真实落点 aimOffset），供报告/多批次分析使用；限长避免内存膨胀
    r.flickShots=this.flickShots.slice(-500);
    r.adsShots=this.adsShots.slice(-500);
    // ★ 跟枪原始样本(供"按轮次分块"估噪声/时间加权分析); 只留必要字段, 控制体积
    r.trackingSamples=this.trackingSamples.slice(-2000).map(function(x){return {deviation:x.deviation,m:x.m,t:x.timestamp};});
    r.trackingSampleCount=this.trackingSamples.length;
    r.seed=this._seed; // ★ 随机种子随结果返回, 便于复现同一批目标序列
    return r;
  }
  _emitStats(){var ts=0;if(this.trackingSamples.length>0){var d=this.trackingSamples.map(function(s){return s.deviation;});var a=d.reduce(function(x,y){return x+y;},0)/d.length;ts=Math.max(0,Math.min(1,1-a*2));}
    // ★ 实时手柄轮询率 (GamepadCapture 变化计数法 EWMA)
    var prInfo=window.__GAMEPAD__?window.__GAMEPAD__.getLivePollingRate():null;
    // ★ 校准实时转速: 最近 500ms 窗口的准心角速度(环绕归一化) + 剩余秒数 + 当前峰值推幅
    var calibSpeed=null,calibRemain=null,calibPeak=null;
    if(this.mode==='calibrate'){
      calibRemain=Math.max(0,(this._calibStart+this._calibDuration-performance.now())/1000);
      calibPeak=Math.max(this.peakStickX,this.peakStickY);
      var arr=this.aimAngleSeries;if(arr&&arr.length>=2){
        var cutoff=performance.now()-500,sum=0,n=0,lastT=null,lastAz=null;
        // ★ 反向遍历(晚→早): 用 lastT−arr[ci].t(晚减早), 升序时间戳下该差恒为正
        for(var ci=arr.length-1;ci>=0;ci--){
          if(arr[ci].t<cutoff)break;
          if(lastT!==null&&arr[ci].t<lastT){var dts=lastT-arr[ci].t;if(dts>0){var dAs=((arr[ci].az-lastAz+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;sum+=Math.abs(dAs)/(dts/1000);n++;}}
          lastT=arr[ci].t;lastAz=arr[ci].az;
        }
        if(n>0)calibSpeed=parseFloat((sum/n).toFixed(2));
      }
    }
    if(this.onStatsUpdate)this.onStatsUpdate({round:this.round,maxRounds:this.maxRounds,mode:this.mode,flickHits:this.flickShots.filter(function(s){return s.hit;}).length,flickTotal:this.flickShots.length,trackingSamples:this.trackingSamples.length,trackingScore:ts,adsHits:this.adsShots.filter(function(s){return s.hit;}).length,adsTotal:this.adsShots.length,pollingHz:prInfo?prInfo.hz:null,pollingVsync:prInfo?prInfo.vsyncLimited:false,calibSpeed:calibSpeed,calibRemain:calibRemain,calibPeak:calibPeak});}
  _animate(){
    if(this._destroyed)return; // ★ 已销毁则不再续帧(此前 destroy 后仍在已 dispose 的 renderer 上渲染)
    var s=this;this._rafId=requestAnimationFrame(function(){s._animate();});
    var dt=this.clock.getDelta();this._lastDt=dt;this.camera.rotation.y=this.yaw;this.camera.rotation.x=this.pitch;
    if(this.running)this._pollGamepad();
    // ★ 逐帧采样: 只要处于跟踪接触状态, 每帧都记一次偏差(与鼠标/摇杆事件无关)
    if(this.running&&this.trackingEngaged&&this.activeTarget&&!this.activeTarget.hit&&this.activeTarget.type==='moving'){this._sampleTrackingFrame();}
    // ★ 校准模式每帧刷新 HUD(实时转速指示器) —— _emitStats 只在 _spawn 时调用, 校准无目标必须每帧补发
    if(this.running&&this.mode==='calibrate'){this._emitStats();}
    if(this.running&&this.mode==='calibrate'&&(performance.now()-this._calibStart)>=this._calibDuration){this._finishCalibration();}
    // ★ ADS(开镜拉枪)由命中推进轮次, 不再按 5s 跟踪时长; 仅 tracking 模式计时
    if(this.running&&this.mode==='tracking'&&this.activeTarget&&!this.activeTarget.hit){
      this._checkTrackingEngage();
      if(this.trackingEngaged)this.trackingElapsed+=dt;
      if(this.trackingElapsed>=this.trackingDuration){this._advanceTracking(true);}
    }
    var targetAge=(performance.now()-this.targetSpawnTime)/1000;
    if(this.running&&this.activeTarget&&!this.activeTarget.hit&&targetAge>this.targetTimeout){
      if(this.mode==='tracking'&&!this.trackingEngaged){this._advanceTracking(false);}
      else if(this.mode!=='tracking'){
        // ★ 超时未射击 = 一次未命中(此前直接移除不计数, 导致"难靶不打"可以把准确率刷到 100%)
        this._recordTimeoutMiss(targetAge);
        this.activeTarget.removeFrom(this.scene);var i2=this.targets.indexOf(this.activeTarget);if(i2>=0)this.targets.splice(i2,1);this.activeTarget=null;this._nextTarget();
      }
    }
    this.targets=this.targets.filter(function(t){var a=t.update(dt);if(!a){t.removeFrom(s.scene);return false;}return true;});
    this.renderer.render(this.scene,this.camera);
  }
  /** 超时未射击 = 一次未命中; 记录真实落点与超时标记(供报告区分"打偏"与"没打") */
  _recordTimeoutMiss(ageSec){
    if(!this.activeTarget)return;
    var rec={hit:false,reactionTime:ageSec*1000,aimTime:null,targetPos:this.activeTarget.getPos().clone(),timestamp:performance.now(),aimOffset:this._aimOffset(),timeout:true};
    if(this.mode==='ads')this.adsShots.push(rec);else this.flickShots.push(rec);
  }
  _advanceTracking(engaged){
    if(this.activeTarget){this.activeTarget.removeFrom(this.scene);var i=this.targets.indexOf(this.activeTarget);if(i>=0)this.targets.splice(i,1);this.activeTarget=null;}
    if(engaged){this.engagedRounds++;}else{this.unreachedRounds++;}
    this.trackingElapsed=0;this.trackingEngaged=false;this.trackingTransferMs=null;
    this._nextTarget();
  }
  // ★ 接触判定:准心射线与目标方向夹角 ≤ 目标角半径 即视为接触(首次接触记录转移时间)
  _checkTrackingEngage(){
    if(this.trackingEngaged||!this.activeTarget||this.activeTarget.hit)return;
    if(this.activeTarget.type!=='moving')return;
    var d=new THREE.Vector3(0,0,-1),e=new THREE.Euler(this.pitch,this.yaw,0,'YXZ');d.applyEuler(e);
    var t=this.activeTarget.getPos().clone().sub(this.camera.position);
    var dist=t.length();if(dist<0.001)return;
    var dev=d.angleTo(t.normalize());
    var thetaR=this.activeTarget.getAngularRadius(this.camera.position);
    if(dev<=thetaR){
      this.trackingEngaged=true;
      this.trackingTransferMs=performance.now()-this.targetSpawnTime;
      // ★ 仅 tracking 模式记录转移时间(ads 阶段为拉枪式, 转移时间不混入跟枪统计)
      if(this.mode==='tracking')this.trackingTransfers.push(this.trackingTransferMs);
    }
  }
  // ★ 静态/ADS 目标:记录首次接触时间(用于接触→命中瞄准耗时)
  _trackAimContact(){
    if(this._aimContactTime!==null||!this.activeTarget||this.activeTarget.hit)return;
    if(this.activeTarget.type==='moving')return;
    var d=new THREE.Vector3(0,0,-1),e=new THREE.Euler(this.pitch,this.yaw,0,'YXZ');d.applyEuler(e);
    var t=this.activeTarget.getPos().clone().sub(this.camera.position);
    var dist=t.length();if(dist<0.001)return;
    var dev=d.angleTo(t.normalize());
    var thetaR=this.activeTarget.getAngularRadius(this.camera.position);
    if(dev<=thetaR){this._aimContactTime=performance.now();}
  }
  // ★ 记录目标方位角序列(用于估计目标角速度 ω_target, 供 Apex 灵敏度推导)
  _recordTargetAngle(toTargetUnit,dist){
    var az=Math.atan2(toTargetUnit.x,-toTargetUnit.z);
    var el=Math.asin(Math.max(-1,Math.min(1,toTargetUnit.y)));
    this.targetAngleSeries.push({az:az,el:el,t:performance.now()});
    if(this.targetAngleSeries.length>4000)this.targetAngleSeries.shift();
  }
  // ★ 角速度 95 百分位(rad/s):相邻样本球面角距离 / 时间差(通用, 目标/准心序列均可)
  _estimateAngularSpeed(series){
    var s=series;if(!s||s.length<3)return null;
    var speeds=[];
    for(var i=1;i<s.length;i++){
      var dt=s[i].t-s[i-1].t;if(dt<=0||dt>100)continue;
      var dAz=s[i].az-s[i-1].az;
      // ★ ±π 环绕归一化: 方位角跨 ±π 边界(如 3.1 → -3.1)时取最短角距,
      //   避免转圈/大幅扫射时 dAz≈2π 导致角速度严重高估
      dAz=((dAz+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
      var dEl=s[i].el-s[i-1].el;
      var cosEl=Math.cos((s[i].el+s[i-1].el)/2);
      var ang=Math.sqrt(dAz*dAz*cosEl*cosEl+dEl*dEl);
      speeds.push(ang/(dt/1000));
    }
    if(speeds.length<3)return null;
    speeds.sort(function(a,b){return a-b;});
    var idx=Math.floor(speeds.length*0.95);
    return parseFloat(speeds[Math.min(idx,speeds.length-1)].toFixed(4));
  }
  _estimateTargetAngularSpeed(){return this._estimateAngularSpeed(this.targetAngleSeries);}
  _estimatePlayerAngularSpeed(){return this._estimateAngularSpeed(this.aimAngleSeries);}
  _pollGamepad(){
    if(!window.__GAMEPAD__)return;
    var gp=window.__GAMEPAD__;
    var state=gp.poll();
    if(!state)return;
    if(state.axes[2]||state.axes[3]){
      var lh=this.leftHanded;var aimX=lh?state.axes[0]:state.axes[2];var aimY=lh?state.axes[1]:state.axes[3];var ix=this.invertX?-1:1;var iy=this.invertY?1:-1;var gdt=this._lastDt||0.016;this.yaw-=aimX*this.gamepadSens*gdt*ix;this.pitch+=aimY*this.gamepadSens*gdt*iy;
      
      this.pitch=Math.max(-Math.PI/2.2,Math.min(Math.PI/2.2,this.pitch));
      // ★ 全推校准模式: 持续记录准心角度序列(推满转圈 → 全推角速度)
      if(this.mode==='calibrate'){
        this.aimAngleSeries.push({az:this.yaw,el:this.pitch,t:performance.now()});
        if(this.aimAngleSeries.length>4000)this.aimAngleSeries.shift();
      }
      this.gamepadTimestamps.push(performance.now());if(this.gamepadTimestamps.length>200)this.gamepadTimestamps.shift();if(Math.abs(aimX)>0.01){this.aimSamplesX.push({i:aimX,o:aimX*0.008*ix});if(this.aimSamplesX.length>2000)this.aimSamplesX.shift();if(Math.abs(aimX)>this.peakStickX)this.peakStickX=Math.abs(aimX);}if(Math.abs(aimY)>0.01){this.aimSamplesY.push({i:aimY,o:aimY*0.008*iy});if(this.aimSamplesY.length>2000)this.aimSamplesY.shift();if(Math.abs(aimY)>this.peakStickY)this.peakStickY=Math.abs(aimY);}this.sampleCount++;
      if(this.activeTarget&&!this.activeTarget.hit&&this.activeTarget.type==='moving'){
        if(!this.trackingEngaged)this._checkTrackingEngage();
        if(this.trackingEngaged){
          var d2=new THREE.Vector3(0,0,-1),e2=new THREE.Euler(this.pitch,this.yaw,0,'YXZ');d2.applyEuler(e2);
          var t=this.activeTarget.getPos().clone().sub(this.camera.position);
          var dist=t.length();
          this.trackingSamples.push({deviation:d2.angleTo(t.normalize()),timestamp:performance.now(),m:this.mode});
          this._recordTargetAngle(t,dist);
          this.aimAngleSeries.push({az:this.yaw,el:this.pitch,t:performance.now()});if(this.aimAngleSeries.length>4000)this.aimAngleSeries.shift();
        }
      }else if(this.activeTarget&&!this.activeTarget.hit){this._trackAimContact();}
    }
    var now=performance.now();
    if(!this._lastFire)this._lastFire=0;
    var rtVal=state.buttons.rt;
    var rbVal=state.buttons.rb;
    var fire=gp.buttonJustPressed('rt')||gp.buttonJustPressed('rb');
    if(!fire&&(rtVal||rbVal)&&now-this._lastFire>350)fire=true;
    if(fire&&now-this._lastFire>150){this._fireShot();this._lastFire=now;}
    if(gp.buttonJustPressed('lt')&&this.mode==='ads'){this._toggleAds();}
  }
  // ★ 全推校准参照环显隐控制
  _setCalibRingVisible(v){
    if(this.calibRing)this.calibRing.visible=v;
    if(this.calibMark)this.calibMark.visible=v;
    if(this.calibTicks){for(var i=0;i<this.calibTicks.length;i++)this.calibTicks[i].visible=v;}
  }
  // ★ 全推校准模式: 提示玩家将右摇杆推到底转 360° 数次, 直接测量全推角速度与全程推幅
  calibrate(durationMs){
    if(this.running)return;
    // ★ 根因修复: 校准是测试第一步, 场景尚未初始化时必须调用 init()(与 start() 一致),
    //   否则 initialized 恒 false → 无限 setTimeout 重试 → 刻度环不显示/摇杆无反应/轮询率 —(此前 bug)
    if(!this.initialized){this.init();var s=this;this._calibRetryTimer=setTimeout(function(){s.calibrate(durationMs);},200);return;}
    // ★ 校准用固定增益(与玩家当前 Apex 灵敏度无关): 否则测到的是"当前设置×推幅", 推荐值被当前设置锚定
    if(this._calibPrevSens===undefined||this._calibPrevSens===null)this._calibPrevSens=this.gamepadSens;
    this.gamepadSens=AimScene.CALIB_GAIN;
    this.aimAngleSeries=[];this.peakStickX=0;this.peakStickY=0;
    this.mode='calibrate';this.running=true;
    this._calibStart=performance.now();this._calibDuration=durationMs||6000;
    this.calibrationResult=null;
    this._setCalibRingVisible(true);
    if(!this.isLocked&&this.renderer)this.renderer.domElement.requestPointerLock();
    this._emitStats();
  }
  _finishCalibration(){
    this.running=false;
    this._setCalibRingVisible(false);
    var peak=Math.max(this.peakStickX,this.peakStickY);
    var speed=this._estimatePlayerAngularSpeed(); // 固定增益下的场景转速 = 玩家全推可达转速
    var res=AimScene.computeCalibration(peak,speed,this._calibDuration);
    if(this._calibPrevSens!==undefined&&this._calibPrevSens!==null){this.gamepadSens=this._calibPrevSens;this._calibPrevSens=null;}
    this.calibrationResult=res;
    if(this.onComplete)this.onComplete({calibration:res});
  }
  /**
   * ★ 纯函数: 由「峰值推幅 + 固定增益下的实测场景转速」算出全推能力与可靠性。
   * 不依赖玩家当前游戏灵敏度 → 消除"设得越高、推荐越高"的自证循环。
   * @returns {{omegaFullPush:number|null, omegaFullPushNormalized:number|null, peakStick:number, gain:number, duration:number, reliability:string, note:string}}
   */
  static computeCalibration(peakStick, sceneSpeed, duration){
    var gain=AimScene.CALIB_GAIN;
    var peak=Math.max(0,Math.min(1,Number(peakStick)||0));
    var speed=(sceneSpeed!==null&&isFinite(sceneSpeed)&&sceneSpeed>0)?Number(sceneSpeed):null;
    // 推幅不足时按 85% 下限归一化, 避免"没推满"被直接当成"能力就这么低"
    var norm=speed===null?null:parseFloat((speed/Math.max(peak,0.85)).toFixed(4));
    var reliability=peak>=0.9?'high':(peak>=0.6?'medium':'low');
    var note=peak>=0.9?'推满了, 校准可用'
      :(peak>=0.6?'推幅只有 '+(peak*100).toFixed(0)+'%, 已按 85% 归一化, 建议推到底重测'
        :'推幅仅 '+(peak*100).toFixed(0)+'%, 校准不可靠, 请把摇杆推到底转 360°');
    return {omegaFullPush:speed,omegaFullPushNormalized:norm,peakStick:parseFloat(peak.toFixed(3)),gain:gain,duration:duration,reliability:reliability,note:note};
  }
  destroy(){
    this._destroyed=true;
    // ★ 停止渲染循环: 此前 destroy() 只 dispose, RAF 仍在每帧对已摘除的 canvas 调 render
    if(this._rafId!==null){if(typeof cancelAnimationFrame==='function')cancelAnimationFrame(this._rafId);this._rafId=null;}
    this.running=false;this.initialized=false;this._clear();
    if(this._calibRetryTimer){clearTimeout(this._calibRetryTimer);this._calibRetryTimer=null;}
    if(this._initRetryTimer){clearTimeout(this._initRetryTimer);this._initRetryTimer=null;}
    // ★ 解绑 document 级监听(此前从不移除, 每测一次泄漏 4 个监听 + 一套闭包)
    var h=this._handlers;
    if(h){
      if(this.renderer&&this.renderer.domElement&&this.renderer.domElement.removeEventListener)this.renderer.domElement.removeEventListener('click',h.click);
      document.removeEventListener('pointerlockchange',h.lock);
      document.removeEventListener('pointermove',h.move);
      document.removeEventListener('mousedown',h.down);
      document.removeEventListener('contextmenu',h.ctx);
      this._handlers=null;
    }
    if(this.renderer){this.renderer.dispose();/* ★ 只移除 canvas, 保留覆盖层 DOM(与 init 对称, 支持第二轮测试) */for(var c0=this.container.children.length-1;c0>=0;c0--){if(this.container.children[c0].tagName==='CANVAS')this.container.removeChild(this.container.children[c0]);}}
    if(this._resizeHandler)window.removeEventListener('resize',this._resizeHandler);
    if(this.renderer&&document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();
  }
}
AimScene.CALIB_GAIN=6.5; // 校准固定增益: 线性4 全推转速(rad/s), 与玩家当前灵敏度无关
window.AimScene=AimScene;
