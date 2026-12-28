// Douban UI rendering helpers.

const doubanCoverCache = new Map();
const DOUBAN_COVER_PLACEHOLDER = 'image/nomedia.png?v=yuzhou1';

function normalizeDoubanCoverUrl(itemOrUrl) {
    let coverImage = '';
    if (typeof itemOrUrl === 'string') {
        coverImage = itemOrUrl;
    } else if (itemOrUrl) {
        coverImage = itemOrUrl.cover_url || itemOrUrl.cover || '';
    }
    if (coverImage && coverImage.includes('doubanio.com')) {
        coverImage = coverImage.replace(/@.*?$/, '');
    }
    return coverImage;
}

function getTauriInvoke() {
    if (typeof tauriConstants !== 'undefined' && tauriConstants.invoke) {
        return tauriConstants.invoke;
    }
    if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
        return window.__TAURI_INTERNALS__.invoke;
    }
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
        return window.__TAURI__.core.invoke;
    }
    return null;
}

const doubanCoverInflight = new Map();
const DOUBAN_COVER_CACHE_LIMIT = 240;
let coverObserver = null;

function base64ToBlob(base64, type) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: type || 'image/jpeg' });
}

function rememberCover(coverUrl, objectUrl) {
    doubanCoverCache.set(coverUrl, objectUrl);
    if (doubanCoverCache.size <= DOUBAN_COVER_CACHE_LIMIT) return;
    const inUse = new Set(Array.from(document.querySelectorAll('img[data-cover-url]'), img => img.getAttribute('src')));
    const ambient = document.getElementById('app-ambient');
    if (ambient && ambient.dataset.src) inUse.add(ambient.dataset.src);
    for (const [key, value] of doubanCoverCache) {
        if (doubanCoverCache.size <= DOUBAN_COVER_CACHE_LIMIT) break;
        if (value === objectUrl || inUse.has(value)) continue;
        doubanCoverCache.delete(key);
        URL.revokeObjectURL(value);
    }
}

const COVER_STORE_NAME = 'spacetv-covers-v1';
const COVER_STORE_LIMIT = 600;
const COVER_STORE_TTL = 7 * 24 * 60 * 60 * 1000;
const coverFailures = new Map();
let coverStorePromise = null;
let coverStoreWrites = 0;

function openCoverStore() {
    if (!coverStorePromise) {
        coverStorePromise = window.caches ? caches.open(COVER_STORE_NAME).catch(() => null) : Promise.resolve(null);
    }
    return coverStorePromise;
}

function getCoverStoreKey(coverUrl) {
    return new URL('/__cover__/' + encodeURIComponent(coverUrl), window.location.href).href;
}

async function readStoredCover(coverUrl) {
    try {
        const store = await openCoverStore();
        if (!store) return null;
        const key = getCoverStoreKey(coverUrl);
        const response = await store.match(key);
        if (!response) return null;
        const savedAt = Number(response.headers.get('x-saved-at') || 0);
        if (Date.now() - savedAt > COVER_STORE_TTL) {
            store.delete(key).catch(() => {});
            return null;
        }
        return await response.blob();
    } catch (error) {
        return null;
    }
}

async function storeCover(coverUrl, blob) {
    try {
        const store = await openCoverStore();
        if (!store) return;
        await store.put(getCoverStoreKey(coverUrl), new Response(blob, {
            headers: { 'content-type': blob.type || 'image/jpeg', 'x-saved-at': String(Date.now()) }
        }));
        if (coverStoreWrites++ % 50 === 0) {
            const keys = await store.keys();
            const extra = keys.length - COVER_STORE_LIMIT;
            if (extra > 0) await Promise.all(keys.slice(0, extra + 50).map(key => store.delete(key)));
        }
    } catch (error) {}
}

async function downloadCover(coverUrl, invoke) {
    const result = await invoke('fetch_image', { url: coverUrl });
    if (!result || !result.base64) throw new Error('Empty image');
    return base64ToBlob(result.base64, result.content_type);
}

