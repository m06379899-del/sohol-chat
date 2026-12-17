/* Sohol Chat service worker.
   Kaj: (1) Android-e system notification dekhano — phone Chrome-e
   new Notification() kaj kore na, registration.showNotification()
   lagbei; (2) Web Push ashle (app bondho thakleo) call notification
   dekhano; (3) notification-e Accept/Decline chaple app-ke janano.
   SW ta assets/ folder-e thake bole scope assets/ porjonto-i —
   tai page-er sathe kotha BroadcastChannel diye hoy. */
'use strict';

var BC_NAME = 'sohol-chat-sw';
var ICON = 'icon-192.png'; /* SW-r pashei ache (assets/) */

function bcPost(msg) {
  try {
    var bc = new BroadcastChannel(BC_NAME);
    bc.postMessage(msg);
    bc.close();
  } catch (e) {}
}
function appUrl(extra) {
  /* assets/ theke ek dhap uporei app page */
  var u = new URL('../', self.location.href);
  if (extra) {
    Object.keys(extra).forEach(function (k) {
      if (extra[k] != null && extra[k] !== '') u.searchParams.set(k, extra[k]);
    });
  }
  return u.href;
}

self.addEventListener('install', function (e) {
  e.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', function (e) {
  e.waitUntil(self.clients.claim());
});

/* ---- Web Push: app bondho thakleo call/message notification ---- */
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {
    try { d = { body: e.data ? e.data.text() : '' }; } catch (err2) {}
  }
  var isCall = d.type === 'call' || d.tag === 'sohol-call';
  var title = d.title || (isCall
    ? ((d.fromName || 'Bondhu') + ' call kortese 📞')
    : 'Sohol Chat');
  var body = d.body || (isCall
    ? ((d.kind === 'video' ? 'Video' : 'Voice') + ' call — tap kore accept koro')
    : 'Notun message ashse 💬');
  var opts = {
    body: body,
    tag: d.tag || (isCall ? 'sohol-call' : 'sohol-chat'),
    renotify: true,
    silent: false, /* phone-er notification ringtone bajbei */
    timestamp: Date.now(),
    icon: ICON,
    badge: ICON,
    vibrate: isCall ? [600, 250, 600, 250, 800, 250, 800] : [160, 80, 160],
    requireInteraction: !!isCall,
    data: {
      type: isCall ? 'call' : (d.type || 'message'),
      callId: d.callId || '',
      partnerId: d.partnerId || d.from || '',
      groupId: d.groupId || '',
      kind: d.kind || 'voice'
    }
  };
  if (isCall) {
    opts.actions = [
      { action: 'accept', title: '✅ Accept' },
      { action: 'decline', title: '❌ Decline' }
    ];
  } else if (opts.data.partnerId || opts.data.groupId) {
    /* WhatsApp-er moto message notification-e Reply / Mark as read */
    opts.actions = [
      { action: 'reply', title: '💬 Reply' },
      { action: 'mark-read', title: '✓✓ Mark as read' }
    ];
  }
  e.waitUntil(self.registration.showNotification(title, opts));
});

/* subscription bodle gele page-ke janao, page server-e abar pathabe */
self.addEventListener('pushsubscriptionchange', function (e) {
  var key = e.oldSubscription && e.oldSubscription.options
    ? e.oldSubscription.options.applicationServerKey : null;
  e.waitUntil(
    self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key || undefined
    }).then(function () {
      bcPost({ type: 'push-sub-changed' });
    }).catch(function () {
      bcPost({ type: 'push-sub-changed' });
    })
  );
});

/* ---- notification click / Accept / Decline ---- */
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var d = e.notification.data || {};
  var action = e.action || 'open';
  if (action === 'mark-read') {
    /* app na khulei seen kore dao — o pashe nil tick (✓✓) jabe */
    bcPost({ type: 'mark-read', data: d });
    return;
  }
  if (d.type === 'call' && (action === 'accept' || action === 'decline')) {
    bcPost({ type: 'call-action', action: action, callId: d.callId || '', partnerId: d.partnerId || '' });
  }
  var extra = {};
  if (d.type === 'call' && action !== 'decline') {
    extra.callAction = action === 'accept' ? 'accept' : 'open';
    if (d.callId) extra.callId = d.callId;
  } else if (d.partnerId) {
    extra.openChat = d.partnerId;
  } else if (d.groupId) {
    extra.openGroup = d.groupId;
  }
  var url = appUrl(extra);
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        try { c.postMessage({ type: 'notif-click', action: action, data: d }); } catch (err) {}
        if ('focus' in c) return c.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return null;
    }).catch(function () {
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return null;
    })
  );
});
