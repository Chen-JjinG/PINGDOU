const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toKey = (r,g,b) => r + "," + g + "," + b;
const fromKey = s => s.split(",").map(n => +n);
const dist2 = (a, b) => { const dr=a[0]-b[0], dg=a[1]-b[1], db=a[2]-b[2]; return dr*dr + dg*dg + db*db; };
const nearestIndex = (c, palette) => { let idx=0, best=Infinity; for (let i=0;i<palette.length;i++){ const d = dist2(c, palette[i]); if (d < best){ best = d; idx = i; } } return idx; };

const input = {
  file: document.getElementById('fileInput'),
  mode: document.getElementById('modeSelect'),
  cols: document.getElementById('cols'),
  rows: document.getElementById('rows'),
  gridStyle: document.getElementById('gridStyle'),
  drawStyle: document.getElementById('drawStyle'),
  simpleAverage: document.getElementById('simpleAverage'),
  stdK: document.getElementById('stdK'),
  stdDither: document.getElementById('stdDither'),
  advK: document.getElementById('advK'),
  advDither: document.getElementById('advDither'),
  boardCols: document.getElementById('boardCols'),
  boardRows: document.getElementById('boardRows'),
  showBoards: document.getElementById('showBoards'),
  btnGenerate: document.getElementById('btnGenerate'),
  btnDownload: document.getElementById('btnDownload'),
  btnExportCSV: document.getElementById('btnExportCSV'),
  bgEnable: document.getElementById('bgEnable'),
  bgMode: document.getElementById('bgMode'),
  bgTolerance: document.getElementById('bgTolerance'),
  bgColor: document.getElementById('bgColor'),
  groups: {
    simple: document.getElementById('group-simple'),
    standard: document.getElementById('group-standard'),
    advanced: document.getElementById('group-advanced'),
  }
};
const canvas = document.getElementById('patternCanvas');
const ctx = canvas.getContext('2d');

function syncBgInputs(){
  if (!input.bgEnable) return;
  const m = input.bgMode.value;
  input.bgColor.disabled = !(m === 'manual');
}
if (input.bgMode){ input.bgMode.addEventListener('change', syncBgInputs); syncBgInputs(); }

function updateModeGroups(){
  for (const k of Object.keys(input.groups)) {
    input.groups[k].classList.toggle('active', input.mode.value === k);
  }
}
input.mode.addEventListener('change', updateModeGroups);
updateModeGroups();

const state = { sourceImg: null, grid: null, palette: null, boardCounts: null, lastMask: null };

function loadFile(file){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = reject;
    img.src = url;
  });
}

input.file.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  input.btnGenerate.disabled = true;
  try {
    const img = await loadFile(file);
    state.sourceImg = img;
    ctx.clearRect(0,0,canvas.width, canvas.height);
    const s = Math.min(canvas.width / img.width, canvas.height / img.height, 1);
    const w = Math.round(img.width * s);
    const h = Math.round(img.height * s);
    ctx.drawImage(img, (canvas.width-w)/2, (canvas.height-h)/2, w, h);
  } finally {
    input.btnGenerate.disabled = false;
  }
});

function buildGridSimple(img, gw, gh, useAverage){
  const tmp = document.createElement('canvas');
  tmp.width = gw; tmp.height = gh;
  const tctx = tmp.getContext('2d');
  tctx.imageSmoothingEnabled = false;
  tctx.drawImage(img, 0, 0, gw, gh);
  const data = tctx.getImageData(0, 0, gw, gh).data;
  const colors = new Uint8ClampedArray(gw*gh*3);
  if (!useAverage){
    for (let y=0;y<gh;y++){
      for (let x=0;x<gw;x++){
        const si = (y*gw + x)*4, di = (y*gw + x)*3;
        colors[di]   = data[si];
        colors[di+1] = data[si+1];
        colors[di+2] = data[si+2];
      }
    }
    return { w: gw, h: gh, colors };
  }
  const get = (x,y,c) => data[((y*gw + x)<<2) + c];
  for (let y=0;y<gh;y++){
    for (let x=0;x<gw;x++){
      let r=0,g=0,b=0, n=0;
      for (let dy=-1; dy<=1; dy++){
        for (let dx=-1; dx<=1; dx++){
          const xx = clamp(x+dx,0,gw-1);
          const yy = clamp(y+dy,0,gh-1);
          r += get(xx,yy,0); g += get(xx,yy,1); b += get(xx,yy,2); n++;
        }
      }
      const di = (y*gw + x)*3;
      colors[di]   = (r/n)|0;
      colors[di+1] = (g/n)|0;
      colors[di+2] = (b/n)|0;
    }
  }
  return { w: gw, h: gh, colors };
}

