/* DevCuts — Pinterest-лента материалов разработки */
(function () {
  'use strict';

  var COLOR_KEY = 'dc-color';
  var SIZE_KEY = 'dc-viewer-size';
  var POLL_MS = 25000;

  var state = {
    manifest: null,
    hash: null,
    tab: 'all',
    query: '',
    sort: 'new',
    color: localStorage.getItem(COLOR_KEY) === '1',
    viewerSize: localStorage.getItem(SIZE_KEY) || '80',
    gridCards: [],
    masonryCols: 0,
    // modal context
    activeCollection: null,
    collectionKind: 'all',
    viewerList: [],
    viewerIndex: -1,
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) {
      return '';
    }
  }

  function formatBytes(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' КБ';
    return (bytes / (1024 * 1024)).toFixed(1) + ' МБ';
  }

  function formatDuration(sec) {
    if (!sec || !isFinite(sec)) return '';
    var s = Math.round(sec);
    var m = Math.floor(s / 60);
    var rem = s % 60;
    return m + ':' + (rem < 10 ? '0' : '') + rem;
  }

  function toast(msg, type) {
    var box = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, 3500);
  }

  // ---------- цвет / монохром ----------

  function applyColorMode() {
    document.body.classList.toggle('color', state.color);
    var btn = $('#color-toggle');
    btn.classList.toggle('active', state.color);
    btn.title = state.color ? 'Монохромный режим' : 'Показать цвет';
  }

  // ---------- фильтрация и сортировка ----------

  function filteredItems() {
    var items = (state.manifest && state.manifest.items) || [];
    var q = state.query.trim().toLowerCase();

    var out = items.filter(function (item) {
      if (state.tab !== 'all' && item.kind !== state.tab) return false;
      if (q) {
        var hay = (item.title + ' ' + (item.filename || '') + ' ' + (item.ext || '') + ' ' + item.path).toLowerCase();
        if (item.kind === 'collection' && item.items) {
          hay += ' ' + item.items.map(function (c) { return c.title + ' ' + c.filename; }).join(' ').toLowerCase();
        }
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    out.sort(function (a, b) {
      if (state.sort === 'old') {
        return new Date(a.addedAt) - new Date(b.addedAt) || a.title.localeCompare(b.title, 'ru');
      }
      if (state.sort === 'title') {
        return a.title.localeCompare(b.title, 'ru');
      }
      return new Date(b.addedAt) - new Date(a.addedAt) || a.title.localeCompare(b.title, 'ru');
    });

    return out;
  }

  function updateCountsAndMeta(shownCount) {
    var stats = (state.manifest && state.manifest.stats) || { total: 0, images: 0, videos: 0, collections: 0 };
    $('#cnt-all').textContent = stats.total;
    $('#cnt-image').textContent = stats.images;
    $('#cnt-video').textContent = stats.videos;
    $('#cnt-collection').textContent = stats.collections;

    var hasFilter = state.tab !== 'all' || state.query.trim() !== '' || state.sort !== 'new';
    $('#f-reset').hidden = !hasFilter;
    $('#empty-reset').hidden = !hasFilter;

    var gen = state.manifest && state.manifest.generatedAt ? formatDate(state.manifest.generatedAt) : '';
    $('#meta-stats').textContent = 'Показано ' + shownCount + ' из ' + stats.total + (gen ? ' · обновлено ' + gen : '');
  }

  // ---------- рендер карточек и masonry ----------

  function previewCellHTML(p) {
    if (p.kind === 'video') {
      return '<div class="mosaic-cell"><video class="card-media" src="' + esc(p.src) + '#t=0.1" muted playsinline preload="metadata"></video></div>';
    }
    return '<div class="mosaic-cell"><img class="card-media" src="' + esc(p.src) + '" alt="" loading="lazy"></div>';
  }

  function cardHTML(item) {
    if (item.kind === 'collection') {
      var previews = item.previews || [];
      var mosaicCls = 'mosaic' + (previews.length === 1 ? ' count-1' : '');
      var countParts = [];
      if (item.imageCount) countParts.push(item.imageCount + ' фото');
      if (item.videoCount) countParts.push(item.videoCount + ' видео');

      return (
        '<article class="card is-collection" data-id="' + esc(item.id) + '" tabindex="0">' +
          '<div class="card-thumb-wrap">' +
            '<span class="card-badge-top">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V8a2 2 0 00-2-2h-8l-2-2z"/></svg>' +
              'Папка · ' + item.count +
            '</span>' +
            '<div class="' + mosaicCls + '">' +
              previews.map(previewCellHTML).join('') +
            '</div>' +
          '</div>' +
          '<div class="card-body">' +
            '<h3 class="card-title">' + esc(item.title) + '</h3>' +
            '<div class="card-chips">' +
              '<span class="chip chip-strong">Коллекция</span>' +
              (countParts.length ? '<span class="chip">' + esc(countParts.join(' · ')) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }

    if (item.kind === 'video') {
      return (
        '<article class="card" data-id="' + esc(item.id) + '" tabindex="0">' +
          '<div class="card-thumb-wrap video-box">' +
            '<video class="card-media" src="' + esc(item.src) + '" muted loop playsinline preload="metadata"></video>' +
            '<div class="card-play"><span>▶</span></div>' +
            '<span class="card-chip-duration" hidden></span>' +
          '</div>' +
          '<div class="card-body">' +
            '<h3 class="card-title">' + esc(item.title) + '</h3>' +
            '<div class="card-chips">' +
              '<span class="chip chip-strong">' + esc((item.ext || 'video').toUpperCase()) + '</span>' +
              '<span class="chip">' + esc(formatBytes(item.size)) + '</span>' +
              '<span class="chip">' + esc(formatDate(item.addedAt)) + '</span>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }

    // image
    var ratioStyle = (item.width && item.height)
      ? ' style="aspect-ratio:' + item.width + '/' + item.height + '"'
      : '';
    return (
      '<article class="card" data-id="' + esc(item.id) + '" tabindex="0">' +
        '<div class="card-thumb-wrap"' + ratioStyle + '>' +
          '<img class="card-media" src="' + esc(item.src) + '" alt="' + esc(item.title) + '" loading="lazy">' +
        '</div>' +
        '<div class="card-body">' +
          '<h3 class="card-title">' + esc(item.title) + '</h3>' +
          '<div class="card-chips">' +
            '<span class="chip chip-strong">' + esc((item.ext || 'img').toUpperCase()) + '</span>' +
            (item.width && item.height ? '<span class="chip">' + item.width + '×' + item.height + '</span>' : '') +
            '<span class="chip">' + esc(formatDate(item.addedAt)) + '</span>' +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function masonryMetrics() {
    var grid = $('#gallery');
    var cs = getComputedStyle(grid);
    return {
      width: grid.clientWidth || 1200,
      min: parseFloat(cs.getPropertyValue('--col-min')) || 240,
      gap: parseFloat(cs.getPropertyValue('--gap')) || 14,
    };
  }

  function gridColumnCount() {
    var m = masonryMetrics();
    return Math.max(1, Math.floor((m.width + m.gap) / (m.min + m.gap)));
  }

  function layoutMasonry(cards) {
    var grid = $('#gallery');
    var n = gridColumnCount();
    state.masonryCols = n;
    var gap = masonryMetrics().gap;

    grid.innerHTML = '';
    var cols = [];
    for (var c = 0; c < n; c++) {
      var col = document.createElement('div');
      col.className = 'mcol';
      grid.appendChild(col);
      cols.push(col);
    }

    for (var k = 0; k < cards.length; k++) cols[0].appendChild(cards[k]);
    var heights = [];
    for (var h = 0; h < cards.length; h++) heights.push(cards[h].offsetHeight);

    var used = [];
    for (var u = 0; u < n; u++) used.push(0);
    for (var i = 0; i < cards.length; i++) {
      var best = 0;
      for (var j = 1; j < n; j++) if (used[j] < used[best]) best = j;
      cols[best].appendChild(cards[i]);
      used[best] += heights[i] + gap;
    }
  }

  function attachCardHandlers(cards, itemMap) {
    cards.forEach(function (card) {
      var id = card.getAttribute('data-id');
      var item = itemMap[id];
      if (!item) return;

      if (item.kind === 'video') {
        var vid = $('video.card-media', card);
        var durChip = $('.card-chip-duration', card);
        if (vid) {
          vid.addEventListener('loadedmetadata', function () {
            var d = formatDuration(vid.duration);
            if (d && durChip) {
              durChip.textContent = d;
              durChip.hidden = false;
            }
          });
          card.addEventListener('mouseenter', function () {
            vid.play().catch(function () {});
          });
          card.addEventListener('mouseleave', function () {
            vid.pause();
            vid.currentTime = 0;
          });
        }
      }

      function openCard() {
        if (item.kind === 'collection') {
          openCollectionModal(item);
        } else {
          var singleList = filteredItems().filter(function (x) { return x.kind !== 'collection'; });
          var idx = singleList.findIndex(function (x) { return x.id === item.id; });
          openViewer(singleList, Math.max(0, idx));
        }
      }

      card.addEventListener('click', openCard);
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCard();
        }
      });
    });
  }

  function renderGallery() {
    var list = filteredItems();
    updateCountsAndMeta(list.length);

    var empty = $('#empty');
    var grid = $('#gallery');

    if (!list.length) {
      grid.innerHTML = '';
      state.gridCards = [];
      empty.hidden = false;
      $('#empty-text').textContent = (state.manifest && state.manifest.items && state.manifest.items.length)
        ? 'По вашему фильтру ничего не найдено'
        : 'Пока ничего нет. Добавьте файлы в папку media/.';
      return;
    }

    empty.hidden = true;
    var itemMap = {};
    list.forEach(function (it) { itemMap[it.id] = it; });

    var tmp = document.createElement('div');
    tmp.innerHTML = list.map(cardHTML).join('');
    var cards = $all('.card', tmp);
    state.gridCards = cards;
    attachCardHandlers(cards, itemMap);
    layoutMasonry(cards);
  }

  // ---------- модалка коллекции ----------

  function syncModalBodyLock() {
    var anyOpen = !$('#collection-modal').hidden || !$('#viewer-modal').hidden;
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function renderCollectionGrid() {
    var col = state.activeCollection;
    if (!col) return;
    var kind = state.collectionKind;
    var list = (col.items || []).filter(function (it) {
      return kind === 'all' || it.kind === kind;
    });

    var grid = $('#collection-grid');
    if (!list.length) {
      grid.innerHTML = '<div class="empty" style="grid-column:1/-1;padding:40px 10px;"><p>В этой категории пусто</p></div>';
      return;
    }

    grid.innerHTML = list.map(function (it, idx) {
      var media = it.kind === 'video'
        ? '<video class="col-item-media" src="' + esc(it.src) + '#t=0.1" muted playsinline preload="metadata"></video><div class="card-play"><span>▶</span></div>'
        : '<img class="col-item-media" src="' + esc(it.src) + '" alt="' + esc(it.title) + '" loading="lazy">';
      return (
        '<div class="col-item" data-idx="' + idx + '" tabindex="0">' +
          '<div class="col-item-thumb">' + media + '</div>' +
          '<div class="col-item-meta">' +
            '<span class="col-item-name" title="' + esc(it.filename) + '">' + esc(it.title) + '</span>' +
            '<span class="chip">' + esc((it.ext || '').toUpperCase()) + '</span>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    $all('.col-item', grid).forEach(function (el) {
      var idx = parseInt(el.getAttribute('data-idx'), 10);
      function openFromCol() {
        openViewer(list, idx);
      }
      el.addEventListener('click', openFromCol);
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openFromCol();
        }
      });
    });
  }

  function openCollectionModal(col) {
    state.activeCollection = col;
    state.collectionKind = 'all';

    $('#col-title').textContent = col.title;
    var badges = [];
    if (col.imageCount) badges.push('<span class="chip">' + col.imageCount + ' фото</span>');
    if (col.videoCount) badges.push('<span class="chip">' + col.videoCount + ' видео</span>');
    $('#col-badges').innerHTML = badges.join('');

    $all('#col-filter .seg-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-col-kind') === 'all');
    });

    renderCollectionGrid();
    $('#collection-modal').hidden = false;
    syncModalBodyLock();
  }

  function closeCollectionModal() {
    $('#collection-modal').hidden = true;
    state.activeCollection = null;
    syncModalBodyLock();
  }

  // ---------- модалка просмотра (Lightbox / Player) ----------

  function applyViewerSize() {
    var body = $('#viewer-body');
    body.classList.remove('sz-50', 'sz-80', 'sz-full');
    body.classList.add('sz-' + state.viewerSize);
    $all('#viewer-sizes .seg-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-sz') === state.viewerSize);
    });
  }

  function renderViewerItem() {
    var item = state.viewerList[state.viewerIndex];
    if (!item) return;

    $('#viewer-title').textContent = item.title;
    var badges = [
      '<span class="chip chip-strong">' + esc((item.ext || '').toUpperCase()) + '</span>',
      '<span class="chip">' + esc(formatBytes(item.size)) + '</span>',
    ];
    if (item.width && item.height) {
      badges.push('<span class="chip">' + item.width + '×' + item.height + '</span>');
    }
    badges.push('<span class="chip">' + esc(formatDate(item.addedAt)) + '</span>');
    $('#viewer-badges').innerHTML = badges.join('');

    $('#viewer-open-raw').href = item.src;

    var stage = $('#viewer-stage');
    if (item.kind === 'video') {
      stage.innerHTML = '<video src="' + esc(item.src) + '" controls autoplay playsinline></video>';
    } else {
      stage.innerHTML = '<img src="' + esc(item.src) + '" alt="' + esc(item.title) + '">';
    }

    var multi = state.viewerList.length > 1;
    $('#viewer-prev').hidden = !multi;
    $('#viewer-next').hidden = !multi;
  }

  function openViewer(list, index) {
    state.viewerList = list;
    state.viewerIndex = index;
    applyViewerSize();
    renderViewerItem();
    $('#viewer-modal').hidden = false;
    syncModalBodyLock();
  }

  function closeViewer() {
    var stage = $('#viewer-stage');
    var vid = $('video', stage);
    if (vid) vid.pause();
    stage.innerHTML = '';
    $('#viewer-modal').hidden = true;
    syncModalBodyLock();
  }

  function stepViewer(delta) {
    if (!state.viewerList.length) return;
    state.viewerIndex = (state.viewerIndex + delta + state.viewerList.length) % state.viewerList.length;
    renderViewerItem();
  }

  // ---------- загрузка манифеста и автообновление ----------

  function fetchManifest(opts) {
    opts = opts || {};
    var btn = $('#refresh-btn');
    if (opts.manual) btn.classList.add('spinning');

    return fetch('data/manifest.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        var changed = state.hash && state.hash !== data.hash;
        state.manifest = data;
        state.hash = data.hash;
        renderGallery();
        if (changed) toast('Лента обновлена', 'ok');
        else if (opts.manual) toast('Актуальная версия');
      })
      .catch(function () {
        if (!state.manifest) {
          $('#meta-stats').textContent = 'Не удалось загрузить data/manifest.json';
          $('#empty').hidden = false;
        } else if (opts.manual) {
          toast('Не удалось проверить обновления');
        }
      })
      .finally(function () {
        btn.classList.remove('spinning');
      });
  }

  // ---------- события ----------

  function bindEvents() {
    applyColorMode();

    $('#color-toggle').addEventListener('click', function () {
      state.color = !state.color;
      localStorage.setItem(COLOR_KEY, state.color ? '1' : '0');
      applyColorMode();
    });

    $('#refresh-btn').addEventListener('click', function () {
      fetchManifest({ manual: true });
    });

    $all('#tabs .tab').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        state.tab = tabBtn.getAttribute('data-tab');
        $all('#tabs .tab').forEach(function (b) { b.classList.toggle('active', b === tabBtn); });
        renderGallery();
      });
    });

    var searchInput = $('#search');
    var searchClear = $('#search-clear');
    searchInput.addEventListener('input', function () {
      state.query = searchInput.value;
      searchClear.hidden = !state.query;
      renderGallery();
    });
    searchClear.addEventListener('click', function () {
      searchInput.value = '';
      state.query = '';
      searchClear.hidden = true;
      renderGallery();
      searchInput.focus();
    });

    $('#f-sort').addEventListener('change', function (e) {
      state.sort = e.target.value;
      renderGallery();
    });

    function resetAllFilters() {
      state.tab = 'all';
      state.query = '';
      state.sort = 'new';
      searchInput.value = '';
      searchClear.hidden = true;
      $('#f-sort').value = 'new';
      $all('#tabs .tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === 'all'); });
      renderGallery();
    }

    $('#f-reset').addEventListener('click', resetAllFilters);
    $('#empty-reset').addEventListener('click', resetAllFilters);

    // Коллекция
    $all('#col-filter .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.collectionKind = btn.getAttribute('data-col-kind');
        $all('#col-filter .seg-btn').forEach(function (b) { b.classList.toggle('active', b === btn); });
        renderCollectionGrid();
      });
    });
    $('#col-close').addEventListener('click', closeCollectionModal);
    $('#collection-modal .modal-backdrop').addEventListener('click', closeCollectionModal);

    // Просмотрщик
    $('#viewer-close').addEventListener('click', closeViewer);
    $('#viewer-modal .modal-backdrop').addEventListener('click', closeViewer);
    $('#viewer-prev').addEventListener('click', function () { stepViewer(-1); });
    $('#viewer-next').addEventListener('click', function () { stepViewer(1); });

    $all('#viewer-sizes .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.viewerSize = btn.getAttribute('data-sz');
        localStorage.setItem(SIZE_KEY, state.viewerSize);
        applyViewerSize();
      });
    });

    // Клавиатура
    document.addEventListener('keydown', function (e) {
      if (!$('#viewer-modal').hidden) {
        if (e.key === 'Escape') closeViewer();
        else if (e.key === 'ArrowLeft') stepViewer(-1);
        else if (e.key === 'ArrowRight') stepViewer(1);
        return;
      }
      if (!$('#collection-modal').hidden) {
        if (e.key === 'Escape') closeCollectionModal();
        return;
      }
      if (e.key === '/' && document.activeElement !== searchInput) {
        e.preventDefault();
        searchInput.focus();
      }
    });

    // Перекладка masonry при изменении ширины окна
    window.addEventListener('resize', function () {
      if (state.gridCards.length && gridColumnCount() !== state.masonryCols) {
        layoutMasonry(state.gridCards);
      }
    });
  }

  bindEvents();
  fetchManifest();
  setInterval(function () {
    if (document.visibilityState === 'visible') fetchManifest();
  }, POLL_MS);
})();
