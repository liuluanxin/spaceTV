let bindPlaybackFullscreen = null;

// DPlayer 销毁时不会移除挂在 document 和容器上的监听，这里统一记录并清理
function createTrackedDPlayer(options) {
    const listeners = [];
    const targets = [document, window, options.container];
    const original = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, listener, opts) {
        if (targets.includes(this)) listeners.push([this, type, listener, opts]);
        return original.call(this, type, listener, opts);
    };
    let player;
    try {
        player = new DPlayer(options);
    } finally {
        EventTarget.prototype.addEventListener = original;
    }
    const destroy = player.destroy.bind(player);
    player.destroy = function() {
        listeners.splice(0).forEach(([target, type, listener, opts]) => target.removeEventListener(type, listener, opts));
        destroy();
    };
    return player;
}

function initPlayer(videoUrl, sourceCode) {
    if (!videoUrl) return;

    let dplayerErrorTimeout = null;
    let hlsPlaybackStarted = false; 
    let errorDisplayedGlobal = false;

    document.getElementById('error').style.display = 'none';
    const loadingDivInit = document.getElementById('loading');
    if(loadingDivInit) {
        loadingDivInit.style.display = 'flex';
        // Ensure only spinner is shown initially
        loadingDivInit.innerHTML = `<div class="loading-spinner"></div>`; 
    }

    const hlsConfig = {
        debug: false,
        loader: adFilteringEnabled ? CustomHlsJsLoader : Hls.DefaultConfig.loader,
        enableWorker: true, lowLatencyMode: false, backBufferLength: 90,
        maxBufferLength: 60, maxMaxBufferLength: 120, maxBufferSize: 60 * 1000 * 1000,
        maxBufferHole: 0.5, fragLoadingMaxRetry: 6, fragLoadingMaxRetryTimeout: 64000,
        fragLoadingRetryDelay: 1000, manifestLoadingMaxRetry: 3, manifestLoadingRetryDelay: 1000,
        levelLoadingMaxRetry: 4, levelLoadingRetryDelay: 1000, startLevel: -1,
        abrEwmaDefaultEstimate: 500000, abrBandWidthFactor: 0.95, abrBandWidthUpFactor: 0.7,
        abrMaxWithRealBitrate: true, stretchShortVideoTrack: true, appendErrorMaxRetry: 5,
        liveSyncDurationCount: 3, liveDurationInfinity: false
    };
    
    dp = createTrackedDPlayer({
        container: document.getElementById('player'),
        autoplay: true, theme: '#ffffff', preload: 'auto', loop: false, lang: 'zh-cn', 
        hotkey: true, mutex: true, volume: 0.7, screenshot: true, 
        preventClickToggle: false, airplay: true, chromecast: true,
        contextmenu: [
            { text: '关于宇宙', click: () => openExternalUrl('https://github.com/liuluanxin/spaceTV') },
            { text: '问题反馈', click: () => openExternalUrl('https://github.com/liuluanxin/spaceTV/issues') }
        ],
        video: {
            url: videoUrl,
            type: 'hls',
            pic: 'image/nomedia.png?v=yuzhou1',
            customType: {
                hls: function(videoElement, playerInstance) { // Corrected parameters for DPlayer customType
                    if (currentHls && currentHls.destroy) { 
                        try { currentHls.destroy(); } catch (e) { console.warn('销毁旧HLS实例出错:', e); }
                    }
                    const hls = new Hls(hlsConfig); 
                    currentHls = hls;
                    let recoveries = 0;
                    let lastRecovery = 0;
                    const fail = message => {
                        if (currentHls !== hls) return;
                        if (dplayerErrorTimeout) { clearTimeout(dplayerErrorTimeout); dplayerErrorTimeout = null; }
                        if (!errorDisplayedGlobal) showError(message);
                        errorDisplayedGlobal = true;
                        hls.stopLoad();
                    };

                    videoElement.addEventListener('playing', function() {
                        hlsPlaybackStarted = true;
                        errorDisplayedGlobal = false;
                        document.getElementById('loading').style.display = 'none';
                        document.getElementById('error').style.display = 'none';
                        if (dplayerErrorTimeout) { clearTimeout(dplayerErrorTimeout); dplayerErrorTimeout = null; }
                    });

                    hls.loadSource(videoElement.src);
                    hls.attachMedia(videoElement);

                    const sourceElementForAirplay = document.createElement('source');
                    sourceElementForAirplay.src = videoUrl;
                    videoElement.appendChild(sourceElementForAirplay);
                    videoElement.disableRemotePlayback = false;

                    hls.on(Hls.Events.MANIFEST_PARSED, function() {
                        videoElement.play().catch(e => console.warn('自动播放被阻止:', e));
                    });

                    hls.on(Hls.Events.ERROR, function(event, data) {
                        if (!data.fatal || currentHls !== hls) return;
                        console.warn('HLS错误:', data.type, data.details);
                        if (['manifestLoadError', 'manifestParsingError', 'manifestLoadTimeOut'].includes(data.details)) {
                            fail('视频加载失败，片源可能暂时不可用');
                            return;
                        }
                        const now = Date.now();
                        if (recoveries > 3) return;
                        if (now - lastRecovery > 60000) recoveries = 0;
                        lastRecovery = now;
                        recoveries++;
                        if (recoveries > 3) {
                            fail('播放中断，请重新加载或更换片源');
                            return;
                        }
                        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                            setTimeout(() => { if (currentHls === hls && recoveries <= 3) hls.startLoad(); }, 1000 * recoveries);
                        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                            if (recoveries > 1) hls.swapAudioCodec();
                            hls.recoverMediaError();
                        } else {
                            fail('视频加载失败，可能是格式不兼容或源不可用');
                        }
                    });
                    hls.on(Hls.Events.FRAG_LOADED, () => { document.getElementById('loading').style.display = 'none'; });
                    hls.on(Hls.Events.LEVEL_LOADED, () => { document.getElementById('loading').style.display = 'none'; });
                }
            } // Explicitly no comma after customType if it's the last property of video
        } // Explicitly no comma after video if it's the last property of DPlayer options
    });

    const timeoutPlayer = dp;
    dplayerErrorTimeout = setTimeout(function() {
        dplayerErrorTimeout = null;
        if (dp !== timeoutPlayer || hlsPlaybackStarted) return;
        if (dp.video && dp.video.readyState >= 1) return;
        showError('视频加载超时，片源可能暂时不可用');
        errorDisplayedGlobal = true;
    }, PLAYER_CONFIG.timeout || 15000);

    let metadataLoaded = false;
    dp.on('loadedmetadata', function() {
        if (dp !== timeoutPlayer || metadataLoaded) return;
        metadataLoaded = true;
        hlsPlaybackStarted = true; errorDisplayedGlobal = false;
        if (dplayerErrorTimeout) { clearTimeout(dplayerErrorTimeout); dplayerErrorTimeout = null; }
        document.getElementById('loading').style.display = 'none';
        document.getElementById('error').style.display = 'none';
        videoHasEnded = false;

        const urlParams = new URLSearchParams(window.location.search);
        const savedPosition = parseInt(urlParams.get('position') || '0');
        let resumedPlayback = false;
        if (savedPosition > 10 && dp && dp.video && dp.video.duration > 0 && savedPosition < dp.video.duration - 2) {
            noteProgrammaticSeek(savedPosition);
            dp.seek(savedPosition); 
            resumedPlayback = true;
            if(typeof showPositionRestoreHint === 'function') showPositionRestoreHint(savedPosition);
        } else {
            try {
                const progressKey = 'videoProgress_' + getVideoId();
                const progressStr = localStorage.getItem(progressKey);
                if (progressStr && dp && dp.video && dp.video.duration > 0) {
                    const progress = JSON.parse(progressStr);
                    if (progress && typeof progress.position === 'number' && progress.position > 10 && progress.position < dp.video.duration * 0.95) {
                        noteProgrammaticSeek(progress.position);
                        dp.seek(progress.position); 
                        resumedPlayback = true;
                        if(typeof showPositionRestoreHint === 'function') showPositionRestoreHint(progress.position);
                    }
                }
            } catch (e) { /* ignore */ }
        }
        if (typeof applyIntroSkipAfterLoad === 'function') applyIntroSkipAfterLoad(resumedPlayback);
        
        if (dp && dp.video && dp.video.paused) {
            Promise.resolve(dp.play()).catch(e => {
                console.warn("Autoplay attempt on loadedmetadata failed. This might be due to browser policy requiring user interaction.", e);
                // Optionally, you could show a "Click to play" button if autoplay is blocked.
            });
        }

        const defaultRate = parseFloat(localStorage.getItem('defaultPlaybackRate') || '1');
        if (dp && dp.video && Number.isFinite(defaultRate) && defaultRate > 0) {
            dp.video.playbackRate = defaultRate;
        }
        setTimeout(() => { if (dp === timeoutPlayer) saveToHistory(); }, 3000);
        startProgressSaveInterval();
    });

    dp.on('error', function() {
        if (dp !== timeoutPlayer || errorDisplayedGlobal) return;
        if (dp.video && dp.video.error && dp.video.readyState < 1) {
            showError('视频加载失败，片源可能暂时不可用');
            errorDisplayedGlobal = true;
        }
    });
    setupLongPressSpeedControl();
    setupLandscapeSwipeSeek();
    setupFullscreenLockSync();
    setupProgressBarSeek();
    setupPlaybackSpeedDisplay(dp);

    let lastProgressSave = 0;
    dp.on('pause', () => { if (dp === timeoutPlayer) saveCurrentProgress(); });
    dp.on('timeupdate', () => {
        const now = Date.now();
        if (dp === timeoutPlayer && now - lastProgressSave > 5000) {
            lastProgressSave = now;
            saveCurrentProgress();
        }
    });
    if (dp.video) dp.video.addEventListener('dblclick', () => { if (dp === timeoutPlayer && !controlsLocked) dp.fullScreen.toggle(); });
    const endedPlayer = dp;
    dp.on('ended', function() {
        if (dp !== endedPlayer || videoHasEnded || (dp.video && dp.video.loop)) return;
        videoHasEnded = true;
        if (typeof saveCurrentProgress === 'function') saveCurrentProgress();
        if (!autoplayEnabled || currentEpisodeIndex >= currentEpisodes.length - 1) return;
        setTimeout(function() {
            if (dp !== endedPlayer || !videoHasEnded || !autoplayEnabled) return;
            if (typeof showToast === 'function') showToast('正在播放下一集', 'info');
            playNextEpisode();
        }, 800);
    });
    dp.on('playing', () => { videoHasEnded = false; });

    function formatPlaybackSpeed(rate) {
        const numericRate = Number(rate);
        if (!Number.isFinite(numericRate) || numericRate <= 0) return '1x';
        return `${numericRate}x`;
    }

    function setupPlaybackSpeedDisplay(playerInstance) {
        if (!playerInstance || !playerInstance.template || !playerInstance.template.settingBox || !playerInstance.video) {
            return;
        }

        const settingBox = playerInstance.template.settingBox;
        const speedRowToggle = settingBox.querySelector('.dplayer-setting-speed .dplayer-toggle');
        const speedItems = settingBox.querySelectorAll('.dplayer-setting-speed-item');

        const syncPlaybackSpeedDisplay = () => {
            const currentRate = Number(playerInstance.video.playbackRate) || 1;
            if (speedRowToggle) {
                speedRowToggle.textContent = formatPlaybackSpeed(currentRate);
                speedRowToggle.classList.add('dplayer-setting-speed-value');
            }

            speedItems.forEach((item) => {
                const itemRate = Number(item.dataset.speed);
                const label = item.querySelector('.dplayer-label');
                if (label && Number.isFinite(itemRate)) {
                    label.textContent = formatPlaybackSpeed(itemRate);
                }

                const isActive = Number.isFinite(itemRate) && Math.abs(itemRate - currentRate) < 0.001;
                item.classList.toggle('dplayer-setting-speed-item-active', isActive);

                let mark = item.querySelector('.dplayer-speed-current');
                if (isActive) {
                    if (!mark) {
                        mark = document.createElement('span');
                        mark.className = 'dplayer-speed-current';
                        mark.textContent = '✓';
                        item.appendChild(mark);
                    }
                } else if (mark) {
                    mark.remove();
                }
            });
        };

        speedItems.forEach((item) => {
            item.addEventListener('click', () => {
                setTimeout(syncPlaybackSpeedDisplay, 0);
            });
        });

        const settingIcon = playerInstance.container.querySelector('.dplayer-setting-icon');
        if (settingIcon) {
            settingIcon.addEventListener('click', () => {
                setTimeout(syncPlaybackSpeedDisplay, 0);
            });
        }

        playerInstance.video.addEventListener('ratechange', syncPlaybackSpeedDisplay);
        playerInstance.on('ratechange', syncPlaybackSpeedDisplay);
        syncPlaybackSpeedDisplay();
    }

    // Function to add custom video view mode settings
    function addCustomVideoViewSettings(playerInstance) {
        if (!playerInstance || !playerInstance.template || !playerInstance.template.settingBox) {
            console.warn('DPlayer instance or template not ready for custom settings.');
            return;
        }

        const originPanel = playerInstance.template.settingBox.querySelector('.dplayer-setting-origin-panel');
        if (!originPanel) {
            console.warn('DPlayer setting origin panel not found.');
            return;
        }

        const videoElement = playerInstance.video;
        let currentVideoMode = localStorage.getItem('dplayer-video-mode') || 'contain';
        let currentVideoOffsetY = localStorage.getItem('dplayer-video-offset-y') || '0%';
        let isInOffsetSubmenu = false; // State to track if offset submenu is active

        const applyVideoStyles = () => {
            videoElement.style.objectFit = currentVideoMode;
            videoElement.style.objectPosition = (currentVideoMode === 'cover') ? `50% calc(50% + ${currentVideoOffsetY})` : '50% 50%';
            videoElement.style.width = '100%';
            videoElement.style.height = '100%';
        };

        const videoModeSettingItems = [];
        const videoOffsetYSettingItems = [];
        let backButtonFromOffsetMenu;

        const createSettingItem = (label, actionOrMode, type, value = null) => {
            const item = document.createElement('div');
            item.classList.add('dplayer-setting-item');
            
            const labelSpan = document.createElement('span');
            labelSpan.classList.add('dplayer-label');
            labelSpan.textContent = label;
            item.appendChild(labelSpan);

            const toggleDiv = document.createElement('div');
            toggleDiv.classList.add('dplayer-toggle');
            item.appendChild(toggleDiv);

            switch (type) {
                case 'mode':
                    item.classList.add(`dplayer-setting-video-mode-${actionOrMode}`);
                    item.addEventListener('click', () => {
                        currentVideoMode = actionOrMode;
                        localStorage.setItem('dplayer-video-mode', currentVideoMode);
                        if (currentVideoMode !== 'cover') {
                            currentVideoOffsetY = '0%'; // Reset offset if not cover
                            localStorage.setItem('dplayer-video-offset-y', currentVideoOffsetY);
                        }
                        applyVideoStyles();
                        updateActiveStates();
                        if (playerInstance.setting && typeof playerInstance.setting.hide === 'function') {
                            playerInstance.setting.hide();
                        }
                    });
                    break;
                case 'mode-with-submenu': // For "画面裁剪"
                    item.classList.add(`dplayer-setting-video-mode-${actionOrMode}`);
                    item.addEventListener('click', () => {
                        currentVideoMode = actionOrMode; // Set mode to cover
                        localStorage.setItem('dplayer-video-mode', currentVideoMode);
                        applyVideoStyles(); // Apply style immediately
                        isInOffsetSubmenu = true;
                        updateActiveStates(); // This will now show submenu items
                    });
                    break;
                case 'offset':
                    item.classList.add('dplayer-setting-video-offset-y');
                    item.dataset.offsetValue = value;
                    item.addEventListener('click', () => {
                        currentVideoOffsetY = value;
                        localStorage.setItem('dplayer-video-offset-y', currentVideoOffsetY);
                        applyVideoStyles();
                        updateActiveStates();
                        // No hiding of panel, allow multiple offset selections
                    });
                    break;
                case 'back':
                    item.classList.add('dplayer-setting-back-button');
                    item.addEventListener('click', () => {
                        isInOffsetSubmenu = false;
                        updateActiveStates();
                    });
                    // No toggle for back button, but keep div for layout consistency
                    toggleDiv.style.display = 'none'; 
                    // Add an arrow or "Back" text to labelSpan for clarity if needed
                    labelSpan.innerHTML = `← ${label}`;
                    break;
            }
            return item;
        };
        
        // Create main mode items
        const mainModeOptions = [
            { label: playerInstance.tran('默认模式') || '默认模式', mode: 'contain', type: 'mode' },
            { label: playerInstance.tran('画面裁剪') || '画面裁剪', mode: 'cover', type: 'mode-with-submenu' },
            { label: playerInstance.tran('画面拉伸') || '画面拉伸', mode: 'fill', type: 'mode' }
        ];

        mainModeOptions.forEach(opt => {
            const newItem = createSettingItem(opt.label, opt.mode, opt.type);
            originPanel.appendChild(newItem);
            videoModeSettingItems.push(newItem);
        });

        // Create Back button for offset submenu (initially hidden)
        backButtonFromOffsetMenu = createSettingItem(playerInstance.tran('返回') || '返回', null, 'back');
        backButtonFromOffsetMenu.style.display = 'none';
        originPanel.appendChild(backButtonFromOffsetMenu);

        // Create Vertical Offset Label (initially hidden, part of submenu)
        const offsetYLabel = createSettingItem(playerInstance.tran('垂直偏移') || '垂直偏移', null, 'offset-label');
        offsetYLabel.style.display = 'none';
        // For label, we don't want click events or toggle
        offsetYLabel.classList.add('dplayer-setting-offset-label'); // For specific styling
        offsetYLabel.querySelector('.dplayer-toggle').style.display = 'none';
        originPanel.appendChild(offsetYLabel);
        videoOffsetYSettingItems.push(offsetYLabel);


        const offsets = [
            { label: '+50%', value: '50%' }, { label: '+40%', value: '40%' },
            { label: '+30%', value: '30%' }, { label: '+20%', value: '20%' },
            { label: '+10%', value: '10%' }, { label: '0%', value: '0%' },
            { label: '-10%', value: '-10%' }, { label: '-20%', value: '-20%' },
            { label: '-30%', value: '-30%' }, { label: '-40%', value: '-40%' },
            { label: '-50%', value: '-50%' }
        ];

        offsets.forEach(offset => {
            const newItem = createSettingItem(offset.label, null, 'offset', offset.value);
            newItem.style.display = 'none'; // Initially hidden, part of submenu
            originPanel.appendChild(newItem);
            videoOffsetYSettingItems.push(newItem);
        });
        
        function updateActiveStates() {
            if (isInOffsetSubmenu) {
                // In offset submenu: hide main modes, show back button and offset items
                videoModeSettingItems.forEach(item => item.style.display = 'none');
                backButtonFromOffsetMenu.style.display = 'flex';
                videoOffsetYSettingItems.forEach(item => {
                    item.style.display = item.classList.contains('dplayer-setting-offset-label') ? 'block' : 'flex';
                    if (item.classList.contains('dplayer-setting-video-offset-y')) {
                        const itemOffsetValue = item.dataset.offsetValue;
                        const toggleDiv = item.querySelector('.dplayer-toggle');
                        if (itemOffsetValue === currentVideoOffsetY) {
                            item.classList.add('dplayer-setting-item-active');
                            if (toggleDiv) { toggleDiv.innerHTML = '✓'; toggleDiv.style.color = playerInstance.options.theme || '#fff'; }
                        } else {
                            item.classList.remove('dplayer-setting-item-active');
                            if (toggleDiv) toggleDiv.innerHTML = '';
                        }
                    }
                });
            } else {
                // In main settings menu: show main modes, hide back button and offset items
                videoModeSettingItems.forEach(item => {
                    item.style.display = 'flex';
                    const itemMode = item.classList.contains('dplayer-setting-video-mode-contain') ? 'contain' :
                                     item.classList.contains('dplayer-setting-video-mode-cover') ? 'cover' : 
                                     item.classList.contains('dplayer-setting-video-mode-fill') ? 'fill' : null;
                    const toggleDiv = item.querySelector('.dplayer-toggle');
                    if (itemMode === currentVideoMode) {
                        item.classList.add('dplayer-setting-item-active');
                        if (toggleDiv) { toggleDiv.innerHTML = '✓'; toggleDiv.style.color = playerInstance.options.theme || '#fff'; }
                    } else {
                        item.classList.remove('dplayer-setting-item-active');
                        if (toggleDiv) toggleDiv.innerHTML = '';
                    }
                    // Add arrow for submenu indication on "画面裁剪"
                    if (itemMode === 'cover' && toggleDiv) {
                        toggleDiv.innerHTML = item.classList.contains('dplayer-setting-item-active') ? '✓ >' : '>';
                    }
                });
                backButtonFromOffsetMenu.style.display = 'none';
                videoOffsetYSettingItems.forEach(item => item.style.display = 'none');
            }
        }
        
        applyVideoStyles(); 
        updateActiveStates();

    }

    setTimeout(() => {
        if (dp === timeoutPlayer) addCustomVideoViewSettings(dp);
    }, 100);

    setTimeout(function() {
        if (dp !== timeoutPlayer || (dp.video && dp.video.currentTime > 0)) return;
        const loadingDiv = document.getElementById('loading');
        if (loadingDiv && loadingDiv.style.display !== 'none') {
            loadingDiv.innerHTML = `
                <div class="loading-spinner"></div>
                <div style="font-size: 12px; color: #aaa; margin-top: 10px;">如长时间无响应，请尝试其他视频源</div>
            `; // Ensured "视频加载时间较长..." is removed
        }
    }, 10000);
    if (bindPlaybackFullscreen) {
        bindPlaybackFullscreen();
        return;
    }
    (function(){ 
        const fsContainer = document.getElementById('playerContainer');
        if (!dp || !fsContainer) return; // Guard against dp or container not being ready

        let landscapeFallbackTimer = null;

        function getInvoke() {
            if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
                return window.__TAURI_INTERNALS__.invoke;
            }
            if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
                return window.__TAURI__.core.invoke;
            }
            return null;
        }

        function isPhonePlayback() {
            const ua = navigator.userAgent || '';
            if (/Android|iPhone|iPod|iPad|Mobile/i.test(ua)) return true;
            return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 920);
        }

        function isPortraitViewport() {
            return window.innerHeight > window.innerWidth;
        }

        function isPortraitFullscreen() {
            return document.body.classList.contains('player-portrait-fullscreen');
        }

        function syncLandscapeFallback() {
            if (!document.body.classList.contains('dplayer-custom-fullscreen-mode') || !isPhonePlayback() || isPortraitFullscreen()) {
                document.body.classList.remove('player-force-landscape');
                return;
            }
            document.body.classList.toggle('player-force-landscape', isPortraitViewport());
        }

        async function setNativeLandscape(landscape, portrait) {
            const invoke = getInvoke();
            if (!invoke) return;
            try {
                await invoke('set_playback_orientation', { landscape: landscape, portrait: !!portrait });
            } catch (err) {
                console.warn('Native landscape orientation failed:', err);
            }
        }

        async function lockBrowserLandscape(landscape, portrait) {
            try {
                if (landscape || portrait) {
                    if (screen.orientation && typeof screen.orientation.lock === 'function') {
                        await screen.orientation.lock(landscape ? 'landscape' : 'portrait');
                    }
                } else if (screen.orientation && typeof screen.orientation.unlock === 'function') {
                    screen.orientation.unlock();
                }
            } catch (err) {
                console.warn('Browser orientation lock failed:', err);
            }
        }

        async function enterWindowFullscreen() {
            let success = false;
            if (window.__TAURI__ && window.__TAURI__.window) {
                if (window.__TAURI__.window.appWindow) {
                    await window.__TAURI__.window.appWindow.setFullscreen(true);
                    success = true;
                } else if (window.__TAURI__.window.getCurrent) {
                    const { getCurrent } = window.__TAURI__.window;
                    await getCurrent().setFullscreen(true);
                    success = true;
                }
            }
            const elementToFullscreen = document.documentElement;
            if (!success && elementToFullscreen && typeof elementToFullscreen.requestFullscreen === 'function') {
                elementToFullscreen.requestFullscreen({ navigationUI: "hide" }).catch(err => {
                    console.warn('Document fullscreen with navigationUI: "hide" failed, trying without:', err);
                    elementToFullscreen.requestFullscreen().catch(e => console.warn('Fallback document fullscreen failed:', e));
                });
            } else if (!success && fsContainer.requestFullscreen) {
                fsContainer.requestFullscreen({ navigationUI: "hide" }).catch(err => {
                    console.warn('Element fullscreen with navigationUI: "hide" failed, trying without:', err);
                    fsContainer.requestFullscreen().catch(e => console.warn('Fallback element fullscreen failed:', e));
                });
            }
        }

        async function exitWindowFullscreen() {
            let success = false;
            if (window.__TAURI__ && window.__TAURI__.window) {
                if (window.__TAURI__.window.appWindow) {
                    await window.__TAURI__.window.appWindow.setFullscreen(false);
                    success = true;
                } else if (window.__TAURI__.window.getCurrent) {
                    const { getCurrent } = window.__TAURI__.window;
                    await getCurrent().setFullscreen(false);
                    success = true;
                }
            }
            if (!success && document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(err => console.warn('Document exit fullscreen failed:', err));
            }
        }

        window.addEventListener('resize', syncLandscapeFallback);
        window.addEventListener('orientationchange', syncLandscapeFallback);

        let pushedFullscreenHistory = false;
        let ignoreNextFullscreenPopstate = false;

        function isPlayerFullscreen() {
            if (document.body.classList.contains('dplayer-custom-fullscreen-mode')) return true;
            if (!dp || !dp.fullScreen || typeof dp.fullScreen.isFullScreen !== 'function') return false;
            return dp.fullScreen.isFullScreen('web') || dp.fullScreen.isFullScreen('browser');
        }

        function cancelPlayerFullscreen() {
            if (!dp || !dp.fullScreen || typeof dp.fullScreen.cancel !== 'function') {
                document.body.classList.remove('dplayer-custom-fullscreen-mode');
                document.body.classList.remove('player-force-landscape');
                document.body.classList.remove('player-portrait-fullscreen');
                if (isPhonePlayback()) {
                    lockBrowserLandscape(false);
                    setNativeLandscape(false);
                }
                return;
            }
            if (dp.fullScreen.isFullScreen('browser')) dp.fullScreen.cancel('browser');
            if (dp.fullScreen.isFullScreen('web')) dp.fullScreen.cancel('web');
            if (document.body.classList.contains('dplayer-custom-fullscreen-mode')) {
                dp.fullScreen.cancel('web');
            }
        }

        function rememberFullscreenHistory() {
            if (!isPhonePlayback() || pushedFullscreenHistory) return;
            history.pushState({ yuzhouPlaybackFullscreen: true }, '');
            pushedFullscreenHistory = true;
        }

        let fullscreenExitUrl = '';
        function clearFullscreenHistory() {
            if (!pushedFullscreenHistory) return;
            pushedFullscreenHistory = false;
            if (history.state && history.state.yuzhouPlaybackFullscreen) {
                ignoreNextFullscreenPopstate = true;
                fullscreenExitUrl = window.location.href;
                history.back();
            }
        }

        async function restorePortraitPlayback() {
            if (!isPhonePlayback()) return;
            await lockBrowserLandscape(false);
            await setNativeLandscape(false);
        }

        window.exitPlaybackFullscreen = function() {
            if (isPlayerFullscreen()) {
                cancelPlayerFullscreen();
                return true;
            }
            restorePortraitPlayback();
            return false;
        };

        window.addEventListener('popstate', function() {
            if (ignoreNextFullscreenPopstate) {
                ignoreNextFullscreenPopstate = false;
                if (fullscreenExitUrl) history.replaceState(history.state, '', fullscreenExitUrl);
                return;
            }
            if (pushedFullscreenHistory || isPlayerFullscreen()) {
                if (window.playerPageUrl) history.replaceState(history.state, '', window.playerPageUrl);
                pushedFullscreenHistory = false;
                cancelPlayerFullscreen();
            }
        });

        window.addEventListener('pagehide', function() {
            restorePortraitPlayback();
        });

        async function applyPhoneFullscreenOrientation() {
            if (landscapeFallbackTimer) {
                clearTimeout(landscapeFallbackTimer);
                landscapeFallbackTimer = null;
            }
            const portrait = isPortraitFullscreen();
            await setNativeLandscape(!portrait, portrait);
            await lockBrowserLandscape(!portrait, portrait);
            if (!portrait) {
                landscapeFallbackTimer = setTimeout(syncLandscapeFallback, 350);
            }
            syncLandscapeFallback();
        }

        async function enterPlaybackFullscreen() {
            try {
                document.body.classList.add('dplayer-custom-fullscreen-mode');
                const playerHeaderOnEnter = document.querySelector('.player-header');
                if (playerHeaderOnEnter) {
                    playerHeaderOnEnter.style.display = 'none';
                }

                await enterWindowFullscreen();

                if (isPhonePlayback()) {
                    rememberFullscreenHistory();
                    await applyPhoneFullscreenOrientation();
                }
                if (typeof revealLockControls === 'function') revealLockControls();
            } catch (err) {
                console.error('Error setting Tauri window to fullscreen or web fullscreen:', err);
                document.body.classList.add('dplayer-custom-fullscreen-mode');
                if (isPhonePlayback()) {
                    rememberFullscreenHistory();
                    const portrait = isPortraitFullscreen();
                    await setNativeLandscape(!portrait, portrait);
                    syncLandscapeFallback();
                }
                if (typeof revealLockControls === 'function') revealLockControls();
            }
        }

        async function leavePlaybackFullscreen() {
            document.body.classList.remove('player-portrait-fullscreen');
            try {
                if (landscapeFallbackTimer) {
                    clearTimeout(landscapeFallbackTimer);
                    landscapeFallbackTimer = null;
                }
                document.body.classList.remove('dplayer-custom-fullscreen-mode');
                document.body.classList.remove('player-force-landscape');
                const playerHeaderOnExit = document.querySelector('.player-header');
                if (playerHeaderOnExit) {
                    playerHeaderOnExit.style.display = '';
                }

                await restorePortraitPlayback();
                await exitWindowFullscreen();
                clearFullscreenHistory();
                document.body.classList.remove('lock-controls-visible');
            } catch (err) {
                console.error('Error exiting Tauri window fullscreen:', err);
                document.body.classList.remove('player-force-landscape');
                document.body.classList.remove('lock-controls-visible');
                restorePortraitPlayback();
                if (document.exitFullscreen) {
                    document.exitFullscreen().catch(e => console.warn('Fallback document exit fullscreen failed:', e));
                }
            }
        }

        if (isPhonePlayback()) {
            document.body.classList.add('player-phone-playback');
        }

        function bindPhoneFullscreenButton(button, portrait) {
            if (!button || button.dataset.phoneFullscreenBound === '1') return;
            button.dataset.phoneFullscreenBound = '1';
            if (isPhonePlayback()) {
                const label = portrait ? '竖屏全屏' : '横屏全屏';
                button.dataset.balloon = label;
                button.setAttribute('aria-label', label);
            }
            button.addEventListener('click', function(event) {
                if (!isPhonePlayback()) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (isPlayerFullscreen()) {
                    if (isPortraitFullscreen() === portrait) {
                        cancelPlayerFullscreen();
                    } else {
                        document.body.classList.toggle('player-portrait-fullscreen', portrait);
                        applyPhoneFullscreenOrientation();
                    }
                    return;
                }
                document.body.classList.toggle('player-portrait-fullscreen', portrait);
                if (dp.fullScreen && typeof dp.fullScreen.request === 'function') {
                    dp.fullScreen.request('web');
                } else {
                    enterPlaybackFullscreen();
                }
            }, true);
        }

        bindPlaybackFullscreen = function() {
            dp.on('fullscreen', enterPlaybackFullscreen);
            dp.on('webfullscreen', enterPlaybackFullscreen);
            dp.on('fullscreen_cancel', leavePlaybackFullscreen);
            dp.on('webfullscreen_cancel', leavePlaybackFullscreen);
            bindPhoneFullscreenButton((dp.template && dp.template.webFullButton) || document.querySelector('.dplayer-full-in-icon'), true);
            bindPhoneFullscreenButton((dp.template && dp.template.browserFullButton) || document.querySelector('.dplayer-full-icon'), false);
            // 全屏状态下切换剧集时保持全屏
            if (document.body.classList.contains('dplayer-custom-fullscreen-mode') && dp.fullScreen) {
                dp.fullScreen.request('web');
            }
        };
        bindPlaybackFullscreen();
    })();
}