async function loadCoverBlob(coverUrl, invoke) {
    const stored = await readStoredCover(coverUrl);
    if (stored && stored.size) return stored;
    let blob;
    try {
        blob = await downloadCover(coverUrl, invoke);
    } catch (error) {
        await new Promise(resolve => setTimeout(resolve, 800));
        blob = await downloadCover(coverUrl, invoke);
    }
    storeCover(coverUrl, blob);
    return blob;
}

function fetchCoverObjectUrl(coverUrl, invoke) {
    if (doubanCoverCache.has(coverUrl)) {
        const cached = doubanCoverCache.get(coverUrl);
        doubanCoverCache.delete(coverUrl);
        doubanCoverCache.set(coverUrl, cached);
        return Promise.resolve(cached);
    }
    if (doubanCoverInflight.has(coverUrl)) return doubanCoverInflight.get(coverUrl);
    const failedAt = coverFailures.get(coverUrl);
    if (failedAt && Date.now() - failedAt < 30000) return Promise.reject(new Error('Cover unavailable'));
    const request = loadCoverBlob(coverUrl, invoke).then(blob => {
        coverFailures.delete(coverUrl);
        const objectUrl = URL.createObjectURL(blob);
        rememberCover(coverUrl, objectUrl);
        return objectUrl;
    }, error => {
        coverFailures.set(coverUrl, Date.now());
        throw error;
    }).finally(() => doubanCoverInflight.delete(coverUrl));
    doubanCoverInflight.set(coverUrl, request);
    return request;
}

function getCoverFallbacks(img) {
    const raw = img.getAttribute('data-cover-fallbacks');
    if (!raw) return [];
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list.filter(Boolean) : [];
    } catch (error) {
        return [];
    }
}

async function loadCoverImage(img) {
    if (!img) return;
    const coverUrl = img.getAttribute('data-cover-url');
    if (!coverUrl || coverUrl === DOUBAN_COVER_PLACEHOLDER) return;

    const invoke = getTauriInvoke();
    if (!invoke) {
        img.src = coverUrl;
        return;
    }

    const candidates = [coverUrl].concat(getCoverFallbacks(img));
    for (const candidate of candidates) {
        try {
            const objectUrl = await fetchCoverObjectUrl(candidate, invoke);
            if (img.getAttribute('data-cover-url') !== coverUrl) return;
            if (candidate !== coverUrl) img.setAttribute('data-cover-url', candidate);
            img.classList.remove('object-contain');
            img.src = objectUrl;
            return;
        } catch (error) {
            if (img.getAttribute('data-cover-url') !== coverUrl) return;
        }
    }
    img.src = DOUBAN_COVER_PLACEHOLDER;
    img.classList.add('object-contain');
}

function hydrateCoverImages(root) {
    const scope = root || document;
    if (!coverObserver && typeof IntersectionObserver === 'function') {
        coverObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                coverObserver.unobserve(entry.target);
                loadCoverImage(entry.target);
            });
        }, { rootMargin: '400px' });
    }
    scope.querySelectorAll('img[data-cover-url]').forEach(img => {
        const coverUrl = img.getAttribute('data-cover-url');
        if (!coverUrl || coverUrl === DOUBAN_COVER_PLACEHOLDER) return;
        const current = img.getAttribute('src') || '';
        if (current.startsWith('blob:') && doubanCoverCache.get(coverUrl) === current) return;
        if (!coverObserver || doubanCoverCache.has(coverUrl) || img.closest('#home-hero')) {
            loadCoverImage(img);
            return;
        }
        coverObserver.observe(img);
    });
}

let homeHeroItems = [];
let homeHeroIndex = 0;
let homeHeroTimer = null;
let homeHeroSectionTitle = '今日推荐';

function stopHomeHeroAutoplay() {
    if (homeHeroTimer) {
        clearInterval(homeHeroTimer);
        homeHeroTimer = null;
    }
}

