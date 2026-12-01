'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const form = byId('settings');
  const fields = byId('fields');
  const result = byId('result');
  let csrf = '', loaded = false, saving = false, messageId = 0, ackBusy = false, mqttLoaded = false, mqttSaving = false, mqttWritable = false;
  let rotationLoaded = false, rotationSaving = false, rotationWritable = false;
  let otaMaxBytes = 0, uploading = false, rebootSession = '';
  const contentPages = ['indoor','temperature','humidity','outdoor','comparison'];
  let weatherLoaded = false, weatherSaving = false, weatherWritable = false;
  const notice = (text, state = '') => { result.textContent = text; result.className = state; };
  async function request(path, options = {}, timeoutMs = 8000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', ...options, signal: controller.signal});
      if (response.status === 401) throw new Error('登录已失效，请刷新页面并重新登录。');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '设备暂时无法处理请求。');
      return data;
    } finally { clearTimeout(timeout); }
  }
  function passwordMode() {
    const replacing = byId('password-mode').value === 'replace';
    byId('password-field').hidden = !replacing;
    byId('password').required = replacing;
    byId('password').disabled = !replacing;
  }
  function mqttSecretMode(key) {
    const replacing = byId(`mqtt-${key}-mode`).value === 'replace';
    byId(`mqtt-${key}-field`).hidden = !replacing;
    byId(`mqtt-${key}`).disabled = !replacing;
    byId(`mqtt-${key}`).required = replacing;
  }
  function loadMqtt(mqtt) {
    for (const key of ['host','port','topic','username']) byId(`mqtt-${key}`).value = String(mqtt[key]);
    byId('mqtt-enabled').value = mqtt.enabled ? '1' : '0';
    byId('mqtt-tls').value = mqtt.tls ? '1' : '0';
    for (const [key, isSet] of [['client-id',mqtt.clientIdSet],['password',mqtt.passwordSet]]) {
      byId(`mqtt-${key}`).value = '';
      byId(`mqtt-${key}-mode`).value = isSet ? 'keep' : 'clear';
      byId(`mqtt-${key}-note`).textContent = isSet ? '已保存；为保护凭据，不回显。' : '尚未保存。';
      mqttSecretMode(key);
    }
    mqttLoaded = true;
  }
  function showState(state) {
    csrf = state.csrf;
    otaMaxBytes = Number(state.otaMaxBytes) || 0;
    byId('ota-form').hidden = !otaMaxBytes;
    if (rebootSession && csrf && csrf !== rebootSession) {
      rebootSession = '';
      byId('ota-result').textContent = '设备已重启，管理页已重新连接。';
      byId('ota-fields').disabled = false;
      byId('ota-form').reset();
    }
    showWeather(state);
    rotationWritable = Boolean(state.storageReady);
    if (!rotationLoaded && state.rotation) {
      for (const [index, page] of contentPages.entries()) byId(`page-${page}`).checked = Boolean(state.rotation.pages & (1 << (index + 1)));
      byId('rotation-hold').value = String(state.rotation.hold);
      rotationLoaded = true;
    }
    if (!rotationSaving) byId('rotation-fields').disabled = !rotationWritable || !rotationLoaded;
    const pageLabels = {indoor:'室内温湿度',temperature:'独立温度',humidity:'独立湿度',outdoor:'室外天气',comparison:'室内外对比'};
    byId('rotation-status').textContent = `${pageLabels[state.contentPage] || '等待设备'}${state.rotationPaused ? ' · 已暂停' : ''}`;
    if (!mqttLoaded && state.mqtt) loadMqtt(state.mqtt);
    mqttWritable = Boolean(state.storageReady);
    if (!mqttSaving) byId('mqtt-fields').disabled = !state.storageReady || !mqttLoaded;
    const mqttLabels = {disabled:'MQTT 未配置', invalid:'MQTT 配置无效', waiting_wifi:'等待 Wi-Fi 连接', waiting_time:'等待校时后建立安全连接', connecting:'正在连接消息服务器', online:'消息服务已连接', retrying:'消息连接失败，稍后自动重试', unavailable:'消息服务不可用'};
    byId('mqtt-status').textContent = mqttLabels[state.mqttState] || 'MQTT 未配置';
    messageId = Number(state.messageId) || 0;
    byId('ack-message').disabled = ackBusy || !state.messageVisible || !messageId;
    const messageLevel = {1:'普通',2:'重要',3:'严重'}[state.messageLevel];
    byId('message-status').textContent = `${messageLevel ? `当前：${messageLevel} · ` : ''}未确认 ${Number(state.messageCount) || 0} 条 · 拒收 ${Number(state.messagesDropped) || 0} 条 · 淘汰旧消息 ${Number(state.messagesEvicted) || 0} 条 · 合并重复 ${Number(state.messagesDuplicate) || 0} 条`;

    byId('connection').textContent = state.connected ? '网络已连接 · 设置可随时调整' : state.setupActive ? '配网热点已开启 · 等待连接家庭网络' : '网络离线 · 时钟继续运行';
    byId('network-label').textContent = state.connected ? 'ONLINE' : 'OFFLINE';
    const center = byId('control-center');
    if (center && state.w4home === null) center.hidden = true;
    else if (center) {
      const phases = {waiting_network:'等待网络', waiting_time:'等待校时', enrolling:'接入中', syncing:'同步中', ready:'接入完成', retrying:'暂时无法连接，稍后自动重试', recovery:'认证或设备状态被拒绝，请联系管理员', binding_error:'服务绑定不匹配，请通过本地维护恢复', storage_error:'身份存储异常，请通过本地维护恢复'};
      center.textContent = `控制中心 · ${phases[state.w4home?.state] || '等待连接'}`;
    }
    byId('clock').textContent = state.clock || '--:--:--';
    byId('temperature').textContent = state.temperature === null ? '—' : `${state.temperature.toFixed(1)}°C`;
    byId('humidity').textContent = state.humidity === null ? '—' : `${state.humidity.toFixed(1)}%`;
    byId('sensor-note').textContent = !state.sensorEnabled ? '温湿度传感器未启用' : state.temperature === null ? '等待 AHT10 首次有效读数' : state.sampleFresh ? 'AHT10 / 数据正常' : '读取暂不可用，显示最近有效数据';
    if (state.sensorEnabled && state.sensor && state.sensor.error) {
      const errors = {1:'I²C 写入失败',2:'状态读取失败',3:'校准失败',4:'测量忙超时',5:'测量读取失败',6:'传感器返回空测量帧',7:'测量值超范围',8:'I²C 总线恢复失败'};
      byId('sensor-note').textContent = `${errors[state.sensor.error] || '传感器读取失败'} · 连续失败 ${Number(state.sensor.consecutiveFailures) || 0} 次 · 恢复尝试 ${Number(state.sensor.recoveries) || 0} 次${state.temperature === null ? ' · 暂无有效读数' : ' · 保留最近有效数据'}`;
    }
    byId('address').textContent = `IP ${state.ip || '192.168.4.1（热点）'}`;
    const minutes = Math.floor(state.uptime / 60);
    byId('uptime').textContent = `运行 ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    if (!loaded) {
      byId('ssid').value = state.ssid;
      byId('brightness').value = String(Math.min(3, state.brightness));
      byId('sleep').value = String(state.sleepMinutes ?? 60);
      byId('offset').value = String(state.offset);
      byId('ntp').value = state.ntp;
      byId('password-mode').value = state.ssid ? 'keep' : 'replace';
      passwordMode(); loaded = true;
    }
    if (!saving) fields.disabled = !state.storageReady;
    if (!state.storageReady) notice('设备存储不可用，当前无法保存设置。', 'error');
  }
  async function poll() {
    try { if (!uploading) showState(await request('/api/state')); }
    catch (error) {
      byId('connection').textContent = '暂时无法连接设备；切换网络后请打开设备的新地址。';
      byId('network-label').textContent = 'UNREACHABLE';
      byId('ack-message').disabled = true; messageId = 0;
      byId('sensor-note').textContent = '连接中断，显示最近读取的状态';
      byId('weather-status').textContent = '设备连接中断，天气数值为上次读取';
      if (!loaded) notice(error.message, 'error');
    } finally { setTimeout(poll, 3000); }
  }
  byId('ota-form').addEventListener('submit', async event => {
    event.preventDefault();
    const file = byId('ota-file').files[0];
    if (uploading || rebootSession || !otaMaxBytes || !csrf || !file) return;
    const result = byId('ota-result');
    if (!file.size || file.size > otaMaxBytes) {
      result.textContent = `请选择非空固件，最大 ${otaMaxBytes} 字节。`;
      return;
    }
    uploading = true;
    byId('ota-fields').disabled = true;
    result.textContent = '正在上传并校验固件，请保持设备供电。';
    try {
      await request('/api/firmware', {method:'POST', headers:{
        'Content-Type':'application/octet-stream', 'X-CSRF-Token':csrf}, body:file}, 135000);
      rebootSession = csrf;
      result.textContent = '固件校验通过，等待设备重启并重新连接…';
    } catch (error) {
      result.textContent = error.name === 'AbortError' || error instanceof TypeError
        ? '未收到更新结果，请在设备重新上线后核对，再决定是否重试。' : error.message;
    } finally {
      uploading = false;
      byId('ota-fields').disabled = Boolean(rebootSession);
    }
  });
  byId('ack-message').addEventListener('click', async () => {
    if (ackBusy || !messageId) return;
    const id = messageId;
    ackBusy = true; byId('ack-message').disabled = true; byId('ack-result').className = '';
    try {
      await request('/api/messages/ack', {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded', 'X-CSRF-Token':csrf}, body:new URLSearchParams({id:String(id)})});
      byId('ack-result').textContent = '确认请求已提交，请以屏幕反馈和未确认数量为准。';
    } catch (error) {
      byId('ack-result').textContent = error.name === 'AbortError' ? '未收到确认结果，请等待状态刷新后再核对。' : error.message;
      byId('ack-result').className = 'error';
    } finally { ackBusy = false; }
  });
  byId('password-mode').addEventListener('change', passwordMode);
  byId('toggle-password').addEventListener('click', () => {
    const show = byId('password').type === 'password';
    byId('password').type = show ? 'text' : 'password';
    byId('toggle-password').textContent = show ? '隐藏' : '显示';
    byId('toggle-password').setAttribute('aria-pressed', String(show));
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !loaded || !form.reportValidity()) return;
    if (new TextEncoder().encode(byId('ssid').value).length > 32) { notice('Wi-Fi 名称超过 32 字节，请缩短后重试。', 'error'); return; }
    const mode = byId('password-mode').value;
    const body = new URLSearchParams({ssid: byId('ssid').value, password_mode: mode,
      password: mode === 'replace' ? byId('password').value : '', brightness: byId('brightness').value,
      offset: byId('offset').value, ntp: byId('ntp').value, sleep: byId('sleep').value});
    saving = true; fields.disabled = true; byId('save').textContent = '正在保存…'; notice('正在写入设备，请稍候。');
    try {
      await request('/api/settings', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRF-Token': csrf}, body});
      byId('password').value = ''; byId('password-mode').value = 'keep'; passwordMode();
      notice('已保存。若更换了网络，设备正在尝试连接；连接失败后会重新开放配网热点。', 'success');
    } catch (error) {
      notice(error.name === 'AbortError' ? '未收到保存结果。请重新连接设备并刷新页面，核对配置后再操作。' : error.message, 'error');
    } finally {
      saving = false; fields.disabled = false; byId('save').textContent = '保存并应用 ↗';
    }
  });
  for (const key of ['client-id','password']) byId(`mqtt-${key}-mode`).addEventListener('change', () => mqttSecretMode(key));
  byId('mqtt-settings').addEventListener('submit', async event => {
    event.preventDefault();
    const mqttForm = byId('mqtt-settings'), mqttResult = byId('mqtt-result');
    const notify = (text, state = '') => { mqttResult.textContent = text; mqttResult.className = state; };
    if (mqttSaving || !mqttLoaded || !mqttForm.reportValidity()) return;
    const clientMode = byId('mqtt-client-id-mode').value, passwordMode = byId('mqtt-password-mode').value;
    const values = {enabled:byId('mqtt-enabled').value, host:byId('mqtt-host').value, port:byId('mqtt-port').value,
      tls:byId('mqtt-tls').value, topic:byId('mqtt-topic').value, username:byId('mqtt-username').value,
      client_id_mode:clientMode, client_id:clientMode === 'replace' ? byId('mqtt-client-id').value : '',
      password_mode:passwordMode, password:passwordMode === 'replace' ? byId('mqtt-password').value : ''};
    for (const key of ['topic','username','client_id','password']) {
      if (new TextEncoder().encode(values[key]).length > 64) { notify('主题、用户名及凭据各最多 64 字节。', 'error'); return; }
    }
    const body = new URLSearchParams(values);
    mqttSaving = true; byId('mqtt-fields').disabled = true; byId('mqtt-save').textContent = '正在保存…';
    notify('正在保存消息设置。');
    try {
      await request('/api/mqtt', {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded','X-CSRF-Token':csrf}, body});
      // Clear secrets immediately; the next status read reloads canonical settings.
      byId('mqtt-client-id').value = ''; byId('mqtt-password').value = '';
      mqttLoaded = false;
      notify('已保存，消息连接将自动更新。连接状态以设备反馈为准。', 'success');
      try { showState(await request('/api/state')); }
      catch (_) { notify('已保存，但暂时无法刷新设备状态；稍后会自动重试。', 'success'); }
    } catch (error) {
      notify(error.name === 'AbortError' ? '未收到保存结果，请刷新页面核对消息配置后再操作。' : error.message, 'error');
    } finally {
      mqttSaving = false; byId('mqtt-fields').disabled = !mqttWritable || !mqttLoaded;
      byId('mqtt-save').textContent = '保存消息设置 ↗';
    }
  });
  byId('rotation-settings').addEventListener('submit', async event => {
    event.preventDefault();
    const rotationForm = byId('rotation-settings'), rotationResult = byId('rotation-result');
    const notify = (text, state = '') => { rotationResult.textContent = text; rotationResult.className = state; };
    if (rotationSaving || !rotationLoaded || !rotationForm.reportValidity()) return;
    let pages = 0;
    for (const [index, page] of contentPages.entries()) if (byId(`page-${page}`).checked) pages |= 1 << (index + 1);
    if (!pages) { notify('请至少选择一项显示内容。', 'error'); return; }
    const body = new URLSearchParams({pages:String(pages),hold:byId('rotation-hold').value});
    rotationSaving = true; byId('rotation-fields').disabled = true; byId('rotation-save').textContent = '正在保存…';
    notify('正在保存轮播设置。');
    try {
      await request('/api/rotation', {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-CSRF-Token':csrf},body});
      rotationLoaded = false;
      notify('已保存。普通显示将从所选第一项开始轮播。', 'success');
      try { showState(await request('/api/state')); }
      catch (_) { notify('已保存，但暂时无法刷新设备状态；稍后会自动重试。', 'success'); }
    } catch (error) {
      notify(error.name === 'AbortError' ? '未收到保存结果，请刷新页面核对轮播设置后再操作。' : error.message, 'error');
    } finally {
      rotationSaving = false; byId('rotation-fields').disabled = !rotationWritable || !rotationLoaded;
      byId('rotation-save').textContent = '保存轮播设置 ↗';
    }
  });
  function weatherSecretMode(key) {
    const replacing = byId(`weather-${key}-mode`).value === 'replace';
    byId(`weather-${key}-field`).hidden = !replacing;
    byId(`weather-${key}`).disabled = !replacing;
    byId(`weather-${key}`).required = replacing;
  }
  function showWeather(state) {
    weatherWritable = Boolean(state.storageReady);
    if (!weatherLoaded && state.weather) {
      const settings = state.weather;
      byId('weather-enabled').value = settings.enabled ? '1' : '0';
      byId('weather-location').value = settings.location;
      byId('weather-refresh').value = String(settings.refreshMinutes);
      for (const [key, set] of [['public',settings.publicKeySet],['private',settings.privateKeySet]]) {
        byId(`weather-${key}`).value = '';
        byId(`weather-${key}-mode`).value = set ? 'keep' : 'clear';
        byId(`weather-${key}-note`).textContent = set ? '已保存，不回显。' : '尚未保存。';
        weatherSecretMode(key);
      }
      weatherLoaded = true;
    }
    if (!weatherSaving) byId('weather-fields').disabled = !weatherWritable || !weatherLoaded;
    const outdoor = state.outdoor || {};
    const indoorValid = Number.isFinite(state.temperature), outdoorValid = Number.isFinite(outdoor.temperature);
    byId('indoor-comparison').textContent = indoorValid ? `${state.temperature.toFixed(1)}°C${state.sampleFresh ? '' : ' · 旧'}` : '—';
    byId('outdoor-temperature').textContent = outdoorValid ? `${outdoor.temperature.toFixed(1)}°C${outdoor.fresh ? '' : ' · 旧'}` : '—';
    byId('indoor-comparison-humidity').textContent = Number.isFinite(state.humidity) ? `湿度 ${state.humidity.toFixed(1)}%` : '湿度不可用';
    byId('outdoor-comparison-humidity').textContent = Number.isFinite(outdoor.humidity) ? `湿度 ${outdoor.humidity.toFixed(1)}%` : '湿度未提供';
    const labels = {disabled:'天气未配置',waiting_wifi:'等待 Wi-Fi',waiting_time:'等待校时后签名请求',fetching:'正在更新天气',online:'天气已更新',retrying:'天气请求失败，稍后重试',invalid_response:'天气返回数据无效，请核对 V3 产品权限和城市',auth_error:'天气鉴权失败，请核对公私钥和产品权限',rate_limited:'访问频率受限，稍后重试',unavailable:'天气服务不可用'};
    const errors = {AP010001:'天气请求参数错误',AP010002:'天气接口无访问权限',AP010003:'天气密钥错误',AP010004:'天气签名错误',AP010005:'天气接口不存在',AP010006:'该地点无访问权限',AP010010:'找不到天气地点，请使用城市拼音或纬度:经度',AP010011:'无法通过 IP 定位城市',AP010012:'天气服务已过期',AP010013:'天气访问余额不足',AP010014:'天气访问频率受限',AP100001:'该地点暂缺天气数据'};
    const detail = errors[outdoor.errorCode] || labels[outdoor.state] || '天气未配置';
    const diagnostic = outdoor.state !== 'online' && outdoor.httpStatus > 0 ? ` · HTTP ${outdoor.httpStatus}${outdoor.errorCode ? ` / ${outdoor.errorCode}` : ''}` : '';
    byId('weather-status').textContent = detail + diagnostic + (outdoorValid && !outdoor.fresh ? ' · 数据已过期' : '');
    const humidity = Number.isFinite(outdoor.humidity) ? `${outdoor.humidity.toFixed(1)}%` : '接口未提供';
    byId('weather-observation').textContent = outdoorValid ? `${outdoor.city || ''} · ${outdoor.text || ''} · 室外湿度 ${humidity} · 观测时间 ${(outdoor.updated || '').replace('T',' ')}` : '等待天气数据';
  }
  for (const key of ['public','private']) byId(`weather-${key}-mode`).addEventListener('change', () => weatherSecretMode(key));
  byId('weather-settings').addEventListener('submit', async event => {
    event.preventDefault();
    const form = byId('weather-settings'), result = byId('weather-result');
    const notify = (text, state = '') => { result.textContent = text; result.className = state; };
    if (weatherSaving || !weatherLoaded || !weatherWritable || !form.reportValidity()) return;
    const values = {enabled:byId('weather-enabled').value, location:byId('weather-location').value.trim(), refresh:byId('weather-refresh').value};
    for (const key of ['public','private']) {
      const mode = byId(`weather-${key}-mode`).value;
      values[`${key}_mode`] = mode;
      values[`${key}_key`] = mode === 'replace' ? byId(`weather-${key}`).value.trim() : '';
    }
    if (new TextEncoder().encode(values.location).length > 64) { notify('城市最多 64 字节。','error'); return; }
    weatherSaving = true; byId('weather-fields').disabled = true; byId('weather-save').textContent = '正在保存…';
    try {
      await request('/api/weather', {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-CSRF-Token':csrf},body:new URLSearchParams(values)});
      byId('weather-public').value = ''; byId('weather-private').value = ''; weatherLoaded = false;
      notify('已保存，设备将自动获取天气；请在轮播中选择室内外对比。','success');
      try { showState(await request('/api/state')); } catch (_) { notify('已保存，稍后自动刷新状态。','success'); }
    } catch (error) { notify(error.name === 'AbortError' ? '未收到保存结果，请刷新核对后重试。' : error.message,'error'); }
    finally { weatherSaving = false; byId('weather-fields').disabled = !weatherWritable || !weatherLoaded; byId('weather-save').textContent = '保存天气设置 ↗'; }
  });
  poll();
})();
