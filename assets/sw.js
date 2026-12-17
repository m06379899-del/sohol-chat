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

/* Sesh hoye jawa call-er id: cancel/missed/decline pawar pore late
   call push ele seta ar ring korbe na (missed hoye dekhabe).
   App samne ache kina page BroadcastChannel-e janay — samne thakle
   message push-e alada notification dekhai na (duplicate). */
var deadCalls = {};
var appVisibleAt = 0;
function markDead(callId) {
  if (!callId) return;
  deadCalls[callId] = Date.now();
  Object.keys(deadCalls).forEach(function (k) {
    if (Date.now() - deadCalls[k] > 600000) delete deadCalls[k];
  });
}
try {
  var swBc = new BroadcastChannel(BC_NAME);
  swBc.onmessage = function (e) {
    var d = e.data || {};
    if (d.type === 'call-dead' && d.callId) {
      markDead(d.callId);
      /* page-e accept/decline/sesh — ei call-er notification bondho */
      self.registration.getNotifications().then(function (list) {
        (list || []).forEach(function (n) {
          var nd = n.data || {};
          if (nd.callId === d.callId && nd.type === 'call') {
            try { n.close(); } catch (err) {}
          }
        });
      }).catch(function () {});
    } else if (d.type === 'app-state') {
      appVisibleAt = d.visible ? Date.now() : 0;
    }
  };
} catch (e) {}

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

