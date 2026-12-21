// Núcleo do gerador de plaquinha: PIX, QR em malha, texto em malha, 3MF Bambu.
// Funciona no navegador (bibliotecas globais) e no Node (para teste).
const Core = (() => {
  const L = {}; // libs: qrcode, opentype, earcut, JSZip

  // ---------- PIX (BR Code estático) ----------
  function semAcento(s) {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '');
  }
  function campo(id, v) { return id + String(v.length).padStart(2, '0') + v; }
  function crc16(s) {
    let c = 0xFFFF;
    for (let i = 0; i < s.length; i++) {
      c ^= s.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
    }
    return c.toString(16).toUpperCase().padStart(4, '0');
  }
  function chaveNormalizada(tipo, chave) {
    let k = chave.trim();
    if (tipo === 'cpf' || tipo === 'cnpj') return k.replace(/\D/g, '');
    if (tipo === 'tel') {
      let d = k.replace(/\D/g, '');
      if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
      return '+55' + d;
    }
    if (tipo === 'email') return k.toLowerCase();
    return k;
  }
  function pix({ tipo, chave, nome, cidade, valor, txid }) {
    const k = chaveNormalizada(tipo, chave);
    const conta = campo('00', 'br.gov.bcb.pix') + campo('01', k);
    let p = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986');
    const v = parseFloat(String(valor || '').replace(/\./g, '').replace(',', '.'));
    if (v > 0) p += campo('54', v.toFixed(2));
    p += campo('58', 'BR');
    p += campo('59', semAcento(nome || 'RECEBEDOR').toUpperCase().slice(0, 25).trim() || 'RECEBEDOR');
    p += campo('60', semAcento(cidade || 'FORTALEZA').toUpperCase().slice(0, 15).trim() || 'FORTALEZA');
    const id = semAcento(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
    p += campo('62', campo('05', id));
    p += '6304';
    return p + crc16(p);
  }
  function validarCopiaCola(s) {
    s = s.trim();
    if (!/^000201/.test(s) || s.length < 30) return false;
    return crc16(s.slice(0, -4)) === s.slice(-4).toUpperCase();
  }

  // ---------- QR ----------
  function qrMatriz(texto, ecc) {
    const q = L.qrcode(0, ecc || 'M');
    q.addData(unescape(encodeURIComponent(texto)), 'Byte');
    q.make();
    const n = q.getModuleCount(), m = [];
    for (let r = 0; r < n; r++) { m.push([]); for (let c = 0; c < n; c++) m[r].push(q.isDark(r, c)); }
    return m;
  }
  // junta módulos em retângulos (menos triângulos)
  function retangulos(m) {
    const n = m.length, usado = m.map(r => r.map(() => false)), out = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!m[r][c] || usado[r][c]) continue;
      let w = 1; while (c + w < n && m[r][c + w] && !usado[r][c + w]) w++;
      let h = 1;
      outer: while (r + h < n) { for (let i = 0; i < w; i++) if (!m[r + h][c + i] || usado[r + h][c + i]) break outer; h++; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) usado[r + y][c + x] = true;
      out.push([c, r, w, h]);
    }
    return out;
  }
  function malha() { return { v: [], t: [] }; }
  function caixa(M, x0, y0, x1, y1, z0, z1) {
    const b = M.v.length / 3;
    M.v.push(x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
    [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
      .forEach(f => M.t.push(b + f[0], b + f[1], b + f[2]));
  }
  const QR_MEIO = 47.7779; // meio-lado no referencial local da peça (escala 0.6238 → 59,6 mm)
  function malhaQR(m) {
    const n = m.length, s = 2 * QR_MEIO / n, M = malha(), e = 0.004;
    for (const [c, r, w, h] of retangulos(m)) {
      const x0 = -QR_MEIO + c * s - e, x1 = -QR_MEIO + (c + w) * s + e;
      const y1 = QR_MEIO - r * s + e, y0 = QR_MEIO - (r + h) * s - e;
      caixa(M, Math.max(x0, -QR_MEIO), Math.max(y0, -QR_MEIO), Math.min(x1, QR_MEIO), Math.min(y1, QR_MEIO), -0.5, 0.5);
    }
    return M;
  }

  // ---------- Texto ----------
  let fonte = null;
  function carregarFonte(buf) { fonte = L.opentype.parse(buf); }
  function area(p) { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; } // >0 = anti-horário
  function dentro(pt, p) {
    let d = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  // contornos de uma linha de texto, em mm, eixo y para cima, baseline em 0
  function contornos(texto, tam) {
    const path = fonte.getPath(texto, 0, 0, tam, { kerning: true });
    const cs = []; let cur = null, px = 0, py = 0;
    const add = (x, y) => { cur.push([x, -y]); px = x; py = y; };
    const passos = 8;
    for (const k of path.commands) {
      if (k.type === 'M') { if (cur && cur.length > 2) cs.push(cur); cur = []; add(k.x, k.y); }
      else if (k.type === 'L') add(k.x, k.y);
      else if (k.type === 'Q') { const x0 = px, y0 = py; for (let i = 1; i <= passos; i++) { const t = i / passos, u = 1 - t; add(u * u * x0 + 2 * u * t * k.x1 + t * t * k.x, u * u * y0 + 2 * u * t * k.y1 + t * t * k.y); } }
      else if (k.type === 'C') { const x0 = px, y0 = py; for (let i = 1; i <= passos; i++) { const t = i / passos, u = 1 - t; add(u * u * u * x0 + 3 * u * u * t * k.x1 + 3 * u * t * t * k.x2 + t * t * t * k.x, u * u * u * y0 + 3 * u * u * t * k.y1 + 3 * u * t * t * k.y2 + t * t * t * k.y); } }
      else if (k.type === 'Z') { if (cur && cur.length > 2) cs.push(cur); cur = null; }
    }
    if (cur && cur.length > 2) cs.push(cur);
    // limpa pontos repetidos (inclusive o fechamento)
    return cs.map(c => {
      const o = [];
      for (const p of c) { const q = o[o.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-4) o.push(p); }
      while (o.length > 2 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) < 1e-4) o.pop();
      return o;
    }).filter(c => c.length > 2 && Math.abs(area(c)) > 1e-4);
  }
  function caixaLim(cs) {
    let a = [1e9, 1e9, -1e9, -1e9];
    for (const c of cs) for (const [x, y] of c) { a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y); a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y); }
    return a;
  }
  // monta o bloco de texto (1 ou mais linhas), centralizado em (cx, cy), cabendo em larguraMax
  function blocoTexto(linhas, tam, larguraMax, alturaMax) {
    linhas = linhas.map(s => s.trim()).filter(Boolean);
    if (!linhas.length) return { cs: [], tam, w: 0, h: 0 };
    const montar = t => {
      const out = []; const passo = t * 1.22;
      linhas.forEach((ln, i) => {
        const cs = contornos(ln, t); if (!cs.length) return;
        const b = caixaLim(cs), dx = -(b[0] + b[2]) / 2, dy = -i * passo;
        cs.forEach(c => out.push(c.map(([x, y]) => [x + dx, y + dy])));
      });
      return out;
    };
    let t = tam, cs = montar(t), b = caixaLim(cs);
    const k = Math.min(1, larguraMax / (b[2] - b[0]), alturaMax ? alturaMax / (b[3] - b[1]) : 1);
    if (k < 1) { t = tam * k * 0.995; cs = montar(t); b = caixaLim(cs); }
    const cy = (b[1] + b[3]) / 2;
    cs = cs.map(c => c.map(([x, y]) => [x, y - cy]));
    return { cs, tam: t, w: b[2] - b[0], h: b[3] - b[1] };
  }
  // extrusão: contornos 2D (centrados em 0) → malha 3D em coords do objeto
  function extrudar(cs, cx, cy, z0, z1, M, xf) {
    M = M || malha();
    // classifica por profundidade de aninhamento
    const info = cs.map((c, i) => ({ c, i, a: Math.abs(area(c)), pais: [] }));
    for (const A of info) for (const B of info) if (A !== B && B.a > A.a && dentro(A.c[0], B.c)) A.pais.push(B);
    const externos = info.filter(o => o.pais.length % 2 === 0);
    for (const ext of externos) {
      const furos = info.filter(o => o.pais.length % 2 === 1 && o.pais.length === ext.pais.length + 1 && o.pais.includes(ext));
      const oc = ext.c.slice(); if (area(oc) < 0) oc.reverse(); // externo anti-horário
      const aneis = [oc, ...furos.map(f => { const h = f.c.slice(); if (area(h) > 0) h.reverse(); return h; })]; // furos horário
      const flat = [], holes = [];
      aneis.forEach((r, k) => { if (k) holes.push(flat.length / 2); r.forEach(p => flat.push(p[0], p[1])); });
      const tri = L.earcut(flat, holes, 2);
      const base = M.v.length / 3, nP = flat.length / 2;
      const P = (x, y, z) => { const p = xf([x + cx, y + cy, z]); M.v.push(p[0], p[1], p[2]); };
      for (let i = 0; i < nP; i++) P(flat[2 * i], flat[2 * i + 1], z0);
      for (let i = 0; i < nP; i++) P(flat[2 * i], flat[2 * i + 1], z1);
      // orientação: garante normal do topo para +z
      const ccw = (a, b, c) => (flat[2 * b] - flat[2 * a]) * (flat[2 * c + 1] - flat[2 * a + 1]) - (flat[2 * b + 1] - flat[2 * a + 1]) * (flat[2 * c] - flat[2 * a]) > 0;
      for (let i = 0; i < tri.length; i += 3) {
        let [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]];
        if (!ccw(a, b, c)) [b, c] = [c, b];
        M.t.push(base + nP + a, base + nP + b, base + nP + c); // topo
        M.t.push(base + a, base + c, base + b);                 // fundo
      }
      // paredes
      let off = 0;
      for (const r of aneis) {
        const n = r.length;
        for (let i = 0; i < n; i++) {
          const a = off + i, b = off + (i + 1) % n;
          M.t.push(base + a, base + b, base + nP + b, base + a, base + nP + b, base + nP + a);
        }
        off += n;
      }
    }
    return M;
  }

  // ---------- Layout da placa (coords do objeto, do modelo original) ----------
  const PLACA = { cx: -28.0126156, cy: -0.7973362, w: 98.2, h: 140.62 };
  const TOPO = { y: 47.9970224, largura: 84, tam: 12 };
  const NOME = { y: -58.54, y2: -59.6, largura: 86 };
  // transformações dos componentes (linhas: m00..m22, tx ty tz, convenção 3MF p' = p·M + t)
  const XF = {
    qr: '0.623800071 0 0 0 0.623800071 0 0 0 2 -27.8117917 -22.0773846 1.5',
    topo: '1 0 0 0 0 -1 0 1 0 -28.0126156 47.9970224 2.99999826',
    nome: '1 0 0 0 1 0 0 0 1 -28.0126156 -58.5139535 2',
  };
  function inversa(str) {
    const a = str.split(/\s+/).map(Number);
    const m = [[a[0], a[1], a[2]], [a[3], a[4], a[5]], [a[6], a[7], a[8]]], t = [a[9], a[10], a[11]];
    const d = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const inv = [
      [(m[1][1] * m[2][2] - m[1][2] * m[2][1]) / d, (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / d, (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / d],
      [(m[1][2] * m[2][0] - m[1][0] * m[2][2]) / d, (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / d, (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / d],
      [(m[1][0] * m[2][1] - m[1][1] * m[2][0]) / d, (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / d, (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / d]];
    return p => { const q = [p[0] - t[0], p[1] - t[1], p[2] - t[2]]; return [0, 1, 2].map(j => q[0] * inv[0][j] + q[1] * inv[1][j] + q[2] * inv[2][j]); };
  }
  function aplicar(str) {
    const a = str.split(/\s+/).map(Number);
    return p => [0, 1, 2].map(j => p[0] * a[j] + p[1] * a[3 + j] + p[2] * a[6 + j] + a[9 + j]);
  }

  // ---------- Peças fixas (fundo, moldura, logo PIX) ----------
  let fixas = null; // [{id, v:Float32Array, t:Uint16Array}]
  const XF_FIXAS = [
    '1 0 0 0 1 0 0 0 1 -28.0126156 -0.797336211 1',
    '1 0 0 0 1 0 0 0 1 -28.0126156 -0.797332396 3',
    '1 0 0 0 1 0 0 0 3 -15.0598387 35.4633945 2.5',
    '1 0 0 0 1 0 0 0 3 -52.7643437 29.8053917 2.5',
    '1 0 0 0 1 0 0 0 3 -1.57819218 25.9191993 2.5',
    '1 0 0 0 1 0 0 0 3 -27.4298555 22.5108722 2.5',
    '1 0 0 0 1 0 0 0 3 -17.0195479 25.8698715 2.5',
    '1 0 0 0 1 0 0 0 3 -52.7598433 22.9553359 2.5',
    '1 0 0 0 1 0 0 0 3 -52.7737374 16.1272014 2.5'];
  function b64(s) {
    if (typeof Buffer !== 'undefined') { const b = Buffer.from(s, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
    const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer;
  }
  function carregarFixas(parts) { fixas = parts.map(p => ({ id: p.id, v: new Float32Array(b64(p.v)), t: new Uint16Array(b64(p.t)) })); }

  // ---------- Gera todas as peças ----------
  function gerar(op) {
    const qm = qrMatriz(op.qrTexto, op.ecc);
    const qr = malhaQR(qm);
    const topo = blocoTexto([op.topo || ''], TOPO.tam, TOPO.largura, 13);
    const linhasNome = (op.nome || '').split(/\n/).map(s => s.trim()).filter(Boolean).slice(0, 2);
    const tamNome = Math.min(op.tamNome || 6.3, linhasNome.length > 1 ? 5.2 : 8);
    const nome = blocoTexto(linhasNome, tamNome, NOME.largura, linhasNome.length > 1 ? 12 : 9);
    const xfT = inversa(XF.topo), xfN = inversa(XF.nome);
    const mt = extrudar(topo.cs, PLACA.cx, TOPO.y, 2, 4, null, xfT);
    const mn = extrudar(nome.cs, PLACA.cx, linhasNome.length > 1 ? NOME.y2 : NOME.y, 2, 4, null, xfN);
    return { qm, qr, topo, nome, mt, mn, modulo: 59.61 / qm.length, qrSeparado: !!op.qrSeparado };
  }

  // ---------- Preview (triângulos em coords do objeto, vistos de cima) ----------
  function trisMundo(g) {
    const lista = []; // {cor:'base'|'det', z, pts:Float32Array(xy*3 por tri)}
    const add = (v, t, xfs, cor, z) => {
      const f = aplicar(xfs), arr = [];
      for (let i = 0; i < t.length; i += 3) {
        const P = [t[i], t[i + 1], t[i + 2]].map(k => f([v[3 * k], v[3 * k + 1], v[3 * k + 2]]));
        // só faces para cima
        const nz = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
        if (nz <= 1e-9) continue;
        arr.push(P[0][0], P[0][1], P[1][0], P[1][1], P[2][0], P[2][1]);
      }
      lista.push({ cor, z, a: arr });
    };
    fixas.forEach((p, i) => add(p.v, p.t, XF_FIXAS[i], i === 0 ? 'base' : 'det', i === 0 ? 0 : 1));
    add(g.qr.v, g.qr.t, XF.qr, g.qrSeparado ? 'qr' : 'det', 1);
    add(g.mt.v, g.mt.t, XF.topo, 'det', 2);
    add(g.mn.v, g.mn.t, XF.nome, 'det', 2);
    return lista;
  }

  // ---------- 3MF ----------
  const num = x => { const s = (+x).toFixed(5); return s.replace(/\.?0+$/, '') || '0'; };
  function objXML(id, uuid, v, t) {
    const out = [` <object id="${id}" p:UUID="${uuid}" type="model">\n  <mesh>\n   <vertices>\n`];
    for (let i = 0; i < v.length; i += 3) out.push(`    <vertex x="${num(v[i])}" y="${num(v[i + 1])}" z="${num(v[i + 2])}"/>\n`);
    out.push('   </vertices>\n   <triangles>\n');
    for (let i = 0; i < t.length; i += 3) out.push(`    <triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>\n`);
    out.push('   </triangles>\n  </mesh>\n </object>\n');
    return out.join('');
  }
  const escXML = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  async function arquivo3MF(g, op, tpl, thumbPNG) {
    const z = new L.JSZip();
    const malhas = [...fixas.map(p => ({ v: p.v, t: p.t })), g.qr, g.mt, g.mn];
    let obj = '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n';
    malhas.forEach((m, i) => { obj += objXML(i + 1, tpl.uuids[i], m.v, m.t); });
    obj += ' </resources>\n <build/>\n</model>\n';
    z.file('3D/Objects/object_1.model', obj);
    // modelo principal: só ajusta a posição x do nome (centralizado)
    let main = tpl['3D/3dmodel.model'].replace('-29.3192939 -58.5139535 2', XF.nome.split(' ').slice(9).join(' '));
    z.file('3D/3dmodel.model', main);
    let ms = tpl['Metadata/model_settings.config'];
    const titulo = (op.arquivo || 'Plaquinha').slice(0, 60);
    ms = ms.replace('value="My Sign Draft.3mf"', `value="${escXML(titulo)}"`);
    ms = ms.replace('text="Pague com"', `text="${escXML(op.topo || '')}"`);
    ms = ms.replace('text="Tereza Cristina Barbosa Barros"', `text="${escXML((op.nome || '').replace(/\n/g, ' '))}"`);
    ms = ms.replace('value="qrplus-pix (6).svg_1mm.stl"', 'value="qrcode.stl"');
    // QR num filamento separado: usa o filamento 1 do projeto (preto)
    if (g.qrSeparado) ms = ms.replace(/(<part id="10"[\s\S]*?<metadata key="extruder" value=")2"/, '$1' + '1"');
    ms = ms.replace('1 0 0 -29.319293899959263 0 1 0 -58.513953476387229 0 0 1 2', '1 0 0 -28.0126156 0 1 0 -58.513953476387229 0 0 1 2');
    ms = ms.replace('transform="1 0 0 0 1 0 0 0 1 -27.751619824414064 -58.513953476387229 2"', 'transform="1 0 0 0 1 0 0 0 1 -28.0126156 -58.513953476387229 2"');
    // contagem de faces das peças trocadas
    const faces = { 10: g.qr.t.length / 3, 11: g.mt.t.length / 3, 12: g.mn.t.length / 3 };
    ms = ms.replace(/(<part id="(\d+)"[\s\S]*?<mesh_stat face_count=")(\d+)"/g, (a, pre, id, n) => faces[id] ? `${pre}${faces[id]}"` : a);
    ms = ms.replace(/<metadata face_count="\d+"\/>/, `<metadata face_count="${malhas.reduce((s, m) => s + m.t.length / 3, 0)}"/>`);
    // miniaturas: só a nossa
    ms = ms.replace(/\s*<metadata key="(thumbnail_no_light_file|top_file|pick_file)"[^>]*\/>/g, '');
    if (!thumbPNG) ms = ms.replace(/\s*<metadata key="thumbnail_file"[^>]*\/>/, '');
    z.file('Metadata/model_settings.config', ms);
    for (const k of ['Metadata/project_settings.config', 'Metadata/slice_info.config', 'Metadata/cut_information.xml', 'Metadata/custom_gcode_per_layer.xml', 'Metadata/filament_sequence.json', '3D/_rels/3dmodel.model.rels', '[Content_Types].xml']) z.file(k, tpl[k]);
    let rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n';
    if (thumbPNG) {
      z.file('Metadata/plate_1.png', thumbPNG); z.file('Metadata/plate_1_small.png', thumbPNG);
      rels += ' <Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>\n <Relationship Target="/Metadata/plate_1.png" Id="rel-4" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-middle"/>\n <Relationship Target="/Metadata/plate_1_small.png" Id="rel-5" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-small"/>\n';
    }
    rels += '</Relationships>';
    z.file('_rels/.rels', rels);
    return z.generateAsync({ type: op.node ? 'nodebuffer' : 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: 'model/3mf' });
  }
  // STL binário só do QR (já na escala final, 59,6 mm, 2 mm de altura)
  function stlQR(g) {
    const f = aplicar(XF.qr), v = g.qr.v, t = g.qr.t, n = t.length / 3;
    const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
    dv.setUint32(80, n, true);
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50;
      for (let k = 0; k < 3; k++) {
        const q = t[3 * i + k], p = f([v[3 * q], v[3 * q + 1], v[3 * q + 2]]);
        p[0] -= -27.8117917; p[1] -= -22.0773846; p[2] -= 0.5;
        for (let j = 0; j < 3; j++) dv.setFloat32(o + 12 + k * 12 + j * 4, p[j], true);
      }
    }
    return buf;
  }

  return { L, pix, validarCopiaCola, crc16, carregarFonte, carregarFixas, gerar, trisMundo, arquivo3MF, stlQR, PLACA, qrMatriz };
})();
if (typeof module !== 'undefined') module.exports = Core;
