export function renderAdminHtml(): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ShotCoach AI — Quản trị Skill & Photographer Profiles</title>
<style>
  :root {
    --bg: #09090B;
    --card: #14141B;
    --card2: #1C1C25;
    --border: rgba(255,255,255,0.10);
    --text: #F4F4F5;
    --muted: rgba(255,255,255,0.58);
    --gold: #F5C451;
    --teal: #5EEAD4;
    --green: #34D399;
    --red: #FB7185;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--text); line-height: 1.45;
  }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 20px 16px 60px; }
  header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 18px;
  }
  h1 { margin: 0; font-size: 20px; font-weight: 800; }
  .sub { color: var(--muted); font-size: 12.5px; margin-top: 2px; }
  .badge {
    display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px;
    border-radius: 999px; font-size: 11.5px; font-weight: 700;
    background: rgba(94,234,212,0.12); color: var(--teal); border: 1px solid rgba(94,234,212,0.3);
  }
  .card {
    background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 16px; margin-bottom: 14px;
  }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 10px; }
  .grid4 { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 8px; }
  .layout { display: grid; grid-template-columns: 270px minmax(0,1fr); gap: 14px; }
  @media (max-width: 820px) {
    .layout { grid-template-columns: 1fr; }
    .grid2, .grid4 { grid-template-columns: 1fr 1fr; }
  }
  label { display: block; font-size: 11.5px; font-weight: 600; color: var(--muted); margin-bottom: 4px; }
  input, textarea, select {
    width: 100%; background: #0E0E13; color: var(--text); border: 1px solid var(--border);
    border-radius: 10px; padding: 8px 10px; font-size: 13px; font-family: inherit;
  }
  textarea { min-height: 68px; resize: vertical; }
  button {
    cursor: pointer; border: 0; border-radius: 10px; padding: 9px 14px; font-size: 13px;
    font-weight: 700; background: var(--card2); color: var(--text); border: 1px solid var(--border);
  }
  button.primary { background: var(--gold); color: #111114; border-color: var(--gold); }
  button.teal { background: rgba(94,234,212,0.14); color: var(--teal); border-color: rgba(94,234,212,0.35); }
  button.danger { background: rgba(251,113,133,0.14); color: var(--red); border-color: rgba(251,113,133,0.35); }
  .prof-item {
    display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 12px;
    cursor: pointer; border: 1px solid transparent; margin-bottom: 6px; background: rgba(255,255,255,0.03);
  }
  .prof-item.active { border-color: var(--gold); background: rgba(245,196,81,0.1); }
  .dot { width: 12px; height: 12px; border-radius: 6px; flex-shrink: 0; }
  .prof-name { font-weight: 700; font-size: 13.5px; }
  .prof-role { font-size: 11px; color: var(--muted); }
  .status { font-size: 12.5px; font-weight: 600; margin-top: 8px; }
  .ok { color: var(--green); }
  .err { color: var(--red); }
  .hist-item {
    display: flex; justify-content: space-between; align-items: center; gap: 8px;
    padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,0.03); margin-bottom: 6px;
    font-size: 12.5px;
  }
  .hidden { display: none; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>ShotCoach AI · Quản trị Skill & Photographer</h1>
      <div class="sub">1 nguồn spec duy nhất đồng bộ cả AI gợi ý, mẹo trên app và Rubric chấm điểm.</div>
    </div>
    <div class="row">
      <span id="metaBadge" class="badge">Chưa đăng nhập</span>
      <button id="logoutBtn" class="hidden" onclick="logout()">Thoát</button>
    </div>
  </header>

  <div id="loginBox" class="card" style="max-width:460px;margin:40px auto;">
    <h2 style="margin:0 0 6px;font-size:16px;">Đăng nhập Quản trị</h2>
    <p class="sub" style="margin:0 0 12px;">Nhập <code>ADMIN_TOKEN</code> đã cấu hình trên Cloudflare Worker Secret.</p>
    <label>Admin Token</label>
    <input id="tokenInput" type="password" placeholder="Nhập ADMIN_TOKEN..." />
    <div class="row" style="margin-top:12px;">
      <button class="primary" onclick="login()" style="width:100%;">Mở bảng điều khiển</button>
    </div>
    <div id="loginStatus" class="status"></div>
  </div>

  <div id="appBox" class="hidden">
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:10px;">
        <strong>Cấu hình chung (Global Rubric & Xu hướng)</strong>
        <div class="row">
          <input id="importJsonInput" type="file" accept=".json,application/json" style="display:none;" onchange="handleImportJsonFile(event)" />
          <button onclick="triggerImportJson()">Nhập JSON</button>
          <button onclick="exportBundleJson()">Xuất JSON</button>
          <button class="teal" onclick="toggleJsonMode()">JSON nâng cao</button>
          <button class="primary" onclick="publishBundle()">Lưu & Publish Live</button>
        </div>
      </div>
      <div class="grid2" style="margin-bottom:8px;">
        <div>
          <label>Phiên bản Skill</label>
          <input id="bundleVersion" />
        </div>
        <div>
          <label>Người cập nhật</label>
          <input id="bundleAuthor" placeholder="vd: admin / photographer_name" />
        </div>
      </div>
      <div style="margin-bottom:8px;">
        <label>Trend Note (xu hướng nhiếp ảnh hiện tại gửi kèm vào mọi prompt AI)</label>
        <textarea id="bundleTrend"></textarea>
      </div>
      <div>
        <label>Global Rubric Rules (quy chuẩn chấm chung cho mọi photographer)</label>
        <textarea id="bundleGlobalRubric"></textarea>
      </div>
      <div id="saveStatus" class="status"></div>
    </div>

    <div id="jsonCard" class="card hidden">
      <label>Sửa / Sao lưu JSON trực tiếp</label>
      <textarea id="rawJsonArea" style="min-height:260px;font-family:monospace;font-size:12px;"></textarea>
      <div class="row" style="margin-top:8px;">
        <button class="teal" onclick="applyRawJson()">Áp dụng JSON vào form</button>
        <button onclick="triggerImportJson()">Chọn file JSON (.json)</button>
        <button onclick="exportBundleJson()">Tải file JSON (.json)</button>
      </div>
    </div>

    <div id="editorLayout" class="layout">
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:10px;">
          <strong>AI Photographers</strong>
          <button class="teal" onclick="addProfile()" style="padding:5px 10px;font-size:12px;">+ Thêm</button>
        </div>
        <div id="profileList"></div>
      </div>

      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:12px;">
          <strong id="editorTitle">Chỉnh sửa Photographer</strong>
          <button id="deleteProfBtn" class="danger" onclick="deleteActiveProfile()" style="padding:6px 10px;font-size:12px;">Xóa profile</button>
        </div>
        <div class="grid2">
          <div><label>ID (không dấu)</label><input id="p_id" oninput="updateField('id', this.value)" /></div>
          <div><label>Tên hiển thị</label><input id="p_name" oninput="updateField('name', this.value)" /></div>
          <div><label>Vai trò / Chức danh</label><input id="p_role" oninput="updateField('role', this.value)" /></div>
          <div><label>Màu badge (hex)</label><input id="p_badgeColor" oninput="updateField('badgeColor', this.value)" /></div>
          <div><label>Cảnh phù hợp (SCENE)</label><input id="p_sceneLabel" oninput="updateField('sceneLabel', this.value)" /></div>
          <div><label>Camera label (CAMERA)</label><input id="p_cameraLabel" oninput="updateField('cameraLabel', this.value)" /></div>
          <div style="grid-column:1 / -1;"><label>Phong cách (STYLE)</label><input id="p_styleLabel" oninput="updateField('styleLabel', this.value)" /></div>
        </div>

        <div class="grid4" style="margin-top:10px;">
          <div>
            <label>Chủ đề gốc</label>
            <select id="p_contextHint" onchange="updateField('contextHint', this.value)">
              <option value="auto">auto</option>
              <option value="portrait">portrait</option>
              <option value="full_body">full_body</option>
              <option value="group">group</option>
              <option value="landscape">landscape</option>
              <option value="object_food">object_food</option>
            </select>
          </div>
          <div>
            <label>Khung gợi ý</label>
            <select id="p_recommendedRatio" onchange="updateField('recommendedRatio', this.value)">
              <option value="3:4">3:4</option>
              <option value="1:1">1:1</option>
              <option value="9:16">9:16</option>
            </select>
          </div>
          <div>
            <label>Khẩu độ gợi ý</label>
            <select id="p_recommendedAperture" onchange="updateField('recommendedAperture', this.value)">
              <option value="off">off</option>
              <option value="f1.4">f1.4</option>
              <option value="f2.0">f2.0</option>
              <option value="f2.8">f2.8</option>
              <option value="f4.0">f4.0</option>
              <option value="f8.0">f8.0</option>
            </select>
          </div>
          <div>
            <label>Lens</label>
            <select id="p_recommendedLens" onchange="updateField('recommendedLens', this.value)">
              <option value="0.5x">0.5x</option>
              <option value="1x">1x</option>
              <option value="2x">2x</option>
            </select>
          </div>
        </div>

        <div style="margin-top:10px;"><label>Mẹo 1 dòng trên Camera (shortTip)</label><input id="p_shortTip" oninput="updateField('shortTip', this.value)" /></div>
        <div style="margin-top:8px;"><label>3 quy tắc vàng cho User (mỗi dòng 1 quy tắc)</label><textarea id="p_rules" oninput="updateRules(this.value)"></textarea></div>
        <div style="margin-top:8px;"><label>Lỗi cần tránh (hiển thị & nhắc chụp)</label><input id="p_avoid" oninput="updateField('avoid', this.value)" /></div>
        <div style="margin-top:8px;"><label>Tiêu chí AI chấm & dẫn đường (aiCriteria)</label><textarea id="p_aiCriteria" oninput="updateField('aiCriteria', this.value)"></textarea></div>
        <div style="margin-top:8px;"><label>Luật trừ điểm cứng (hardPenalties)</label><textarea id="p_hardPenalties" oninput="updateField('hardPenalties', this.value)"></textarea></div>

        <div class="grid2" style="margin-top:10px;">
          <div>
            <label>Tag dáng ưu tiên (preferredPoseTags, cách dấu phẩy)</label>
            <input id="p_preferredPoseTags" placeholder="vd: cafe, ngồi ghế, cầm ly" oninput="updateCsvList('preferredPoseTags', this.value)" />
          </div>
          <div>
            <label>ID dáng ưu tiên (preferredPoseIds, cách dấu phẩy)</label>
            <input id="p_preferredPoseIds" placeholder="vd: seated_table_prop, portrait_chin_rest" oninput="updateCsvList('preferredPoseIds', this.value)" />
          </div>
        </div>

        <div style="margin-top:12px;">
          <label>Trọng số Rubric 4 trục (nên cộng đúng = 100): <strong id="weightSum" style="color:var(--teal);">100</strong></label>
          <div class="grid4">
            <div><label>Bố cục</label><input id="w_composition" type="number" min="0" max="100" oninput="updateWeight('composition', this.value)" /></div>
            <div><label>Hậu cảnh</label><input id="w_background_clean" type="number" min="0" max="100" oninput="updateWeight('background_clean', this.value)" /></div>
            <div><label>Ánh sáng</label><input id="w_lighting" type="number" min="0" max="100" oninput="updateWeight('lighting', this.value)" /></div>
            <div><label>Góc & dáng</label><input id="w_angle_pose" type="number" min="0" max="100" oninput="updateWeight('angle_pose', this.value)" /></div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:8px;">
        <strong>Lịch sử phiên bản (Rollback 1 click)</strong>
        <button onclick="loadAdminData()" style="padding:5px 10px;font-size:12px;">Tải lại</button>
      </div>
      <div id="historyList" class="sub">Chưa có lịch sử lưu trên KV.</div>
    </div>
  </div>
</div>

<script>
let token = sessionStorage.getItem('sc_admin_token') || '';
let bundle = null;
let activeIdx = 0;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token,
      ...(opts.headers || {})
    }
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

