function normalizeCustomApiUrl(value) {
    return String(value || '').trim().replace(/\/api\.php\/provide\/vod.*$/i, '').replace(/\/+$/, '');
}

// 初始化API复选框
function initAPICheckboxes() {
    const container = document.getElementById('apiCheckboxes');
    if (!container) {
        console.error("API checkboxes container not found!");
        return;
    }
    container.innerHTML = '';

    // 添加普通API组标题
    const normaldiv = document.createElement('div');
    normaldiv.id = 'normaldiv';
    normaldiv.className = 'grid grid-cols-2 gap-2';
    const normalTitle = document.createElement('div');
    normalTitle.className = 'api-group-title';
    normalTitle.textContent = '普通资源';
    normaldiv.appendChild(normalTitle);
    
    // 创建普通API源的复选框
    Object.keys(API_SITES).forEach(apiKey => { // Assuming API_SITES is global or defined elsewhere
        const api = API_SITES[apiKey];
        if (api.adult || api.unavailable) return; // 跳过成人内容和已失效的片源
        
        const checked = selectedAPIs.includes(apiKey); // selectedAPIs from app_globals.js
        
        const checkbox = document.createElement('div');
        checkbox.className = 'flex items-center';
        checkbox.innerHTML = `
            <input type="checkbox" id="api_${apiKey}" 
                   class="form-checkbox h-3 w-3 text-blue-600 bg-[#222] border border-[#333]" 
                   ${checked ? 'checked' : ''} 
                   data-api="${apiKey}">
            <label for="api_${apiKey}" class="ml-1 text-xs text-gray-400 truncate">${api.name}</label>
        `;
        normaldiv.appendChild(checkbox);
        
        // 添加事件监听器
        checkbox.querySelector('input').addEventListener('change', function() {
            updateSelectedAPIs();
            checkAdultAPIsSelected();
        });
    });
    container.appendChild(normaldiv);
    renderCustomApiCheckboxes();

    // 初始检查成人内容状态
    checkAdultAPIsSelected();
}

// 检查是否有成人API被选中
function checkAdultAPIsSelected() {
    const customApiCheckboxes = document.querySelectorAll('#customApisList .api-adult:checked'); // Assuming #customApisList exists
    
    const hasAdultSelected = customApiCheckboxes.length > 0;
    
    const yellowFilterToggle = document.getElementById('yellowFilterToggle');
    if (!yellowFilterToggle) return;

    const yellowFilterContainer = yellowFilterToggle.closest('div').parentNode;
    const filterDescription = yellowFilterContainer.querySelector('p.filter-description');
    
    if (hasAdultSelected) {
        yellowFilterToggle.checked = false;
        yellowFilterToggle.disabled = true;
        localStorage.setItem('yellowFilterEnabled', 'false');
        
        yellowFilterContainer.classList.add('filter-disabled');
        if (filterDescription) {
            filterDescription.innerHTML = '<strong class="text-pink-300">选中黄色资源站时无法启用此过滤</strong>';
        }
        
        const existingTooltip = yellowFilterContainer.querySelector('.filter-tooltip');
        if (existingTooltip) existingTooltip.remove();
    } else {
        yellowFilterToggle.disabled = false;
        yellowFilterContainer.classList.remove('filter-disabled');
        
        if (filterDescription) {
            filterDescription.innerHTML = '过滤"伦理片"等黄色内容';
        }
        
        const existingTooltip = yellowFilterContainer.querySelector('.filter-tooltip');
        if (existingTooltip) existingTooltip.remove();
    }
}

// 渲染自定义API列表
// 在数据源设置里同步显示自定义片源，批量选择时一起生效
function renderCustomApiCheckboxes() {
    const container = document.getElementById('apiCheckboxes');
    const normalOnly = document.getElementById('selectNormalApis');
    if (normalOnly) normalOnly.classList.toggle('hidden', !customAPIs.some(api => api.isAdult));
    if (!container) return;
    const old = document.getElementById('customdiv');
    if (old) old.remove();
    if (!customAPIs.length) return;
    const group = document.createElement('div');
    group.id = 'customdiv';
    group.className = 'grid grid-cols-2 gap-2 mt-2';
    group.innerHTML = '<div class="api-group-title">自定义资源</div>' + customAPIs.map((api, index) => `
        <div class="flex items-center">
            <input type="checkbox" id="api_custom_${index}"
                   class="form-checkbox h-3 w-3 text-blue-600 bg-[#222] border border-[#333] ${api.isAdult ? 'api-adult' : ''}"
                   ${selectedAPIs.includes('custom_' + index) ? 'checked' : ''}
                   data-api="custom_${index}">
            <label for="api_custom_${index}" class="ml-1 text-xs ${api.isAdult ? 'text-pink-400' : 'text-gray-400'} truncate">${escapeHtml(api.name)}${api.isAdult ? ' (18+)' : ''}</label>
        </div>`).join('');
    group.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
        syncCustomApiCheckbox(input.dataset.api, input.checked);
        updateSelectedAPIs();
        checkAdultAPIsSelected();
    }));
    container.appendChild(group);
}

