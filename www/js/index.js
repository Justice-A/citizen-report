let lastLocation = null;
let currentUser = null;
let currentUserName = null;
let currentUserId = null;
let token = null;
let showMineOnly = false;
let categoryMap = {};
let selectedPhoto = null;
let selectedPhotoName = 'incident.jpg';
let appInitialized = false;

const WP_SITE_BASE = (typeof WP_SITE !== 'undefined' && WP_SITE) ? WP_SITE.replace(/\/$/, '') : null;
const WP_API_BASE = WP_SITE_BASE ? `${WP_SITE_BASE}/wp-json/wp/v2` : null;
const WP_JWT_BASE = WP_SITE_BASE ? `${WP_SITE_BASE}/wp-json/jwt-auth/v1` : null;
const WP_REGISTER_URL = WP_SITE_BASE ? `${WP_SITE_BASE}/wp-json/citizen-report/v1/register` : null;

const TOKEN_KEY = 'citizenJwtToken';
const USER_EMAIL_KEY = 'citizenUserEmail';
const USER_NAME_KEY = 'citizenUserName';
const USER_ID_KEY = 'citizenUserId';

document.addEventListener('deviceready', init);
document.addEventListener('DOMContentLoaded', init);
window.addEventListener('load', init);

function init() {
  if (appInitialized) return;
  appInitialized = true;

  const btn = document.getElementById('submitBtn');
  const locBtn = document.getElementById('getLocationBtn');
  const takePhotoBtn = document.getElementById('takePhotoBtn');
  const photoInput = document.getElementById('photo');
  const loginBtn = document.getElementById('loginBtn');
  const registerBtn = document.getElementById('registerBtn');
  const logoutBtn = document.getElementById('disconnectBtn');
  const openReportsBtn = document.getElementById('openReportsBtn');
  const categorySelect = document.getElementById('category');
  const categoryOther = document.getElementById('categoryOther');

  if (btn) btn.addEventListener('click', submitReport);
  if (locBtn) locBtn.addEventListener('click', getLocation);
  if (takePhotoBtn) takePhotoBtn.addEventListener('click', selectPhoto);
  if (photoInput) photoInput.addEventListener('change', onPhotoInputChange);
  if (loginBtn) loginBtn.addEventListener('click', loginUser);
  if (registerBtn) registerBtn.addEventListener('click', registerUser);
  if (logoutBtn) logoutBtn.addEventListener('click', logoutUser);
  if (openReportsBtn) openReportsBtn.addEventListener('click', () => window.location.href = 'reports.html');
  if (categorySelect && categoryOther) {
    categorySelect.addEventListener('change', () => {
      categoryOther.classList.toggle('hidden', categorySelect.value !== 'Other');
      if (categorySelect.value !== 'Other') {
        categoryOther.value = '';
      }
    });
  }

  restoreLocalUser();
}

async function restoreLocalUser() {
  token = localStorage.getItem(TOKEN_KEY);
  currentUser = localStorage.getItem(USER_EMAIL_KEY);
  currentUserName = localStorage.getItem(USER_NAME_KEY);
  currentUserId = parseInt(localStorage.getItem(USER_ID_KEY), 10) || null;

  if (currentUser) {
    showView('app');
    setConnectedSiteText();
    populateCategoryDropdownFromLocalReports();
    loadReports();
    return;
  }

  clearSession();
  showView('login');
}

function clearSession() {
  token = null;
  currentUser = null;
  currentUserName = null;
  currentUserId = null;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_EMAIL_KEY);
  localStorage.removeItem(USER_NAME_KEY);
  localStorage.removeItem(USER_ID_KEY);
}

function showView(view) {
  const loginView = document.getElementById('loginView');
  const appView = document.getElementById('appView');
  if (!loginView || !appView) return;
  loginView.classList.toggle('hidden', view !== 'login');
  appView.classList.toggle('hidden', view !== 'app');
}

