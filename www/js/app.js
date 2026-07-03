const App = {
  storage: {
    get(key) {
      try { return JSON.parse(localStorage.getItem(key)); } catch(e){ return localStorage.getItem(key); }
    },
    set(key, val) { localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val)); }
  },

  notify(title, opts) {

    try {
      if (window.cordova && navigator.notification) {
        navigator.notification.alert(opts && opts.body ? opts.body : '', null, title);
        return;
      }
      if (Notification && Notification.permission === 'granted') {
        new Notification(title, opts);
      } else if (Notification && Notification.permission !== 'denied') {
        Notification.requestPermission().then(p => { if (p === 'granted') new Notification(title, opts); });
      }
    } catch (e) { console.log('notify error', e); }
  },

  fmtPost(post, embedMediaUrl) {
    const excerpt = post.excerpt ? (post.excerpt.rendered || post.excerpt) : '';
    const content = post.content ? (post.content.rendered || post.content) : '';
    return `
      <div class="report">
        <h3>${post.title.rendered || post.title || ''}</h3>
        ${embedMediaUrl ? `<img src="${embedMediaUrl}" style="max-width:100%;height:auto;border-radius:6px"/>` : ''}
        <div class="report-content">${content || excerpt}</div>
      </div>
    `;
  }
};