function syncCustomApiCheckbox(code, checked) {
    const index = String(code).replace('custom_', '');
    ['api_custom_' + index, 'custom_api_' + index].forEach(id => {
        const input = document.getElementById(id);
        if (input) input.checked = checked;
    });
}

function renderCustomAPIsList() {
    renderCustomApiCheckboxes();
    const container = document.getElementById('customApisList');
    if (!container) return;
    
    if (customAPIs.length === 0) { // customAPIs from app_globals.js
        container.innerHTML = '<p class="text-xs text-gray-500 text-center my-2">未添加自定义API</p>';
        return;
    }
    
    container.innerHTML = '';
    customAPIs.forEach((api, index) => {
        const apiItem = document.createElement('div');
        apiItem.className = 'flex items-center justify-between p-1 mb-1 bg-[#222] rounded';
        const textColorClass = api.isAdult ? 'text-pink-400' : 'text-white';
        const adultTag = api.isAdult ? '<span class="text-xs text-pink-400 mr-1">(18+)</span>' : '';
        const detailLine = api.detail ? `<div class="text-xs text-gray-400 truncate">detail: ${escapeHtml(api.detail)}</div>` : '';
        apiItem.innerHTML = `
            <div class="flex items-center flex-1 min-w-0">
                <input type="checkbox" id="custom_api_${index}" 
                       class="form-checkbox h-3 w-3 text-blue-600 mr-1 ${api.isAdult ? 'api-adult' : ''}" 
                       ${selectedAPIs.includes('custom_' + index) ? 'checked' : ''} 
                       data-custom-index="${index}">
                <div class="flex-1 min-w-0">
                    <div class="text-xs font-medium ${textColorClass} truncate">
                        ${adultTag}${escapeHtml(api.name)}
                    </div>
                    <div class="text-xs text-gray-500 truncate">${escapeHtml(api.url)}</div>
                    ${detailLine}
                </div>
            </div>
            <div class="flex items-center">
                <button type="button" class="text-blue-500 hover:text-blue-700 text-xs px-1" data-action="editCustomApi" data-index="${index}">✎</button>
                <button type="button" class="text-red-500 hover:text-red-700 text-xs px-1" data-action="removeCustomApi" data-index="${index}">✕</button>
            </div>
        `;
        container.appendChild(apiItem);
        apiItem.querySelector('input').addEventListener('change', function() {
            syncCustomApiCheckbox('custom_' + index, this.checked);
            updateSelectedAPIs();
            checkAdultAPIsSelected();
        });
    });
}

// 编辑自定义API
function editCustomApi(index) {
    if (index < 0 || index >= customAPIs.length) return; // customAPIs from app_globals.js
    const api = customAPIs[index];
    document.getElementById('customApiName').value = api.name;
    document.getElementById('customApiUrl').value = api.url;
    document.getElementById('customApiDetail').value = api.detail || '';
    const isAdultInput = document.getElementById('customApiIsAdult');
    if (isAdultInput) isAdultInput.checked = api.isAdult || false;
    const form = document.getElementById('addCustomApiForm');
    if (form) {
        form.classList.remove('hidden');
        const buttonContainer = form.querySelector('div:last-child');
        buttonContainer.innerHTML = `
            <button type="button" data-action="updateCustomApi" data-index="${index}" class="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded text-xs">更新</button>
            <button type="button" data-action="cancelEditCustomApi" class="bg-[#444] hover:bg-[#555] text-white px-3 py-1 rounded text-xs">取消</button>
        `;
    }
}

// 更新自定义API
function updateCustomApi(index) {
    if (index < 0 || index >= customAPIs.length) return; // customAPIs from app_globals.js
    const nameInput = document.getElementById('customApiName');
    const urlInput = document.getElementById('customApiUrl');
    const detailInput = document.getElementById('customApiDetail');
    const isAdultInput = document.getElementById('customApiIsAdult');
    const name = nameInput.value.trim();
    let url = urlInput.value.trim();
    const detail = normalizeCustomApiUrl(detailInput ? detailInput.value : '');
    const isAdult = isAdultInput ? isAdultInput.checked : false;
    if (!name || !url) {
        if (typeof showToast === 'function') showToast('请输入API名称和链接', 'warning'); else console.warn('showToast not defined');
        return;
    }
    if (!/^https?:\/\/.+/.test(url)) {
        if (typeof showToast === 'function') showToast('API链接格式不正确，需以http://或https://开头', 'warning'); else console.warn('showToast not defined');
        return;
    }
    if (detail && !/^https?:\/\/.+/.test(detail)) {
        showToast('详情链接格式不正确，需以http://或https://开头', 'warning');
        return;
    }
    url = normalizeCustomApiUrl(url);
    customAPIs[index] = { name, url, detail, isAdult }; // customAPIs from app_globals.js
    localStorage.setItem('customAPIs', JSON.stringify(customAPIs));
    renderCustomAPIsList();
    checkAdultAPIsSelected();
    restoreAddCustomApiButtons();
    nameInput.value = '';
    urlInput.value = '';
    if (detailInput) detailInput.value = '';
    if (isAdultInput) isAdultInput.checked = false;
    document.getElementById('addCustomApiForm').classList.add('hidden');
    if (typeof showToast === 'function') showToast('已更新自定义API: ' + name, 'success'); else console.log('Updated custom API: ' + name);
}