/* ---- Web Push: app bondho thakleo call/message notification ----
   Server 'high' urgency diye pathay — phone ghumiye thakleo push
   ekhoni ashe. Call notification full-screen intent style:
   requireInteraction + renotify + jore vibration + Accept/Decline,
   screen jege othe, tap na kora porjonto jay na. */
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {
    try { d = { body: e.data ? e.data.text() : '' }; } catch (err2) {}
  }
  var isCall = d.type === 'call' || (d.tag === 'sohol-call' && d.type !== 'missed-call' && d.type !== 'call-cancel');
  var isMissed = d.type === 'missed-call' || d.type === 'call-cancel';
  /* Caller kete deyar pore late call push: ring na kore missed
     dekhabe. Push onek purono holeo (phone off chilo) same. */
  if (isCall && d.callId && deadCalls[d.callId]) { isCall = false; isMissed = true; }
  if (isCall && d.ts && Date.now() - Number(d.ts) > 70000) { isCall = false; isMissed = true; }
  if (isMissed && d.callId) {
    markDead(d.callId);
    /* app khola thakle vitore ring bajte thakleo ekhoni bondho */
    bcPost({ type: 'call-cancelled', callId: d.callId });
  }
  if (isCall) {
    /* app khola thakle invite signal row poll kore ring UI anbe */
    bcPost({ type: 'call-push', callId: d.callId || '' });
  }
  /* App samne khola thakle message push-e alada system notification
     na — message app-ei dekhche, duplicate notification hobe na.
     (userVisibleOnly bole ekta silent dekhiye sathe sathe bondho.) */
  if (!isCall && !isMissed && appVisibleAt && Date.now() - appVisibleAt < 15000) {
    e.waitUntil(
      self.registration.showNotification(d.title || 'Sohol Chat', {
        body: d.body || '', tag: d.tag || 'sohol-chat', silent: true,
        icon: ICON, badge: ICON, data: { type: 'message' }
      }).then(function () {
        return self.registration.getNotifications();
      }).then(function (list) {
        (list || []).forEach(function (n) {
          if (n.tag === (d.tag || 'sohol-chat')) { try { n.close(); } catch (err) {} }
        });
      }).catch(function () {})
    );
    return;
  }
  var title = (isMissed && d.type === 'call')
    ? ('📵 Missed call — ' + (d.fromName || 'Bondhu'))
    : d.title || (isCall
    ? ((d.fromName || 'Bondhu') + ' call kortese 📞')
    : isMissed ? ('📵 Missed call — ' + (d.fromName || 'Bondhu'))
    : 'Sohol Chat');
  var body = (isMissed && d.type === 'call')
    ? 'Tap kore abar call koro'
    : d.body || (isCall
    ? ((d.kind === 'video' ? 'Video' : 'Voice') + ' call ashche — Accept ba Decline chap dao')
    : isMissed ? 'Tap kore abar call koro'
    : 'Notun message ashse 💬');
  var opts = {
    body: body,
    /* Call/missed hole tag sobsomoy ek-i 'sohol-call' — server jai
       pathak, ager ta replace hobe (renotify), duplicate jombe na */
    tag: (isCall || isMissed) ? 'sohol-call' : (d.tag || 'sohol-chat'),
    renotify: true, /* prottek re-ring push-e abar bajbe + screen jagbe */
    silent: false, /* phone-er notification ringtone bajbei */
    timestamp: Date.now(),
    icon: ICON,
    badge: ICON,
    lang: 'bn',
    dir: 'ltr',
    vibrate: isCall ? [700, 250, 700, 250, 900, 250, 900, 250, 900]
      : isMissed ? [250, 120, 250] : [160, 80, 160],
    requireInteraction: !!isCall, /* call notification nije nije jabe na */
    data: {
      type: isCall ? 'call' : (d.type || 'message'),
      callId: d.callId || '',
      partnerId: d.partnerId || d.from || '',
      groupId: d.groupId || '',
      kind: d.kind || 'voice',
      fn: d.fn || '',
      declineToken: d.declineToken || '',
      toUser: d.toUser || ''
    }
  };
  if (isCall) {
    opts.actions = [
      { action: 'accept', title: '✅ Accept' },
      { action: 'decline', title: '❌ Decline' }
    ];
  } else if (isMissed) {
    opts.actions = [{ action: 'call-back', title: '📞 Call back' }];
  } else if (opts.data.partnerId || opts.data.groupId) {
    /* WhatsApp-er moto message notification-e Reply / Mark as read */
    opts.actions = [
      { action: 'reply', title: '💬 Reply' },
      { action: 'mark-read', title: '✓✓ Mark as read' }
    ];
  }
  /* Ekta-i notification thakbe: ek-i call-er notification
     (Accept/Decline shoho) already thakle seta-i rekhe dao —
     caller retry push pathaleo duplicate jombe na, badge-e
     19 ta hobe na. User dismiss kore dile porer retry push-e
     abar ashbe. Missed-call ele call notification replace hobe,
     onno call ele purono ta bondho hoye notun ekta ashbe. */
  e.waitUntil(
    self.registration.getNotifications().then(function (list) {
      var keep = null;
      (list || []).forEach(function (n) {
        var nd = n.data || {};
        var sameCall = (isCall || isMissed) &&
          (String(n.tag || '').indexOf('sohol-call') === 0 ||
           nd.type === 'call' || nd.type === 'missed-call');
        if (!sameCall && n.tag !== opts.tag) return;
        /* Page-er dekhano notification-e declineToken thake na —
           push-er ta ele seta diye replace koro, jeno app bondho
           thakleo Decline chaple caller reject pay. Tokhono ekta-i. */
        if (!keep && d.callId && nd.callId === d.callId &&
            (nd.declineToken || !d.declineToken) &&
            ((isCall && nd.type === 'call') ||
             (isMissed && nd.type === 'missed-call'))) {
          keep = n; /* ei call-er ekta already ache — seta-i thakuk */
          return;
        }
        try { n.close(); } catch (err) {}
      });
      if (keep) return null;
      return self.registration.showNotification(title, opts);
    }).catch(function () {
      return self.registration.showNotification(title, opts);
    })
  );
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
  /* ek-i call-er baki duplicate thakle seguloo clear */
  if (String(e.notification.tag || '').indexOf('sohol-call') === 0) {
    e.waitUntil(self.registration.getNotifications().then(function (list) {
      (list || []).forEach(function (n) {
        var nd = n.data || {};
        if (String(n.tag || '').indexOf('sohol-call') === 0 ||
            nd.type === 'call' || nd.type === 'missed-call') {
          try { n.close(); } catch (err) {}
        }
      });
    }).catch(function () {}));
  }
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
  if (d.type === 'call' && action === 'decline') {
    markDead(d.callId || '');
    /* WhatsApp-er moto: app na khulei decline. App bondho thakle
       BroadcastChannel pouchabe na, tai server diye caller ke
       reject signal pathiye dao. */
    if (d.fn && d.partnerId) {
      e.waitUntil(fetch(d.fn, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'decline', to: d.partnerId, from: d.toUser || '', callId: d.callId || '', token: d.declineToken || '' })
      }).catch(function () {}));
    }
    return;
  }
  var extra = {};
  if (action === 'call-back' && d.partnerId) {
    extra.callBack = d.partnerId;
    extra.callKind = d.kind || 'voice';
  } else if (d.type === 'call' && action !== 'decline') {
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
