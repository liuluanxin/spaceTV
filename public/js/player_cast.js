let castDevices = [];
let castActive = false;
let castPaused = false;
let castDeviceName = '';
let castPollTimer = null;

function castNative() {
    return window.SpaceTVNative && typeof window.SpaceTVNative.castAvailable === 'function' && window.SpaceTVNative.castAvailable();
}

function castPanel() {
    return document.getElementById('playerCastPanel');
}

function setCastStatus(text) {
    const status = document.getElementById('playerCastStatus');
    if (status) status.textContent = text;
}

function renderCastDevices() {
    const list = document.getElementById('playerCastList');
    if (!list) return;
    if (!castDevices.length) {
        list.innerHTML = '';
        return;
    }
    list.innerHTML = castDevices.map(function (device) {
        return '<button type="button" data-action="chooseCastDevice" data-cast-id="' + escapeHtml(device.id) + '">' + escapeHtml(device.name || '局域网设备') + '</button>';
    }).join('');
}

function renderCastControls() {
    const controls = document.getElementById('playerCastControls');
    const pauseBtn = document.getElementById('playerCastPauseBtn');
    const banner = document.getElementById('playerCastBanner');
    const bannerText = document.getElementById('playerCastBannerText');
    if (controls) controls.hidden = !castActive;
    if (pauseBtn) pauseBtn.textContent = castPaused ? '继续' : '暂停';
    if (banner) banner.hidden = !castActive;
    if (bannerText) bannerText.textContent = castActive ? ('正在投屏到 ' + (castDeviceName || '电视')) : '';
    const overlayBtn = document.getElementById('playerCastOverlayBtn');
    if (overlayBtn) overlayBtn.classList.toggle('is-on', castActive);
}

function currentCastUrl() {
    if (typeof currentVideoUrl === 'string' && /^https?:\/\//i.test(currentVideoUrl)) return currentVideoUrl;
    const episode = Array.isArray(currentEpisodes) ? currentEpisodes[currentEpisodeIndex] : '';
    return /^https?:\/\//i.test(episode || '') ? episode : '';
}

function currentCastTitle() {
    const title = typeof currentVideoTitle === 'string' ? currentVideoTitle : '宇宙';
    const label = typeof getEpisodeLabel === 'function'
        ? getEpisodeLabel({ name: (currentEpisodeNames || [])[currentEpisodeIndex] }, currentEpisodeIndex)
        : '';
    return label ? title + ' ' + label : title;
}

function pauseLocalPlayback() {
    try {
        if (dp && typeof dp.pause === 'function') dp.pause();
    } catch (error) {}
}

function openPlayerCast() {
    const panel = castPanel();
    if (!panel) return;
    if (typeof closePlayerSources === 'function') closePlayerSources();
    panel.hidden = false;
    renderCastControls();
    if (!castNative()) {
        setCastStatus('投屏只能在安卓应用里使用');
        renderCastDevices();
        return;
    }
    if (castActive) {
        setCastStatus('正在投屏到 ' + (castDeviceName || '电视'));
        return;
    }
    setCastStatus('正在查找同一网络下的电视...');
    castDevices = [];
    renderCastDevices();
    window.SpaceTVNative.startCastDiscovery();
}

function closePlayerCast() {
    const panel = castPanel();
    if (!panel || panel.hidden) return false;
    panel.hidden = true;
    if (castNative() && !castActive) window.SpaceTVNative.stopCastDiscovery();
    return true;
}

function chooseCastDevice(deviceId) {
    if (!castNative()) return;
    const url = currentCastUrl();
    if (!url) {
        setCastStatus('当前没有可投屏的播放地址');
        return;
    }
    const device = castDevices.find(function (item) { return item.id === deviceId; });
    const position = dp && dp.video ? Math.floor(dp.video.currentTime || 0) : 0;
    setCastStatus('正在投到 ' + ((device && device.name) || '电视') + '...');
    const accepted = window.SpaceTVNative.castPlay(deviceId, url, currentCastTitle(), position);
    if (!accepted) setCastStatus('这台设备暂时不能投屏');
}

function recastCurrentEpisode() {
    if (!castActive || !castNative()) return;
    const url = currentCastUrl();
    const status = JSON.parse(window.SpaceTVNative.castStatus() || '{}');
    if (!url || !status.deviceId) return;
    pauseLocalPlayback();
    window.SpaceTVNative.castPlay(status.deviceId, url, currentCastTitle(), 0);
}

function togglePlayerCastPause() {
    if (!castNative() || !castActive) return;
    if (castPaused) window.SpaceTVNative.castResume();
    else window.SpaceTVNative.castPause();
}

function stopPlayerCast() {
    if (castNative()) window.SpaceTVNative.castStop();
    castActive = false;
    castPaused = false;
    castDeviceName = '';
    renderCastControls();
    setCastStatus('已停止投屏');
    if (castPollTimer) {
        clearInterval(castPollTimer);
        castPollTimer = null;
    }
}

window.onCastNative = function (payload) {
    let data = null;
    try { data = JSON.parse(payload); } catch (error) { return; }
    if (!data) return;
    if (data.type === 'devices') {
        castDevices = Array.isArray(data.devices) ? data.devices : [];
        renderCastDevices();
        if (!castActive) setCastStatus(castDevices.length ? '选择要投屏的电视' : '正在查找同一网络下的电视...');
        return;
    }
    if (data.type === 'discoveryDone') {
        if (!castActive && !castDevices.length) setCastStatus('没有找到电视。请确认手机和电视在同一 Wi-Fi');
        else if (!castActive) setCastStatus('选择要投屏的电视');
        return;
    }
    if (data.type === 'error') {
        setCastStatus(data.message || '投屏失败');
        if (typeof showToast === 'function') showToast(data.message || '投屏失败', 'error');
        return;
    }
    if (data.type === 'cast') {
        castActive = data.state === 'playing' || data.state === 'paused';
        castPaused = data.state === 'paused';
        castDeviceName = data.device || castDeviceName;
        if (data.state === 'stopped') {
            castActive = false;
            castPaused = false;
        }
        if (castActive) {
            pauseLocalPlayback();
            setCastStatus((castPaused ? '已暂停，投屏到 ' : '正在投屏到 ') + (castDeviceName || '电视'));
            if (!castPollTimer) {
                castPollTimer = setInterval(function () {
                    if (!castNative() || !castActive) return;
                    try { window.onCastNative(window.SpaceTVNative.castStatus()); } catch (error) {}
                }, 2500);
            }
        }
        renderCastControls();
    }
};

window.addEventListener('pagehide', function () {
    if (!castNative()) return;
    window.SpaceTVNative.stopCastDiscovery();
    if (castActive) window.SpaceTVNative.castStop();
});