function startHomeHeroAutoplay() {
    stopHomeHeroAutoplay();
    if (homeHeroItems.length < 2) return;
    homeHeroTimer = setInterval(() => {
        const hero = document.getElementById('home-hero');
        if (document.hidden || !hero || !hero.offsetParent) return;
        const rect = hero.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
        homeHeroIndex = (homeHeroIndex + 1) % homeHeroItems.length;
        renderHomeHeroSlide();
    }, 5000);
}

function renderHomeHeroSlide() {
    const hero = document.getElementById('home-hero');
    const item = homeHeroItems[homeHeroIndex];
    if (!hero || !item) return;
    const safeTitle = escapeHtml(item.title || '今日推荐');
    const coverImage = normalizeDoubanCoverUrl(item);
    const hasCover = !!coverImage && coverImage !== DOUBAN_COVER_PLACEHOLDER;
    const dotsHtml = homeHeroItems.length > 1
        ? `<div class="cinema-hero-dots">${homeHeroItems.map((_, index) => `<button type="button" class="cinema-hero-dot${index === homeHeroIndex ? ' cinema-hero-dot-active' : ''}" data-hero-index="${index}" aria-label="第${index + 1}张推荐"></button>`).join('')}</div>`
        : '';
    hero.innerHTML = `
        <div class="cinema-hero-media ${hasCover ? '' : 'cinema-hero-fallback'}">
            ${hasCover ? `<img src="${doubanCoverCache.get(coverImage) || DOUBAN_COVER_PLACEHOLDER}" data-cover-url="${escapeHtml(coverImage)}" alt="${safeTitle}" referrerpolicy="no-referrer">` : ''}
        </div>
        <div class="cinema-hero-title">${safeTitle}</div>
        ${dotsHtml}
    `;
    hero.dataset.action = 'douban-watch';
    hero.dataset.title = item.title || '';
    hero.setAttribute('role', 'button');
    hero.setAttribute('aria-label', `播放${item.title || ''}`);
    hydrateCoverImages(hero);
    const next = homeHeroItems[(homeHeroIndex + 1) % homeHeroItems.length];
    const nextCover = next && next !== item ? normalizeDoubanCoverUrl(next) : '';
    const invoke = getTauriInvoke();
    if (invoke && nextCover && nextCover !== DOUBAN_COVER_PLACEHOLDER) fetchCoverObjectUrl(nextCover, invoke).catch(() => {});
}

function showHomeHeroSlide(index) {
    if (!homeHeroItems.length) return;
    homeHeroIndex = ((index % homeHeroItems.length) + homeHeroItems.length) % homeHeroItems.length;
    renderHomeHeroSlide();
    startHomeHeroAutoplay();
}

