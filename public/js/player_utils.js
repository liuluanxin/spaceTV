// Player Utility Functions

function handleKeyboardShortcuts(e) {
    // Assumes currentEpisodeIndex, currentEpisodes are global (player_vars.js)
    // Assumes playPreviousEpisode, playNextEpisode, showShortcutHint are global or imported
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.altKey && e.key === 'ArrowLeft' && currentEpisodeIndex > 0) {
        playPreviousEpisode(); showShortcutHint('上一集', 'left'); e.preventDefault();
    }
    if (e.altKey && e.key === 'ArrowRight' && currentEpisodeIndex < currentEpisodes.length - 1) {
        playNextEpisode(); showShortcutHint('下一集', 'right'); e.preventDefault();
    }
    if (e.shiftKey && (e.key === 'I' || e.key === 'i') && typeof markIntroEnd === 'function') {
        markIntroEnd(); e.preventDefault();
    }
    if (e.shiftKey && (e.key === 'O' || e.key === 'o') && typeof markOutroStart === 'function') {
        markOutroStart(); e.preventDefault();
    }
}

function saveToHistory() {
    // Assumes currentEpisodes, currentVideoUrl, currentVideoTitle, currentEpisodeIndex are global
    // Assumes dp is global (for dp.video.currentTime, dp.video.duration)
    if (!currentEpisodes || currentEpisodes.length === 0 || !currentVideoUrl) {
        console.warn('没有可用的剧集列表或视频URL，无法保存完整的历史记录');
        return;
    }
    const urlParams = new URLSearchParams(window.location.search);
    const sourceName = urlParams.get('source') || '';
    const sourceCode = urlParams.get('source_code') || '';
    const vodId = urlParams.get('id') || urlParams.get('vod_id') || '';
    let currentPosition = 0;
    let videoDuration = 0;
    if (dp && dp.video) {
        currentPosition = dp.video.currentTime;
        videoDuration = dp.video.duration;
    }
    if (!videoDuration) {
        videoDuration = 0;
        currentPosition = getResumePosition();
    }
    const videoInfo = {
        title: currentVideoTitle,
        vodId: vodId,
        directVideoUrl: currentVideoUrl,
        url: `player.html?url=${encodeURIComponent(currentVideoUrl)}&title=${encodeURIComponent(currentVideoTitle)}&source=${encodeURIComponent(sourceName)}&source_code=${encodeURIComponent(sourceCode)}&id=${encodeURIComponent(vodId)}&index=${currentEpisodeIndex}&position=${Math.floor(currentPosition || 0)}`,
        episodeIndex: currentEpisodeIndex,
        sourceName: sourceName,
        sourceCode: sourceCode,
        timestamp: Date.now(),
        playbackPosition: currentPosition,
        duration: videoDuration,
        episodes: [...currentEpisodes],
        episodeNames: [...currentEpisodeNames]
    };
    try {
        if (typeof addToViewingHistory === 'function') {
            addToViewingHistory(videoInfo);
            return;
        }
    } catch (e) {
        console.error('保存观看历史失败:', e);
    }
}

function startProgressSaveInterval() {
    // Assumes progressSaveInterval is global (player_vars.js)
    // Assumes saveCurrentProgress is global or imported
    if (progressSaveInterval) clearInterval(progressSaveInterval);
    progressSaveInterval = setInterval(saveCurrentProgress, 30000);
}

function saveCurrentProgress() {
    // Assumes dp, currentVideoTitle, currentEpisodeIndex, currentVideoUrl are global
    // Assumes getVideoId is global or imported
    if (!dp || !dp.video) return;
    const currentTime = dp.video.currentTime;
    const duration = dp.video.duration;
    if (!duration || currentTime < 1) return;

    const progressKey = `videoProgress_${getVideoId()}`;
    const progressData = { position: currentTime, duration: duration, timestamp: Date.now() };
    try {
        localStorage.setItem(progressKey, JSON.stringify(progressData));
        const historyRaw = localStorage.getItem('viewingHistory');
        if (historyRaw) {
            const history = JSON.parse(historyRaw);
            const idx = history.findIndex(item => item.title === currentVideoTitle && (item.episodeIndex === undefined || item.episodeIndex === currentEpisodeIndex));
            if (idx !== -1) {
                if (Math.abs((history[idx].playbackPosition || 0) - currentTime) > 2 || Math.abs((history[idx].duration || 0) - duration) > 2) {
                    history[idx].playbackPosition = currentTime;
                    history[idx].duration = duration;
                    history[idx].timestamp = Date.now();
                    localStorage.setItem('viewingHistory', JSON.stringify(history));
                }
            }
        }
    } catch (e) { console.error('保存播放进度失败', e); }
}

