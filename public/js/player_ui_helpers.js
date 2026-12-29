// Player UI Helper Functions

function showShortcutHint(text, direction, options) {
    const hintElement = document.getElementById('shortcutHint');
    const textElement = document.getElementById('shortcutText');
    const iconElement = document.getElementById('shortcutIcon');
    if (!hintElement || !textElement || !iconElement) return;
    if (shortcutHintTimeout) clearTimeout(shortcutHintTimeout);
    const sticky = !!(options && options.sticky);
    textElement.textContent = text;
    hintElement.classList.toggle('speed-hint', sticky);
    iconElement.innerHTML = direction === 'left' ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>' : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>';
    hintElement.classList.add('show');
    if (sticky) return;
    shortcutHintTimeout = setTimeout(() => hintElement.classList.remove('show'), 2000);
}

function hideShortcutHint() {
    const hintElement = document.getElementById('shortcutHint');
    if (shortcutHintTimeout) clearTimeout(shortcutHintTimeout);
    if (hintElement) {
        hintElement.classList.remove('show');
        hintElement.classList.remove('speed-hint');
    }
}

function showError(message) {
    console.warn('播放失败:', message);
    document.getElementById('loading').style.display = 'none';
    document.getElementById('error').style.display = 'flex';
    document.getElementById('error-message').textContent = message;
}

const EPISODE_RANGE_SIZE = 20;
let episodeRangeStart = 0;

function episodeRangeStartFor(index) {
    const safeIndex = Math.max(0, index || 0);
    return Math.floor(safeIndex / EPISODE_RANGE_SIZE) * EPISODE_RANGE_SIZE + 1;
}

function updateEpisodeInfo() {
    const info = document.getElementById('episodeInfo');
    if (!info) return;
    if (currentEpisodes.length > 0) {
        info.textContent = `第 ${currentEpisodeIndex + 1} / ${currentEpisodes.length} 集`;
    } else {
        info.textContent = '无集数信息';
    }
}

function updateButtonStates() {
    const prevButton = document.getElementById('prevButton');
    const nextButton = document.getElementById('nextButton');
    if (!prevButton || !nextButton) return;

    if (currentEpisodeIndex > 0) {
        prevButton.classList.remove('bg-gray-700', 'cursor-not-allowed');
        prevButton.classList.add('bg-[#222]', 'hover:bg-[#333]');
        prevButton.removeAttribute('disabled');
    } else {
        prevButton.classList.add('bg-gray-700', 'cursor-not-allowed');
        prevButton.classList.remove('bg-[#222]', 'hover:bg-[#333]');
        prevButton.setAttribute('disabled', '');
    }

    if (currentEpisodeIndex < currentEpisodes.length - 1) {
        nextButton.classList.remove('bg-gray-700', 'cursor-not-allowed');
        nextButton.classList.add('bg-[#222]', 'hover:bg-[#333]');
        nextButton.removeAttribute('disabled');
    } else {
        nextButton.classList.add('bg-gray-700', 'cursor-not-allowed');
        nextButton.classList.remove('bg-[#222]', 'hover:bg-[#333]');
        nextButton.setAttribute('disabled', '');
    }
}

function selectEpisodeRange(start) {
    const nextStart = Number(start) || 1;
    episodeRangeStart = nextStart;
    renderEpisodes(false);
}

function renderEpisodeRanges(total) {
    const ranges = document.getElementById('episodeRanges');
    if (!ranges) return;
    if (total <= EPISODE_RANGE_SIZE) {
        ranges.innerHTML = '';
        ranges.hidden = true;
        return;
    }
    ranges.hidden = false;
    let html = '';
    for (let start = 1; start <= total; start += EPISODE_RANGE_SIZE) {
        const end = Math.min(total, start + EPISODE_RANGE_SIZE - 1);
        const selected = start === episodeRangeStart;
        html += `<button type="button" role="tab" data-action="selectEpisodeRange" data-start="${start}" aria-selected="${selected ? 'true' : 'false'}">${start}-${end}</button>`;
    }
    ranges.innerHTML = html;
}

function renderEpisodes(followCurrent) {
    const episodesList = document.getElementById('episodesList');
    if (!episodesList) return;

    if (!currentEpisodes || currentEpisodes.length === 0) {
        episodeRangeStart = 0;
        renderEpisodeRanges(0);
        episodesList.innerHTML = '<div class="player-episode-empty">没有可用的集数</div>';
        return;
    }

    if (followCurrent !== false || !episodeRangeStart) {
        episodeRangeStart = episodeRangeStartFor(currentEpisodeIndex);
    }
    const total = currentEpisodes.length;
    const rangeStart = total <= EPISODE_RANGE_SIZE ? 1 : episodeRangeStart;
    const rangeEnd = total <= EPISODE_RANGE_SIZE ? total : Math.min(total, rangeStart + EPISODE_RANGE_SIZE - 1);
    renderEpisodeRanges(total);

    const indexes = [];
    for (let number = rangeStart; number <= rangeEnd; number++) indexes.push(number - 1);
    if (episodesReversed) indexes.reverse();

    let html = '';
    indexes.forEach((realIndex) => {
        const isActive = realIndex === currentEpisodeIndex;
        const label = escapeHtml(getEpisodeLabel({ name: currentEpisodeNames[realIndex] }, realIndex));
        html += `
            <button id="episode-${realIndex}" type="button"
                    data-action="playEpisode" data-index="${realIndex}"
                    class="episode-btn${isActive ? ' episode-active' : ''}" title="${label}" aria-label="${label}">
                ${realIndex + 1}
            </button>
        `;
    });
    episodesList.innerHTML = html;
}

function updateOrderButton() {
    const orderText = document.getElementById('orderText');
    if (orderText) orderText.textContent = episodesReversed ? '正序' : '倒序';
}

function showPositionRestoreHint(position) {
    if (!position || position < 10) return;
    const hint = document.createElement('div');
    hint.className = 'position-restore-hint';
    hint.innerHTML = `<div class="hint-content">已从 ${formatTime(position)} 继续播放</div>`;
    
    const playerContainer = document.querySelector('.player-container'); 
    if (playerContainer) { 
        playerContainer.appendChild(hint);
    } else {
        console.warn("Player container not found for position hint.");
        return; 
    }
    
    setTimeout(() => {
        hint.classList.add('show');
        setTimeout(() => {
            hint.classList.remove('show');
            setTimeout(() => hint.remove(), 300);
        }, 3000);
    }, 100);
}

function formatTime(seconds) {
    if (isNaN(seconds)) return '00:00';
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
}