function gridToColorList(grid){
  const out = new Array(grid.w * grid.h);
  for (let i=0, j=0; i<out.length; i++, j+=3){
    out[i] = [grid.colors[j], grid.colors[j+1], grid.colors[j+2]];
  }
  return out;
}

function kmeansPalette(colors, k, maxIter=12){
  const N = colors.length;
  const used = new Set();
  const cents = [];
  while (cents.length < k && used.size < N){
    const idx = Math.floor(Math.random() * N);
    if (used.has(idx)) continue;
    used.add(idx);
    const c = colors[idx];
    cents.push([c[0], c[1], c[2]]);
  }
  if (cents.length === 0) cents.push([0,0,0]);
  const assign = new Uint16Array(N);
  for (let it=0; it<maxIter; it++){
    for (let i=0;i<N;i++){ assign[i] = nearestIndex(colors[i], cents); }
    const sum = Array.from({length: cents.length}, () => [0,0,0,0]);
    for (let i=0;i<N;i++){ const a = assign[i]; const c = colors[i]; sum[a][0]+=c[0]; sum[a][1]+=c[1]; sum[a][2]+=c[2]; sum[a][3]++; }
    for (let c=0;c<cents.length;c++){
      const s = sum[c];
      if (s[3] > 0){
        cents[c][0] = (s[0]/s[3])|0;
        cents[c][1] = (s[1]/s[3])|0;
        cents[c][2] = (s[2]/s[3])|0;
      } else {
        const any = colors[Math.floor(Math.random()*N)];
        cents[c] = [any[0], any[1], any[2]];
      }
    }
  }
  return cents;
}

function mapToPalette(grid, palette, dither){
  const w = grid.w, h = grid.h;
  const out = new Uint8ClampedArray(w*h*3);
  const buf = new Float32Array(grid.colors.length);
  for (let i=0;i<grid.colors.length;i++) buf[i] = grid.colors[i];
  const at = (x,y,c) => (y*w + x)*3 + c;
  const add = (x,y,c, delta) => {
    if (x<0 || y<0 || x>=w || y>=h) return;
    const i = at(x,y,c);
    buf[i] = clamp(buf[i] + delta, 0, 255);
  };
  for (let y=0;y<h;y++){
    for (let x=0;x<w;x++){
      const i = at(x,y,0);
      const curr = [buf[i], buf[i+1], buf[i+2]];
      const ci = nearestIndex(curr, palette);
      const best = palette[ci];
      out[i] = best[0]; out[i+1]=best[1]; out[i+2]=best[2];
      if (dither){
        const er = curr[0]-best[0], eg=curr[1]-best[1], eb=curr[2]-best[2];
        add(x+1, y  , 0, er*7/16); add(x+1, y  , 1, eg*7/16); add(x+1, y  , 2, eb*7/16);
        add(x-1, y+1, 0, er*3/16); add(x-1, y+1, 1, eg*3/16); add(x-1, y+1, 2, eb*3/16);
        add(x  , y+1, 0, er*5/16); add(x  , y+1, 1, eg*5/16); add(x  , y+1, 2, eb*5/16);
        add(x+1, y+1, 0, er*1/16); add(x+1, y+1, 1, eg*1/16); add(x+1, y+1, 2, eb*1/16);
      }
    }
  }
  return { w, h, colors: out };
}