function getVideoId() {
    // Assumes currentVideoUrl, currentVideoTitle, currentEpisodeIndex are global
    if (currentVideoUrl) return `${encodeURIComponent(currentVideoUrl)}`;
    return `${encodeURIComponent(currentVideoTitle)}_${currentEpisodeIndex}`;
}

function setupLongPressSpeedControl() {
    if (!dp || !dp.video) return;
    const playerElement = document.getElementById('player');
    dp.video.addEventListener('pause', () => playerElement.dispatchEvent(new Event('longpress-reset')));
    if (playerElement.dataset.longPressBound === '1') return;
    playerElement.dataset.longPressBound = '1';
    let longPressTimer = null;
    let originalPlaybackRate = 1.0;
    let isLongPress = false;

    function showSpeedHint(speed) { showShortcutHint(`${speed}倍速`, 'right', { sticky: true }); }
    function hideSpeedHint() { if (typeof hideShortcutHint === 'function') hideShortcutHint(); }

    playerElement.oncontextmenu =  () => {
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        if (isMobile) {
            const dplayerMenu = document.querySelector(".dplayer-menu");
            const dplayerMask = document.querySelector(".dplayer-mask");
            if (dplayerMenu) dplayerMenu.style.display = "none";
            if (dplayerMask) dplayerMask.style.display = "none";
            return false;
        }
        return true;
    };
    
    let longPressStartX = 0;
    let longPressStartY = 0;

    playerElement.addEventListener('touchstart', function(e) {
        if (controlsLocked || !dp || !dp.video || dp.video.paused) return;
        const touch = e.touches && e.touches[0];
        longPressStartX = touch ? touch.clientX : 0;
        longPressStartY = touch ? touch.clientY : 0;
        originalPlaybackRate = dp.video.playbackRate;
        longPressTimer = setTimeout(() => {
            if (!dp || !dp.video || dp.video.paused) { clearTimeout(longPressTimer); longPressTimer = null; return; }
            dp.video.playbackRate = 3.0; isLongPress = true; showSpeedHint(3.0);
            e.preventDefault();
        }, 500);
    }, { passive: false });
    
    playerElement.addEventListener('touchend', function(e) {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        if (isLongPress) {
            dp.video.playbackRate = originalPlaybackRate; isLongPress = false; hideSpeedHint();
            e.preventDefault();
        }
    });
    
    playerElement.addEventListener('touchcancel', function() {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        if (isLongPress) { dp.video.playbackRate = originalPlaybackRate; isLongPress = false; hideSpeedHint(); }
    });
    
    playerElement.addEventListener('touchmove', function(e) {
        const touch = e.touches && e.touches[0];
        if (touch && longPressTimer && (Math.abs(touch.clientX - longPressStartX) > 12 || Math.abs(touch.clientY - longPressStartY) > 12)) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
        if (isLongPress) e.preventDefault();
    }, { passive: false });
    
    playerElement.addEventListener('longpress-reset', function() {
        if (isLongPress) { if (dp && dp.video) dp.video.playbackRate = originalPlaybackRate; isLongPress = false; hideSpeedHint(); }
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
    });
}

function formatPlayerClock(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return mins + ':' + String(secs).padStart(2, '0');
}

function isLandscapePlayback() {
    if (document.body.classList.contains('player-force-landscape')) return true;
    return window.innerWidth > window.innerHeight;
}

