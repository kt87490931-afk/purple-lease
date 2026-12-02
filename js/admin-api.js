/**
 * 퍼플리스 어드민 API — Supabase CRUD + Storage 업로드
 */
(function () {
  'use strict';

  function db() {
    var auth = window.PurpleAdminAuth;
    if (!auth || !auth.getClient()) throw new Error('Supabase 미설정');
    return auth.getClient();
  }

  function fmtDate(d) {
    if (!d) return '';
    var p = String(d).split('T')[0].split('-');
    if (p.length < 3) return String(d);
    return p[0] + '.' + p[1] + '.' + p[2];
  }

  function parseDotDate(s) {
    if (!s) return null;
    var p = String(s).trim().replace(/\./g, '-').split('-');
    if (p.length < 3) return null;
    return p[0] + '-' + String(p[1]).padStart(2, '0') + '-' + String(p[2]).padStart(2, '0');
  }

  function parseYoutubeVideoId(url) {
    if (!url) return '';
    var s = String(url).trim();
    var m = s.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
    if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
    return '';
  }

  function youtubeWatchUrl(videoId) {
    return videoId ? 'https://www.youtube.com/watch?v=' + videoId : '';
  }

  function storagePublicUrl(path) {
    var cfg = window.SUPABASE_CONFIG || {};
    if (!cfg.url || !path) return path;
    return cfg.url + '/storage/v1/object/public/purple-uploads/' + path.replace(/^\//, '');
  }

  var MAX_PHOTOS_PER_CAR = 20;

  function imageExtAndType(file) {
    var ext = (String(file.name || '').split('.').pop() || 'jpg').toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    var allowedExt = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
    if (allowedExt[ext]) return { ext: ext, contentType: allowedExt[ext] };
    var mime = String(file.type || '').toLowerCase();
    if (mime === 'image/jpg') mime = 'image/jpeg';
    var mimeToExt = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    if (mimeToExt[mime]) return { ext: mimeToExt[mime], contentType: mime };
    return null;
  }

  function assertAllowedImage(file) {
    var info = imageExtAndType(file);
    if (!info) throw new Error('jpg, png, webp, gif 이미지만 업로드 가능합니다.');
    return info;
  }

  async function uploadImage(file, folder) {
    if (!file) throw new Error('파일을 선택하세요.');
    var info = assertAllowedImage(file);
    if (file.size > 5 * 1024 * 1024) throw new Error('파일 크기는 5MB 이하여야 합니다.');

    var name = folder + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + info.ext;
    var res = await db().storage.from('purple-uploads').upload(name, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: info.contentType
    });
    if (res.error) throw res.error;
    return storagePublicUrl(name);
  }

  async function uploadLeaseTransferThumb(file, listingId) {
    if (listingId == null || listingId === '') throw new Error('매물 번호가 없습니다.');
    var urls = await uploadLeaseTransferPhotoFiles(listingId, [file], 0);
    return urls[0] || '';
  }

  async function uploadLeaseTransferPhotoFiles(listingId, files, startIndex) {
    if (!files || !files.length) return [];
    if (listingId == null || listingId === '') throw new Error('매물 번호가 없습니다.');
    var PI = window.PurpleImage;
    if (!PI) throw new Error('PurpleImage 모듈이 로드되지 않았습니다.');
    var out = [];
    var start = startIndex || 0;
    var maxAdd = Math.max(0, MAX_PHOTOS_PER_CAR - start);
    var byFilename = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
    var limited = Array.from(files)
      .sort(function (a, b) { return byFilename.compare(a.name, b.name); })
      .slice(0, maxAdd);
    for (var i = 0; i < limited.length; i++) {
      var file = limited[i];
      assertAllowedImage(file);
      if (file.size > 8 * 1024 * 1024) throw new Error('파일 크기는 8MB 이하여야 합니다.');
      var idx = start + i;
      var img = await PI.loadFileAsImage(file);
      var galleryBlob = await PI.resizeImageToBlob(img, PI.SIZES.GALLERY.w, PI.SIZES.GALLERY.h);
      var url = await uploadBlob(galleryBlob, 'lease-transfers/' + listingId + '/' + idx + '.jpg');
      if (idx === 0) {
        var thumbBlob = await PI.resizeImageToBlob(img, PI.SIZES.THUMB.w, PI.SIZES.THUMB.h);
        await uploadBlob(thumbBlob, 'lease-transfers/' + listingId + '/thumb.jpg');
      }
      out.push(url);
    }
    return out;
  }

  async function syncLeaseTransferThumb(listingId, file) {
    var row = await findLeaseTransferRow(listingId);
    if (!row) throw new Error('매물을 찾을 수 없습니다.');
    var targetId = row.listing_id != null ? row.listing_id : listingId;
    var existingPhotos = ((row.detail_json && row.detail_json.photos) || []).filter(Boolean);
    var start = existingPhotos.length;
    if (start >= MAX_PHOTOS_PER_CAR) throw new Error('사진은 최대 ' + MAX_PHOTOS_PER_CAR + '장까지 등록할 수 있습니다.');
    var urls = await uploadLeaseTransferPhotoFiles(targetId, [file], start);
    var photos = existingPhotos.concat(urls).slice(0, MAX_PHOTOS_PER_CAR);
    var thumb = photos[0] || '';
    var dj = Object.assign({}, row.detail_json || {}, { photos: photos });
    var up = await db().from('lease_transfers').update({
      thumb_url: thumb,
      photo_count: photos.length,
      detail_json: dj
    }).eq('listing_id', targetId).select('listing_id,thumb_url,photo_count').single();
    if (up.error) {
      var upMsg = (up.error.message || String(up.error));
      throw new Error('사진 DB 저장 실패: ' + upMsg);
    }
    // 구버전 어드민 호환: 문자열 URL 반환
    return urls[0] || thumb;
  }

  async function uploadBlob(blob, storagePath) {
    if (!blob) throw new Error('업로드할 이미지가 없습니다.');
    var path = String(storagePath).replace(/^\//, '');
    var res = await db().storage.from('purple-uploads').upload(path, blob, {
      cacheControl: '86400',
      upsert: true,
      contentType: 'image/jpeg'
    });
    if (res.error) throw res.error;
    return storagePublicUrl(path);
  }

  function isPurpleStoredCarPhoto(url) {
    return String(url || '').indexOf('/purple-uploads/usedcars/') >= 0;
  }

  async function processSwautopiaRowPhotos(row, onPhotoProgress, shouldCancel, forcePhotos) {
    var PI = window.PurpleImage;
    if (!PI) return { row: row, stats: { uploaded: 0, failed: 0, skipped: 0 } };

    var photos = (row.detail_json && row.detail_json.photos) || [];
    if (!photos.length) return { row: row, stats: { uploaded: 0, failed: 0, skipped: 0 } };

    var listingId = row.listing_id;
    var limited = photos.slice(0, MAX_PHOTOS_PER_CAR);
    var out = [];
    var stats = { uploaded: 0, failed: 0, skipped: 0, lastError: '' };
    var allHosted = limited.every(isPurpleStoredCarPhoto);

    if (!forcePhotos && allHosted) {
      row.detail_json.photos = limited;
      row.thumb_url = isPurpleStoredCarPhoto(row.thumb_url) ? row.thumb_url : limited[0];
      row.photo_count = limited.length;
      stats.skipped = limited.length;
      return { row: row, stats: stats };
    }

    for (var i = 0; i < limited.length; i++) {
      if (shouldCancel && shouldCancel()) throw new Error('사용자 중지');
      var src = limited[i];
      if (onPhotoProgress) {
        onPhotoProgress({ listingId: listingId, name: row.name, photoIndex: i + 1, photoTotal: limited.length });
      }

      if (!forcePhotos && isPurpleStoredCarPhoto(src)) {
        out.push(src);
        if (i === 0) row.thumb_url = src;
        stats.skipped++;
        continue;
      }

      try {
        var fetchUrl = src;
        if (window.SwautopiaSync && window.SwautopiaSync.toProxyUrl) {
          fetchUrl = window.SwautopiaSync.toProxyUrl(src);
        }
        if (i === 0 && PI.resizeUrlToBlobs) {
          var blobs = await PI.resizeUrlToBlobs(fetchUrl, { gallery: PI.SIZES.GALLERY, thumb: PI.SIZES.THUMB });
          var galleryUrl = await uploadBlob(blobs.gallery, 'usedcars/' + listingId + '/0.jpg');
          var thumbUrl = await uploadBlob(blobs.thumb, 'usedcars/' + listingId + '/thumb.jpg');
          out.push(galleryUrl);
          row.thumb_url = thumbUrl;
          stats.uploaded += 2;
        } else {
          var blob = await PI.resizeUrlToBlob(fetchUrl, PI.SIZES.GALLERY.w, PI.SIZES.GALLERY.h);
          var url = await uploadBlob(blob, 'usedcars/' + listingId + '/' + i + '.jpg');
          out.push(url);
          stats.uploaded++;
          if (i === 0 && !row.thumb_url) row.thumb_url = url;
        }
      } catch (e) {
        var errDetail = (e && e.message) || String(e);
        stats.lastError = errDetail;
        console.warn('[swautopia] photo skip', listingId, i, errDetail);
        out.push(src);
        stats.failed++;
        if (i === 0 && !row.thumb_url) row.thumb_url = src;
      }
    }

    row.detail_json.photos = out;
    row.thumb_url = row.thumb_url || out[0] || '';
    row.photo_count = out.length;
    return { row: row, stats: stats };
  }

  function rowNeedsPhotoUpload(row) {
    var photos = (row.detail_json && row.detail_json.photos) || [];
    if (!photos.length) return false;
    return !photos.every(isPurpleStoredCarPhoto);
  }

  function rowHasStorageThumb(row) {
    return isPurpleStoredCarPhoto(row.thumb_url);
  }

  function tallyCarPhotoSync(row, tally) {
    var photos = (row.detail_json && row.detail_json.photos) || [];
    if (!photos.length) {
      tally.carsPhotoOk = (tally.carsPhotoOk || 0) + 1;
      return;
    }
    if (rowHasStorageThumb(row)) {
      tally.carsPhotoOk = (tally.carsPhotoOk || 0) + 1;
    } else {
      tally.carsPhotoFail = (tally.carsPhotoFail || 0) + 1;
      if (!tally.failedListingIds) tally.failedListingIds = [];
      tally.failedListingIds.push(row.listing_id);
    }
  }

  function kstDayBoundsIso() {
    var today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    return {
      start: new Date(today + 'T00:00:00+09:00').toISOString(),
      end: new Date(today + 'T23:59:59.999+09:00').toISOString(),
      date: today
    };
  }

  async function getTodayAutoUsedCarSyncSummary() {
    var bounds = kstDayBoundsIso();
    var res = await db().from('used_car_sync_logs')
      .select('*')
      .eq('sync_mode', 'auto')
      .gte('started_at', bounds.start)
      .lte('started_at', bounds.end)
      .order('started_at', { ascending: false })
      .limit(10);
    if (res.error) throw res.error;
    var rows = res.data || [];
    if (!rows.length) {
      return { date: bounds.date, hasLog: false, inProgress: false, ok: null, carsPhotoOk: null, carsPhotoFail: null, failedListingIds: [], startedAt: null, endedAt: null, msg: '' };
    }
    var log = rows.find(function (r) { return r.ended_at; }) || rows[0];
    var diag = log.diag || {};
    var carsPhotoOk = diag.cars_photo_ok != null ? parseInt(diag.cars_photo_ok, 10) : null;
    var carsPhotoFail = diag.cars_photo_fail != null ? parseInt(diag.cars_photo_fail, 10) : null;
    var failedListingIds = Array.isArray(diag.failed_listing_ids) ? diag.failed_listing_ids.slice() : [];
    if (carsPhotoOk == null && carsPhotoFail == null && log.cars_upserted) {
      if (log.ok) {
        carsPhotoOk = log.cars_upserted;
        carsPhotoFail = 0;
      }
    }
    return {
      date: bounds.date,
      hasLog: true,
      inProgress: !log.ended_at,
      ok: log.ok,
      carsPhotoOk: carsPhotoOk,
      carsPhotoFail: carsPhotoFail,
      failedListingIds: failedListingIds,
      startedAt: log.started_at,
      endedAt: log.ended_at,
      msg: log.msg || '',
      logId: log.id
    };
  }

  /* ---------- YouTube ---------- */
  var CHANNEL_HANDLE = (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.youtubeChannelHandle) || 'purplelease';

  function mapYoutubeAdminRow(r) {
    var vid = r.video_id;
    var thumb = (window.YoutubeUtils && window.YoutubeUtils.resolveThumb)
      ? window.YoutubeUtils.resolveThumb(vid, r.thumb_url)
      : (r.thumb_url || '');
    return {
      id: r.id,
      videoId: vid,
      title: r.title,
      url: r.external_url || youtubeWatchUrl(vid),
      thumb: thumb,
      duration: r.duration,
      date: fmtDate(r.published_at || r.created_at),
      isHomeMain: !!r.is_home_main,
      isHomeFeatured: !!r.is_home_featured
    };
  }

  /* ---------- Review Tabs (퍼플리뷰) ---------- */
  var SYSTEM_TAB_ID = { youtube: 1, blog: 2, board: 3 };

  async function listReviewTabs(opts) {
    opts = opts || {};
    var q = db().from('review_tabs').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (opts.activeOnly) q = q.eq('is_active', true);
    var res = await q;
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function saveReviewTab(payload, editingId) {
    var title = String(payload.title || '').trim();
    var slug = String(payload.slug || '').trim().toLowerCase().replace(/[^a-z0-9\-]+/g, '-').replace(/^-+|-+$/g, '');
    var type = payload.type;
    if (!title) throw new Error('탭 제목은 필수입니다.');
    if (!slug) throw new Error('슬러그(영문 URL키)는 필수입니다.');
    if (['blog', 'youtube', 'board'].indexOf(type) < 0) throw new Error('타입은 blog / youtube / board 중 하나여야 합니다.');

    if (editingId) {
      var existing = await db().from('review_tabs').select('*').eq('id', editingId).maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data) throw new Error('탭을 찾을 수 없습니다.');
      var rowUp = {
        title: title,
        is_active: payload.is_active !== false,
        updated_at: new Date().toISOString()
      };
      if (!existing.data.is_system) {
        rowUp.slug = slug;
        rowUp.type = type;
      }
      var up = await db().from('review_tabs').update(rowUp).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }

    var maxRes = await db().from('review_tabs').select('sort_order').order('sort_order', { ascending: false }).limit(1);
    var nextOrder = (maxRes.data && maxRes.data[0]) ? (maxRes.data[0].sort_order + 10) : 100;
    var ins = await db().from('review_tabs').insert([{
      title: title,
      slug: slug,
      type: type,
      sort_order: nextOrder,
      is_active: payload.is_active !== false,
      is_system: false
    }]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function reorderReviewTab(id, direction) {
    var tabs = await listReviewTabs({});
    var idx = -1;
    for (var i = 0; i < tabs.length; i++) {
      if (String(tabs[i].id) === String(id)) { idx = i; break; }
    }
    if (idx < 0) throw new Error('탭을 찾을 수 없습니다.');
    var swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= tabs.length) return tabs;
    var a = tabs[idx];
    var b = tabs[swapIdx];
    var orderA = a.sort_order;
    var up1 = await db().from('review_tabs').update({ sort_order: b.sort_order, updated_at: new Date().toISOString() }).eq('id', a.id);
    if (up1.error) throw up1.error;
    var up2 = await db().from('review_tabs').update({ sort_order: orderA, updated_at: new Date().toISOString() }).eq('id', b.id);
    if (up2.error) throw up2.error;
    return listReviewTabs({});
  }

  async function deleteReviewTab(id) {
    var existing = await db().from('review_tabs').select('*').eq('id', id).maybeSingle();
    if (existing.error) throw existing.error;
    if (!existing.data) throw new Error('탭을 찾을 수 없습니다.');
    if (existing.data.is_system) throw new Error('기본 탭(유튜브/블로그/고객후기)은 삭제할 수 없습니다.');
    var type = existing.data.type;
    var table = type === 'blog' ? 'blog_posts' : (type === 'youtube' ? 'youtube_videos' : 'customer_reviews');
    var cnt = await db().from(table).select('id', { count: 'exact', head: true }).eq('tab_id', id);
    if (cnt.error) throw cnt.error;
    if ((cnt.count || 0) > 0) throw new Error('이 탭에 등록된 콘텐츠가 있어 삭제할 수 없습니다. 글을 먼저 삭제하세요.');
    var del = await db().from('review_tabs').delete().eq('id', id);
    if (del.error) throw del.error;
  }

  async function listYoutube(opts) {
    opts = opts || {};
    var tabId = opts.tabId != null ? opts.tabId : SYSTEM_TAB_ID.youtube;
    var res = await db().from('youtube_videos').select('*').eq('tab_id', tabId).order('sort_order', { ascending: false });
    if (res.error) {
      if (opts.tabId != null) throw res.error;
      var res2 = await db().from('youtube_videos').select('*').order('sort_order', { ascending: false });
      if (res2.error) throw res2.error;
      return (res2.data || []).map(mapYoutubeAdminRow);
    }
    return (res.data || []).map(mapYoutubeAdminRow);
  }

  async function setYoutubeHomeMain(id) {
    var clear = await db().from('youtube_videos').update({ is_home_main: false }).eq('is_home_main', true);
    if (clear.error) throw clear.error;
    var set = await db().from('youtube_videos').update({ is_home_main: true }).eq('id', id);
    if (set.error) throw set.error;
  }

  async function setYoutubeHomeFeatured(id, featured) {
    var res = await db().from('youtube_videos').update({ is_home_featured: !!featured }).eq('id', id);
    if (res.error) throw res.error;
  }

  async function youtubeApiFetch(path, params) {
    var cfg = window.SUPABASE_CONFIG || {};
    var key = cfg.youtubeApiKey;
    if (!key) throw new Error('NO_API_KEY');
    var qs = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') qs.set(k, params[k]);
    });
    qs.set('key', key);
    var res = await fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + qs.toString());
    var json = await res.json();
    if (!res.ok) throw new Error((json.error && json.error.message) ? json.error.message : 'YouTube API 오류');
    return json;
  }

  async function syncYoutubeChannel() {
    var cfg = window.SUPABASE_CONFIG || {};
    if (!cfg.youtubeApiKey) {
      try {
        var fn = await db().functions.invoke('youtube-sync', { body: { handle: CHANNEL_HANDLE } });
        if (fn.error) throw fn.error;
        return fn.data || { count: 0 };
      } catch (e) {
        throw new Error('채널 동기화를 위해 js/supabase-config.js 의 youtubeApiKey 에 YouTube Data API 키를 넣어 주세요.');
      }
    }

    var ch = await youtubeApiFetch('channels', { part: 'contentDetails,snippet', forHandle: CHANNEL_HANDLE });
    var channel = ch.items && ch.items[0];
    if (!channel) throw new Error('채널을 찾을 수 없습니다: @' + CHANNEL_HANDLE);
    var uploadsId = channel.contentDetails.relatedPlaylists.uploads;

    var videoIds = [];
    var pageToken = '';
    do {
      var plParams = { part: 'snippet,contentDetails', playlistId: uploadsId, maxResults: '50' };
      if (pageToken) plParams.pageToken = pageToken;
      var pl = await youtubeApiFetch('playlistItems', plParams);
      (pl.items || []).forEach(function (item) {
        if (item.contentDetails && item.contentDetails.videoId) {
          videoIds.push(item.contentDetails.videoId);
        }
      });
      pageToken = pl.nextPageToken || '';
    } while (pageToken);

    var details = {};
    for (var i = 0; i < videoIds.length; i += 50) {
      var batch = videoIds.slice(i, i + 50).join(',');
      var v = await youtubeApiFetch('videos', { part: 'contentDetails,snippet', id: batch });
      (v.items || []).forEach(function (item) {
        details[item.id] = item;
      });
    }

    var existingRes = await db().from('youtube_videos').select('video_id,is_home_main,is_home_featured');
    if (existingRes.error) throw existingRes.error;
    var flagMap = {};
    (existingRes.data || []).forEach(function (r) {
      flagMap[r.video_id] = { main: r.is_home_main, featured: r.is_home_featured };
    });

    var upserted = 0;
    for (var idx = 0; idx < videoIds.length; idx++) {
      var vid = videoIds[idx];
      var item = details[vid];
      if (!item) continue;
      var sn = item.snippet || {};
      var flags = flagMap[vid] || {};
      var row = {
        video_id: vid,
        title: sn.title || '',
        // 이모지(서로게이트 쌍)가 잘리면 PostgREST가 "Empty or invalid json"으로 거부 → 문자 단위로 자름
        description: Array.from(sn.description || '').slice(0, 500).join(''),
        external_url: youtubeWatchUrl(vid),
        duration: (window.YoutubeUtils && window.YoutubeUtils.formatIsoDuration)
          ? window.YoutubeUtils.formatIsoDuration(item.contentDetails.duration)
          : '',
        published_at: sn.publishedAt ? sn.publishedAt.split('T')[0] : null,
        thumb_url: '',
        is_active: true,
        sort_order: videoIds.length - idx,
        is_home_main: !!flags.main,
        is_home_featured: !!flags.featured,
        tab_id: SYSTEM_TAB_ID.youtube
      };
      var ups = await db().from('youtube_videos').upsert(row, { onConflict: 'video_id' });
      if (ups.error) throw ups.error;
      upserted++;
    }
    return { count: upserted };
  }

  async function saveYoutube(payload, editingId) {
    var videoId = parseYoutubeVideoId(payload.url);
    if (!payload.title || !videoId) throw new Error('제목과 유효한 유튜브 URL이 필요합니다.');
    var tabId = payload.tabId != null ? payload.tabId : SYSTEM_TAB_ID.youtube;
    var row = {
      title: payload.title,
      video_id: videoId,
      external_url: payload.url,
      thumb_url: payload.thumb || '',
      duration: payload.duration || '',
      published_at: parseDotDate(payload.date),
      is_active: true,
      tab_id: tabId
    };
    if (editingId) {
      var up = await db().from('youtube_videos').update(row).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    row.sort_order = Date.now() % 100000;
    var ins = await db().from('youtube_videos').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deleteYoutube(id) {
    var res = await db().from('youtube_videos').delete().eq('id', id);
    if (res.error) throw res.error;
  }

  /* ---------- Blog ---------- */
  async function listBlog(opts) {
    opts = opts || {};
    var tabId = opts.tabId != null ? opts.tabId : SYSTEM_TAB_ID.blog;
    var res = await db().from('blog_posts').select('*').eq('tab_id', tabId).order('sort_order', { ascending: true });
    if (res.error) {
      if (opts.tabId != null) throw res.error;
      var res2 = await db().from('blog_posts').select('*').order('sort_order', { ascending: true });
      if (res2.error) throw res2.error;
      return (res2.data || []).map(function (r) {
        return {
          id: r.id,
          title: r.title,
          url: r.external_url,
          thumb: r.thumb_url,
          date: fmtDate(r.published_at),
          viewCount: r.view_count || 0,
          tabId: r.tab_id
        };
      });
    }
    return (res.data || []).map(function (r) {
      return {
        id: r.id,
        title: r.title,
        url: r.external_url,
        thumb: r.thumb_url,
        date: fmtDate(r.published_at),
        viewCount: r.view_count || 0,
        tabId: r.tab_id
      };
    });
  }

  async function saveBlog(payload, editingId) {
    if (!payload.title || !payload.url) throw new Error('제목과 URL은 필수입니다.');
    var tabId = payload.tabId != null ? payload.tabId : SYSTEM_TAB_ID.blog;
    var row = {
      title: payload.title,
      external_url: payload.url,
      thumb_url: payload.thumb || '',
      excerpt: payload.title,
      published_at: parseDotDate(payload.date),
      view_count: parseInt(payload.viewCount, 10) || 0,
      is_active: true,
      tab_id: tabId
    };
    if (editingId) {
      var up = await db().from('blog_posts').update(row).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    row.sort_order = Date.now() % 100000;
    var ins = await db().from('blog_posts').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function patchBlogMeta(id, payload) {
    if (!id) throw new Error('글 ID가 필요합니다.');
    var row = {
      published_at: parseDotDate(payload.date),
      view_count: parseInt(payload.viewCount, 10) || 0
    };
    var up = await db().from('blog_posts').update(row).eq('id', id).select().single();
    if (up.error) throw up.error;
    return up.data;
  }

  async function deleteBlog(id) {
    var res = await db().from('blog_posts').delete().eq('id', id);
    if (res.error) throw res.error;
  }

  /** 메인 노출과 동일: 활성 blog 타입 탭 전체 기준 최신/인기 */
  async function getActiveBlogTabMeta() {
    var fallback = { ids: [SYSTEM_TAB_ID.blog], titleById: {} };
    fallback.titleById[SYSTEM_TAB_ID.blog] = '퍼플오토 블로그';
    try {
      var tabs = await listReviewTabs({ activeOnly: true });
      if (!tabs || !tabs.length) return fallback;
      var blogTabs = tabs.filter(function (t) { return t.type === 'blog'; });
      if (!blogTabs.length) return fallback;
      var titleById = {};
      var ids = [];
      blogTabs.forEach(function (t) {
        ids.push(t.id);
        titleById[t.id] = t.title || '블로그';
      });
      return { ids: ids, titleById: titleById };
    } catch (err) {
      console.warn('[AdminAPI] getActiveBlogTabMeta:', err);
      return fallback;
    }
  }

  function mapBlogHomeAdminRow(r, titleById) {
    return {
      id: r.id,
      title: r.title,
      url: r.external_url,
      thumb: r.thumb_url,
      date: fmtDate(r.published_at),
      viewCount: r.view_count || 0,
      tabId: r.tab_id,
      tabTitle: (titleById && titleById[r.tab_id]) || '블로그'
    };
  }

  async function listBlogHomeLatest(limit) {
    var meta = await getActiveBlogTabMeta();
    var res = await db()
      .from('blog_posts')
      .select('*')
      .eq('is_active', true)
      .in('tab_id', meta.ids)
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(limit || 4);
    if (res.error) {
      var res2 = await db()
        .from('blog_posts')
        .select('*')
        .eq('is_active', true)
        .order('published_at', { ascending: false, nullsFirst: false })
        .limit(limit || 4);
      if (res2.error) throw res2.error;
      return (res2.data || []).map(function (r) { return mapBlogHomeAdminRow(r, meta.titleById); });
    }
    return (res.data || []).map(function (r) { return mapBlogHomeAdminRow(r, meta.titleById); });
  }

  async function listBlogHomePopular(limit) {
    var meta = await getActiveBlogTabMeta();
    var res = await db()
      .from('blog_posts')
      .select('*')
      .eq('is_active', true)
      .in('tab_id', meta.ids)
      .order('view_count', { ascending: false })
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(limit || 4);
    if (res.error) {
      var res2 = await db()
        .from('blog_posts')
        .select('*')
        .eq('is_active', true)
        .order('view_count', { ascending: false })
        .order('published_at', { ascending: false, nullsFirst: false })
        .limit(limit || 4);
      if (res2.error) throw res2.error;
      return (res2.data || []).map(function (r) { return mapBlogHomeAdminRow(r, meta.titleById); });
    }
    return (res.data || []).map(function (r) { return mapBlogHomeAdminRow(r, meta.titleById); });
  }

  /* ---------- Customer Reviews ---------- */
  async function listReviews(opts) {
    opts = opts || {};
    var tabId = opts.tabId != null ? opts.tabId : SYSTEM_TAB_ID.board;
    var res = await db().from('customer_reviews').select('*').eq('tab_id', tabId).order('sort_order', { ascending: false });
    if (res.error) {
      if (opts.tabId != null) throw res.error;
      var res2 = await db().from('customer_reviews').select('*').order('sort_order', { ascending: false });
      if (res2.error) throw res2.error;
      return (res2.data || []).map(function (r) {
        return {
          id: r.listing_id,
          title: r.title,
          body: r.body,
          date: fmtDate(r.published_at),
          views: r.views || 0,
          tabId: r.tab_id
        };
      });
    }
    return (res.data || []).map(function (r) {
      return {
        id: r.listing_id,
        title: r.title,
        body: r.body,
        date: fmtDate(r.published_at),
        views: r.views || 0,
        tabId: r.tab_id
      };
    });
  }

  async function saveReview(payload, editingId) {
    if (!payload.title) throw new Error('제목은 필수입니다.');
    var tabId = payload.tabId != null ? payload.tabId : SYSTEM_TAB_ID.board;
    var row = {
      title: payload.title,
      body: payload.body || '',
      published_at: parseDotDate(payload.date) || new Date().toISOString().slice(0, 10),
      is_active: true,
      tab_id: tabId
    };
    if (editingId) {
      var up = await db().from('customer_reviews').update(row).eq('listing_id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    var maxRes = await db().from('customer_reviews').select('listing_id').order('listing_id', { ascending: false }).limit(1);
    var nextId = (maxRes.data && maxRes.data[0]) ? maxRes.data[0].listing_id + 1 : 1;
    row.listing_id = nextId;
    row.views = 0;
    row.author = '퍼플리스 고객';
    row.sort_order = nextId;
    var ins = await db().from('customer_reviews').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deleteReview(listingId) {
    var res = await db().from('customer_reviews').delete().eq('listing_id', listingId);
    if (res.error) throw res.error;
  }

  /* ---------- Customer Review AI Generation ---------- */
  function getReviewTopicsForAdmin() {
    var T = window.PurpleReviewTopics;
    if (!T || !T.REVIEW_TOPICS) return [];
    return T.REVIEW_TOPICS.map(function (t) {
      var cat = (T.CATEGORY_LABELS && T.CATEGORY_LABELS[t.category]) || t.category;
      return {
        id: t.id,
        category: t.category,
        categoryLabel: cat,
        titleSample: t.titleSample,
        topic: t.topic
      };
    });
  }

  async function enqueueCustomerReviewGen(payload) {
    payload = payload || {};
    var row = {
      topic_id: payload.topicId ? parseInt(payload.topicId, 10) : null,
      tone_id: payload.toneId || null,
      publish: payload.publish !== false,
      dry_run: !!payload.dryRun,
      status: 'pending',
      requested_by: payload.requestedBy || ''
    };
    var ins = await db().from('customer_review_gen_queue').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function listCustomerReviewGenLogs(limit) {
    var lim = limit || 10;
    var res = await db()
      .from('customer_review_gen_logs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(lim);
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function listCustomerReviewGenQueue(limit) {
    var lim = limit || 5;
    var res = await db()
      .from('customer_review_gen_queue')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(lim);
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function generateCustomerReviewNow(payload) {
    payload = payload || {};
    var auth = window.PurpleAdminAuth;
    if (!auth) throw new Error('인증 모듈이 로드되지 않았습니다.');
    var session = await auth.getSession();
    if (!session || !session.access_token) throw new Error('로그인이 필요합니다.');

    var res;
    try {
      res = await fetch('/api/admin/generate-customer-review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          topicId: payload.topicId || null,
          toneId: payload.toneId || null,
          publish: payload.publish !== false,
          dryRun: !!payload.dryRun,
          skipDailyLimit: payload.skipDailyLimit !== false
        })
      });
    } catch (e) {
      throw new Error('서버 연결 실패 — AI 생성 API(/api/admin/generate-customer-review)에 접속할 수 없습니다.');
    }

    var json = {};
    try { json = await res.json(); } catch (e) { json = {}; }
    if (!res.ok || !json.ok) {
      var hint = res.status === 404 ? ' (nginx/API 서비스 확인)' : '';
      throw new Error((json.message || ('생성 실패 (HTTP ' + res.status + ')')) + hint);
    }
    return json;
  }

  async function getCustomerReviewGenStatus() {
    var auth = window.PurpleAdminAuth;
    if (!auth) return null;
    var session = await auth.getSession();
    if (!session || !session.access_token) return null;
    try {
      var res = await fetch('/api/admin/generate-customer-review', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  /* ---------- Parts ---------- */
  async function getNextPartListingId() {
    var maxRes = await db().from('parts').select('listing_id').order('listing_id', { ascending: false }).limit(1);
    return (maxRes.data && maxRes.data[0]) ? maxRes.data[0].listing_id + 1 : 1;
  }

  async function uploadPartPhotoFiles(listingId, files, startIndex) {
    if (!files || !files.length) return [];
    var PI = window.PurpleImage;
    if (!PI) throw new Error('PurpleImage 모듈이 로드되지 않았습니다.');
    var out = [];
    var start = startIndex || 0;
    for (var i = 0; i < files.length; i++) {
      var idx = start + i;
      var img = await PI.loadFileAsImage(files[i]);
      var galleryBlob = await PI.resizeImageToBlob(img, PI.SIZES.GALLERY.w, PI.SIZES.GALLERY.h);
      var url = await uploadBlob(galleryBlob, 'parts/' + listingId + '/' + idx + '.jpg');
      if (idx === 0) {
        var thumbBlob = await PI.resizeImageToBlob(img, PI.SIZES.THUMB.w, PI.SIZES.THUMB.h);
        await uploadBlob(thumbBlob, 'parts/' + listingId + '/thumb.jpg');
      }
      out.push(url);
    }
    return out;
  }

  async function listParts() {
    var res = await db().from('parts').select('*').eq('is_active', true).order('sort_order', { ascending: true });
    if (res.error) throw res.error;
    var norm = window.PurplePartUtils && window.PurplePartUtils.normalizePartRow;
    return (res.data || []).map(function (r) {
      var p = norm ? norm(r) : r;
      return {
        id: p.id || r.listing_id,
        brand: p.brand || r.brand,
        category: p.category || r.category,
        name: p.name || r.name,
        price: p.price != null ? p.price : r.price,
        priceInquiry: p.priceInquiry === true,
        stock: p.stock || r.stock,
        thumb: p.thumb || r.thumb_url,
        compatible: p.compatible || '',
        maker: p.maker || '',
        description: p.description || '',
        photos: p.photos || [],
        tags: p.tags || []
      };
    });
  }

  async function savePart(payload, editingId) {
    if (!payload.category) throw new Error('부품명을 입력해 주세요.');
    var priceInquiry = payload.priceInquiry === true;
    if (!priceInquiry && (!Number.isInteger(payload.price) || payload.price < 0 || payload.price > 2147483647)) {
      throw new Error('가격은 0원 이상 2,147,483,647원 이하의 정수로 입력해 주세요.');
    }

    var Tags = window.PurplePartUtils;
    var listingId = editingId || payload.listingId || await getNextPartListingId();
    var photos = (payload.photos || []).filter(Boolean);

    if (payload.photoFiles && payload.photoFiles.length) {
      var uploaded = await uploadPartPhotoFiles(listingId, payload.photoFiles, photos.length);
      photos = photos.concat(uploaded);
    }

    var row = {
      listing_id: listingId,
      brand: payload.brand,
      category: payload.category || '',
      name: payload.name,
      price: priceInquiry ? 0 : payload.price,
      stock: payload.stock || '재고있음',
      thumb_url: photos[0] || payload.thumb || '',
      tags: Tags ? Tags.parseTagsInput(payload.tags) : (payload.tags || []),
      detail_json: {
        priceInquiry: priceInquiry,
        compatible: payload.compatible || '',
        maker: payload.maker || '',
        description: payload.description || '',
        photos: photos
      },
      is_active: true
    };

    if (editingId) {
      delete row.listing_id;
      var up = await db().from('parts').update(row).eq('listing_id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }

    row.sort_order = listingId;
    var ins = await db().from('parts').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deletePart(listingId) {
    var res = await db().from('parts').delete().eq('listing_id', listingId);
    if (res.error) throw res.error;
  }

  /* ---------- Used Cars ---------- */
  function isAdminHiddenCar(row) {
    return !!(row && row.detail_json && row.detail_json.admin_hidden);
  }

  async function listUsedcars() {
    var res = await db().from('used_cars').select('*').eq('is_active', true).order('sort_order', { ascending: true });
    if (res.error) throw res.error;
    return (res.data || []).map(function (r) {
      var f = (window.PurpleUsedCarFilters && window.PurpleUsedCarFilters.normalizeFilterFields)
        ? window.PurpleUsedCarFilters.normalizeFilterFields(r)
        : { brand: r.brand || '', fuel: r.fuel || '', segment: r.segment || '', origin: r.origin || 'domestic' };
      var photos = ((r.detail_json && r.detail_json.photos) || []).filter(Boolean);
      if (!photos.length && r.thumb_url) photos = [r.thumb_url];
      return {
        id: r.listing_id || r.id,
        name: r.name,
        year: r.year,
        mileage: r.mileage || 0,
        price: r.price_num || 0,
        status: r.status || '판매중',
        thumb: r.thumb_url || photos[0] || '',
        photos: photos,
        photoCount: r.photo_count || photos.length || 0,
        syncSource: r.sync_source || '',
        brand: f.brand,
        fuel: f.fuel,
        segment: f.segment,
        origin: f.origin,
        detailJson: r.detail_json || {}
      };
    });
  }

  async function getNextUsedCarListingId() {
    var maxRes = await db().from('used_cars').select('listing_id').order('listing_id', { ascending: false }).limit(1);
    if (maxRes.error) throw maxRes.error;
    return (maxRes.data && maxRes.data[0]) ? maxRes.data[0].listing_id + 1 : 481;
  }

  async function uploadUsedCarPhotoFiles(listingId, files, startIndex) {
    if (!files || !files.length) return [];
    if (listingId == null || listingId === '') throw new Error('매물 번호가 없습니다.');
    var PI = window.PurpleImage;
    if (!PI) throw new Error('PurpleImage 모듈이 로드되지 않았습니다.');
    var out = [];
    var start = startIndex || 0;
    var maxAdd = Math.max(0, MAX_PHOTOS_PER_CAR - start);
    var limited = Array.prototype.slice.call(files, 0, maxAdd);
    for (var i = 0; i < limited.length; i++) {
      var file = limited[i];
      assertAllowedImage(file);
      if (file.size > 8 * 1024 * 1024) throw new Error('파일 크기는 8MB 이하여야 합니다.');
      var idx = start + i;
      var img = await PI.loadFileAsImage(file);
      var galleryBlob = await PI.resizeImageToBlob(img, PI.SIZES.GALLERY.w, PI.SIZES.GALLERY.h);
      var url = await uploadBlob(galleryBlob, 'usedcars/' + listingId + '/' + idx + '.jpg');
      if (idx === 0) {
        var thumbBlob = await PI.resizeImageToBlob(img, PI.SIZES.THUMB.w, PI.SIZES.THUMB.h);
        await uploadBlob(thumbBlob, 'usedcars/' + listingId + '/thumb.jpg');
      }
      out.push(url);
    }
    return out;
  }

  async function findUsedCarRow(carId) {
    if (carId == null || carId === '') return null;
    var key = String(carId).trim();
    if (!key) return null;

    if (/^\d+$/.test(key)) {
      var byListing = await db().from('used_cars')
        .select('id,listing_id,sync_source,detail_json,detail_slug,thumb_url,photo_count')
        .eq('listing_id', parseInt(key, 10))
        .maybeSingle();
      if (byListing.error) throw byListing.error;
      if (byListing.data) return byListing.data;
    }

    var byId = await db().from('used_cars')
      .select('id,listing_id,sync_source,detail_json,detail_slug,thumb_url,photo_count')
      .eq('id', key)
      .maybeSingle();
    if (byId.error) throw byId.error;
    return byId.data || null;
  }

  async function saveUsedcar(payload, editingId) {
    if (!payload.name || isNaN(payload.year) || isNaN(payload.price)) {
      throw new Error('차량명, 연식, 가격은 필수입니다.');
    }

    var Filters = window.PurpleUsedCarFilters;
    var origin = payload.origin || 'domestic';
    var brand = String(payload.brand || '').trim();
    var fuel = String(payload.fuel || '').trim();
    var segment = String(payload.segment || '').trim();
    if (!brand && Filters) brand = Filters.inferBrandFromName(payload.name);

    var badgeInfo = Filters ? Filters.originBadge(origin) : { badge: '국산차', badge_class: 'badge-grad' };
    var meta = Filters
      ? Filters.buildMeta(payload.year, payload.mileage || 0, fuel)
      : payload.year + '년 · ' + Math.round((payload.mileage || 0) / 10000 * 10) / 10 + '만km';

    var existing = null;
    if (editingId) {
      existing = await findUsedCarRow(editingId);
      if (!existing) throw new Error('매물을 찾을 수 없습니다.');
    }

    var listingId = existing
      ? (existing.listing_id != null ? existing.listing_id : editingId)
      : (payload.listingId || await getNextUsedCarListingId());

    var photos = (payload.photos || []).filter(Boolean).slice(0, MAX_PHOTOS_PER_CAR);
    if (payload.photoFiles && payload.photoFiles.length) {
      var uploaded = await uploadUsedCarPhotoFiles(listingId, payload.photoFiles, photos.length);
      photos = photos.concat(uploaded).slice(0, MAX_PHOTOS_PER_CAR);
    }
    if (!photos.length && payload.thumb) photos = [String(payload.thumb).trim()].filter(Boolean);
    if (!photos.length && existing) {
      var prev = ((existing.detail_json && existing.detail_json.photos) || []).filter(Boolean);
      if (prev.length) photos = prev;
      else if (existing.thumb_url) photos = [existing.thumb_url];
    }
    photos = photos.filter(Boolean).slice(0, MAX_PHOTOS_PER_CAR);

    var existingDj = existing ? (existing.detail_json || {}) : {};
    var detailJson = Object.assign({}, existingDj, { photos: photos });

    var row = {
      name: payload.name,
      year: payload.year,
      mileage: payload.mileage || 0,
      price_num: payload.price,
      status: payload.status || '판매중',
      thumb_url: photos[0] || payload.thumb || '',
      photo_count: photos.length,
      origin: origin,
      brand: brand,
      fuel: fuel,
      segment: segment,
      meta: meta,
      price: payload.price.toLocaleString('ko-KR') + '만원',
      badge: badgeInfo.badge,
      badge_class: badgeInfo.badge_class,
      detail_json: detailJson,
      is_active: true
    };
    if (editingId) {
      row.detail_slug = existing.detail_slug || String(existing.listing_id || existing.id);
      if (existing.sync_source) row.sync_source = existing.sync_source;
      var upQuery = existing.listing_id != null
        ? db().from('used_cars').update(row).eq('listing_id', existing.listing_id)
        : db().from('used_cars').update(row).eq('id', existing.id);
      var up = await upQuery.select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    row.listing_id = listingId;
    row.detail_slug = String(listingId);
    row.sort_order = listingId;
    row.sync_source = 'manual';
    var ins = await db().from('used_cars').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deleteUsedcar(carId) {
    var row = await findUsedCarRow(carId);
    if (!row) throw new Error('매물을 찾을 수 없습니다.');

    if (row.sync_source === 'swautopia' && row.listing_id != null) {
      var dj = Object.assign({}, row.detail_json || {}, { admin_hidden: true });
      var up = await db().from('used_cars').update({
        is_active: false,
        status: '숨김',
        detail_json: dj
      }).eq('listing_id', row.listing_id);
      if (up.error) throw up.error;
      return { soft: true };
    }

    var res = await db().from('used_cars').delete().eq('id', row.id);
    if (res.error) throw res.error;
    return { soft: false };
  }

  async function listLeaseTransfers() {
    var res = await db().from('lease_transfers').select('*').eq('is_active', true).order('sort_order', { ascending: true });
    if (res.error) throw res.error;
    return (res.data || []).map(function (r) {
      var f = (window.PurpleUsedCarFilters && window.PurpleUsedCarFilters.normalizeFilterFields)
        ? window.PurpleUsedCarFilters.normalizeFilterFields(r)
        : { brand: r.brand || '', fuel: r.fuel || '', segment: r.segment || '', origin: r.origin || 'domestic' };
      return {
        id: r.listing_id || r.id,
        name: r.name,
        year: r.year,
        mileage: r.mileage || 0,
        price: r.price_num || 0,
        status: r.status || '판매중',
        thumb: r.thumb_url || '',
        photos: (function () {
          var photos = ((r.detail_json && r.detail_json.photos) || []).filter(Boolean);
          if (!photos.length && r.thumb_url) photos = [r.thumb_url];
          return photos;
        })(),
        photoCount: r.photo_count || 0,
        brand: f.brand,
        fuel: f.fuel,
        segment: f.segment,
        origin: f.origin,
        detailJson: r.detail_json || {},
        leaseConditions: (r.detail_json && r.detail_json.leaseConditions) || {},
        vehicleCoreInfo: (r.detail_json && r.detail_json.vehicleCoreInfo) || {},
        contractType: (function () {
          var ct = String((r.detail_json && (r.detail_json.contractType || r.detail_json.contract_type)) || '').toLowerCase().trim();
          return (ct === 'rent' || ct === '렌트' || ct === '렌트차량') ? 'rent' : 'lease';
        })()
      };
    });
  }

  async function getNextLeaseTransferListingId() {
    var maxRes = await db().from('lease_transfers').select('listing_id').order('listing_id', { ascending: false }).limit(1);
    if (maxRes.error) throw maxRes.error;
    return (maxRes.data && maxRes.data[0]) ? maxRes.data[0].listing_id + 1 : 10001;
  }

  async function findLeaseTransferRow(carId) {
    if (carId == null || carId === '') return null;
    var key = String(carId).trim();
    if (!key) return null;

    // listing_id 우선 (숫자). id(UUID)와 or로 섞으면 PostgREST 타입 오류로 조회가 실패할 수 있음.
    if (/^\d+$/.test(key)) {
      var byListing = await db().from('lease_transfers')
        .select('id,listing_id,detail_json,detail_slug,thumb_url,photo_count')
        .eq('listing_id', parseInt(key, 10))
        .maybeSingle();
      if (byListing.error) throw byListing.error;
      if (byListing.data) return byListing.data;
    }

    var byId = await db().from('lease_transfers')
      .select('id,listing_id,detail_json,detail_slug,thumb_url,photo_count')
      .eq('id', key)
      .maybeSingle();
    if (byId.error) throw byId.error;
    return byId.data || null;
  }

  function formatLeaseTransferDate(d) {
    var dt = d ? new Date(d) : new Date();
    if (isNaN(dt.getTime())) return '';
    var y = dt.getFullYear();
    var m = String(dt.getMonth() + 1).padStart(2, '0');
    var day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function mergeLeaseTransferDetailJson(existing, payload, thumb) {
    var dj = Object.assign({}, existing || {});
    if (payload && Array.isArray(payload.photos)) {
      dj.photos = payload.photos.filter(Boolean).slice(0, MAX_PHOTOS_PER_CAR);
    } else if (thumb) {
      var prev = (dj.photos && dj.photos.length) ? dj.photos.filter(Boolean) : [];
      if (!prev.length) dj.photos = [thumb];
      else if (prev[0] !== thumb) dj.photos = [thumb].concat(prev.filter(function (u) { return u !== thumb; }));
      else dj.photos = prev;
    } else if (!dj.photos) {
      dj.photos = [];
    }
    dj.photos = (dj.photos || []).filter(Boolean).slice(0, MAX_PHOTOS_PER_CAR);

    if (payload) {
      if (payload.plate != null) dj.plate = String(payload.plate || '').trim();
      if (payload.color != null) dj.color = String(payload.color || '').trim();
      if (payload.description != null) dj.description = String(payload.description || '').trim();
      if (payload.options != null) {
        dj.options = payload.options && typeof payload.options === 'object' ? payload.options : {};
      }
      if (payload.contractType != null) {
        var ct = String(payload.contractType || '').toLowerCase().trim();
        dj.contractType = (ct === 'rent') ? 'rent' : 'lease';
      }
    }

    var lc = (payload && payload.leaseConditions) || {};
    dj.leaseConditions = {
      monthlyPayment: String(lc.monthlyPayment || '').trim(),
      priceInfo: String(lc.priceInfo || '').trim(),
      priceNote: String(lc.priceNote || '').trim(),
      initialCost: String(lc.initialCost || '').trim(),
      paymentMethod: String(lc.paymentMethod || '').trim(),
      totalCost: String(lc.totalCost || '').trim(),
      lastUpdate: String(lc.lastUpdate || '').trim() || formatLeaseTransferDate()
    };

    var vc = (payload && payload.vehicleCoreInfo) || {};
    var ownRaw = vc.insuranceOwnCount;
    var thirdRaw = vc.insuranceThirdCount;
    var insuranceHistory = String(vc.insuranceHistory || '').trim();
    if (!insuranceHistory && (ownRaw !== '' && ownRaw != null || thirdRaw !== '' && thirdRaw != null)) {
      var ownN = ownRaw === '' || ownRaw == null ? 0 : (parseInt(ownRaw, 10) || 0);
      var thirdN = thirdRaw === '' || thirdRaw == null ? 0 : (parseInt(thirdRaw, 10) || 0);
      insuranceHistory = '자차수리 : [' + ownN + ']건 / 타차피해 : [' + thirdN + ']건의 보험처리 이력이 있습니다.';
    }
    dj.vehicleCoreInfo = {
      firstRegistration: String(vc.firstRegistration || '').trim(),
      insuranceOwnCount: ownRaw === '' || ownRaw == null ? null : (parseInt(ownRaw, 10) || 0),
      insuranceThirdCount: thirdRaw === '' || thirdRaw == null ? null : (parseInt(thirdRaw, 10) || 0),
      insuranceHistory: insuranceHistory,
      currentStatus: String(vc.currentStatus || '').trim(),
      statusDetail: String(vc.statusDetail || '').trim()
    };

    return dj;
  }

  async function saveLeaseTransfer(payload, editingId) {
    if (!payload.name || isNaN(payload.year) || isNaN(payload.price)) {
      throw new Error('차량명, 연식, 가격은 필수입니다.');
    }

    var Filters = window.PurpleUsedCarFilters;
    var origin = payload.origin || 'domestic';
    var brand = String(payload.brand || '').trim();
    var fuel = String(payload.fuel || '').trim();
    var segment = String(payload.segment || '').trim();
    if (!brand && Filters) brand = Filters.inferBrandFromName(payload.name);

    var badgeInfo = Filters ? Filters.originBadge(origin) : { badge: '국산차', badge_class: 'badge-grad' };
    var meta = Filters
      ? Filters.buildMeta(payload.year, payload.mileage || 0, fuel)
      : payload.year + '년 · ' + Math.round((payload.mileage || 0) / 10000 * 10) / 10 + '만km';

    var existing = null;
    if (editingId) {
      existing = await findLeaseTransferRow(editingId);
      if (!existing) throw new Error('매물을 찾을 수 없습니다.');
    }

    var listingId = existing
      ? (existing.listing_id != null ? existing.listing_id : editingId)
      : (payload.listingId || await getNextLeaseTransferListingId());

    var photos = (payload.photos || []).filter(Boolean).slice(0, MAX_PHOTOS_PER_CAR);
    if (payload.photoFiles && payload.photoFiles.length) {
      var uploaded = await uploadLeaseTransferPhotoFiles(listingId, payload.photoFiles, photos.length);
      photos = photos.concat(uploaded).slice(0, MAX_PHOTOS_PER_CAR);
    }

    if (!photos.length) {
      var fallbackThumb = String(payload.thumb || '').trim();
      if (fallbackThumb.indexOf('/assets/lease-transfers/') === 0) fallbackThumb = '';
      if (!fallbackThumb && existing && existing.thumb_url) {
        var prevThumb = String(existing.thumb_url).trim();
        if (prevThumb.indexOf('/assets/lease-transfers/') !== 0) fallbackThumb = prevThumb;
      }
      if (fallbackThumb) photos = [fallbackThumb];
      else if (existing && existing.detail_json && existing.detail_json.photos && existing.detail_json.photos.length) {
        photos = existing.detail_json.photos.filter(Boolean);
      }
    }

    photos = photos.filter(Boolean).slice(0, MAX_PHOTOS_PER_CAR);
    if (!photos.length) {
      throw new Error('차량 사진을 1장 이상 등록해 주세요. (여러 장 선택 후 업로드/저장)');
    }

    var thumb = photos[0];
    var savePayload = Object.assign({}, payload, { photos: photos });

    var row = {
      name: payload.name,
      year: payload.year,
      mileage: payload.mileage || 0,
      price_num: payload.price,
      status: payload.status || '판매중',
      thumb_url: thumb,
      photo_count: photos.length,
      origin: origin,
      brand: brand,
      fuel: fuel,
      segment: segment,
      meta: meta,
      price: payload.price.toLocaleString('ko-KR') + '만원',
      badge: badgeInfo.badge,
      badge_class: badgeInfo.badge_class,
      is_active: true
    };
    if (editingId) {
      row.detail_slug = existing.detail_slug || String(existing.listing_id || existing.id);
      row.detail_json = mergeLeaseTransferDetailJson(existing.detail_json || {}, savePayload, thumb);
      var upQuery = existing.listing_id != null
        ? db().from('lease_transfers').update(row).eq('listing_id', existing.listing_id)
        : db().from('lease_transfers').update(row).eq('id', existing.id);
      var up = await upQuery.select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    row.listing_id = listingId;
    row.detail_slug = String(listingId);
    row.sort_order = listingId;
    row.detail_json = mergeLeaseTransferDetailJson({}, savePayload, thumb);
    var ins = await db().from('lease_transfers').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deleteLeaseTransfer(carId) {
    var row = await findLeaseTransferRow(carId);
    if (!row) throw new Error('매물을 찾을 수 없습니다.');
    var res = await db().from('lease_transfers').delete().eq('id', row.id);
    if (res.error) throw res.error;
    return { soft: false };
  }

  async function syncSwautopiaUsedCars(onProgress, options) {
    var Sync = window.SwautopiaSync;
    if (!Sync) throw new Error('SwautopiaSync 모듈이 로드되지 않았습니다.');
    var opts = options || {};
    var shouldCancel = opts.shouldCancel || function () { return false; };
    var testMode = !!opts.testMode;
    var limit = parseInt(opts.limit, 10) || 0;
    var listingIdFilter = opts.listingId != null ? parseInt(opts.listingId, 10) : null;
    var skipDeactivate = testMode || !!opts.skipDeactivate;
    var forcePhotos = testMode || !!opts.forcePhotos;
    var syncMode = testMode ? 'test' : 'manual';
    var started = Date.now();
    var startedAt = new Date(started).toISOString();
    var logId = null;
    var diag = {
      phase: 'init',
      api_url: Sync.getCarsApiUrl ? Sync.getCarsApiUrl() : '',
      test_mode: testMode,
      listing_id: listingIdFilter || null
    };

    try {
      var logIns = await db().from('used_car_sync_logs').insert([{
        source: 'swautopia',
        sync_mode: syncMode,
        ok: false,
        msg: testMode ? '테스트 진행 중' : '진행 중',
        diag: diag,
        started_at: startedAt
      }]).select('id').single();
      if (!logIns.error && logIns.data) logId = logIns.data.id;
    } catch (_) { /* 로그 테이블 미생성 시 동기화는 계속 */ }

    try {
      var cars = await Sync.fetchAllCars();
      diag.phase = 'fetch';
      diag.cars_fetched = cars.length;
      var rows = cars.map(function (c) { return Sync.mapCarToRow(c); });
      var activeIds = rows.map(function (r) { return r.listing_id; });
      var upserted = 0;
      var photosUploaded = 0;
      var photosFailed = 0;
      var photosSkipped = 0;
      var carPhotoTally = { carsPhotoOk: 0, carsPhotoFail: 0, failedListingIds: [] };
      var existingMap = {};
      var hiddenIds = {};

      if (onProgress) onProgress({ phase: 'fetch', count: rows.length });

      var existingRes = await db().from('used_cars')
        .select('listing_id,thumb_url,detail_json,photo_count,is_active')
        .eq('sync_source', 'swautopia');
      if (existingRes.error) throw existingRes.error;
      (existingRes.data || []).forEach(function (r) {
        existingMap[r.listing_id] = r;
        if (isAdminHiddenCar(r)) hiddenIds[r.listing_id] = true;
      });

      rows = rows.filter(function (r) { return !hiddenIds[r.listing_id]; });

      if (listingIdFilter) {
        rows = rows.filter(function (r) { return r.listing_id === listingIdFilter; });
        if (!rows.length) throw new Error('swautopia listing_id ' + listingIdFilter + ' 매물을 찾을 수 없습니다.');
      } else if (testMode) {
        rows = rows.slice(0, 1);
      } else if (limit > 0) {
        rows = rows.slice(0, limit);
      }

      activeIds = rows.map(function (r) { return r.listing_id; });
      diag.cars_to_sync = rows.length;

      for (var c = 0; c < rows.length; c++) {
        if (shouldCancel()) throw new Error('사용자 중지');

        if (onProgress) {
          onProgress({ phase: 'image', carIndex: c + 1, carTotal: rows.length, name: rows[c].name });
        }

        var prev = existingMap[rows[c].listing_id];
        var prevPhotos = (prev && prev.detail_json && prev.detail_json.photos) || [];
        if (!forcePhotos && prevPhotos.length && prevPhotos.every(isPurpleStoredCarPhoto)) {
          rows[c].detail_json.photos = prevPhotos;
          rows[c].thumb_url = isPurpleStoredCarPhoto(prev.thumb_url) ? prev.thumb_url : prevPhotos[0];
          rows[c].photo_count = prevPhotos.length;
          photosSkipped += prevPhotos.length;
        } else {
          var processed = await processSwautopiaRowPhotos(rows[c], function (p) {
            if (onProgress) {
              onProgress({
                phase: 'image',
                carIndex: c + 1,
                carTotal: rows.length,
                name: rows[c].name,
                photoIndex: p.photoIndex,
                photoTotal: p.photoTotal
              });
            }
          }, shouldCancel, forcePhotos);
          rows[c] = processed.row;
          photosUploaded += processed.stats.uploaded;
          photosFailed += processed.stats.failed;
          photosSkipped += processed.stats.skipped;
          if (processed.stats.lastError) diag.last_photo_error = processed.stats.lastError;
        }

        tallyCarPhotoSync(rows[c], carPhotoTally);
      }

      diag.cars_photo_ok = carPhotoTally.carsPhotoOk;
      diag.cars_photo_fail = carPhotoTally.carsPhotoFail;
      diag.failed_listing_ids = carPhotoTally.failedListingIds || [];

      if (shouldCancel()) throw new Error('사용자 중지');

      if (onProgress) onProgress({ phase: 'save', count: rows.length });
      diag.phase = 'save';
      diag.photos_uploaded = photosUploaded;
      diag.photos_failed = photosFailed;
      diag.photos_skipped = photosSkipped;

      for (var i = 0; i < rows.length; i += 40) {
        var batch = rows.slice(i, i + 40);
        var up = await db().from('used_cars').upsert(batch, { onConflict: 'listing_id' });
        if (up.error) throw up.error;
        upserted += batch.length;
      }

      var deactivate = [];
      if (!skipDeactivate) {
        var ex = await db().from('used_cars').select('listing_id').eq('sync_source', 'swautopia');
        if (ex.error) throw ex.error;
        var allActiveIds = cars.map(function (c) { return c.id; }).filter(function (id) {
          return !hiddenIds[id];
        });
        deactivate = (ex.data || []).map(function (r) { return r.listing_id; }).filter(function (id) {
          return allActiveIds.indexOf(id) < 0;
        });
        if (deactivate.length) {
          var de = await db().from('used_cars').update({ is_active: false }).in('listing_id', deactivate);
          if (de.error) throw de.error;
        }
      }

      var needsPhotos = rows.some(rowNeedsPhotoUpload);
      var storageOk = rows.length > 0 && rows.every(rowHasStorageThumb);
      var ok = true;
      var msg = '완료';

      if (testMode) {
        ok = photosUploaded > 0 && storageOk;
        msg = ok
          ? '테스트 성공 — Storage ' + photosUploaded + '장, thumb: ' + (rows[0] && rows[0].thumb_url ? 'OK' : '없음')
          : '테스트 실패 — Storage 업로드 ' + photosUploaded + '장, 실패 ' + photosFailed + '장';
        if (rows[0]) diag.sample_thumb_url = rows[0].thumb_url;
      } else if (needsPhotos && photosUploaded === 0 && photosSkipped === 0) {
        ok = false;
        msg = '사진 Storage 업로드 0장 — swautopia URL만 저장됨';
      } else if (photosFailed > 0 && photosUploaded === 0) {
        ok = false;
        msg = '사진 업로드 전부 실패 (' + photosFailed + '장)';
      } else if (carPhotoTally.carsPhotoFail > 0) {
        msg = '완료 — 사진 OK ' + carPhotoTally.carsPhotoOk + ' / 실패 ' + carPhotoTally.carsPhotoFail;
      }

      var result = {
        count: upserted,
        deactivated: deactivate.length,
        photosUploaded: photosUploaded,
        photosFailed: photosFailed,
        photosSkipped: photosSkipped,
        ok: ok,
        msg: msg,
        testMode: testMode,
        sampleListingId: rows[0] ? rows[0].listing_id : null,
        sampleThumbUrl: rows[0] ? rows[0].thumb_url : '',
        lastError: diag.last_photo_error || ''
      };

      if (logId) {
        await db().from('used_car_sync_logs').update({
          ok: ok,
          msg: msg,
          diag: diag,
          cars_upserted: upserted,
          cars_deactivated: deactivate.length,
          photos_processed: photosUploaded,
          duration_ms: Date.now() - started,
          ended_at: new Date().toISOString()
        }).eq('id', logId);
      }
      if (!ok && !testMode) throw new Error(msg);
      return result;
    } catch (err) {
      var errMsg = err.message || String(err);
      if (logId) {
        await db().from('used_car_sync_logs').update({
          ok: false,
          msg: errMsg,
          diag: Object.assign({}, diag, { error: errMsg }),
          duration_ms: Date.now() - started,
          ended_at: new Date().toISOString()
        }).eq('id', logId);
      } else {
        try {
          await db().from('used_car_sync_logs').insert([{
            source: 'swautopia',
            sync_mode: syncMode,
            ok: false,
            msg: errMsg,
            diag: Object.assign({}, diag, { error: errMsg }),
            duration_ms: Date.now() - started,
            started_at: startedAt,
            ended_at: new Date().toISOString()
          }]);
        } catch (_) { /* ignore */ }
      }
      throw err;
    }
  }

  /* ---------- Lease ---------- */
  async function listLeaseBrands() {
    var res = await db().from('lease_brands').select('*').order('sort_order', { ascending: true });
    if (res.error) throw res.error;
    var rows = (res.data || []).slice().sort(function (a, b) {
      var oa = a.origin === 'import' ? 1 : 0;
      var ob = b.origin === 'import' ? 1 : 0;
      if (oa !== ob) return oa - ob;
      return (a.sort_order || 0) - (b.sort_order || 0);
    });
    return rows.map(function (r) {
      return {
        id: r.slug,
        dbId: r.id,
        name: r.name,
        origin: r.origin,
        logo: r.logo_url,
        ksBrandId: r.ks_brand_id != null ? parseInt(r.ks_brand_id, 10) : null,
        syncSource: r.sync_source || '',
        models: []
      };
    });
  }

  async function listLeaseModels(brandDbId) {
    var res = await db().from('lease_models')
      .select('*')
      .eq('brand_id', brandDbId)
      .order('sort_order', { ascending: true });
    if (res.error) throw res.error;
    return (res.data || []).map(function (r) {
      return {
        id: r.slug,
        dbId: r.id,
        name: r.name,
        priceFrom: r.price_from,
        priceTo: r.price_to,
        img: r.img_url,
        config: r.config_json || {}
      };
    });
  }

  async function saveLeaseBrand(payload, editingDbId) {
    if (!payload.name || !payload.slug) throw new Error('브랜드명과 slug는 필수입니다.');
    var row = {
      slug: payload.slug,
      name: payload.name,
      origin: payload.origin || 'domestic',
      logo_url: payload.logo || '',
      is_active: true
    };
    if (editingDbId) {
      var up = await db().from('lease_brands').update(row).eq('id', editingDbId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    row.sort_order = Date.now() % 100000;
    row.sync_source = 'manual';
    var ins = await db().from('lease_brands').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function saveLeaseModel(brandDbId, payload, editingDbId) {
    if (!payload.name || !payload.slug) throw new Error('모델명과 slug는 필수입니다.');
    var row = {
      brand_id: brandDbId,
      slug: payload.slug,
      name: payload.name,
      price_from: payload.priceFrom || '',
      price_to: payload.priceTo || '',
      img_url: payload.img || '',
      is_active: true
    };
    if (editingDbId) {
      var up = await db().from('lease_models').update(row).eq('id', editingDbId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    row.sort_order = Date.now() % 100000;
    row.sync_source = 'manual';
    var ins = await db().from('lease_models').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deleteLeaseModel(modelDbId) {
    var res = await db().from('lease_models').delete().eq('id', modelDbId);
    if (res.error) throw res.error;
  }

  async function syncKsLease(country, onProgress, options) {
    var Sync = window.KsLeaseSync;
    if (!Sync) throw new Error('KsLeaseSync 모듈이 로드되지 않았습니다.');
    if (country !== 'domestic' && country !== 'import') {
      throw new Error('country는 domestic 또는 import 입니다.');
    }
    var opts = options || {};
    return Sync.runSync(db(), country, {
      resume: !!opts.resume,
      resumeState: opts.resumeState || null,
      brandIds: opts.brandIds || [],
      resumeLogId: opts.resumeLogId || null,
      onProgress: onProgress || function () {}
    });
  }

  async function getLeaseSyncLog(logId) {
    var res = await db().from('lease_sync_logs').select('*').eq('id', logId).maybeSingle();
    if (res.error) throw res.error;
    return res.data;
  }

  async function listLeaseSyncLogs(country, limit) {
    var q = db().from('lease_sync_logs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(limit || 10);
    if (country) q = q.eq('country', country);
    var res = await q;
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function getLatestLeaseSyncLog(country) {
    var rows = await listLeaseSyncLogs(country, 1);
    return rows[0] || null;
  }

  async function listUsedCarSyncLogs(limit) {
    var res = await db().from('used_car_sync_logs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(limit || 10);
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function getUsedCarSyncLog(logId) {
    var res = await db().from('used_car_sync_logs').select('*').eq('id', logId).maybeSingle();
    if (res.error) throw res.error;
    return res.data;
  }

  async function getLatestUsedCarSyncLog() {
    var rows = await listUsedCarSyncLogs(1);
    return rows[0] || null;
  }

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function mapInquiryRow(r) {
    var ct = String(r.consult_type || '').trim();
    var consultTypeLabel = '리스·렌트';
    if (ct === 'paid_transfer') consultTypeLabel = '완납승계';
    else if (ct === 'used_car') consultTypeLabel = '중고차';
    else if (ct && ct !== 'lease_rent') consultTypeLabel = ct;
    return {
      id: r.id,
      date: fmtDate(r.created_at),
      time: fmtTime(r.created_at),
      brand: r.brand || r.car_type || '',
      consultType: ct || 'lease_rent',
      consultTypeLabel: consultTypeLabel,
      usageMethod: r.usage_method || r.message || '',
      name: r.name,
      phone: r.phone,
      isRead: !!r.is_read
    };
  }

  async function listInquiries() {
    var res = await db().from('inquiries').select('*').order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return (res.data || []).map(mapInquiryRow);
  }

  async function countUnreadInquiries() {
    var res = await db().from('inquiries').select('id', { count: 'exact', head: true }).eq('is_read', false);
    if (res.error) throw res.error;
    return res.count || 0;
  }

  async function countTotalInquiries() {
    var res = await db().from('inquiries').select('id', { count: 'exact', head: true });
    if (res.error) throw res.error;
    return res.count || 0;
  }

  async function markAllInquiriesRead() {
    var res = await db().from('inquiries').update({ is_read: true }).eq('is_read', false);
    if (res.error) throw res.error;
  }

  async function deleteInquiries(ids) {
    if (!ids || !ids.length) return;
    var res = await db().from('inquiries').delete().in('id', ids);
    if (res.error) throw res.error;
  }

  function mapLeaseQuoteRow(r) {
    return {
      id: r.id,
      date: fmtDate(r.created_at),
      time: fmtTime(r.created_at),
      name: r.name,
      phone: r.phone,
      origin: r.origin || 'domestic',
      originLabel: r.origin === 'import' ? '수입차' : '국산차',
      brandName: r.brand_name || '',
      modelName: r.model_name || '',
      quote: r.quote_json || {},
      isRead: !!r.is_read,
      createdAt: r.created_at
    };
  }

  async function listLeaseQuotes() {
    var res = await db().from('lease_quotes').select('*').order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return (res.data || []).map(mapLeaseQuoteRow);
  }

  async function countUnreadLeaseQuotes() {
    var res = await db().from('lease_quotes').select('id', { count: 'exact', head: true }).eq('is_read', false);
    if (res.error) throw res.error;
    return res.count || 0;
  }

  async function markAllLeaseQuotesRead() {
    var res = await db().from('lease_quotes').update({ is_read: true }).eq('is_read', false);
    if (res.error) throw res.error;
  }

  async function deleteLeaseQuotes(ids) {
    if (!ids || !ids.length) return;
    var res = await db().from('lease_quotes').delete().in('id', ids);
    if (res.error) throw res.error;
  }

  function mapUsedCarInquiryRow(r) {
    return {
      id: r.id,
      date: fmtDate(r.created_at),
      time: fmtTime(r.created_at),
      name: r.name,
      phone: r.phone,
      listingId: r.listing_id,
      brand: r.brand || '',
      vehicleName: r.vehicle_name || '',
      productTitle: r.product_title || '',
      price: r.price || 0,
      thumbUrl: r.thumb_url || '',
      detailUrl: r.detail_url || '',
      vehicle: r.vehicle_json || {},
      isRead: !!r.is_read,
      createdAt: r.created_at
    };
  }

  async function listUsedCarInquiries() {
    var res = await db().from('used_car_inquiries').select('*').order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return (res.data || []).map(mapUsedCarInquiryRow);
  }

  async function countUnreadUsedCarInquiries() {
    var res = await db().from('used_car_inquiries').select('id', { count: 'exact', head: true }).eq('is_read', false);
    if (res.error) throw res.error;
    return res.count || 0;
  }

  async function markAllUsedCarInquiriesRead() {
    var res = await db().from('used_car_inquiries').update({ is_read: true }).eq('is_read', false);
    if (res.error) throw res.error;
  }

  async function deleteUsedCarInquiries(ids) {
    if (!ids || !ids.length) return;
    var res = await db().from('used_car_inquiries').delete().in('id', ids);
    if (res.error) throw res.error;
  }

  function mapLeaseCalculatorInquiryRow(r) {
    return {
      id: r.id,
      date: fmtDate(r.created_at),
      time: fmtTime(r.created_at),
      name: r.name,
      phone: r.phone,
      calc: r.calc_json || {},
      isRead: !!r.is_read,
      createdAt: r.created_at
    };
  }

  async function listLeaseCalculatorInquiries() {
    var res = await db().from('lease_calculator_inquiries').select('*').order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return (res.data || []).map(mapLeaseCalculatorInquiryRow);
  }

  async function countUnreadLeaseCalculatorInquiries() {
    var res = await db().from('lease_calculator_inquiries').select('id', { count: 'exact', head: true }).eq('is_read', false);
    if (res.error) throw res.error;
    return res.count || 0;
  }

  async function markAllLeaseCalculatorInquiriesRead() {
    var res = await db().from('lease_calculator_inquiries').update({ is_read: true }).eq('is_read', false);
    if (res.error) throw res.error;
  }

  async function deleteLeaseCalculatorInquiries(ids) {
    if (!ids || !ids.length) return;
    var res = await db().from('lease_calculator_inquiries').delete().in('id', ids);
    if (res.error) throw res.error;
  }

  async function getSeoSettings() {
    var res = await db().from('seo_settings').select('*').eq('id', 1).maybeSingle();
    if (res.error) throw res.error;
    return res.data;
  }

  function normalizeSeoVerificationValue(raw, provider) {
    var label = provider === 'naver' ? '네이버 서치어드바이저' : 'Google Search Console';
    var s = String(raw || '').trim();
    if (!s) return '';
    if (/\.htm(l)?$/i.test(s)) {
      throw new Error(label + '는 「HTML 태그」 방식 content 값만 입력하세요. (.htm 파일명은 HTML 파일 업로드 방식입니다)');
    }
    var metaMatch = s.match(/content\s*=\s*["']([^"']+)["']/i);
    if (metaMatch) return metaMatch[1].trim();
    if (/<meta/i.test(s)) {
      throw new Error(label + ' meta 태그에서 content 값을 찾지 못했습니다. content="..." 안의 코드만 입력하세요.');
    }
    return s.replace(/[<>"']/g, '').trim();
  }

  async function saveSeoSettings(payload) {
    var row = {
      id: 1,
      site_name: payload.site_name || '퍼플오토',
      site_url: payload.site_url || 'https://purpleauto.co.kr',
      default_description: payload.default_description || '',
      og_image_url: payload.og_image_url || '',
      google_verification: normalizeSeoVerificationValue(payload.google_verification, 'google'),
      naver_verification: normalizeSeoVerificationValue(payload.naver_verification, 'naver'),
      robots_extra: payload.robots_extra || '',
      updated_at: new Date().toISOString()
    };
    var res = await db().from('seo_settings').upsert(row, { onConflict: 'id' });
    if (res.error) throw res.error;
  }

  var FLOAT_CONSULT_DEFAULTS = {
    is_enabled: true,
    phone_number: '1555-6362',
    kakao_url: 'https://pf.kakao.com/_vyvHG/chat',
    tel_label: '유선상담',
    kakao_label: '카카오상담',
    main_label: '상담',
    bottom_offset_mobile: 78,
    bottom_offset_desktop: 28
  };

  function normalizeFloatConsultKakaoUrl(url) {
    var s = String(url || '').trim();
    if (!s) return FLOAT_CONSULT_DEFAULTS.kakao_url;
    var m = s.match(/pf\.kakao\.com\/[^/?#]+(?:\/chat)?/i);
    if (m) {
      var path = m[0];
      if (path.indexOf('/chat') < 0) path += '/chat';
      return 'https://' + path.replace(/^https?:\/\//i, '');
    }
    return s;
  }

  async function getFloatConsultSettings() {
    var res = await db().from('float_consult_settings').select('*').eq('id', 1).maybeSingle();
    if (res.error) throw res.error;
    return Object.assign({}, FLOAT_CONSULT_DEFAULTS, res.data || {});
  }

  async function saveFloatConsultSettings(payload) {
    var row = {
      id: 1,
      is_enabled: payload.is_enabled !== false,
      phone_number: String(payload.phone_number || FLOAT_CONSULT_DEFAULTS.phone_number).trim(),
      kakao_url: normalizeFloatConsultKakaoUrl(payload.kakao_url),
      tel_label: String(payload.tel_label || FLOAT_CONSULT_DEFAULTS.tel_label).trim(),
      kakao_label: String(payload.kakao_label || FLOAT_CONSULT_DEFAULTS.kakao_label).trim(),
      main_label: String(payload.main_label || FLOAT_CONSULT_DEFAULTS.main_label).trim(),
      bottom_offset_mobile: FLOAT_CONSULT_DEFAULTS.bottom_offset_mobile,
      bottom_offset_desktop: FLOAT_CONSULT_DEFAULTS.bottom_offset_desktop,
      updated_at: new Date().toISOString()
    };
    var res = await db().from('float_consult_settings').upsert(row, { onConflict: 'id' });
    if (res.error) throw res.error;
    return row;
  }

  var FOOTER_DEFAULTS = {
    terms_of_service: '',
    privacy_policy: '',
    disclaimer_text:
      '금융상품 상담은 등록된 금융상품판매대리 · 중개업자가 진행합니다. ' +
      '금융상품판매대리 · 중개업자 성명 및 등록번호 소속 법인(또는 제휴 법인) ' +
      '계약 체결 권한은 금융회사에 있으며, 당사는 금융상품판매대리 · 중개업자로서 모집 업무',
    certificate_url: '',
    certificate_mime: '',
    company_info:
      '퍼플오토 | 오토리스&장기렌트 승계매입전문업체\n' +
      '대표 : 이호준 | 주소 : 경기도 용인시 기흥구 강남서로9, 7층 703호\n' +
      '사업자등록번호 : 885-68-00449\n' +
      '대표번호 : 1555-6362 | 평일 09:00~18:00',
    nav_labels: {
      '/': '신차·리스·렌트',
      '/used-cars': '중고차 매물',
      '/lease-transfers': '일반승계 매물',
      '/lease-calculator': '계산기',
      '/parts-register': '수입차부품',
      '/partners': '제휴업체',
      '/reviews': '후기관리',
      '/reviews-youtube': '퍼플오토 유튜브'
    },
    label_terms: '이용약관',
    label_privacy: '개인정보처리방침',
    label_certificate: '금융상품판매대리 · 중개업자 등록증'
  };

  function normalizeFooterDisclaimer(text) {
    return String(text || FOOTER_DEFAULTS.disclaimer_text).replace(/\s+/g, ' ').trim() || FOOTER_DEFAULTS.disclaimer_text;
  }

  function normalizeFooterCompanyInfo(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(function (line) { return line.replace(/\s+$/g, ''); })
      .join('\n')
      .replace(/^\n+|\n+$/g, '');
  }

  function normalizeFooterNavLabels(raw) {
    var out = {};
    var src = raw && typeof raw === 'object' ? raw : {};
    Object.keys(FOOTER_DEFAULTS.nav_labels).forEach(function (href) {
      var v = String(src[href] == null ? '' : src[href]).trim();
      out[href] = v || FOOTER_DEFAULTS.nav_labels[href];
    });
    return out;
  }

  function normalizeFooterLabel(text, key) {
    return String(text == null ? '' : text).trim() || FOOTER_DEFAULTS[key];
  }

  async function getFooterSettings() {
    var res = await db().from('footer_settings').select('*').eq('id', 1).maybeSingle();
    if (res.error) throw res.error;
    var merged = Object.assign({}, FOOTER_DEFAULTS, res.data || {});
    merged.disclaimer_text = normalizeFooterDisclaimer(merged.disclaimer_text);
    merged.company_info = normalizeFooterCompanyInfo(merged.company_info);
    merged.nav_labels = normalizeFooterNavLabels(merged.nav_labels);
    merged.label_terms = normalizeFooterLabel(merged.label_terms, 'label_terms');
    merged.label_privacy = normalizeFooterLabel(merged.label_privacy, 'label_privacy');
    merged.label_certificate = normalizeFooterLabel(merged.label_certificate, 'label_certificate');
    return merged;
  }

  async function saveFooterSettings(payload) {
    var row = {
      id: 1,
      terms_of_service: String(payload.terms_of_service || '').trim(),
      privacy_policy: String(payload.privacy_policy || '').trim(),
      disclaimer_text: normalizeFooterDisclaimer(payload.disclaimer_text),
      certificate_url: String(payload.certificate_url || '').trim(),
      certificate_mime: String(payload.certificate_mime || '').trim(),
      company_info: normalizeFooterCompanyInfo(payload.company_info),
      nav_labels: normalizeFooterNavLabels(payload.nav_labels),
      label_terms: normalizeFooterLabel(payload.label_terms, 'label_terms'),
      label_privacy: normalizeFooterLabel(payload.label_privacy, 'label_privacy'),
      label_certificate: normalizeFooterLabel(payload.label_certificate, 'label_certificate'),
      updated_at: new Date().toISOString()
    };
    var res = await db().from('footer_settings').upsert(row, { onConflict: 'id' });
    if (res.error) {
      var msg = String(res.error.message || '');
      if (/company_info|nav_labels|label_terms|label_privacy|label_certificate/.test(msg)) {
        var legacyRow = {
          id: 1,
          terms_of_service: row.terms_of_service,
          privacy_policy: row.privacy_policy,
          disclaimer_text: row.disclaimer_text,
          certificate_url: row.certificate_url,
          certificate_mime: row.certificate_mime,
          updated_at: row.updated_at
        };
        var legacyRes = await db().from('footer_settings').upsert(legacyRow, { onConflict: 'id' });
        if (legacyRes.error) throw legacyRes.error;
        throw new Error('약관 · 개인정보 · 고지문 · 등록증은 저장됐지만, 회사정보(주소) · 메뉴 이름은 DB 업데이트 전이라 저장되지 않았습니다. supabase/migration-footer-settings.sql 실행이 필요합니다.');
      }
      throw res.error;
    }
    return row;
  }

  var PAID_TRANSFER_DEFAULTS = {
    eyebrow: 'About',
    headline_line1: '불편하고 비합리적인',
    headline_accent: '리스or장기렌트 매각 서비스',
    headline_line3: '혁신하기 위해 출발했습니다.',
    sub_copy: '리스나 렌트 중도해지 위약금이 너무 많다고?\n인증되지 않은 업체의 불합리한 감가가 고민이라면?\n퍼플오토와 함께해요!',
    cards: [
      { desc: '오직 고객님만을 위한 1:1 다이렉트 승계담당자 배정 후 모든 업무를 대행해드립니다.', title_main: '승계대행', title_accent: '시스템' },
      { desc: '중도해지 시 발생되는 위약금(패널티) 때문에 걱정이라면??', title_main: '비교견적', title_accent: '서비스' },
      { desc: '전국 12개의 제휴업체와 함께 전국 어디서든 편하게 차량검수를 받을 수 있습니다.', title_main: '방문검수', title_accent: '시스템' }
    ],
    cta_label: '매각 상담신청하기',
    cta_url: '',
    cta_new_tab: false
  };

  function normalizePaidTransferContent(raw) {
    if (window.PurplePaidTransferPage && typeof window.PurplePaidTransferPage.mergeContent === 'function') {
      return window.PurplePaidTransferPage.mergeContent(raw);
    }
    var c = Object.assign({}, PAID_TRANSFER_DEFAULTS, raw || {});
    if (!Array.isArray(c.cards) || !c.cards.length) {
      c.cards = PAID_TRANSFER_DEFAULTS.cards.map(function (x) { return Object.assign({}, x); });
    } else {
      c.cards = c.cards.slice(0, 3).map(function (card, i) {
        return Object.assign({}, PAID_TRANSFER_DEFAULTS.cards[i] || PAID_TRANSFER_DEFAULTS.cards[0], card || {});
      });
      while (c.cards.length < 3) {
        c.cards.push(Object.assign({}, PAID_TRANSFER_DEFAULTS.cards[c.cards.length] || PAID_TRANSFER_DEFAULTS.cards[0]));
      }
    }
    c.cta_new_tab = !!c.cta_new_tab;
    // paid-transfer-page.js 미로드 시에도 bottom 이미지가 저장/로드에서 빠지지 않게 유지
    if (raw && raw.bottom && typeof raw.bottom === 'object') {
      c.bottom = raw.bottom;
    }
    return c;
  }

  async function getPaidTransferPage() {
    var res = await db().from('paid_transfer_page').select('*').eq('id', 1).maybeSingle();
    if (res.error) throw res.error;
    var content = normalizePaidTransferContent(res.data && res.data.content_json ? res.data.content_json : null);
    return {
      id: 1,
      content_json: content,
      updated_at: (res.data && res.data.updated_at) || null
    };
  }

  async function savePaidTransferPage(contentJson) {
    var content = normalizePaidTransferContent(contentJson);
    var row = {
      id: 1,
      content_json: content,
      updated_at: new Date().toISOString()
    };
    var res = await db().from('paid_transfer_page').upsert(row, { onConflict: 'id' });
    if (res.error) throw res.error;
    return row;
  }

  async function uploadFooterCertificate(file) {
    if (!file) throw new Error('파일을 선택하세요.');
    var allowed = ['image/jpeg', 'image/png', 'application/pdf'];
    if (allowed.indexOf(file.type) === -1) throw new Error('jpg, png, pdf만 업로드 가능합니다.');
    if (file.size > 10 * 1024 * 1024) throw new Error('파일 크기는 10MB 이하여야 합니다.');

    var ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    var name = 'footer/certificate-' + Date.now() + '.' + ext;
    var res = await db().storage.from('purple-uploads').upload(name, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'application/octet-stream'
    });
    if (res.error) throw res.error;
    return { url: storagePublicUrl(name), mime: file.type || '' };
  }

  async function getTimeSaleSettings() {
    var res = await db().from('time_sale_settings').select('*').eq('id', 1).maybeSingle();
    if (res.error) throw res.error;
    return { is_visible: !!(res.data && res.data.is_visible), updated_at: res.data ? res.data.updated_at : null };
  }

  async function saveTimeSaleSettings(payload) {
    var row = {
      id: 1,
      is_visible: !!payload.is_visible,
      updated_at: new Date().toISOString()
    };
    var res = await db().from('time_sale_settings').upsert(row, { onConflict: 'id' });
    if (res.error) throw res.error;
    return row;
  }

  var SITE_VISIBILITY_MIGRATION_MSG = 'DB 설정 테이블이 아직 없습니다. Supabase SQL Editor에서 supabase/migration-site-visibility.sql 을 먼저 실행해 주세요.';

  function isMissingTableError(err) {
    var msg = String((err && (err.message || err.details)) || '');
    var code = String((err && err.code) || '');
    return code === '42P01' || code === 'PGRST205' || (/site_visibility_settings/.test(msg) && /exist|find|schema cache/i.test(msg));
  }

  async function getSiteVisibilitySettings() {
    var res = await db().from('site_visibility_settings').select('*').eq('id', 1).maybeSingle();
    if (res.error) {
      if (isMissingTableError(res.error)) throw new Error(SITE_VISIBILITY_MIGRATION_MSG);
      throw res.error;
    }
    return {
      used_car_visible: !(res.data && res.data.used_car_visible === false),
      updated_at: res.data ? res.data.updated_at : null
    };
  }

  async function saveSiteVisibilitySettings(payload) {
    var row = {
      id: 1,
      used_car_visible: !!payload.used_car_visible,
      updated_at: new Date().toISOString()
    };
    var res = await db().from('site_visibility_settings').upsert(row, { onConflict: 'id' });
    if (res.error) {
      if (isMissingTableError(res.error)) throw new Error(SITE_VISIBILITY_MIGRATION_MSG);
      throw res.error;
    }
    return row;
  }

  /** 사이트맵용 — 테이블이 없거나 오류면 노출(true)로 간주 */
  async function isUsedCarVisibleForSitemap() {
    try {
      var s = await getSiteVisibilitySettings();
      return s.used_car_visible;
    } catch (e) {
      console.warn('[sitemap] site visibility check skipped:', e && e.message ? e.message : e);
      return true;
    }
  }

  var SEO_PATCH_REQUEST_PATH = 'seo/patch-request.json';

  async function queueStaticSeoPatch() {
    var body = JSON.stringify({ requested_at: new Date().toISOString() });
    var blob = new Blob([body], { type: 'text/plain' });
    var res = await db().storage.from('purple-uploads').upload(SEO_PATCH_REQUEST_PATH, blob, {
      cacheControl: '60',
      upsert: true,
      contentType: 'text/plain'
    });
    if (res.error) {
      console.warn('[SEO] patch-request upload skipped:', res.error.message || res.error);
      return { queued: false, reason: res.error.message || String(res.error) };
    }
    return { queued: true };
  }

  async function listSeoPageMeta() {
    var res = await db().from('seo_page_meta').select('*').order('sitemap_priority', { ascending: false });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function saveSeoPageMetaRows(rows) {
    if (!rows || !rows.length) return;
    var res = await db().from('seo_page_meta').upsert(rows, { onConflict: 'page_path' });
    if (res.error) throw res.error;
  }

  var SITEMAP_STORAGE_PATH = 'seo/sitemap.xml';

  function kstDateStr(d) {
    var dt = d || new Date();
    return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  }

  async function fetchAnalytics(opts) {
    var from = opts.from;
    var to = opts.to;
    if (!from || !to) throw new Error('조회 기간이 필요합니다.');
    var client = db();
    var periodRes = await client.rpc('get_analytics_period_stats', { p_from: from, p_to: to });
    if (periodRes.error) throw periodRes.error;
    var dailyRes = await client.rpc('get_analytics_daily_stats', { p_from: from, p_to: to });
    if (dailyRes.error) throw dailyRes.error;
    var monthlyRes = await client.rpc('get_analytics_monthly_stats', { p_from: from, p_to: to });
    if (monthlyRes.error) throw monthlyRes.error;
    var today = kstDateStr();
    var todayRow = null;
    (dailyRes.data || []).forEach(function (r) {
      if (String(r.stat_date).slice(0, 10) === today) todayRow = r;
    });
    return {
      range: { from: from, to: to },
      summary: (periodRes.data && periodRes.data[0]) || null,
      today: todayRow,
      daily: dailyRes.data || [],
      monthly: monthlyRes.data || []
    };
  }

  async function generateSitemap() {
    var settings = await getSeoSettings();
    var siteUrl = (settings && settings.site_url) ? settings.site_url : 'https://purpleauto.co.kr';
    var builder = window.SitemapBuilder;
    if (!builder) throw new Error('sitemap-builder.js를 불러오지 못했습니다.');

    var pageMetaRes = await db().from('seo_page_meta')
      .select('page_path,sitemap_priority,sitemap_changefreq,noindex')
      .order('sitemap_priority', { ascending: false });
    if (pageMetaRes.error) throw pageMetaRes.error;

    var reviewsRes = await db().from('customer_reviews')
      .select('listing_id,id,updated_at,published_at,created_at')
      .eq('is_active', true)
      .order('listing_id', { ascending: true });
    if (reviewsRes.error) throw reviewsRes.error;

    var carsRes = await db().from('used_cars')
      .select('listing_id,id,updated_at,created_at')
      .eq('is_active', true)
      .order('listing_id', { ascending: true });
    if (carsRes.error) throw carsRes.error;

    var partsRes = await db().from('parts')
      .select('listing_id,id,updated_at,created_at')
      .eq('is_active', true)
      .order('listing_id', { ascending: true });
    if (partsRes.error) throw partsRes.error;

    var usedCarVisible = await isUsedCarVisibleForSitemap();

    var xml = await builder.buildXml({
      siteUrl: siteUrl,
      hideUsedCars: !usedCarVisible,
      pageMeta: pageMetaRes.data || [],
      reviews: reviewsRes.data || [],
      usedCars: carsRes.data || [],
      parts: partsRes.data || []
    });
    var count = builder.urlCount(xml);
    var blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    var uploadRes = await db().storage.from('purple-uploads').upload(SITEMAP_STORAGE_PATH, blob, {
      cacheControl: '60',
      upsert: true,
      contentType: 'application/xml'
    });
    if (uploadRes.error) {
      if (uploadRes.error.message && /mime|type/i.test(uploadRes.error.message)) {
        throw new Error('Storage MIME 제한 — Supabase SQL Editor에서 migration-sitemap-storage.sql 실행 후 다시 시도하세요.');
      }
      throw uploadRes.error;
    }

    return {
      count: count,
      usedCarsHidden: !usedCarVisible,
      storageUrl: storagePublicUrl(SITEMAP_STORAGE_PATH),
      liveUrl: siteUrl.replace(/\/$/, '') + '/sitemap.xml'
    };
  }

  var HERO_MAX_SLIDES = 4;

  function sanitizeHeroHtmlContent(html) {
    return String(html || '')
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }

  function normalizeHeroCtaZone(zone) {
    var legacy = {
      'top-left': '1', top: '3', 'top-right': '5',
      left: '6', center: '8', right: '10',
      'bottom-left': '11', bottom: '13', 'bottom-right': '15'
    };
    var z = String(zone || '').trim();
    if (legacy[z]) z = legacy[z];
    var n = parseInt(z, 10);
    if (!isNaN(n) && n >= 1 && n <= 15) return String(n);
    return '11';
  }

  function normalizeHeroLinkUrl(url) {
    return String(url || '').trim().slice(0, 500);
  }

  function normalizeHeroButtonItems(buttons) {
    if (!Array.isArray(buttons)) return [];
    return buttons.map(function (b) {
      return {
        label: String((b && b.label) || '').trim().slice(0, 80),
        href: String((b && b.href) || '#').trim().slice(0, 500) || '#',
        style: (b && b.style) === 'outline' ? 'outline' : 'primary'
      };
    }).filter(function (b) { return b.label; });
  }

  function unpackHeroButtonsState(raw, fallbackLink) {
    var zone = '11';
    var link = normalizeHeroLinkUrl(fallbackLink);
    var items = [];
    var bgMobile = '';
    if (Array.isArray(raw)) {
      items = normalizeHeroButtonItems(raw);
      zone = normalizeHeroCtaZone(raw[0] && raw[0].zone);
      if (!link && raw[0] && raw[0].slide_link) link = normalizeHeroLinkUrl(raw[0].slide_link);
      if (raw[0] && raw[0].bg_image_url_mobile) bgMobile = String(raw[0].bg_image_url_mobile || '').trim();
    } else if (raw && typeof raw === 'object') {
      items = normalizeHeroButtonItems(raw.items || []);
      zone = normalizeHeroCtaZone(raw.zone || (raw.items && raw.items[0] && raw.items[0].zone));
      if (!link) link = normalizeHeroLinkUrl(raw.link_url);
      bgMobile = String(raw.bg_image_url_mobile || '').trim();
    }
    return { zone: zone, link_url: link, items: items, bg_image_url_mobile: bgMobile };
  }

  function packHeroButtonsState(buttons, ctaZone, linkUrl, bgMobile) {
    var zone = normalizeHeroCtaZone(ctaZone);
    var items = normalizeHeroButtonItems(buttons).map(function (b) {
      b.zone = zone;
      return b;
    });
    return {
      v: 3,
      zone: zone,
      link_url: normalizeHeroLinkUrl(linkUrl),
      bg_image_url_mobile: String(bgMobile || '').trim(),
      items: items
    };
  }

  function normalizeHeroButtons(buttons, ctaZone) {
    return unpackHeroButtonsState(buttons).items.map(function (b) {
      b.zone = normalizeHeroCtaZone(ctaZone || b.zone);
      return b;
    });
  }

  async function listHeroSlides() {
    var res = await db().from('hero_slides').select('*')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (res.error) throw res.error;
    return (res.data || []).map(function (row) {
      var packed = unpackHeroButtonsState(row.buttons, row.link_url);
      row.buttons = packed.items;
      row.cta_zone = packed.zone;
      row.link_url = packed.link_url;
      row.bg_image_url_mobile = packed.bg_image_url_mobile;
      return row;
    });
  }

  async function saveHeroSlide(payload, editingId) {
    var countRes = await db().from('hero_slides').select('id', { count: 'exact', head: true });
    if (countRes.error) throw countRes.error;
    var total = countRes.count || 0;
    if (!editingId && total >= HERO_MAX_SLIDES) {
      throw new Error('슬라이드는 최대 ' + HERO_MAX_SLIDES + '개까지 등록할 수 있습니다.');
    }

    var zone = normalizeHeroCtaZone(payload.cta_zone);
    var linkUrl = normalizeHeroLinkUrl(payload.link_url);
    var bgMobile = String(payload.bg_image_url_mobile || '').trim();
    var row = {
      is_enabled: payload.is_enabled !== false,
      slide_type: payload.slide_type === 'html' ? 'html' : 'builder',
      bg_image_url: String(payload.bg_image_url || '').trim(),
      kicker_text: String(payload.kicker_text || '').trim(),
      kicker_font_size: String(payload.kicker_font_size || 'sm').trim(),
      kicker_color: String(payload.kicker_color || '').trim(),
      kicker_align: String(payload.kicker_align || 'left').trim(),
      title_text: String(payload.title_text || '').trim(),
      title_font_size: String(payload.title_font_size || 'lg').trim(),
      title_color: String(payload.title_color || '').trim(),
      title_align: String(payload.title_align || 'left').trim(),
      desc_text: String(payload.desc_text || '').trim(),
      desc_font_size: String(payload.desc_font_size || 'md').trim(),
      desc_color: String(payload.desc_color || '').trim(),
      desc_align: String(payload.desc_align || 'left').trim(),
      buttons: packHeroButtonsState(payload.buttons, zone, linkUrl, bgMobile),
      html_content: sanitizeHeroHtmlContent(payload.html_content),
      overlay_opacity: Math.min(0.85, Math.max(0, parseFloat(payload.overlay_opacity) || 0.35)),
      updated_at: new Date().toISOString()
    };

    if (editingId) {
      var up = await db().from('hero_slides').update(row).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      var packedUp = unpackHeroButtonsState(up.data.buttons, up.data.link_url);
      up.data.buttons = packedUp.items;
      up.data.cta_zone = packedUp.zone;
      up.data.link_url = packedUp.link_url;
      up.data.bg_image_url_mobile = packedUp.bg_image_url_mobile;
      return up.data;
    }

    var maxRes = await db().from('hero_slides').select('sort_order').order('sort_order', { ascending: false }).limit(1);
    if (maxRes.error) throw maxRes.error;
    row.sort_order = ((maxRes.data && maxRes.data[0]) ? maxRes.data[0].sort_order : -1) + 1;

    var ins = await db().from('hero_slides').insert([row]).select().single();
    if (ins.error) throw ins.error;
    var packedIns = unpackHeroButtonsState(ins.data.buttons, ins.data.link_url);
    ins.data.buttons = packedIns.items;
    ins.data.cta_zone = packedIns.zone;
    ins.data.link_url = packedIns.link_url;
    ins.data.bg_image_url_mobile = packedIns.bg_image_url_mobile;
    return ins.data;
  }

  async function deleteHeroSlide(id) {
    var res = await db().from('hero_slides').delete().eq('id', id);
    if (res.error) throw res.error;
  }

  async function swapHeroSlideOrder(idA, idB) {
    var res = await db().from('hero_slides').select('id,sort_order').in('id', [idA, idB]);
    if (res.error) throw res.error;
    var rows = res.data || [];
    if (rows.length !== 2) return;
    var a = rows[0];
    var b = rows[1];
    var upA = await db().from('hero_slides').update({ sort_order: b.sort_order, updated_at: new Date().toISOString() }).eq('id', a.id);
    if (upA.error) throw upA.error;
    var upB = await db().from('hero_slides').update({ sort_order: a.sort_order, updated_at: new Date().toISOString() }).eq('id', b.id);
    if (upB.error) throw upB.error;
  }

  /* ---------- Partners (제휴업체) ---------- */
  function partnerYoutubeThumb(youtubeId) {
    return youtubeId ? 'https://i.ytimg.com/vi/' + youtubeId + '/hqdefault.jpg' : '';
  }

  function mapPartnerAdminRow(r) {
    return {
      id: r.id,
      name: r.name,
      region: r.region || '',
      sigungu: r.sigungu || '',
      address: r.address || '',
      short_desc: r.short_desc || '',
      phone: r.phone || '',
      tag_names: r.tag_names || [],
      is_premium: !!r.is_premium,
      is_active: r.is_active !== false,
      sort_order: r.sort_order || 0,
      video_youtube_id: r.video_youtube_id || '',
      gallery: Array.isArray(r.gallery) ? r.gallery : [],
      body_html: r.body_html || ''
    };
  }

  function buildPartnerGallery(videoId, imageItems) {
    var gallery = [];
    var vid = parseYoutubeVideoId(videoId);
    if (vid) {
      gallery.push({ type: 'video', youtube_id: vid, thumb: partnerYoutubeThumb(vid) });
    }
    (imageItems || []).forEach(function (item) {
      var url = '';
      var thumb = '';
      if (typeof item === 'string') {
        url = String(item || '').trim();
        thumb = url;
      } else if (item) {
        url = String(item.url || '').trim();
        thumb = String(item.thumb || item.url || '').trim();
      }
      if (url) gallery.push({ type: 'image', url: url, thumb: thumb || url });
    });
    return gallery;
  }

  function galleryImageItems(gallery) {
    return (gallery || []).filter(function (g) { return g.type === 'image'; }).map(function (g) {
      return { url: g.url || g.thumb || '', thumb: g.thumb || g.url || '' };
    }).filter(function (g) { return g.url; });
  }

  function galleryImageUrls(gallery) {
    return galleryImageItems(gallery).map(function (g) { return g.url; });
  }

  async function getNextPartnerId() {
    var maxRes = await db().from('partners').select('id').order('id', { ascending: false }).limit(1);
    if (maxRes.error) throw maxRes.error;
    return (maxRes.data && maxRes.data[0]) ? maxRes.data[0].id + 1 : 1;
  }

  async function uploadPartnerPhotoFiles(partnerId, files, startIndex) {
    if (!files || !files.length) return [];
    var PI = window.PurpleImage;
    if (!PI || !PI.resizeImageToWidthBlob) throw new Error('PurpleImage 모듈이 로드되지 않았습니다.');
    var galleryW = (PI.SIZES && PI.SIZES.PARTNER_GALLERY_W) || 1280;
    var thumbW = (PI.SIZES && PI.SIZES.PARTNER_THUMB_W) || 800;
    var out = [];
    var start = startIndex || 0;
    for (var i = 0; i < files.length; i++) {
      var idx = start + i;
      var img = await PI.loadFileAsImage(files[i]);
      var galleryBlob = await PI.resizeImageToWidthBlob(img, galleryW);
      var galleryUrl = await uploadBlob(galleryBlob, 'partners/' + partnerId + '/' + idx + '.jpg');
      var thumbBlob = await PI.resizeImageToWidthBlob(img, thumbW);
      var thumbUrl = await uploadBlob(thumbBlob, 'partners/' + partnerId + '/thumb-' + idx + '.jpg');
      out.push({ url: galleryUrl, thumb: thumbUrl });
    }
    return out;
  }

  async function getPartnerPageSettings() {
    var res = await db().from('partner_page_settings').select('*').eq('id', 1).maybeSingle();
    if (res.error) throw res.error;
    return res.data || { id: 1, youtube_id: '', title: '', description: '', thumb_url: '' };
  }

  async function savePartnerPageSettings(payload) {
    var youtubeId = parseYoutubeVideoId(payload.youtube_id || payload.youtube_url || '');
    var row = {
      youtube_id: youtubeId,
      title: String(payload.title || '').trim(),
      description: String(payload.description || '').trim(),
      thumb_url: String(payload.thumb_url || '').trim(),
      updated_at: new Date().toISOString()
    };
    var res = await db().from('partner_page_settings').upsert([Object.assign({ id: 1 }, row)]).select().single();
    if (res.error) throw res.error;
    return res.data;
  }

  async function listPartnerTagsAdmin() {
    var res = await db().from('partner_tags').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function savePartnerTag(payload, editingId) {
    var name = String(payload.name || '').trim().replace(/^#/, '');
    if (!name) throw new Error('해시태그 이름을 입력하세요.');
    var row = {
      name: name,
      sort_order: parseInt(payload.sort_order, 10) || 0,
      is_active: payload.is_active !== false
    };
    if (editingId) {
      var up = await db().from('partner_tags').update(row).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    var ins = await db().from('partner_tags').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deletePartnerTag(id) {
    var res = await db().from('partner_tags').delete().eq('id', id);
    if (res.error) throw res.error;
  }

  async function listPartnerRegionsAdmin() {
    var res = await db().from('partner_regions').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (res.error) throw res.error;
    return (res.data || []).map(function (r) {
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        sigungu: Array.isArray(r.sigungu) ? r.sigungu : [],
        sort_order: r.sort_order || 0,
        is_active: r.is_active !== false
      };
    });
  }

  async function savePartnerRegion(payload, editingId) {
    var code = String(payload.code || '').trim().toLowerCase();
    var name = String(payload.name || '').trim();
    if (!code || !name) throw new Error('지역 코드와 이름은 필수입니다.');
    var sigungu = payload.sigungu;
    if (typeof sigungu === 'string') {
      sigungu = sigungu.split(/[\n,]/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    if (!Array.isArray(sigungu)) sigungu = [];
    var row = {
      code: code,
      name: name,
      sigungu: sigungu,
      sort_order: parseInt(payload.sort_order, 10) || 0,
      is_active: payload.is_active !== false
    };
    if (editingId) {
      var up = await db().from('partner_regions').update(row).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      return up.data;
    }
    var ins = await db().from('partner_regions').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return ins.data;
  }

  async function deletePartnerRegion(id) {
    var res = await db().from('partner_regions').delete().eq('id', id);
    if (res.error) throw res.error;
  }

  async function listPartnersAdmin() {
    var res = await db().from('partners').select('*').order('is_premium', { ascending: false }).order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (res.error) throw res.error;
    return (res.data || []).map(mapPartnerAdminRow);
  }

  async function savePartner(payload, editingId) {
    var name = String(payload.name || '').trim();
    if (!name) throw new Error('업체명은 필수입니다.');
    var videoId = parseYoutubeVideoId(payload.video_youtube_id || payload.video_url || '');
    var imageItems = [];
    if (Array.isArray(payload.gallery_images)) {
      payload.gallery_images.forEach(function (item) {
        if (typeof item === 'string' && item.trim()) {
          imageItems.push({ url: item.trim(), thumb: item.trim() });
        } else if (item && item.url) {
          imageItems.push({ url: String(item.url).trim(), thumb: String(item.thumb || item.url).trim() });
        }
      });
    } else if (typeof payload.gallery_images === 'string') {
      payload.gallery_images.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (url) {
        imageItems.push({ url: url, thumb: url });
      });
    }

    var storageId = editingId || payload.partnerId || null;
    if (payload.photoFiles && payload.photoFiles.length) {
      if (!storageId) storageId = await getNextPartnerId();
      var uploaded = await uploadPartnerPhotoFiles(storageId, payload.photoFiles, imageItems.length);
      imageItems = imageItems.concat(uploaded);
    }
    var tagNames = payload.tag_names;
    if (typeof tagNames === 'string') {
      tagNames = tagNames.split(/[,\n]/).map(function (s) { return s.trim().replace(/^#/, ''); }).filter(Boolean);
    }
    if (!Array.isArray(tagNames)) tagNames = [];

    var row = {
      name: name,
      region: String(payload.region || '').trim(),
      sigungu: String(payload.sigungu || '').trim(),
      address: String(payload.address || '').trim(),
      short_desc: String(payload.short_desc || '').trim(),
      phone: String(payload.phone || '').trim(),
      tag_names: tagNames,
      is_premium: !!payload.is_premium,
      is_active: payload.is_active !== false,
      sort_order: parseInt(payload.sort_order, 10) || 0,
      video_youtube_id: videoId,
      gallery: buildPartnerGallery(videoId, imageItems),
      body_html: String(payload.body_html || '').trim(),
      updated_at: new Date().toISOString()
    };

    if (editingId) {
      var up = await db().from('partners').update(row).eq('id', editingId).select().single();
      if (up.error) throw up.error;
      return mapPartnerAdminRow(up.data);
    }

    var ins = await db().from('partners').insert([row]).select().single();
    if (ins.error) throw ins.error;
    return mapPartnerAdminRow(ins.data);
  }

  async function deletePartner(id) {
    var res = await db().from('partners').delete().eq('id', id);
    if (res.error) throw res.error;
  }

  var IP_BLOCK_MIGRATION_MSG = 'IP 관리 테이블이 없습니다. Supabase SQL Editor에서 supabase/migration-ip-block.sql 을 실행해 주세요.';

  function isMissingIpSchemaError(err) {
    var msg = String((err && (err.message || err.details || err.hint)) || '');
    var code = String((err && err.code) || '');
    return code === '42703' || code === '42P01' || code === 'PGRST204' || code === 'PGRST205' ||
      (/client_ip|blocked_ips/.test(msg) && /exist|find|schema cache|column/i.test(msg));
  }

  function normalizeAdminIp(raw) {
    var s = String(raw || '').trim().toLowerCase().replace(/^::ffff:/, '');
    var v4port = s.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
    if (v4port) s = v4port[1];
    return s;
  }

  function isValidAdminIp(ip) {
    if (/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip)) return true;
    return ip.indexOf(':') >= 0 && /^[0-9a-f:.]{2,45}$/.test(ip) && ip.split(':').length >= 3;
  }

  async function listInquiryIpSamples() {
    var specs = [
      ['inquiries', '일반문의'],
      ['lease_quotes', '신차문의'],
      ['lease_calculator_inquiries', '계산기문의'],
      ['used_car_inquiries', '중고차문의']
    ];
    var rows = [];
    for (var i = 0; i < specs.length; i++) {
      var res = await db().from(specs[i][0])
        .select('id,client_ip,name,phone,source_page,created_at')
        .order('created_at', { ascending: false })
        .limit(400);
      if (res.error) {
        if (isMissingIpSchemaError(res.error)) throw new Error(IP_BLOCK_MIGRATION_MSG);
        throw res.error;
      }
      (res.data || []).forEach(function (row) {
        rows.push({
          kind: specs[i][1],
          client_ip: String(row.client_ip || '').trim(),
          name: row.name || '',
          phone: row.phone || '',
          source_page: row.source_page || '',
          created_at: row.created_at || ''
        });
      });
    }
    return rows;
  }

  async function listBlockedIps() {
    var res = await db().from('blocked_ips').select('*').order('updated_at', { ascending: false });
    if (res.error) {
      if (isMissingIpSchemaError(res.error)) throw new Error(IP_BLOCK_MIGRATION_MSG);
      throw res.error;
    }
    return res.data || [];
  }

  async function saveBlockedIp(ip, mode) {
    var normalized = normalizeAdminIp(ip);
    if (!isValidAdminIp(normalized)) throw new Error('IP 형식이 올바르지 않습니다.');
    if (mode !== 'inquiry' && mode !== 'site') throw new Error('차단 방식이 올바르지 않습니다.');
    var now = new Date().toISOString();
    var res = await db().from('blocked_ips').upsert({
      ip_address: normalized,
      block_mode: mode,
      updated_at: now
    }, { onConflict: 'ip_address' });
    if (res.error) {
      if (isMissingIpSchemaError(res.error)) throw new Error(IP_BLOCK_MIGRATION_MSG);
      throw res.error;
    }
    return { ip_address: normalized, block_mode: mode };
  }

  async function deleteBlockedIp(ip) {
    var normalized = normalizeAdminIp(ip);
    if (!normalized) throw new Error('IP가 없습니다.');
    var res = await db().from('blocked_ips').delete().eq('ip_address', normalized);
    if (res.error) throw res.error;
  }

  window.PurpleAdminAPI = {
    fmtDate: fmtDate,
    parseDotDate: parseDotDate,
    parseYoutubeVideoId: parseYoutubeVideoId,
    uploadImage: uploadImage,
    uploadLeaseTransferThumb: uploadLeaseTransferThumb,
    uploadLeaseTransferPhotoFiles: uploadLeaseTransferPhotoFiles,
    syncLeaseTransferThumb: syncLeaseTransferThumb,
    getNextLeaseTransferListingId: getNextLeaseTransferListingId,
    getNextUsedCarListingId: getNextUsedCarListingId,
    uploadUsedCarPhotoFiles: uploadUsedCarPhotoFiles,
    uploadBlob: uploadBlob,
    storagePublicUrl: storagePublicUrl,
    listYoutube: listYoutube,
    setYoutubeHomeMain: setYoutubeHomeMain,
    setYoutubeHomeFeatured: setYoutubeHomeFeatured,
    syncYoutubeChannel: syncYoutubeChannel,
    saveYoutube: saveYoutube,
    deleteYoutube: deleteYoutube,
    listBlog: listBlog,
    listBlogHomeLatest: listBlogHomeLatest,
    listBlogHomePopular: listBlogHomePopular,
    saveBlog: saveBlog,
    patchBlogMeta: patchBlogMeta,
    deleteBlog: deleteBlog,
    listReviews: listReviews,
    saveReview: saveReview,
    deleteReview: deleteReview,
    listReviewTabs: listReviewTabs,
    saveReviewTab: saveReviewTab,
    reorderReviewTab: reorderReviewTab,
    deleteReviewTab: deleteReviewTab,
    SYSTEM_TAB_ID: SYSTEM_TAB_ID,
    getReviewTopicsForAdmin: getReviewTopicsForAdmin,
    enqueueCustomerReviewGen: enqueueCustomerReviewGen,
    generateCustomerReviewNow: generateCustomerReviewNow,
    getCustomerReviewGenStatus: getCustomerReviewGenStatus,
    listCustomerReviewGenLogs: listCustomerReviewGenLogs,
    listCustomerReviewGenQueue: listCustomerReviewGenQueue,
    listParts: listParts,
    savePart: savePart,
    deletePart: deletePart,
    getNextPartListingId: getNextPartListingId,
    uploadPartPhotoFiles: uploadPartPhotoFiles,
    listUsedcars: listUsedcars,
    saveUsedcar: saveUsedcar,
    deleteUsedcar: deleteUsedcar,
    listLeaseTransfers: listLeaseTransfers,
    saveLeaseTransfer: saveLeaseTransfer,
    deleteLeaseTransfer: deleteLeaseTransfer,
    syncSwautopiaUsedCars: syncSwautopiaUsedCars,
    listUsedCarSyncLogs: listUsedCarSyncLogs,
    getUsedCarSyncLog: getUsedCarSyncLog,
    getLatestUsedCarSyncLog: getLatestUsedCarSyncLog,
    getTodayAutoUsedCarSyncSummary: getTodayAutoUsedCarSyncSummary,
    listLeaseBrands: listLeaseBrands,
    listLeaseModels: listLeaseModels,
    saveLeaseBrand: saveLeaseBrand,
    saveLeaseModel: saveLeaseModel,
    deleteLeaseModel: deleteLeaseModel,
    syncKsLease: syncKsLease,
    listLeaseSyncLogs: listLeaseSyncLogs,
    getLeaseSyncLog: getLeaseSyncLog,
    getLatestLeaseSyncLog: getLatestLeaseSyncLog,
    listInquiries: listInquiries,
    countUnreadInquiries: countUnreadInquiries,
    countTotalInquiries: countTotalInquiries,
    markAllInquiriesRead: markAllInquiriesRead,
    deleteInquiries: deleteInquiries,
    listLeaseQuotes: listLeaseQuotes,
    countUnreadLeaseQuotes: countUnreadLeaseQuotes,
    markAllLeaseQuotesRead: markAllLeaseQuotesRead,
    deleteLeaseQuotes: deleteLeaseQuotes,
    listUsedCarInquiries: listUsedCarInquiries,
    countUnreadUsedCarInquiries: countUnreadUsedCarInquiries,
    markAllUsedCarInquiriesRead: markAllUsedCarInquiriesRead,
    deleteUsedCarInquiries: deleteUsedCarInquiries,
    listLeaseCalculatorInquiries: listLeaseCalculatorInquiries,
    countUnreadLeaseCalculatorInquiries: countUnreadLeaseCalculatorInquiries,
    markAllLeaseCalculatorInquiriesRead: markAllLeaseCalculatorInquiriesRead,
    deleteLeaseCalculatorInquiries: deleteLeaseCalculatorInquiries,
    listInquiryIpSamples: listInquiryIpSamples,
    listBlockedIps: listBlockedIps,
    saveBlockedIp: saveBlockedIp,
    deleteBlockedIp: deleteBlockedIp,
    getSeoSettings: getSeoSettings,
    saveSeoSettings: saveSeoSettings,
    getFloatConsultSettings: getFloatConsultSettings,
    saveFloatConsultSettings: saveFloatConsultSettings,
    getFooterSettings: getFooterSettings,
    saveFooterSettings: saveFooterSettings,
    getPaidTransferPage: getPaidTransferPage,
    savePaidTransferPage: savePaidTransferPage,
    uploadFooterCertificate: uploadFooterCertificate,
    getTimeSaleSettings: getTimeSaleSettings,
    saveTimeSaleSettings: saveTimeSaleSettings,
    getSiteVisibilitySettings: getSiteVisibilitySettings,
    saveSiteVisibilitySettings: saveSiteVisibilitySettings,
    listSeoPageMeta: listSeoPageMeta,
    saveSeoPageMetaRows: saveSeoPageMetaRows,
    generateSitemap: generateSitemap,
    queueStaticSeoPatch: queueStaticSeoPatch,
    fetchAnalytics: fetchAnalytics,
    listHeroSlides: listHeroSlides,
    saveHeroSlide: saveHeroSlide,
    deleteHeroSlide: deleteHeroSlide,
    swapHeroSlideOrder: swapHeroSlideOrder,
    HERO_MAX_SLIDES: HERO_MAX_SLIDES,
    getPartnerPageSettings: getPartnerPageSettings,
    savePartnerPageSettings: savePartnerPageSettings,
    listPartnerTagsAdmin: listPartnerTagsAdmin,
    savePartnerTag: savePartnerTag,
    deletePartnerTag: deletePartnerTag,
    listPartnerRegionsAdmin: listPartnerRegionsAdmin,
    savePartnerRegion: savePartnerRegion,
    deletePartnerRegion: deletePartnerRegion,
    listPartnersAdmin: listPartnersAdmin,
    savePartner: savePartner,
    deletePartner: deletePartner,
    buildPartnerGallery: buildPartnerGallery,
    galleryImageItems: galleryImageItems,
    galleryImageUrls: galleryImageUrls,
    getNextPartnerId: getNextPartnerId,
    uploadPartnerPhotoFiles: uploadPartnerPhotoFiles,
    partnerYoutubeThumb: partnerYoutubeThumb
  };
})();