// 取消编辑自定义API
function cancelEditCustomApi() {
    document.getElementById('customApiName').value = '';
    document.getElementById('customApiUrl').value = '';
    document.getElementById('customApiDetail').value = '';
    const isAdultInput = document.getElementById('customApiIsAdult');
    if (isAdultInput) isAdultInput.checked = false;
    
    document.getElementById('addCustomApiForm').classList.add('hidden');
    restoreAddCustomApiButtons();
}

// 恢复自定义API添加按钮
function restoreAddCustomApiButtons() {
    const form = document.getElementById('addCustomApiForm');
    if (!form) return;
    const buttonContainer = form.querySelector('div:last-child');
    if (!buttonContainer) return;
    buttonContainer.innerHTML = `
        <button type="button" data-action="addCustomApi" class="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded text-xs">添加</button>
        <button type="button" data-action="cancelAddCustomApi" class="bg-[#444] hover:bg-[#555] text-white px-3 py-1 rounded text-xs">取消</button>
    `;
}

// 更新选中的API列表
function updateSelectedAPIs() {
    const checkboxes = document.querySelectorAll('#apiCheckboxes input:checked');
    selectedAPIs = Array.from(checkboxes).map(input => input.dataset.api); // selectedAPIs from app_globals.js
    localStorage.setItem('selectedAPIs', JSON.stringify(selectedAPIs));
    updateSelectedApiCount();
}

// 更新选中的API数量显示
function updateSelectedApiCount() {
    const countEl = document.getElementById('selectedApiCount');
    if (countEl) {
        countEl.textContent = selectedAPIs.length; // selectedAPIs from app_globals.js
    }
}

// 全选或取消全选API
function selectAllAPIs(selectAll = true, excludeAdult = false) {
    const checkboxes = document.querySelectorAll('#apiCheckboxes input[type="checkbox"]');
    checkboxes.forEach(checkbox => {
        if (excludeAdult && checkbox.classList.contains('api-adult')) {
            checkbox.checked = false;
        } else {
            checkbox.checked = selectAll;
        }
        if (checkbox.dataset.api.startsWith('custom_')) syncCustomApiCheckbox(checkbox.dataset.api, checkbox.checked);
    });
    updateSelectedAPIs();
    checkAdultAPIsSelected();
}

// 显示添加自定义API表单
function showAddCustomApiForm() {
    const form = document.getElementById('addCustomApiForm');
    if (form) {
        form.classList.remove('hidden');
    }
}

// 取消添加自定义API
function cancelAddCustomApi() {
    const form = document.getElementById('addCustomApiForm');
    if (form) {
        form.classList.add('hidden');
        document.getElementById('customApiName').value = '';
        document.getElementById('customApiUrl').value = '';
        document.getElementById('customApiDetail').value = '';
        const isAdultInput = document.getElementById('customApiIsAdult');
        if (isAdultInput) isAdultInput.checked = false;
        restoreAddCustomApiButtons();
    }
}