function setupLandscapeSwipeSeek() {
    if (!dp || !dp.video) return;
    const surface = document.getElementById('playerContainer');
    const hint = document.getElementById('seekSwipeHint');
    if (!surface || surface.dataset.swipeSeekBound === '1') return;
    surface.dataset.swipeSeekBound = '1';

    let tracking = false;
    let swiping = false;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let targetTime = 0;

    function touchPoint(e) {
        const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
        return touch ? { x: touch.clientX, y: touch.clientY } : null;
    }

    function startedOnControl(target) {
        return !!(target && target.closest && target.closest('.dplayer-controller, .dplayer-bar-wrap, .dplayer-setting-box, .dplayer-menu, button, a, input'));
    }

    function visualDelta(point) {
        if (document.body.classList.contains('player-force-landscape')) {
            return point.y - startY;
        }
        return point.x - startX;
    }

    function visualSpan() {
        return document.body.classList.contains('player-force-landscape')
            ? Math.max(window.innerHeight, 1)
            : Math.max(window.innerWidth, 1);
    }

    function showSeekHint(nextTime, duration) {
        if (!hint) return;
        const delta = nextTime - startTime;
        const label = delta >= 0 ? '快进' : '后退';
        hint.textContent = label + ' ' + formatPlayerClock(nextTime) + ' / ' + formatPlayerClock(duration);
        hint.classList.add('show');
    }

    function hideSeekHint() {
        if (!hint) return;
        hint.classList.remove('show');
    }

    surface.addEventListener('touchstart', function(e) {
        if (!isLandscapePlayback() || controlsLocked || !dp || !dp.video) return;
        if (startedOnControl(e.target)) return;
        const point = touchPoint(e);
        if (!point || !isFinite(dp.video.duration) || dp.video.duration <= 0) return;
        tracking = true;
        swiping = false;
        startX = point.x;
        startY = point.y;
        startTime = dp.video.currentTime || 0;
        targetTime = startTime;
    }, { passive: true });

    surface.addEventListener('touchmove', function(e) {
        if (!tracking || !dp || !dp.video) return;
        const point = touchPoint(e);
        if (!point) return;
        const delta = visualDelta(point);
        if (!swiping && Math.abs(delta) < 16) return;
        swiping = true;
        isUserSeeking = true;
        const duration = dp.video.duration;
        const seekWindow = Math.min(Math.max(duration * 0.25, 30), 120);
        targetTime = Math.min(duration, Math.max(0, startTime + (delta / visualSpan()) * seekWindow));
        showSeekHint(targetTime, duration);
        e.preventDefault();
    }, { passive: false });

    function finishSwipe() {
        if (!tracking) return;
        tracking = false;
        if (swiping && dp && dp.video) {
            dp.seek(targetTime);
            showSeekHint(targetTime, dp.video.duration || 0);
            setTimeout(hideSeekHint, 700);
        } else {
            hideSeekHint();
        }
        swiping = false;
        isUserSeeking = false;
    }

    surface.addEventListener('touchend', finishSwipe);
    surface.addEventListener('touchcancel', function() {
        tracking = false;
        swiping = false;
        isUserSeeking = false;
        hideSeekHint();
    });
}

let progressSeekController = null;