function renderGrid(grid, opts){
  const scale = Math.max(6, Math.floor(960 / Math.max(grid.w, grid.h)));
  canvas.width = grid.w * scale;
  canvas.height = grid.h * scale;
  const s = scale;
  ctx.clearRect(0,0,canvas.width, canvas.height);
  ctx.save();
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0,0,canvas.width, canvas.height);
  for (let y=0;y<grid.h;y++){
    for (let x=0;x<grid.w;x++){
      if (opts.mask && opts.mask[(y*grid.w + x)]===1) continue;
      const i = (y*grid.w + x)*3;
      const r = grid.colors[i], g = grid.colors[i+1], b = grid.colors[i+2];
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      const cx = x*s, cy = y*s;
      if (opts.drawStyle === 'square'){
        ctx.fillRect(cx, cy, s, s);
      } else {
        const pad = Math.max(1, Math.floor(s*0.12));
        const rad = (s - pad*2)/2;
        ctx.beginPath();
        ctx.arc(cx + s/2, cy + s/2, rad, 0, Math.PI*2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  if (opts.gridStyle !== 'none'){
    ctx.strokeStyle = opts.gridStyle === 'bold' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = opts.gridStyle === 'bold' ? 1.2 : 0.6;
    ctx.beginPath();
    for (let x=0;x<=grid.w;x++){ ctx.moveTo(x*s+0.5, 0); ctx.lineTo(x*s+0.5, canvas.height); }
    for (let y=0;y<=grid.h;y++){ ctx.moveTo(0, y*s+0.5); ctx.lineTo(canvas.width, y*s+0.5); }
    ctx.stroke();
  }
  if (opts.showBoards){
    const bc = opts.boardCols|0, br = opts.boardRows|0;
    if (bc>0 && br>0){
      ctx.strokeStyle = 'rgba(233,84,84,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x=bc; x<grid.w; x+=bc){ ctx.moveTo(x*s+0.5,0); ctx.lineTo(x*s+0.5, canvas.height); }
      for (let y=br; y<grid.h; y+=br){ ctx.moveTo(0, y*s+0.5); ctx.lineTo(canvas.width, y*s+0.5); }
      ctx.stroke();
    }
  }
  ctx.restore();
}

function buildStats(grid, advanced, boardCols, boardRows, mask){
  const counts = new Map();
  const perBoard = new Map();
  for (let y=0;y<grid.h;y++){
    for (let x=0;x<grid.w;x++){
      if (mask && mask[(y*grid.w + x)]===1) continue;
      const i = (y*grid.w + x)*3;
      const key = toKey(grid.colors[i], grid.colors[i+1], grid.colors[i+2]);
      counts.set(key, (counts.get(key)||0)+1);
      if (advanced){
        const bx = Math.floor(x / boardCols);
        const by = Math.floor(y / boardRows);
        const bid = bx + ',' + by;
        if (!perBoard.has(bid)) perBoard.set(bid, new Map());
        const m = perBoard.get(bid);
        m.set(key, (m.get(key)||0)+1);
      }
    }
  }
  return { counts, perBoard };
}

function renderStatsTable(counts){
  const tbody = document.querySelector('#statsTable tbody');
  tbody.innerHTML = '';
  const arr = Array.from(counts.entries()).map(([k,v]) => ({rgb: fromKey(k), count: v}));
  arr.sort((a,b)=> b.count - a.count);
  for (const item of arr){
    const tr = document.createElement('tr');
    const [r,g,b] = item.rgb;
    const rgbStr = `RGB(${r},${g},${b})`;
    tr.innerHTML = `<td><span class="swatch" style="background: rgb(${r},${g},${b})"></span></td><td>${rgbStr}</td><td>${item.count}</td>`;
    tbody.appendChild(tr);
  }
}

function exportCSV(counts, perBoard){
  const lines = [];
  lines.push('RGB,数量');
  const arr = Array.from(counts.entries()).map(([k,v]) => ({rgb: fromKey(k), count: v}));
  arr.sort((a,b)=> b.count - a.count);
  for (const item of arr){
    const [r,g,b] = item.rgb;
    lines.push(`${r}-${g}-${b},${item.count}`);
  }
  if (perBoard && perBoard.size){
    lines.push('');
    lines.push('--- 分板统计 ---');
    for (const [bid, m] of perBoard.entries()){
      lines.push(`板块(${bid})`);
      lines.push('RGB,数量');
      const a2 = Array.from(m.entries()).map(([k,v])=>({rgb: fromKey(k), count: v})).sort((x,y)=>y.count-x.count);
      for (const item of a2){
        const [r,g,b] = item.rgb;
        lines.push(`${r}-${g}-${b},${item.count}`);
      }
      lines.push('');
    }
  }
  const blob = new Blob([lines.join('\r\n')], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bead_stats.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function generate(){
  if (!state.sourceImg){
    alert('请先导入图片。');
    return;
  }
  const gw = clamp(parseInt(input.cols.value)||48, 4, 400);
  const gh = clamp(parseInt(input.rows.value)||48, 4, 400);
  let grid = buildGridSimple(state.sourceImg, gw, gh, input.simpleAverage ? input.simpleAverage.checked : true);
  const mode = input.mode.value;
  if (mode === 'standard' || mode === 'advanced'){
    const k = clamp(parseInt((mode==='standard'?input.stdK.value:input.advK.value))||(mode==='standard'?16:16), 2, 64);
    const dither = (mode==='standard'? input.stdDither.value : input.advDither.value) === 'on';
    const palette = kmeansPalette(gridToColorList(grid), k, 10);
    grid = mapToPalette(grid, palette, dither);
    state.palette = palette;
  } else {
    state.palette = null;
  }
  let mask = null;
  if (input.bgEnable && input.bgEnable.checked){
    const tol = clamp(parseInt(input.bgTolerance.value)||18, 0, 128);
    let target = null;
    if (input.bgMode.value === 'manual'){
      const hex = input.bgColor.value;
      const r = parseInt(hex.substr(1,2),16), g = parseInt(hex.substr(3,2),16), b = parseInt(hex.substr(5,2),16);
      target = [r,g,b];
    } else {
      const pick = (x,y)=>{ const i=(y*grid.w + x)*3; return [grid.colors[i], grid.colors[i+1], grid.colors[i+2]]; };
      const corners = [pick(0,0), pick(grid.w-1,0), pick(0,grid.h-1), pick(grid.w-1,grid.h-1)];
      let r=0,g=0,b=0; for (const c of corners){ r+=c[0]; g+=c[1]; b+=c[2]; }
      target=[(r/4)|0,(g/4)|0,(b/4)|0];
    }
    mask = new Uint8Array(grid.w*grid.h);
    for (let y=0;y<grid.h;y++){
      for (let x=0;x<grid.w;x++){
        const i=(y*grid.w + x)*3;
        const d0=grid.colors[i]-target[0];
        const d1=grid.colors[i+1]-target[1];
        const d2=grid.colors[i+2]-target[2];
        const d=Math.sqrt(d0*d0+d1*d1+d2*d2);
        if (d <= tol) mask[y*grid.w + x]=1;
      }
    }
  }
  state.grid = grid;
  state.lastMask = mask;
  renderGrid(grid, {
    gridStyle: input.gridStyle.value,
    drawStyle: input.drawStyle.value,
    showBoards: input.mode.value==='advanced' && input.showBoards.checked,
    boardCols: parseInt(input.boardCols.value)||29,
    boardRows: parseInt(input.boardRows.value)||29,
    mask
  });
  const advanced = input.mode.value==='advanced';
  const stats = buildStats(
    grid,
    advanced,
    parseInt(input.boardCols.value)||29,
    parseInt(input.boardRows.value)||29,
    mask
  );
  state.boardCounts = stats.perBoard;
  renderStatsTable(stats.counts);
  input.btnDownload.disabled = false;
  input.btnExportCSV.disabled = false;
}

input.btnGenerate.addEventListener('click', generate);

input.btnDownload.addEventListener('click', () => {
  if (!state.grid){ return; }
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bead_pattern.png';
  a.click();
});

input.btnExportCSV.addEventListener('click', () => {
  if (!state.grid) return;
  let mask = null;
  if (input.bgEnable && input.bgEnable.checked){
    if (state.lastMask && state.lastMask.length === state.grid.w*state.grid.h){
      mask = state.lastMask;
    } else {
      const tol = clamp(parseInt(input.bgTolerance.value)||18, 0, 128);
      let target = null;
      if (input.bgMode.value === 'manual'){
        const hex = input.bgColor.value;
        const r = parseInt(hex.substr(1,2),16), g = parseInt(hex.substr(3,2),16), b = parseInt(hex.substr(5,2),16);
        target = [r,g,b];
      } else {
        const pick = (x,y)=>{ const i=(y*state.grid.w + x)*3; return [state.grid.colors[i], state.grid.colors[i+1], state.grid.colors[i+2]]; };
        const corners = [pick(0,0), pick(state.grid.w-1,0), pick(0,state.grid.h-1), pick(state.grid.w-1,state.grid.h-1)];
        let r=0,g=0,b=0; for (const c of corners){ r+=c[0]; g+=c[1]; b+=c[2]; }
        target=[(r/4)|0,(g/4)|0,(b/4)|0];
      }
      mask = new Uint8Array(state.grid.w*state.grid.h);
      for (let y=0;y<state.grid.h;y++){
        for (let x=0;x<state.grid.w;x++){
          const i=(y*state.grid.w + x)*3;
          const d0=state.grid.colors[i]-target[0];
          const d1=state.grid.colors[i+1]-target[1];
          const d2=state.grid.colors[i+2]-target[2];
          const d=Math.sqrt(d0*d0+d1*d1+d2*d2);
          if (d <= tol) mask[y*state.grid.w + x]=1;
        }
      }
    }
  }
  const res = buildStats(
    state.grid,
    input.mode.value==='advanced',
    parseInt(input.boardCols.value)||29,
    parseInt(input.boardRows.value)||29,
    mask
  );
  exportCSV(res.counts, input.mode.value==='advanced' ? state.boardCounts : null);
});

(function setupPanZoom(){
  let scale = 1, isPanning = false, lastX=0, lastY=0, offsetX=0, offsetY=0, spaceDown=false;
  const wrap = document.getElementById('canvasWrap');
  function apply(){
    canvas.style.transformOrigin = '0 0';
    canvas.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
  }
  wrap.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1.1 : 0.9;
    scale = clamp(scale * delta, 0.2, 8);
    apply();
  }, {passive:false});
  window.addEventListener('keydown', (e)=>{ if (e.code==='Space'){ spaceDown=true; }});
  window.addEventListener('keyup', (e)=>{ if (e.code==='Space'){ spaceDown=false; isPanning=false; }});
  canvas.addEventListener('mousedown', (e) => {
    if (!spaceDown) return;
    isPanning = true; lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener('mousemove', (e) => {
    if (!isPanning) return;
    offsetX += e.clientX - lastX;
    offsetY += e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    apply();
  });
  window.addEventListener('mouseup', () => { isPanning = false; });
})();
