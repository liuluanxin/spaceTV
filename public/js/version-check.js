const UPDATE_RELEASE_PAGE = 'https://github.com/liuluanxin/spaceTV/releases/latest';
const UPDATE_CACHE_KEY = 'appUpdateCheck';
const UPDATE_CACHE_TTL = 6 * 60 * 60 * 1000;
let updateCheckRunning = false;

function compareAppVersions(left, right) {
    const parse = function (value) {
        return String(value || '').trim().replace(/^v/i, '').split('.').map(function (part) {
            const numeric = parseInt(part, 10);
            return Number.isFinite(numeric) ? numeric : 0;
        });
    };
    const leftParts = parse(left);
    const rightParts = parse(right);
    const length = Math.max(leftParts.length, rightParts.length);
    for (let index = 0; index < length; index += 1) {
        const leftValue = leftParts[index] || 0;
        const rightValue = rightParts[index] || 0;
        if (leftValue > rightValue) return 1;
        if (leftValue < rightValue) return -1;
    }
    return 0;
}

async function fetchLatestAppVersion() {
    try {
        const cached = JSON.parse(localStorage.getItem(UPDATE_CACHE_KEY) || 'null');
        if (cached && cached.version && Date.now() - cached.time < UPDATE_CACHE_TTL) return cached.version;
    } catch (error) {}

    let latest = '';
    try {
        const release = await executeApiRequest('https://api.github.com/repos/liuluanxin/spaceTV/releases/latest', {
            headers: { Accept: 'application/vnd.github+json' },
            timeoutSecs: 8,
            sourceForLog: 'VersionCheck'
        });
        latest = String((release && release.tag_name) || '').trim().replace(/^v/i, '');
    } catch (error) {}
    if (!latest) {
        const text = await executeApiRequest('https://raw.githubusercontent.com/liuluanxin/spaceTV/main/public/VERSION.txt', {
            asText: true,
            timeoutSecs: 8,
            sourceForLog: 'VersionCheck'
        });
        latest = String(text || '').trim().replace(/^v/i, '');
    }
    if (!/^\d+(\.\d+)*$/.test(latest)) throw new Error('版本号无效');
    localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify({ version: latest, time: Date.now() }));
    return latest;
}

async function checkForAppUpdate() {
    const label = document.getElementById('appVersionLabel');
    if (!label || updateCheckRunning || label.querySelector('.app-update-btn')) return;
    updateCheckRunning = true;
    try {
        const current = window.APP_VERSION || SITE_CONFIG.version;
        const latest = await fetchLatestAppVersion();
        if (compareAppVersions(latest, current) <= 0) return;
        label.textContent = '版本 ' + current;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'app-update-btn';
        button.textContent = '发现新版 ' + latest;
        button.addEventListener('click', function () { openExternalUrl(UPDATE_RELEASE_PAGE); });
        label.appendChild(button);
    } catch (error) {
        console.warn('版本检测失败:', error);
    } finally {
        updateCheckRunning = false;
    }
}