function setupProgressBarSeek() {
    const bar = document.querySelector('.dplayer-bar-wrap');
    if (!bar || !dp || !dp.video || bar.dataset.progressSeekBound === '1') return;
    bar.dataset.progressSeekBound = '1';
    if (progressSeekController) progressSeekController();

    let dragging = false;

    function pointFromEvent(e) {
        const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
        if (touch) return { x: touch.clientX, y: touch.clientY };
        if (typeof e.clientX === 'number') return { x: e.clientX, y: e.clientY };
        return null;
    }

    function ratioFromPoint(point) {
        const rect = bar.getBoundingClientRect();
        const ratio = document.body.classList.contains('player-force-landscape')
            ? (point.y - rect.top) / Math.max(rect.height, 1)
            : (point.x - rect.left) / Math.max(rect.width, 1);
        return Math.min(1, Math.max(0, ratio));
    }

    function seekToRatio(ratio) {
        if (!dp || !dp.video) return;
        const duration = dp.video.duration;
        if (!isFinite(duration) || duration <= 0) return;
        let nextTime = ratio * duration;
        if (duration - nextTime < 1) nextTime = Math.max(0, duration - 1.5);
        userClickedPosition = nextTime;
        dp.seek(nextTime);
    }

    function shouldOverrideSeek() {
        return document.body.classList.contains('player-force-landscape') && !controlsLocked;
    }

    function startDrag(e) {
        if (!shouldOverrideSeek()) return;
        const point = pointFromEvent(e);
        if (!point) return;
        dragging = true;
        isUserSeeking = true;
        seekToRatio(ratioFromPoint(point));
        e.preventDefault();
        e.stopImmediatePropagation();
    }

    function moveDrag(e) {
        if (!dragging) return;
        const point = pointFromEvent(e);
        if (!point) return;
        seekToRatio(ratioFromPoint(point));
        e.preventDefault();
        e.stopImmediatePropagation();
    }

    function endDrag(e) {
        if (!dragging) return;
        const point = pointFromEvent(e);
        if (point) seekToRatio(ratioFromPoint(point));
        dragging = false;
        isUserSeeking = false;
        if (e) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }

    bar.addEventListener('touchstart', startDrag, { capture: true, passive: false });
    document.addEventListener('touchmove', moveDrag, { capture: true, passive: false });
    document.addEventListener('touchend', endDrag, { capture: true, passive: false });
    document.addEventListener('touchcancel', endDrag, { capture: true, passive: false });
    bar.addEventListener('mousedown', startDrag, true);
    document.addEventListener('mousemove', moveDrag, true);
    document.addEventListener('mouseup', endDrag, true);
    progressSeekController = function () {
        document.removeEventListener('touchmove', moveDrag, true);
        document.removeEventListener('touchend', endDrag, true);
        document.removeEventListener('touchcancel', endDrag, true);
        document.removeEventListener('mousemove', moveDrag, true);
        document.removeEventListener('mouseup', endDrag, true);
    };
}

let controlsLocked = false; // This might need to be in player_vars.js if other modules need it
function toggleControlsLock() {
    const container = document.getElementById('playerContainer');
    controlsLocked = !controlsLocked;
    container.classList.toggle('controls-locked', controlsLocked);

    // Desktop lock icon
    const desktopIcon = document.getElementById('lockIcon');
    if (desktopIcon) {
        desktopIcon.innerHTML = controlsLocked
            ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"></path>' // Locked Icon
            : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11V7a3 3 0 00-6 0v4m-3 4h12v6H6v-6z"></path>'; // Unlocked Icon
    }

    const fullscreenIcon = document.getElementById('fullscreenLockIcon');
    const fullscreenText = document.getElementById('fullscreenLockText');
    const fullscreenButton = document.getElementById('fullscreenLockBtn');
    const lockedIcon = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"></path>';
    const unlockedIcon = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" d="M13.5 10.5V6.75a4.5 4.5 0 119 0v3.75M3.75 21.75h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H3.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" transform="translate(-1.5 0)"></path>';
    if (fullscreenIcon) fullscreenIcon.innerHTML = controlsLocked ? lockedIcon : unlockedIcon;
    if (fullscreenText) fullscreenText.textContent = controlsLocked ? '解锁' : '锁定';
    if (fullscreenButton) {
        fullscreenButton.classList.toggle('active', controlsLocked);
        fullscreenButton.setAttribute('aria-label', controlsLocked ? '解锁控制' : '锁定控制');
    }
    if (!controlsLocked && dp && dp.controller) {
        if (document.body.classList.contains('player-phone-playback') || container.querySelector('.dplayer-mobile')) {
            clearTimeout(dp.controller.autoHideTimer);
            dp.controller.show();
        } else {
            dp.controller.setAutoHide();
        }
    }
    if (typeof revealLockControls === 'function') revealLockControls();
}

