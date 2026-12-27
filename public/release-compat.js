(function () {
  'use strict';

  var meta = document.querySelector('meta[name="vizium-client-protocol"]');
  var protocol = Number(meta && meta.content) || 0;
  var stateUrl = '/release-state.json';
  var blocked = false;
  var blockReason = '';
  var active = new Map();
  var nextId = 1;
  var DRAFT_KEY = 'vizium.release.drafts.v1';
  var originalFetch = window.fetch.bind(window);
  var originalOpen = XMLHttpRequest.prototype.open;
  var originalSend = XMLHttpRequest.prototype.send;
  var originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  function isWriteMethod(method) {
    return !['GET', 'HEAD', 'OPTIONS'].includes(String(method || 'GET').toUpperCase());
  }

  function appendProtocol(headers) {
    var next = new Headers(headers || undefined);
    var info = next.get('x-client-info') || '';
    if (!/vizium-protocol\/\d+/.test(info)) {
      next.set('x-client-info', (info ? info + ' ' : '') + 'vizium-protocol/' + protocol);
    }
    return next;
  }

  function fieldKey(el, index) {
    return [location.pathname, location.hash, el.getAttribute('name') || '', el.id || '', el.getAttribute('placeholder') || '', index].join('|');
  }

  function draftFields() {
    return Array.from(document.querySelectorAll('textarea, input[data-release-draft="true"]'))
      .filter(function (el) {
        return !el.disabled && el.type !== 'password' && el.type !== 'file' && el.type !== 'hidden';
      });
  }

  function snapshotDrafts() {
    try {
      var saved = {};
      var total = 0;
      draftFields().forEach(function (el, index) {
        var value = String(el.value || '');
        if (!value || value.length > 100000 || total + value.length > 400000) return;
        saved[fieldKey(el, index)] = value;
        total += value.length;
      });
      if (Object.keys(saved).length) {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), values: saved }));
      }
    } catch (_) {
      // A blocked sessionStorage must not prevent the update gate.
    }
  }

  function setNativeValue(el, value) {
    var proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) descriptor.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function restoreDrafts() {
    try {
      var raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (!parsed || Date.now() - Number(parsed.at || 0) > 30 * 60 * 1000) {
        sessionStorage.removeItem(DRAFT_KEY);
        return;
      }
      var restored = false;
      draftFields().forEach(function (el, index) {
        var value = parsed.values && parsed.values[fieldKey(el, index)];
        if (typeof value === 'string' && !el.value) {
          setNativeValue(el, value);
          restored = true;
        }
      });
      if (restored) sessionStorage.removeItem(DRAFT_KEY);
    } catch (_) {
      // Draft restoration is best effort; the write gate remains authoritative.
    }
  }

  function renderBlockedDialog() {
    if (document.getElementById('vizium-release-blocker')) return;
    var overlay = document.createElement('div');
    overlay.id = 'vizium-release-blocker';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(25,22,19,.58);display:grid;place-items:center;padding:20px;font-family:Arial,sans-serif';
    var panel = document.createElement('div');
    panel.style.cssText = 'max-width:520px;background:#fff;color:#211d19;border:1px solid #d8d0c7;border-radius:10px;padding:24px;line-height:1.45';
    var title = document.createElement('h1');
    title.textContent = 'Нужно обновить ВИЗИУМ';
    title.style.cssText = 'font-size:22px;margin:0 0 12px';
    var text = document.createElement('p');
    text.textContent = blockReason || 'Открыта устаревшая версия сервиса. Запись остановлена, чтобы не повредить проект. Несохранённый текст сохранён в этой вкладке.';
    text.style.cssText = 'font-size:15px;margin:0 0 18px';
    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Обновить страницу';
    button.style.cssText = 'border:0;border-radius:6px;background:#211d19;color:#fff;padding:11px 16px;font-size:14px;cursor:pointer';
    button.addEventListener('click', function () {
      snapshotDrafts();
      location.reload();
    });
    panel.appendChild(title);
    panel.appendChild(text);
    panel.appendChild(button);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    button.focus();
  }

  function blockWrites(reason) {
    if (blocked) return;
    blocked = true;
    blockReason = reason || '';
    snapshotDrafts();
    active.forEach(function (entry) {
      try { entry.abort(); } catch (_) {}
    });
    window.dispatchEvent(new CustomEvent('vizium:release-blocked', {
      detail: { protocol: protocol, reason: blockReason }
    }));
    if (document.body) renderBlockedDialog();
    else document.addEventListener('DOMContentLoaded', renderBlockedDialog, { once: true });
  }

  function upgradeError() {
    var error = new Error('VIZIUM_CLIENT_UPGRADE_REQUIRED');
    error.code = 'VIZIUM_CLIENT_UPGRADE_REQUIRED';
    return error;
  }

  window.fetch = function (input, init) {
    var requestMethod = (init && init.method) || (input instanceof Request ? input.method : 'GET');
    var writing = isWriteMethod(requestMethod);
    if (writing && blocked) return Promise.reject(upgradeError());

    var controller = writing ? new AbortController() : null;
    var externalSignal = init && init.signal;
    if (controller && externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', function () { controller.abort(); }, { once: true });
    }
    var id = writing ? nextId++ : 0;
    if (writing && controller) active.set(id, { abort: function () { controller.abort(); } });

    var nextInit = Object.assign({}, init || {}, {
      headers: appendProtocol((init && init.headers) || (input instanceof Request ? input.headers : undefined))
    });
    if (controller) nextInit.signal = controller.signal;

    return originalFetch(input, nextInit).then(function (response) {
      if (!response.ok) {
        response.clone().text().then(function (body) {
          if (/VIZIUM_CLIENT_UPGRADE_REQUIRED|client_write_blocked/i.test(body)) {
            blockWrites('Сервер остановил запись для устаревшей версии. Несохранённый текст сохранён в этой вкладке.');
          }
        }).catch(function () {});
      }
      return response;
    }).finally(function () {
      if (id) active.delete(id);
    });
  };

  XMLHttpRequest.prototype.open = function (method, url) {
    this.__viziumWrite = isWriteMethod(method);
    this.__viziumUrl = String(url || '');
    this.__viziumProtocolAdded = false;
    return originalOpen.apply(this, arguments);
  };

  // Ensure the write-gate protocol header is present on every request, both
  // when the caller sets it and when it is added here. The native HTTP bridge
  // forwards only headers registered via setRequestHeader, so this is the
  // reliable path for raw XHR uploads.
  function ensureProtocolHeader(xhr) {
    if (xhr.__viziumProtocolAdded) return;
    try {
      // The native HTTP bridge stores request headers on xhr._headers, which is
      // not initialized for fresh XHR instances; initialize it before writing.
      if (!xhr._headers) xhr._headers = {};
      xhr.setRequestHeader('x-client-info', 'vizium-protocol/' + protocol);
      xhr.__viziumProtocolAdded = true;
    } catch (_) {
      // open() may not have been called yet; send() will retry.
    }
  }

  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (String(header || '').toLowerCase() === 'x-client-info') {
      this.__viziumProtocolAdded = true;
    }
    return originalSetRequestHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function () {
    if (this.__viziumWrite && blocked) throw upgradeError();
    ensureProtocolHeader(this);
    var id = this.__viziumWrite ? nextId++ : 0;
    if (id) {
      var xhr = this;
      active.set(id, { abort: function () { xhr.abort(); } });
      var cleanup = function () {
        active.delete(id);
        var responseText = '';
        try {
          if (!xhr.responseType || xhr.responseType === 'text') responseText = xhr.responseText || '';
        } catch (_) {}
        if (xhr.status >= 400 && /VIZIUM_CLIENT_UPGRADE_REQUIRED|client_write_blocked/i.test(responseText)) {
          blockWrites('Сервер остановил запись для устаревшей версии. Несохранённый текст сохранён в этой вкладке.');
        }
      };
      this.addEventListener('loadend', cleanup, { once: true });
    }
    return originalSend.apply(this, arguments);
  };

  function pollReleaseState() {
    originalFetch(stateUrl + '?t=' + Date.now(), {
      cache: 'no-store',
      headers: { 'x-client-info': 'vizium-protocol/' + protocol }
    }).then(function (response) {
      if (!response.ok) return null;
      return response.json();
    }).then(function (state) {
      if (!state) return;
      if (Number(state.minimumProtocol || 0) > protocol || String(state.writeMode || 'OPEN') !== 'OPEN') {
        blockWrites(state.message || 'Сервис обновляется. Запись временно остановлена; обновите страницу.');
      }
    }).catch(function () {});
  }

  window.__VIZIUM_RELEASE__ = {
    protocol: protocol,
    isBlocked: function () { return blocked; },
    activeWrites: function () { return active.size; },
    snapshotDrafts: snapshotDrafts,
    blockWrites: blockWrites
  };

  window.addEventListener('beforeunload', function () {
    if (blocked) snapshotDrafts();
  });
  document.addEventListener('DOMContentLoaded', function () {
    restoreDrafts();
    var observer = new MutationObserver(function () { restoreDrafts(); });
    observer.observe(document.body, { childList: true, subtree: true });
    window.setTimeout(function () { observer.disconnect(); }, 15000);
  });
  window.addEventListener('focus', pollReleaseState);
  window.addEventListener('online', pollReleaseState);
  pollReleaseState();
  window.setInterval(pollReleaseState, 15000);
})();