function getAuthHeaders() {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function verifyJwtToken() {
  if (!token || !WP_JWT_BASE) return false;
  try {
    const res = await fetch(`${WP_JWT_BASE}/token/validate`, {
      headers: getAuthHeaders()
    });
    return res.ok;
  } catch (e) {
    console.log('verifyJwtToken error', e);
    return false;
  }
}

async function loadReports() {
  const container = document.getElementById('reports');
  if (!container) return;

  container.innerHTML = '';
  if (!WP_API_BASE) {
    container.innerHTML = '<p class="status-text">Please configure your WordPress site URL in js/config.js.</p>';
    return;
  }

  try {
    const res = await fetch(`${WP_API_BASE}/posts?per_page=20&_embed`);
    const posts = await res.json();

    if (!Array.isArray(posts)) {
      container.innerHTML = '<p class="status-text">Unable to load reports.</p>';
      return;
    }

    const visiblePosts = posts.filter(post => shouldShowPost(post));
    if (!visiblePosts.length) {
      container.innerHTML = '<p class="status-text">No reports found for this filter.</p>';
      return;
    }

    visiblePosts.forEach(post => {
      const mediaUrl = getPostMediaUrl(post);
      container.innerHTML += App.fmtPost(post, mediaUrl);
    });
  } catch (err) {
    console.log('Error loading posts:', err);
    container.innerHTML = '<p class="status-text">Unable to load reports. Check connection or CORS settings.</p>';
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

function getSelectedCategory() {
  const categorySelect = document.getElementById('category');
  const categoryOther = document.getElementById('categoryOther');
  if (!categorySelect) return 'Other';
  if (categorySelect.value === 'Other' && categoryOther && categoryOther.value.trim()) {
    return categoryOther.value.trim();
  }
  return categorySelect.value;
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
    populateCategoryDropdown(categories);
    populateCategoryFilter(categories);
  } catch (e) {
    console.log('fetchCategoriesFromWP error', e);
  }
}

function populateCategoryDropdown(categories) {
  const categorySelect = document.getElementById('category');
  if (!categorySelect) return;
  const selected = categorySelect.value;
  categorySelect.innerHTML = '';
  categories.forEach(cat => {
    const option = document.createElement('option');
    option.value = cat.name;
    option.textContent = cat.name;
    categorySelect.appendChild(option);
  });
  const otherOption = document.createElement('option');
  otherOption.value = 'Other';
  otherOption.textContent = 'Other';
  categorySelect.appendChild(otherOption);
  categorySelect.value = selected || 'Accident';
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

function populateCategoryDropdownFromLocalReports() {
  const categories = mergeCategoryNames(getDefaultCategories(), buildLocalCategories());
  populateCategoryDropdown(categories.map(name => ({ name })));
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

function selectPhoto() {
  const photoInput = document.getElementById('photo');
  if (photoInput) photoInput.click();
}

function onPhotoInputChange(e) {
  const file = (e && e.target && e.target.files && e.target.files[0]) ? e.target.files[0] : null;
  const photoStatus = document.getElementById('photoStatus');
  if (!file) {
    selectedPhoto = null;
    if (photoStatus) photoStatus.textContent = 'No photo selected.';
    return;
  }
  selectedPhotoName = file.name || selectedPhotoName;
  // convert to data URL immediately and store in selectedPhoto
  readFileAsDataURL(file).then(dataUrl => {
    selectedPhoto = dataUrl; // store base64 data URL
    if (photoStatus) photoStatus.textContent = `Photo selected: ${selectedPhotoName}`;
  }).catch(err => {
    console.error('Photo read error', err);
    selectedPhoto = null;
    if (photoStatus) photoStatus.textContent = 'Photo read failed.';
  });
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

async function resolveCategoryId(categoryName) {
  if (!categoryName) return null;
  if (categoryMap[categoryName]) {
    return categoryMap[categoryName];
  }
  if (!WP_API_BASE) return null;
  try {
    const res = await fetch(`${WP_API_BASE}/categories?search=${encodeURIComponent(categoryName)}&per_page=1`);
    if (res.ok) {
      const categories = await res.json();
      if (Array.isArray(categories) && categories.length > 0) {
        categoryMap[categories[0].name] = categories[0].id;
        return categories[0].id;
      }
    }
    if (!token) return null;
    const createRes = await fetch(`${WP_API_BASE}/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders()
      },
      body: JSON.stringify({ name: categoryName })
    });
    if (createRes.ok) {
      const created = await createRes.json();
      categoryMap[created.name] = created.id;
      return created.id;
    }
  } catch (e) {
    console.log('resolveCategoryId error', e);
  }
  return null;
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

async function submitReport() {
  const titleEl = document.getElementById('title');
  const contentEl = document.getElementById('content');
  const categoryEl = document.getElementById('category');
  const photoEl = document.getElementById('photo');
  const statusEl = document.getElementById('submitStatus');

  if (!titleEl || !contentEl || !categoryEl) return;

  const title = titleEl.value.trim();
  const content = contentEl.value.trim();
  const category = getSelectedCategory();
  const imageFile = selectedPhoto || (photoEl && photoEl.files && photoEl.files[0] ? photoEl.files[0] : null);

  if (!title || !content) { alert('Fill all fields'); return; }
  if (!currentUser) { if (statusEl) statusEl.textContent = 'Please login first.'; return; }

  if (statusEl) statusEl.textContent = 'Saving report locally...';

  try {
    // Read photo as data URL for local storage/preview
    let photoData = null;
    if (imageFile) {
      if (typeof imageFile === 'string' && imageFile.indexOf('data:') === 0) {
        photoData = imageFile; // already base64
      } else {
        photoData = await readFileAsDataURL(imageFile);
      }
    }

    const report = {
      title,
      content,
      category,
      location: lastLocation || null,
      photo: photoData,
      user: currentUser || currentUserName || 'Guest',
      timestamp: new Date().toISOString()
    };

    report.syncStatus = 'pending';
    await saveReportLocally(report);

    if (statusEl) statusEl.textContent = 'Saved';
    populateCategoryDropdownFromLocalReports();
    populateCategoryFilterFromLocalReports();
    try { loadReports(); } catch (e) {}

    // Now clear the form
    titleEl.value = '';
    contentEl.value = '';
    if (document.getElementById('categoryOther')) {
      document.getElementById('categoryOther').value = '';
    }

    selectedPhoto = null;
    selectedPhotoName = 'incident.jpg';
    if (photoEl) photoEl.value = '';
    const photoStatus = document.getElementById('photoStatus');
    if (photoStatus) photoStatus.textContent = 'No photo selected.';
  } catch (e) {
    console.error('Submit error', e);
    if (statusEl) statusEl.textContent = 'Save or submit failed. Check console.';
    App.notify('Submit failed', { body: (e && e.message) || 'Unknown error' });
  }
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

function saveReportLocally(report) {
  return new Promise((resolve, reject) => {
    try {
      const key = 'citizenLocalReports';
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      existing.unshift(report);
      localStorage.setItem(key, JSON.stringify(existing));
      resolve(true);
    } catch (e) {
      reject(e);
    }
  });
}

async function uploadMediaToWP(file) {
  if (!file) return null;

  if (typeof file === 'string' && file.indexOf('data:') === 0) return file;


  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

async function createWPPost({ title, content, category, mediaId, location }) {
  if (!WP_API_BASE) throw new Error('WordPress backend is not configured');

  const categoryId = await resolveCategoryId(category);


  let postContent = `${content}${location ? `<p><strong>Location:</strong> ${location.lat}, ${location.lng}</p>` : ''}`;
  if (mediaId && typeof mediaId === 'string' && mediaId.indexOf('data:') === 0) {
    postContent = `<p><em>Photo attached in app (not uploaded)</em></p>` + postContent;
  }
  postContent += `<p><strong>Submitted by:</strong> ${currentUserName || currentUser || 'Guest'}</p>`;

  const body = {
    title,
    content: postContent,
    status: 'publish'
  };
  if (categoryId) {
    body.categories = [categoryId];
  } else {
    body.content += `<p><strong>Category:</strong> ${category}</p>`;
  }
  if (mediaId && typeof mediaId === 'number') body.featured_media = mediaId;

  const headers = { 'Content-Type': 'application/json' };
  if (token) Object.assign(headers, getAuthHeaders());

  const res = await fetch(`${WP_API_BASE}/posts`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error('Create post failed: ' + res.status + ' ' + txt);
  }
  const data = await res.json();
  return data.id;
}

async function loginUser() {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  if (!email || !password) {
    showLoginMessage('Enter email or username and password.', true);
    return;
  }

  const success = await loginWithCredentials(email, password);
  if (success) {
    showLoginMessage('Logged in successfully.', false);
    document.getElementById('email').value = '';
    document.getElementById('password').value = '';
    showView('app');
    setConnectedSiteText();
    fetchCategoriesFromWP().then(loadReports);
  }
}

async function registerUser() {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  if (!email || !password) {
    showLoginMessage('Enter email or username and password to register.', true);
    return;
  }

  try {
    const users = loadUsers();
    users.push({ email, password });
    localStorage.setItem('citizenUsers', JSON.stringify(users));
    showLoginMessage('Account created locally. Signing in...', false);
    const success = await loginWithCredentials(email, password);
    if (success) {
      document.getElementById('email').value = '';
      document.getElementById('password').value = '';
      showView('app');
      setConnectedSiteText();
      fetchCategoriesFromWP().then(loadReports);
    }
  } catch (e) {
    console.error('registerUser error', e);
    showLoginMessage('Registration error. Check console.', true);
  }
}

async function loginWithCredentials(email, password) {

  try {
    currentUser = email;
    currentUserName = formatDisplayName(email);
    currentUserId = null;
    token = null;

    localStorage.removeItem(TOKEN_KEY);
    localStorage.setItem(USER_EMAIL_KEY, currentUser);
    localStorage.setItem(USER_NAME_KEY, currentUserName);
    localStorage.removeItem(USER_ID_KEY);

    return true;
  } catch (e) {
    console.error('loginWithCredentials error', e);
    showLoginMessage('Login error. Check console.', true);
    return false;
  }
}

function logoutUser() {
  clearSession();
  showMineOnly = false;
  const toggleBtn = document.getElementById('toggleMineBtn');
  if (toggleBtn) toggleBtn.textContent = 'Show My Reports';
  showView('login');
}

function loadUsers() {
  try {
    return JSON.parse(localStorage.getItem('citizenUsers') || '[]');
  } catch (e) {
    console.log('loadUsers parse error', e);
    return [];
  }
}

function showLoginMessage(message, isError = true) {
  const statusEl = document.getElementById('loginStatus');
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#b91c1c' : '#0b8457';
}

function setConnectedSiteText() {
  const connected = document.getElementById('connectedSite');
  if (connected) {
    connected.textContent = `Hi ${currentUserName || formatDisplayName(currentUser)}, submit incidents or open reports.`;
  }
}

function formatDisplayName(email) {
  if (!email) return 'User';
  const raw = (email || '').split('@')[0] || email;
  return raw.replace(/[._]/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
}

function getLocation() {
  const coordsEl = document.getElementById('coords');
  coordsEl.textContent = 'Getting location...';
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(pos => {
      lastLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      coordsEl.textContent = `Lat: ${lastLocation.lat.toFixed(5)}, Lng: ${lastLocation.lng.toFixed(5)}`;
      localStorage.setItem('lastLocation', JSON.stringify(lastLocation));
    }, err => {
      coordsEl.textContent = 'Location error: ' + err.message;
    }, { enableHighAccuracy: true, timeout: 10000 });
  } else {
    coordsEl.textContent = 'Geolocation not supported';
  }
}