function bindHomeHeroSwipe() {
    const hero = document.getElementById('home-hero');
    if (!hero || hero.dataset.swipeBound === '1') return;
    hero.dataset.swipeBound = '1';

    let start = null;
    let suppressClickUntil = 0;

    hero.addEventListener('pointerdown', function (event) {
        if (homeHeroItems.length < 2 || !event.isPrimary) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        start = { id: event.pointerId, x: event.clientX, y: event.clientY };
        suppressClickUntil = 0;
        stopHomeHeroAutoplay();
    });

    function finish(event, cancelled) {
        if (!start || event.pointerId !== start.id) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        start = null;
        if (!cancelled && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
            suppressClickUntil = Date.now() + 400;
            showHomeHeroSlide(homeHeroIndex + (dx < 0 ? 1 : -1));
            return;
        }
        if (homeHeroItems.length > 1) startHomeHeroAutoplay();
    }

    window.addEventListener('pointerup', function (event) { finish(event, false); });
    window.addEventListener('pointercancel', function (event) { finish(event, true); });
    hero.addEventListener('dragstart', function (event) { event.preventDefault(); });
    hero.addEventListener('click', function (event) {
        if (Date.now() < suppressClickUntil) {
            suppressClickUntil = 0;
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);
}

function renderHomeHeroCarousel(items, sectionTitle) {
    const list = Array.isArray(items) ? items.filter(item => item && item.title).slice(0, 6) : [];
    if (!list.length) return;
    homeHeroItems = list;
    homeHeroIndex = 0;
    homeHeroSectionTitle = sectionTitle || '今日推荐';
    bindHomeHeroSwipe();
    renderHomeHeroSlide();
    startHomeHeroAutoplay();
    syncAppAmbient(list[0]);
}

function syncAppAmbient(item) {
    const coverUrl = normalizeDoubanCoverUrl(item);
    const invoke = getTauriInvoke();
    if (!invoke || !coverUrl || coverUrl === DOUBAN_COVER_PLACEHOLDER) return;
    fetchCoverObjectUrl(coverUrl, invoke).then(objectUrl => {
        let ambient = document.getElementById('app-ambient');
        if (!ambient) {
            ambient = document.createElement('div');
            ambient.id = 'app-ambient';
            ambient.setAttribute('aria-hidden', 'true');
            document.body.prepend(ambient);
        }
        ambient.dataset.src = objectUrl;
        ambient.style.backgroundImage = `url("${objectUrl}")`;
    }).catch(() => {});
}

function resetHomeHero(message) {
    const hero = document.getElementById('home-hero');
    if (!hero) return;
    stopHomeHeroAutoplay();
    homeHeroItems = [];
    homeHeroIndex = 0;
    hero.removeAttribute('data-action');
    hero.removeAttribute('data-title');
    hero.removeAttribute('role');
    hero.removeAttribute('aria-label');
    hero.innerHTML = `<div class="cinema-hero-placeholder">${escapeHtml(message || '正在准备今日推荐...')}</div>`;
}

function fillAndSearch(title) {
    if (!title) return;
    const input = document.getElementById('searchInput');
    if (input) {
        input.value = title;
        search(); 
    }
}

function bindHomeCategoryScroll(wrap) {
    const syncFade = function () {
        const max = wrap.scrollWidth - wrap.clientWidth;
        wrap.classList.toggle('fade-left', wrap.scrollLeft > 2);
        wrap.classList.toggle('fade-right', wrap.scrollLeft < max - 2);
    };
    if (wrap.dataset.scrollBound === '1') {
        syncFade();
        return;
    }
    wrap.dataset.scrollBound = '1';
    wrap.addEventListener('scroll', syncFade, { passive: true });
    if (typeof ResizeObserver === 'function') {
        const observer = new ResizeObserver(syncFade);
        observer.observe(wrap);
        if (wrap.firstElementChild) observer.observe(wrap.firstElementChild);
    } else {
        window.addEventListener('resize', syncFade);
    }

    wrap.addEventListener('wheel', function (event) {
        const max = wrap.scrollWidth - wrap.clientWidth;
        if (max <= 0 || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
        const next = Math.min(max, Math.max(0, wrap.scrollLeft + event.deltaY));
        if (next === wrap.scrollLeft) return;
        event.preventDefault();
        wrap.scrollLeft = next;
    }, { passive: false });

    let drag = null;
    let suppressClick = false;
    wrap.addEventListener('pointerdown', function (event) {
        suppressClick = false;
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        drag = { x: event.clientX, left: wrap.scrollLeft, moved: false };
    });
    window.addEventListener('pointermove', function (event) {
        if (!drag) return;
        const dx = event.clientX - drag.x;
        if (!drag.moved && Math.abs(dx) < 6) return;
        drag.moved = true;
        wrap.classList.add('is-dragging');
        wrap.scrollLeft = drag.left - dx;
    });
    const endDrag = function () {
        if (!drag) return;
        suppressClick = drag.moved;
        drag = null;
        wrap.classList.remove('is-dragging');
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    wrap.addEventListener('click', function (event) {
        if (!suppressClick) return;
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);
    wrap.addEventListener('dragstart', function (event) { event.preventDefault(); });
    syncFade();
}

function renderDoubanTags(tagsToRender = [], forceMainView = false) { 
    const tagContainer = document.getElementById('douban-tags');
    if (!tagContainer) return;
    tagContainer.innerHTML = ''; 
    const fragment = document.createDocumentFragment();

    let currentActiveTagTitle;
    // 当 forceMainView 为 true 时，我们不希望任何特定分类标签被激活。
    // window.doubanCurrentTag 在这种情况下是 '__HOME__'。
    if (forceMainView || window.doubanCurrentTag === '__HOME__') {
        currentActiveTagTitle = '首页';
    } else {
        currentActiveTagTitle = window.doubanCurrentTag || (tagsToRender.length > 0 ? tagsToRender[0].title : '');
        // 确保 currentActiveTagTitle 在 tagsToRender 中有效，否则默认为第一个
        if (!tagsToRender.some(t => t.title === currentActiveTagTitle) && tagsToRender.length > 0) {
            currentActiveTagTitle = tagsToRender[0].title;
        }
    }
    
    tagsToRender.forEach(tagConfig => {
        const btn = document.createElement('button');
        btn.className = tagConfig.title === currentActiveTagTitle ? 'home-category-tab home-category-tab-active' : 'home-category-tab';
        btn.textContent = tagConfig.title;
        
        btn.onclick = function() {
            const pageHome = document.getElementById('page-home');
            const categoryViewPage = document.getElementById('page-category-view');

            if (tagConfig.home) {
                if (pageHome) pageHome.classList.remove('hidden');
                if (categoryViewPage) categoryViewPage.classList.add('hidden');
                document.querySelectorAll('#bottomNav .nav-item').forEach(item => {
                    item.classList.remove('active');
                    if (item.dataset.page === 'home') item.classList.add('active');
                });
                sessionStorage.setItem('activeTab', 'home');
                if (typeof showHomeMainFeed === 'function') showHomeMainFeed();
                window.doubanCurrentTag = '__HOME__';
                if (typeof initHomePageDoubanContent === 'function') initHomePageDoubanContent();
                window.scrollTo(0, 0);
                renderDoubanTags(tagsToRender, true);
                return;
            }

            window.doubanCurrentTag = tagConfig.title;
            if (typeof openHomeChannel === 'function') {
                openHomeChannel(tagConfig);
            }
            renderDoubanTags(tagsToRender, false);
        };
        fragment.appendChild(btn);
    });
    tagContainer.appendChild(fragment);
    const wrap = tagContainer.parentElement;
    const activeTab = tagContainer.querySelector('.home-category-tab-active');
    if (wrap && activeTab && wrap.scrollWidth > wrap.clientWidth) {
        const left = activeTab.offsetLeft - tagContainer.offsetLeft;
        const right = left + activeTab.offsetWidth;
        if (left < wrap.scrollLeft) wrap.scrollLeft = Math.max(0, left - 12);
        else if (right > wrap.scrollLeft + wrap.clientWidth) wrap.scrollLeft = right - wrap.clientWidth + 12;
    }
    if (wrap) bindHomeCategoryScroll(wrap);

    // 自动导航逻辑:
    // 只有当不是 forceMainView (即 doubanCurrentTag 不是 '__HOME__') 
    // 并且 currentActiveTagTitle 是一个有效的分类标签时，才尝试自动导航。
    if (!forceMainView && window.doubanCurrentTag !== '__HOME__' && currentActiveTagTitle && currentActiveTagTitle !== '首页') {
        const homePage = document.getElementById('page-home');
        const channelVisible = typeof isHomeChannelVisible === 'function' && isHomeChannelVisible();
        if (homePage && !homePage.classList.contains('hidden') && !channelVisible) {
            const activeTagConfig = tagsToRender.find(t => t.title === currentActiveTagTitle);
            if (activeTagConfig && typeof openHomeChannel === 'function') {
                openHomeChannel(activeTagConfig);
            }
        }
    }
}

function bindPosterCardAction(card, item) {
    if (item.vodId && item.sourceCode) {
        card.dataset.action = 'show-details';
        card.dataset.vodId = item.vodId;
        card.dataset.vodName = item.title || '';
        card.dataset.sourceCode = item.sourceCode;
        return;
    }
    card.dataset.action = 'douban-watch';
    card.dataset.title = item.title || '';
}

function renderDoubanCardsAsCarousel(data, carouselTrackElement, type, tagForContext) {
    if (!carouselTrackElement) return;
    const fragment = document.createDocumentFragment();
    if (!data || !data.subjects || !Array.isArray(data.subjects) || data.subjects.length === 0) { 
        carouselTrackElement.innerHTML = `<div class="text-gray-400 p-4">暂无内容</div>`;
        return;
    }
    data.subjects.forEach(item => { 
        const card = document.createElement("div");
        card.className = "cinema-poster-card";
        const safeTitle = escapeHtml(item.title || '');
        const safeRate = escapeHtml(item.rate || "暂无");
        const originalCoverUrl = normalizeDoubanCoverUrl(item) || DOUBAN_COVER_PLACEHOLDER;
        bindPosterCardAction(card, item);
        card.innerHTML = `
            <div class="cinema-poster-cover">
                <img src="${DOUBAN_COVER_PLACEHOLDER}" data-cover-url="${escapeHtml(originalCoverUrl)}" alt="${safeTitle}"
                    loading="lazy" referrerpolicy="no-referrer">
                <div class="cinema-poster-overlay">
                    <span>${safeTitle}</span>
                    <span class="cinema-poster-rate">${safeRate === '暂无' ? '' : '★ ' + safeRate}</span>
                </div>
            </div>
            <div class="cinema-poster-title" title="${safeTitle}">${safeTitle}</div>
            <div class="cinema-poster-meta">${item.meta ? escapeHtml(item.meta) : (safeRate === '暂无' ? '最新上线' : '评分 ' + safeRate)}</div>
        `;
        fragment.appendChild(card);
    });
    carouselTrackElement.innerHTML = ""; 
    carouselTrackElement.appendChild(fragment);
    hydrateCoverImages(carouselTrackElement);
}

function renderCategoryGridCards(data, gridContainer) {
    if (!gridContainer) return;
    const fragment = document.createDocumentFragment();
    if (!data || !data.subjects || !Array.isArray(data.subjects) || data.subjects.length === 0) {
        if (gridContainer.innerHTML === '' || gridContainer.innerHTML.includes('正在加载')) { 
            gridContainer.innerHTML = '<p class="col-span-full text-center text-gray-500 py-8">此分类下暂无内容</p>';
        }
        return;
    }
    data.subjects.forEach(item => { 
        const card = document.createElement("div");
        card.className = "cinema-poster-card cinema-grid-card";
        const safeTitle = escapeHtml(item.title || '');
        const safeRate = escapeHtml(item.rate || "暂无");
        const coverImage = normalizeDoubanCoverUrl(item) || DOUBAN_COVER_PLACEHOLDER;
        bindPosterCardAction(card, item);

        card.innerHTML = `
            <div class="cinema-poster-cover">
                <img src="${DOUBAN_COVER_PLACEHOLDER}" data-cover-url="${escapeHtml(coverImage)}" alt="${safeTitle}"
                     loading="lazy" referrerpolicy="no-referrer">
                <div class="cinema-poster-overlay">
                    <span>${safeTitle}</span>
                    <span class="cinema-poster-rate">${safeRate === '暂无' ? '' : '★ ' + safeRate}</span>
                </div>
            </div>
            <div class="cinema-poster-title" title="${safeTitle}">${safeTitle}</div>
            <div class="cinema-poster-meta">${item.meta ? escapeHtml(item.meta) : (safeRate === '暂无' ? '最新上线' : '评分 ' + safeRate)}</div>
        `;
        fragment.appendChild(card);
    });
    gridContainer.appendChild(fragment);
    hydrateCoverImages(gridContainer);
}

function renderDoubanSearchResultsGrid(data, gridContainer) {
    if (!gridContainer) return;
    const fragment = document.createDocumentFragment();

    if (!data || !data.subjects || !Array.isArray(data.subjects) || data.subjects.length === 0) {
        return;
    }

    data.subjects.forEach(item => {
        const card = document.createElement("div");
        card.className = "cinema-poster-card cinema-grid-card";
        const safeTitle = escapeHtml(item.title || '');
        const safeRate = escapeHtml(item.rate || "暂无");
        const coverImage = normalizeDoubanCoverUrl(item) || DOUBAN_COVER_PLACEHOLDER;
        bindPosterCardAction(card, item);

        card.innerHTML = `
            <div class="cinema-poster-cover">
                <img src="${DOUBAN_COVER_PLACEHOLDER}" data-cover-url="${escapeHtml(coverImage)}" alt="${safeTitle}"
                     loading="lazy" referrerpolicy="no-referrer">
                <div class="cinema-poster-overlay">
                    <span>${safeTitle}</span>
                    <span class="cinema-poster-rate">${safeRate === '暂无' ? '' : '★ ' + safeRate}</span>
                </div>
            </div>
            <div class="cinema-poster-title" title="${safeTitle}">${safeTitle}</div>
            <div class="cinema-poster-meta">${item.meta ? escapeHtml(item.meta) : (safeRate === '暂无' ? '最新上线' : '评分 ' + safeRate)}</div>
        `;
        fragment.appendChild(card);
    });
    gridContainer.appendChild(fragment);
    hydrateCoverImages(gridContainer);
}

function normalizeWatchTitle(title) {
    return String(title || '').toLowerCase().replace(/[\s·:：,，.。!！?？'"“”‘’\-—_()（）\[\]【】《》]/g, '');
}

const WATCH_EXCLUDED_WORDS = ['解说', '预告', '花絮', '幕后', '片段', '速看'];
let watchRequestId = 0;

function getWatchMatchScore(item, target) {
    const name = normalizeWatchTitle(item.vod_name);
    if (!name || !target) return 0;
    const label = String(item.vod_name || '') + String(item.type_name || '');
    if (WATCH_EXCLUDED_WORDS.some(word => label.includes(word) && !target.includes(word))) return 0;
    if (name === target) return 100;
    // 只接受片名相近的结果，避免打开同系列的其他作品
    if (name.startsWith(target) || target.startsWith(name)) {
        const shorter = Math.min(name.length, target.length);
        const longer = Math.max(name.length, target.length);
        const extra = name.length > target.length ? name.slice(target.length) : target.slice(name.length);
        if (extra === '第一季' || extra === '第1季') return 80;
        if (/^(\d|第|ii|iii)/.test(extra)) return 0;
        if (shorter >= 2 && shorter / longer >= 0.6) return 60 * shorter / longer;
    }
    return 0;
}

function rankWatchMatches(results, title) {
    const target = normalizeWatchTitle(title);
    const visible = typeof filterSearchResults === 'function' ? filterSearchResults(results) : results;
    const history = typeof getViewingHistory === 'function' ? getViewingHistory() : [];
    const watched = history.find(item => item && normalizeWatchTitle(item.title) === target);
    const watchedSource = watched ? (watched.sourceCode || watched.source_code || '') : '';

    const ranked = visible.map((item, order) => {
        if (!item || !item.vod_id) return null;
        const score = getWatchMatchScore(item, target);
        if (!score) return null;
        const episodes = typeof parsePlayableEpisodes === 'function' ? parsePlayableEpisodes(item.vod_play_url, item.vod_play_from) : [];
        const hls = episodes.length > 0 && isHlsEpisodeUrl(episodes[0].url);
        return { item, score, episodes, hls, order, watched: item.source_code === watchedSource };
    }).filter(Boolean);

    const hasExact = ranked.some(entry => entry.score === 100);
    return ranked
        .filter(entry => !hasExact || entry.score === 100)
        .sort((a, b) => (b.score - a.score) || (b.hls - a.hls) || (b.watched - a.watched) || (a.order - b.order));
}

async function isWatchStreamAvailable(entry) {
    if (!entry.hls) return false;
    const url = entry.episodes[0].url;
    try {
        if (typeof tauriConstants !== 'undefined' && tauriConstants.invoke) {
            const response = await tauriConstants.invoke('make_http_request', {
                options: { url: url, method: 'GET', headers: { 'User-Agent': API_CONFIG.search.headers['User-Agent'] }, timeout_secs: 5 }
            });
            return !!response && response.status >= 200 && response.status < 300 && String(response.body || '').trimStart().startsWith('#EXTM3U');
        }
        const response = await fetch(url);
        return response.ok && (await response.text()).trimStart().startsWith('#EXTM3U');
    } catch (error) {
        return false;
    }
}

// 并行搜索各片源，找到足够的精确匹配后不再等待慢片源
function collectWatchResults(query) {
    return new Promise(resolve => {
        const results = [];
        const target = normalizeWatchTitle(query);
        let pending = selectedAPIs.length;
        let exactSources = 0;
        let graceTimer = null;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(graceTimer);
            resolve(results.slice());
        };
        selectedAPIs.forEach(async apiId => {
            try {
                const list = typeof searchSource === 'function' ? await searchSource(apiId, query, { firstPageOnly: true }) : [];
                if (done) return;
                results.push(...list);
                if (rankWatchMatches(list, target).some(entry => entry.score === 100 && entry.hls)) {
                    exactSources++;
                    if (exactSources >= 3) finish();
                    else if (!graceTimer) graceTimer = setTimeout(finish, 2500);
                }
            } catch (error) {
                console.warn('筛选页查找播放源失败:', apiId, error);
            } finally {
                pending--;
                if (pending <= 0) finish();
            }
        });
    });
}

async function orderWatchMatchesByAvailability(ranked) {
    const probeList = ranked.filter(entry => entry.hls).slice(0, 4);
    const checks = await Promise.all(probeList.map(isWatchStreamAvailable));
    const working = probeList.filter((entry, index) => checks[index]);
    return working.concat(ranked.filter(entry => !working.includes(entry)));
}

async function watchDoubanTitle(title) {
    const query = String(title || '').trim().substring(0, (typeof SECURITY_CONFIG !== 'undefined' && SECURITY_CONFIG.maxQueryLength) || 100);
    if (!query) return;

    if (typeof selectedAPIs === 'undefined' || !selectedAPIs.length) {
        if (typeof showToast === 'function') showToast('请至少选择一个API源', 'warning');
        return;
    }

    const requestId = ++watchRequestId;
    if (typeof showLoading === 'function') showLoading('正在准备播放...');

    try {
        const ranked = rankWatchMatches(await collectWatchResults(query), query);
        if (requestId !== watchRequestId) return;
        if (!ranked.length) {
            if (typeof hideLoading === 'function') hideLoading();
            if (typeof showToast === 'function') showToast('没有找到可播放的资源', 'warning');
            return;
        }

        if (typeof showDetails !== 'function') {
            if (typeof hideLoading === 'function') hideLoading();
            return;
        }

        const candidates = (await orderWatchMatchesByAvailability(ranked)).slice(0, 3);
        for (const entry of candidates) {
            if (requestId !== watchRequestId) return;
            const match = entry.item;
            const opened = await showDetails(String(match.vod_id), match.vod_name || query, match.source_code, {
                silent: true,
                videoData: entry.episodes.length ? match : undefined,
                sources: ranked.filter((other, index) => ranked.findIndex(o => o.item.source_code === other.item.source_code) === index).map(other => other.item)
            });
            if (!opened) continue;
            const episodeButtons = document.querySelectorAll('#modal [data-action="play-episode"]');
            if (episodeButtons.length === 1) {
                await Promise.race([window.currentDetailCoverReady, new Promise(resolve => setTimeout(resolve, 1500))]);
                episodeButtons[0].click();
            }
            return;
        }
        if (typeof hideLoading === 'function') hideLoading();
        if (typeof showToast === 'function') showToast('没有找到可播放的资源', 'warning');
    } catch (error) {
        console.error('筛选页直接播放失败:', error);
        if (typeof hideLoading === 'function') hideLoading();
        if (typeof showToast === 'function') showToast('打开视频失败，请稍后重试', 'error');
    }
}
