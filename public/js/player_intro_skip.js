// Intro / outro skip: movies never skip; a series skips automatically after the first play.
// Intro: jump past the opening. Outro: jump to the next episode near the end.

const INTRO_MARKS_KEY = 'vod_skip_marks_v1';
const SERIES_INTRO_SEEN_KEY = 'seriesIntroSeen_v1';
const SKIP_ENABLED_KEY = 'autoSkipIntroOutroEnabled';
const DEFAULT_INTRO_SECONDS = 90;
const MIN_INTRO_SECONDS = 15;
const MAX_LEARNED_INTRO_SECONDS = 180;
const DEFAULT_OUTRO_SECONDS = 30;
const MIN_OUTRO_SECONDS = 5;
const MAX_OUTRO_SECONDS = 300;
const MIN_DURATION_FOR_OUTRO = 300;
// 短剧、漫剧这类短视频没有固定片头，不自动跳过
const MIN_DURATION_FOR_INTRO = 600;

let lastIntroSkipAt = 0;
let introSkipBoundVideo = null;
let introSkipAllowedThisPlayback = false;
let lastObservedPlaybackTime = 0;
let introSeekFromTime = 0;
let outroSkipTriggered = false;
let introSkipDone = false;
let programmaticSeekTarget = null;
let programmaticSeekAt = 0;

function introTitleKey(title) {
    return String(title || '').toLowerCase().replace(/[\s\u3000]+/g, '');
}