async function login() {
  token = document.getElementById('tokenInput').value.trim();
  const st = document.getElementById('loginStatus');
  if (!token) { st.className = 'status err'; st.textContent = 'Vui lòng nhập token.'; return; }
  st.textContent = 'Đang xác thực...';
  try {
    await loadAdminData();
    sessionStorage.setItem('sc_admin_token', token);
    document.getElementById('loginBox').classList.add('hidden');
    document.getElementById('appBox').classList.remove('hidden');
    document.getElementById('logoutBtn').classList.remove('hidden');
  } catch (e) {
    st.className = 'status err';
    st.textContent = 'Lỗi: ' + e.message;
  }
}

function logout() {
  sessionStorage.removeItem('sc_admin_token');
  location.reload();
}

async function loadAdminData() {
  const data = await api('/v1/admin/skills');
  bundle = data.active;
  const kvLabel = data.kvConnected ? 'KV Live' : 'Chưa gắn KV';
  document.getElementById('metaBadge').textContent = 'v' + bundle.version + ' · ' + kvLabel;
  document.getElementById('bundleVersion').value = bundle.version || '';
  document.getElementById('bundleAuthor').value = bundle.updatedBy || 'admin';
  document.getElementById('bundleTrend').value = bundle.trendNote || '';
  document.getElementById('bundleGlobalRubric').value = bundle.globalRubricRules || '';
  if (activeIdx >= bundle.profiles.length) activeIdx = 0;
  renderProfiles();
  renderEditor();
  renderHistory(data.versions || []);
}

