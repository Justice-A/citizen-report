let currentUser = null;
let currentUserId = null;
let token = null;
let showMineOnly = false;
let categoryMap = {};

const WP_SITE_BASE = (typeof WP_SITE !== 'undefined' && WP_SITE) ? WP_SITE.replace(/\/$/, '') : null;
const WP_API_BASE = WP_SITE_BASE ? `${WP_SITE_BASE}/wp-json/wp/v2` : null;

let appInitialized = false;

document.addEventListener('deviceready', initReports);
document.addEventListener('DOMContentLoaded', initReports);
window.addEventListener('load', initReports);

function initReports() {
  if (appInitialized) return;
  appInitialized = true;

  currentUser = localStorage.getItem('citizenUserEmail');
  currentUserId = parseInt(localStorage.getItem('citizenUserId'), 10) || null;

  const backBtn = document.getElementById('backBtn');
  const filterSelect = document.getElementById('reportCategoryFilter');
  const toggleMineBtn = document.getElementById('toggleMineBtn');

  if (backBtn) backBtn.addEventListener('click', () => window.location.href = 'index.html');
  if (filterSelect) filterSelect.addEventListener('change', loadReports);
  if (toggleMineBtn) toggleMineBtn.addEventListener('click', toggleMineReports);

  if (!currentUser) {
    showNotLoggedIn();
    return;
  }

  setConnectedUserText();
  populateCategoryFilterFromLocalReports();
  loadReports();
}

function showNotLoggedIn() {
  const reports = document.getElementById('reports');
  const connected = document.getElementById('connectedUser');
  if (connected) connected.textContent = 'Please login from the main page first.';
  if (reports) {
    reports.innerHTML = '<p class="status-text">You must sign in from the main page before viewing reports.</p>';
  }
}

function setConnectedUserText() {
  const connected = document.getElementById('connectedUser');
  if (connected) {
    connected.textContent = `${formatDisplayName(currentUser)} viewing reports only`;
  }
}

async function loadReports() {
  const container = document.getElementById('reports');
  if (!container) return;
  container.innerHTML = '';
  // Load local reports from localStorage first
  const localReports = JSON.parse(localStorage.getItem('citizenLocalReports') || '[]');
  const filter = getSelectedCategoryFilter();

  const localFiltered = Array.isArray(localReports) ? localReports.filter(r => {
    if (filter && filter !== 'All' && r.category && r.category !== filter) return false;
    if (showMineOnly && currentUser) {
      return (r.user || '').toLowerCase() === (currentUser || '').toLowerCase();
    }
    return true;
  }) : [];

  // Render local reports first
  localFiltered.forEach(r => {
    const statusLabel = r.syncStatus === 'published'
      ? '✓ Published'
      : '⚠ Pending Sync';
    const content = `${r.content || ''}${r.location ? `<p><strong>Location:</strong> ${r.location.lat}, ${r.location.lng}</p>` : ''}` +
      `<p><strong>Category:</strong> ${r.category || 'Unknown'}</p>` +
      `<p><strong>Submitted by:</strong> ${r.user || 'Local'}</p>` +
      `<p><strong>Status:</strong> ${statusLabel}</p><p><em>${formatTimestamp(r.timestamp)}</em></p>`;
    const pseudo = { title: r.title, content };
    container.innerHTML += App.fmtPost(pseudo, r.photo || null);
  });


  if (!WP_API_BASE) {
    if (!localFiltered.length) container.innerHTML = '<p class="status-text">No reports found.</p>';
    return;
  }

  try {
    const res = await fetch(`${WP_API_BASE}/posts?per_page=50&_embed`);
    const posts = await res.json();
    if (!Array.isArray(posts)) return;

    const remoteVisible = posts.filter(post => shouldShowPost(post));
    remoteVisible.forEach(post => {
      const mediaUrl = getPostMediaUrl(post);
      container.innerHTML += App.fmtPost(post, mediaUrl);
    });
    if (!localFiltered.length && !remoteVisible.length) {
      container.innerHTML = '<p class="status-text">No reports found for this filter.</p>';
    }
  } catch (err) {
    console.log('Error loading reports:', err);
    if (!localFiltered.length) container.innerHTML = '<p class="status-text">Unable to load remote reports. Showing local reports only.</p>';
  }
}