// 添加自定义API
function addCustomApi() {
    const nameInput = document.getElementById('customApiName');
    const urlInput = document.getElementById('customApiUrl');
    const detailInput = document.getElementById('customApiDetail');
    const isAdultInput = document.getElementById('customApiIsAdult');
    const name = nameInput.value.trim();
    let url = urlInput.value.trim();
    const detail = normalizeCustomApiUrl(detailInput ? detailInput.value : '');
    const isAdult = isAdultInput ? isAdultInput.checked : false;

    if (!name || !url) {
        if (typeof showToast === 'function') showToast('请输入API名称和链接', 'warning'); else console.warn('showToast not defined');
        return;
    }
    if (!/^https?:\/\/.+/.test(url)) {
        if (typeof showToast === 'function') showToast('API链接格式不正确，需以http://或https://开头', 'warning'); else console.warn('showToast not defined');
        return;
    }
    if (detail && !/^https?:\/\/.+/.test(detail)) {
        showToast('详情链接格式不正确，需以http://或https://开头', 'warning');
        return;
    }
    url = normalizeCustomApiUrl(url);
    if (url.endsWith('/')) {
        url = url.slice(0, -1);
    }
    customAPIs.push({ name, url, detail, isAdult }); // customAPIs from app_globals.js
    localStorage.setItem('customAPIs', JSON.stringify(customAPIs));
    const newApiIndex = customAPIs.length - 1;
    selectedAPIs.push('custom_' + newApiIndex); // selectedAPIs from app_globals.js
    localStorage.setItem('selectedAPIs', JSON.stringify(selectedAPIs));
    
    renderCustomAPIsList();
    updateSelectedApiCount();
    checkAdultAPIsSelected();
    nameInput.value = '';
    urlInput.value = '';
    if (detailInput) detailInput.value = '';
    if (isAdultInput) isAdultInput.checked = false;
    document.getElementById('addCustomApiForm').classList.add('hidden');
    if (typeof showToast === 'function') showToast('已添加自定义API: ' + name, 'success'); else console.log('Added custom API: ' + name);
}

function remapCustomApiCode(code, removedIndex) {
    const match = /^custom_(\d+)$/.exec(String(code || ''));
    if (!match) return code;
    const current = Number(match[1]);
    if (current === removedIndex) return 'custom_removed';
    return current > removedIndex ? 'custom_' + (current - 1) : code;
}

// 删除自定义片源后，同步修正已保存记录里的片源编号
function remapStoredCustomApiRefs(removedIndex) {
    ['viewingHistory', 'videoFavorites', 'videoSubscriptions', 'currentSources'].forEach(key => {
        try {
            const list = JSON.parse(localStorage.getItem(key) || 'null');
            if (!Array.isArray(list)) return;
            list.forEach(item => {
                if (!item) return;
                ['sourceCode', 'source_code'].forEach(field => {
                    if (item[field]) item[field] = remapCustomApiCode(item[field], removedIndex);
                });
                if (item.historyKey) item.historyKey = getHistoryItemKey(item);
            });
            localStorage.setItem(key, JSON.stringify(list));
        } catch (error) {
            console.warn('更新片源记录失败:', key, error);
        }
    });
    const pattern = /custom_(\d+)/g;
    const rewrite = text => text.replace(pattern, code => remapCustomApiCode(code, removedIndex));
    for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        const value = sessionStorage.getItem(key);
        if (value && value.includes('custom_')) sessionStorage.setItem(key, rewrite(value));
    }
    document.querySelectorAll('[data-source-code^="custom_"], [data-history-key^="custom_"]').forEach(el => {
        if (el.dataset.sourceCode) el.dataset.sourceCode = remapCustomApiCode(el.dataset.sourceCode, removedIndex);
        if (el.dataset.historyKey) el.dataset.historyKey = rewrite(el.dataset.historyKey);
    });
    if (typeof shortDramaCache !== 'undefined') {
        shortDramaCache.clear();
        comicDramaCache.clear();
        shortDramaSource = null;
        comicDramaSource = null;
    }
    if (typeof searchResultGroups !== 'undefined') {
        searchResultGroups.forEach(group => group.sources.forEach(source => {
            source.source_code = remapCustomApiCode(source.source_code, removedIndex);
        }));
    }
}

// 移除自定义API
function removeCustomApi(index) {
    index = Number(index);
    if (!(index >= 0 && index < customAPIs.length)) return; // customAPIs from app_globals.js
    
    const apiName = customAPIs[index].name;
    customAPIs.splice(index, 1); // customAPIs from app_globals.js
    localStorage.setItem('customAPIs', JSON.stringify(customAPIs));
    
    const customApiId = 'custom_' + index;
    selectedAPIs = selectedAPIs.filter(id => id !== customApiId); // selectedAPIs from app_globals.js
    
    selectedAPIs = selectedAPIs.map(id => {
        if (id.startsWith('custom_')) {
            const currentIndex = parseInt(id.replace('custom_', ''));
            if (currentIndex > index) {
                return 'custom_' + (currentIndex - 1);
            }
        }
        return id;
    });
    localStorage.setItem('selectedAPIs', JSON.stringify(selectedAPIs));
    remapStoredCustomApiRefs(index);
    cancelAddCustomApi();
    
    renderCustomAPIsList();
    updateSelectedApiCount();
    checkAdultAPIsSelected();
    if (typeof showToast === 'function') showToast('已移除自定义API: ' + apiName, 'info'); else console.log('Removed custom API: ' + apiName);
}

// 获取自定义API信息
function getCustomApiInfo(customApiIndex) {
    const index = parseInt(customApiIndex);
    if (isNaN(index) || index < 0 || index >= customAPIs.length) { // customAPIs from app_globals.js
        return null;
    }
    return customAPIs[index];
}