const LOCK_CONTROLS_HIDE_MS = 3000;
let lockControlsHideTimer = null;
let lockControlsObserver = null;
let lockedTapBound = false;

function isPlaybackFullscreen() {
    return document.body.classList.contains('dplayer-custom-fullscreen-mode');
}

function controllerIsVisible() {
    const playerRoot = document.querySelector('#player.dplayer') || document.querySelector('#player .dplayer');
    return !!(playerRoot && !playerRoot.classList.contains('dplayer-hide-controller'));
}

function setLockControlsVisible(visible) {
    document.body.classList.toggle('lock-controls-visible', !!visible && isPlaybackFullscreen());
}

function scheduleLockControlsHide() {
    if (lockControlsHideTimer) clearTimeout(lockControlsHideTimer);
    lockControlsHideTimer = null;
    if (!isPlaybackFullscreen()) return;
    if (!controlsLocked && dp && dp.video && dp.video.paused) return;
    lockControlsHideTimer = setTimeout(function () {
        lockControlsHideTimer = null;
        if (controlsLocked) {
            setLockControlsVisible(false);
        } else {
            syncLockControlsWithController();
        }
    }, LOCK_CONTROLS_HIDE_MS);
}

function syncLockControlsWithController() {
    if (!isPlaybackFullscreen()) {
        setLockControlsVisible(false);
        return;
    }
    if (controlsLocked) return;
    setLockControlsVisible(controllerIsVisible());
}

function revealLockControls() {
    if (!isPlaybackFullscreen()) return;
    setLockControlsVisible(true);
    scheduleLockControlsHide();
}

function bindLockedSurfaceTap() {
    const container = document.getElementById('playerContainer');
    if (!container || lockedTapBound) return;
    lockedTapBound = true;
    container.addEventListener('click', function (event) {
        if (!controlsLocked || !isPlaybackFullscreen()) return;
        if (event.target && event.target.closest && event.target.closest('#fullscreenLockBtn')) return;
        if (document.body.classList.contains('lock-controls-visible')) {
            setLockControlsVisible(false);
            if (lockControlsHideTimer) {
                clearTimeout(lockControlsHideTimer);
                lockControlsHideTimer = null;
            }
        } else {
            revealLockControls();
        }
    });
}

function observeControllerVisibility() {
    if (lockControlsObserver) {
        lockControlsObserver.disconnect();
        lockControlsObserver = null;
    }
    const playerRoot = document.querySelector('#player.dplayer') || document.querySelector('#player .dplayer');
    if (!playerRoot || typeof MutationObserver !== 'function') return;
    lockControlsObserver = new MutationObserver(function () {
        syncLockControlsWithController();
    });
    lockControlsObserver.observe(playerRoot, { attributes: true, attributeFilter: ['class'] });
    syncLockControlsWithController();
}

function setupFullscreenLockSync() {
    bindLockedSurfaceTap();
    observeControllerVisibility();
    if (dp && dp.video && dp.video.dataset.lockSyncBound !== '1') {
        dp.video.dataset.lockSyncBound = '1';
        dp.video.addEventListener('play', function () {
            if (!controlsLocked) syncLockControlsWithController();
            scheduleLockControlsHide();
        });
        dp.video.addEventListener('pause', function () {
            if (!controlsLocked && isPlaybackFullscreen()) {
                setLockControlsVisible(true);
                if (lockControlsHideTimer) {
                    clearTimeout(lockControlsHideTimer);
                    lockControlsHideTimer = null;
                }
            }
        });
    }
    if (typeof dp !== 'undefined' && dp && typeof dp.on === 'function' && !dp.__lockFullscreenBound) {
        dp.__lockFullscreenBound = true;
        dp.on('fullscreen', revealLockControls);
        dp.on('webfullscreen', revealLockControls);
        dp.on('fullscreen_cancel', function () { setLockControlsVisible(false); });
        dp.on('webfullscreen_cancel', function () { setLockControlsVisible(false); });
    }
}

window.revealLockControls = revealLockControls;
window.setupFullscreenLockSync = setupFullscreenLockSync;