function renderProfiles() {
  const box = document.getElementById('profileList');
  box.innerHTML = bundle.profiles.map((p, i) => \`
    <div class="prof-item \${i === activeIdx ? 'active' : ''}" onclick="selectProfile(\${i})">
      <div class="dot" style="background:\${p.badgeColor || '#5EEAD4'}"></div>
      <div>
        <div class="prof-name">\${p.name}</div>
        <div class="prof-role">\${p.role}</div>
      </div>
    </div>
  \`).join('');
}

function selectProfile(i) { activeIdx = i; renderProfiles(); renderEditor(); }

function renderEditor() {
  const p = bundle.profiles[activeIdx];
  if (!p) return;
  document.getElementById('editorTitle').textContent = 'Chỉnh sửa: ' + p.name;
  document.getElementById('deleteProfBtn').style.display = p.isGeneral ? 'none' : 'inline-block';
  ['id','name','role','badgeColor','sceneLabel','cameraLabel','styleLabel','contextHint','recommendedRatio','recommendedAperture','recommendedLens','shortTip','avoid','aiCriteria','hardPenalties'].forEach(k => {
    const el = document.getElementById('p_' + k);
    if (el) el.value = p[k] ?? '';
  });
  document.getElementById('p_rules').value = (p.rules || []).join('\\n');
  document.getElementById('p_preferredPoseTags').value = (p.preferredPoseTags || []).join(', ');
  document.getElementById('p_preferredPoseIds').value = (p.preferredPoseIds || []).join(', ');
  const w = p.rubricWeights || { composition: 25, background_clean: 25, lighting: 25, angle_pose: 25 };
  document.getElementById('w_composition').value = w.composition;
  document.getElementById('w_background_clean').value = w.background_clean;
  document.getElementById('w_lighting').value = w.lighting;
  document.getElementById('w_angle_pose').value = w.angle_pose;
  refreshWeightSum();
}

function refreshWeightSum() {
  const w = bundle.profiles[activeIdx].rubricWeights;
  const sum = (+w.composition || 0) + (+w.background_clean || 0) + (+w.lighting || 0) + (+w.angle_pose || 0);
  const el = document.getElementById('weightSum');
  el.textContent = sum + '%';
  el.style.color = sum === 100 ? '#34D399' : '#FB7185';
}

function updateField(k, v) { bundle.profiles[activeIdx][k] = v; if (k === 'name' || k === 'role' || k === 'badgeColor') renderProfiles(); }
function updateRules(v) { bundle.profiles[activeIdx].rules = v.split('\\n').map(s => s.trim()).filter(Boolean); }
function updateCsvList(k, v) {
  bundle.profiles[activeIdx][k] = v.split(',').map(s => s.trim().replace(/^#+/, '')).filter(Boolean);
}
function updateWeight(k, v) {
  bundle.profiles[activeIdx].rubricWeights[k] = Math.max(0, Math.min(100, parseInt(v || '0', 10)));
  refreshWeightSum();
}

function addProfile() {
  const n = bundle.profiles.length + 1;
  bundle.profiles.push({
    id: 'photographer_' + n,
    name: 'Nhiếp ảnh gia ' + n,
    role: 'Chuyên gia bối cảnh mới',
    isGeneral: false,
    contextHint: 'auto',
    sceneLabel: 'Mô tả cảnh phù hợp',
    cameraLabel: '1x · f/2.8 · 3:4',
    styleLabel: 'Mô tả phong cách',
    badgeColor: '#5EEAD4',
    iconName: 'camera-outline',
    recommendedRatio: '3:4',
    recommendedAperture: 'f2.8',
    recommendedLens: '1x',
    recommendedGrid: 'thirds',
    targetPitchDeg: 0,
    shortTip: 'Mẹo 1 dòng ngắn gọn',
    rules: ['Quy tắc 1', 'Quy tắc 2', 'Quy tắc 3'],
    avoid: 'Lỗi cần tránh',
    aiCriteria: 'Tiêu chí đánh giá cho AI',
    hardPenalties: 'Luật trừ điểm cứng',
    rubricWeights: { composition: 25, background_clean: 25, lighting: 25, angle_pose: 25 },
    preferredPoseTags: [],
    preferredPoseIds: []
  });
  activeIdx = bundle.profiles.length - 1;
  renderProfiles(); renderEditor();
}

function deleteActiveProfile() {
  if (bundle.profiles[activeIdx]?.isGeneral) return;
  if (!confirm('Xóa profile này?')) return;
  bundle.profiles.splice(activeIdx, 1);
  activeIdx = 0;
  renderProfiles(); renderEditor();
}

function toggleJsonMode() {
  const c = document.getElementById('jsonCard');
  c.classList.toggle('hidden');
  if (!c.classList.contains('hidden')) {
    syncGlobalIntoBundle();
    document.getElementById('rawJsonArea').value = JSON.stringify(bundle, null, 2);
  }
}

function applyRawJson() {
  try {
    bundle = JSON.parse(document.getElementById('rawJsonArea').value);
    activeIdx = 0;
    document.getElementById('bundleVersion').value = bundle.version || '';
    document.getElementById('bundleAuthor').value = bundle.updatedBy || 'admin';
    document.getElementById('bundleTrend').value = bundle.trendNote || '';
    document.getElementById('bundleGlobalRubric').value = bundle.globalRubricRules || '';
    renderProfiles(); renderEditor();
    setStatus('ok', 'Đã áp dụng JSON. Nhấn "Lưu & Publish Live" để đẩy lên server.');
  } catch (e) { setStatus('err', 'JSON lỗi: ' + e.message); }
}

function triggerImportJson() {
  const input = document.getElementById('importJsonInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

async function handleImportJsonFile(event) {
  const input = event.target;
  const file = input && input.files ? input.files[0] : null;
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !parsed.version || !Array.isArray(parsed.profiles) || !Array.isArray(parsed.styles)) {
      setStatus('err', 'File JSON thiếu trường bắt buộc (version, profiles[], styles[]).');
      return;
    }
    bundle = parsed;
    activeIdx = 0;
    document.getElementById('rawJsonArea').value = JSON.stringify(bundle, null, 2);
    document.getElementById('bundleVersion').value = bundle.version || '';
    document.getElementById('bundleAuthor').value = bundle.updatedBy || 'admin';
    document.getElementById('bundleTrend').value = bundle.trendNote || '';
    document.getElementById('bundleGlobalRubric').value = bundle.globalRubricRules || '';
    renderProfiles(); renderEditor();
    setStatus('ok', 'Đã nhập file ' + file.name + ' (v' + bundle.version + '). Kiểm tra lại rồi nhấn "Lưu & Publish Live".');
  } catch (e) {
    setStatus('err', 'Không đọc được file JSON: ' + e.message);
  } finally {
    if (input) input.value = '';
  }
}

function exportBundleJson() {
  if (!bundle) {
    setStatus('err', 'Chưa có dữ liệu Skill để xuất.');
    return;
  }
  syncGlobalIntoBundle();
  const safeVersion = String(bundle.version || 'export').replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileName = 'shotcoach-skills-v' + safeVersion + '.json';
  const jsonText = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  setStatus('ok', 'Đã xuất file ' + fileName + '.');
}

function syncGlobalIntoBundle() {
  bundle.version = document.getElementById('bundleVersion').value.trim() || bundle.version;
  bundle.updatedBy = document.getElementById('bundleAuthor').value.trim() || 'admin';
  bundle.trendNote = document.getElementById('bundleTrend').value.trim();
  bundle.globalRubricRules = document.getElementById('bundleGlobalRubric').value.trim();
}

function setStatus(cls, msg) {
  const el = document.getElementById('saveStatus');
  el.className = 'status ' + cls; el.textContent = msg;
}

async function publishBundle() {
  syncGlobalIntoBundle();
  setStatus('', 'Đang lưu & publish...');
  try {
    const res = await api('/v1/admin/skills', { method: 'PUT', body: JSON.stringify(bundle) });
    setStatus('ok', 'Đã Publish thành công bản v' + res.version + ' — toàn bộ app sẽ nhận khi đồng bộ!');
    await loadAdminData();
  } catch (e) { setStatus('err', 'Publish lỗi: ' + e.message); }
}

function renderHistory(versions) {
  const box = document.getElementById('historyList');
  if (!versions.length) { box.textContent = 'Chưa có lịch sử phiên bản trên KV.'; return; }
  box.innerHTML = versions.map(v => \`
    <div class="hist-item">
      <span><strong>v\${v.version}</strong> · \${v.updatedBy || 'admin'} · \${(v.updatedAt || '').slice(0,16).replace('T',' ')}</span>
      <button onclick="rollback('\${v.version}')" style="padding:4px 9px;font-size:11.5px;">Khôi phục</button>
    </div>
  \`).join('');
}

async function rollback(version) {
  if (!confirm('Khôi phục toàn bộ Skill về bản v' + version + '?')) return;
  try {
    await api('/v1/admin/skills/rollback', { method: 'POST', body: JSON.stringify({ version }) });
    setStatus('ok', 'Đã khôi phục về v' + version + '!');
    await loadAdminData();
  } catch (e) { setStatus('err', 'Rollback lỗi: ' + e.message); }
}

if (token) login();
</script>
</body>
</html>`;
}
