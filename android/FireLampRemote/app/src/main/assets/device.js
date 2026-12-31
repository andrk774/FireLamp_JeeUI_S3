(function (root) {
  'use strict';

  const controls = new WeakMap();
  const profiles = new WeakMap();
  function check(ok, message) {
    if (!ok) throw new Error(message || 'Неверный ответ устройства');
  }
  function integer(n, max) {
    return Number.isInteger(n) && n >= 0 && n <= max;
  }
  function color(s) {
    check(typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s), 'Нужен цвет #RRGGBB');
    return s.slice(1).toLowerCase();
  }
  function parse(raw) {
    try { return JSON.parse(raw); }
    catch (e) { throw new Error('Устройство вернуло некорректный JSON'); }
  }
  function transport(p, request) {
    check(p && (p.kind === 'fire' || p.kind === 'legacy'), 'Неизвестный тип устройства');
    check(typeof p.base === 'string' && /^https?:\/\/[\d.]+(?::\d+)?\/?$/.test(p.base), 'Проверьте адрес устройства');
    // LocalHttp validates the private address and replaces the literal token natively.
    const base = p.base.replace(/\/$/, '') + (p.kind === 'legacy' ? '/{token}' : '');
    const {id,kind,base:address}=p;
    const guard=()=>check(p.base===address && p.kind===kind && p.id===id,'Адрес проекта изменился');
    return async function (path, payload) {
      guard();
      const method = payload === undefined ? 'GET' : p.kind === 'fire' ? 'POST' : 'PUT';
      const form = method==='POST' && (path==='/cmd'||path==='/config');
      const body = form ? new URLSearchParams(payload).toString() : method==='GET' ? '' : JSON.stringify(payload);
      const raw = await request(method, base + path, body, form || isMini(p) ? '' : id);
      guard();
      if (method === 'PUT' && !raw.trim()) return;
      return parse(raw);
    };
  }

  // Mini publishes one native snapshot. It has no WLED or Studio endpoints.
  const balanceName = 'Световой балансир';
  const miniNames = new Map([['fire2012','Огонь'], ['warm','Тёплый'], ['rainbow','Радуга'],
                             ['ocean','Океан'], ['aurora','Сияние'], ['balance',balanceName]]);
  // Expected pins are the Mini firmware defaults, not a guess from the project name.
  const miniBoards = Object.freeze([
    {name:'D1 mini, R1/R2, NodeMCU',chip:'ESP8266',flashMB:4,ledPin:13,buttonPin:0,sda:4,scl:5},
    {name:'D1 mini Lite',chip:'ESP8285',flashMB:1,ledPin:13,buttonPin:0,sda:4,scl:5},
    {name:'D1 mini Pro',chip:'ESP8266',flashMB:16,ledPin:13,buttonPin:0,sda:4,scl:5},
    {name:'LOLIN C3 Mini',chip:'ESP32-C3',flashMB:4,ledPin:4,buttonPin:9,sda:8,scl:10},
    {name:'LOLIN S2 Mini',chip:'ESP32-S2',flashMB:4,ledPin:11,buttonPin:0,sda:33,scl:35}
  ].map(Object.freeze));
  const miniProfiles = new WeakMap();
  function miniInfo(p) {
    const item = miniProfiles.get(p);
    return item && item.base===p.base && item.id===p.id && p.kind==='fire' ? item.info : null;
  }
  function isMini(p) { return !!miniInfo(p); }
  function miniSnapshot(s) {
    check(s?.profile === 'FireLamp Mini' && typeof s.pwr === 'boolean' &&
          integer(s.bright,255) && s.bright>0 && s.brtscale===255 && integer(s.sleep,180) &&
          Array.isArray(s.effects) && s.effects.length>0 && s.effects.length<=32 &&
          s.effects.every(name=>typeof name==='string' && /^[a-zA-Z0-9_-]{1,32}$/.test(name)) &&
          new Set(s.effects).size===s.effects.length && integer(s.effect,s.effects.length-1) &&
          s.effects[s.effect]===s.effect_lbl && integer(s.count,120) && s.count>0 &&
          integer(s.max,120) && s.max>=s.count && typeof s.oled==='boolean',
          'Проверьте версию прошивки FireLamp Mini');
    // Mini 1.0 only shipped for ESP8266 with 4 MB and had no chip metadata.
    const legacy = s.fw==='Mini 1.0' && s.chip===undefined && s.flashMB===undefined;
    const board = legacy ? miniBoards[0] : miniBoards.find(b=>s.chip===b.chip && s.flashMB===b.flashMB);
    check(board && s.ledPin===board.ledPin && (s.buttonPin===undefined || s.buttonPin===board.buttonPin)
          && (s.flashOK===undefined || typeof s.flashOK==='boolean'), 'Проверьте профиль и контакты Mini');
    const info = {board,chip:board.chip,flashMB:board.flashMB,ledPin:board.ledPin,
                  buttonPin:board.buttonPin,flashOK:s.flashOK!==false};
    for (const k of ['profile','fw','bright','brtscale','count','max','oled','addr','sda','scl',
                     'limited','drive','connected','mqtt','setup','host','port','prefix','ssid','user','ip']) {
      if (['string','number','boolean'].includes(typeof s[k])) info[k]=s[k];
    }
    info.effects=s.effects.slice();
    info.width=s.count;info.height=1;
    info.current_limited=s.limited===true;
    return {state:{on:s.pwr,bri:s.bright,fx:s.effect,sleep:s.sleep},info};
  }
  function rememberMini(p,s) {
    const {state,info}=miniSnapshot(s);
    controls.delete(p);
    profiles.delete(p);
    miniProfiles.set(p,{base:p.base,id:p.id,info});
    return state;
  }
  async function writeMini(p,send,key,value,limit,preview) {
    const info=miniInfo(p), fields={};
    const invalid='Значение вне диапазона Mini';
    let level;
    switch(key) {
      case 'on':
        check(typeof value==='boolean'||integer(value,1),invalid);
        fields[value?'on':'off']=1;
        if(value) {
          level=firstLevel(p,limit,preview);
          check(level!==0,'Предел ниже первого шага яркости лампы');
          if(level!==undefined)fields.bright=level;
        }
        break;
      case 'bri':
        check(integer(value,255),invalid);
        if(!value)fields.off=1;else fields.bright=value;
        break;
      case 'fx':
        check(integer(value,info.effects.length-1),invalid);
        fields.effect=info.effects[value];
        break;
      case 'sleep':
        check(integer(value,180),'Таймер Mini работает от 1 до 180 минут. Ноль отменяет таймер.');
        fields.sleep=value;
        break;
      default: throw new Error('Эта команда недоступна на FireLamp Mini');
    }
    rememberMini(p,await send('/cmd',fields));
    return level;
  }
  function miniSetup(p,info=miniInfo(p)) {
    return /^http:\/\/192\.168\.4\.1(?::80)?\/?$/.test(p.base) &&
      info?.setup===true && info.flashOK && info.ip==='192.168.4.1';
  }
  async function configureMini(p,request,options) {
    const send=transport(p,request),info=miniInfo(p);
    check(info,'Сначала подключите FireLamp Mini');
    check(info.flashOK,'Проверьте объём памяти и прошивку Mini');
    const valid=(s,n)=>typeof s==='string'&&!/[\x00-\x1f\x7f]/.test(s)&&new TextEncoder().encode(s).length<=n;
    if('count' in options) {
      const count=options.count;
      check(integer(count,info.max)&&count>0,'Укажите от 1 до '+info.max+' светодиодов');
      const result=await send('/config',{count});
      check(result?.count===count,'Лампа не подтвердила длину ленты');
      return rememberMini(p,result);
    }
    // Credentials must only go to the local setup AP. Recheck before sending
    // them since the phone may have switched networks while the form was open.
    const hint='Подключитесь к точке доступа Mini и откройте 192.168.4.1';
    check(miniSetup(p,info),hint);
    let fields;
    if('ssid' in options) {
      const {ssid,pass}=options;
      check(valid(ssid,32)&&ssid.length>0,'Имя сети должно занимать от 1 до 32 байт');
      check(valid(pass,63)&&new TextEncoder().encode(pass).length>=8,'Пароль Wi-Fi должен занимать от 8 до 63 байт');
      fields={ssid,pass};
    } else {
      const {host,port,user,prefix,password}=options;
      check(valid(host,63)&&(!host||/^[a-z0-9.-]+$/i.test(host)),'Укажите адрес брокера без протокола');
      fields={host};
      if(host) {
        check(integer(port,65535)&&port>0,'Порт MQTT от 1 до 65535');
        check(valid(user,32)&&valid(password,64)&&(!password||user),'Проверьте имя и пароль MQTT');
        check(valid(prefix,48)&&/^([a-z0-9-]+\/)+$/i.test(prefix),'Проверьте префикс MQTT, например firelamp/main/');
        Object.assign(fields,{port,user,prefix});
        if(password)fields.password=password;
      }
    }
    const fresh=miniSnapshot(await send('/state')).info;
    check(miniSetup(p,fresh)&&fresh.board===info.board&&miniInfo(p)===info,hint);
    const result=await send('/config',fields);
    check(result?.ok===true&&result.restart===true,'Лампа не подтвердила настройку');
    return {restart:true};
  }

  // Native ids and WLED catalogue indexes are different. Never use seg.sx, ix or
  // col for a single segment, as those are compatibility placeholders.
  async function readFire(p, send, forCopy) {
    const native = await send('/state');
    if (native?.profile==='FireLamp Mini') return rememberMini(p,native);
    miniProfiles.delete(p);
    const wled = await send('/json/state');
    check(native && typeof native.profile === 'string' && wled && typeof wled.on === 'boolean' &&
          integer(wled.bri, 255) && wled.nl && typeof wled.nl.on === 'boolean' &&
          integer(wled.nl.dur, 1440) && Array.isArray(wled.seg) && wled.seg.length);
    const state = {on:wled.on, bri:wled.bri, sleep:wled.nl.on ? wled.nl.dur : 0};
    if (wled.seg.length === 1) {
      check(wled.seg[0] && integer(wled.seg[0].fx, 65535));
      state.fx = wled.seg[0].fx;
    }
    const pro = native.profile === 'FireLamp Pro' && native.studio === 1;
    const cache = {base:p.base, id:p.id, pro:pro, effect:native.effect};
    if (pro) {
      state.color = native.show12 === 7 && integer(native.showRGB, 0xffffff)
        ? '#' + native.showRGB.toString(16).padStart(6, '0') : null;
      if (state.fx !== undefined && !native.drawing && !native.show12 &&
          (forCopy || (p.widgets || []).some(w => w.key === 'sx' || w.key === 'ix'))) {
        // Optional discovery for group copy must not hide power/brightness on older Pro builds.
        const info = forCopy ? await send('/bridge/info').catch(() => null) : await send('/bridge/info');
        if (info && info.ready && integer(info.effect, 0xffffffff) && info.effect === native.effect &&
            Array.isArray(info.controls)) {
          info.controls.forEach((c, idx) => {
            if (!c || c.type !== 0 || c.id !== idx || !Number.isInteger(c.min) ||
                !Number.isInteger(c.max) || !Number.isInteger(c.value) ||
                c.min >= c.max || c.value < c.min || c.value > c.max) return;
            if (typeof c.label !== 'string') return;
            const label = c.label.trim();
            const key = /^(speed|скорость)$/i.test(label) ? 'sx' :
              /^(scale|масштаб|intensity|интенсивность)$/i.test(label) ? 'ix' : '';
            if (!key) return;
            if (cache[key]) cache[key+'Duplicate'] = true;
            cache[key] = c;
            state[key] = Math.round((c.value - c.min) * 255 / (c.max - c.min));
          });
        }
      }
    }
    profiles.set(p, Object.fromEntries(['profile','fw','studio','clock_s','clockSynced','utcOffsetMin','uiInstalled','uiExpected',
      'mic','width','height','bright','brtscale','engine_bri','current_limited'].map(k=>[k,native[k]])));
    controls.set(p, cache);
    return state;
  }

  // /json/state rescales 0..255 to the lamp's brightness steps and back.
  // Pick a step that cannot round above the percentage limit.
  function scale(p) {
    const n = profiles.get(p)?.brtscale;
    return integer(n,255) && n > 0 ? n : 255;
  }
  function ceiling(p, percent) {
    check(integer(percent,100), 'Проверьте предел яркости');
    const n = scale(p);
    return Math.min(Math.floor(percent*255/100), Math.round(Math.floor(percent*n/100)*255/n));
  }
  function sameBrightness(p, sent, received) {
    const n = scale(p);
    return sent === received || Math.round(Math.round(sent*n/255)*255/n) === received;
  }
  function firstLevel(p, limit=100, preview) {
    if (integer(p.firstLimit,100) && p.firstLimit > 0) return ceiling(p, Math.min(limit,p.firstLimit));
    // A group switch-on must not inherit a different controller's brightness
    // set between review and send. Never increase the previewed brightness.
    if (preview !== undefined) {
      check(integer(preview,255), 'Проверьте яркость группы');
      return Math.min(preview,ceiling(p,limit));
    }
  }

  async function setControl(send, effect, c, target) {
    const result = await send('/studio', {
      op:'set', id:effect, idx:c.id, previous:c.value, value:target
    });
    check(result && !result.error && Array.isArray(result.controls));
    c.value = target;
  }

  // Keep native steps, including ranges wider than the dashboard's 0..255 scale.
  // Bind both the confirmation and any retry to the reviewed target and previous value.
  function controlCopy(from, to, key) {
    if (key !== 'sx' && key !== 'ix') return null;
    function native(p) {
      const m = controls.get(p);
      if (!m?.pro || m.id !== p.id || m.base !== p.base || !m[key] || m[key+'Duplicate']) return null;
      const c = m[key];
      return {...c, effect:m.effect, intensity:/^(intensity|интенсивность)$/i.test(c.label.trim())};
    }
    const source = native(from), dest = native(to);
    const compatible = c => c && c.effect === source.effect && c.id === source.id &&
      c.intensity === source.intensity && c.min === source.min && c.max === source.max;
    if (!source || !compatible(dest)) return null;
    return {
      previous:dest.value, value:source.value,
      async write(request) {
        const current = native(to);
        check(compatible(current) && current.value === dest.value, 'Проверьте эффект заново');
        await setControl(transport(to,request),dest.effect,current,source.value);
        controls.delete(to);
      },
      confirmed() {
        const current = native(to);
        return !!compatible(current) && current.value === source.value;
      }
    };
  }

  async function writeFire(p, send, key, value, limit, preview) {
    if (isMini(p)) return writeMini(p,send,key,value,limit,preview);
    const cached = controls.get(p);
    const meta = cached && cached.base === p.base && cached.id === p.id ? cached : null;
    const command = {v:false};
    const invalid = 'Значение вне диапазона';
    switch (key) {
      case 'on':
        check(typeof value === 'boolean' || integer(value, 1), invalid);
        command.on = Boolean(value);
        if (command.on) {
          const level = firstLevel(p,limit,preview);
          check(level !== 0, 'Предел ниже первого шага яркости лампы');
          if (level !== undefined) command.bri = level;
        }
        break;
      case 'bri':
        check(integer(value, 255), invalid);
        command.bri = value;
        break;
      case 'sleep':
        check(integer(value, 1440), invalid);
        command.nl = {on:value > 0, dur:value};
        break;
      case 'fx':
        check(integer(value, 65535), invalid);
        command.seg = [{fx:value}];
        break;
      case 'color': {
        check(!meta || meta.pro, 'Выбор цвета доступен в FireLamp Pro');
        const result = await send('/studio', {
          op:'show', mode:7, variant:0, period:100, hold:10, reverse:false, color:color(value)
        });
        check(result && typeof result === 'object' && !Array.isArray(result) && !result.error);
        controls.delete(p);
        return;
      }
      case 'sx':
      case 'ix': {
        check(integer(value, 255), invalid);
        const c = meta && meta[key];
        check(c, 'Обновите параметры эффекта');
        const target = c.min + Math.round(value * (c.max - c.min) / 255);
        return setControl(send,meta.effect,c,target);
      }
      default: throw new Error('Неизвестная команда лампы');
    }
    const result = await send('/json/state', command);
    check(result && result.success === true, 'Лампа не подтвердила команду');
    if (key === 'fx' || key === 'on') controls.delete(p);
    if (key === 'on') return command.bri;
  }

  function pin(key) {
    check(typeof key === 'string' && /^V(0|[1-9]\d{0,2})$/.test(key) && +key.slice(1) <= 255,
          'Нужен виртуальный пин V0–V255');
    return key;
  }
  function number(v) {
    check(typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''));
    const n = Number(v);
    check(Number.isFinite(n));
    return n;
  }
  function decodePin(data, type) {
    check(Array.isArray(data));
    if (!data.length || (data.length === 1 && (data[0] === '' || data[0] === null))) return null;
    if (type === 'color') {
      check(data.length === 3);
      return '#' + data.map(v => {
        const n = number(v);
        check(integer(n, 255));
        return n.toString(16).padStart(2, '0');
      }).join('');
    }
    check(data.length === 1);
    if (type === 'player' || type === 'text') return String(data[0]);
    const n = number(data[0]);
    check(type !== 'switch' || integer(n, 1));
    return n;
  }
  async function readLegacy(p, send) {
    const online = await send('/isHardwareConnected');
    if (online === false) {
      const error = new Error('Устройство не в сети');
      error.code = 'OFFLINE';
      throw error;
    }
    check(online === true);
    const result = {};
    for (const widget of p.widgets || []) {
      const key = pin(widget.key);
      if (Object.prototype.hasOwnProperty.call(result, key)) continue;
      try {
        result[key] = decodePin(await send('/get/' + key), widget.type);
      } catch (e) {
        // Legacy 0.41.17 returns 400 when a valid pin has no stored value.
        if (e && (e.status === 400 || /\bHTTP 400\b/.test(e.message))) result[key] = null;
        else throw e;
      }
    }
    return result;
  }
  async function writeLegacy(p, send, key, value) {
    pin(key);
    const widget = (p.widgets || []).find(w => w.key === key);
    check(widget && ['slider','switch','color','player','text'].includes(widget.type), 'Запись в этот пин недоступна');
    let data;
    if (widget.type === 'player') {
      check(['play','stop','prev','next'].includes(value), 'Неизвестная команда');
      data = [value];
    } else if (widget.type === 'text') {
      check(typeof value === 'string' && value.trim() && value.length <= 60, 'Введите текст до 60 символов');
      data = [value];
    } else if (widget.type === 'color') {
      data = color(value).match(/../g).map(pair => String(parseInt(pair, 16)));
    } else if (widget.type === 'switch') {
      check(typeof value === 'boolean' || integer(value, 1), 'Для переключателя нужны 0 или 1');
      data = [value ? '1' : '0'];
    } else {
      check(Number.isFinite(value) && !(value < widget.min || value > widget.max), 'Значение вне диапазона');
      data = [String(value)];
    }
    await send('/update/' + key, data);
  }

  async function read(p, request, forCopy=false) {
    const send = transport(p, request);
    return p.kind === 'fire' ? readFire(p, send, forCopy) : readLegacy(p, send);
  }
  async function write(p, key, value, request, limit, preview) {
    const send = transport(p, request);
    return p.kind === 'fire' ? writeFire(p, send, key, value, limit, preview) : writeLegacy(p, send, key, value);
  }
  function miniEffects(p) {
    return (miniInfo(p)?.effects || []).map(name=>miniNames.get(name)||name);
  }
  async function effects(p, request) {
    if (p.kind === 'legacy') return [];
    if (isMini(p)) return miniEffects(p);
    const names = await transport(p, request)('/json/eff');
    check(Array.isArray(names) && names.every(n => typeof n === 'string'));
    return names.map(name=>name==='balance'?balanceName:name);
  }
  async function tvInfo(p, request) {
    check(p.kind === 'fire', 'Для подсветки нужен FireLamp');
    const send = transport(p, request);
    if (isMini(p)) return {count:miniInfo(p).count,realtime:false};
    const info = await send('/json/info');
    check(info && info.leds && integer(info.leds.count, 0xffffffff));
    let realtime = false;
    try {
      // The WLED live flag means a stream is active, not that a receiver exists.
      const bridge = await send('/bridge/info');
      realtime = !!bridge && bridge.realtime === true;
    } catch (e) {
      if (!e || (e.status !== 404 && !/\bHTTP 404\b/.test(e.message))) throw e;
    }
    return {count:info.leds.count, realtime};
  }
  // Only try values that round-trip through the phone's 0..255 scale.
  // One native step is enough to tell a real write from a successful HTTP echo.
  function trialStep(p,key,state) {
    const cached=controls.get(p),bri=key==='bri',c=cached?.[key];
    check(bri||(['sx','ix'].includes(key)&&c),'Регулятор недоступен');
    const span=bri?scale(p):c.max-c.min;
    const before=state[key],raw=bri?Math.round(before*span/255):c.value-c.min;
    const next=raw>0?raw-1:raw+1;
    const step=Math.round(next*255/span);
    check(integer(before,255)&&integer(step,255)&&before!==step&&(!bri||next>0)&&
      Math.round(before*span/255)===raw&&Math.round(step*span/255)===next,
      'Нет безопасного шага. Измените исходное значение или снимите отметку.');
    // A new effect can reuse the same slider name with different bounds.
    const compatible=()=>{
      if(bri)return scale(p)===span;
      const meta=controls.get(p),actual=meta?.[key];
      return actual&&meta.effect===cached.effect&&actual.id===c.id&&actual.min===c.min&&actual.max===c.max;
    };
    return {key,before,step,compatible};
  }
  root.Device = Object.freeze({read, effects, balanceName, miniEffects, write, controlCopy, tvInfo, ceiling, sameBrightness, firstLevel, trialStep, isMini, miniSetup, configureMini, miniSnapshot, miniBoards, profile:p=>miniInfo(p)||profiles.get(p)||{}});
})(typeof window === 'undefined' ? globalThis : window);