function shouldShowPost(post) {
  const filter = getSelectedCategoryFilter();
  if (filter !== 'All') {
    const postCategory = parsePostCategory(post);
    if (postCategory !== filter) return false;
  }
  if (showMineOnly) {
    if (currentUserId) {
      return post.author === currentUserId;
    }
    const appUser = parsePostAppUser(post);
    return appUser && currentUser && appUser.toLowerCase() === currentUser.toLowerCase();
  }
  return true;
}

function getSelectedCategoryFilter() {
  const filterSelect = document.getElementById('reportCategoryFilter');
  return filterSelect ? filterSelect.value : 'All';
}

function parsePostAppUser(post) {
  try {
    const content = post.content && post.content.rendered ? post.content.rendered : post.content || '';
    const match = content.match(/<strong>Submitted by:<\/strong>\s*([^<]+)/i);
    return match ? match[1].trim() : null;
  } catch (e) {
    return null;
  }
}

async function fetchCategoriesFromWP() {
  if (!WP_API_BASE) return;
  try {
    const res = await fetch(`${WP_API_BASE}/categories?per_page=100`);
    if (!res.ok) return;
    const categories = await res.json();
    if (!Array.isArray(categories)) return;
    categoryMap = {};
    categories.forEach(cat => {
      categoryMap[cat.name] = cat.id;
    });
    populateCategoryFilter(categories);
  } catch (e) {
    console.log('fetchCategoriesFromWP error', e);
  }
}

function populateCategoryFilter(categories) {
  const filterSelect = document.getElementById('reportCategoryFilter');
  if (!filterSelect) return;
  const selected = filterSelect.value;
  filterSelect.innerHTML = '<option value="All">All Categories</option>';
  categories.forEach(cat => {
    const option = document.createElement('option');
    option.value = cat.name;
    option.textContent = cat.name;
    filterSelect.appendChild(option);
  });
  if (selected) filterSelect.value = selected;
}

function getDefaultCategories() {
  return ['Accident', 'Fighting', 'Rioting'];
}

function mergeCategoryNames(...lists) {
  const set = new Set();
  lists.flat().forEach(name => {
    if (name) set.add(name);
  });
  return Array.from(set).sort();
}

function buildLocalCategories() {
  const reports = JSON.parse(localStorage.getItem('citizenLocalReports') || '[]');
  const set = new Set();
  if (Array.isArray(reports)) {
    reports.forEach(r => {
      if (r && r.category) set.add(r.category);
    });
  }
  return Array.from(set).sort();
}

function populateCategoryFilterFromLocalReports() {
  const categories = mergeCategoryNames(getDefaultCategories(), buildLocalCategories());
  const filterSelect = document.getElementById('reportCategoryFilter');
  if (!filterSelect) return;
  const selected = filterSelect.value;
  filterSelect.innerHTML = '<option value="All">All Categories</option>';
  categories.forEach(name => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    filterSelect.appendChild(option);
  });
  if (selected) filterSelect.value = selected;
}

function parsePostCategory(post) {
  try {
    if (post._embedded && post._embedded['wp:term'] && Array.isArray(post._embedded['wp:term'][0]) && post._embedded['wp:term'][0].length) {
      return post._embedded['wp:term'][0][0].name;
    }
    const content = post.content && post.content.rendered ? post.content.rendered : post.content || '';
    const match = content.match(/<strong>Category:<\/strong>\s*([^<]+)/i);
    return match ? match[1].trim() : 'Unknown';
  } catch (e) {
    return 'Unknown';
  }
}

function getPostMediaUrl(post) {
  try {
    if (post._embedded && post._embedded['wp:featuredmedia'] && post._embedded['wp:featuredmedia'][0]) {
      return post._embedded['wp:featuredmedia'][0].source_url;
    }
  } catch (e) {}
  return null;
}

function toggleMineReports() {
  showMineOnly = !showMineOnly;
  const toggleBtn = document.getElementById('toggleMineBtn');
  if (toggleBtn) {
    toggleBtn.textContent = showMineOnly ? 'Show All Reports' : 'Show My Reports';
  }
  loadReports();
}

function formatDisplayName(email) {
  if (!email) return 'User';
  const raw = (email || '').split('@')[0] || email;
  return raw.replace(/[._]/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
}

function formatTimestamp(ts) {
  try {
    const d = new Date(ts);
    return d.toLocaleString();
  } catch (e) { return ts; }
}