function readJsonMap(key) {
    try {
        const raw = JSON.parse(localStorage.getItem(key) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
    } catch (_) {
        return {};
    }
}

function writeJsonMap(key, map) {
    localStorage.setItem(key, JSON.stringify(map));
}

function isIntroOutroSkipEnabled() {
    return localStorage.getItem(SKIP_ENABLED_KEY) !== 'false';
}

function setIntroOutroSkipEnabled(enabled) {
    localStorage.setItem(SKIP_ENABLED_KEY, enabled ? 'true' : 'false');
}

function loadSavedIntroEnd(title) {
    const marks = readJsonMap(INTRO_MARKS_KEY)[introTitleKey(title)] || {};
    const introEnd = Number(marks.introEnd);
    return Number.isFinite(introEnd) && introEnd >= MIN_INTRO_SECONDS ? introEnd : 0;
}

function loadSavedOutroRemain(title) {
    const marks = readJsonMap(INTRO_MARKS_KEY)[introTitleKey(title)] || {};
    const remain = Number(marks.outroRemain);
    return Number.isFinite(remain) && remain >= MIN_OUTRO_SECONDS && remain <= MAX_OUTRO_SECONDS ? remain : 0;
}

function saveMarkPatch(title, patch) {
    const map = readJsonMap(INTRO_MARKS_KEY);
    const key = introTitleKey(title);
    map[key] = Object.assign({}, map[key] || {}, patch);
    writeJsonMap(INTRO_MARKS_KEY, map);
}

function saveIntroEnd(title, introEnd, source) {
    saveMarkPatch(title, { introEnd: introEnd, source: source || 'manual' });
}

function resolveIntroEnd(title, duration) {
    const saved = loadSavedIntroEnd(title);
    if (duration > 0 && duration < MIN_DURATION_FOR_INTRO) {
        const marks = readJsonMap(INTRO_MARKS_KEY)[introTitleKey(title)] || {};
        if (!saved || marks.source !== 'manual') return 0;
    }
    const introEnd = saved || DEFAULT_INTRO_SECONDS;
    if (duration > 0 && introEnd >= duration * 0.5) return 0;
    return introEnd;
}

function resolveOutroRemain(title, duration) {
    if (!(duration >= MIN_DURATION_FOR_OUTRO)) return 0;
    const saved = loadSavedOutroRemain(title);
    if (!saved && duration < MIN_DURATION_FOR_INTRO) return 0;
    const remain = saved || DEFAULT_OUTRO_SECONDS;
    if (remain >= duration * 0.4) return 0;
    return remain;
}

function isSeriesPlayback() {
    return Array.isArray(currentEpisodes) && currentEpisodes.length > 1;
}

function hasNextEpisode() {
    return isSeriesPlayback() && currentEpisodeIndex < currentEpisodes.length - 1;
}

function hasSeriesIntroBeenSeen(title) {
    return readJsonMap(SERIES_INTRO_SEEN_KEY)[introTitleKey(title)] === true;
}

function markSeriesIntroSeen(title) {
    if (!title) return;
    const map = readJsonMap(SERIES_INTRO_SEEN_KEY);
    map[introTitleKey(title)] = true;
    writeJsonMap(SERIES_INTRO_SEEN_KEY, map);
}

function shouldAutoSkipIntro() {
    if (!isIntroOutroSkipEnabled()) return false;
    if (!isSeriesPlayback()) return false;
    if (!hasSeriesIntroBeenSeen(currentVideoTitle)) return false;
    const duration = dp && dp.video ? Number(dp.video.duration) || 0 : 0;
    return resolveIntroEnd(currentVideoTitle, duration) > 0;
}

function formatIntroTime(seconds) {
    if (typeof formatTime === 'function') return formatTime(seconds);
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function buildIntroSkipHint() {
    if (!isIntroOutroSkipEnabled()) return '已关闭自动跳过片头片尾';
    const duration = dp && dp.video ? Number(dp.video.duration) || 0 : 0;
    if (duration > 0 && duration < MIN_DURATION_FOR_INTRO && !resolveIntroEnd(currentVideoTitle, duration) && !resolveOutroRemain(currentVideoTitle, duration)) {
        return '单集较短，不自动跳过；需要时可校正片头片尾';
    }
    if (!introSkipAllowedThisPlayback) return autoplayEnabled ? '第一集不跳过，之后会自动跳过片头和片尾' : '第一集不跳过，之后会自动跳过片头';

    const introEnd = resolveIntroEnd(currentVideoTitle, duration);
    const outroRemain = resolveOutroRemain(currentVideoTitle, duration);
    const parts = [];
    if (introEnd) {
        parts.push(loadSavedIntroEnd(currentVideoTitle)
            ? '片头至 ' + formatIntroTime(introEnd)
            : '片头前 ' + formatIntroTime(introEnd));
    }
    if (outroRemain && hasNextEpisode() && autoplayEnabled) {
        parts.push('片尾前 ' + formatIntroTime(outroRemain));
    }
    if (!parts.length) return '本集不跳过';
    return '本集自动跳过：' + parts.join('，') + '；不准可点校正';
}

function updateIntroSkipUi() {
    const wrap = document.getElementById('introSkipControls');
    const hint = document.getElementById('introSkipHint');
    const introBtn = document.getElementById('markIntroBtn');
    const outroBtn = document.getElementById('markOutroBtn');
    const toggleWrap = document.getElementById('introSkipToggleWrap');
    const toggle = document.getElementById('introSkipToggle');
    if (!wrap) return;

    const series = isSeriesPlayback();
    wrap.style.display = series ? '' : 'none';
    if (introBtn) introBtn.style.display = series ? '' : 'none';
    if (outroBtn) outroBtn.style.display = series ? '' : 'none';
    if (toggleWrap) toggleWrap.style.display = series ? '' : 'none';
    if (toggle) toggle.checked = isIntroOutroSkipEnabled();
    if (!series) return;

    if (hint) hint.textContent = buildIntroSkipHint();
    if (introBtn) introBtn.textContent = '校正片头';
    if (outroBtn) outroBtn.textContent = '校正片尾';
}

function markIntroEnd() {
    if (!isSeriesPlayback()) {
        if (typeof showToast === 'function') showToast('电影不跳过片头', 'info');
        return;
    }
    if (!dp || !dp.video) {
        if (typeof showToast === 'function') showToast('视频还没准备好', 'error');
        return;
    }
    const currentTime = Number(dp.video.currentTime) || 0;
    if (currentTime < MIN_INTRO_SECONDS) {
        if (typeof showToast === 'function') showToast('请在片头结束后再校正', 'error');
        return;
    }
    saveIntroEnd(currentVideoTitle, currentTime, 'manual');
    introSkipDone = true;
    markSeriesIntroSeen(currentVideoTitle);
    updateIntroSkipUi();
    if (typeof showToast === 'function') showToast('已校正片头至 ' + formatIntroTime(currentTime), 'success');
}

function markOutroStart() {
    if (!isSeriesPlayback()) {
        if (typeof showToast === 'function') showToast('电影不跳过片尾', 'info');
        return;
    }
    if (!dp || !dp.video) {
        if (typeof showToast === 'function') showToast('视频还没准备好', 'error');
        return;
    }
    const duration = Number(dp.video.duration) || 0;
    const remain = duration - (Number(dp.video.currentTime) || 0);
    if (!(duration >= MIN_DURATION_FOR_OUTRO) || remain < MIN_OUTRO_SECONDS || remain > MAX_OUTRO_SECONDS) {
        if (typeof showToast === 'function') showToast('请在片尾开始时再校正', 'error');
        return;
    }
    saveMarkPatch(currentVideoTitle, { outroRemain: Math.round(remain) });
    markSeriesIntroSeen(currentVideoTitle);
    updateIntroSkipUi();
    if (typeof showToast === 'function') showToast('已校正片尾：结束前 ' + formatIntroTime(remain) + ' 跳下一集', 'success');
}

function maybeLearnIntroFromSeek(targetTime, fromTime) {
    if (!isSeriesPlayback() || !isIntroOutroSkipEnabled()) return;
    if (Date.now() - lastIntroSkipAt < 1500) return;
    const duration = dp && dp.video ? Number(dp.video.duration) || 0 : 0;
    if (!(duration >= MIN_DURATION_FOR_INTRO)) return;
    const marks = readJsonMap(INTRO_MARKS_KEY)[introTitleKey(currentVideoTitle)] || {};
    if (marks.source === 'manual' && loadSavedIntroEnd(currentVideoTitle)) return;
    const dest = Number(targetTime) || 0;
    const start = Number(fromTime) || 0;
    if (dest < MIN_INTRO_SECONDS || dest > MAX_LEARNED_INTRO_SECONDS) return;
    if (dest < start + 8) return;
    if (start > 45) return;
    saveIntroEnd(currentVideoTitle, dest, 'learned');
    updateIntroSkipUi();
}

// 续播等程序触发的跳转不参与片头学习
function noteProgrammaticSeek(time) {
    programmaticSeekTarget = Number(time) || 0;
    programmaticSeekAt = Date.now();
}

function seekPastIntro(introEnd) {
    if (!dp || typeof dp.seek !== 'function') return;
    lastIntroSkipAt = Date.now();
    introSkipDone = true;
    noteProgrammaticSeek(introEnd);
    dp.seek(introEnd);
    if (typeof showToast === 'function') showToast('已跳过片头', 'success');
}

function maybeSkipIntro() {
    if (!introSkipAllowedThisPlayback || introSkipDone) return false;
    if (!shouldAutoSkipIntro()) return false;
    if (!dp || !dp.video) return false;
    if (typeof isUserSeeking !== 'undefined' && isUserSeeking) return false;
    if (Date.now() - lastIntroSkipAt < 1200) return false;

    const duration = Number(dp.video.duration) || 0;
    if (!(duration > 0)) return false;
    const introEnd = resolveIntroEnd(currentVideoTitle, duration);
    const currentTime = Number(dp.video.currentTime) || 0;
    if (!introEnd) return false;
    if (currentTime < introEnd - 0.6) {
        seekPastIntro(introEnd);
        return true;
    }
    introSkipDone = true;
    return false;
}

function maybeSkipOutro() {
    if (outroSkipTriggered) return false;
    if (!introSkipAllowedThisPlayback) return false;
    if (!isIntroOutroSkipEnabled() || !autoplayEnabled) return false;
    if (!hasNextEpisode()) return false;
    if (!dp || !dp.video || dp.video.paused) return false;
    if (typeof isUserSeeking !== 'undefined' && isUserSeeking) return false;

    const duration = Number(dp.video.duration) || 0;
    const outroRemain = resolveOutroRemain(currentVideoTitle, duration);
    if (!outroRemain) return false;
    const remaining = duration - (Number(dp.video.currentTime) || 0);
    if (remaining > outroRemain || remaining <= 0) return false;

    outroSkipTriggered = true;
    if (typeof showToast === 'function') showToast('已跳过片尾，播放下一集', 'success');
    if (typeof playNextEpisode === 'function') playNextEpisode();
    return true;
}

function bindIntroSkipWatcher() {
    if (!dp || !dp.video || introSkipBoundVideo === dp.video) return;
    introSkipBoundVideo = dp.video;
    lastObservedPlaybackTime = 0;
    dp.video.addEventListener('timeupdate', function () {
        if (!dp || !dp.video) return;
        if (!(typeof isUserSeeking !== 'undefined' && isUserSeeking)) {
            lastObservedPlaybackTime = Number(dp.video.currentTime) || lastObservedPlaybackTime;
        }
        if (!maybeSkipIntro()) maybeSkipOutro();
    });
    dp.video.addEventListener('seeking', function () {
        introSeekFromTime = lastObservedPlaybackTime;
    });
    dp.video.addEventListener('seeked', function () {
        if (!dp || !dp.video) return;
        const time = Number(dp.video.currentTime) || 0;
        const automatic = programmaticSeekTarget !== null &&
            (Math.abs(time - programmaticSeekTarget) < 2 || Date.now() - programmaticSeekAt < 1500);
        if (!automatic) {
            programmaticSeekTarget = null;
            // 播放器自身的微小校正不算用户拖动
            if (Math.abs(time - introSeekFromTime) > 2) {
                maybeLearnIntroFromSeek(time, introSeekFromTime);
                if (introSkipAllowedThisPlayback) introSkipDone = true;
            }
        }
        lastObservedPlaybackTime = Number(dp.video.currentTime) || lastObservedPlaybackTime;
    });
}

function applyIntroSkipAfterLoad(resumed) {
    introSkipAllowedThisPlayback = isSeriesPlayback() && hasSeriesIntroBeenSeen(currentVideoTitle);
    outroSkipTriggered = false;
    introSkipDone = !!resumed;
    if (!resumed) programmaticSeekTarget = null;
    bindIntroSkipWatcher();
    if (!resumed) maybeSkipIntro();
    if (isSeriesPlayback()) markSeriesIntroSeen(currentVideoTitle);
    updateIntroSkipUi();
}

function bindIntroSkipToggle() {
    const toggle = document.getElementById('introSkipToggle');
    if (!toggle || toggle.dataset.bound === '1') return;
    toggle.dataset.bound = '1';
    toggle.checked = isIntroOutroSkipEnabled();
    toggle.addEventListener('change', function () {
        setIntroOutroSkipEnabled(toggle.checked);
        updateIntroSkipUi();
        if (typeof showToast === 'function') {
            showToast(toggle.checked ? '已开启自动跳过片头片尾' : '已关闭自动跳过片头片尾', 'info');
        }
    });
}

document.addEventListener('DOMContentLoaded', bindIntroSkipToggle);

window.markIntroEnd = markIntroEnd;
window.markOutroStart = markOutroStart;
window.updateIntroSkipUi = updateIntroSkipUi;
window.applyIntroSkipAfterLoad = applyIntroSkipAfterLoad;
window.shouldAutoSkipIntro = shouldAutoSkipIntro;
window.isSeriesPlayback = isSeriesPlayback;
window.resolveIntroEnd = resolveIntroEnd;
window.resolveOutroRemain = resolveOutroRemain;
