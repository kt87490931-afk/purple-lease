/**
 * 퍼플리스 어드민 UI — admin.html 전용
 */
(function () {
  'use strict';

  var API = null;
  var editingId = null;
  var youtubeData = [];
  var blogData = [];
  var blogTabsForSelect = [];
  var selectedBlogTabId = 2;
  var blogHomeLatestData = [];
  var blogHomePopularData = [];
  var reviewTabsData = [];
  var editingReviewTabId = null;
  var extraTabContext = null;
  var rtExtraData = [];
  var extraContentMode = false;
  var reviewData = [];
  var partsData = [];
  var usedcarsData = [];
  var leaseTransfersData = [];
  var editingLtId = null;
  var pendingPartListingId = null;
  var pendingUcListingId = null;
  var pendingLtListingId = null;
  var inquiryData = [];
  var inquiryUnread = 0;
  var inquiryTotal = 0;
  var leaseQuoteData = [];
  var leaseQuoteUnread = 0;
  var usedCarInquiryData = [];
  var usedCarInquiryUnread = 0;
  var leaseCalcInquiryData = [];
  var leaseCalcInquiryUnread = 0;
  var activeInquiryTab = 'general';
  var leaseBrands = [];
  var selectedLeaseBrand = null;
  var lastKsSyncCountry = null;
  var lastKsSyncCanResume = false;
  var usedCarAutoSyncSummary = null;
  var pendingKsSyncCountry = null;

  var aiReviewProgressTimer = null;
  var aiReviewProgressStartMs = 0;

  function clearAiReviewProgressTimer() {
    if (aiReviewProgressTimer) {
      clearInterval(aiReviewProgressTimer);
      aiReviewProgressTimer = null;
    }
  }

  function setAiReviewProgress(opts) {
    opts = opts || {};
    var box = opts.box || document.getElementById('dashboardAiReviewProgress');
    if (!box) return;
    var titleEl = document.getElementById('dashboardAiReviewProgressTitle');
    var stepEl = document.getElementById('dashboardAiReviewProgressStep');
    var elapsedEl = document.getElementById('dashboardAiReviewProgressElapsed');
    var spinner = document.getElementById('dashboardAiReviewSpinner');
    var statusEl = document.getElementById('dashboardAiReviewStatus');

    if (opts.hidden) {
      box.hidden = true;
      clearAiReviewProgressTimer();
      return;
    }

    box.hidden = false;
    box.classList.remove('is-error', 'is-success');
    if (opts.error) box.classList.add('is-error');
    if (opts.success) box.classList.add('is-success');

    if (titleEl && opts.title) titleEl.textContent = opts.title;
    if (stepEl && opts.step) stepEl.textContent = opts.step;
    if (spinner) spinner.style.display = opts.loading === false ? 'none' : '';
    if (statusEl && opts.statusText != null) statusEl.textContent = opts.statusText;

    if (opts.startTimer) {
      aiReviewProgressStartMs = Date.now();
      clearAiReviewProgressTimer();
      aiReviewProgressTimer = setInterval(function () {
        if (!elapsedEl) return;
        var sec = Math.floor((Date.now() - aiReviewProgressStartMs) / 1000);
        elapsedEl.textContent = '경과 ' + sec + '초 · 보통 30초~2분 소요';
        if (sec >= 15 && sec < 45 && stepEl) {
          stepEl.textContent = '② Gemini가 후기 본문을 작성 중입니다…';
        } else if (sec >= 45 && stepEl) {
          stepEl.textContent = '② Gemini 작성 중 (긴 글은 1~2분 걸릴 수 있습니다)…';
        }
      }, 1000);
    }
  }

  async function checkDashboardAiReviewApi() {
    var hint = document.getElementById('dashboardAiReviewApiHint');
    if (!hint) return;
    try {
      var st = await API.getCustomerReviewGenStatus();
      if (!st) {
        hint.innerHTML = '<span style="color:#b45309;">⚠ AI 생성 API에 연결되지 않았습니다. 서버 review-gen-api·nginx 설정을 확인하세요.</span>';
        return;
      }
      hint.textContent = 'API 연결 OK · 오늘 AI 후기 ' + (st.todayCount || 0) + '/' + (st.dailyMax || 2) + '건';
    } catch (e) {
      hint.innerHTML = '<span style="color:#b45309;">⚠ API 확인 실패: ' + (e.message || e) + '</span>';
    }
  }

  var analyticsTab = 'daily';
  var analyticsDays = 30;
  var analyticsMonth = '';
  var analyticsLoaded = false;
  var todayVisitorCount = 0;
  var monthVisitorCount = 0;

  function parsePartPhotoLines(text) {
    return String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function appendPartPhotoUrls(urls) {
    var ta = document.getElementById('partPhotos');
    var existing = parsePartPhotoLines(ta.value);
    ta.value = existing.concat(urls).join('\n');
  }

  var carPhotoSelected = { uc: {}, lt: {} };

  function carPhotoTextareaId(kind) {
    return kind === 'lt' ? 'ltPhotos' : 'ucPhotos';
  }

  function carPhotoGalleryId(kind) {
    return kind === 'lt' ? 'ltPhotoGallery' : 'ucPhotoGallery';
  }

  function getCarPhotos(kind) {
    return parsePartPhotoLines((document.getElementById(carPhotoTextareaId(kind)) || {}).value || '');
  }

  function setCarPhotos(kind, urls, opts) {
    opts = opts || {};
    var ta = document.getElementById(carPhotoTextareaId(kind));
    if (!ta) return;
    ta.value = (urls || []).filter(Boolean).join('\n');
    if (!opts.keepSelection) carPhotoSelected[kind] = {};
    renderCarPhotoGallery(kind);
    updateCarPhotosStatus(kind);
  }

  function appendCarPhotos(kind, urls) {
    setCarPhotos(kind, getCarPhotos(kind).concat(urls || []));
  }

  function setPhotoUrls(textareaId, urls) {
    if (textareaId === 'ltPhotos') {
      setCarPhotos('lt', urls);
      return;
    }
    if (textareaId === 'ucPhotos') {
      setCarPhotos('uc', urls);
      return;
    }
    var ta = document.getElementById(textareaId);
    if (!ta) return;
    ta.value = (urls || []).filter(Boolean).join('\n');
  }

  function appendPhotoUrls(textareaId, urls) {
    if (textareaId === 'ltPhotos') {
      appendCarPhotos('lt', urls);
      return;
    }
    if (textareaId === 'ucPhotos') {
      appendCarPhotos('uc', urls);
      return;
    }
    var ta = document.getElementById(textareaId);
    if (!ta) return;
    var existing = parsePartPhotoLines(ta.value);
    ta.value = existing.concat(urls || []).join('\n');
  }

  function updateCarPhotosStatus(kind) {
    var photos = getCarPhotos(kind);
    var selectedCount = Object.keys(carPhotoSelected[kind] || {}).length;
    var msg = photos.length
      ? ('등록된 사진 ' + photos.length + '장 · 첫 번째 사진이 목록 썸네일입니다. (최대 20장)' +
        (selectedCount ? ' · 선택 ' + selectedCount + '장' : ''))
      : '차량 사진을 1장 이상 등록해 주세요. (최대 20장)';
    if (kind === 'lt') {
      var ltStatus = document.getElementById('ltPhotosStatus');
      if (ltStatus) ltStatus.textContent = msg;
    } else {
      var ucStatus = document.getElementById('ucPhotosStatus');
      if (ucStatus) ucStatus.textContent = msg;
    }
  }

  function updateLtPhotosStatus(msg) {
    var status = document.getElementById('ltPhotosStatus');
    if (status && msg) status.textContent = msg;
  }

  function renderCarPhotoGallery(kind) {
    var gallery = document.getElementById(carPhotoGalleryId(kind));
    if (!gallery) return;
    var photos = getCarPhotos(kind);
    var selected = carPhotoSelected[kind] || {};
    if (!photos.length) {
      gallery.innerHTML = '<div class="car-photo-empty">등록된 사진이 없습니다. 아래에서 파일을 선택한 뒤 업로드하세요.</div>';
      updateCarPhotosStatus(kind);
      return;
    }
    gallery.innerHTML = photos.map(function (url, i) {
      var classes = 'car-photo-tile' + (selected[i] ? ' selected' : '') + (i === 0 ? ' is-thumb' : '');
      var draggable = kind === 'lt' && photos.length > 1;
      return '<button type="button" class="' + classes + '" data-car-photo-kind="' + kind + '" data-car-photo-idx="' + i + '"' + (draggable ? ' draggable="true"' : '') + ' title="' + (i === 0 ? '썸네일 · ' : '') + '클릭하여 선택' + (draggable ? ' · 드래그하여 이동' : '') + '">' +
        '<img src="' + escapeAttr(url) + '" alt="사진 ' + (i + 1) + '" loading="lazy" draggable="false" onerror="this.style.opacity=0.25">' +
        (i === 0 ? '<span class="car-photo-badge">썸네일</span>' : '') +
        '</button>';
    }).join('');
    updateCarPhotosStatus(kind);
  }

  function bindLeasePhotoReordering(gallery) {
    var sourceTile = null;
    var targetTile = null;
    var tileSelector = '[data-car-photo-kind="lt"][draggable="true"]';

    function setDropTarget(tile) {
      if (targetTile === tile) return;
      if (targetTile) targetTile.classList.remove('is-photo-drop-target');
      targetTile = tile;
      if (targetTile) targetTile.classList.add('is-photo-drop-target');
    }

    function finishDrag() {
      setDropTarget(null);
      if (sourceTile) sourceTile.classList.remove('is-photo-dragging');
      sourceTile = null;
    }

    gallery.addEventListener('dragstart', function (event) {
      var tile = event.target.closest(tileSelector);
      if (!tile) return;
      sourceTile = tile;
      event.dataTransfer.setData('text/plain', tile.dataset.carPhotoIdx);
      event.dataTransfer.effectAllowed = 'move';
      tile.classList.add('is-photo-dragging');
    });
    gallery.addEventListener('dragover', function (event) {
      if (!sourceTile || !gallery.contains(sourceTile)) return;
      var tile = event.target.closest(tileSelector);
      setDropTarget(tile === sourceTile ? null : tile);
      if (!targetTile) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    });
    gallery.addEventListener('dragleave', function (event) {
      if (!gallery.contains(event.relatedTarget)) setDropTarget(null);
    });
    gallery.addEventListener('drop', function (event) {
      var tile = event.target.closest(tileSelector);
      if (!sourceTile || !gallery.contains(sourceTile) || !tile || tile === sourceTile) return;
      event.preventDefault();
      var from = Number(sourceTile.dataset.carPhotoIdx);
      var to = Number(tile.dataset.carPhotoIdx);
      var photos = getCarPhotos('lt');
      var selected = photos.map(function (_url, index) { return carPhotoSelected.lt[index]; });
      photos.splice(to, 0, photos.splice(from, 1)[0]);
      selected.splice(to, 0, selected.splice(from, 1)[0]);
      carPhotoSelected.lt = {};
      selected.forEach(function (isSelected, index) {
        if (isSelected) carPhotoSelected.lt[index] = true;
      });
      finishDrag();
      setCarPhotos('lt', photos, { keepSelection: true });
    });
    gallery.addEventListener('dragend', finishDrag);
  }

  function toggleCarPhotoSelect(kind, idx) {
    if (!carPhotoSelected[kind]) carPhotoSelected[kind] = {};
    if (carPhotoSelected[kind][idx]) delete carPhotoSelected[kind][idx];
    else carPhotoSelected[kind][idx] = true;
    renderCarPhotoGallery(kind);
  }

  function deleteSelectedCarPhotos(kind) {
    var photos = getCarPhotos(kind);
    var selected = carPhotoSelected[kind] || {};
    var selectedIdx = Object.keys(selected).map(function (k) { return parseInt(k, 10); }).filter(function (n) { return !isNaN(n); });
    if (!selectedIdx.length) {
      alert('삭제할 사진을 먼저 클릭하여 선택해 주세요.');
      return;
    }
    if (!confirm('선택한 사진 ' + selectedIdx.length + '장을 삭제할까요?')) return;
    var next = photos.filter(function (_url, i) { return !selected[i]; });
    setCarPhotos(kind, next);
  }

  function showError(err) {
    alert((err && err.message) ? err.message : String(err));
  }

  function updateLtThumbPreview() {
    updateCarPhotosStatus('lt');
  }

  function setLtContractType(value) {
    var v = (value === 'rent') ? 'rent' : 'lease';
    document.querySelectorAll('input[name="ltContractType"]').forEach(function (el) {
      el.checked = el.value === v;
    });
  }

  function getLtContractType() {
    var checked = document.querySelector('input[name="ltContractType"]:checked');
    return (checked && checked.value === 'rent') ? 'rent' : 'lease';
  }

  function clearLtDetailFields() {
    ['ltLcMonthlyPayment', 'ltLcPriceInfo', 'ltLcPriceNote', 'ltLcInitialCost', 'ltLcPaymentMethod', 'ltLcTotalCost', 'ltLcLastUpdate',
      'ltVcFirstReg', 'ltVcInsuranceOwn', 'ltVcInsuranceThird', 'ltVcInsuranceHistory',
      'ltVcCurrentStatus', 'ltVcStatusDetail', 'ltPlate', 'ltColor', 'ltDescription', 'ltOptions'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
  }

  function optionsToTextarea(options) {
    if (!options) return '';
    var flat = [];
    Object.keys(options).forEach(function (g) {
      var items = options[g];
      if (items && items.length) flat = flat.concat(items);
    });
    return flat.join('\n');
  }

  function parseOptionsTextarea(text) {
    var raw = String(text || '').trim();
    if (!raw) return {};
    var items = raw.split(/[\n,]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!items.length) return {};
    return { '옵션': items };
  }

  function fillLtDetailFields(lc, vc, extra) {
    lc = lc || {};
    vc = vc || {};
    extra = extra || {};
    document.getElementById('ltLcMonthlyPayment').value = lc.monthlyPayment || '';
    document.getElementById('ltLcPriceInfo').value = lc.priceInfo || '';
    document.getElementById('ltLcPriceNote').value = lc.priceNote || '';
    document.getElementById('ltLcInitialCost').value = lc.initialCost || '';
    document.getElementById('ltLcPaymentMethod').value = lc.paymentMethod || '';
    document.getElementById('ltLcTotalCost').value = lc.totalCost || '';
    document.getElementById('ltLcLastUpdate').value = lc.lastUpdate || '';
    document.getElementById('ltVcFirstReg').value = vc.firstRegistration || '';
    document.getElementById('ltVcInsuranceOwn').value = vc.insuranceOwnCount != null ? vc.insuranceOwnCount : '';
    document.getElementById('ltVcInsuranceThird').value = vc.insuranceThirdCount != null ? vc.insuranceThirdCount : '';
    document.getElementById('ltVcInsuranceHistory').value = vc.insuranceHistory || '';
    document.getElementById('ltVcCurrentStatus').value = vc.currentStatus || '';
    document.getElementById('ltVcStatusDetail').value = vc.statusDetail || '';
    document.getElementById('ltPlate').value = extra.plate || '';
    document.getElementById('ltColor').value = extra.color || '';
    document.getElementById('ltDescription').value = extra.description || '';
    document.getElementById('ltOptions').value = optionsToTextarea(extra.options);
  }

  function readLtDetailFields() {
    return {
      plate: document.getElementById('ltPlate').value.trim(),
      color: document.getElementById('ltColor').value.trim(),
      description: document.getElementById('ltDescription').value.trim(),
      options: parseOptionsTextarea(document.getElementById('ltOptions').value),
      leaseConditions: {
        monthlyPayment: document.getElementById('ltLcMonthlyPayment').value.trim(),
        priceInfo: document.getElementById('ltLcPriceInfo').value.trim(),
        priceNote: document.getElementById('ltLcPriceNote').value.trim(),
        initialCost: document.getElementById('ltLcInitialCost').value.trim(),
        paymentMethod: document.getElementById('ltLcPaymentMethod').value.trim(),
        totalCost: document.getElementById('ltLcTotalCost').value.trim(),
        lastUpdate: document.getElementById('ltLcLastUpdate').value.trim()
      },
      vehicleCoreInfo: {
        firstRegistration: document.getElementById('ltVcFirstReg').value.trim(),
        insuranceOwnCount: document.getElementById('ltVcInsuranceOwn').value,
        insuranceThirdCount: document.getElementById('ltVcInsuranceThird').value,
        insuranceHistory: document.getElementById('ltVcInsuranceHistory').value.trim(),
        currentStatus: document.getElementById('ltVcCurrentStatus').value.trim(),
        statusDetail: document.getElementById('ltVcStatusDetail').value.trim()
      }
    };
  }

  async function bindUpload(fileInputId, textInputId, folder, opts) {
    opts = opts || {};
    var fileInput = document.getElementById(fileInputId);
    if (!fileInput || !fileInput.files || !fileInput.files[0]) return;
    try {
      var url = await API.uploadImage(fileInput.files[0], folder);
      document.getElementById(textInputId).value = url;
      fileInput.value = '';
      if (!opts.silent) alert('이미지가 업로드되었습니다.');
    } catch (err) {
      showError(err);
      throw err;
    }
  }

  function openModal(id) { document.getElementById(id).classList.add('open'); }
  function closeModal(id) {
    document.getElementById(id).classList.remove('open');
    editingId = null;
    if (id === 'modalLeaseTransfer') {
      editingLtId = null;
    }
  }

  function updateKpis() {
    var kpiInquiry = document.getElementById('kpiInquiry');
    if (kpiInquiry) kpiInquiry.textContent = inquiryTotal;
    var kpiTodayVisitors = document.getElementById('kpiTodayVisitors');
    if (kpiTodayVisitors) {
      kpiTodayVisitors.textContent = todayVisitorCount == null
        ? '—'
        : fmtAnalyticsNum(todayVisitorCount);
    }
    var kpiMonthVisitors = document.getElementById('kpiMonthVisitors');
    if (kpiMonthVisitors) {
      kpiMonthVisitors.textContent = monthVisitorCount == null
        ? '—'
        : fmtAnalyticsNum(monthVisitorCount);
    }
    document.getElementById('kpiYoutube').textContent = youtubeData.length;
    document.getElementById('kpiBlog').textContent = blogData.length;
    document.getElementById('kpiReview').textContent = reviewData.length;
    document.getElementById('kpiParts').textContent = partsData.length;
    document.getElementById('kpiUsedcars').textContent = usedcarsData.length;
    renderUsedCarAutoSyncKpi();
  }

  function renderUsedCarAutoSyncKpi() {
    var valEl = document.getElementById('kpiUsedCarAutoSync');
    var subEl = document.getElementById('kpiUsedCarAutoSyncSub');
    if (!valEl || !subEl) return;

    var s = usedCarAutoSyncSummary;
    if (!s || !s.hasLog) {
      valEl.textContent = '—';
      valEl.style.color = '';
      subEl.textContent = '오늘 자동동기화 이력 없음';
      return;
    }

    if (s.inProgress) {
      valEl.textContent = '…';
      valEl.style.color = '';
      subEl.textContent = '자동동기화 진행 중';
      return;
    }

    if (s.carsPhotoOk == null && s.carsPhotoFail == null) {
      valEl.textContent = s.ok ? '완료' : '실패';
      valEl.style.color = s.ok ? '#059669' : '#b91c1c';
      subEl.textContent = (s.msg || '') + (s.endedAt ? ' · ' + fmtUsedCarSyncTime(s.endedAt) : '');
      return;
    }

    var okN = s.carsPhotoOk || 0;
    var failN = s.carsPhotoFail || 0;
    valEl.textContent = okN + ' / ' + failN;
    valEl.style.color = failN > 0 ? '#b45309' : '#059669';
    var subParts = ['성공 ' + okN, '실패 ' + failN];
    if (s.endedAt) subParts.push(fmtUsedCarSyncTime(s.endedAt) + ' 완료');
    if (failN > 0 && s.failedListingIds && s.failedListingIds.length) {
      var ids = s.failedListingIds.slice(0, 8);
      var idText = ids.join(', ');
      if (s.failedListingIds.length > 8) idText += '…';
      subParts.push('ID: ' + idText);
    }
    subEl.textContent = subParts.join(' · ');
  }

  function fmtUsedCarSyncTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
  }

  async function loadDashboardUsedCarAutoSync() {
    try {
      usedCarAutoSyncSummary = await API.getTodayAutoUsedCarSyncSummary();
    } catch (err) {
      console.warn('[Admin] used car auto sync kpi:', err);
      usedCarAutoSyncSummary = null;
    }
  }

  function fmtAdminDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false });
  }

  async function loadFloatConsultSettingsForm() {
    var form = document.getElementById('floatConsultForm');
    if (!form) return;
    try {
      var s = await API.getFloatConsultSettings();
      document.getElementById('floatConsultEnabled').checked = s.is_enabled !== false;
      document.getElementById('floatConsultPhone').value = s.phone_number || '';
      document.getElementById('floatConsultKakao').value = s.kakao_url || '';
      document.getElementById('floatConsultMainLabel').value = s.main_label || '상담';
      document.getElementById('floatConsultTelLabel').value = s.tel_label || '유선상담';
      document.getElementById('floatConsultKakaoLabel').value = s.kakao_label || '카카오상담';
      var upd = document.getElementById('floatConsultUpdatedAt');
      if (upd) upd.textContent = s.updated_at ? '마지막 저장: ' + fmtAdminDateTime(s.updated_at) : '';
    } catch (err) {
      console.warn('[Admin] float consult settings:', err);
      var statusEl = document.getElementById('floatConsultSaveStatus');
      if (statusEl) statusEl.textContent = '설정 로드 실패 — migration-float-consult.sql 실행 필요';
    }
  }

  async function loadTimeSaleSettingsForm() {
    var form = document.getElementById('timeSaleSettingsForm');
    if (!form) return;
    try {
      var s = await API.getTimeSaleSettings();
      document.getElementById('timeSaleVisible').checked = !!s.is_visible;
      var upd = document.getElementById('timeSaleUpdatedAt');
      if (upd) upd.textContent = s.updated_at ? '마지막 저장: ' + fmtAdminDateTime(s.updated_at) : '';
      var statusEl = document.getElementById('timeSaleSaveStatus');
      if (statusEl) statusEl.textContent = '';
    } catch (err) {
      console.warn('[Admin] time sale settings:', err);
      var st = document.getElementById('timeSaleSaveStatus');
      if (st) st.textContent = '설정 로드 실패 — migration-time-sale-settings.sql 실행 필요';
    }
  }

  async function saveTimeSaleSettingsForm(e) {
    if (e && e.preventDefault) e.preventDefault();
    var btn = document.getElementById('btnSaveTimeSaleSettings');
    var statusEl = document.getElementById('timeSaleSaveStatus');
    var prev = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    if (statusEl) statusEl.textContent = '';
    try {
      var row = await API.saveTimeSaleSettings({
        is_visible: document.getElementById('timeSaleVisible').checked
      });
      var upd = document.getElementById('timeSaleUpdatedAt');
      if (upd) upd.textContent = row.updated_at ? '마지막 저장: ' + fmtAdminDateTime(row.updated_at) : '';
      if (statusEl) {
        statusEl.style.color = '#059669';
        statusEl.textContent = '저장되었습니다. 메인 페이지 새로고침 후 반영됩니다.';
      }
    } catch (err) {
      showError(err);
      if (statusEl) {
        statusEl.style.color = '#b91c1c';
        statusEl.textContent = err.message || String(err);
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = prev || '저장'; }
    }
  }

  async function loadUsedCarVisibilityForm() {
    var cb = document.getElementById('usedCarVisible');
    if (!cb) return;
    var statusEl = document.getElementById('usedCarVisibilityStatus');
    try {
      var s = await API.getSiteVisibilitySettings();
      cb.checked = !!s.used_car_visible;
      var upd = document.getElementById('usedCarVisibilityUpdatedAt');
      if (upd) {
        upd.textContent = (s.used_car_visible ? '현재: 노출 중' : '현재: 숨김') +
          (s.updated_at ? ' · 마지막 저장: ' + fmtAdminDateTime(s.updated_at) : '');
      }
      if (statusEl) statusEl.textContent = '';
    } catch (err) {
      console.warn('[Admin] site visibility settings:', err);
      if (statusEl) {
        statusEl.style.color = '#b91c1c';
        statusEl.textContent = err.message || String(err);
      }
    }
  }

  async function saveUsedCarVisibilityForm() {
    var cb = document.getElementById('usedCarVisible');
    var btn = document.getElementById('btnSaveUsedCarVisibility');
    var statusEl = document.getElementById('usedCarVisibilityStatus');
    if (!cb || !btn || btn.disabled) return;
    var visible = cb.checked;
    var ask = visible
      ? '중고차 메뉴·메인 섹션을 다시 노출할까요?'
      : '중고차 메뉴·메인 섹션을 숨길까요?\n/used-cars·매물 상세 주소로 들어오면 메인으로 이동합니다.';
    if (!confirm(ask)) return;
    var prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = '저장 중…';
    if (statusEl) { statusEl.style.color = 'var(--ink-400)'; statusEl.textContent = ''; }
    try {
      var row = await API.saveSiteVisibilitySettings({ used_car_visible: visible });
      var upd = document.getElementById('usedCarVisibilityUpdatedAt');
      if (upd) {
        upd.textContent = (row.used_car_visible ? '현재: 노출 중' : '현재: 숨김') +
          ' · 마지막 저장: ' + fmtAdminDateTime(row.updated_at);
      }
      var msg = '저장되었습니다. 사이트 새로고침 후 반영됩니다.';
      try {
        if (statusEl) statusEl.textContent = '저장됨 — 사이트맵 갱신 중…';
        var sm = await API.generateSitemap();
        msg += ' 사이트맵도 갱신했습니다(' + sm.count + '개 URL, 서버 반영 최대 5분).';
      } catch (smErr) {
        console.warn('[Admin] sitemap regenerate after visibility save:', smErr);
        msg += ' 단, 사이트맵 자동 갱신은 실패했습니다 — SEO 메뉴의 「사이트맵 생성」을 눌러 주세요.';
      }
      if (statusEl) {
        statusEl.style.color = '#059669';
        statusEl.textContent = msg;
      }
    } catch (err) {
      showError(err);
      if (statusEl) {
        statusEl.style.color = '#b91c1c';
        statusEl.textContent = err.message || String(err);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev || '저장';
    }
  }

  async function saveFloatConsultSettingsForm(e) {
    if (e && e.preventDefault) e.preventDefault();
    var btn = document.getElementById('btnSaveFloatConsult');
    var statusEl = document.getElementById('floatConsultSaveStatus');
    var prev = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    if (statusEl) statusEl.textContent = '';
    try {
      var row = await API.saveFloatConsultSettings({
        is_enabled: document.getElementById('floatConsultEnabled').checked,
        phone_number: document.getElementById('floatConsultPhone').value.trim(),
        kakao_url: document.getElementById('floatConsultKakao').value.trim(),
        main_label: document.getElementById('floatConsultMainLabel').value.trim(),
        tel_label: document.getElementById('floatConsultTelLabel').value.trim(),
        kakao_label: document.getElementById('floatConsultKakaoLabel').value.trim()
      });
      var upd = document.getElementById('floatConsultUpdatedAt');
      if (upd) upd.textContent = row.updated_at ? '마지막 저장: ' + fmtAdminDateTime(row.updated_at) : '';
      if (statusEl) {
        statusEl.style.color = '#059669';
        statusEl.textContent = '저장되었습니다. 공개 페이지 새로고침 후 반영됩니다.';
      }
    } catch (err) {
      showError(err);
      if (statusEl) {
        statusEl.style.color = '#b91c1c';
        statusEl.textContent = err.message || String(err);
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = prev || '저장'; }
    }
  }

  function renderFooterCertPreview(url, mime) {
    var box = document.getElementById('footerCertPreview');
    if (!box) return;
    if (!url) {
      box.innerHTML = '<span style="font-size:12px;color:var(--ink-400);">등록된 등록증이 없습니다.</span>';
      return;
    }
    if (mime === 'application/pdf' || /\.pdf(\?|$)/i.test(url)) {
      box.innerHTML =
        '<a href="' + url.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener noreferrer" style="font-size:12px;">PDF 미리보기 (새 탭)</a>';
      return;
    }
    box.innerHTML =
      '<img src="' + url.replace(/"/g, '&quot;') + '" alt="등록증 미리보기" style="max-width:280px;max-height:200px;border-radius:8px;border:1px solid var(--line-soft);">';
  }

  async function loadFooterPanel() {
    var panel = document.getElementById('panel-footer');
    if (!panel) return;
    var statusEl = document.getElementById('footerSaveStatus');
    try {
      var s = await API.getFooterSettings();
      var companyEl = document.getElementById('footerCompanyInfo');
      if (companyEl) companyEl.value = s.company_info || '';
      var navLabels = s.nav_labels || {};
      panel.querySelectorAll('[data-footer-nav]').forEach(function (input) {
        input.value = navLabels[input.getAttribute('data-footer-nav')] || '';
      });
      var lblTerms = document.getElementById('footerLabelTerms');
      if (lblTerms) lblTerms.value = s.label_terms || '';
      var lblPrivacy = document.getElementById('footerLabelPrivacy');
      if (lblPrivacy) lblPrivacy.value = s.label_privacy || '';
      var lblCert = document.getElementById('footerLabelCertificate');
      if (lblCert) lblCert.value = s.label_certificate || '';
      document.getElementById('footerTerms').value = s.terms_of_service || '';
      document.getElementById('footerPrivacy').value = s.privacy_policy || '';
      document.getElementById('footerDisclaimer').value = s.disclaimer_text || '';
      document.getElementById('footerCertUrl').value = s.certificate_url || '';
      document.getElementById('footerCertMime').value = s.certificate_mime || '';
      renderFooterCertPreview(s.certificate_url || '', s.certificate_mime || '');
      var upd = document.getElementById('footerUpdatedAt');
      if (upd) upd.textContent = s.updated_at ? '마지막 저장: ' + fmtAdminDateTime(s.updated_at) : '';
      if (statusEl) statusEl.textContent = '';
    } catch (err) {
      console.warn('[Admin] footer settings:', err);
      if (statusEl) statusEl.textContent = '설정 로드 실패 — migration-footer-settings.sql 실행 필요';
    }
  }

  var PT_IMAGE_FIELD_IDS = [
    'ptSvcImg', 'ptZeroImg', 'ptTrustImg',
    'ptCmp1Img', 'ptCmp2Img', 'ptCmp3Img',
    'ptProc1Img', 'ptProc2Img', 'ptProc3Img'
  ];

  function updatePaidTransferImgPreview(urlInputId) {
    var input = document.getElementById(urlInputId);
    var prev = document.getElementById(urlInputId + 'Preview');
    if (!prev) return;
    var url = input ? String(input.value || '').trim() : '';
    if (url) {
      prev.src = url;
      prev.hidden = false;
    } else {
      prev.hidden = true;
      prev.removeAttribute('src');
    }
  }

  function refreshPaidTransferImgPreviews() {
    PT_IMAGE_FIELD_IDS.forEach(updatePaidTransferImgPreview);
  }

  function fillPaidTransferForm(content) {
    var c = content || {};
    var setVal = function (id, v) {
      var el = document.getElementById(id);
      if (el) el.value = v == null ? '' : String(v);
    };
    setVal('ptEyebrow', c.eyebrow);
    setVal('ptHeadline1', c.headline_line1);
    setVal('ptHeadlineAccent', c.headline_accent);
    setVal('ptHeadline3', c.headline_line3);
    setVal('ptSubCopy', c.sub_copy);
    var cards = c.cards || [];
    [1, 2, 3].forEach(function (n) {
      var card = cards[n - 1] || {};
      setVal('ptCard' + n + 'Desc', card.desc);
      setVal('ptCard' + n + 'Main', card.title_main);
      setVal('ptCard' + n + 'Accent', card.title_accent);
    });
    setVal('ptCtaLabel', c.cta_label);
    setVal('ptCtaUrl', c.cta_url);
    var ctaTab = document.getElementById('ptCtaNewTab');
    if (ctaTab) ctaTab.checked = !!c.cta_new_tab;

    var b = c.bottom || {};
    var s = b.service || {};
    var z = b.zero || {};
    var p = b.pain || {};
    var cmp = b.compare_cards || [];
    var pr = b.process || {};
    setVal('ptSvcEyebrow', s.eyebrow);
    setVal('ptSvcHeading', s.heading);
    setVal('ptSvcHeadingAccent', s.heading_accent);
    setVal('ptSvcSideEyebrow', s.side_eyebrow);
    setVal('ptSvcSideHeading', s.side_heading);
    setVal('ptSvcSideCopy', s.side_copy);
    setVal('ptSvcImg', s.image_url);
    setVal('ptSvcImgAlt', s.image_alt);

    setVal('ptZeroImg', z.image_url);
    setVal('ptZeroImgAlt', z.image_alt);
    setVal('ptZeroEyebrow', z.eyebrow);
    setVal('ptZeroTitle', z.title);
    setVal('ptZeroCopy', z.copy);
    setVal('ptTrustEyebrow', z.trust_eyebrow);
    setVal('ptTrustImg', z.trust_image_url);
    setVal('ptTrustImgAlt', z.trust_image_alt);
    (z.trust_items || []).slice(0, 4).forEach(function (item, i) {
      setVal('ptTrust' + (i + 1) + 'Desc', item.desc);
      setVal('ptTrust' + (i + 1) + 'Tag', item.tag);
    });

    setVal('ptPainHeading', p.heading);
    setVal('ptPainSub', p.sub_copy);
    setVal('ptPainHighlight', p.sub_highlight);
    (p.bars || []).slice(0, 4).forEach(function (bar, i) {
      setVal('ptPainBar' + (i + 1), bar);
    });
    setVal('ptPainFooterHeading', p.footer_heading);
    setVal('ptPainFooterCopy', p.footer_copy);

    [1, 2, 3].forEach(function (n) {
      var card = cmp[n - 1] || {};
      setVal('ptCmp' + n + 'Title', card.title);
      setVal('ptCmp' + n + 'Img', card.image_url);
      setVal('ptCmp' + n + 'ImgAlt', card.image_alt);
      setVal('ptCmp' + n + 'Desc', card.desc);
      setVal('ptCmp' + n + 'Result', card.result);
      var toneEl = document.getElementById('ptCmp' + n + 'Tone');
      if (toneEl) toneEl.value = card.tone === 'positive' ? 'positive' : 'negative';
    });

    setVal('ptProcEyebrow', pr.eyebrow);
    setVal('ptProcHeading', pr.heading);
    (pr.steps || []).slice(0, 3).forEach(function (step, i) {
      var n = i + 1;
      setVal('ptProc' + n + 'Title', step.title);
      setVal('ptProc' + n + 'Img', step.image_url);
      setVal('ptProc' + n + 'ImgAlt', step.image_alt);
      setVal('ptProc' + n + 'Desc', step.desc);
    });
    refreshPaidTransferImgPreviews();
  }

  function readPaidTransferForm() {
    var val = function (id) {
      var el = document.getElementById(id);
      return el ? String(el.value || '').trim() : '';
    };
    return {
      eyebrow: val('ptEyebrow'),
      headline_line1: val('ptHeadline1'),
      headline_accent: val('ptHeadlineAccent'),
      headline_line3: val('ptHeadline3'),
      sub_copy: val('ptSubCopy'),
      cards: [1, 2, 3].map(function (n) {
        return {
          desc: val('ptCard' + n + 'Desc'),
          title_main: val('ptCard' + n + 'Main'),
          title_accent: val('ptCard' + n + 'Accent')
        };
      }),
      cta_label: val('ptCtaLabel'),
      cta_url: val('ptCtaUrl'),
      cta_new_tab: !!(document.getElementById('ptCtaNewTab') && document.getElementById('ptCtaNewTab').checked),
      bottom: {
        service: {
          eyebrow: val('ptSvcEyebrow'),
          heading: val('ptSvcHeading'),
          heading_accent: val('ptSvcHeadingAccent'),
          side_eyebrow: val('ptSvcSideEyebrow'),
          side_heading: val('ptSvcSideHeading'),
          side_copy: val('ptSvcSideCopy'),
          image_url: val('ptSvcImg'),
          image_alt: val('ptSvcImgAlt')
        },
        zero: {
          image_url: val('ptZeroImg'),
          image_alt: val('ptZeroImgAlt'),
          eyebrow: val('ptZeroEyebrow'),
          title: val('ptZeroTitle'),
          copy: val('ptZeroCopy'),
          trust_eyebrow: val('ptTrustEyebrow'),
          trust_image_url: val('ptTrustImg'),
          trust_image_alt: val('ptTrustImgAlt'),
          trust_items: [1, 2, 3, 4].map(function (n) {
            return { desc: val('ptTrust' + n + 'Desc'), tag: val('ptTrust' + n + 'Tag') };
          })
        },
        pain: {
          heading: val('ptPainHeading'),
          sub_copy: val('ptPainSub'),
          sub_highlight: val('ptPainHighlight'),
          bars: [1, 2, 3, 4].map(function (n) { return val('ptPainBar' + n); }).filter(Boolean),
          footer_heading: val('ptPainFooterHeading'),
          footer_copy: val('ptPainFooterCopy')
        },
        compare_cards: [1, 2, 3].map(function (n) {
          return {
            title: val('ptCmp' + n + 'Title'),
            image_url: val('ptCmp' + n + 'Img'),
            image_alt: val('ptCmp' + n + 'ImgAlt'),
            desc: val('ptCmp' + n + 'Desc'),
            result: val('ptCmp' + n + 'Result'),
            tone: val('ptCmp' + n + 'Tone') === 'positive' ? 'positive' : 'negative'
          };
        }),
        process: {
          eyebrow: val('ptProcEyebrow'),
          heading: val('ptProcHeading'),
          steps: [1, 2, 3].map(function (n) {
            return {
              title: val('ptProc' + n + 'Title'),
              image_url: val('ptProc' + n + 'Img'),
              image_alt: val('ptProc' + n + 'ImgAlt'),
              desc: val('ptProc' + n + 'Desc')
            };
          })
        }
      }
    };
  }

  async function loadPaidTransferPanel() {
    var panel = document.getElementById('panel-paid-transfer');
    if (!panel) return;
    var statusEl = document.getElementById('ptSaveStatus');
    try {
      var row = await API.getPaidTransferPage();
      fillPaidTransferForm(row.content_json || {});
      var upd = document.getElementById('ptUpdatedAt');
      if (upd) upd.textContent = row.updated_at ? '마지막 저장: ' + fmtAdminDateTime(row.updated_at) : '';
      if (statusEl) statusEl.textContent = '';
    } catch (err) {
      console.warn('[Admin] paid-transfer page:', err);
      if (statusEl) statusEl.textContent = '설정 로드 실패 — migration-paid-transfer-page.sql 실행 필요';
    }
  }

  async function savePaidTransferPanel() {
    var btn = document.getElementById('btnSavePaidTransfer');
    var statusEl = document.getElementById('ptSaveStatus');
    var prev = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    if (statusEl) statusEl.textContent = '';
    try {
      var row = await API.savePaidTransferPage(readPaidTransferForm());
      fillPaidTransferForm(row.content_json || {});
      var upd = document.getElementById('ptUpdatedAt');
      if (upd) upd.textContent = row.updated_at ? '마지막 저장: ' + fmtAdminDateTime(row.updated_at) : '';
      if (statusEl) {
        statusEl.style.color = '#059669';
        statusEl.textContent = '저장되었습니다. 공개 페이지 새로고침 후 반영됩니다.';
      }
    } catch (err) {
      showError(err);
      if (statusEl) {
        statusEl.style.color = '#b91c1c';
        statusEl.textContent = err.message || String(err);
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = prev || '저장'; }
    }
  }

  async function saveFooterPanel() {
    var btn = document.getElementById('btnSaveFooter');
    var statusEl = document.getElementById('footerSaveStatus');
    var prev = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    if (statusEl) statusEl.textContent = '';
    try {
      var certUrl = document.getElementById('footerCertUrl').value.trim();
      var certMime = document.getElementById('footerCertMime').value.trim();
      var fileInput = document.getElementById('footerCertFile');
      if (fileInput && fileInput.files && fileInput.files[0]) {
        var uploaded = await API.uploadFooterCertificate(fileInput.files[0]);
        certUrl = uploaded.url;
        certMime = uploaded.mime;
        document.getElementById('footerCertUrl').value = certUrl;
        document.getElementById('footerCertMime').value = certMime;
        renderFooterCertPreview(certUrl, certMime);
        fileInput.value = '';
      }
      var navLabels = {};
      document.querySelectorAll('#panel-footer [data-footer-nav]').forEach(function (input) {
        navLabels[input.getAttribute('data-footer-nav')] = input.value;
      });
      var optVal = function (id) {
        var el = document.getElementById(id);
        return el ? el.value : '';
      };
      var row = await API.saveFooterSettings({
        terms_of_service: document.getElementById('footerTerms').value,
        privacy_policy: document.getElementById('footerPrivacy').value,
        disclaimer_text: document.getElementById('footerDisclaimer').value,
        certificate_url: certUrl,
        certificate_mime: certMime,
        company_info: optVal('footerCompanyInfo'),
        nav_labels: navLabels,
        label_terms: optVal('footerLabelTerms'),
        label_privacy: optVal('footerLabelPrivacy'),
        label_certificate: optVal('footerLabelCertificate')
      });
      var companyEl = document.getElementById('footerCompanyInfo');
      if (companyEl) companyEl.value = row.company_info;
      var upd = document.getElementById('footerUpdatedAt');
      if (upd) upd.textContent = row.updated_at ? '마지막 저장: ' + fmtAdminDateTime(row.updated_at) : '';
      if (statusEl) {
        statusEl.style.color = '#059669';
        statusEl.textContent = '저장되었습니다. 공개 페이지 새로고침 후 반영됩니다.';
      }
    } catch (err) {
      showError(err);
      if (statusEl) {
        statusEl.style.color = '#b91c1c';
        statusEl.textContent = err.message || String(err);
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = prev || '저장'; }
    }
  }

  function updateInquiryNavBadge(totalUnread) {
    var badge = document.getElementById('inquiryNavBadge');
    if (!badge) return;
    var n = Math.max(0, parseInt(totalUnread, 10) || 0);
    if (n >= 1) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.style.display = 'inline-flex';
      badge.hidden = false;
    } else {
      badge.textContent = '';
      badge.style.display = 'none';
      badge.hidden = true;
    }
  }

  function updateTabBadge(elId, count) {
    var el = document.getElementById(elId);
    if (!el) return;
    var n = Math.max(0, parseInt(count, 10) || 0);
    if (n >= 1) {
      el.textContent = n > 99 ? '99+' : String(n);
      el.classList.add('show');
    } else {
      el.textContent = '';
      el.classList.remove('show');
    }
  }

  function updateInquiryTabBadges() {
    updateTabBadge('inquiryTabBadgeGeneral', inquiryUnread);
    updateTabBadge('inquiryTabBadgeNewcar', leaseQuoteUnread);
    updateTabBadge('inquiryTabBadgeUsedcar', usedCarInquiryUnread);
    updateTabBadge('inquiryTabBadgeCalculator', leaseCalcInquiryUnread);
    updateInquiryNavBadge(inquiryUnread + leaseQuoteUnread + usedCarInquiryUnread + leaseCalcInquiryUnread);
  }

  function setActiveInquiryTab(tab) {
    activeInquiryTab = tab;
    document.querySelectorAll('.inquiry-tab').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.inquiryTab === tab);
    });
    document.querySelectorAll('.inquiry-tab-panel').forEach(function (panel) {
      panel.classList.remove('active');
    });
    var panelId = tab === 'general' ? 'inquiryTabGeneral'
      : (tab === 'newcar' ? 'inquiryTabNewcar'
      : (tab === 'usedcar' ? 'inquiryTabUsedcar' : 'inquiryTabCalculator'));
    var panel = document.getElementById(panelId);
    if (panel) panel.classList.add('active');
  }

  async function refreshUnifiedInquiryBadge() {
    try {
      inquiryUnread = await API.countUnreadInquiries();
      leaseQuoteUnread = await API.countUnreadLeaseQuotes();
      usedCarInquiryUnread = await API.countUnreadUsedCarInquiries();
      leaseCalcInquiryUnread = await API.countUnreadLeaseCalculatorInquiries();
      updateInquiryTabBadges();
    } catch (err) {
      console.warn('[Admin] inquiry badge:', err);
    }
  }

  function updateInquiryBadge(count) {
    inquiryUnread = Math.max(0, parseInt(count, 10) || 0);
    updateInquiryTabBadges();
  }

  function renderInquiriesTable() {
    var body = document.getElementById('inquiryTableBody');
    var countEl = document.getElementById('inquiryCount');
    if (countEl) countEl.textContent = inquiryData.length;
    var checkAll = document.getElementById('inquiryCheckAll');
    if (checkAll) checkAll.checked = false;

    if (!inquiryData.length) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty-row">접수된 견적문의가 없습니다.</div></td></tr>';
      return;
    }

    body.innerHTML = inquiryData.map(function (row) {
      return '<tr>' +
        '<td style="text-align:center;"><input type="checkbox" class="inquiry-check" value="' + row.id + '" aria-label="선택"></td>' +
        '<td class="num-cell">' + row.date + '</td>' +
        '<td class="num-cell">' + row.time + '</td>' +
        '<td><span class="chip">' + (row.consultTypeLabel || '리스·렌트') + '</span></td>' +
        '<td>' + row.brand + '</td>' +
        '<td>' + row.usageMethod + '</td>' +
        '<td class="title-cell">' + row.name + '</td>' +
        '<td class="num-cell">' + row.phone + '</td>' +
        '</tr>';
    }).join('');
  }

  async function refreshInquiryBadge() {
    try {
      inquiryTotal = await API.countTotalInquiries();
      await refreshUnifiedInquiryBadge();
      updateKpis();
    } catch (err) {
      console.warn('[Admin] inquiry badge:', err);
    }
  }

  async function markInquiryTabRead(tab) {
    if (tab === 'general') {
      await API.markAllInquiriesRead();
      inquiryUnread = 0;
    } else if (tab === 'newcar') {
      await API.markAllLeaseQuotesRead();
      leaseQuoteUnread = 0;
    } else if (tab === 'usedcar') {
      await API.markAllUsedCarInquiriesRead();
      usedCarInquiryUnread = 0;
    } else if (tab === 'calculator') {
      await API.markAllLeaseCalculatorInquiriesRead();
      leaseCalcInquiryUnread = 0;
    }
    updateInquiryTabBadges();
  }

  async function switchInquiryTab(tab) {
    activeInquiryTab = tab;
    setActiveInquiryTab(tab);
    try {
      await markInquiryTabRead(tab);
      if (tab === 'general') {
        inquiryData = await API.listInquiries();
        inquiryTotal = inquiryData.length;
        renderInquiriesTable();
        updateKpis();
      } else if (tab === 'newcar') {
        leaseQuoteData = await API.listLeaseQuotes();
        renderLeaseQuotesTable();
      } else if (tab === 'usedcar') {
        usedCarInquiryData = await API.listUsedCarInquiries();
        renderUsedCarInquiriesTable();
      } else if (tab === 'calculator') {
        leaseCalcInquiryData = await API.listLeaseCalculatorInquiries();
        renderLeaseCalcInquiriesTable();
      }
    } catch (err) {
      showError(err);
    }
  }

  async function openInquiriesPanel() {
    try {
      inquiryData = await API.listInquiries();
      leaseQuoteData = await API.listLeaseQuotes();
      usedCarInquiryData = await API.listUsedCarInquiries();
      leaseCalcInquiryData = await API.listLeaseCalculatorInquiries();
      inquiryTotal = inquiryData.length;
      renderInquiriesTable();
      renderLeaseQuotesTable();
      renderUsedCarInquiriesTable();
      renderLeaseCalcInquiriesTable();
      updateKpis();
      setActiveInquiryTab(activeInquiryTab || 'general');
    } catch (err) {
      showError(err);
    }
  }

  function updateLeaseQuoteBadge(count) {
    leaseQuoteUnread = Math.max(0, parseInt(count, 10) || 0);
    updateInquiryTabBadges();
  }

  function fmtWon(n) {
    var v = parseInt(n, 10);
    if (isNaN(v)) return String(n || '');
    return v.toLocaleString('ko-KR') + '원';
  }

  function renderLeaseQuoteDetailHtml(row) {
    var q = row.quote || {};
    var opts = (q.options || []).filter(function (o) { return o.kind !== 'color'; }).map(function (o) {
      return '<li>' + (o.name || '') + (o.price ? ' (+' + fmtWon(o.price) + ')' : '') + '</li>';
    }).join('') || '<li>없음</li>';
    var cond = q.conditions || {};
    var labels = cond.labels || {};
    return '<div style="display:grid;gap:12px;">' +
      '<div><b>고객</b><br>' + row.name + ' · ' + row.phone + '</div>' +
      '<div><b>차량</b><br>' + (q.origin_label || row.originLabel) + ' · ' + (q.brand_name || row.brandName) + ' · ' + (q.model_name || row.modelName) + '</div>' +
      '<div><b>외장색상</b><br>' + (q.color_name || '-') + (q.color_surcharge ? ' (+' + fmtWon(q.color_surcharge) + ')' : (q.color_name ? ' (포함)' : '')) + '</div>' +
      '<div><b>세부모델(트림)</b><br>' + (q.trim_group ? q.trim_group + ' — ' : '') + (q.trim_name || '-') + (q.trim_price ? ' · ' + fmtWon(q.trim_price) : '') + '</div>' +
      '<div><b>추가 옵션</b><ul style="margin:6px 0 0 18px;padding:0;">' + opts + '</ul></div>' +
      '<div><b>이용조건</b><ul style="margin:6px 0 0 18px;padding:0;">' +
      '<li>이용방법: ' + (labels.method || cond.method || '-') + '</li>' +
      '<li>이용기간: ' + (labels.period || (cond.period ? cond.period + '개월' : '-')) + '</li>' +
      '<li>보증금: ' + (labels.deposit || cond.deposit || '-') + (cond.deposit_amount ? ' (' + cond.deposit_amount + ')' : '') + '</li>' +
      '<li>선납금: ' + (labels.prepay || cond.prepay || '-') + (cond.prepay_amount ? ' (' + cond.prepay_amount + ')' : '') + '</li>' +
      '<li>보험연령: ' + (labels.insAge || cond.insAge || '-') + '</li>' +
      '<li>취득세: ' + (labels.carTax || cond.carTax || '-') + '</li>' +
      '<li>연간 주행: ' + (labels.mileage || cond.mileage || '-') + '</li>' +
      '<li>신용도: ' + (labels.credit || cond.credit || '-') + '</li>' +
      '</ul></div>' +
      (q.pricing ? '<div><b>참고 금액</b><br>기본 ' + (q.pricing.base || '-') + ' · 색상 ' + (q.pricing.color || '-') + ' · 옵션 ' + (q.pricing.options || '-') + ' · 합계 ' + (q.pricing.total || '-') + '</div>' : '') +
      '</div>';
  }

  function openLeaseQuoteDetail(id) {
    var row = leaseQuoteData.find(function (r) { return r.id === id; });
    if (!row) return;
    document.getElementById('modalLeaseQuoteTitle').textContent = '신차문의 — ' + row.brandName + ' ' + row.modelName;
    document.getElementById('modalLeaseQuoteBody').innerHTML = renderLeaseQuoteDetailHtml(row);
    openModal('modalLeaseQuoteDetail');
  }

  function renderLeaseQuotesTable() {
    var body = document.getElementById('leaseQuoteTableBody');
    var countEl = document.getElementById('leaseQuoteCount');
    if (countEl) countEl.textContent = leaseQuoteData.length;
    var checkAll = document.getElementById('leaseQuoteCheckAll');
    if (checkAll) checkAll.checked = false;
    if (!body) return;

    if (!leaseQuoteData.length) {
      body.innerHTML = '<tr><td colspan="9"><div class="empty-row">접수된 신차리스 견적이 없습니다.</div></td></tr>';
      return;
    }

    body.innerHTML = leaseQuoteData.map(function (row) {
      return '<tr>' +
        '<td style="text-align:center;"><input type="checkbox" class="lease-quote-check" value="' + row.id + '" aria-label="선택"></td>' +
        '<td class="num-cell">' + row.date + '</td>' +
        '<td class="num-cell">' + row.time + '</td>' +
        '<td>' + row.originLabel + '</td>' +
        '<td>' + row.brandName + '</td>' +
        '<td class="title-cell">' + row.modelName + '</td>' +
        '<td class="title-cell">' + row.name + '</td>' +
        '<td class="num-cell">' + row.phone + '</td>' +
        '<td><button type="button" class="btn btn-outline btn-sm" data-view-lq="' + row.id + '">상세</button></td>' +
        '</tr>';
    }).join('');

    body.querySelectorAll('[data-view-lq]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openLeaseQuoteDetail(parseInt(btn.dataset.viewLq, 10));
      });
    });
  }

  async function refreshLeaseQuoteBadge() {
    try {
      await refreshUnifiedInquiryBadge();
    } catch (err) {
      console.warn('[Admin] lease quote badge:', err);
    }
  }

  function fmtPriceMan(n) {
    var v = parseInt(n, 10);
    if (isNaN(v) || v <= 0) return '-';
    if (v >= 10000) return Math.round(v / 10000).toLocaleString('ko-KR') + '만원';
    return v.toLocaleString('ko-KR') + '원';
  }

  function renderUsedCarInquiryDetailHtml(row) {
    var img = row.thumbUrl
      ? '<img class="uc-inquiry-thumb" src="' + row.thumbUrl + '" alt="" data-uc-link="' + (row.detailUrl || '') + '">'
      : '<div class="uc-inquiry-thumb" style="display:flex;align-items:center;justify-content:center;color:var(--ink-400);font-size:12px;">이미지 없음</div>';
    return '<div class="uc-inquiry-detail-grid">' +
      '<div>' + img + '</div>' +
      '<div><div class="row-label">브랜드</div><div>' + (row.brand || '-') + '</div></div>' +
      '<div><div class="row-label">차량명</div><div>' + (row.vehicleName || '-') + '</div></div>' +
      '<div><div class="row-label">상품제목</div><div>' + (row.productTitle || '-') + '</div></div>' +
      '<div><div class="row-label">차량가격</div><div>' + fmtPriceMan(row.price) + '</div></div>' +
      '<div><div class="row-label">성함</div><div>' + row.name + '</div></div>' +
      '<div><div class="row-label">연락처</div><div>' + row.phone + '</div></div>' +
      '</div>';
  }

  function openUsedCarInquiryDetail(id) {
    var row = usedCarInquiryData.find(function (r) { return r.id === id; });
    if (!row) return;
    document.getElementById('modalUsedCarInquiryTitle').textContent = '중고차문의 — ' + (row.productTitle || row.vehicleName || '상세');
    document.getElementById('modalUsedCarInquiryBody').innerHTML = renderUsedCarInquiryDetailHtml(row);
    var img = document.querySelector('#modalUsedCarInquiryBody .uc-inquiry-thumb[data-uc-link]');
    if (img && img.dataset.ucLink) {
      img.addEventListener('click', function () {
        window.open(img.dataset.ucLink, '_blank');
      });
    }
    openModal('modalUsedCarInquiryDetail');
  }

  function renderUsedCarInquiriesTable() {
    var body = document.getElementById('usedCarInquiryTableBody');
    var countEl = document.getElementById('usedCarInquiryCount');
    if (countEl) countEl.textContent = usedCarInquiryData.length;
    var checkAll = document.getElementById('usedCarInquiryCheckAll');
    if (checkAll) checkAll.checked = false;
    if (!body) return;

    if (!usedCarInquiryData.length) {
      body.innerHTML = '<tr><td colspan="9"><div class="empty-row">접수된 중고차문의가 없습니다.</div></td></tr>';
      return;
    }

    body.innerHTML = usedCarInquiryData.map(function (row) {
      return '<tr>' +
        '<td style="text-align:center;"><input type="checkbox" class="used-car-inquiry-check" value="' + row.id + '" aria-label="선택"></td>' +
        '<td class="num-cell">' + row.date + '</td>' +
        '<td class="num-cell">' + row.time + '</td>' +
        '<td>' + (row.brand || '-') + '</td>' +
        '<td class="title-cell">' + (row.vehicleName || '-') + '</td>' +
        '<td class="title-cell">' + (row.productTitle || '-') + '</td>' +
        '<td class="title-cell">' + row.name + '</td>' +
        '<td class="num-cell">' + row.phone + '</td>' +
        '<td><button type="button" class="btn btn-outline btn-sm" data-view-uci="' + row.id + '">상세</button></td>' +
        '</tr>';
    }).join('');

    body.querySelectorAll('[data-view-uci]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openUsedCarInquiryDetail(parseInt(btn.dataset.viewUci, 10));
      });
    });
  }

  function fmtCalcRate(calc) {
    var inp = (calc && calc.inputs) || {};
    var res = (calc && calc.results) || {};
    if (calc.calculator_type === 'monthly') {
      return inp.annual_rate_pct != null ? parseFloat(inp.annual_rate_pct).toFixed(2) + '%' : '-';
    }
    if (!res.calculated || res.annual_rate_pct == null) return '-';
    return parseFloat(res.annual_rate_pct).toFixed(2) + '%';
  }

  function fmtCalcPeriod(calc) {
    var inp = (calc && calc.inputs) || {};
    return inp.period ? inp.period + '개월' : '-';
  }

  function fmtCalcMonthly(calc) {
    var inp = (calc && calc.inputs) || {};
    var res = (calc && calc.results) || {};
    if (calc.calculator_type === 'monthly') {
      if (res.calculated && res.monthly_payment != null) return fmtWon(res.monthly_payment);
      return '-';
    }
    return inp.monthly ? fmtWon(inp.monthly) : '-';
  }

  function renderLeaseCalcInquiryDetailHtml(row) {
    var calc = row.calc || {};
    var inp = calc.inputs || {};
    var res = calc.results || {};
    var isMonthly = calc.calculator_type === 'monthly';
    var typeLabel = isMonthly ? '월납입금계산기' : '리스렌트금리계산기';
    var inputRows = isMonthly ? [
      ['리스(렌트) 기간', inp.period ? inp.period + '개월' : '-'],
      ['이율(연)', '3% (고정)'],
      ['취득원가', inp.acquisition ? fmtWon(inp.acquisition) : '-'],
      ['잔존가치', inp.residual != null ? fmtWon(inp.residual) : '-'],
      ['선수금', inp.prepay != null ? fmtWon(inp.prepay) : '-']
    ] : [
      ['리스(렌트) 기간', inp.period ? inp.period + '개월' : '-'],
      ['월 납입금', inp.monthly ? fmtWon(inp.monthly) : '-'],
      ['취득원가', inp.acquisition ? fmtWon(inp.acquisition) : '-'],
      ['잔존가치', inp.residual != null ? fmtWon(inp.residual) : '-'],
      ['선수금', inp.prepay != null ? fmtWon(inp.prepay) : '-']
    ];
    var resultRows = res.calculated ? (isMonthly ? [
      ['월 납입금', res.monthly_payment != null ? fmtWon(res.monthly_payment) : '-']
    ] : [
      ['이율', fmtCalcRate(calc)],
      ['총 구매비용', res.total_cost != null ? fmtWon(res.total_cost) : '-'],
      ['월 이자비용', res.monthly_interest != null ? fmtWon(res.monthly_interest) : '-'],
      ['총 이자비용', res.total_interest != null ? fmtWon(res.total_interest) : '-']
    ]) : [['계산 결과', '미계산 (입력값만 접수)']];

    function tableHtml(title, rows) {
      return '<div style="margin-bottom:14px;"><b>' + title + '</b>' +
        '<table class="data-table" style="margin-top:8px;font-size:12.5px;"><tbody>' +
        rows.map(function (pair) {
          return '<tr><th style="width:38%;background:var(--surface-alt);">' + pair[0] + '</th><td>' + pair[1] + '</td></tr>';
        }).join('') +
        '</tbody></table></div>';
    }

    return '<div style="display:grid;gap:12px;">' +
      '<div><b>유형</b><br>' + typeLabel + '</div>' +
      '<div><b>고객</b><br>' + row.name + ' · ' + row.phone + '</div>' +
      tableHtml('계산기 입력', inputRows) +
      tableHtml('계산 결과', resultRows) +
      '</div>';
  }

  function openLeaseCalcInquiryDetail(id) {
    var row = leaseCalcInquiryData.find(function (r) { return r.id === id; });
    if (!row) return;
    document.getElementById('modalLeaseCalcInquiryTitle').textContent = '리스렌트계산기 — ' + row.name;
    document.getElementById('modalLeaseCalcInquiryBody').innerHTML = renderLeaseCalcInquiryDetailHtml(row);
    openModal('modalLeaseCalcInquiryDetail');
  }

  function renderLeaseCalcInquiriesTable() {
    var body = document.getElementById('leaseCalcInquiryTableBody');
    var countEl = document.getElementById('leaseCalcInquiryCount');
    if (countEl) countEl.textContent = leaseCalcInquiryData.length;
    var checkAll = document.getElementById('leaseCalcInquiryCheckAll');
    if (checkAll) checkAll.checked = false;
    if (!body) return;

    if (!leaseCalcInquiryData.length) {
      body.innerHTML = '<tr><td colspan="9"><div class="empty-row">접수된 리스렌트계산기 문의가 없습니다.</div></td></tr>';
      return;
    }

    body.innerHTML = leaseCalcInquiryData.map(function (row) {
      return '<tr>' +
        '<td style="text-align:center;"><input type="checkbox" class="lease-calc-inquiry-check" value="' + row.id + '" aria-label="선택"></td>' +
        '<td class="num-cell">' + row.date + '</td>' +
        '<td class="num-cell">' + row.time + '</td>' +
        '<td class="num-cell">' + fmtCalcRate(row.calc) + '</td>' +
        '<td class="num-cell">' + fmtCalcPeriod(row.calc) + '</td>' +
        '<td class="num-cell">' + fmtCalcMonthly(row.calc) + '</td>' +
        '<td class="title-cell">' + row.name + '</td>' +
        '<td class="num-cell">' + row.phone + '</td>' +
        '<td><button type="button" class="btn btn-outline btn-sm" data-view-lci="' + row.id + '">상세</button></td>' +
        '</tr>';
    }).join('');

    body.querySelectorAll('[data-view-lci]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openLeaseCalcInquiryDetail(parseInt(btn.dataset.viewLci, 10));
      });
    });
  }

  async function openLeaseQuotesPanel() {
    activeInquiryTab = 'newcar';
    await openInquiriesPanel();
  }

  function renderYoutubeTable() {
    var body = document.getElementById('ytTableBody');
    document.getElementById('ytCount').textContent = youtubeData.length;
    if (!youtubeData.length) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty-row">등록된 영상이 없습니다. 「채널 동기화」로 @purplelease 영상을 가져오세요.</div></td></tr>';
      updateKpis();
      return;
    }
    body.innerHTML = youtubeData.map(function (v) {
      return '<tr>' +
        '<td style="text-align:center;"><input type="radio" name="ytHomeMain" value="' + v.id + '"' + (v.isHomeMain ? ' checked' : '') + ' aria-label="메인영상"></td>' +
        '<td style="text-align:center;"><input type="checkbox" data-feat-yt="' + v.id + '"' + (v.isHomeFeatured ? ' checked' : '') + ' aria-label="추천영상"></td>' +
        '<td class="thumb-cell"><img src="' + v.thumb + '" alt=""></td>' +
        '<td class="title-cell">' + v.title + '</td>' +
        '<td><a href="' + v.url + '" target="_blank" rel="noopener" style="color:var(--purple-600);text-decoration:underline;">바로가기</a></td>' +
        '<td class="num-cell">' + v.duration + '</td>' +
        '<td class="num-cell">' + v.date + '</td>' +
        '<td class="row-actions"><button class="btn btn-outline btn-sm" data-edit-yt="' + v.id + '">수정</button>' +
        '<button class="btn-danger-text" data-del-yt="' + v.id + '">삭제</button></td></tr>';
    }).join('');

    body.querySelectorAll('input[name="ytHomeMain"]').forEach(function (el) {
      el.addEventListener('change', async function () {
        if (!el.checked) return;
        try {
          await API.setYoutubeHomeMain(parseInt(el.value, 10));
          youtubeData = await API.listYoutube();
          renderYoutubeTable();
        } catch (err) { showError(err); }
      });
    });
    body.querySelectorAll('[data-feat-yt]').forEach(function (el) {
      el.addEventListener('change', async function () {
        try {
          await API.setYoutubeHomeFeatured(parseInt(el.dataset.featYt, 10), el.checked);
          var item = youtubeData.find(function (x) { return x.id === parseInt(el.dataset.featYt, 10); });
          if (item) item.isHomeFeatured = el.checked;
        } catch (err) { showError(err); el.checked = !el.checked; }
      });
    });
    body.querySelectorAll('[data-edit-yt]').forEach(function (b) {
      b.addEventListener('click', function () { editYoutube(parseInt(b.dataset.editYt, 10)); });
    });
    body.querySelectorAll('[data-del-yt]').forEach(function (b) {
      b.addEventListener('click', function () { deleteYoutube(parseInt(b.dataset.delYt, 10)); });
    });
    updateKpis();
  }

  function editYoutube(id) {
    var v = youtubeData.find(function (x) { return x.id === id; });
    editingId = id;
    document.getElementById('modalYoutubeTitle').textContent = '영상 수정';
    document.getElementById('ytTitle').value = v.title;
    document.getElementById('ytUrl').value = v.url;
    document.getElementById('ytThumb').value = v.thumb;
    document.getElementById('ytDuration').value = v.duration;
    document.getElementById('ytDate').value = v.date;
    openModal('modalYoutube');
  }

  async function deleteYoutube(id) {
    if (!confirm('이 영상을 삭제하시겠습니까?')) return;
    try {
      await API.deleteYoutube(id);
      youtubeData = await API.listYoutube();
      renderYoutubeTable();
    } catch (err) { showError(err); }
  }

  function escapeAttr(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function renderBlogTable() {
    var body = document.getElementById('blogTableBody');
    var countEl = document.getElementById('blogCount');
    if (countEl) countEl.textContent = blogData.length;
    if (!body) return;
    if (!blogData.length) {
      body.innerHTML = '<tr><td colspan="6"><div class="empty-row">등록된 블로그 글이 없습니다.</div></td></tr>';
      return;
    }
    body.innerHTML = blogData.map(function (b) {
      return '<tr data-blog-row="' + b.id + '">' +
        '<td class="thumb-cell"><img src="' + escapeAttr(b.thumb) + '" onerror="this.style.opacity=0.15"></td>' +
        '<td class="title-cell">' + b.title + '</td>' +
        '<td><a href="' + b.url + '" target="_blank" rel="noopener" style="color:var(--purple-600);text-decoration:underline;">바로가기</a></td>' +
        '<td><input type="text" class="inline-edit-input" data-blog-date="' + b.id + '" value="' + escapeAttr(b.date) + '" placeholder="2026.06.25" aria-label="등록일"></td>' +
        '<td><input type="number" class="inline-edit-input" data-blog-views="' + b.id + '" value="' + (b.viewCount || 0) + '" min="0" step="1" aria-label="조회수"></td>' +
        '<td class="row-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-save-blog-meta="' + b.id + '">저장</button> ' +
        '<button type="button" class="btn btn-outline btn-sm" data-edit-blog="' + b.id + '">수정</button> ' +
        '<button type="button" class="btn-danger-text" data-del-blog="' + b.id + '">삭제</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-save-blog-meta]').forEach(function (btn) {
      btn.addEventListener('click', function () { saveBlogMetaInline(parseInt(btn.dataset.saveBlogMeta, 10), btn); });
    });
    body.querySelectorAll('[data-edit-blog]').forEach(function (b) {
      b.addEventListener('click', function () { editBlog(parseInt(b.dataset.editBlog, 10)); });
    });
    body.querySelectorAll('[data-del-blog]').forEach(function (b) {
      b.addEventListener('click', function () { deleteBlog(parseInt(b.dataset.delBlog, 10)); });
    });
    updateKpis();
  }

  function renderBlogHomePreviewRows(list, bodyId, prefix) {
    var body = document.getElementById(bodyId);
    if (!body) return;
    if (!list || !list.length) {
      body.innerHTML = '<tr><td colspan="6"><div class="empty-row">노출 예정 글이 없습니다.</div></td></tr>';
      return;
    }
    body.innerHTML = list.map(function (b, idx) {
      return '<tr>' +
        '<td class="num-cell">' + (idx + 1) + '</td>' +
        '<td class="title-cell" title="' + escapeAttr(b.title) + '">' + escapeAttr(b.title) + '</td>' +
        '<td style="white-space:nowrap;font-size:11.5px;color:var(--ink-600);">' + escapeAttr(b.tabTitle || '') + '</td>' +
        '<td><input type="text" class="inline-edit-input" data-' + prefix + '-date="' + b.id + '" value="' + escapeAttr(b.date) + '" placeholder="2026.06.25" aria-label="등록일" style="max-width:96px;"></td>' +
        '<td><input type="number" class="inline-edit-input" data-' + prefix + '-views="' + b.id + '" value="' + (b.viewCount || 0) + '" min="0" step="1" aria-label="조회수" style="max-width:72px;"></td>' +
        '<td class="row-actions"><button type="button" class="btn btn-primary btn-sm" data-save-' + prefix + '="' + b.id + '">저장</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-save-' + prefix + ']').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = parseInt(btn.getAttribute('data-save-' + prefix), 10);
        saveBlogHomeMetaInline(id, prefix, btn);
      });
    });
  }

  function renderBlogHomePreview() {
    renderBlogHomePreviewRows(blogHomeLatestData, 'blogHomeLatestBody', 'bhl');
    renderBlogHomePreviewRows(blogHomePopularData, 'blogHomePopularBody', 'bhp');
  }

  async function loadBlogHomePreview() {
    try {
      var pair = await Promise.all([
        API.listBlogHomeLatest(4),
        API.listBlogHomePopular(4)
      ]);
      blogHomeLatestData = pair[0] || [];
      blogHomePopularData = pair[1] || [];
      renderBlogHomePreview();
    } catch (err) {
      console.warn('[Admin] blog home preview:', err);
      var latestBody = document.getElementById('blogHomeLatestBody');
      var popularBody = document.getElementById('blogHomePopularBody');
      var msg = '<tr><td colspan="6"><div class="empty-row">미리보기를 불러오지 못했습니다.</div></td></tr>';
      if (latestBody) latestBody.innerHTML = msg;
      if (popularBody) popularBody.innerHTML = msg;
    }
  }

  function fillBlogTabSelect() {
    var sel = document.getElementById('blogTabSelect');
    if (!sel) return;
    var tabs = blogTabsForSelect.filter(function (t) { return t.type === 'blog'; });
    if (!tabs.length) {
      tabs = [{ id: selectedBlogTabId || 2, title: '퍼플오토 블로그', type: 'blog' }];
    }
    var prev = selectedBlogTabId != null ? String(selectedBlogTabId) : '';
    sel.innerHTML = tabs.map(function (t) {
      return '<option value="' + t.id + '">' + escapeAttr(t.title || '블로그') + (t.is_system ? ' (기본)' : '') + '</option>';
    }).join('');
    if (prev && tabs.some(function (t) { return String(t.id) === prev; })) {
      sel.value = prev;
      selectedBlogTabId = parseInt(prev, 10);
    } else {
      selectedBlogTabId = tabs[0].id;
      sel.value = String(selectedBlogTabId);
    }
  }

  async function loadBlogListForSelectedTab() {
    blogData = await API.listBlog({ tabId: selectedBlogTabId });
    renderBlogTable();
  }

  async function loadBlogPanel() {
    try {
      blogTabsForSelect = await API.listReviewTabs({});
    } catch (err) {
      console.warn('[Admin] blog tabs:', err);
      blogTabsForSelect = [];
    }
    fillBlogTabSelect();
    await Promise.all([loadBlogListForSelectedTab(), loadBlogHomePreview()]);
  }

  async function saveBlogHomeMetaInline(id, prefix, btn) {
    var dateEl = document.querySelector('[data-' + prefix + '-date="' + id + '"]');
    var viewsEl = document.querySelector('[data-' + prefix + '-views="' + id + '"]');
    if (!dateEl || !viewsEl) return;
    var prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '저장 중…';
    try {
      await API.patchBlogMeta(id, {
        date: dateEl.value.trim(),
        viewCount: viewsEl.value.trim()
      });
      var item = blogData.find(function (x) { return x.id === id; });
      if (item) {
        item.date = dateEl.value.trim();
        item.viewCount = parseInt(viewsEl.value, 10) || 0;
        var listDate = document.querySelector('[data-blog-date="' + id + '"]');
        var listViews = document.querySelector('[data-blog-views="' + id + '"]');
        if (listDate) listDate.value = item.date;
        if (listViews) listViews.value = String(item.viewCount);
      }
      btn.textContent = '저장됨';
      await loadBlogHomePreview();
      setTimeout(function () {
        btn.textContent = prevText;
        btn.disabled = false;
      }, 1000);
    } catch (err) {
      btn.textContent = prevText;
      btn.disabled = false;
      showError(err);
    }
  }

  async function saveBlogMetaInline(id, btn) {
    var dateEl = document.querySelector('[data-blog-date="' + id + '"]');
    var viewsEl = document.querySelector('[data-blog-views="' + id + '"]');
    if (!dateEl || !viewsEl) return;
    var prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '저장 중…';
    try {
      await API.patchBlogMeta(id, {
        date: dateEl.value.trim(),
        viewCount: viewsEl.value.trim()
      });
      var item = blogData.find(function (x) { return x.id === id; });
      if (item) {
        item.date = dateEl.value.trim();
        item.viewCount = parseInt(viewsEl.value, 10) || 0;
      }
      btn.textContent = '저장됨';
      await loadBlogHomePreview();
      setTimeout(function () {
        btn.textContent = prevText;
        btn.disabled = false;
      }, 1200);
    } catch (err) {
      btn.textContent = prevText;
      btn.disabled = false;
      showError(err);
    }
  }

  function editBlog(id) {
    var b = blogData.find(function (x) { return x.id === id; });
    if (!b) return;
    var dateEl = document.querySelector('[data-blog-date="' + id + '"]');
    var viewsEl = document.querySelector('[data-blog-views="' + id + '"]');
    editingId = id;
    extraContentMode = false;
    document.getElementById('modalBlogTitle').textContent = '블로그 글 수정';
    document.getElementById('blogTitle').value = b.title;
    document.getElementById('blogUrl').value = b.url;
    document.getElementById('blogThumb').value = b.thumb;
    document.getElementById('blogDate').value = dateEl ? dateEl.value.trim() : (b.date || '');
    document.getElementById('blogViewCount').value = viewsEl ? viewsEl.value : (b.viewCount || 0);
    openModal('modalBlog');
  }

  async function deleteBlog(id) {
    if (!confirm('이 글을 삭제하시겠습니까?')) return;
    try {
      await API.deleteBlog(id);
      await loadBlogListForSelectedTab();
      await loadBlogHomePreview();
    } catch (err) { showError(err); }
  }

  function renderReviewTable() {
    var body = document.getElementById('reviewTableBody');
    document.getElementById('reviewCount').textContent = reviewData.length;
    if (!reviewData.length) {
      body.innerHTML = '<tr><td colspan="5"><div class="empty-row">등록된 후기가 없습니다.</div></td></tr>';
      return;
    }
    body.innerHTML = reviewData.map(function (r) {
      return '<tr>' +
        '<td class="num-cell">#' + r.id + '</td>' +
        '<td class="title-cell">' + r.title + '</td>' +
        '<td class="num-cell">' + r.date + '</td>' +
        '<td class="num-cell">' + (r.views || 0).toLocaleString('ko-KR') + '</td>' +
        '<td class="row-actions"><button class="btn btn-outline btn-sm" data-edit-rv="' + r.id + '">수정</button>' +
        '<button class="btn-danger-text" data-del-rv="' + r.id + '">삭제</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-edit-rv]').forEach(function (b) {
      b.addEventListener('click', function () { editReview(parseInt(b.dataset.editRv, 10)); });
    });
    body.querySelectorAll('[data-del-rv]').forEach(function (b) {
      b.addEventListener('click', function () { deleteReview(parseInt(b.dataset.delRv, 10)); });
    });
    updateKpis();
  }

  function editReview(id) {
    var r = reviewData.find(function (x) { return x.id === id; });
    editingId = id;
    document.getElementById('modalReviewTitle').textContent = '후기 수정';
    document.getElementById('reviewTitle').value = r.title;
    document.getElementById('reviewBody').value = r.body;
    document.getElementById('reviewDate').value = r.date;
    openModal('modalReview');
  }

  async function deleteReview(id) {
    if (!confirm('이 후기를 삭제하시겠습니까?')) return;
    try {
      await API.deleteReview(id);
      reviewData = await API.listReviews();
      renderReviewTable();
    } catch (err) { showError(err); }
  }

  function initAiReviewTopicSelect() {
    var sel = document.getElementById('aiReviewTopicId');
    if (!sel || sel.dataset.initialized === '1') return;
    var topics = API.getReviewTopicsForAdmin();
    topics.forEach(function (t) {
      var opt = document.createElement('option');
      opt.value = String(t.id);
      opt.textContent = '#' + t.id + ' [' + t.categoryLabel + '] ' + t.titleSample.slice(0, 42) + (t.titleSample.length > 42 ? '…' : '');
      sel.appendChild(opt);
    });
    sel.dataset.initialized = '1';
  }

  function fmtReviewGenTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('ko-KR', { hour12: false });
  }

  async function renderAiReviewGenLogs() {
    var area = document.getElementById('aiReviewGenLogArea');
    if (!area) return;
    try {
      var logs = await API.listCustomerReviewGenLogs(8);
      var queue = await API.listCustomerReviewGenQueue(5);
      var html = '';
      if (queue.length) {
        html += '<div style="margin-bottom:8px;"><b>최근 큐</b></div><ul style="margin:0 0 10px;padding-left:18px;">';
        queue.forEach(function (q) {
          html += '<li>#' + q.id + ' · ' + q.status + ' · topic=' + (q.topic_id || '랜덤') +
            (q.dry_run ? ' · dry-run' : '') + ' · ' + fmtReviewGenTime(q.created_at) +
            (q.error_msg ? ' · <span style="color:#c0392b;">' + q.error_msg + '</span>' : '') + '</li>';
        });
        html += '</ul>';
      }
      html += '<div style="margin-bottom:6px;"><b>생성 로그</b></div>';
      if (!logs.length) {
        html += '<div style="color:var(--ink-400);">로그 없음 — migration-customer-review-ai.sql 실행 후 테스트하세요.</div>';
      } else {
        html += '<ul style="margin:0;padding-left:18px;">';
        logs.forEach(function (l) {
          html += '<li>' + (l.ok ? '✓' : '✗') + ' ' + fmtReviewGenTime(l.started_at) +
            ' · ' + (l.msg || '') +
            (l.topic_id ? ' · topic#' + l.topic_id : '') +
            (l.diag && l.diag.main_keyword ? ' · 키워드: ' + l.diag.main_keyword : '') +
            (l.diag && l.diag.model && l.diag.model !== 'gemini-2.5-flash' ? ' · ' + l.diag.model : '') +
            (l.char_count ? ' · ' + l.char_count + '자' : '') +
            (l.listing_id ? ' · 후기#' + l.listing_id : '') + '</li>';
        });
        html += '</ul>';
      }
      area.innerHTML = html;
    } catch (err) {
      area.innerHTML = '<span style="color:#c0392b;">로그 조회 실패: ' + (err.message || err) + '</span>';
    }
  }

  async function loadAiReviewGenPanel() {
    initAiReviewTopicSelect();
    await renderAiReviewGenStatus();
    await renderAiReviewGenLogs();
  }

  async function renderAiReviewGenStatus() {
    var el = document.getElementById('aiReviewGenToday');
    var dashEl = document.getElementById('dashboardAiReviewToday');
    var text = '오늘 AI 후기: —';
    try {
      var st = await API.getCustomerReviewGenStatus();
      if (!st) {
        text = '오늘 AI 후기: (API 연결 확인)';
      } else {
        text = '오늘 AI 후기: ' + (st.todayCount || 0) + '/' + (st.dailyMax || 2) +
          (st.canAutoPublish ? ' · 자동 생성 가능' : ' · 자동 대기 중');
      }
    } catch (e) {
      text = '오늘 AI 후기: —';
    }
    if (el) el.textContent = text;
    if (dashEl) dashEl.textContent = text;
  }

  function renderAiReviewPreview(previewEl, result, dryRun) {
    if (!previewEl) return;
    previewEl.style.display = 'block';
    var link = result.listingId
      ? '<a href="/review-detail?id=' + result.listingId + '" target="_blank" rel="noopener" style="color:var(--purple-600);font-weight:700;">상세 보기</a>'
      : '';
    previewEl.innerHTML =
      '<div style="font-weight:700;margin-bottom:6px;">' + (result.title || '') + '</div>' +
      '<div style="color:var(--ink-500);margin-bottom:8px;">' +
      (dryRun ? '[테스트 · DB 미저장] · ' : '') +
      'topic #' + (result.topic && result.topic.id) + ' · ' +
      (result.tone && result.tone.name) + ' · ' + (result.charCount || 0) + '자 · ' + (result.elapsedMs || 0) + 'ms</div>' +
      '<div style="white-space:pre-wrap;color:var(--ink-700);max-height:200px;overflow:auto;">' +
      (result.bodyPreview || '') + (result.bodyPreview && result.bodyPreview.length >= 400 ? '…' : '') + '</div>' +
      (link ? '<div style="margin-top:8px;">' + link + '</div>' : '');
  }

  async function runAiReviewGeneration(opts) {
    opts = opts || {};
    var statusEl = opts.statusEl || document.getElementById('aiReviewGenStatus');
    var btn = opts.btn || document.getElementById('btnGenerateAiReviewNow');
    var preview = opts.previewEl || document.getElementById('aiReviewGenPreview');
    var topicSel = document.getElementById('aiReviewTopicId');
    var dryRunEl = document.getElementById('aiReviewDryRun');
    var topicVal = opts.topicId != null ? String(opts.topicId) : (topicSel ? topicSel.value : '');
    var dryRun = opts.dryRun != null ? !!opts.dryRun : (dryRunEl ? dryRunEl.checked : false);
    var useDashboardUi = !!opts.useDashboardUi || btn && btn.id === 'btnDashboardAiReviewTest';

    if (useDashboardUi) {
      setAiReviewProgress({
        title: 'AI 후기 생성·게시 중…',
        step: '① 서버에 생성 요청을 보내는 중…',
        startTimer: true,
        loading: true,
        statusText: ''
      });
    } else if (statusEl) {
      statusEl.textContent = 'Gemini 생성 중… (최대 1~2분)';
    }

    var btnLabel = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      if (useDashboardUi) btn.textContent = '생성 중…';
    }
    if (preview) preview.style.display = 'none';

    try {
      if (useDashboardUi) {
        setAiReviewProgress({ step: '② Gemini API 호출 중 (30초~2분)…' });
      }

      var result = await API.generateCustomerReviewNow({
        topicId: topicVal ? parseInt(topicVal, 10) : null,
        publish: !dryRun,
        dryRun: dryRun,
        skipDailyLimit: true
      });

      if (useDashboardUi) {
        setAiReviewProgress({
          title: dryRun ? '테스트 생성 완료' : '후기 게시 완료',
          step: '③ ' + (result.title || '제목 없음'),
          loading: false,
          success: true,
          statusText: dryRun
            ? '테스트 완료 (' + (result.charCount || 0) + '자, DB 미저장)'
            : '게시 완료 · 후기 #' + (result.listingId || '—') + ' · 공개 목록에 노출됨'
        });
        clearAiReviewProgressTimer();
        var elapsedEl = document.getElementById('dashboardAiReviewProgressElapsed');
        if (elapsedEl && result.elapsedMs) {
          elapsedEl.textContent = '완료 · 소요 ' + Math.round(result.elapsedMs / 1000) + '초';
        }
      } else if (statusEl) {
        statusEl.textContent = dryRun
          ? '테스트 완료 (' + (result.charCount || 0) + '자, DB 미저장)'
          : '게시 완료 · 후기 #' + (result.listingId || '—');
      }

      renderAiReviewPreview(preview, result, dryRun);

      if (!dryRun) {
        reviewData = await API.listReviews();
        renderReviewTable();
        renderDashboardAiReviewRecent();
        updateKpis();
      }
      await renderAiReviewGenStatus();
      await checkDashboardAiReviewApi();
      await renderAiReviewGenLogs();
      return result;
    } catch (err) {
      var msg = (err && err.message) ? err.message : String(err);
      if (useDashboardUi) {
        setAiReviewProgress({
          title: '생성 실패',
          step: msg,
          loading: false,
          error: true,
          statusText: '오류가 발생했습니다. 아래 메시지를 확인하세요.'
        });
        clearAiReviewProgressTimer();
      } else if (statusEl) {
        statusEl.textContent = '오류: ' + msg;
      }
      showError(err);
      throw err;
    } finally {
      if (btn) {
        btn.disabled = false;
        if (useDashboardUi && btnLabel) btn.textContent = btnLabel;
      }
    }
  }

  async function generateAiReviewNow() {
    return runAiReviewGeneration({});
  }

  async function dashboardAiReviewTest() {
    return runAiReviewGeneration({
      dryRun: false,
      topicId: null,
      useDashboardUi: true,
      btn: document.getElementById('btnDashboardAiReviewTest'),
      previewEl: document.getElementById('dashboardAiReviewPreview')
    });
  }

  function renderDashboardAiReviewRecent() {
    var el = document.getElementById('dashboardAiReviewRecent');
    if (!el) return;
    var rows = (reviewData || []).slice(0, 5);
    if (!rows.length) {
      el.innerHTML = '<div style="color:var(--ink-400);">등록된 후기 없음</div>';
      return;
    }
    el.innerHTML = '<div style="font-weight:700;margin-bottom:8px;">최근 고객후기 (어드민·공개 목록)</div>' +
      '<ul style="margin:0;padding-left:18px;line-height:1.7;">' +
      rows.map(function (r) {
        return '<li><a href="/review-detail?id=' + r.id + '" target="_blank" rel="noopener" style="color:var(--purple-600);">' +
          (r.title || '제목 없음') + '</a> · ' + (r.date || '') + ' · 조회 ' + (r.views || 0) + '</li>';
      }).join('') +
      '</ul>';
  }

  function updatePartPriceField() {
    var inquiry = document.getElementById('partPriceMode').value === 'inquiry';
    document.getElementById('partPriceRow').style.display = inquiry ? 'none' : '';
    document.getElementById('partPrice').disabled = inquiry;
  }

  function renderPartsTable() {
    var body = document.getElementById('partsTableBody');
    document.getElementById('partsCount').textContent = partsData.length;
    if (!partsData.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty-row">등록된 부품이 없습니다.</div></td></tr>';
      return;
    }
    var partUtils = window.PurplePartUtils;
    body.innerHTML = partsData.map(function (p) {
      return '<tr>' +
        '<td class="thumb-cell"><img src="' + p.thumb + '" onerror="this.style.opacity=0.15"></td>' +
        '<td class="title-cell">' + p.name + '</td>' +
        '<td>' + escapeAttr(partUtils && typeof partUtils.brandLabel === 'function' ? partUtils.brandLabel(p.brand) : p.brand) + '</td>' +
        '<td>' + p.category + '</td>' +
        '<td class="num-cell">' + window.PurplePartUtils.formatPrice(p) + '</td>' +
        '<td><span class="chip ' + (p.stock === '품절' ? 'out' : 'ok') + '">' + p.stock + '</span></td>' +
        '<td class="row-actions"><button class="btn btn-outline btn-sm" data-edit-part="' + p.id + '">수정</button>' +
        '<button class="btn-danger-text" data-del-part="' + p.id + '">삭제</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-edit-part]').forEach(function (b) {
      b.addEventListener('click', function () { editPart(parseInt(b.dataset.editPart, 10)); });
    });
    body.querySelectorAll('[data-del-part]').forEach(function (b) {
      b.addEventListener('click', function () { deletePart(parseInt(b.dataset.delPart, 10)); });
    });
    updateKpis();
  }

  function editPart(id) {
    var p = partsData.find(function (x) { return x.id === id; });
    editingId = id;
    document.getElementById('modalPartTitle').textContent = '부품 수정';
    document.getElementById('partName').value = p.name;
    document.getElementById('partBrand').value = p.brand;
    document.getElementById('partCategory').value = p.category;
    document.getElementById('partCompatible').value = p.compatible || '';
    document.getElementById('partMaker').value = p.maker || '';
    document.getElementById('partPrice').value = p.priceInquiry ? '' : p.price;
    document.getElementById('partPriceMode').value = p.priceInquiry ? 'inquiry' : 'amount';
    updatePartPriceField();
    document.getElementById('partStock').value = p.stock;
    document.getElementById('partPhotos').value = (p.photos && p.photos.length) ? p.photos.join('\n') : (p.thumb || '');
    document.getElementById('partTags').value = (p.tags || []).join(', ');
    document.getElementById('partDesc').value = p.description || '';
    document.getElementById('partPhotosFiles').value = '';
    pendingPartListingId = id;
    openModal('modalPart');
  }

  async function deletePart(id) {
    if (!confirm('이 부품을 삭제하시겠습니까?')) return;
    try {
      await API.deletePart(id);
      partsData = await API.listParts();
      renderPartsTable();
    } catch (err) { showError(err); }
  }

  function adminThumbUrl(url) {
    if (!url) return '';
    if (window.SwautopiaSync && window.SwautopiaSync.toProxyUrl) {
      return window.SwautopiaSync.toProxyUrl(url);
    }
    return url;
  }

  function renderUsedcarsTable() {
    var body = document.getElementById('usedcarsTableBody');
    document.getElementById('usedcarsCount').textContent = usedcarsData.length;
    if (!usedcarsData.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty-row">등록된 매물이 없습니다.</div></td></tr>';
      return;
    }
    body.innerHTML = usedcarsData.map(function (c) {
      return '<tr>' +
        '<td class="thumb-cell"><img src="' + escapeAttr(adminThumbUrl(c.thumb)) + '" onerror="this.style.opacity=0.15"></td>' +
        '<td class="title-cell">' + c.name + '</td>' +
        '<td class="num-cell">' + (c.year != null ? c.year + '년식' : '-') + '</td>' +
        '<td class="num-cell">' + c.mileage.toLocaleString('ko-KR') + 'km</td>' +
        '<td class="num-cell">' + c.price.toLocaleString('ko-KR') + '만원</td>' +
        '<td><span class="chip ' + (c.status === '판매완료' ? 'muted' : 'ok') + '">' + c.status + '</span></td>' +
        '<td class="row-actions"><button class="btn btn-outline btn-sm" data-edit-uc="' + c.id + '">수정</button>' +
        '<button class="btn-danger-text" data-del-uc="' + c.id + '">삭제</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-edit-uc]').forEach(function (b) {
      b.addEventListener('click', function () { editUsedcar(parseInt(b.dataset.editUc, 10)); });
    });
    body.querySelectorAll('[data-del-uc]').forEach(function (b) {
      b.addEventListener('click', function () { deleteUsedcar(parseInt(b.dataset.delUc, 10)); });
    });
    updateKpis();
  }

  function editUsedcar(id) {
    var c = usedcarsData.find(function (x) { return x.id === id; });
    editingId = id;
    document.getElementById('modalUsedcarTitle').textContent = '매물 수정';
    document.getElementById('ucName').value = c.name;
    document.getElementById('ucYear').value = c.year || '';
    document.getElementById('ucMileage').value = c.mileage;
    document.getElementById('ucPrice').value = c.price;
    document.getElementById('ucStatus').value = c.status;
    var photos = (c.photos && c.photos.length) ? c.photos.slice() : (c.thumb ? [c.thumb] : []);
    setPhotoUrls('ucPhotos', photos);
    var ucFiles = document.getElementById('ucPhotosFiles');
    if (ucFiles) ucFiles.value = '';
    document.getElementById('ucOrigin').value = c.origin || 'domestic';
    document.getElementById('ucBrand').value = c.brand || '';
    document.getElementById('ucSegment').value = c.segment || '';
    document.getElementById('ucFuel').value = c.fuel || '';
    pendingUcListingId = id;
    openModal('modalUsedcar');
  }

  async function deleteUsedcar(id) {
    var item = usedcarsData.find(function (x) { return x.id === id; });
    var msg = (item && item.syncSource === 'swautopia')
      ? 'swautopia 동기화 매물입니다.\n사이트에서 숨기며, 이후 동기화에도 다시 등록되지 않습니다.\n계속하시겠습니까?'
      : '이 매물을 삭제하시겠습니까?';
    if (!confirm(msg)) return;
    try {
      await API.deleteUsedcar(id);
      usedcarsData = await API.listUsedcars();
      renderUsedcarsTable();
    } catch (err) { showError(err); }
  }

  function renderLeaseTransfersTable() {
    var body = document.getElementById('leaseTransfersTableBody');
    if (!body) return;
    document.getElementById('leaseTransfersCount').textContent = leaseTransfersData.length;
    if (!leaseTransfersData.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty-row">등록된 매물이 없습니다.</div></td></tr>';
      return;
    }
    body.innerHTML = leaseTransfersData.map(function (c) {
      var ctLabel = c.contractType === 'rent' ? '렌트' : '리스';
      return '<tr>' +
        '<td class="thumb-cell"><img src="' + escapeAttr(adminThumbUrl(c.thumb)) + '" onerror="this.style.opacity=0.15"></td>' +
        '<td class="title-cell">' + c.name + ' <span class="chip" style="margin-left:6px;">' + ctLabel + '</span></td>' +
        '<td class="num-cell">' + (c.year != null ? c.year + '년식' : '-') + '</td>' +
        '<td class="num-cell">' + c.mileage.toLocaleString('ko-KR') + 'km</td>' +
        '<td class="num-cell">' + c.price.toLocaleString('ko-KR') + '만원</td>' +
        '<td><span class="chip ' + (c.status === '판매완료' ? 'muted' : 'ok') + '">' + c.status + '</span></td>' +
        '<td class="row-actions"><button class="btn btn-outline btn-sm" data-edit-lt="' + c.id + '">수정</button>' +
        '<button class="btn-danger-text" data-del-lt="' + c.id + '">삭제</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-edit-lt]').forEach(function (b) {
      b.addEventListener('click', function () { editLeaseTransfer(parseInt(b.dataset.editLt, 10)); });
    });
    body.querySelectorAll('[data-del-lt]').forEach(function (b) {
      b.addEventListener('click', function () { deleteLeaseTransfer(parseInt(b.dataset.delLt, 10)); });
    });
  }

  function editLeaseTransfer(id) {
    var c = leaseTransfersData.find(function (x) { return x.id === id; });
    if (!c) return;
    editingLtId = id;
    document.getElementById('modalLeaseTransferTitle').textContent = '일반승계 매물 수정';
    document.getElementById('ltName').value = c.name;
    document.getElementById('ltYear').value = c.year || '';
    document.getElementById('ltMileage').value = c.mileage;
    document.getElementById('ltPrice').value = c.price;
    document.getElementById('ltStatus').value = c.status;
    var photos = (c.photos && c.photos.length)
      ? c.photos.slice()
      : ((c.detailJson && c.detailJson.photos) || []).slice();
    if (!photos.length && c.thumb && String(c.thumb).indexOf('/assets/lease-transfers/') !== 0) {
      photos = [c.thumb];
    }
    setPhotoUrls('ltPhotos', photos);
    var ltFiles = document.getElementById('ltPhotosFiles');
    if (ltFiles) ltFiles.value = '';
    updateLtThumbPreview(photos[0] || '');
    pendingLtListingId = id;
    document.getElementById('ltOrigin').value = c.origin || 'domestic';
    document.getElementById('ltBrand').value = c.brand || '';
    document.getElementById('ltSegment').value = c.segment || '';
    document.getElementById('ltFuel').value = c.fuel || '';
    setLtContractType(c.contractType || (c.detailJson && c.detailJson.contractType) || 'lease');
    var dj = c.detailJson || {};
    fillLtDetailFields(c.leaseConditions, c.vehicleCoreInfo, {
      plate: dj.plate || '',
      color: dj.color || '',
      description: dj.description || '',
      options: dj.options || {}
    });
    openModal('modalLeaseTransfer');
  }

  async function deleteLeaseTransfer(id) {
    if (!confirm('이 일반승계 매물을 삭제하시겠습니까?')) return;
    try {
      await API.deleteLeaseTransfer(id);
      leaseTransfersData = await API.listLeaseTransfers();
      renderLeaseTransfersTable();
    } catch (err) { showError(err); }
  }

  function leaseBrandTreeHtml(brands) {
    return brands.map(function (b) {
      return '<div class="tree-item' + (b.id === selectedLeaseBrand ? ' active' : '') + '" data-brand="' + b.id + '">' + b.name + '</div>';
    }).join('');
  }

  async function renderLeaseBrandList() {
    var list = document.getElementById('leaseBrandList');
    var domestic = leaseBrands.filter(function (b) { return b.origin !== 'import'; });
    var imported = leaseBrands.filter(function (b) { return b.origin === 'import'; });
    var html = '';
    if (domestic.length) {
      html += '<div class="tree-section-label">국산차</div>' + leaseBrandTreeHtml(domestic);
    }
    if (imported.length) {
      html += '<div class="tree-section-label">수입차</div>' + leaseBrandTreeHtml(imported);
    }
    if (!html) html = '<div class="empty-row" style="padding:14px;">등록된 브랜드가 없습니다.</div>';
    list.innerHTML = html;
    list.querySelectorAll('.tree-item').forEach(function (el) {
      el.addEventListener('click', function () {
        selectedLeaseBrand = el.dataset.brand;
        renderLeaseBrandList();
        renderLeaseModelArea();
      });
    });
  }

  async function renderLeaseModelArea() {
    var area = document.getElementById('leaseModelArea');
    var brand = leaseBrands.find(function (b) { return b.id === selectedLeaseBrand; });
    if (!brand) {
      area.innerHTML = '<div class="empty-row">왼쪽에서 브랜드를 선택하세요.</div>';
      return;
    }
    var models = await API.listLeaseModels(brand.dbId);
    brand.models = models;
    area.innerHTML =
      '<div class="toolbar" style="margin-bottom:12px;"><div class="toolbar-left"><b>' + brand.name + '</b> 모델</div>' +
      '<button class="btn btn-primary btn-sm" id="btnAddLeaseModel">+ 모델 추가</button></div>' +
      '<table class="data-table"><thead><tr><th>모델명</th><th>가격대(만원)</th><th></th></tr></thead><tbody>' +
      models.map(function (m) {
        var sum = (window.PurpleLeaseCatalog && PurpleLeaseCatalog.trimConfigSummary)
          ? PurpleLeaseCatalog.trimConfigSummary(m.config)
          : { label: '트림/옵션(준비중)', trims: 0 };
        var trimBtn = sum.trims > 0
          ? '<span class="btn btn-outline btn-sm" style="pointer-events:none;">' + sum.label + '</span>'
          : '<button class="btn btn-outline btn-sm" type="button" disabled>트림/옵션(준비중)</button>';
        return '<tr><td class="title-cell">' + m.name + '</td><td class="num-cell">' + m.priceFrom + '~' + m.priceTo + '</td>' +
          '<td class="row-actions">' + trimBtn +
          '<button class="btn-danger-text" data-del-model="' + m.dbId + '">삭제</button></td></tr>';
      }).join('') +
      '</tbody></table>' +
      '<p style="font-size:11.5px;color:var(--ink-400);margin-top:10px;">트림·옵션·색상은 KS 동기화 시 config_json에 저장됩니다. 수동 추가 항목(source=manual)은 동기화로 삭제되지 않습니다.</p>';

    var addBtn = document.getElementById('btnAddLeaseModel');
    if (addBtn) {
      addBtn.addEventListener('click', async function () {
        var name = prompt('모델명을 입력하세요');
        if (!name) return;
        var slug = prompt('slug (영문, 예: g80)', name.toLowerCase().replace(/\s+/g, '-'));
        if (!slug) return;
        var priceFrom = prompt('가격 시작(만원, 예: 5,899)', '');
        var priceTo = prompt('가격 끝(만원, 예: 8,666)', priceFrom || '');
        try {
          await API.saveLeaseModel(brand.dbId, { slug: slug, name: name, priceFrom: priceFrom || '', priceTo: priceTo || '', img: '' }, null);
          await renderLeaseModelArea();
        } catch (err) { showError(err); }
      });
    }
    area.querySelectorAll('[data-del-model]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!confirm('이 모델을 삭제하시겠습니까?')) return;
        try {
          await API.deleteLeaseModel(parseInt(b.dataset.delModel, 10));
          await renderLeaseModelArea();
        } catch (err) { showError(err); }
      });
    });
  }

  function ksSyncErrorText(result) {
    var parts = [result && result.msg || ''];
    var pending = (result && result.resumeState && result.resumeState.pending_brands || [])
      .concat(result && result.resumeState && result.resumeState.pending_models || []);
    pending.forEach(function (e) { parts.push(e.error || ''); });
    return parts.join(' ');
  }

  function isKsIpBlockedError(result) {
    var errText = ksSyncErrorText(result).toLowerCase();
    return /447|403|upstream/.test(errText);
  }

  function renderKsSyncModal(result) {
    var title = document.getElementById('modalKsSyncTitle');
    var body = document.getElementById('modalKsSyncBody');
    var resumeBtn = document.getElementById('btnKsSyncResume');
    var countryLabel = result.country === 'import' ? '수입차' : '국산차';
    title.textContent = countryLabel + ' KS 동기화 ' + (result.ok ? '완료' : (result.complete ? '부분 완료' : '진행 중단'));
    var s = result.stats || {};
    var html = '<p><b>' + (result.msg || '') + '</b></p>' +
      '<ul style="margin:8px 0 12px 18px;padding:0;">' +
      '<li>브랜드 성공 ' + (s.brandsOk || 0) + ' / 실패 ' + (s.brandsFail || 0) + '</li>' +
      '<li>모델 성공 ' + (s.modelsOk || 0) + ' / 실패 ' + (s.modelsFail || 0) + '</li>' +
      '<li>신규 ' + (s.inserted || 0) + ' · 갱신 ' + (s.updated || 0) + ' · 비활성 ' + (s.deactivated || 0) +
      (s.trimsFiltered ? ' · 공란트림 제외 ' + s.trimsFiltered : '') + '</li>' +
      '<li>소요 ' + Math.round((result.durationMs || 0) / 1000) + '초</li>' +
      '</ul>';
    var errors = (result.resumeState && result.resumeState.pending_brands || []).concat(result.resumeState && result.resumeState.pending_models || []);
    if (errors.length) {
      html += '<p style="color:#b45309;margin-bottom:6px;">실패 ' + errors.length + '건 — 다음 동기화에서 이어서 처리됩니다.</p>' +
        '<ul style="margin:0 0 8px 18px;padding:0;max-height:180px;overflow:auto;font-size:12px;">' +
        errors.slice(0, 30).map(function (e) {
          return '<li>' + (e.name || e.ks_model_id || e.ks_brand_id) + ': ' + (e.error || '') + '</li>';
        }).join('') +
        (errors.length > 30 ? '<li>… 외 ' + (errors.length - 30) + '건</li>' : '') +
        '</ul>';
    }
    if (!result.ok && isKsIpBlockedError(result)) {
      html += '<p style="color:#b45309;margin-top:8px;">서버 IP가 KS에서 차단됨. Edge Function 배포 후 재시도 또는 GitHub Actions sync-ks-lease 실행</p>';
    }
    if (!result.ok && result.complete) {
      html += '<p class="hint">브라우저 CORS 오류 시 서버에서 <code>node scripts/sync-ks-lease.js ' + result.country + '</code> 를 실행하세요.</p>';
    }
    body.innerHTML = html;
    lastKsSyncCountry = result.country;
    lastKsSyncCanResume = !!result.canResume;
    resumeBtn.style.display = result.canResume ? 'inline-flex' : 'none';
    openModal('modalKsSync');
  }

  function fmtKsSyncBrandScope(lg) {
    var diag = lg.diag || {};
    if (diag.brand_scope) return diag.brand_scope;
    if (diag.brand_names && diag.brand_names.length) {
      if (diag.brand_names.length === 1) return diag.brand_names[0];
      if (diag.mode === 'partial' || (diag.brand_ids && diag.brand_ids.length)) {
        return diag.brand_names.join(', ');
      }
    }
    if (diag.mode === 'partial') return '선택';
    if (diag.mode === 'resume') return '재시도';
    if (diag.mode === 'full') return '전체';
    var total = (lg.models_ok || 0) + (lg.models_fail || 0);
    if (lg.country === 'import' && total >= 80) return '전체';
    if (lg.country !== 'import' && total >= 40) return '전체';
    return '전체';
  }

  function fmtKsSyncLogLine(lg) {
    var d = new Date(lg.started_at);
    if (isNaN(d.getTime())) return '—';
    var md = (d.getMonth() + 1) + '/' + d.getDate();
    var tm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
    var total = (lg.models_ok || 0) + (lg.models_fail || 0);
    var country = lg.country === 'import' ? '수입' : '국산';
    var scope = fmtKsSyncBrandScope(lg);
    return country + ' / ' + scope + ' · ' + md + ' ' + tm + ' · ' + total + '건 · ' + (lg.models_ok || 0) + '성공 · ' + (lg.models_fail || 0) + '실패';
  }

  function ksSyncLogCanRetry(lg) {
    if (!lg) return false;
    var rs = lg.resume_state || {};
    var pending = ((rs.pending_brands) || []).length + ((rs.pending_models) || []).length;
    return pending > 0 && !lg.ok;
  }

  async function renderLeaseSyncLogArea() {
    var el = document.getElementById('leaseSyncLogArea');
    if (!el) return;
    try {
      var logs = await API.listLeaseSyncLogs(null, 3);
      if (!logs.length) {
        el.innerHTML = '최근 KS 동기화 이력이 없습니다.';
        return;
      }
      el.innerHTML = '<b>최근 동기화</b> — ' + logs.map(fmtKsSyncLogLine).join(' · ');
    } catch (err) {
      el.textContent = '';
    }
  }

  function usedCarSyncModeLabel(lg) {
    if (!lg) return '수동';
    if (lg.sync_mode === 'auto') return '자동';
    if (lg.sync_mode === 'test') return '테스트';
    return '수동';
  }

  function fmtUsedCarSyncLogLine(lg) {
    if (!lg) return '';
    var d = new Date(lg.started_at || lg.ended_at);
    var md = String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
    var tm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
    var dur = lg.duration_ms ? Math.round(lg.duration_ms / 1000) + '초' : '';
    return usedCarSyncModeLabel(lg) + ' · ' + (lg.source || 'swautopia') + ' · ' + md + ' ' + tm +
      ' · ' + (lg.cars_upserted || 0) + '대 반영 · 비활성 ' + (lg.cars_deactivated || 0) +
      ' · Storage ' + (lg.photos_processed || 0) + '장' + usedCarSyncCarStatSuffix(lg) + (dur ? ' · ' + dur : '');
  }

  function usedCarSyncCarStatSuffix(lg) {
    var diag = (lg && lg.diag) || {};
    if (diag.cars_photo_ok == null && diag.cars_photo_fail == null) return '';
    return ' · 성공 ' + (diag.cars_photo_ok || 0) + '/실패 ' + (diag.cars_photo_fail || 0);
  }

  async function renderUsedCarSyncLogArea() {
    var el = document.getElementById('usedCarSyncLogArea');
    if (!el) return;
    try {
      var logs = await API.listUsedCarSyncLogs(3);
      if (!logs.length) {
        el.innerHTML = '최근 swautopia 동기화 이력이 없습니다.';
        return;
      }
      el.innerHTML = '<b>최근 동기화</b> — ' + logs.map(function (lg) {
        var status = lg.ok ? '성공' : '실패';
        return fmtUsedCarSyncLogLine(lg) + ' · ' + status + (lg.msg && !lg.ok ? ' (' + lg.msg + ')' : '');
      }).join(' · ');
    } catch (err) {
      el.textContent = '';
    }
  }

  async function openUsedCarSyncLogsModal() {
    var body = document.getElementById('modalUsedCarSyncLogsBody');
    body.innerHTML = '<p style="color:var(--ink-400);">불러오는 중…</p>';
    openModal('modalUsedCarSyncLogs');
    try {
      var logs = await API.listUsedCarSyncLogs(30);
      if (!logs.length) {
        body.innerHTML = '<p class="empty-row">동기화 로그가 없습니다.</p>';
        return;
      }
      body.innerHTML = logs.map(function (lg) {
        var status = lg.ok
          ? '<span style="color:#059669;">성공</span>'
          : '<span style="color:#b91c1c;">실패</span>';
        var errDetail = (!lg.ok && lg.msg) ? ' — ' + lg.msg : '';
        return '<div style="padding:10px 0;border-bottom:1px solid var(--line-200);">' +
          fmtUsedCarSyncLogLine(lg) + ' · ' + status + errDetail +
          '</div>';
      }).join('');
    } catch (err) {
      body.innerHTML = '<p style="color:#b91c1c;">' + (err.message || err) + '</p>';
    }
  }

  async function openKsSyncLogsModal() {
    var body = document.getElementById('modalKsSyncLogsBody');
    body.innerHTML = '<p style="color:var(--ink-400);">불러오는 중…</p>';
    openModal('modalKsSyncLogs');
    try {
      var logs = await API.listLeaseSyncLogs(null, 30);
      if (!logs.length) {
        body.innerHTML = '<p class="empty-row">동기화 로그가 없습니다.</p>';
        return;
      }
      body.innerHTML = logs.map(function (lg) {
        var retryBtn = ksSyncLogCanRetry(lg)
          ? ' <button type="button" class="btn btn-outline btn-sm" data-retry-log="' + lg.id + '">나머지 재시도</button>'
          : '';
        var status = lg.ok ? '<span style="color:#059669;">완료</span>' : '<span style="color:#b45309;">부분실패</span>';
        return '<div style="padding:10px 0;border-bottom:1px solid var(--line-200);display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
          '<span style="flex:1;min-width:200px;">' + fmtKsSyncLogLine(lg) + ' · ' + status + retryBtn + '</span>' +
          '</div>';
      }).join('');
      body.querySelectorAll('[data-retry-log]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          retryKsSyncFromLog(parseInt(btn.dataset.retryLog, 10));
        });
      });
    } catch (err) {
      body.innerHTML = '<p style="color:#b91c1c;">' + (err.message || err) + '</p>';
    }
  }

  async function retryKsSyncFromLog(logId) {
    try {
      var log = await API.getLeaseSyncLog(logId);
      if (!log) { alert('로그를 찾을 수 없습니다.'); return; }
      if (!ksSyncLogCanRetry(log)) { alert('재시도할 실패 항목이 없습니다.'); return; }
      closeModal('modalKsSyncLogs');
      await runKsLeaseSync(log.country, { resumeLogId: logId, resume: true });
    } catch (err) { showError(err); }
  }

  async function loadKsSyncBrandOptions(country) {
    var Sync = window.KsLeaseSync;
    var origin = country === 'import' ? 'import' : 'domestic';
    var fromKs = [];
    var ksError = '';
    if (Sync && Sync.createHttp && Sync.fetchBrands) {
      try {
        var http = Sync.createHttp();
        var ksList = await Sync.fetchBrands(http, country);
        fromKs = (ksList || []).map(function (b) {
          return { ksBrandId: parseInt(b.idx, 10), name: b.name || ('브랜드 ' + b.idx) };
        });
      } catch (err) {
        ksError = err.message || String(err);
      }
    }
    if (fromKs.length) return { brands: fromKs, ksError: '' };
    var fromDb = leaseBrands.filter(function (b) {
      return b.origin === origin && b.ksBrandId;
    }).map(function (b) {
      return { ksBrandId: b.ksBrandId, name: b.name };
    });
    return { brands: fromDb, ksError: ksError };
  }

  async function openKsSyncBrandModal(country) {
    pendingKsSyncCountry = country;
    var countryLabel = country === 'import' ? '수입차' : '국산차';
    document.getElementById('modalKsSyncBrandPickTitle').textContent = countryLabel + ' — 동기화할 브랜드 선택';
    var body = document.getElementById('modalKsSyncBrandPickBody');
    body.innerHTML = '<p style="color:var(--ink-400);">브랜드 목록 불러오는 중…</p>';
    openModal('modalKsSyncBrandPick');
    var loaded = await loadKsSyncBrandOptions(country);
    if (!loaded.brands.length) {
      body.innerHTML = '<p class="empty-row">동기화 가능한 브랜드가 없습니다.<br>GitHub Actions 「Sync KS Lease」로 전체 동기화 후 다시 시도하세요.</p>' +
        (loaded.ksError ? '<p style="color:#b45309;margin-top:8px;font-size:12px;">KS 조회 실패: ' + loaded.ksError + '</p>' : '');
      return;
    }
    var hint = loaded.ksError
      ? '<p style="color:#b45309;font-size:12px;margin:0 0 10px;">KS 직접 조회 실패 — DB에 저장된 브랜드 목록을 표시합니다.</p>'
      : '<p style="font-size:12px;color:var(--ink-400);margin:0 0 10px;">동기화할 브랜드를 선택하세요. (선택한 브랜드만 upsert, 비활성 처리는 생략)</p>';
    body.innerHTML = hint +
      '<label style="display:block;margin-bottom:8px;font-size:12px;"><input type="checkbox" id="ksSyncBrandCheckAll" checked> 전체 선택</label>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:6px;">' +
      loaded.brands.map(function (b) {
        return '<label style="font-size:12.5px;display:flex;gap:6px;align-items:center;">' +
          '<input type="checkbox" class="ks-sync-brand-cb" value="' + b.ksBrandId + '" checked> ' +
          b.name + '</label>';
      }).join('') +
      '</div>';
    var checkAll = document.getElementById('ksSyncBrandCheckAll');
    checkAll.addEventListener('change', function () {
      body.querySelectorAll('.ks-sync-brand-cb').forEach(function (cb) { cb.checked = checkAll.checked; });
    });
  }

  async function runKsLeaseSync(country, opts) {
    opts = opts || {};
    if (typeof opts === 'boolean') opts = { resume: opts };
    var resume = !!opts.resume;
    var brandIds = opts.brandIds || [];
    var resumeLogId = opts.resumeLogId || null;
    var partialBrands = brandIds.length > 0;
    var btnDom = document.getElementById('btnSyncKsDomestic');
    var btnImp = document.getElementById('btnSyncKsImport');
    var btn = country === 'import' ? btnImp : btnDom;
    var other = country === 'import' ? btnDom : btnImp;
    var countryLabel = country === 'import' ? '수입차' : '국산차';
    var willResume = resume || !!resumeLogId;
    if (!willResume && !partialBrands) {
      try {
        var lastLog = await API.getLatestLeaseSyncLog(country);
        var rs = lastLog && lastLog.resume_state;
        var pendingN = ((rs && rs.pending_brands) || []).length + ((rs && rs.pending_models) || []).length;
        if (pendingN > 0 && !lastLog.ok) {
          willResume = confirm('이전 ' + countryLabel + ' 동기화에서 실패한 항목 ' + pendingN + '건이 있습니다.\n\n확인 = 실패 항목만 이어서 동기화\n취소 = 전체 새로 동기화');
        }
      } catch (_) { /* ignore */ }
    }
    var scopeNote = partialBrands
      ? '\n\n선택 브랜드 ' + brandIds.length + '개만 동기화합니다.'
      : (willResume ? '\n\n실패한 브랜드·모델만 이어서 upsert 합니다.' : '\n\nKS 소스 전체를 새로 조회합니다.');
    if (!confirm('KS오토플랜 ' + countryLabel + ' 견적 데이터를 동기화하시겠습니까?' + scopeNote + '\n\n모델 수에 따라 수 분 이상 걸릴 수 있습니다.')) return;
    btn.disabled = true;
    other.disabled = true;
    var prev = btn.textContent;
    btn.textContent = '동기화 중…';
    try {
      var result = await API.syncKsLease(country, function (p) {
        if (p.phase === 'brand') btn.textContent = '브랜드 ' + p.index + '/' + p.total;
        else if (p.phase === 'model') btn.textContent = p.name + ' (' + p.index + '/' + p.total + ')';
        else if (p.phase === 'resume') btn.textContent = '재개 (B' + p.brands + '/M' + p.models + ')';
        else if (p.phase === 'deactivate') btn.textContent = '비활성 처리…';
      }, { resume: willResume, brandIds: brandIds, resumeLogId: resumeLogId });
      leaseBrands = await API.listLeaseBrands();
      await renderLeaseBrandList();
      if (selectedLeaseBrand) await renderLeaseModelArea();
      await renderLeaseSyncLogArea();
      renderKsSyncModal(result);
    } catch (err) {
      showError(err);
    } finally {
      btn.disabled = false;
      other.disabled = false;
      btn.textContent = prev;
    }
  }

  function parseVisitorCount(row) {
    if (!row) return 0;
    var n = parseInt(row.uv_human, 10);
    if (!isNaN(n)) return n;
    return parseInt(row.uv, 10) || 0;
  }

  async function loadDashboardVisitors() {
    try {
      var today = kstTodayStr();
      var monthStart = today.slice(0, 7) + '-01';
      var data = await API.fetchAnalytics({ from: monthStart, to: today });
      todayVisitorCount = parseVisitorCount(data.today);
      monthVisitorCount = parseVisitorCount(data.summary);
    } catch (err) {
      console.warn('[Admin] dashboard visitors:', err);
      todayVisitorCount = null;
      monthVisitorCount = null;
    }
  }

  function typeLabel(type) {
    if (type === 'youtube') return '유튜브';
    if (type === 'blog') return '블로그';
    if (type === 'board') return '게시판';
    return type || '';
  }

  function renderReviewTabsTable() {
    var body = document.getElementById('reviewTabTableBody');
    if (!body) return;
    if (!reviewTabsData.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty-row">탭이 없습니다. migration-review-tabs.sql 실행 후 새로고침하세요.</div></td></tr>';
      return;
    }
    body.innerHTML = reviewTabsData.map(function (t, idx) {
      return '<tr>' +
        '<td>' + (idx + 1) + '</td>' +
        '<td class="title-cell">' + (t.title || '') + '</td>' +
        '<td><code>' + (t.slug || '') + '</code></td>' +
        '<td>' + typeLabel(t.type) + '</td>' +
        '<td>' + (t.is_system ? '기본' : '-') + '</td>' +
        '<td>' + (t.is_active === false ? '숨김' : '노출') + '</td>' +
        '<td class="row-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-rt-up="' + t.id + '" ' + (idx === 0 ? 'disabled' : '') + '>↑</button> ' +
          '<button type="button" class="btn btn-outline btn-sm" data-rt-down="' + t.id + '" ' + (idx === reviewTabsData.length - 1 ? 'disabled' : '') + '>↓</button> ' +
          '<button type="button" class="btn btn-outline btn-sm" data-rt-edit="' + t.id + '">수정</button> ' +
          (t.is_system ? '' : '<button type="button" class="btn-danger-text" data-rt-del="' + t.id + '">삭제</button>') +
        '</td></tr>';
    }).join('');
    body.querySelectorAll('[data-rt-up]').forEach(function (btn) {
      btn.addEventListener('click', function () { reorderReviewTab(btn.dataset.rtUp, 'up'); });
    });
    body.querySelectorAll('[data-rt-down]').forEach(function (btn) {
      btn.addEventListener('click', function () { reorderReviewTab(btn.dataset.rtDown, 'down'); });
    });
    body.querySelectorAll('[data-rt-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () { editReviewTab(parseInt(btn.dataset.rtEdit, 10)); });
    });
    body.querySelectorAll('[data-rt-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { deleteReviewTabRow(parseInt(btn.dataset.rtDel, 10)); });
    });
  }

  function fillExtraTabSelect() {
    var sel = document.getElementById('rtExtraTabSelect');
    if (!sel) return;
    // 블로그 타입 추가 탭은 「블로그」 메뉴에서 관리
    var extras = reviewTabsData.filter(function (t) { return !t.is_system && t.type !== 'blog'; });
    var prev = sel.value;
    sel.innerHTML = '<option value="">— 추가 탭 선택 —</option>' +
      extras.map(function (t) {
        return '<option value="' + t.id + '">' + (t.title || '') + ' (' + typeLabel(t.type) + ')</option>';
      }).join('');
    if (prev && extras.some(function (t) { return String(t.id) === String(prev); })) sel.value = prev;
    else sel.value = '';
    updateExtraTabHint();
  }

  function updateExtraTabHint() {
    var sel = document.getElementById('rtExtraTabSelect');
    var hint = document.getElementById('rtExtraHint');
    var addBtn = document.getElementById('btnAddRtExtra');
    var id = sel && sel.value ? parseInt(sel.value, 10) : 0;
    extraTabContext = reviewTabsData.find(function (t) { return t.id === id && !t.is_system && t.type !== 'blog'; }) || null;
    if (addBtn) addBtn.disabled = !extraTabContext;
    if (hint) {
      hint.textContent = extraTabContext
        ? '선택됨: ' + extraTabContext.title + ' — 업로드 방식은 기존 ' + typeLabel(extraTabContext.type) + '과 동일'
        : '블로그 타입 추가 탭은 「블로그」 메뉴에서, 기본 탭은 각 전용 메뉴에서 관리합니다.';
    }
  }

  async function loadReviewTabsPanel() {
    reviewTabsData = await API.listReviewTabs({});
    renderReviewTabsTable();
    fillExtraTabSelect();
    if (extraTabContext) await loadRtExtraContent();
    else renderRtExtraEmpty();
  }

  function renderRtExtraEmpty() {
    var thead = document.getElementById('rtExtraThead');
    var body = document.getElementById('rtExtraTableBody');
    if (thead) thead.innerHTML = '<tr><th>제목</th><th></th></tr>';
    if (body) body.innerHTML = '<tr><td colspan="4"><div class="empty-row">추가 탭을 선택하세요. (블로그 타입은 「블로그」 메뉴 / 기본 탭은 전용 메뉴)</div></td></tr>';
    rtExtraData = [];
  }

  async function loadRtExtraContent() {
    updateExtraTabHint();
    if (!extraTabContext) {
      renderRtExtraEmpty();
      return;
    }
    var type = extraTabContext.type;
    var thead = document.getElementById('rtExtraThead');
    var body = document.getElementById('rtExtraTableBody');
    if (type === 'blog') {
      // 블로그 타입은 「블로그」 메뉴로 이관 — 방어적 안내
      if (thead) thead.innerHTML = '<tr><th>안내</th></tr>';
      body.innerHTML = '<tr><td><div class="empty-row">블로그 타입 탭 콘텐츠는 좌측 「블로그」 메뉴에서 관리하세요.</div></td></tr>';
      rtExtraData = [];
      return;
    } else if (type === 'youtube') {
      rtExtraData = await API.listYoutube({ tabId: extraTabContext.id });
      if (thead) thead.innerHTML = '<tr><th>썸네일</th><th>제목</th><th>URL</th><th></th></tr>';
      if (!rtExtraData.length) {
        body.innerHTML = '<tr><td colspan="4"><div class="empty-row">등록된 영상이 없습니다.</div></td></tr>';
        return;
      }
      body.innerHTML = rtExtraData.map(function (v) {
        return '<tr><td class="thumb-cell"><img src="' + escapeAttr(v.thumb) + '" onerror="this.style.opacity=0.15"></td>' +
          '<td class="title-cell">' + v.title + '</td>' +
          '<td><a href="' + escapeAttr(v.url) + '" target="_blank" rel="noopener">바로가기</a></td>' +
          '<td class="row-actions"><button type="button" class="btn-danger-text" data-rtx-del-yt="' + v.id + '">삭제</button></td></tr>';
      }).join('');
      body.querySelectorAll('[data-rtx-del-yt]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          if (!confirm('삭제할까요?')) return;
          try {
            await API.deleteYoutube(parseInt(btn.dataset.rtxDelYt, 10));
            await loadRtExtraContent();
          } catch (err) { showError(err); }
        });
      });
    } else {
      rtExtraData = await API.listReviews({ tabId: extraTabContext.id });
      if (thead) thead.innerHTML = '<tr><th>제목</th><th>등록일</th><th>조회</th><th></th></tr>';
      if (!rtExtraData.length) {
        body.innerHTML = '<tr><td colspan="4"><div class="empty-row">등록된 후기가 없습니다.</div></td></tr>';
        return;
      }
      body.innerHTML = rtExtraData.map(function (r) {
        return '<tr><td class="title-cell">' + r.title + '</td><td>' + (r.date || '') + '</td><td>' + (r.views || 0) + '</td>' +
          '<td class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-rtx-edit-rev="' + r.id + '">수정</button> ' +
          '<button type="button" class="btn-danger-text" data-rtx-del-rev="' + r.id + '">삭제</button></td></tr>';
      }).join('');
      body.querySelectorAll('[data-rtx-edit-rev]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var r = rtExtraData.find(function (x) { return x.id === parseInt(btn.dataset.rtxEditRev, 10); });
          if (!r) return;
          extraContentMode = true;
          editingId = r.id;
          document.getElementById('modalReviewTitle').textContent = '추가 탭 후기 수정';
          document.getElementById('reviewTitle').value = r.title;
          document.getElementById('reviewBody').value = r.body || '';
          document.getElementById('reviewDate').value = r.date || '';
          openModal('modalReview');
        });
      });
      body.querySelectorAll('[data-rtx-del-rev]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          if (!confirm('삭제할까요?')) return;
          try {
            await API.deleteReview(parseInt(btn.dataset.rtxDelRev, 10));
            await loadRtExtraContent();
          } catch (err) { showError(err); }
        });
      });
    }
  }

  function editReviewTab(id) {
    var t = reviewTabsData.find(function (x) { return x.id === id; });
    if (!t) return;
    editingReviewTabId = id;
    document.getElementById('modalReviewTabTitle').textContent = t.is_system ? '기본 탭 수정' : '탭 수정';
    document.getElementById('rtTitle').value = t.title || '';
    document.getElementById('rtSlug').value = t.slug || '';
    document.getElementById('rtType').value = t.type || 'blog';
    document.getElementById('rtActive').checked = t.is_active !== false;
    document.getElementById('rtSlug').disabled = !!t.is_system;
    document.getElementById('rtType').disabled = !!t.is_system;
    document.getElementById('rtTypeLockHint').style.display = t.is_system ? 'block' : 'none';
    openModal('modalReviewTab');
  }

  async function reorderReviewTab(id, dir) {
    try {
      reviewTabsData = await API.reorderReviewTab(id, dir);
      renderReviewTabsTable();
      fillExtraTabSelect();
    } catch (err) { showError(err); }
  }

  async function deleteReviewTabRow(id) {
    if (!confirm('이 탭을 삭제할까요?')) return;
    try {
      await API.deleteReviewTab(id);
      await loadReviewTabsPanel();
    } catch (err) { showError(err); }
  }

  async function loadAll() {
    var visitorsPromise = loadDashboardVisitors();
    var usedCarAutoSyncPromise = loadDashboardUsedCarAutoSync();
    youtubeData = await API.listYoutube();
    await loadBlogPanel();
    reviewData = await API.listReviews();
    partsData = await API.listParts();
    usedcarsData = await API.listUsedcars();
    leaseTransfersData = await API.listLeaseTransfers();
    leaseBrands = await API.listLeaseBrands();
    renderYoutubeTable();
    renderReviewTable();
    initAiReviewTopicSelect();
    renderPartsTable();
    renderUsedcarsTable();
    renderLeaseTransfersTable();
    await renderLeaseBrandList();
    await renderLeaseSyncLogArea();
    await renderUsedCarSyncLogArea();
    await visitorsPromise;
    await usedCarAutoSyncPromise;
    await refreshUnifiedInquiryBadge();
    await renderAiReviewGenStatus();
    await checkDashboardAiReviewApi();
    renderDashboardAiReviewRecent();
    updateKpis();
  }

  var seoPageData = [];
  var seoSettingsCache = null;

  function escInputVal(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function htmlFileForPath(pagePath) {
    var map = (window.PurpleSeoStaticMeta && window.PurpleSeoStaticMeta.PAGE_TO_HTML) || {};
    return map[pagePath] || '';
  }

  function updateSeoOgPreview() {
    var el = document.getElementById('seoOgPreview');
    var url = (document.getElementById('seoOgImage') || {}).value.trim();
    if (!el) return;
    if (url) {
      el.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
      el.hidden = false;
    } else {
      el.hidden = true;
      el.removeAttribute('src');
    }
  }

  function setActiveSeoTab(tab) {
    document.querySelectorAll('#panel-seo .inquiry-tab[data-seo-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.seoTab === tab);
    });
    document.querySelectorAll('#panel-seo .inquiry-tab-panel').forEach(function (p) { p.classList.remove('active'); });
    var map = { basic: 'seoTabBasic', pages: 'seoTabPages', sitemap: 'seoTabSitemap' };
    var el = document.getElementById(map[tab] || 'seoTabBasic');
    if (el) el.classList.add('active');
  }

  function renderSeoPageCards() {
    var wrap = document.getElementById('seoPageCards');
    if (!wrap) return;
    if (!seoPageData.length) {
      wrap.innerHTML = '<div class="empty-row">seo_page_meta 데이터가 없습니다. migration-seo.sql을 실행하세요.</div>';
      return;
    }
    wrap.innerHTML = seoPageData.map(function (row, idx) {
      var htmlFile = htmlFileForPath(row.page_path);
      return '<div class="seo-page-card" data-seo-idx="' + idx + '">' +
        '<div class="seo-page-card-head"><b>' + escInputVal(row.page_path) + '</b>' +
        (htmlFile ? '<span class="hint">' + htmlFile + '</span>' : '') +
        '<span class="hint" style="margin-left:auto;">priority <input type="number" class="seo-in-priority" value="' + row.sitemap_priority + '" step="0.05" min="0" max="1" style="width:64px;margin-left:4px;"> noindex <input type="checkbox" class="seo-in-noindex"' + (row.noindex ? ' checked' : '') + '></span></div>' +
        '<div class="form-row"><label>&lt;title&gt;</label><input type="text" class="seo-in-title" value="' + escInputVal(row.title) + '"></div>' +
        '<div class="form-row"><label>meta description</label><textarea class="seo-in-desc" rows="2">' + escInputVal(row.description) + '</textarea></div>' +
        '<div class="form-row"><label>meta keywords (쉼표 구분)</label><textarea class="seo-in-keywords" rows="2">' + escInputVal(row.meta_keywords) + '</textarea></div>' +
        '<div class="form-grid-2">' +
          '<div class="form-row"><label>og:title</label><input type="text" class="seo-in-og-title" value="' + escInputVal(row.og_title || row.title) + '"></div>' +
          '<div class="form-row"><label>og:description</label><textarea class="seo-in-og-desc" rows="2">' + escInputVal(row.og_description) + '</textarea></div>' +
        '</div>' +
        '<div class="form-row"><label>twitter:description</label><textarea class="seo-in-twitter-desc" rows="2">' + escInputVal(row.twitter_description) + '</textarea><span class="hint">비우면 og:description 사용</span></div>' +
        '</div>';
    }).join('');
  }

  function collectSeoPageRows() {
    var rows = [];
    document.querySelectorAll('.seo-page-card[data-seo-idx]').forEach(function (card) {
      var idx = parseInt(card.dataset.seoIdx, 10);
      var base = seoPageData[idx];
      if (!base) return;
      var title = card.querySelector('.seo-in-title').value.trim();
      var ogTitle = card.querySelector('.seo-in-og-title').value.trim() || title;
      var ogDesc = card.querySelector('.seo-in-og-desc').value.trim();
      var twitterDesc = card.querySelector('.seo-in-twitter-desc').value.trim();
      rows.push({
        page_path: base.page_path,
        title: title,
        description: card.querySelector('.seo-in-desc').value.trim(),
        meta_keywords: card.querySelector('.seo-in-keywords').value.trim(),
        og_title: ogTitle,
        og_description: ogDesc || card.querySelector('.seo-in-desc').value.trim(),
        twitter_description: twitterDesc || ogDesc || card.querySelector('.seo-in-desc').value.trim(),
        noindex: card.querySelector('.seo-in-noindex').checked,
        sitemap_priority: parseFloat(card.querySelector('.seo-in-priority').value) || 0.5,
        sitemap_changefreq: base.sitemap_changefreq || 'weekly',
        updated_at: new Date().toISOString()
      });
    });
    return rows;
  }

  async function runPublishStaticSeo(statusEl) {
    if (statusEl) {
      statusEl.textContent = 'SNS·정적 HTML 반영 요청 중…';
      statusEl.style.color = 'var(--ink-600)';
    }
    var result = await API.queueStaticSeoPatch();
    if (statusEl) {
      if (result.queued) {
        statusEl.textContent = '요청 완료 — 서버에서 3분 이내 HTML meta·Google/네이버 verification 태그가 갱신됩니다.';
      } else {
        statusEl.textContent = '반영 요청은 건너뛰었지만 DB 변경은 3분 이내 cron으로 HTML에 자동 반영됩니다.';
      }
      statusEl.style.color = 'var(--green-700, #15803d)';
    }
  }

  function seoPatchStatusSuffix(result) {
    if (result && result.queued) {
      return ' SNS·정적 HTML 3분 이내 반영됩니다. (네이버 소유확인은 반영 후 「소유확인」 재시도)';
    }
    return ' DB 저장 완료 — HTML meta·verification은 3분 이내 서버 cron으로 자동 반영됩니다.';
  }

  function renderSeoPageTable() {
    renderSeoPageCards();
  }

  async function loadSeoPanel() {
    try {
      var settings = await API.getSeoSettings();
      seoSettingsCache = settings;
      if (settings) {
        document.getElementById('seoSiteName').value = settings.site_name || '퍼플오토';
        document.getElementById('seoSiteUrl').value = settings.site_url || 'https://purpleauto.co.kr';
        document.getElementById('seoDefaultDesc').value = settings.default_description || '';
        document.getElementById('seoOgImage').value = settings.og_image_url || '';
        document.getElementById('seoGoogleVerify').value = settings.google_verification || '';
        document.getElementById('seoNaverVerify').value = settings.naver_verification || '';
        document.getElementById('seoRobotsExtra').value = settings.robots_extra || '';
        updateSeoOgPreview();
      }
      seoPageData = await API.listSeoPageMeta();
      renderSeoPageCards();
      setActiveSeoTab('basic');
    } catch (err) {
      showError(err);
    }
  }

  async function runGenerateSitemap() {
    var btn = document.getElementById('btnGenerateSitemap');
    var statusEl = document.getElementById('seoSitemapStatus');
    if (!btn || !statusEl) {
      alert('사이트맵 UI를 찾을 수 없습니다. 페이지를 새로고침(Ctrl+F5)해 주세요.');
      return;
    }
    if (btn.disabled) return;
    btn.disabled = true;
    statusEl.textContent = '사이트맵 생성 중…';
    statusEl.style.color = 'var(--ink-600)';
    try {
      var result = await API.generateSitemap();
      statusEl.innerHTML = '완료 — <b>' + result.count + '개</b> URL 생성 · Storage 업로드됨<br>' +
        '라이브 반영: <a href="' + result.liveUrl + '?t=' + Date.now() + '" target="_blank" rel="noopener">' + result.liveUrl + '</a> ' +
        '(서버 동기화는 최대 5분, 또는 GitHub Actions 「Sync Sitemap to Server」 실행)';
      statusEl.style.color = 'var(--green-700, #15803d)';
    } catch (err) {
      statusEl.textContent = err.message || String(err);
      statusEl.style.color = '#c0392b';
      showError(err);
    } finally {
      btn.disabled = false;
    }
  }

  function fmtAnalyticsNum(n) {
    return (parseInt(n, 10) || 0).toLocaleString('ko-KR');
  }

  function kstTodayStr() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  }

  function addDaysKst(dateStr, delta) {
    var parts = String(dateStr).split('-');
    var d = new Date(Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)));
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  function monthOptionsKst(count) {
    var out = [];
    var today = kstTodayStr();
    var y = parseInt(today.slice(0, 4), 10);
    var m = parseInt(today.slice(5, 7), 10);
    for (var i = 0; i < count; i++) {
      var mm = String(m).padStart(2, '0');
      out.push(y + '-' + mm);
      m -= 1;
      if (m < 1) { m = 12; y -= 1; }
    }
    return out;
  }

  function buildAnalyticsRange() {
    if (analyticsMonth) {
      var p = analyticsMonth.split('-');
      var y = parseInt(p[0], 10);
      var m = parseInt(p[1], 10);
      var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return {
        from: analyticsMonth + '-01',
        to: analyticsMonth + '-' + String(lastDay).padStart(2, '0')
      };
    }
    var to = kstTodayStr();
    return { from: addDaysKst(to, -(analyticsDays - 1)), to: to };
  }

  function populateAnalyticsMonthSelect() {
    var sel = document.getElementById('analyticsMonthPick');
    if (!sel || sel.dataset.filled === '1') return;
    monthOptionsKst(14).forEach(function (mo) {
      var opt = document.createElement('option');
      opt.value = mo;
      opt.textContent = mo;
      sel.appendChild(opt);
    });
    sel.dataset.filled = '1';
  }

  function renderAnalyticsSummary(data) {
    var t = data.today || {};
    var s = data.summary || {};
    document.getElementById('anPv').textContent = fmtAnalyticsNum(t.pv);
    document.getElementById('anUv').textContent = fmtAnalyticsNum(t.uv);
    document.getElementById('anPvHuman').textContent = fmtAnalyticsNum(t.pv_human);
    document.getElementById('anUvHuman').textContent = fmtAnalyticsNum(t.uv_human);
    document.getElementById('anPvBot').textContent = fmtAnalyticsNum(t.pv_bot);
    document.getElementById('anUvBot').textContent = fmtAnalyticsNum(t.uv_bot);
    document.getElementById('anDesktop').textContent = fmtAnalyticsNum(t.pv_desktop) + ' / ' + fmtAnalyticsNum(t.uv_desktop);
    document.getElementById('anMobile').textContent = fmtAnalyticsNum(t.pv_mobile) + ' / ' + fmtAnalyticsNum(t.uv_mobile);
    document.getElementById('anTablet').textContent = fmtAnalyticsNum(t.pv_tablet) + ' / ' + fmtAnalyticsNum(t.uv_tablet);
    var periodEl = document.getElementById('anPeriod');
    if (periodEl) {
      periodEl.textContent =
        '페이지뷰 ' + fmtAnalyticsNum(s.pv) +
        ' · 방문자수 ' + fmtAnalyticsNum(s.uv) +
        ' · 일반 페이지뷰 ' + fmtAnalyticsNum(s.pv_human) +
        ' · 일반 방문자수 ' + fmtAnalyticsNum(s.uv_human);
    }
    var todayLabel = document.getElementById('anTodayLabel');
    if (todayLabel) {
      todayLabel.textContent = '오늘 (' + kstTodayStr() + ', KST)';
    }
    var rangeEl = document.getElementById('analyticsRangeLabel');
    if (rangeEl && data.range) {
      rangeEl.textContent = data.range.from + ' ~ ' + data.range.to;
    }
  }

  function renderAnalyticsTable(data) {
    var tbody = document.getElementById('analyticsTableBody');
    var thead = document.getElementById('analyticsTableHead');
    if (!tbody || !thead) return;
    var rows = analyticsTab === 'monthly' ? (data.monthly || []) : (data.daily || []);
    var maxPv = 1;
    rows.forEach(function (r) { if ((r.pv || 0) > maxPv) maxPv = r.pv; });

    if (analyticsTab === 'monthly') {
      thead.innerHTML = '<tr><th>월</th><th>페이지뷰</th><th>방문자수</th><th>일반 페이지뷰</th><th>봇 페이지뷰</th><th>PC</th><th>모바일</th><th>태블릿</th></tr>';
    } else {
      thead.innerHTML = '<tr><th>날짜</th><th>페이지뷰</th><th>방문자수</th><th>일반 페이지뷰</th><th>봇 페이지뷰</th><th>PC</th><th>모바일</th><th>태블릿</th></tr>';
    }

    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink-400);padding:24px;">표시할 데이터가 없습니다.</td></tr>';
      return;
    }

    tbody.innerHTML = rows.map(function (r) {
      var label = analyticsTab === 'monthly'
        ? String(r.stat_month || '').slice(0, 7)
        : String(r.stat_date || '').slice(0, 10);
      var barPct = Math.min(100, Math.round(((r.pv || 0) / maxPv) * 100));
      return '<tr>' +
        '<td><div>' + label + '</div><div class="analytics-bar"><span style="width:' + barPct + '%"></span></div></td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.pv) + '</td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.uv) + '</td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.pv_human) + '</td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.pv_bot) + '</td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.pv_desktop) + '</td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.pv_mobile) + '</td>' +
        '<td class="num-cell">' + fmtAnalyticsNum(r.pv_tablet) + '</td>' +
        '</tr>';
    }).join('');
  }

  async function loadAnalyticsPanel(force) {
    populateAnalyticsMonthSelect();
    var statusEl = document.getElementById('analyticsStatus');
    if (!force && analyticsLoaded) return;
    if (statusEl) statusEl.textContent = '불러오는 중…';
    try {
      var range = buildAnalyticsRange();
      var data = await API.fetchAnalytics(range);
      renderAnalyticsSummary(data);
      renderAnalyticsTable(data);
      analyticsLoaded = true;
      if (statusEl) {
        statusEl.textContent = '마지막 갱신: ' + new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
        statusEl.style.color = 'var(--ink-600)';
      }
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = (err && err.message) ? err.message : String(err);
        statusEl.style.color = '#c0392b';
      }
    }
  }

  function bindAnalyticsEvents() {
    var panel = document.getElementById('panel-analytics');
    if (!panel) return;

    panel.querySelectorAll('.analytics-tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        analyticsTab = btn.dataset.analyticsTab || 'daily';
        panel.querySelectorAll('.analytics-tab-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
          b.classList.toggle('btn-primary', b === btn);
          b.classList.toggle('btn-outline', b !== btn);
        });
        analyticsLoaded = false;
        loadAnalyticsPanel(true);
      });
    });

    panel.querySelectorAll('.analytics-days-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        analyticsDays = parseInt(btn.dataset.analyticsDays, 10) || 30;
        analyticsMonth = '';
        var monthSel = document.getElementById('analyticsMonthPick');
        if (monthSel) monthSel.value = '';
        panel.querySelectorAll('.analytics-days-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        analyticsLoaded = false;
        loadAnalyticsPanel(true);
      });
    });

    var monthSel = document.getElementById('analyticsMonthPick');
    if (monthSel) {
      monthSel.addEventListener('change', function () {
        analyticsMonth = monthSel.value || '';
        if (analyticsMonth) {
          panel.querySelectorAll('.analytics-days-btn').forEach(function (b) { b.classList.remove('active'); });
        }
        analyticsLoaded = false;
        loadAnalyticsPanel(true);
      });
    }

    var refreshBtn = document.getElementById('btnRefreshAnalytics');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        analyticsLoaded = false;
        loadAnalyticsPanel(true);
      });
    }
  }

  function bindSeoPanelEvents() {
    var panel = document.getElementById('panel-seo');
    if (!panel) return;
    var ogInput = document.getElementById('seoOgImage');
    if (ogInput) ogInput.addEventListener('input', updateSeoOgPreview);
    panel.addEventListener('click', function (e) {
      if (e.target.closest('#btnGenerateSitemap')) {
        e.preventDefault();
        runGenerateSitemap();
        return;
      }
      if (e.target.closest('#btnPreviewSitemap')) {
        e.preventDefault();
        window.open('https://purpleauto.co.kr/sitemap.xml?t=' + Date.now(), '_blank');
      }
      if (e.target.closest('#btnPublishStaticSeo')) {
        e.preventDefault();
        runPublishStaticSeo(document.getElementById('seoBasicStatus')).catch(showError);
      }
      if (e.target.closest('#btnPublishStaticSeoPages')) {
        e.preventDefault();
        runPublishStaticSeo(document.getElementById('seoPagesStatus')).catch(showError);
      }
    });
  }

  function bindOptionalClick(id, handler) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', handler);
  }

  var swautopiaSyncCancelled = false;

  async function runSwautopiaSync(syncOpts, btn, btnLabel) {
    var btnStop = document.getElementById('btnStopSwautopia');
    var btnTest = document.getElementById('btnTestSyncSwautopia');
    swautopiaSyncCancelled = false;
    btn.disabled = true;
    if (btnTest && btnTest !== btn) btnTest.disabled = true;
    document.getElementById('btnSyncSwautopia').disabled = true;
    btnStop.hidden = false;
    var prev = btn.textContent;
    btn.textContent = btnLabel || '동기화 중…';
    try {
      var result = await API.syncSwautopiaUsedCars(function (p) {
        if (p.phase === 'fetch') {
          btn.textContent = '매물 ' + p.count + '대 불러옴…';
        } else if (p.phase === 'image') {
          btn.textContent = '사진 처리 ' + p.carIndex + '/' + p.carTotal;
          if (p.photoIndex) btn.textContent += ' (' + p.photoIndex + '/' + p.photoTotal + ')';
        } else if (p.phase === 'save') {
          btn.textContent = 'DB 저장 중…';
        }
      }, Object.assign({ shouldCancel: function () { return swautopiaSyncCancelled; } }, syncOpts || {}));
      usedcarsData = await API.listUsedcars();
      renderUsedcarsTable();
      await renderUsedCarSyncLogArea();
      await loadDashboardUsedCarAutoSync();
      updateKpis();
      var lines = [
        result.msg || '완료',
        (result.count || 0) + '대 반영 · Storage 업로드 ' + (result.photosUploaded || 0) + '장',
        '실패 ' + (result.photosFailed || 0) + '장 · 건너뜀 ' + (result.photosSkipped || 0) + '장'
      ];
      if (result.sampleListingId) {
        lines.push('listing_id: ' + result.sampleListingId);
      }
      if (result.sampleThumbUrl) {
        lines.push('thumb: ' + result.sampleThumbUrl);
      }
      if (result.lastError) {
        lines.push('오류: ' + result.lastError);
      }
      alert(lines.join('\n'));
    } catch (err) {
      if (String(err.message || err).indexOf('사용자 중지') >= 0) {
        alert('동기화를 중지했습니다. (DB 저장 전까지 반영되지 않습니다)');
      } else {
        showError(err);
      }
    } finally {
      btn.disabled = false;
      document.getElementById('btnSyncSwautopia').disabled = false;
      if (btnTest) btnTest.disabled = false;
      btnStop.hidden = true;
      btnStop.disabled = false;
      btnStop.textContent = '중지';
      btn.textContent = prev;
      swautopiaSyncCancelled = false;
      await renderUsedCarSyncLogArea();
      await loadDashboardUsedCarAutoSync();
      updateKpis();
    }
  }

  function closeAdminSidebar() {
    var sidebar = document.getElementById('adminSidebar');
    var backdrop = document.getElementById('adminSidebarBackdrop');
    var menuBtn = document.getElementById('btnAdminMenu');
    if (sidebar) sidebar.classList.remove('open');
    if (backdrop) {
      backdrop.classList.remove('show');
      backdrop.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('admin-nav-open');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
  }

  function openAdminSidebar() {
    var sidebar = document.getElementById('adminSidebar');
    var backdrop = document.getElementById('adminSidebarBackdrop');
    var menuBtn = document.getElementById('btnAdminMenu');
    if (sidebar) sidebar.classList.add('open');
    if (backdrop) {
      backdrop.classList.add('show');
      backdrop.setAttribute('aria-hidden', 'false');
    }
    document.body.classList.add('admin-nav-open');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
  }

  function toggleAdminSidebar() {
    var sidebar = document.getElementById('adminSidebar');
    if (sidebar && sidebar.classList.contains('open')) closeAdminSidebar();
    else openAdminSidebar();
  }

  function bindEvents() {
    bindSeoPanelEvents();
    bindAnalyticsEvents();

    var menuBtn = document.getElementById('btnAdminMenu');
    var backdrop = document.getElementById('adminSidebarBackdrop');
    if (menuBtn) menuBtn.addEventListener('click', toggleAdminSidebar);
    if (backdrop) backdrop.addEventListener('click', closeAdminSidebar);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeAdminSidebar();
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 860) closeAdminSidebar();
    });

    function escIpAdmin(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function ipBlockModeLabel(mode) {
      return mode === 'site' ? '문의·접속 차단' : '문의만 차단';
    }

    function groupInquiryIps(rows) {
      var map = {};
      (rows || []).forEach(function (row) {
        var ip = String(row.client_ip || '').trim();
        if (!ip) return;
        if (!map[ip]) {
          map[ip] = { ip: ip, count: 0, lastAt: '', name: '', phone: '', kind: '', kinds: {} };
        }
        var item = map[ip];
        item.count += 1;
        item.kinds[row.kind] = (item.kinds[row.kind] || 0) + 1;
        if (!item.lastAt || String(row.created_at) > String(item.lastAt)) {
          item.lastAt = row.created_at;
          item.name = row.name;
          item.phone = row.phone;
          item.kind = row.kind;
        }
      });
      return Object.keys(map).map(function (ip) { return map[ip]; }).sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        return String(b.lastAt).localeCompare(String(a.lastAt));
      });
    }

    function ipActionButtons(ip) {
      return '<button type="button" class="btn btn-outline" data-ip-action="inquiry" data-ip="' + escIpAdmin(ip) + '">해당IP문의만차단</button>' +
        '<button type="button" class="btn btn-outline" data-ip-action="site" data-ip="' + escIpAdmin(ip) + '" style="color:#b91c1c;border-color:#fecaca;">아이피/문의/접속 차단</button>';
    }

    async function loadIpAdminPanel() {
      var statusEl = document.getElementById('ipAdminStatus');
      var recentBody = document.getElementById('ipAdminRecentBody');
      var blockedBody = document.getElementById('ipAdminBlockedBody');
      if (!recentBody || !blockedBody) return;
      if (statusEl) { statusEl.style.color = 'var(--ink-500)'; statusEl.textContent = '불러오는 중…'; }
      try {
        var samples = await API.listInquiryIpSamples();
        var blocked = await API.listBlockedIps();
        var grouped = groupInquiryIps(samples);
        var blockedMap = {};
        blocked.forEach(function (row) { blockedMap[row.ip_address] = row.block_mode; });

        if (!grouped.length) {
          recentBody.innerHTML = '<tr><td colspan="6">IP가 기록된 문의가 아직 없습니다. SQL 적용 이후 접수부터 표시됩니다.</td></tr>';
        } else {
          recentBody.innerHTML = grouped.map(function (item) {
            var kinds = Object.keys(item.kinds).map(function (k) { return k + ' ' + item.kinds[k]; }).join(', ');
            var state = blockedMap[item.ip] ? ipBlockModeLabel(blockedMap[item.ip]) : '허용';
            return '<tr><td>' + escIpAdmin(item.ip) + '</td><td>' + item.count + '</td><td>' + escIpAdmin(kinds) + '</td><td>' +
              escIpAdmin(item.name) + '<br><span style="color:var(--ink-400);">' + escIpAdmin(item.phone) + '</span></td><td>' +
              escIpAdmin(fmtAdminDateTime(item.lastAt)) + '<br><span style="color:var(--ink-400);">' + escIpAdmin(state) + '</span></td><td style="white-space:nowrap;">' +
              ipActionButtons(item.ip) + '</td></tr>';
          }).join('');
        }

        if (!blocked.length) {
          blockedBody.innerHTML = '<tr><td colspan="4">차단 중인 IP가 없습니다.</td></tr>';
        } else {
          blockedBody.innerHTML = blocked.map(function (row) {
            return '<tr><td>' + escIpAdmin(row.ip_address) + '</td><td>' + escIpAdmin(ipBlockModeLabel(row.block_mode)) + '</td><td>' +
              escIpAdmin(fmtAdminDateTime(row.updated_at || row.created_at)) + '</td><td>' +
              '<button type="button" class="btn btn-outline" data-ip-action="unblock" data-ip="' + escIpAdmin(row.ip_address) + '">해제</button></td></tr>';
          }).join('');
        }
        if (statusEl) statusEl.textContent = '문의 IP ' + grouped.length + '개 · 차단 ' + blocked.length + '개';
      } catch (err) {
        if (statusEl) {
          statusEl.style.color = '#b91c1c';
          statusEl.textContent = err.message || String(err);
        }
        recentBody.innerHTML = '<tr><td colspan="6">목록을 불러오지 못했습니다.</td></tr>';
      }
    }

    async function runIpAdminAction(action, ip) {
      var normalized = String(ip || '').trim();
      if (action === 'unblock') {
        if (!confirm(normalized + ' 차단을 해제할까요?')) return;
        await API.deleteBlockedIp(normalized);
        return;
      }
      var ask = action === 'site'
        ? normalized + '\n문의 저장과 사이트 접속을 차단할까요?'
        : normalized + '\n이 IP의 새 문의만 차단할까요?';
      if (!confirm(ask)) return;
      await API.saveBlockedIp(normalized, action === 'site' ? 'site' : 'inquiry');
    }

    function bindIpAdminPanel() {
      var panel = document.getElementById('panel-ipadmin');
      if (!panel || panel.dataset.bound) return;
      panel.dataset.bound = '1';
      panel.addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-ip-action]');
        if (!btn || btn.disabled) return;
        var action = btn.getAttribute('data-ip-action');
        var ip = btn.getAttribute('data-ip') || '';
        if (!ip) {
          var input = document.getElementById('ipAdminManual');
          ip = input ? input.value : '';
        }
        btn.disabled = true;
        try {
          await runIpAdminAction(action, ip);
          var inputEl = document.getElementById('ipAdminManual');
          if (inputEl && !btn.getAttribute('data-ip')) inputEl.value = '';
          await loadIpAdminPanel();
        } catch (err) {
          showError(err);
        } finally {
          btn.disabled = false;
        }
      });
    }

    bindIpAdminPanel();

    document.querySelectorAll('.admin-nav-item').forEach(function (item) {
      item.addEventListener('click', async function () {
        document.querySelectorAll('.admin-nav-item').forEach(function (i) { i.classList.remove('active'); });
        item.classList.add('active');
        document.querySelectorAll('.panel').forEach(function (p) { p.classList.remove('active'); });
        document.getElementById('panel-' + item.dataset.panel).classList.add('active');
        var labelEl = item.querySelector('.nav-label');
        document.getElementById('topbarTitle').textContent = labelEl ? labelEl.textContent.trim() : item.textContent.trim();
        closeAdminSidebar();
        if (item.dataset.panel === 'inquiries') {
          await openInquiriesPanel();
        }
        if (item.dataset.panel === 'ipadmin') {
          await loadIpAdminPanel();
        }
        if (item.dataset.panel === 'seo') {
          await loadSeoPanel();
        }
        if (item.dataset.panel === 'footer') {
          await loadFooterPanel();
        }
        if (item.dataset.panel === 'paid-transfer') {
          await loadPaidTransferPanel();
        }
        if (item.dataset.panel === 'analytics') {
          await loadAnalyticsPanel();
        }
        if (item.dataset.panel === 'timesale') {
          await loadTimeSaleSettingsForm();
        }
        if (item.dataset.panel === 'usedcars') {
          await loadUsedCarVisibilityForm();
        }
        if (item.dataset.panel === 'hero' && window.PurpleAdminHero) {
          await window.PurpleAdminHero.load();
        }
        if (item.dataset.panel === 'partners' && window.PurpleAdminPartners) {
          await window.PurpleAdminPartners.load();
        }
        if (item.dataset.panel === 'customer-review') {
          await loadAiReviewGenPanel();
        }
        if (item.dataset.panel === 'review-tabs') {
          await loadReviewTabsPanel();
        }
        if (item.dataset.panel === 'blog') {
          await loadBlogPanel();
        }
      });
    });

    document.querySelectorAll('.inquiry-tab[data-inquiry-tab]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        await switchInquiryTab(btn.dataset.inquiryTab);
      });
    });

    document.querySelectorAll('.inquiry-tab[data-seo-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setActiveSeoTab(btn.dataset.seoTab);
      });
    });

    bindOptionalClick('btnSaveSeoSettings', async function () {
      try {
        await API.saveSeoSettings({
          site_name: document.getElementById('seoSiteName').value.trim(),
          site_url: document.getElementById('seoSiteUrl').value.trim(),
          default_description: document.getElementById('seoDefaultDesc').value.trim(),
          og_image_url: document.getElementById('seoOgImage').value.trim(),
          google_verification: document.getElementById('seoGoogleVerify').value.trim(),
          naver_verification: document.getElementById('seoNaverVerify').value.trim(),
          robots_extra: document.getElementById('seoRobotsExtra').value.trim()
        });
        var patchResult = await API.queueStaticSeoPatch();
        var st = document.getElementById('seoBasicStatus');
        if (st) {
          st.textContent = '기본 설정 저장 완료 —' + seoPatchStatusSuffix(patchResult);
          st.style.color = 'var(--green-700, #15803d)';
        }
        alert('SEO 기본 설정이 저장되었습니다.');
      } catch (err) { showError(err); }
    });

    bindOptionalClick('btnSaveSeoPages', async function () {
      try {
        var rows = collectSeoPageRows();
        await API.saveSeoPageMetaRows(rows);
        seoPageData = await API.listSeoPageMeta();
        renderSeoPageCards();
        var patchResult = await API.queueStaticSeoPatch();
        var st = document.getElementById('seoPagesStatus');
        if (st) {
          st.textContent = '페이지 메타 저장 완료 —' + seoPatchStatusSuffix(patchResult);
          st.style.color = 'var(--green-700, #15803d)';
        }
        alert('페이지 메타가 저장되었습니다.');
      } catch (err) { showError(err); }
    });

    document.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () { closeModal(btn.dataset.close); });
    });

    document.getElementById('btnLogout').addEventListener('click', function () {
      window.PurpleAdminAuth.signOut();
    });

    document.getElementById('btnDeleteInquiries').addEventListener('click', async function () {
      var ids = [];
      document.querySelectorAll('.inquiry-check:checked').forEach(function (el) {
        ids.push(parseInt(el.value, 10));
      });
      if (!ids.length) {
        alert('삭제할 항목을 선택해 주세요.');
        return;
      }
      if (!confirm('선택한 ' + ids.length + '건을 삭제하시겠습니까?')) return;
      try {
        await API.deleteInquiries(ids);
        inquiryData = await API.listInquiries();
        inquiryTotal = inquiryData.length;
        renderInquiriesTable();
        await refreshUnifiedInquiryBadge();
      } catch (err) { showError(err); }
    });

    document.getElementById('inquiryCheckAll').addEventListener('change', function () {
      var checked = document.getElementById('inquiryCheckAll').checked;
      document.querySelectorAll('.inquiry-check').forEach(function (el) { el.checked = checked; });
    });

    document.getElementById('btnDeleteLeaseQuotes').addEventListener('click', async function () {
      var ids = [];
      document.querySelectorAll('.lease-quote-check:checked').forEach(function (el) {
        ids.push(parseInt(el.value, 10));
      });
      if (!ids.length) {
        alert('삭제할 항목을 선택해 주세요.');
        return;
      }
      if (!confirm('선택한 ' + ids.length + '건을 삭제하시겠습니까?')) return;
      try {
        await API.deleteLeaseQuotes(ids);
        leaseQuoteData = await API.listLeaseQuotes();
        renderLeaseQuotesTable();
        await refreshUnifiedInquiryBadge();
      } catch (err) { showError(err); }
    });

    document.getElementById('leaseQuoteCheckAll').addEventListener('change', function () {
      var checked = document.getElementById('leaseQuoteCheckAll').checked;
      document.querySelectorAll('.lease-quote-check').forEach(function (el) { el.checked = checked; });
    });

    document.getElementById('btnDeleteUsedCarInquiries').addEventListener('click', async function () {
      var ids = [];
      document.querySelectorAll('.used-car-inquiry-check:checked').forEach(function (el) {
        ids.push(parseInt(el.value, 10));
      });
      if (!ids.length) {
        alert('삭제할 항목을 선택해 주세요.');
        return;
      }
      if (!confirm('선택한 ' + ids.length + '건을 삭제하시겠습니까?')) return;
      try {
        await API.deleteUsedCarInquiries(ids);
        usedCarInquiryData = await API.listUsedCarInquiries();
        renderUsedCarInquiriesTable();
        await refreshUnifiedInquiryBadge();
      } catch (err) { showError(err); }
    });

    document.getElementById('usedCarInquiryCheckAll').addEventListener('change', function () {
      var checked = document.getElementById('usedCarInquiryCheckAll').checked;
      document.querySelectorAll('.used-car-inquiry-check').forEach(function (el) { el.checked = checked; });
    });

    document.getElementById('btnDeleteLeaseCalcInquiries').addEventListener('click', async function () {
      var ids = [];
      document.querySelectorAll('.lease-calc-inquiry-check:checked').forEach(function (el) {
        ids.push(parseInt(el.value, 10));
      });
      if (!ids.length) {
        alert('삭제할 항목을 선택해 주세요.');
        return;
      }
      if (!confirm('선택한 ' + ids.length + '건을 삭제하시겠습니까?')) return;
      try {
        await API.deleteLeaseCalculatorInquiries(ids);
        leaseCalcInquiryData = await API.listLeaseCalculatorInquiries();
        renderLeaseCalcInquiriesTable();
        await refreshUnifiedInquiryBadge();
      } catch (err) { showError(err); }
    });

    document.getElementById('leaseCalcInquiryCheckAll').addEventListener('change', function () {
      var checked = document.getElementById('leaseCalcInquiryCheckAll').checked;
      document.querySelectorAll('.lease-calc-inquiry-check').forEach(function (el) { el.checked = checked; });
    });

    document.getElementById('btnSyncYoutube').addEventListener('click', async function () {
      var btn = document.getElementById('btnSyncYoutube');
      if (!confirm('@purplelease 채널의 영상을 동기화하시겠습니까?\n기존 메인/추천 설정은 유지됩니다.')) return;
      btn.disabled = true;
      btn.textContent = '동기화 중…';
      try {
        var result = await API.syncYoutubeChannel();
        youtubeData = await API.listYoutube();
        renderYoutubeTable();
        alert('동기화 완료: ' + (result.count || 0) + '개 영상');
      } catch (err) {
        showError(err);
      } finally {
        btn.disabled = false;
        btn.textContent = '채널 동기화 (@purplelease)';
      }
    });

    document.getElementById('btnAddYoutube').addEventListener('click', function () {
      editingId = null;
      extraContentMode = false;
      document.getElementById('modalYoutubeTitle').textContent = '영상 등록';
      ['ytTitle', 'ytUrl', 'ytThumb', 'ytDuration', 'ytDate'].forEach(function (id) { document.getElementById(id).value = ''; });
      openModal('modalYoutube');
    });
    document.getElementById('btnSaveYoutube').addEventListener('click', async function () {
      try {
        var payload = {
          title: document.getElementById('ytTitle').value.trim(),
          url: document.getElementById('ytUrl').value.trim(),
          thumb: document.getElementById('ytThumb').value.trim(),
          duration: document.getElementById('ytDuration').value.trim(),
          date: document.getElementById('ytDate').value.trim()
        };
        if (extraContentMode && extraTabContext) payload.tabId = extraTabContext.id;
        await API.saveYoutube(payload, editingId);
        closeModal('modalYoutube');
        if (extraContentMode) {
          extraContentMode = false;
          await loadRtExtraContent();
        } else {
          youtubeData = await API.listYoutube();
          renderYoutubeTable();
        }
      } catch (err) { showError(err); }
    });
    document.getElementById('btnUploadYtThumb').addEventListener('click', function () {
      bindUpload('ytThumbFile', 'ytThumb', 'youtube');
    });

    document.getElementById('btnAddBlog').addEventListener('click', function () {
      editingId = null;
      extraContentMode = false;
      var tab = blogTabsForSelect.find(function (t) { return t.id === selectedBlogTabId; });
      var label = tab ? tab.title : '블로그';
      document.getElementById('modalBlogTitle').textContent = label + ' — 글 등록';
      ['blogTitle', 'blogUrl', 'blogThumb', 'blogDate', 'blogViewCount'].forEach(function (id) { document.getElementById(id).value = ''; });
      document.getElementById('blogViewCount').value = '0';
      openModal('modalBlog');
    });
    document.getElementById('btnSaveBlog').addEventListener('click', async function () {
      try {
        var payload = {
          title: document.getElementById('blogTitle').value.trim(),
          url: document.getElementById('blogUrl').value.trim(),
          thumb: document.getElementById('blogThumb').value.trim(),
          date: document.getElementById('blogDate').value.trim(),
          viewCount: document.getElementById('blogViewCount').value.trim(),
          tabId: selectedBlogTabId
        };
        if (extraContentMode && extraTabContext) payload.tabId = extraTabContext.id;
        else if (editingId) {
          var existing = blogData.find(function (x) { return x.id === editingId; });
          if (existing && existing.tabId != null) payload.tabId = existing.tabId;
        }
        await API.saveBlog(payload, editingId);
        closeModal('modalBlog');
        if (extraContentMode) {
          extraContentMode = false;
          await loadRtExtraContent();
        } else {
          await loadBlogListForSelectedTab();
          await loadBlogHomePreview();
        }
      } catch (err) { showError(err); }
    });
    var blogTabSel = document.getElementById('blogTabSelect');
    if (blogTabSel) {
      blogTabSel.addEventListener('change', async function () {
        selectedBlogTabId = parseInt(blogTabSel.value, 10) || selectedBlogTabId;
        try {
          await loadBlogListForSelectedTab();
        } catch (err) { showError(err); }
      });
    }
    document.getElementById('btnUploadBlogThumb').addEventListener('click', function () {
      bindUpload('blogThumbFile', 'blogThumb', 'blog');
    });

    document.getElementById('btnAddReview').addEventListener('click', function () {
      editingId = null;
      extraContentMode = false;
      document.getElementById('modalReviewTitle').textContent = '후기 작성';
      ['reviewTitle', 'reviewBody', 'reviewDate'].forEach(function (id) { document.getElementById(id).value = ''; });
      openModal('modalReview');
    });
    document.getElementById('btnSaveReview').addEventListener('click', async function () {
      try {
        var payload = {
          title: document.getElementById('reviewTitle').value.trim(),
          body: document.getElementById('reviewBody').value.trim(),
          date: document.getElementById('reviewDate').value.trim()
        };
        if (extraContentMode && extraTabContext) payload.tabId = extraTabContext.id;
        await API.saveReview(payload, editingId);
        closeModal('modalReview');
        if (extraContentMode) {
          extraContentMode = false;
          await loadRtExtraContent();
        } else {
          reviewData = await API.listReviews();
          renderReviewTable();
        }
      } catch (err) { showError(err); }
    });

    var btnGenerateAiReviewNow = document.getElementById('btnGenerateAiReviewNow');
    if (btnGenerateAiReviewNow) btnGenerateAiReviewNow.addEventListener('click', generateAiReviewNow);
    var btnDashboardAiReviewTest = document.getElementById('btnDashboardAiReviewTest');
    if (btnDashboardAiReviewTest) {
      btnDashboardAiReviewTest.addEventListener('click', function () {
        dashboardAiReviewTest().catch(function () { /* 오류는 runAiReviewGeneration에서 표시 */ });
      });
    }
    var btnGoCustomerReviewPanel = document.getElementById('btnGoCustomerReviewPanel');
    if (btnGoCustomerReviewPanel) btnGoCustomerReviewPanel.addEventListener('click', function () {
      var nav = document.querySelector('.admin-nav-item[data-panel="customer-review"]');
      if (nav) nav.click();
    });
    var btnRefreshReviewGenLogs = document.getElementById('btnRefreshReviewGenLogs');
    if (btnRefreshReviewGenLogs) btnRefreshReviewGenLogs.addEventListener('click', function () {
      renderAiReviewGenStatus();
      renderAiReviewGenLogs();
    });

    document.getElementById('partPriceMode').addEventListener('change', updatePartPriceField);
    document.getElementById('btnAddPart').addEventListener('click', function () {
      editingId = null;
      pendingPartListingId = null;
      document.getElementById('modalPartTitle').textContent = '부품 등록';
      ['partName', 'partCategory', 'partCompatible', 'partMaker', 'partPrice', 'partPhotos', 'partTags', 'partDesc'].forEach(function (id) { document.getElementById(id).value = ''; });
      document.getElementById('partBrand').value = 'tesla';
      document.getElementById('partStock').value = '재고있음';
      document.getElementById('partPhotosFiles').value = '';
      document.getElementById('partPriceMode').value = 'amount';
      updatePartPriceField();
      openModal('modalPart');
    });
    document.getElementById('btnSavePart').addEventListener('click', async function () {
      try {
        var photoFiles = document.getElementById('partPhotosFiles').files;
        var listingId = editingId || pendingPartListingId || null;
        var priceInput = document.getElementById('partPrice').value;
        await API.savePart({
          name: document.getElementById('partName').value.trim(),
          brand: document.getElementById('partBrand').value,
          category: document.getElementById('partCategory').value.trim(),
          compatible: document.getElementById('partCompatible').value.trim(),
          maker: document.getElementById('partMaker').value.trim(),
          price: priceInput === '' ? NaN : Number(priceInput),
          priceInquiry: document.getElementById('partPriceMode').value === 'inquiry',
          stock: document.getElementById('partStock').value,
          photos: parsePartPhotoLines(document.getElementById('partPhotos').value),
          tags: document.getElementById('partTags').value.trim(),
          description: document.getElementById('partDesc').value.trim(),
          photoFiles: photoFiles && photoFiles.length ? Array.prototype.slice.call(photoFiles) : [],
          listingId: listingId
        }, editingId);
        pendingPartListingId = null;
        closeModal('modalPart');
        partsData = await API.listParts();
        renderPartsTable();
      } catch (err) { showError(err); }
    });
    document.getElementById('btnUploadPartPhotos').addEventListener('click', async function () {
      var fileInput = document.getElementById('partPhotosFiles');
      if (!fileInput.files || !fileInput.files.length) {
        alert('업로드할 사진을 선택해 주세요.');
        return;
      }
      try {
        var listingId = editingId || pendingPartListingId || await API.getNextPartListingId();
        pendingPartListingId = listingId;
        var existing = parsePartPhotoLines(document.getElementById('partPhotos').value);
        var urls = await API.uploadPartPhotoFiles(listingId, Array.prototype.slice.call(fileInput.files), existing.length);
        appendPartPhotoUrls(urls);
        fileInput.value = '';
        alert('사진 ' + urls.length + '장이 업로드되었습니다.');
      } catch (err) { showError(err); }
    });

    document.getElementById('btnTestSyncSwautopia').addEventListener('click', async function () {
      var btn = document.getElementById('btnTestSyncSwautopia');
      var idStr = prompt('테스트할 swautopia listing_id (비우면 API 첫 번째 매물 1대)', '');
      var listingId = idStr && String(idStr).trim() ? parseInt(String(idStr).trim(), 10) : null;
      if (idStr && String(idStr).trim() && !listingId) {
        alert('listing_id는 숫자여야 합니다.');
        return;
      }
      if (!confirm('swautopia 매물 1대만 테스트합니다.\n\n사진을 Supabase Storage에 업로드하고 DB URL을 확인합니다.\n(전체 비활성 처리는 하지 않습니다)')) return;
      await runSwautopiaSync({
        testMode: true,
        listingId: listingId,
        skipDeactivate: true,
        forcePhotos: true
      }, btn, '1대 테스트 중…');
    });

    document.getElementById('btnSyncSwautopia').addEventListener('click', async function () {
      var btn = document.getElementById('btnSyncSwautopia');
      if (!confirm('swautopia.co.kr 매물을 동기화하시겠습니까?\n\n사진은 4:3(목록 800×600, 상세 1280×960)으로 리사이즈 후 Supabase Storage에 저장됩니다.\n매물·사진 수에 따라 5~15분 정도 걸릴 수 있습니다.\n판매완료·삭제된 매물은 목록에서 제외됩니다.')) return;
      await runSwautopiaSync({}, btn, '동기화 중…');
    });

    document.getElementById('btnStopSwautopia').addEventListener('click', function () {
      if (!confirm('진행 중인 수동파싱을 중지하시겠습니까?')) return;
      swautopiaSyncCancelled = true;
      document.getElementById('btnStopSwautopia').disabled = true;
      document.getElementById('btnStopSwautopia').textContent = '중지 중…';
    });

    document.getElementById('btnAddUsedcar').addEventListener('click', function () {
      editingId = null;
      pendingUcListingId = null;
      document.getElementById('modalUsedcarTitle').textContent = '매물 등록';
      ['ucName', 'ucYear', 'ucMileage', 'ucPrice', 'ucBrand', 'ucSegment', 'ucFuel'].forEach(function (id) { document.getElementById(id).value = ''; });
      setPhotoUrls('ucPhotos', []);
      var ucFiles = document.getElementById('ucPhotosFiles');
      if (ucFiles) ucFiles.value = '';
      document.getElementById('ucStatus').value = '판매중';
      document.getElementById('ucOrigin').value = 'domestic';
      openModal('modalUsedcar');
    });
    document.getElementById('btnSaveUsedcar').addEventListener('click', async function () {
      try {
        var photos = parsePartPhotoLines(document.getElementById('ucPhotos').value);
        var photoFiles = document.getElementById('ucPhotosFiles').files;
        var listingId = editingId || pendingUcListingId || null;
        await API.saveUsedcar({
          name: document.getElementById('ucName').value.trim(),
          year: parseInt(document.getElementById('ucYear').value, 10),
          mileage: parseInt(document.getElementById('ucMileage').value, 10) || 0,
          price: parseInt(document.getElementById('ucPrice').value, 10),
          status: document.getElementById('ucStatus').value,
          photos: photos,
          photoFiles: photoFiles && photoFiles.length ? Array.prototype.slice.call(photoFiles) : [],
          listingId: listingId,
          origin: document.getElementById('ucOrigin').value,
          brand: document.getElementById('ucBrand').value.trim(),
          segment: document.getElementById('ucSegment').value.trim(),
          fuel: document.getElementById('ucFuel').value.trim()
        }, editingId);
        pendingUcListingId = null;
        closeModal('modalUsedcar');
        usedcarsData = await API.listUsedcars();
        renderUsedcarsTable();
      } catch (err) { showError(err); }
    });
    document.getElementById('btnUploadUcPhotos') && document.getElementById('btnUploadUcPhotos').addEventListener('click', async function () {
      var fileInput = document.getElementById('ucPhotosFiles');
      if (!fileInput.files || !fileInput.files.length) {
        alert('업로드할 사진을 선택해 주세요.');
        return;
      }
      try {
        var existing = parsePartPhotoLines(document.getElementById('ucPhotos').value);
        if (existing.length >= 20) {
          alert('사진은 최대 20장까지 등록할 수 있습니다.');
          return;
        }
        var listingId = editingId || pendingUcListingId || await API.getNextUsedCarListingId();
        pendingUcListingId = listingId;
        var urls = await API.uploadUsedCarPhotoFiles(listingId, Array.prototype.slice.call(fileInput.files), existing.length);
        appendPhotoUrls('ucPhotos', urls);
        fileInput.value = '';
        alert('사진 ' + urls.length + '장이 업로드되었습니다. 첫 번째 사진이 썸네일입니다.');
      } catch (err) { showError(err); }
    });
    document.getElementById('btnDeleteUcPhotos') && document.getElementById('btnDeleteUcPhotos').addEventListener('click', function () {
      deleteSelectedCarPhotos('uc');
    });

    document.getElementById('btnAddLeaseTransfer').addEventListener('click', function () {
      editingLtId = null;
      pendingLtListingId = null;
      document.getElementById('modalLeaseTransferTitle').textContent = '일반승계 매물 등록';
      ['ltName', 'ltYear', 'ltMileage', 'ltPrice', 'ltBrand', 'ltSegment', 'ltFuel'].forEach(function (id) { document.getElementById(id).value = ''; });
      setPhotoUrls('ltPhotos', []);
      var ltFiles = document.getElementById('ltPhotosFiles');
      if (ltFiles) ltFiles.value = '';
      updateLtThumbPreview('');
      clearLtDetailFields();
      setLtContractType('lease');
      document.getElementById('ltStatus').value = '판매중';
      document.getElementById('ltOrigin').value = 'domestic';
      openModal('modalLeaseTransfer');
    });
    document.getElementById('btnSaveLeaseTransfer').addEventListener('click', async function () {
      try {
        var photos = parsePartPhotoLines(document.getElementById('ltPhotos').value);
        var photoFiles = document.getElementById('ltPhotosFiles').files;
        var listingId = editingLtId || pendingLtListingId || null;
        var detailFields = readLtDetailFields();
        await API.saveLeaseTransfer({
          name: document.getElementById('ltName').value.trim(),
          year: parseInt(document.getElementById('ltYear').value, 10),
          mileage: parseInt(document.getElementById('ltMileage').value, 10) || 0,
          price: parseInt(document.getElementById('ltPrice').value, 10),
          status: document.getElementById('ltStatus').value,
          photos: photos,
          photoFiles: photoFiles && photoFiles.length ? Array.prototype.slice.call(photoFiles) : [],
          listingId: listingId,
          origin: document.getElementById('ltOrigin').value,
          brand: document.getElementById('ltBrand').value.trim(),
          segment: document.getElementById('ltSegment').value.trim(),
          fuel: document.getElementById('ltFuel').value.trim(),
          contractType: getLtContractType(),
          plate: detailFields.plate,
          color: detailFields.color,
          description: detailFields.description,
          options: detailFields.options,
          leaseConditions: detailFields.leaseConditions,
          vehicleCoreInfo: detailFields.vehicleCoreInfo
        }, editingLtId);
        alert('저장되었습니다.');
        closeModal('modalLeaseTransfer');
        editingLtId = null;
        pendingLtListingId = null;
        leaseTransfersData = await API.listLeaseTransfers();
        renderLeaseTransfersTable();
      } catch (err) { showError(err); }
    });
    document.getElementById('btnUploadLtPhotos') && document.getElementById('btnUploadLtPhotos').addEventListener('click', async function () {
      var fileInput = document.getElementById('ltPhotosFiles');
      if (!fileInput || !fileInput.files || !fileInput.files.length) {
        alert('업로드할 사진을 선택해 주세요.');
        return;
      }
      try {
        var existing = parsePartPhotoLines(document.getElementById('ltPhotos').value);
        if (existing.length >= 20) {
          alert('사진은 최대 20장까지 등록할 수 있습니다.');
          return;
        }
        updateLtPhotosStatus('업로드 중…');
        var listingId = editingLtId || pendingLtListingId || await API.getNextLeaseTransferListingId();
        pendingLtListingId = listingId;
        var urls = await API.uploadLeaseTransferPhotoFiles(listingId, Array.prototype.slice.call(fileInput.files), existing.length);
        appendPhotoUrls('ltPhotos', urls);
        fileInput.value = '';
        updateLtThumbPreview();
        alert('사진 ' + urls.length + '장이 업로드되었습니다. 저장을 누르면 반영되며, 첫 번째 사진이 썸네일입니다.');
      } catch (err) {
        updateLtPhotosStatus('업로드 실패 — 오류를 확인하세요.');
        showError(err);
      }
    });
    bindLeasePhotoReordering(document.getElementById('ltPhotoGallery'));
    document.getElementById('btnDeleteLtPhotos') && document.getElementById('btnDeleteLtPhotos').addEventListener('click', function () {
      deleteSelectedCarPhotos('lt');
    });

    document.addEventListener('click', function (e) {
      var tile = e.target && e.target.closest ? e.target.closest('[data-car-photo-kind]') : null;
      if (!tile) return;
      var kind = tile.getAttribute('data-car-photo-kind');
      var idx = parseInt(tile.getAttribute('data-car-photo-idx'), 10);
      if (!kind || isNaN(idx)) return;
      toggleCarPhotoSelect(kind, idx);
    });

    document.getElementById('btnAddLeaseBrand').addEventListener('click', async function () {
      var name = prompt('브랜드명을 입력하세요');
      if (!name) return;
      var slug = prompt('slug (영문, 예: genesis)', name.toLowerCase());
      if (!slug) return;
      try {
        await API.saveLeaseBrand({ name: name, slug: slug, origin: 'domestic', logo: '' }, null);
        leaseBrands = await API.listLeaseBrands();
        selectedLeaseBrand = slug;
        await renderLeaseBrandList();
        await renderLeaseModelArea();
      } catch (err) { showError(err); }
    });

    document.getElementById('btnSyncKsDomestic').addEventListener('click', function () {
      openKsSyncBrandModal('domestic');
    });
    document.getElementById('btnSyncKsImport').addEventListener('click', function () {
      openKsSyncBrandModal('import');
    });
    document.getElementById('btnLeaseSyncLogs').addEventListener('click', function () {
      openKsSyncLogsModal();
    });
    document.getElementById('btnUsedCarSyncLogs').addEventListener('click', function () {
      openUsedCarSyncLogsModal();
    });
    document.getElementById('btnKsSyncBrandPickStart').addEventListener('click', function () {
      var body = document.getElementById('modalKsSyncBrandPickBody');
      var ids = [];
      body.querySelectorAll('.ks-sync-brand-cb:checked').forEach(function (cb) {
        ids.push(parseInt(cb.value, 10));
      });
      if (!ids.length) { alert('동기화할 브랜드를 하나 이상 선택하세요.'); return; }
      closeModal('modalKsSyncBrandPick');
      runKsLeaseSync(pendingKsSyncCountry, { brandIds: ids });
    });
    document.getElementById('btnKsSyncResume').addEventListener('click', function () {
      closeModal('modalKsSync');
      if (lastKsSyncCountry) runKsLeaseSync(lastKsSyncCountry, { resume: true });
    });

    var floatConsultForm = document.getElementById('floatConsultForm');
    if (floatConsultForm) {
      floatConsultForm.addEventListener('submit', saveFloatConsultSettingsForm);
    }
    var timeSaleForm = document.getElementById('timeSaleSettingsForm');
    if (timeSaleForm) {
      timeSaleForm.addEventListener('submit', saveTimeSaleSettingsForm);
    }
    bindOptionalClick('btnSaveFooter', saveFooterPanel);
    bindOptionalClick('btnSaveUsedCarVisibility', saveUsedCarVisibilityForm);
    bindOptionalClick('btnSavePaidTransfer', savePaidTransferPanel);

    bindOptionalClick('btnAddReviewTab', function () {
      editingReviewTabId = null;
      document.getElementById('modalReviewTabTitle').textContent = '탭 추가';
      document.getElementById('rtTitle').value = '';
      document.getElementById('rtSlug').value = '';
      document.getElementById('rtType').value = 'blog';
      document.getElementById('rtActive').checked = true;
      document.getElementById('rtSlug').disabled = false;
      document.getElementById('rtType').disabled = false;
      document.getElementById('rtTypeLockHint').style.display = 'none';
      openModal('modalReviewTab');
    });
    bindOptionalClick('btnSaveReviewTab', async function () {
      try {
        await API.saveReviewTab({
          title: document.getElementById('rtTitle').value.trim(),
          slug: document.getElementById('rtSlug').value.trim(),
          type: document.getElementById('rtType').value,
          is_active: document.getElementById('rtActive').checked
        }, editingReviewTabId);
        closeModal('modalReviewTab');
        await loadReviewTabsPanel();
      } catch (err) { showError(err); }
    });
    var rtExtraSel = document.getElementById('rtExtraTabSelect');
    if (rtExtraSel) {
      rtExtraSel.addEventListener('change', function () {
        loadRtExtraContent().catch(function (err) { showError(err); });
      });
    }
    bindOptionalClick('btnAddRtExtra', function () {
      if (!extraTabContext) return;
      if (extraTabContext.type === 'blog') {
        alert('블로그 타입 탭 글은 좌측 「블로그」 메뉴에서 관리하세요.');
        return;
      }
      extraContentMode = true;
      editingId = null;
      if (extraTabContext.type === 'youtube') {
        document.getElementById('modalYoutubeTitle').textContent = '추가 탭 영상 등록';
        ['ytTitle', 'ytUrl', 'ytThumb', 'ytDuration', 'ytDate'].forEach(function (id) { document.getElementById(id).value = ''; });
        openModal('modalYoutube');
      } else {
        document.getElementById('modalReviewTitle').textContent = '추가 탭 후기 작성';
        ['reviewTitle', 'reviewBody', 'reviewDate'].forEach(function (id) { document.getElementById(id).value = ''; });
        openModal('modalReview');
      }
    });

    var ptPanel = document.getElementById('panel-paid-transfer');
    if (ptPanel && !ptPanel.dataset.ptUploadBound) {
      ptPanel.dataset.ptUploadBound = '1';
      ptPanel.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-pt-upload]') : null;
        if (!btn) return;
        e.preventDefault();
        var textId = btn.getAttribute('data-pt-upload');
        if (!textId) return;
        var fileInput = document.getElementById(textId + 'File');
        if (!fileInput || !fileInput.files || !fileInput.files[0]) {
          alert('이미지 파일을 먼저 선택하세요.');
          return;
        }
        var statusEl = document.getElementById('ptSaveStatus');
        if (statusEl) {
          statusEl.style.color = 'var(--ink-600)';
          statusEl.textContent = '이미지 업로드 중…';
        }
        bindUpload(textId + 'File', textId, 'paid-transfer', { silent: true })
          .then(function () {
            updatePaidTransferImgPreview(textId);
            if (statusEl) statusEl.textContent = '업로드 완료 — 공개 반영을 위해 저장 중…';
            return savePaidTransferPanel();
          })
          .catch(function (err) {
            if (statusEl) {
              statusEl.style.color = '#b91c1c';
              statusEl.textContent = (err && err.message) ? err.message : '이미지 업로드 실패';
            }
          });
      });
      ptPanel.addEventListener('input', function (e) {
        var t = e.target;
        if (!t || !t.id || PT_IMAGE_FIELD_IDS.indexOf(t.id) < 0) return;
        updatePaidTransferImgPreview(t.id);
      });
    }
  }

  async function init() {
    API = window.PurpleAdminAPI;
    if (!window.PurpleAdminAuth || !API) {
      alert('어드민 스크립트 로드 실패');
      return;
    }
    if (API.SYSTEM_TAB_ID && API.SYSTEM_TAB_ID.blog) selectedBlogTabId = API.SYSTEM_TAB_ID.blog;
    await window.PurpleAdminAuth.requireAuth();
    var email = await window.PurpleAdminAuth.getUserEmail();
    if (email) document.getElementById('adminUserEmail').textContent = email;
    bindEvents();
    if (window.PurpleAdminHero) window.PurpleAdminHero.init(API);
    if (window.PurpleAdminPartners) window.PurpleAdminPartners.init(API);
    try {
      await loadAll();
      await loadFloatConsultSettingsForm();
    } catch (err) {
      showError(err);
    }
  }

  window.PurpleAdminApp = { init: init };
})();