class CustomHlsJsLoader extends Hls.DefaultConfig.loader {
    constructor(config) {
        super(config);
        const load = this.load.bind(this);
        this.load = function(context, config, callbacks) {
            if (context.type === 'manifest' || context.type === 'level') {
                const onSuccess = callbacks.onSuccess;
                callbacks.onSuccess = function(response, stats, context) {
                    if (response.data && typeof response.data === 'string') {
                        response.data = filterAdsFromM3U8(response.data, true);
                    }
                    return onSuccess(response, stats, context);
                };
            }
            load(context, config, callbacks);
        };
    }
}

function getM3U8SegmentHost(uri) {
    if (!uri) return '';
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
        try {
            return new URL(uri).host;
        } catch (e) {
            return '';
        }
    }
    return '';
}

function getM3U8KeyMethod(keyLine) {
    if (!keyLine) return 'OTHER';
    if (keyLine.indexOf('METHOD=NONE') !== -1) return 'NONE';
    if (keyLine.indexOf('METHOD=AES-128') !== -1) return 'AES-128';
    return 'OTHER';
}

function filterAdsFromM3U8(m3u8Content, strictMode = false) {
    if (!m3u8Content) return '';
    if (/#EXT-X-(STREAM-INF|MAP|BYTERANGE)/.test(m3u8Content)) {
        return m3u8Content;
    }

    const lines = m3u8Content.replace(/\r/g, '').split('\n');
    const preamble = [];
    const segments = [];
    let pendingTags = [];
    let currentKey = '';
    let sawSegment = false;
    let hasEndList = false;

    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (!trimmed) continue;
        if (trimmed === '#EXT-X-ENDLIST') {
            hasEndList = true;
            continue;
        }

        if (trimmed.startsWith('#EXT-X-KEY')) {
            currentKey = trimmed;
            pendingTags.push(trimmed);
            continue;
        }

        if (trimmed.startsWith('#EXTINF')) {
            pendingTags.push(trimmed);
            continue;
        }

        if (trimmed.startsWith('#')) {
            if (!sawSegment && pendingTags.length === 0 && trimmed.indexOf('#EXT-X-DISCONTINUITY') === -1) {
                preamble.push(trimmed);
            } else {
                pendingTags.push(trimmed);
            }
            continue;
        }

        sawSegment = true;
        const extinf = pendingTags.find(tag => tag.startsWith('#EXTINF')) || '#EXTINF:0,';
        const duration = parseFloat((extinf.split(':')[1] || '0').split(',')[0]) || 0;
        const keyLine = [...pendingTags].reverse().find(tag => tag.startsWith('#EXT-X-KEY')) || currentKey;
        segments.push({
            uri: trimmed,
            duration: duration,
            host: getM3U8SegmentHost(trimmed),
            key: keyLine,
            keyMethod: getM3U8KeyMethod(keyLine),
            extinf: extinf,
            discontinuityBefore: pendingTags.some(tag => tag.indexOf('#EXT-X-DISCONTINUITY') !== -1)
        });
        pendingTags = [];
    }

    if (segments.length === 0) return m3u8Content;

    const hostCount = {};
    const keyCount = {};
    segments.forEach(segment => {
        const hostKey = segment.host || '__self__';
        hostCount[hostKey] = (hostCount[hostKey] || 0) + 1;
        keyCount[segment.keyMethod] = (keyCount[segment.keyMethod] || 0) + 1;
    });

    const mainHost = Object.keys(hostCount).sort((a, b) => hostCount[b] - hostCount[a])[0];
    const mainKeyMethod = Object.keys(keyCount).sort((a, b) => keyCount[b] - keyCount[a])[0];

    const keptIndexes = [];
    segments.forEach((segment, index) => {
        const hostKey = segment.host || '__self__';
        const foreignHost = hostKey !== mainHost;
        const keySwitchedToClear = mainKeyMethod === 'AES-128' && segment.keyMethod === 'NONE';
        if (!foreignHost && !keySwitchedToClear) {
            keptIndexes.push(index);
        }
    });

    if (keptIndexes.length === 0 || keptIndexes.length === segments.length || keptIndexes.length < segments.length * 0.7) {
        return m3u8Content;
    }

    const output = preamble.slice();
    let lastKey = '';
    let previousKeptIndex = -1;

    keptIndexes.forEach(index => {
        const segment = segments[index];
        const removedBetween = previousKeptIndex !== -1 && index > previousKeptIndex + 1;
        if (removedBetween || (previousKeptIndex !== -1 && segment.discontinuityBefore)) {
            output.push('#EXT-X-DISCONTINUITY');
        }
        if (segment.key && segment.key !== lastKey) {
            output.push(segment.key);
            lastKey = segment.key;
        }
        output.push(segment.extinf);
        output.push(segment.uri);
        previousKeptIndex = index;
    });

    if (hasEndList) output.push('#EXT-X-ENDLIST');
    return output.join('\n');
}
