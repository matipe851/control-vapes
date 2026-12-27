
(() => {
const $app = document.getElementById('app');
const S = { db:null, auth:null, adminExists:null, authChecked:false, me:null, users:{}, prods:{}, clients:{}, ventas:{}, compras:{}, fallas:{}, ff:{}, ready:{usuarios:false,productos:false,clientes:false,ventas:false,compras:false}, tab:'resumen', period:'mes', sorteo:{}, sorteoVis:{}, sorteoCfg:null, sorteoReady:false, sorteoErr:null, raspa:{}, raspaCfg:null, raspaErr:null, rbulk:null, ganador:null, authErr:'', confirm:null, ventaClienteNuevo:false, vLines:null, vf:{}, bulkSel:null, bulk:null, bulkMsg:'stock', cobroMedio:'Mercado Pago', pedSem:2, kf:{}, blue:null };
const newLine = () => ({prod:'', cant:'1', precio:''});
const MEDIOS = ['Mercado Pago','Fiado'];
const COBRO_MEDIOS = ['Mercado Pago'];
const ars = new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0});
const n0 = new Intl.NumberFormat('es-AR');
const money = v => ars.format(v||0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = x => String(x).padStart(2,'0');
const today = () => { const d=new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const dParse = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); };
const daysBetween = (a,b) => Math.round((dParse(b)-dParse(a))/86400000);
const fmtDate = s => { if(!s) return '—'; const [y,m,d]=s.split('-'); return `${d}/${m}/${y.slice(2)}`; };
const MES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const ssGet = k => { try { return localStorage.getItem(k); } catch(e){ return null; } };
const ssSet = (k,v) => { try { v==null ? localStorage.removeItem(k) : localStorage.setItem(k,v); } catch(e){} };
S.tab = ssGet('cv_tab') || 'resumen';
S.period = ssGet('cv_period') || 'mes';
S.pedSem = Number(ssGet('cv_pedsem'))||2;
S.kf = {mon: ssGet('cv_kmon')||'USD'};

function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.hidden=false; clearTimeout(toast._t); toast._t=setTimeout(()=>t.hidden=true,2600); }

// ---------- auth helpers ----------
const EMAIL_DOMAIN='controlvapes.app';
const toEmail = u => `${u}@${EMAIL_DOMAIN}`;
const normUser = u => String(u||'').trim().toLowerCase().replace(/[^a-z0-9._-]/g,'');

// ---------- derived data ----------
function stockOf(pid){
  const p=S.prods[pid]; if(!p) return 0;
  let s = Number(p.stockInicial)||0;
  for(const c of Object.values(S.compras)) if(c.productoId===pid) s += Number(c.cantidad)||0;
  for(const v of Object.values(S.ventas)) if(v.productoId===pid) s -= Number(v.cantidad)||0;
  for(const f of Object.values(S.fallas)){ const q=Number(f.cantidad)||1;
    if(f.productoId===pid) s -= q;                                   // el que le di al cliente sale del stock
    if(f.estado==='repuesto' && (f.repuestoId||f.fallaId||f.productoId)===pid) s += q; } // el que me cambió el proveedor vuelve
  return s;
}
// Lotes: el stock inicial del sabor + cada reposición. Cada lote tiene su costo y precio.
function lotsOf(pid){
  const p=S.prods[pid]; if(!p) return [];
  const lots=[{id:'ini:'+pid, ini:true, fecha:'', creado:0, cant:Number(p.stockInicial)||0, costo:Number(p.costo)||0, precio:Number(p.precio)||0}];
  for(const c of Object.values(S.compras)) if(c.productoId===pid) lots.push({id:c.id, fecha:c.fecha||'', creado:c.creado||0, cant:Number(c.cantidad)||0,
    costo:Number(c.costoUnit)||Number(p.costo)||0, precio:(c.precioUnit!=null&&c.precioUnit!=='')?(Number(c.precioUnit)||0):(Number(p.precio)||0)});
  for(const f of Object.values(S.fallas)) if(f.estado==='repuesto' && (f.repuestoId||f.fallaId||f.productoId)===pid)
    lots.push({id:'fr:'+f.id, fecha:f.fechaRepuesto||f.fecha||'', creado:f.creado||0, cant:Number(f.cantidad)||1, costo:Number(p.costo)||0, precio:Number(p.precio)||0});
  lots.sort((a,b)=>(a.ini?-1:b.ini?1:0)||a.fecha.localeCompare(b.fecha)||a.creado-b.creado);
  lots.forEach(l=>l.restante=l.cant);
  const vs=[...Object.values(S.ventas).filter(v=>v.productoId===pid), ...Object.values(S.fallas).filter(f=>f.productoId===pid).map(f=>({fecha:f.fecha, creado:f.creado, cantidad:Number(f.cantidad)||1}))].sort((a,b)=>(a.fecha||'').localeCompare(b.fecha||'')||(a.creado||0)-(b.creado||0));
  const fifo=q=>{ for(const l of lots){ if(q<=0) break; const t=Math.min(l.restante,q); if(t>0){ l.restante-=t; q-=t; } } if(q>0 && lots.length) lots[lots.length-1].restante-=q; };
  for(const v of vs.filter(v=>v.loteId)){ let q=Number(v.cantidad)||0; const l=lots.find(x=>x.id===v.loteId);
    if(l){ const t=Math.min(Math.max(l.restante,0),q); l.restante-=t; q-=t; } if(q>0) fifo(q); }
  for(const v of vs.filter(v=>!v.loteId)) fifo(Number(v.cantidad)||0);
  return lots;
}
// Agrupa los lotes de un sabor por costo+precio: cada grupo es una "variante" que se ve por separado
function variantsOf(pid){
  const m=new Map();
  for(const l of lotsOf(pid)){ const k=l.costo+'|'+l.precio; if(!m.has(k)) m.set(k,{key:k, costo:l.costo, precio:l.precio, restante:0, lots:[]}); const g=m.get(k); g.lots.push(l); g.restante+=l.restante; }
  return [...m.values()];
}
const prodName = pid => S.prods[pid]?.sabor || '(sabor borrado)';
const clientName = cid => S.clients[cid]?.nombre || '(cliente borrado)';
const userName = u => S.users[u]?.nombre || S.users[u]?.usuario || '(usuario borrado)';

// ---------- WhatsApp ----------
const MSG_HEADER = 'ELF BAR ICE KING 40K PUFF';
// keyword → emoji (español e inglés). Se buscan en el nombre del sabor, en el orden en que aparecen.
const FRUTAS = [
  [/(triple ?berr|mixed ?berr)/,'🍓🫐🍇'], [/golden/,'🌟'], [/black ?mint/,'🖤'],
  [/(water ?melon|sand[ií]a)/,'🍉'], [/(straw ?berr|\bstraw\b|frutilla|fresa)/,'🍓'], [/(blue ?berr|black ?berr|rasp ?berr|frambuesa|mora\b|ar[aá]ndano|\bberr|cranberr|blue razz|\brazz)/,'🫐'],
  [/(grape|\buva)/,'🍇'], [/mango/,'🥭'], [/(banana|pl[aá]tano)/,'🍌'], [/(cherry|cereza)/,'🍒'], [/(peach|durazno|melocot)/,'🍑'],
  [/(pine ?apple|\banan[aá]|pi[ñn]a\b)/,'🍍'], [/(\bapple|manzana)/,'🍏'], [/(lemon|lim[oó]n|\blime|\blima\b)/,'🍋'],
  [/(orange|naranja|mandarin)/,'🍊'], [/kiwi/,'🥝'], [/(coconut|\bcoco\b)/,'🥥'], [/(\bmelon|\bmel[oó]n)/,'🍈'], [/(\bpear|\bpera\b)/,'🍐'],
  [/(passion|maracuy)/,'🌺'], [/(dragon|pitaya|pitahaya)/,'🐉'], [/(mint|menta)/,'🌿'], [/\bcola\b/,'🥤'], [/(tobacco|tabaco)/,'🍂'],
  [/(coffee|caf[eé])/,'☕'], [/(vanilla|vainilla)/,'🍦'], [/(candy|\bgum\b|chicle|bubble)/,'🍬'], [/(energy|red bull)/,'⚡']
];
function frutaDe(sabor){
  const s=' '+String(sabor||'').toLowerCase()+' ';
  const hits=[];
  for(const [re,em] of FRUTAS){ const m=s.match(re); if(m && !hits.some(h=>h.em===em)) hits.push({i:m.index, em}); }
  const out=hits.sort((a,b)=>a.i-b.i).map(h=>h.em).join('');
  const seg=typeof Intl!=='undefined'&&Intl.Segmenter?[...new Intl.Segmenter().segment(out)].map(x=>x.segment):Array.from(out);
  return [...new Set(seg)].join('');
}
const esIce = sabor => /\b(ice|frost)\b/i.test(String(sabor||''));
function mensajeStock(){
  const disp=Object.values(S.prods).filter(p=>stockOf(p.id)>0).sort((a,b)=>a.sabor.localeCompare(b.sabor));
  const lineas=disp.map(p=>`• ${p.sabor} ${frutaDe(p.sabor)}${esIce(p.sabor)?'❄️':''}`.trimEnd());
  const link = catalogoActivo() ? `\n\n🛒 Mirá precios y armá tu pedido acá:\n${catalogoURL()}` : '';
  return `*${MSG_HEADER}*\n\n` + (lineas.length? lineas.join('\n') : 'Por ahora no hay sabores en stock.') + link;
}
// ---------- Catálogo online ----------
const catalogoURL = () => 'https://vapdm-ba.web.app/';
const catalogoActivo = () => !!(S.catalogo && S.catalogo.activo!==false && S.catalogo.telefono && !S.catErr);
function catalogoItems(){
  return Object.values(S.prods).map(p=>{ const st=stockOf(p.id);
    const vg=variantsOf(p.id).filter(g=>g.restante>0); const precio=(vg[0]&&vg[0].precio)||Number(p.precio)||0;
    const ult=Object.values(S.compras).filter(c=>c.productoId===p.id&&c.fecha).map(c=>c.fecha).sort().pop();
    const nuevo = st>0 && !!ult && daysBetween(ult, today())<=10; // recién llegado: repuesto en los últimos 10 días
    const t=today(); const v7=Object.values(S.ventas).filter(v=>v.productoId===p.id && !v.canje && v.fecha && daysBetween(v.fecha,t)>=0 && daysBetween(v.fecha,t)<7).reduce((a,v)=>a+(Number(v.cantidad)||0),0); // para "el más pedido de la semana"
    return {id:p.id, sabor:saborCatalogo(p), emoji:frutaDe(p.sabor)||'💨', ice:esIce(p.sabor), precio, pocas:st>0&&st<=2, max:Math.max(st,0), agotado:st<=0, nuevo, v7};
  }).filter(Boolean).sort((a,b)=>a.sabor.localeCompare(b.sabor));
}
// Los Flavor Beast viajan aparte (itemsFB): una versión vieja del catálogo no los conoce y los mostraría como Ice King
const itemsPorMarca = () => { const t=catalogoItems(), fb=i=>FB_SUF.test(i.sabor); return {items:t.filter(i=>!fb(i)), itemsFB:t.filter(fb)}; };
const MODELOS = () => [...new Set(['Elf Bar Ice King','EBCREATE BC PRO','Flavor Beast',...Object.values(S.prods).map(p=>p.modelo).filter(Boolean)])];
const esModeloBC = m => /bc ?pro|ebcreate/i.test(String(m||''));
const BC_SUF = /\s*\(\s*(bc ?pro|ebcreate)\s*\)\s*$/i;
// Flavor Beast (50K): sus sabores terminan en "(Flavor Beast)", igual acá y en el catálogo
const FB_SUF = /\s*\(\s*flavou?r ?beast\s*\)\s*$/i;
const esModeloFB = m => /flavou?r ?beast/i.test(String(m||''));
const sinMarca = s => String(s||'').replace(BC_SUF,'').replace(FB_SUF,'').trim();
const MOD_NOM = {ik:'Ice King', bc:'EBCREATE', fb:'Flavor Beast'};
// ---------- Programa de puntos ----------
// 1 punto cada $100 pagados (con descuento aplicado). Cuentan las ventas desde PUNTOS_DESDE. No vencen.
const PUNTOS_DESDE = '2026-12-08', PUNTOS_CADA = 100, CANJE_BC = 3500, CANJE_FB = 4000, CANJE_IK = 4100, BIENVENIDA = 200;   // BIENVENIDA: puntos de regalo al crear cuenta en el catálogo
const canjeCosto = pid => ({bc:CANJE_BC, fb:CANJE_FB})[modKey(S.prods[pid])] || CANJE_IK;
const puntosVenta = v => (v.canje || v.medio==='Fiado' || !v.fecha || v.fecha<PUNTOS_DESDE) ? 0 : Math.floor(ventaTotal(v)/PUNTOS_CADA);
// Ruleta del catálogo: premio en puntos del giro de la cuenta (250 o 400; el vape gratis se entrega aparte)
const RULETA_PTS = {'250':250, '400':400};
const ruletaPts = cid => { const u=S.clients[cid]?.cuentaUid; return u && S.ruleta?.[u] ? (RULETA_PTS[S.ruleta[u].premio]||0) : 0; };
function ruletaHtml(){
  const g=Object.entries(S.ruleta||{}); if(!g.length) return '';
  const n=k=>g.filter(([,d])=>d.premio===k).length;
  const quien=u=>{ const c=Object.values(S.clients).find(x=>x.cuentaUid===u); const cu=S.cuentas?.[u]; return c?.nombre || (cu?`${cu.nombre||''} ${cu.apellido||''}`.trim()+' (cuenta sin vincular)':'Cuenta '+u.slice(0,6)); };
  const vapes=g.filter(([,d])=>d.premio==='vape');
  return `<p class="sub" style="margin:0 0 12px">🎡 Ruleta del catálogo: <b>${g.length}</b> giro${g.length===1?'':'s'} · ${n('250')} × 250 pts · ${n('400')} × 400 pts · ${n('nada')} sin premio${vapes.length?` · <b>${vapes.length} vape${vapes.length===1?'':'s'} gratis</b>`:''}. Los puntos de la ruleta ya están sumados en el ranking.</p>
    ${vapes.map(([u,d])=>`<p class="pill warn" style="display:inline-block;margin:0 6px 12px 0">🎁 Vape gratis de la ruleta: ${esc(quien(u))} (${fmtDate(new Date(d.t||0).toISOString().slice(0,10))}). Coordiná la entrega.</p>`).join('')}`;
}
function puntosDe(cid){
  let gan=0, us=0;
  for(const v of Object.values(S.ventas)){ if(v.clienteId!==cid) continue; if(v.canje) us+=Number(v.puntos)||0; else gan+=puntosVenta(v); }
  if(S.clients[cid]?.cuentaUid) gan+=BIENVENIDA+ruletaPts(cid);
  return {ganados:gan, usados:us, saldo:gan-us};
}
// Insignias que ve cada cliente en su cuenta del catálogo (salen de sus compras)
function insigniasDe(cid){
  const vs=Object.values(S.ventas).filter(v=>v.clienteId===cid && !v.canje && v.fecha);
  const out=['Cuenta creada'];
  if(!vs.length) return out;
  const unid=vs.reduce((a,v)=>a+(Number(v.cantidad)||0),0);
  const sabores=new Set(vs.map(v=>sinMarca(S.prods[v.productoId]?.sabor).toLowerCase()).filter(Boolean));
  const ice=vs.filter(v=>/ice|frost|mint|menthol/i.test(S.prods[v.productoId]?.sabor||'')).reduce((a,v)=>a+(Number(v.cantidad)||0),0);
  const desde=vs.map(v=>v.fecha).sort()[0].slice(0,4);
  out.push('Cliente desde '+desde);
  if(unid>=5) out.push('5 vapes'); if(unid>=10) out.push('10 vapes'); if(unid>=25) out.push('25 vapes');
  if(sabores.size>=3) out.push('Probó 3 sabores'); if(sabores.size>=5) out.push('Probó 5 sabores');
  if(unid>=3 && ice/unid>=0.6) out.push('Fan del Ice');
  if(Object.values(S.ventas).some(v=>v.clienteId===cid && v.canje)) out.push('Canjeó puntos');
  return out;
}
// Lo que ya consumió cada cliente (todas sus compras, también las de antes de crear la cuenta): sabor, modelo y unidades
function consumoDe(cid){
  const m={};
  for(const v of Object.values(S.ventas)){ if(v.clienteId!==cid || !v.fecha) continue; const pr=S.prods[v.productoId]; if(!pr) continue;
    const sab=sinMarca(pr.sabor); if(!sab) continue; const mod=MOD_NOM[modKey(pr)];
    const k=mod+'|'+sab.toLowerCase(); const o=m[k]||(m[k]={s:sab, m:mod, u:0, f:''}); o.u+=Number(v.cantidad)||0; if(v.fecha>o.f) o.f=v.fecha; }
  return Object.values(m).filter(o=>o.u>0).sort((a,b)=>b.u-a.u||b.f.localeCompare(a.f)).slice(0,30);
}
const puntosTxt = n => new Intl.NumberFormat('es-AR').format(n||0);
// Cuentas del catálogo: se vinculan solas con el cliente que tiene el mismo celular (sin tocar el nombre agendado).
// Si el celular no está en la planilla, se crea un cliente nuevo. También se les copian los puntos para que los vean en el catálogo.
let syncT=null, syncing=false, syncOtra=false;
const estable = x => JSON.stringify(x, (k,v)=> v && typeof v==='object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o,kk)=>(o[kk]=v[kk],o),{}) : v);
// En la cuenta se guardan los puntos SIN el regalo de bienvenida y el regalo aparte (el catálogo los suma). Así una planilla vieja abierta no pisa el total.
// Lo mismo con la ruleta: el catálogo suma el premio que lee de la cuenta, así que acá se descuenta.
const ptsCuenta = cid => puntosDe(cid).saldo - (S.clients[cid]?.cuentaUid ? BIENVENIDA + ruletaPts(cid) : 0);
function syncCuentasPronto(){ clearTimeout(syncT); syncT=setTimeout(syncCuentas, 1500); }
async function syncCuentas(){
  if(syncing){ syncOtra=true; return; }
  if(S.users[S.me]?.rol!=='admin' || !S.cuentas || !S.ready.clientes || !S.ready.ventas) return;
  syncing=true;
  try{
    const b=S.db.batch(); let n=0; const now=Date.now();
    for(const cu of Object.values(S.cuentas)){
      let cid = cu.clienteId && S.clients[cu.clienteId] ? cu.clienteId : null;
      if(!cid){
        const m=Object.values(S.clients).find(c=>c.cuentaUid===cu.id) || Object.values(S.clients).find(c=>!c.cuentaUid && waNumber(c.contacto)===cu.tel);
        if(m){ cid=m.id; if(m.cuentaUid!==cu.id){ b.update(S.db.collection('clientes').doc(cid), {cuentaUid:cu.id}); n++; } }
        else { const ref=S.db.collection('clientes').doc(); cid=ref.id;
          b.set(ref, {nombre:`${cu.nombre||''} ${cu.apellido||''}`.trim().slice(0,50)||'Cliente del catálogo', contacto:cu.telTxt||cu.tel||'', creado:now, creadoPor:S.me, origen:'catalogo', cuentaUid:cu.id}); n++; }
        b.update(S.db.collection('cuentas').doc(cu.id), {clienteId:cid, vinculado:now, puntos:ptsCuenta(cid), bienvenida:BIENVENIDA, insignias:insigniasDe(cid), consumo:consumoDe(cid)}); n++;
      } else { const pt=ptsCuenta(cid), ins=insigniasDe(cid), con=consumoDe(cid); if(cu.puntos!==pt || cu.bienvenida!==BIENVENIDA || estable(cu.insignias||[])!==estable(ins) || estable(cu.consumo||[])!==estable(con)){ b.update(S.db.collection('cuentas').doc(cu.id), {puntos:pt, bienvenida:BIENVENIDA, insignias:ins, consumo:con}); n++; } }
      // reserva el celular de las cuentas viejas (las nuevas ya lo reservan solas) para que no se repita
      if(S.telefonos && /^549\d{10}$/.test(cu.tel||'') && !S.telefonos[cu.tel]){ b.set(S.db.collection('telefonos').doc(cu.tel), {uid:cu.id}); S.telefonos[cu.tel]={uid:cu.id}; n++; }
      if(n>400) break;
    }
    if(n) await b.commit();
  }catch(err){ console.error('sync cuentas', err); }
  syncing=false;
  if(syncOtra){ syncOtra=false; syncCuentasPronto(); }
}
// en la planilla los sabores de EBCREATE terminan en "(EBCREATE)"; al catálogo se le manda "(BC Pro)", que es lo que usa para separar las marcas
const nombreConModelo = (sabor, modelo) => { const base=sinMarca(sabor); return esModeloFB(modelo) ? `${base} (Flavor Beast)` : esModeloBC(modelo) ? `${base} (EBCREATE)` : base; };
const saborCatalogo = p => modKey(p)==='fb' ? `${sinMarca(p.sabor)} (Flavor Beast)` : (BC_SUF.test(p.sabor)||esModeloBC(p.modelo)) ? `${String(p.sabor).replace(BC_SUF,'').trim()} (BC Pro)` : p.sabor;
let migroEB=false;
function migrarEBCREATE(){
  if(migroEB || S.users[S.me]?.rol!=='admin' || !S.ready.productos) return;
  const viejos=Object.values(S.prods).filter(p=>/\(\s*bc ?pro\s*\)\s*$/i.test(p.sabor||'')); migroEB=true; if(!viejos.length) return;
  const b=S.db.batch(); viejos.forEach(p=>b.update(S.db.doc('productos/'+p.id),{sabor:nombreConModelo(p.sabor,'EBCREATE BC PRO')})); b.commit().catch(err=>{ console.error(err); migroEB=false; });
}
// Pedidos vendidos antes de cargar ventas en la planilla (Matias: 814 pedidos totales al 15/12/2026, con 61 cargados)
const PEDIDOS_PREVIOS = 814 - 61;
let catTimer=null;
function syncCatalogo(){
  if(S.users[S.me]?.rol!=='admin' || !S.catReady || S.catErr || !Object.values(S.ready).every(Boolean)) return;
  if(!S.catalogo || !S.catalogo.telefono) return;            // todavía no se configuró
  const {items, itemsFB}=itemsPorMarca();
  const vs=Object.values(S.ventas);
  const pedidos=new Set(vs.map(v=>v.pedidoId||v.id)).size, vapesEntregados=vs.reduce((a,v)=>a+(Number(v.cantidad)||0),0);
  const pedidosEntregados=PEDIDOS_PREVIOS+pedidos;   // pedidos de antes de la planilla + los cargados (al 15/12/2026 daba 814)
  if(estable(items)===estable(S.catalogo.items||[]) && estable(itemsFB)===estable(S.catalogo.itemsFB||[]) && S.catalogo.pedidos===pedidos && S.catalogo.vapesEntregados===vapesEntregados && S.catalogo.pedidosEntregados===pedidosEntregados) return;
  clearTimeout(catTimer); catTimer=setTimeout(()=>{ S.db.doc('catalogo/actual').set({items, itemsFB, pedidos, vapesEntregados, pedidosEntregados, actualizado:Date.now()},{merge:true}).catch(err=>{ console.error(err); S.catErr=err.code||'error'; scheduleRender(); }); },1200);
}
function viewPuntos(){
  const ultimaDe=cid=>Object.values(S.ventas).filter(v=>v.clienteId===cid&&v.fecha).map(v=>v.fecha).sort().pop()||'';
  const filas=Object.values(S.clients).map(c=>{ const p=puntosDe(c.id); return {c, ...p, cuenta:!!c.cuentaUid, ult:ultimaDe(c.id)}; })
    .filter(r=>r.ganados>0||r.usados>0||r.cuenta)
    .sort((a,b)=>b.saldo-a.saldo || b.ganados-a.ganados || a.c.nombre.localeCompare(b.c.nombre));
  const tot=filas.reduce((a,r)=>({saldo:a.saldo+r.saldo, ganados:a.ganados+r.ganados, usados:a.usados+r.usados}),{saldo:0,ganados:0,usados:0});
  const pueden=filas.filter(r=>r.saldo>=CANJE_BC).length, cuentas=filas.filter(r=>r.cuenta).length;
  const prox=r=> r.saldo>=CANJE_IK ? '<span class="pill ok">Puede canjear Ice King</span>'
    : r.saldo>=CANJE_FB ? `<span class="pill ok">Puede canjear Flavor Beast</span> <span class="sub">le faltan ${puntosTxt(CANJE_IK-r.saldo)} para Ice King</span>`
    : r.saldo>=CANJE_BC ? `<span class="pill ok">Puede canjear EBCREATE</span> <span class="sub">le faltan ${puntosTxt(CANJE_FB-r.saldo)} para Flavor Beast</span>`
    : `<span class="sub">le faltan ${puntosTxt(CANJE_BC-r.saldo)} para EBCREATE</span>`;
  const barra=r=>`<div style="background:var(--surface-2);border-radius:4px;height:8px;overflow:hidden;min-width:90px"><i style="display:block;height:100%;width:${Math.min(100,r.saldo/CANJE_IK*100).toFixed(1)}%;background:${r.saldo>=CANJE_BC?'var(--ok)':'var(--accent)'}"></i></div>`;
  return `<section class="panel"><div class="panel-head"><div><h2>Puntos de clientes</h2><span class="sub">Ranking por puntos disponibles. 1 punto cada $${PUNTOS_CADA} pagados desde el ${fmtDate(PUNTOS_DESDE)}; quien crea cuenta en el catálogo arranca con ${puntosTxt(BIENVENIDA)} de regalo; los canjes (ventas con "Canje con puntos") se descuentan solos. Canje: ${puntosTxt(CANJE_BC)} EBCREATE · ${puntosTxt(CANJE_FB)} Flavor Beast · ${puntosTxt(CANJE_IK)} Ice King.</span></div></div>
    <section class="kpis">
      <div class="kpi"><span class="l">Puntos en circulación</span><span class="v num">${puntosTxt(tot.saldo)}</span><span class="h">sin canjear</span></div>
      <div class="kpi"><span class="l">Pueden canjear ya</span><span class="v num">${pueden}</span><span class="h">cliente${pueden===1?'':'s'} con ${puntosTxt(CANJE_BC)} o más</span></div>
      <div class="kpi"><span class="l">Puntos canjeados</span><span class="v num">${puntosTxt(tot.usados)}</span><span class="h">de ${puntosTxt(tot.ganados)} ganados</span></div>
      <div class="kpi"><span class="l">Con cuenta en el catálogo</span><span class="v num">${cuentas}</span><span class="h">ven sus puntos online</span></div>
    </section>
    ${ruletaHtml()}
    ${filas.length?`<div class="tbl-wrap"><table><thead><tr><th class="r">#</th><th>Cliente</th><th class="r">Puntos</th><th></th><th class="r">Ganados</th><th class="r">Canjeados</th><th>Próximo canje</th><th>Última compra</th></tr></thead><tbody>
      ${filas.map((r,i)=>`<tr><td class="r num">${i+1}</td><td><b>${esc(r.c.nombre)}</b>${r.cuenta?' <span class="pill ok">Cuenta</span>':''}</td><td class="r num"><b>${puntosTxt(r.saldo)}</b></td><td>${barra(r)}</td><td class="r num">${puntosTxt(r.ganados)}</td><td class="r num">${r.usados?'−'+puntosTxt(r.usados):'—'}</td><td>${prox(r)}</td><td class="sub">${r.ult?fmtDate(r.ult):'—'}</td></tr>`).join('')}
    </tbody></table></div>`:`<p class="empty">Todavía ningún cliente sumó puntos. Se suman solos con las ventas que cargás desde el ${fmtDate(PUNTOS_DESDE)}.</p>`}
  </section>`;
}

function viewCatalogo(){
  const c=S.catalogo||{}; const url=catalogoURL(); const items=catalogoItems().filter(i=>!i.agotado);
  if(S.catErr) return `<section class="panel"><h2>Catálogo online</h2><p class="note">El catálogo todavía no está habilitado en la base de datos (falta actualizar las reglas de Firebase). Avisale a Claude para que lo termine de configurar.</p></section>`;
  return `<section class="panel"><div class="panel-head"><div><h2>Catálogo online</h2><span class="sub">Página para tus clientes con los sabores en stock. Se actualiza sola con cada venta y reposición.</span></div>
      <span class="pill ${catalogoActivo()?'ok':'mid'}">${catalogoActivo()?'Publicado':c.telefono?'Pausado':'Sin configurar'}</span></div>
    <div class="split"><input id="cat-url" readonly value="${esc(url)}" style="flex:1;min-width:220px"><button class="btn ghost" data-cat-copy>Copiar link</button><a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener" style="text-decoration:none">Ver catálogo</a></div>
    <p class="sub">El link no aparece en Google y pide confirmar que es mayor de 18. Mandalo por WhatsApp o en tu lista de difusión; el mensaje de WhatsApp de la planilla ya lo incluye cuando el catálogo está publicado.</p>
  </section>
  <section class="panel"><h2>Configuración</h2>
    <form class="form" id="f-cat" autocomplete="off">
      <label>WhatsApp donde te llegan los pedidos<input id="cat-tel" required maxlength="30" placeholder="11 2345-6789" value="${esc(c.telefonoTxt||'')}"></label>
      <label>Título<input id="cat-tit" maxlength="60" value="${esc(c.titulo||MSG_HEADER)}"></label>
      <label style="grid-column:1/-1">Oferta Ice King (se muestra bien grande; formato "2 x $55.000")<input id="cat-promo" maxlength="160" placeholder="2 x $55.000" value="${esc(c.promo||'')}"></label>
      <label style="grid-column:1/-1">Oferta EBCREATE BC Pro (formato "2 x $50.000")<input id="cat-promo-bc" maxlength="160" placeholder="2 x $50.000" value="${esc(c.promoBC??'2 x $49.500')}"></label>
      <label style="grid-column:1/-1">Oferta Flavor Beast (formato "2 x $55.000"; vacío = sin oferta)<input id="cat-promo-fb" maxlength="160" placeholder="2 x $55.000" value="${esc(c.promoFB||'')}"></label>
      <label>Alias de Mercado Pago (va en el mensaje del pedido)<input id="cat-alias" maxlength="40" placeholder="tu.alias.mp" value="${esc(c.alias||'')}"></label>
      <label>Link de pago de Mercado Pago (botón "Pagar con Mercado Pago" en el catálogo)<input id="cat-mplink" maxlength="200" placeholder="https://link.mercadopago.com.ar/..." value="${esc(c.mpLink||'')}"></label>
      <label style="grid-column:1/-1">Entrega (se muestra en "Cómo comprar"; por ejemplo "Entregamos en CABA, coordinamos por WhatsApp")<input id="cat-entrega" maxlength="160" placeholder="Entregamos en CABA, coordinamos por WhatsApp" value="${esc(c.entrega||'')}"></label>
      <label style="flex-direction:row;display:flex;align-items:center;gap:8px;color:var(--fg)"><input type="checkbox" id="cat-act" style="width:auto" ${c.activo!==false?'checked':''}> Catálogo visible</label>
      <button class="btn" type="submit">Guardar y publicar</button>
    </form>
  </section>
  <section class="panel"><div class="panel-head"><h2>Lo que ven tus clientes</h2><span class="sub">${items.length} sabores con stock${c.actualizado?` · actualizado ${new Date(c.actualizado).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}`:''}</span></div>
    ${items.length?`<div class="split">${items.map(i=>`<span class="pill ${i.pocas?'warn':'mid'}">${esc(i.sabor)} ${i.emoji}${i.ice?'❄️':''} · ${i.precio?money(i.precio):'sin precio'}</span>`).join('')}</div>
    ${items.some(i=>!i.precio)?'<p class="note">Hay sabores sin precio: en el catálogo aparecen como "Consultar". Cargá el precio en Stock.</p>':''}`:'<p class="empty">No hay sabores con stock.</p>'}
    <p class="sub">El cliente ve "Últimas unidades" cuando quedan 2 o menos, y no puede pedir más de lo que hay.</p>
  </section>`;
}

// ---------- Sorteo del catálogo ----------
// Cada participante deja nombre y WhatsApp en el catálogo y recibe su link (?ref=id).
// Queda participando cuando al menos N personas (por defecto 2) se anotan al sorteo entrando por su link.
// Cada persona anotada por su link es una chance. "Entraron" = celulares distintos que abrieron el link.
const sorteoMin = () => { const n=parseInt(S.sorteoCfg?.minimo,10); return n>=1&&n<=20?n:2; };
function sorteoRows(){
  const min=sorteoMin(); const all=Object.values(S.sorteo);
  // registros repetidos con el mismo WhatsApp: vale solo el primero
  const primero={}; [...all].sort((a,b)=>(a.creado||0)-(b.creado||0)).forEach(p=>{ const t=waNumber(p.tel)||p.tel; if(!primero[t]) primero[t]=p.id; });
  const esDup=p=>primero[waNumber(p.tel)||p.tel]!==p.id;
  return all.map(p=>{ const vis=S.sorteoVis[p.id]||{}; const entraron=Object.keys(vis).filter(dev=>dev!==p.dev).length;
    // un mismo número cuenta una sola vez, y no vale anotarse uno mismo con su propio número
    const miTel=waNumber(p.tel)||p.tel, vistos=new Set();
    const anotados=all.filter(q=>{ if(esDup(q) || q.ref!==p.id || q.id===p.id || q.dev===p.dev) return false; const t=waNumber(q.tel)||q.tel;
      if(t===miTel || vistos.has(t)) return false; vistos.add(t); return true; });
    const trajo=anotados.length;
    const de=p.ref&&S.sorteo[p.ref]?S.sorteo[p.ref].nombre:''; const dup=esDup(p); return {p, trajo, entraron, anotados, ok:!dup&&trajo>=min, dup, de}; })
    .sort((a,b)=>b.trajo-a.trajo||b.entraron-a.entraron||(b.p.creado||0)-(a.p.creado||0));
}
const fechaTs = t => t ? new Date(t).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '—';
// Cada participante nuevo se carga solo en Clientes (si el teléfono ya existe, se vincula a ese cliente)
const sorteoSyncing=new Set();
const normNombre = t => String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function syncSorteoClientes(){
  if(S.users[S.me]?.rol!=='admin' || !S.sorteoReady || S.sorteoErr || !S.ready.clientes) return;
  for(const p of Object.values(S.sorteo)){
    // si el cliente vinculado se borró, se vuelve a vincular o crear
    if((p.clienteId && S.clients[p.clienteId]) || sorteoSyncing.has(p.id)) continue;
    sorteoSyncing.add(p.id);
    const num=waNumber(p.tel);
    // 1) mismo WhatsApp → es el mismo cliente
    let ex=Object.values(S.clients).find(c=>(num && waNumber(c.contacto)===num));
    // 2) si no, un único cliente con el mismo nombre y sin teléfono cargado → es él: se le agrega el número
    let completar=false;
    if(!ex){ const k=normNombre(p.nombre); const mismos=Object.values(S.clients).filter(c=>normNombre(c.nombre)===k && !waNumber(c.contacto));
      if(k && mismos.length===1){ ex=mismos[0]; completar=true; } }
    const go = ex ? (completar ? S.db.doc('clientes/'+ex.id).update({contacto:String(p.tel||'').slice(0,60), editado:Date.now(), editadoPor:S.me}).then(()=>ex.id) : Promise.resolve(ex.id))
      : S.db.collection('clientes').add({nombre:String(p.nombre||'Sin nombre').slice(0,50), contacto:String(p.tel||'').slice(0,60), creado:Date.now(), creadoPor:S.me, origen:'Sorteo'}).then(r=>r.id);
    go.then(cid=>S.db.doc('sorteo/'+p.id).update({clienteId:cid})).catch(err=>{ console.error('sorteo→clientes',err); sorteoSyncing.delete(p.id); });
  }
}
const sorteoLink = () => catalogoURL()+'?sorteo';
function sorteoInvitacion(){ const c=S.sorteoCfg||{}; const min=sorteoMin();
  const f=c.fecha?` El ${fmtDate(c.fecha)} sorteo`:' Sorteo'; 
  return `🎁${f} ${c.premio||'un Elf Bar Ice King'}. Anotate gratis acá (nombre, apellido y WhatsApp) y reenviá tu link a ${min} persona${min===1?'':'s'} para participar 👇\n${sorteoLink()}`; }
function sorteoRecordatorio(){ const c=S.sorteoCfg||{}; const min=sorteoMin(); const n=min===1?'1 amigo':`${min} amigos`;
  let dia='', fecha='';
  if(c.fecha){ const [y,m,d]=c.fecha.split('-').map(Number); dia=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'][new Date(y,m-1,d).getDay()]; fecha=`${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}`; }
  const premio=c.premio||'un Elf Bar Ice King';
  return `🎁 *¡Últimos días para el sorteo!* 🎁\n\n${dia?`Este *${dia} ${fecha}* sorteo`:'Sorteo'} *${premio}* 🧊👑\n\nPara participar:\n1️⃣ Anotate gratis acá (nombre, apellido y WhatsApp) 👇\n${sorteoLink()}\n2️⃣ Reenviá tu link a *${n}*\n\n⚠️ *Importante:* no alcanza con mandarles el link. *${min===1?'Tu amigo TIENE':'Tus '+n+' TIENEN'} que anotarse* desde tu link. Si no se ${min===1?'anota':'anotan'}, *no entrás al sorteo* ❌\n\nCada amigo que se anota es *una chance más* 🍀\n¿Ya te anotaste? Fijate que tus amigos completen el formulario${dia?' antes del '+dia:''} 😉`; }
const mensajeBulk = () => S.bulkMsg==='sorteo' ? sorteoRecordatorio() : mensajeStock();
function viewSorteo(){
  if(S.sorteoErr) return `<section class="panel"><h2>Sorteo</h2><p class="note">El sorteo todavía no está habilitado en la base de datos (faltan las reglas de Firebase). Avisale a Claude para que lo termine de configurar.</p></section>`;
  const c=S.sorteoCfg||{}; const rows=sorteoRows(); const ok=rows.filter(r=>r.ok); const chances=ok.reduce((a,r)=>a+r.trajo,0);
  const min=sorteoMin(); const nuevos=rows.reduce((a,r)=>a+r.entraron,0); const g=S.ganador||c.ganador||null;
  const waLink=(tel,txt)=>{ const n=waNumber(tel); return n?`<a class="wa" href="https://api.whatsapp.com/send?phone=${n}${txt?`&text=${encodeURIComponent(txt)}`:''}" target="_blank" rel="noopener">${WA_ICON}WhatsApp</a>`:''; };
  return `<section class="panel"><div class="panel-head"><div><h2>Sorteo</h2><span class="sub">Tus clientes se anotan en el catálogo y reenvían su link a ${min} persona${min===1?'':'s'}. Participan cuando ${min===1?'esa persona se anota':'esas '+min+' se anotan'} desde su link. Cada persona anotada es una chance más.</span></div>
      <span class="pill ${c.activo?'ok':'mid'}">${c.activo?'Activo en el catálogo':'Pausado'}</span></div>
    <form class="form" id="f-sorteo" autocomplete="off">
      <label>Premio<input id="so-premio" maxlength="60" placeholder="un Elf Bar Ice King" value="${esc(c.premio||'')}"></label>
      <label>Fecha del sorteo<input id="so-fecha" type="date" value="${esc(c.fecha||'')}"></label>
      <label>Amigos anotados para participar<input id="so-min" type="number" min="1" max="20" inputmode="numeric" value="${min}"></label>
      <label style="flex-direction:row;display:flex;align-items:center;gap:8px;color:var(--fg)"><input type="checkbox" id="so-act" style="width:auto" ${c.activo?'checked':''}> Mostrar el sorteo en el catálogo</label>
      <button class="btn" type="submit">Guardar</button>
    </form>
    <p class="sub">Los que se anotan se cargan solos en Clientes, con su WhatsApp.</p>
  </section>
  <section class="panel"><div class="panel-head"><div><h2>Tu link de invitación</h2><span class="sub">Abre el catálogo con el formulario del sorteo ya abierto. Pasalo por WhatsApp, en tu estado o en grupos.</span></div></div>
    <div class="split"><input id="so-link" readonly value="${esc(sorteoLink())}" style="flex:1;min-width:220px"><button class="btn ghost" data-so-copy>Copiar link</button>
      <a class="wa" style="padding:10px 16px;font-size:14px" href="https://api.whatsapp.com/send?text=${encodeURIComponent(sorteoInvitacion())}" target="_blank" rel="noopener">${WA_ICON}Compartir</a></div>
    ${c.activo?'':'<p class="note">El sorteo está pausado: con el link se abre el catálogo pero no el formulario. Activalo arriba para que funcione.</p>'}
  </section>
  <section class="panel"><div class="panel-head"><div><h2>Recordatorio a todos tus clientes</h2><span class="sub">Avisa que son los últimos días y que los amigos tienen que anotarse sí o sí.</span></div>
    <div class="split"><button class="btn" data-so-remind ${conTel().length?'':'disabled'}>${WA_ICON.replace('<svg','<svg style="width:14px;height:14px;fill:currentColor;vertical-align:-2px"')} Enviar a todos (${conTel().length})</button><button class="btn ghost" data-so-remind-copy>Copiar mensaje</button></div></div>
    <pre style="white-space:pre-wrap;margin:0;font:inherit;font-size:14px;background:var(--surface-2);padding:12px;border-radius:10px">${esc(sorteoRecordatorio())}</pre>
  </section>
  <div class="kpis">
    <div class="kpi"><span class="l">Se anotaron</span><span class="v num">${rows.filter(r=>!r.dup).length}</span><span class="h">ya están en Clientes</span></div>
    <div class="kpi"><span class="l">Participando</span><span class="v num">${ok.length}</span><span class="h">${min} o más amigos anotados</span></div>
    <div class="kpi"><span class="l">Visitas por links</span><span class="v num">${nuevos}</span><span class="h">celulares distintos que entraron</span></div>
  </div>
  ${g?`<section class="panel"><div class="panel-head"><h2>Ganador</h2><span class="sub">${esc(fechaTs(g.fecha))}</span></div>
    <p style="margin:0;font-size:20px"><b>${esc(g.nombre)}</b> <span class="sub">${esc(g.tel||'')}</span></p>
    <div class="split">${waLink(g.tel,`¡Hola ${g.nombre}! 🎉 Ganaste el sorteo de ${c.premio||'un Ice King'}. Escribime y coordinamos la entrega.`)}<button class="btn ghost sm" data-so-reset>Borrar ganador</button></div></section>`:''}
  ${viewRaspa()}
  <section class="panel"><div class="panel-head"><h2>Participantes</h2>
      <a class="btn" href="sorteo.html" target="_blank" rel="noopener" style="text-decoration:none">Ir a la sala del sorteo</a></div>
    ${ok.length?`<p class="sub">Entran al sorteo los ${ok.length} que tienen ${min} o más amigos anotados, con ${chances} chance${chances===1?'':'s'} en total. Cada amigo anotado es una chance.</p>`:`<p class="sub">Para entrar al sorteo, cada uno necesita ${min} amigos anotados por su link.</p>`}
    ${rows.length?`<div class="tbl-wrap"><table><thead><tr><th>Nombre</th><th>WhatsApp</th><th>Se anotó</th><th class="r">Entraron</th><th class="r">Anotados</th><th>Estado</th><th>Llegó por</th><th></th></tr></thead><tbody>
      ${rows.map(r=>`<tr><td><b>${esc(r.p.nombre)}</b>${r.p.clienteId&&S.clients[r.p.clienteId]&&(S.clients[r.p.clienteId].origen!=='Sorteo')?' <span class="pill mid" title="Ya era cliente: no se duplicó">Cliente</span>':''}</td><td><span class="contact-cell">${esc(r.p.tel)}${waLink(r.p.tel)}</span></td><td class="num">${fechaTs(r.p.creado)}</td><td class="r num">${r.entraron}</td><td class="r num" title="${esc(r.anotados.map(q=>q.nombre).join(', '))}">${r.trajo}</td>
        <td>${r.dup?'<span class="pill bad" title="Ese WhatsApp ya estaba anotado: este registro no participa">Repetido</span>':`<span class="pill ${r.ok?'ok':'warn'}">${r.ok?`Participa · ${r.trajo} chance${r.trajo===1?'':'s'}`:`Le falta${min-r.trajo===1?'':'n'} ${min-r.trajo} anotado${min-r.trajo===1?'':'s'}`}</span>`}</td><td class="sub">${esc(r.de||'—')}</td>
        <td class="r">${S.confirm==='so-del/'+r.p.id?`<span class="split" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn danger sm" data-so-del-yes="${r.p.id}">Borrar</button><button class="btn ghost sm" data-so-del-no>No</button></span>`:`<button class="btn ghost sm" data-so-del="${r.p.id}" title="Saca a esta persona del sorteo (sigue en Clientes)">Quitar</button>`}</td></tr>`).join('')}
    </tbody></table></div>`:`<p class="empty">Todavía no se anotó nadie. Activá el sorteo y mandá el catálogo: el botón aparece arriba de los sabores.</p>`}
  </section>`;
}

// ---------- Raspa y gana (consuelo para los que no ganaron el sorteo) ----------
// Cada persona recibe un link propio (raspa.html?c=TOKEN). La tarjeta se raspa una sola vez.
// Los premios se reparten al crear las tarjetas: N con 10% OFF (código único) y el resto "gracias por participar".
const RASPA_BASE = 'https://vapdmraspagana.web.app/?c=';
const raspaLink = r => RASPA_BASE + r.id;
const rndStr = (n, abc) => { const a=crypto.getRandomValues(new Uint32Array(n)); return [...a].map(x=>abc[x%abc.length]).join(''); };
const fechaCorta = iso => { if(!iso) return ''; const [y,m,d]=iso.split('-'); return `${d}/${m}`; };
// Los que no ganaron: sin repetidos y sin el ganador
function raspaCandidatos(soloParticipantes){
  const c=S.sorteoCfg||{}; const g=S.ganador||c.ganador||null; const gt=g?(waNumber(g.tel)||g.tel):null;
  return sorteoRows().filter(r=>!r.dup && (!soloParticipantes || r.ok) && (waNumber(r.p.tel)||r.p.tel)!==gt && (!g || r.p.id!==g.id));
}
function raspaMensaje(r){
  return `¡Hola ${String(r.nombre||'').split(' ')[0]}! 🧊 Gracias por participar del sorteo del Ice King.\n\nEsta vez el sorteo no salió para vos, pero por haber participado te ganaste un *Raspa y Gana* 🎟️ con premios sorpresa.\n\nRaspalo acá 👇\n${raspaLink(r)}\n\nEs personal y se puede raspar *una sola vez*. ¡Suerte! 🍀`;
}
const raspaList = () => Object.values(S.raspa||{}).sort((a,b)=>(a.orden||0)-(b.orden||0));
function viewRaspa(){
  const c=S.raspaCfg||{}; const list=raspaList();
  const waLnk=(tel,txt,label)=>{ const n=waNumber(tel); return n?`<a class="wa" href="https://api.whatsapp.com/send?phone=${n}${txt?`&text=${encodeURIComponent(txt)}`:''}" target="_blank" rel="noopener">${WA_ICON}${label||'WhatsApp'}</a>`:''; };
  if(S.raspaErr) return `<section class="panel"><h2>Raspa y gana</h2><p class="note">El raspa y gana todavía no está habilitado en la base de datos (faltan las reglas de Firebase). Avisale a Claude para que lo termine de configurar.</p></section>`;
  if(!list.length){
    const part=raspaCandidatos(true).length, todos=raspaCandidatos(false).length;
    return `<section class="panel"><div class="panel-head"><div><h2>Raspa y gana</h2><span class="sub">Premio consuelo para los que no ganaron: cada uno recibe por WhatsApp su propia tarjeta para raspar, una sola vez. Algunas traen 10% OFF con un código único y el resto dice gracias por participar.</span></div></div>
      <form class="form" id="f-raspa" autocomplete="off">
        <label>Tarjetas con 10% OFF<input id="ra-n" type="number" min="0" max="50" inputmode="numeric" value="4"></label>
        <label>Descuento válido hasta<input id="ra-vence" type="date" value="2026-11-07"></label>
        <label>¿A quiénes?<select id="ra-quienes"><option value="todos">Todos los anotados menos el ganador (${todos})</option><option value="part">Solo los que entraron al sorteo, menos el ganador (${part})</option></select></label>
        <button class="btn" type="submit">Crear tarjetas</button>
      </form>
      <p class="sub">Los premios se reparten al azar al crear las tarjetas. Ninguna trae el vape.</p>
      <div class="split"><span class="sub">Probar cómo se ven:</span><a class="btn ghost sm" href="https://vapdmraspagana.web.app/?demo=10off" target="_blank" rel="noopener" style="text-decoration:none">Tarjeta con 10% OFF</a><a class="btn ghost sm" href="https://vapdmraspagana.web.app/?demo=gracias" target="_blank" rel="noopener" style="text-decoration:none">Tarjeta sin premio</a></div></section>`;
  }
  const rasp=list.filter(r=>r.raspado), premios=list.filter(r=>r.premio==='10off'), fin=rasp.length===list.length;
  const rb=S.rbulk; const pend=list.filter(r=>waNumber(r.tel));
  let bulk='';
  if(rb){ const done=rb.i>=rb.ids.length; const r=done?null:S.raspa[rb.ids[rb.i]];
    bulk=`<div class="bar"><i style="width:${(Math.min(rb.i,rb.ids.length)/rb.ids.length*100).toFixed(1)}%"></i></div>
      ${done?`<p class="note">Listo, abriste los ${rb.ids.length} chats.</p><div class="split"><button class="btn" data-rb-end>Terminar</button></div>`
      :`<p class="sub">Tocá el botón, mandá el mensaje en WhatsApp y volvé acá para el siguiente.</p>
      <div class="split"><a class="wa" style="padding:10px 16px;font-size:15px" href="https://api.whatsapp.com/send?phone=${waNumber(r.tel)}&text=${encodeURIComponent(raspaMensaje(r))}" target="_blank" rel="noopener" data-rb-next>${WA_ICON}Abrir chat de ${esc(r.nombre)} (${rb.i+1}/${rb.ids.length})</a>
      <button class="btn ghost sm" data-rb-skip>Saltear</button><button class="btn ghost sm" data-rb-end>Cancelar</button></div>`}`;
  }
  return `<section class="panel"><div class="panel-head"><div><h2>Raspa y gana</h2><span class="sub">${premios.length} con 10% OFF válido hasta el ${fechaCorta(c.vence)} · el resto, gracias por participar. Cada link se raspa una sola vez.</span></div>
      <span class="pill ${fin?'bad':'ok'}">${fin?'Juego terminado':'En juego'}</span></div>
    <div class="kpis">
      <div class="kpi"><span class="l">Tarjetas</span><span class="v num">${list.length}</span><span class="h">una por persona</span></div>
      <div class="kpi"><span class="l">Ya rasparon</span><span class="v num">${rasp.length}</span><span class="h">${fin?'no quedan tarjetas':`faltan ${list.length-rasp.length}`}</span></div>
      <div class="kpi"><span class="l">Descuentos usados</span><span class="v num">${premios.filter(r=>r.canjeado).length} de ${premios.length}</span><span class="h">códigos canjeados</span></div>
    </div>
    ${fin?'<p class="note">Todos rasparon su tarjeta: el juego terminó.</p>':''}
    ${rb?bulk:`<div class="split"><button class="btn" data-rb-go ${pend.length?'':'disabled'}>${WA_ICON.replace('<svg','<svg style="width:14px;height:14px;fill:currentColor;vertical-align:-2px"')} Enviar a todos (${pend.length})</button></div>`}
    <pre style="white-space:pre-wrap;margin:0;font:inherit;font-size:14px;background:var(--surface-2);padding:12px;border-radius:10px">${esc(raspaMensaje(list[0]))}</pre>
    <form class="split" id="f-canje" autocomplete="off"><input id="ra-cod" maxlength="12" placeholder="Código, ej. IK-7KQ3P" style="flex:1;min-width:180px;text-transform:uppercase"><button class="btn ghost" type="submit">Canjear código</button></form>
    <div class="tbl-wrap"><table><thead><tr><th>Nombre</th><th>WhatsApp</th><th>Tarjeta</th><th>Premio</th><th></th></tr></thead><tbody>
      ${list.map(r=>`<tr><td><b>${esc(r.nombre)}</b></td><td><span class="contact-cell">${esc(r.tel||'')}${waLnk(r.tel,raspaMensaje(r),'Mandar')}</span></td>
        <td>${r.raspado?`<span class="pill ok">Raspó · ${fechaTs(r.raspadoEn)}</span>`:'<span class="pill mid">Sin raspar</span>'}</td>
        <td>${r.premio==='10off'?`<b>10% OFF</b> <span class="num">${esc(r.codigo)}</span>`:'<span class="sub">Gracias por participar</span>'}</td>
        <td class="r">${r.premio==='10off'?(r.canjeado?`<span class="pill ok">Canjeado ${fechaTs(r.canjeadoEn)}</span>`:`<button class="btn ghost sm" data-ra-canje="${r.id}" ${r.raspado?'':'disabled title="Todavía no raspó"'}>Marcar canjeado</button>`):''}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="split">${S.confirm==='ra-reset'?`<span class="sub">¿Borrar todas las tarjetas? Los links que mandaste dejan de andar.</span><button class="btn danger sm" data-ra-reset-yes>Borrar</button><button class="btn ghost sm" data-ra-reset-no>No</button>`:`<button class="btn ghost sm" data-ra-reset>Borrar tarjetas</button>`}</div>
  </section>`;
}
async function crearRaspa(n, vence, soloPart){
  const cands=raspaCandidatos(soloPart); if(!cands.length) return toast('No hay a quién mandarle');
  // mezcla al azar (Fisher-Yates con crypto)
  const arr=[...cands]; for(let i=arr.length-1;i>0;i--){ const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1); [arr[i],arr[j]]=[arr[j],arr[i]]; }
  const usados=new Set(); const codigo=()=>{ let k; do{ k='IK-'+rndStr(5,'ABCDEFGHJKMNPQRSTUVWXYZ23456789'); }while(usados.has(k)); usados.add(k); return k; };
  const premiados=new Set(arr.slice(0,Math.min(n,arr.length)).map(r=>r.p.id));
  const orden=[...cands].sort((a,b)=>String(a.p.nombre).localeCompare(String(b.p.nombre)));
  const bt=S.db.batch(); const now=Date.now();
  orden.forEach((r,i)=>{ const id=rndStr(20,'abcdefghijklmnopqrstuvwxyz0123456789'); const gana=premiados.has(r.p.id);
    bt.set(S.db.doc('raspa/'+id), {nombre:String(r.p.nombre||'').slice(0,40), tel:String(r.p.tel||''), sorteoId:r.p.id, premio:gana?'10off':'gracias', ...(gana?{codigo:codigo()}:{}), vence, raspado:false, orden:i, creado:now}); });
  bt.set(S.db.doc('catalogo/raspa'), {vence, premios:premiados.size, total:orden.length, creado:now});
  await save(()=>bt.commit(), `Listo: ${orden.length} tarjetas, ${premiados.size} con 10% OFF`);
}

// Normaliza un teléfono argentino al formato de WhatsApp: 549 + área (sin 0) + número (sin 15)
function waNumber(raw){
  let d=String(raw||'').replace(/\D/g,'');
  if(d.length<8) return null;
  if(d.startsWith('00')) d=d.slice(2);
  if(d.startsWith('54')){ d=d.slice(2); if(d.startsWith('9')) d=d.slice(1); }
  if(d.startsWith('0')) d=d.slice(1);
  if(d.length===8) d='11'+d;                                  // sin código de área → CABA/GBA
  else if(d.length===10 && d.startsWith('15')) d='11'+d.slice(2); // 15 xxxx-xxxx
  else if(d.length===12){                                     // área + 15 + número
    for(const a of [2,3,4]) if(d.slice(a,a+2)==='15'){ d=d.slice(0,a)+d.slice(a+2); break; }
  }
  if(d.length!==10) return null;
  return '549'+d;
}
const WA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.2-.2-.5-.3Z"/></svg>';
const conTel = () => Object.values(S.clients).filter(c=>waNumber(c.contacto)).sort((a,b)=>a.nombre.localeCompare(b.nombre));
const freqTxt = o => o.freq==null ? '—' : `<span title="Promedio general de todos los clientes${o.freqPropia!=null?` · este cliente suele comprar cada ${Math.round(o.freqPropia)} d`:''}">${Math.round(o.freq)} d${o.tol?` <span class="sub">±${o.tol}</span>`:''}</span>`;
const faltanTxt = o => o.faltan==null ? '' : o.faltan>0 ? `en ${o.faltan} d` : o.faltan===0 ? 'hoy' : `hace ${-o.faltan} d`;
const paraContactarIds = () => Object.values(clientStats()).filter(o=>(o.estado[0]==='Contactar'||o.estado[0]==='Inactivo') && waNumber(o.c.contacto)).map(o=>o.c.id);
function waHref(c){ return `https://api.whatsapp.com/send?phone=${waNumber(c.contacto)}&text=${encodeURIComponent(mensajeBulk())}`; }
function startBulk(ids,msg){ if(msg) S.bulkMsg=msg; const q=ids.filter(id=>S.clients[id] && waNumber(S.clients[id].contacto)); if(!q.length) return toast('No hay clientes con teléfono para enviar'); S.bulk={ids:q, i:0}; S.tab='clientes'; ssSet('cv_tab','clientes'); render(); document.getElementById('bulk')?.scrollIntoView({block:'start'}); }
function viewBulk(){
  const list=conTel();
  if(S.bulk){
    const {ids,i}=S.bulk; const done=i>=ids.length; const c=done?null:S.clients[ids[i]];
    return `<section class="panel" id="bulk"><div class="panel-head"><h2>Envío masivo</h2><span class="sub num">${S.bulkMsg==='sorteo'?'Recordatorio del sorteo · ':''}${Math.min(i,ids.length)} de ${ids.length} abiertos</span></div>
      <div class="bar"><i style="width:${(Math.min(i,ids.length)/ids.length*100).toFixed(1)}%"></i></div>
      ${done?`<p class="note">Listo, abriste los ${ids.length} chats.</p><div class="split"><button class="btn" data-bulk-end>Terminar</button></div>`
      :`<p class="sub">WhatsApp no deja mandar a varios de una sola vez desde una página: tocá el botón, mandá el mensaje en WhatsApp y volvé acá para el siguiente.</p>
      <div class="split"><a class="wa" style="padding:10px 16px;font-size:15px" href="${esc(waHref(c))}" target="_blank" rel="noopener" data-bulk-next>${WA_ICON}Abrir chat de ${esc(c.nombre)} (${i+1}/${ids.length})</a>
      <button class="btn ghost sm" data-bulk-skip>Saltear</button><button class="btn ghost sm" data-bulk-end>Cancelar</button></div>
      <p class="sub">Siguen: ${ids.slice(i+1).map(id=>esc(S.clients[id]?.nombre||'')).join(', ')||'—'}</p>`}
    </section>`;
  }
  const sel=S.bulkSel||new Set();
  return `<section class="panel" id="bulk"><div class="panel-head"><div><h2>Envío masivo</h2><span class="sub">Elegí qué mensaje mandar y a quiénes</span></div>
    <div class="split"><button class="btn ghost sm" data-bulk-all>Todos (${list.length})</button><button class="btn ghost sm" data-bulk-pc>Para contactar (${paraContactarIds().length})</button><button class="btn ghost sm" data-bulk-none>Ninguno</button></div></div>
    <div class="split"><span class="sub">Mensaje:</span><button class="btn ${S.bulkMsg==='sorteo'?'ghost':''} sm" data-bulk-msg="stock">Sabores en stock</button>${S.sorteoCfg?.activo?`<button class="btn ${S.bulkMsg==='sorteo'?'':'ghost'} sm" data-bulk-msg="sorteo">🎁 Recordatorio del sorteo</button>`:''}</div>
    ${list.length?`<div class="split">${list.map(c=>`<label style="display:inline-flex;flex-direction:row;align-items:center;gap:6px;color:var(--fg);font-size:14px;background:var(--surface-2);padding:5px 10px;border-radius:8px;cursor:pointer"><input type="checkbox" style="width:auto" data-bulk-c="${c.id}" ${sel.has(c.id)?'checked':''}>${esc(c.nombre)}</label>`).join('')}</div>
    <div class="split"><button class="btn" data-bulk-go ${sel.size?'':'disabled'}>Empezar envío (${sel.size})</button><button class="btn ghost" data-bulk-copy>Copiar mensaje</button></div>
    <p class="sub">"Copiar mensaje" sirve para pegarlo en una lista de difusión o en un estado de WhatsApp.</p>`
    :`<p class="empty">Ningún cliente tiene teléfono cargado todavía. Cargalo con "Editar" en la tabla de abajo.</p>`}
  </section>`;
}
// ---------- Fiado ----------
const esFiado = v => v.medio==='Fiado';
// ---------- color por sabor ----------
const FLAVORS=[[/golden/i,'#e0a419'],[/triple ?berry|mixed ?berry/i,'#b0306a'],[/black ?berry|mora\b/i,'#4b2a6b'],[/black ?mint/i,'#17614f'],[/banana|pl[aá]tano/i,'#e3b91f'],[/cherry|cereza/i,'#c2183f'],[/water ?melon|sand[ií]a/i,'#e2445c'],[/grape|uva/i,'#7b4fc9'],[/blue ?razz|blueberry|ar[aá]ndano/i,'#2f6fe4'],[/mango/i,'#f0961c'],[/peach|durazno/i,'#f08a63'],[/mint|menta|menthol/i,'#1fae8c'],[/cranberry|pineapple|anan[aá]/i,'#c23452'],[/apple|manzana/i,'#5eb233'],[/dragon/i,'#d93f9b'],[/straw|frutilla|fresa/i,'#ea3f6b'],[/melon/i,'#86bf3e'],[/lemon|lim[oó]n/i,'#e2c21b'],[/cola/i,'#8a5a3c']];
const flavorColor = name => { const f=FLAVORS.find(([re])=>re.test(String(name||''))); return f?f[1]:null; };
const flDot = name => { const c=flavorColor(name); return c?`<i class="fl" style="--fl:${c}" aria-hidden="true"></i>`:''; };
// ---------- saldo en cuenta (solo admin) ----------
const CUENTA_MEDIOS = ['Mercado Pago','Transferencia'];
const cuentaOwner = () => Object.values(S.users).find(u=>u.rol==='admin'&&(u.cuenta||u.cuentaMovs)) || S.users[S.me];
const cuentaCfg = () => { const a=Object.values(S.users).find(u=>u.rol==='admin'&&u.cuenta); return a?a.cuenta:null; };
const MOV_GANANCIA = 'Ganancia dividida';
const esRetiro = m => m.tipo===MOV_GANANCIA || m.tipo==='Retiro para mí';
const movTipo = m => esRetiro(m) ? MOV_GANANCIA : m.tipo;
const MOV_SALIDAS = ['Gasto','Envío','Comisión Mercado Pago','Pago a proveedor','Otra salida'];
const MOV_DEVOL = 'Devolución proveedor';
const MOV_ENTRADAS = ['Aporte / ingreso',MOV_DEVOL,'Otra entrada'];
const movsCuenta = () => Object.entries(cuentaOwner()?.cuentaMovs||{}).map(([id,m])=>({id,...m})).sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||'')||(b.creado||0)-(a.creado||0));
const movSigno = m => MOV_ENTRADAS.includes(m.tipo) ? 1 : -1;
const movsNeto = desde => movsCuenta().filter(m=>!desde||(m.fecha||'')>=desde).reduce((a,m)=>a+movSigno(m)*(Number(m.monto)||0),0);
const ventaFechaCobro = v => v.cobrado || v.fecha;
const cobrosCuenta = desde => Object.values(S.ventas).filter(v=>!esFiado(v) && CUENTA_MEDIOS.includes(v.medio) && (!desde || (ventaFechaCobro(v)||'')>=desde)).reduce((a,v)=>a+ventaTotal(v),0);
const primeraVenta = () => Object.values(S.ventas).map(v=>v.fecha).filter(Boolean).sort()[0] || today();
const saldoCuenta = () => { const c=cuentaCfg(); if(!c) return null; const cob=cobrosCuenta(c.desde); const ms=movsCuenta().filter(m=>(m.fecha||'')>=c.desde);
  const sal=ms.filter(m=>movSigno(m)<0&&!esRetiro(m)).reduce((a,m)=>a+(Number(m.monto)||0),0), ent=ms.filter(m=>movSigno(m)>0).reduce((a,m)=>a+(Number(m.monto)||0),0), gan=ms.filter(esRetiro).reduce((a,m)=>a+(Number(m.monto)||0),0);
  const ini=Number(c.saldoInicial)||0; return {inicial:ini, cobros:cob, salidas:sal, entradas:ent, ganancia:gan, total:ini+cob+ent-sal-gan, desde:c.desde}; };
function deudas(){
  const m={};
  for(const v of Object.values(S.ventas)){ if(!esFiado(v)) continue;
    const o=m[v.clienteId]=m[v.clienteId]||{cid:v.clienteId, total:0, ventas:[], desde:null};
    o.total+=ventaTotal(v); o.ventas.push(v); if(!o.desde || (v.fecha||'')<o.desde) o.desde=v.fecha; }
  return Object.values(m).map(o=>({...o, dias: o.desde? daysBetween(o.desde,today()) : 0, ventas:o.ventas.sort((a,b)=>(a.fecha||'').localeCompare(b.fecha||''))})).sort((a,b)=>b.total-a.total);
}
const totalDeuda = () => deudas().reduce((a,o)=>a+o.total,0);
function msgCobro(o){
  const c=S.clients[o.cid]; const nom=(c?.nombre||'').split(' ')[0];
  const det=o.ventas.map(v=>`• ${fmtDate(v.fecha)} — ${v.cantidad} × ${prodName(v.productoId)} (${money(ventaTotal(v))})`).join('\n');
  return `Hola ${nom}! 👋 Te paso el resumen de lo que quedó pendiente:\n\n${det}\n\n*Total: ${money(o.total)}*\n\nAvisame cuando puedas pagarlo. ¡Gracias! 🙌`;
}
function viewFiado(){
  const admin=S.users[S.me]?.rol==='admin';
  const ds=deudas(); const tot=ds.reduce((a,o)=>a+o.total,0);
  return `<section class="kpis">
    <div class="kpi"><span class="l">Te deben</span><span class="v num" style="color:${tot?'var(--bad)':'inherit'}">${money(tot)}</span><span class="h">${ds.length} cliente${ds.length===1?'':'s'}</span></div>
    <div class="kpi"><span class="l">Deuda más vieja</span><span class="v num">${ds.length?Math.max(...ds.map(o=>o.dias))+' días':'—'}</span><span class="h">desde la venta</span></div>
  </section>
  <section class="panel"><div class="panel-head"><div><h2>Fiado</h2><span class="sub">Ventas cargadas con medio de pago "Fiado". Cuando te pagan, tocá Cobrar.</span></div>
    ${admin&&ds.length&&COBRO_MEDIOS.length>1?`<label style="flex-direction:row;display:flex;align-items:center;gap:8px">Cobrar como<select id="cobro-medio" style="width:auto">${COBRO_MEDIOS.map(m=>`<option ${S.cobroMedio===m?'selected':''}>${m}</option>`).join('')}</select></label>`:''}</div>
  ${ds.length?ds.map(o=>{const c=S.clients[o.cid]; const num=waNumber(c?.contacto);
    return `<div class="panel" style="padding:14px;gap:10px;background:var(--surface-2);border-color:transparent">
      <div class="panel-head"><div><b style="font-size:16px">${esc(clientName(o.cid))}</b> <span class="pill ${o.dias>14?'bad':o.dias>7?'warn':'mid'}">${o.dias} días</span></div>
        <div class="split"><b class="num" style="font-size:18px">${money(o.total)}</b>
        ${num?`<a class="wa" href="${esc(`https://api.whatsapp.com/send?phone=${num}&text=${encodeURIComponent(msgCobro(o))}`)}" target="_blank" rel="noopener">${WA_ICON}Recordar</a>`:'<span class="sub">Sin teléfono</span>'}
        ${admin?(S.confirm==='cobrar/'+o.cid?`<span class="inline-confirm">¿Cobrar todo en ${esc(S.cobroMedio)}? <button class="btn sm" data-cobrar-yes="${o.cid}">Sí</button><button class="btn ghost sm" data-del-no>No</button></span>`:`<button class="btn sm" data-cobrar="${o.cid}">Cobrar todo</button>`):''}</div></div>
      <div class="tbl-wrap"><table><tbody>${o.ventas.map(v=>`<tr><td class="num">${fmtDate(v.fecha)}</td><td>${v.cantidad} × ${esc(prodName(v.productoId))}</td><td class="r num">${money(ventaTotal(v))}</td><td class="sub">${esc(userName(v.vendedor))}</td>${admin?`<td class="r"><button class="btn ghost sm" data-cobrar-v="${v.id}">Cobrar</button></td>`:''}</tr>`).join('')}</tbody></table></div>
    </div>`}).join('')
  :`<p class="empty">Nadie te debe nada. Para fiar, cargá la venta con medio de pago "Fiado".</p>`}
  ${admin?'':'<p class="note">Solo el administrador puede registrar los cobros.</p>'}
  </section>`;
}

// ---------- Pedido sugerido ----------
function pedido(){
  const sem=S.pedSem||2; const t=today();
  return Object.values(S.prods).map(p=>{
    const v30=Object.values(S.ventas).filter(v=>v.productoId===p.id && v.fecha && daysBetween(v.fecha,t)>=0 && daysBetween(v.fecha,t)<30).reduce((a,v)=>a+(Number(v.cantidad)||0),0);
    const vTot=Object.values(S.ventas).filter(v=>v.productoId===p.id).reduce((a,v)=>a+(Number(v.cantidad)||0),0);
    const porSem=v30/30*7; const st=Math.max(0,stockOf(p.id)); const min=Number(p.stockMin)||0;
    const dias = porSem>0 ? Math.floor(st/(porSem/7)) : null;
    let sug = Math.ceil(porSem*sem + min - st);
    if(porSem===0) sug = vTot>0 ? Math.max(0, min-st) : 0;
    sug=Math.max(0,sug);
    return {p, v30, porSem, st, dias, sug, costo:Number(p.costo)||0};
  }).sort((a,b)=>b.sug-a.sug || b.porSem-a.porSem);
}
function textoPedido(rows){
  const r=rows.filter(x=>x.sug>0);
  return `Pedido ELF BAR ICE KING 40K\n\n${r.map(x=>`• ${x.p.sabor} x ${x.sug}`).join('\n')}\n\nTotal: ${r.reduce((a,x)=>a+x.sug,0)} unidades`;
}
function viewPedido(){
  const rows=pedido(); const conSug=rows.filter(x=>x.sug>0);
  const uni=conSug.reduce((a,x)=>a+x.sug,0); const cst=conSug.reduce((a,x)=>a+x.sug*x.costo,0);
  return `<section class="panel"><div class="panel-head"><div><h2>Pedido sugerido</h2><span class="sub">Según lo que se vendió de cada sabor en los últimos 30 días</span></div>
    <label style="flex-direction:row;display:flex;align-items:center;gap:8px">Que alcance para<select id="ped-sem" style="width:auto">${[1,2,3,4].map(n=>`<option value="${n}" ${S.pedSem===n?'selected':''}>${n} semana${n>1?'s':''}</option>`).join('')}</select></label></div>
  ${rows.length?`<div class="tbl-wrap"><table><thead><tr><th>Sabor</th><th class="r">Vendidas 30 d</th><th class="r">Por semana</th><th class="r">Stock</th><th>Alcanza para</th><th class="r">Pedir</th></tr></thead><tbody>
  ${rows.map(x=>`<tr><td>${flDot(x.p.sabor)}<b>${esc(x.p.sabor)}</b></td><td class="r num">${x.v30}</td><td class="r num">${x.porSem?x.porSem.toFixed(1):'—'}</td><td class="r num">${x.st}</td>
    <td>${x.st<=0?'<span class="pill bad">Sin stock</span>':x.dias==null?'<span class="sub">sin ventas recientes</span>':`<span class="pill ${x.dias<7?'bad':x.dias<14?'warn':'ok'}">${x.dias} días</span>`}</td>
    <td class="r num"><b style="font-size:16px;color:${x.sug?'var(--accent)':'var(--muted)'}">${x.sug||'—'}</b></td></tr>`).join('')}
  </tbody></table></div>
  <div class="panel-head"><span><b class="num">${uni}</b> unidades a pedir${cst?` · costo estimado <b class="num">${money(cst)}</b>`:''}</span>
    <button class="btn" data-ped-copy ${uni?'':'disabled'}>Copiar pedido</button></div>
  <p class="sub">"Pedir" = lo que se vende por semana × las semanas elegidas + el stock mínimo − el stock actual. "Copiar pedido" arma el texto para mandárselo al proveedor.</p>`
  :`<p class="empty">Todavía no hay sabores cargados.</p>`}
  </section>`;
}

function waBtn(c){
  const num=waNumber(c?.contacto); if(!num) return '';
  const href=`https://api.whatsapp.com/send?phone=${num}&text=${encodeURIComponent(mensajeStock())}`;
  return `<a class="wa" href="${esc(href)}" target="_blank" rel="noopener" title="Abrir chat con ${esc(c.nombre)} con la lista de sabores">${WA_ICON}WhatsApp</a>`;
}

function inPeriod(fecha){
  const t=today();
  if(S.period==='todo') return true;
  if(S.period==='mes') return fecha.slice(0,7)===t.slice(0,7);
  if(S.period==='anio') return fecha.slice(0,4)===t.slice(0,4);
  if(S.period==='30') return daysBetween(fecha,t) <= 30 && daysBetween(fecha,t) >= 0;
  if(S.period==='hoy') return fecha===t;
  return true;
}
const lineTotal = l => (parseInt(l.cant,10)||0)*(Number(l.precio)||0);
const ventaBruto = v => (Number(v.cantidad)||0)*(Number(v.precioUnit)||0);
const ventaTotal = v => Math.max(0, ventaBruto(v) - (Number(v.descuento)||0));
const ventaGanancia = v => ventaTotal(v) - (Number(v.cantidad)||0)*(Number(v.costoUnit)||0);
// descuento del formulario de venta: monto fijo ($) o porcentaje (%) sobre el subtotal
const descDe = sub => { const n=Number(S.vf.desc)||0; if(n<=0||sub<=0) return 0; return Math.min(sub, Math.round(S.vf.descTipo==='%'? sub*Math.min(n,100)/100 : n)); };
const sortedVentas = () => Object.values(S.ventas).sort((a,b)=> (b.fecha||'').localeCompare(a.fecha||'') || (b.creado||0)-(a.creado||0));

function clientStats(){
  const t=today();
  const out={};
  for(const c of Object.values(S.clients)) out[c.id]={c, compras:0, unidades:0, gasto:0, fechas:new Set(), sabores:{}};
  for(const v of Object.values(S.ventas)){
    const o=out[v.clienteId]; if(!o) continue;
    o.unidades+=Number(v.cantidad)||0; o.gasto+=ventaTotal(v); o.fechas.add(v.fecha);
    o.sabores[v.productoId]=(o.sabores[v.productoId]||0)+(Number(v.cantidad)||0);
  }
  const addDays=(f,n)=>{const d=dParse(f); d.setDate(d.getDate()+Math.round(n)); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;};
  const median=a=>{ if(!a.length) return null; const x=[...a].sort((p,q)=>p-q); const m=Math.floor(x.length/2); return x.length%2?x[m]:(x[m-1]+x[m])/2; };
  // 1) intervalos entre compras de cada cliente (las compras del mismo día cuentan como una)
  for(const o of Object.values(out)){
    const f=[...o.fechas].filter(Boolean).sort(); o.compras=f.length; o.fechasOrd=f;
    o.ultima=f[f.length-1]||null; o.desde=o.ultima? daysBetween(o.ultima,t) : null;
    o.intervalos=[]; for(let i=1;i<f.length;i++){ const d=daysBetween(f[i-1],f[i]); if(d>0) o.intervalos.push(d); }
    const fav=Object.entries(o.sabores).sort((a,b)=>b[1]-a[1])[0]; o.fav = fav? prodName(fav[0]) : '—'; o.favId = fav?fav[0]:null;
  }
  // 2) promedio general: cada cuántos días hacen pedidos los clientes (todos los intervalos de todos los clientes)
  const todos=Object.values(out).flatMap(o=>o.intervalos);
  const freqGlobal = todos.length ? Math.max(1, Math.round(todos.reduce((a,b)=>a+b,0)/todos.length)) : 30;
  S.freqGeneral = todos.length ? freqGlobal : null; S.freqGeneralN = todos.length;
  // 3) frecuencia de cada cliente: promedio ponderado (las compras recientes pesan más), recortando valores raros
  for(const o of Object.values(out)){
    const iv=o.intervalos;
    if(iv.length){
      const med=median(iv); const capped = iv.length>=3 ? iv.map(d=>Math.min(d, med*2)) : iv;
      let sw=0, sx=0; capped.forEach((d,i)=>{ const w=i+1; sw+=w; sx+=w*d; });
      o.freqPropia=sx/sw; o.freq=freqGlobal; o.freqEstimada=false;
      const mean=capped.reduce((a,b)=>a+b,0)/capped.length;
      o.desvio = capped.length>=2 ? Math.sqrt(capped.reduce((a,d)=>a+(d-mean)**2,0)/capped.length) : null;
      o.confianza = iv.length>=4?'alta':iv.length>=2?'media':'baja';
    } else { o.freqPropia=null; o.freq = o.ultima? freqGlobal : null; o.freqEstimada=true; o.desvio=null; o.confianza='baja'; }
    // margen de tolerancia: según qué tan regular es el cliente
    o.tol = o.freq==null? 0 : Math.max(2, Math.round(o.freq*0.25));
    o.proxima = (o.ultima && o.freq!=null) ? addDays(o.ultima, o.freq) : null;
    o.faltan = o.proxima ? daysBetween(t, o.proxima) : null;   // >0: faltan días · <0: atrasado
    if(!o.ultima) o.estado=['Sin compras','mid'];
    else if(o.faltan < -(o.freq + o.tol)) o.estado=['Inactivo','bad'];
    else if(o.faltan < -o.tol) o.estado=['Contactar','warn'];
    else if(o.faltan <= Math.min(3,o.tol)) o.estado=['Le toca ahora','warn'];
    else if(o.faltan <= 7) o.estado=['Pide pronto','mid'];
    else o.estado = o.freqEstimada ? ['Nuevo','mid'] : ['Al día','ok'];
  }
  return out;
}

// ---------- render ----------
function render(){
  if(!S.db) return;
  if(!S.authChecked || S.adminExists===null) return;
  if(!S.me){ $app.innerHTML = S.adminExists ? viewLogin() : viewSetup(); bindAuth(); return; }
  if(!S.ready.usuarios) { $app.innerHTML = screen('Cargando…'); return; }
  if(!S.users[S.me]){ $app.innerHTML = screen('Tu usuario fue dado de baja o todavía no tiene acceso. Hablá con el administrador.', true); bindLogout(); return; }
  const allReady = Object.values(S.ready).every(Boolean);
  const active = document.activeElement?.id;
  const openDetails = !!document.getElementById('msg-det')?.open;
  $app.innerHTML = viewShell(allReady);
  bindApp();
  labelTables();
  if(openDetails){ const d=document.getElementById('msg-det'); if(d) d.open=true; }
  if(active){ const el=document.getElementById(active); if(el && el.tagName!=='BUTTON' && el.tagName!=='A') el.focus(); }
  migrarEBCREATE();
  syncCatalogo();
  syncSorteoClientes();
}
function screen(msg, logout){
  return `<div class="auth"><div class="auth-card"><div class="brand"><h1 class="logo" aria-label="vap.dm, control de ventas"><span aria-hidden="true">vap</span><svg viewBox="0 0 58 270" aria-hidden="true"><path d="M30 70 C 18 56, 42 46, 30 30 C 22 20, 34 10, 30 2" stroke="currentColor" stroke-width="6" fill="none" stroke-linecap="round" opacity=".45"/><path d="M19 92 L39 92 L35 76 L23 76 Z" fill="var(--fg)"/><rect x="4" y="92" width="50" height="170" rx="16" fill="currentColor"/><rect x="16" y="200" width="26" height="34" rx="7" fill="#fff"/></svg><span aria-hidden="true">dm</span></h1><span class="brand-sub">Control de ventas</span></div><p>${msg}</p>${logout?'<button class="btn ghost" id="logout">Salir</button>':''}</div></div>`;
}
// En el celular las tablas se muestran como tarjetas: cada celda lleva el nombre de su columna
function labelTables(){
  document.querySelectorAll('.tbl-wrap table:not(.matrix)').forEach(t=>{
    const hs=[...t.querySelectorAll('thead th')].map(th=>th.textContent.trim());
    if(!hs.length) return; t.classList.add('cards');
    t.querySelectorAll('tbody tr').forEach(tr=>{ let i=0; [...tr.children].forEach(td=>{ if(hs[i]&&!td.dataset.label) td.dataset.label=hs[i]; i+=td.colSpan||1; }); });
  });
}
function bindLogout(){ const b=document.getElementById('logout'); if(b) b.onclick=()=>S.auth.signOut(); }

function viewSetup(){
  return `<div class="auth"><form class="auth-card" id="f-setup" autocomplete="off">
    <div class="brand"><h1 class="logo" aria-label="vap.dm, control de ventas"><span aria-hidden="true">vap</span><svg viewBox="0 0 58 270" aria-hidden="true"><path d="M30 70 C 18 56, 42 46, 30 30 C 22 20, 34 10, 30 2" stroke="currentColor" stroke-width="6" fill="none" stroke-linecap="round" opacity=".45"/><path d="M19 92 L39 92 L35 76 L23 76 Z" fill="var(--fg)"/><rect x="4" y="92" width="50" height="170" rx="16" fill="currentColor"/><rect x="16" y="200" width="26" height="34" rx="7" fill="#fff"/></svg><span aria-hidden="true">dm</span></h1><span class="brand-sub">Control de ventas</span></div>
    <p>Primera vez: creá la cuenta de administrador. Después vas a poder dar de alta a cada vendedor desde la pestaña Usuarios.</p>
    <label>Tu nombre<input id="s-nombre" required maxlength="40" placeholder="Matías"></label>
    <label>Usuario<input id="s-user" required maxlength="24" placeholder="matias" autocapitalize="none"></label>
    <label>Contraseña<input id="s-pass" type="password" required minlength="4"></label>
    <div class="err" id="auth-err">${esc(S.authErr)}</div>
    <button class="btn" type="submit">Crear administrador</button>
  </form></div>`;
}
function viewLogin(){
  return `<div class="auth"><form class="auth-card" id="f-login">
    <div class="brand"><h1 class="logo" aria-label="vap.dm, control de ventas"><span aria-hidden="true">vap</span><svg viewBox="0 0 58 270" aria-hidden="true"><path d="M30 70 C 18 56, 42 46, 30 30 C 22 20, 34 10, 30 2" stroke="currentColor" stroke-width="6" fill="none" stroke-linecap="round" opacity=".45"/><path d="M19 92 L39 92 L35 76 L23 76 Z" fill="var(--fg)"/><rect x="4" y="92" width="50" height="170" rx="16" fill="currentColor"/><rect x="16" y="200" width="26" height="34" rx="7" fill="#fff"/></svg><span aria-hidden="true">dm</span></h1><span class="brand-sub">Control de ventas</span></div>
    <p>Iniciá sesión para cargar ventas y ver las métricas.</p>
    <label>Usuario<input id="l-user" required autocapitalize="none" autocomplete="username"></label>
    <label>Contraseña<input id="l-pass" type="password" required autocomplete="current-password"></label>
    <div class="err" id="auth-err">${esc(S.authErr)}</div>
    <button class="btn" type="submit">Entrar</button>
    <p class="sub">¿No tenés usuario? Pedíselo al administrador.</p>
  </form></div>`;
}

function viewShell(allReady){
  const me=S.users[S.me]; const admin=me?.rol==='admin';
  const tabs=[['resumen','Resumen'],['ventas','Ventas'],['stock','Stock'],['clientes','Clientes'],['compras','Compras'],['fiado','Fiado'],['sabores','Clientes × sabor'],['puntos','Puntos clientes']];
  if(admin) tabs.push(['fallas','Cambios por falla'],['caja','Cuenta'],['asesor','Asesor'],['catalogo','Catálogo'],['usuarios','Usuarios']);
  tabs.push(['cuenta','Mi cuenta']);
  if(!tabs.some(t=>t[0]===S.tab)) S.tab='resumen';
  const body = !allReady ? `<div class="panel"><p class="empty">Cargando datos…</p></div>` :
    ({resumen:viewResumen, ventas:viewVentas, stock:viewStock, clientes:viewClientes, compras:viewCompras, fiado:viewFiado, sabores:viewMatrix, usuarios:viewUsuarios, catalogo:viewCatalogo, puntos:viewPuntos, sorteo:viewSorteo, asesor:viewAsesor, cuenta:viewCuenta, caja:viewCaja, fallas:viewFallas})[S.tab]();
  return `<header class="top"><div class="top-in">
      <div class="top-row"><div class="brand"><h1 class="logo" aria-label="vap.dm, control de ventas"><span aria-hidden="true">vap</span><svg viewBox="0 0 58 270" aria-hidden="true"><path d="M30 70 C 18 56, 42 46, 30 30 C 22 20, 34 10, 30 2" stroke="currentColor" stroke-width="6" fill="none" stroke-linecap="round" opacity=".45"/><path d="M19 92 L39 92 L35 76 L23 76 Z" fill="var(--fg)"/><rect x="4" y="92" width="50" height="170" rx="16" fill="currentColor"/><rect x="16" y="200" width="26" height="34" rx="7" fill="#fff"/></svg><span aria-hidden="true">dm</span></h1><span class="brand-sub">Control de ventas</span></div>
        <div class="who"><span><b>${esc(me?.nombre||me?.usuario||'')}</b> · ${admin?'Administrador':'Vendedor'}</span><button class="btn ghost sm" id="logout">Salir</button></div></div>
      <nav class="tabs" role="tablist">${tabs.map(([k,l])=>`<button class="tab" role="tab" data-tab="${k}" aria-selected="${S.tab===k}">${l}</button>`).join('')}</nav>
    </div></header><main>${body}</main>`;
}

function periodSelect(){
  const opts=[['hoy','Hoy'],['mes','Este mes'],['30','Últimos 30 días'],['anio','Este año'],['todo','Todo']];
  return `<select id="period" style="width:auto">${opts.map(([k,l])=>`<option value="${k}" ${S.period===k?'selected':''}>${l}</option>`).join('')}</select>`;
}

function barList(rows, fmt, cls='', flavor=false){
  if(!rows.length) return `<p class="empty">Todavía no hay ventas en este período.</p>`;
  const max=Math.max(...rows.map(r=>r[1]))||1;
  return `<div class="bars">${rows.map(([n,v,extra])=>`<div class="bar-row"><span class="n" title="${esc(n)}">${flavor?flDot(n):''}${esc(n)}</span><div class="bar ${cls}"><i style="width:${(v/max*100).toFixed(1)}%${flavor&&flavorColor(n)?`;background:${flavorColor(n)}`:''}"></i></div><span class="num">${fmt(v)}${extra?` <span class="sub">${extra}</span>`:''}</span></div>`).join('')}</div>`;
}

function viewVisitas(){
  const st=S.stats||{}; const dias=Object.keys(st).filter(inPeriod);
  const sum=k=>dias.reduce((a,d)=>a+(Number(st[d][k])||0),0);
  const vis=sum('visitas'), ped=sum('pedidos'), nue=sum('nuevos');
  const vc=Object.values(S.ventas).filter(v=>v.catalogo && inPeriod(v.fecha||''));
  const compras=new Set(vc.map(v=>v.pedidoId||v.id)).size, plataCat=vc.reduce((a,v)=>a+ventaTotal(v),0), caidos=Math.max(0,ped-compras);
  const t=today(); const last=[]; for(let i=13;i>=0;i--){ const d=new Date(dParse(t)); d.setDate(d.getDate()-i); const k=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; last.push({k, l:i===0?'hoy':String(d.getDate()), v:Number(st[k]?.visitas)||0, p:Number(st[k]?.pedidos)||0}); }
  const mx=Math.max(1,...last.map(x=>x.v));
  return `<section class="panel"><div class="panel-head"><div><h2>Catálogo</h2><span class="sub">Visitas a vapdm-ba.web.app en el período. Una visita por celular cada 3 horas</span></div></div>
    ${S.stats==null?`<p class="empty">Todavía no hay datos de visitas.</p>`:`<div class="kpis" style="border:0">
      <div class="kpi"><span class="l">Visitas</span><span class="v num">${n0.format(vis)}</span><span class="h">Hoy: ${n0.format(Number(st[t]?.visitas)||0)}</span></div>
      <div class="kpi"><span class="l">Personas nuevas</span><span class="v num">${n0.format(nue)}</span><span class="h">Celulares que entraron por primera vez</span></div>
      <div class="kpi"><span class="l">Tocaron Pedir</span><span class="v num">${n0.format(ped)}</span><span class="h">Abrieron WhatsApp con un pedido</span></div>
      <div class="kpi"><span class="l">Compraron</span><span class="v num">${n0.format(compras)}</span><span class="h">${plataCat?`${money(plataCat)} en ventas del catálogo`:'Ventas marcadas "Vino del catálogo"'}</span></div>
      <div class="kpi"><span class="l">No se concretaron</span><span class="v num" style="color:${caidos?'var(--warn)':'inherit'}">${n0.format(caidos)}</span><span class="h">Tocaron Pedir y no compraron</span></div>
      <div class="kpi"><span class="l">Conversión real</span><span class="v num">${vis?Math.round(compras/vis*100):0}%</span><span class="h">De cada 100 visitas, cuántas compran</span></div>
    </div>
    <div class="months" style="height:130px">${last.map((x,i)=>`<div class="mcol ${i===13?'cur':''}" title="${fmtDate(x.k)}: ${x.v} visitas, ${x.p} pedidos"><span class="val num">${x.v||''}</span><div class="stick"><i style="height:${(x.v/mx*100).toFixed(1)}%"></i></div><span>${x.l}</span></div>`).join('')}</div>
    <p class="sub" style="margin:0">Últimos 14 días. Para que tus propias visitas no cuenten, abrí una vez <b>vapdm-ba.web.app/?nocontar</b> desde tu celular.</p>`}
  </section>`;
}

const OBJ_CRECER = 0.10; // objetivo = promedio mensual de todos los meses anteriores (desde el primero con ventas) + 10%, en unidades y en ganancia
function viewProyeccion(){
  const now=new Date(), y=now.getFullYear(), mo=now.getMonth(), dia=now.getDate();
  const diasMes=new Date(y,mo+1,0).getDate(), quedan=diasMes-dia;
  const mk=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}`;
  const kCur=mk(now); const pd=new Date(y,mo-1,1); const kPrev=mk(pd); const mPrev=MES[pd.getMonth()];
  const nuevo=()=>({t:0,u:0,g:0,ik:0,bc:0,fb:0});
  const cur=nuevo(), prev=nuevo(), prevHasta=nuevo(), porMes={};
  Object.values(S.ventas).forEach(v=>{ const k=v.fecha?.slice(0,7); if(!k) return;
    const t=ventaTotal(v), u=v.canje?0:(Number(v.cantidad)||0), g=ventaGanancia(v), m=modKey(S.prods[v.productoId]);
    const add=o=>{ o.t+=t; o.u+=u; o.g+=g; o[m]+=u; };
    add(porMes[k]=porMes[k]||nuevo());
    if(k===kCur) add(cur);
    else if(k===kPrev){ add(prev); if(Number(v.fecha.slice(8,10))<=dia) add(prevHasta); } });
  const f=diasMes/dia, proy={t:cur.t*f, u:Math.round(cur.u*f), g:cur.g*f};
  const pctv=(a,b)=>b?Math.round((a/b-1)*100):null;
  const primerMes=Object.keys(porMes).filter(k=>porMes[k].u>0||porMes[k].t>0).sort()[0]||null;
  // promedio de unidades y de ganancia de todos los meses desde el primero con ventas hasta el mes anterior a (yy,mm)
  const promHasta=(yy,mm)=>{ const r={u:0,g:0,n:0}; if(!primerMes) return r; let d=new Date(Number(primerMes.slice(0,4)),Number(primerMes.slice(5,7))-1,1);
    const fin=new Date(yy,mm,1); while(d<fin){ const o=porMes[mk(d)]; r.u+=o?o.u:0; r.g+=o?o.g:0; r.n++; d=new Date(d.getFullYear(),d.getMonth()+1,1); }
    if(r.n){ r.u/=r.n; r.g/=r.n; } return r; };
  const objDe=(yy,mm)=>{ const pr=promHasta(yy,mm); return pr.n ? {u:Math.ceil(pr.u*(1+OBJ_CRECER)), g:Math.round(pr.g*(1+OBJ_CRECER)), n:pr.n, pu:pr.u, pg:pr.g} : null; };
  const obj=objDe(y,mo);
  const uHasta=pctv(cur.u,prevHasta.u), gHasta=pctv(cur.g,prevHasta.g);
  const bar=(w,mx,c,lbl,fmt)=>`<div style="display:grid;grid-template-columns:92px 1fr auto;gap:10px;align-items:center;font-size:13px"><span class="sub">${lbl}</span><div style="background:var(--surface-2);border-radius:4px;height:10px;overflow:hidden"><i style="display:block;height:100%;width:${(Math.max(0,w)/(mx||1)*100).toFixed(1)}%;background:${c};border-radius:4px"></i></div><span class="num">${fmt(w)}</span></div>`;
  const u=x=>`${n0.format(Math.round(x))} u.`;
  const est=(hecho,meta,pr)=> hecho>=meta ? `<span class="pill ok">Cumplido</span> ${Math.round(hecho/meta*100)}%` : `${Math.round(hecho/meta*100)}% hecho · ${pr>=meta?'<span class="pill ok">Vas a cumplirlo</span>':'<span class="pill warn">No llegás a este ritmo</span>'}`;

  // qué falta para cumplir
  let consejo='';
  if(obj && quedan>0){
    const fu=obj.u-cur.u, fg=obj.g-cur.g; const p=[];
    if(fu>0) p.push(`<b>${u(fu)}</b> (unas ${(fu/quedan).toFixed(1).replace('.',',')} por día)`);
    if(fg>0) p.push(`<b>${money(fg)}</b> de ganancia (${money(fg/quedan)} por día)`);
    consejo = p.length ? `Para cumplir el objetivo te faltan ${p.join(' y ')} en los ${quedan} día${quedan===1?'':'s'} que quedan.` : `Ya cumpliste los dos objetivos del mes y quedan ${quedan} día${quedan===1?'':'s'}.`;
  } else if(obj && cur.u>=obj.u && cur.g>=obj.g) consejo='Cumpliste los dos objetivos del mes.';

  // historial mes a mes (últimos 6 meses + el actual)
  const hist=[];
  for(let i=6;i>=0;i--){ const d=new Date(y,mo-i,1); const k=mk(d), o=porMes[k]||nuevo(), ob=objDe(d.getFullYear(),d.getMonth());
    hist.push({l:`${MES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, ob, o, actual:i===0}); }
  const desde=hist.findIndex(h=>h.ob||h.o.u||h.o.t);
  const filas=desde<0?[]:hist.slice(desde);
  const okU=h=>h.ob&&h.o.u>=h.ob.u, okG=h=>h.ob&&h.o.g>=h.ob.g;
  const cumplidos=filas.filter(h=>!h.actual&&okU(h)&&okG(h)).length, medibles=filas.filter(h=>!h.actual&&h.ob).length;
  const estado=h=> !h.ob ? '<span class="sub">Sin objetivo</span>'
    : okU(h)&&okG(h) ? '<span class="pill ok">Cumplido</span>'
    : h.actual ? '<span class="pill mid">En curso</span>'
    : (okU(h)||okG(h)) ? `<span class="pill warn">Solo ${okU(h)?'unidades':'ganancia'}</span>` : '<span class="pill bad">No cumplido</span>';
  const celda=(hecho,meta,fmt)=> meta!=null ? `${fmt(hecho)} <span class="sub">/ ${fmt(meta)} · ${Math.round(hecho/(meta||1)*100)}%</span>` : fmt(hecho);
  const tabla = filas.length ? `<div class="panel-head" style="margin-top:18px"><div><h2>Objetivo mes a mes</h2><span class="sub">Se mide en unidades vendidas y en ganancia (no en facturación, porque cada marca tiene su precio). Objetivo = promedio mensual de todos los meses anteriores + ${Math.round(OBJ_CRECER*100)}%${medibles?` · cumpliste ${cumplidos} de ${medibles}`:''}</span></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Mes</th><th class="r">Unidades</th><th class="r">Ice King / EBCREATE / Flavor Beast</th><th class="r">Ganancia</th><th>Estado</th></tr></thead><tbody>${filas.slice().reverse().map(h=>`<tr><td>${h.l}${h.actual?' <span class="sub">(este mes)</span>':''}</td><td class="r num">${celda(h.o.u,h.ob?.u,x=>n0.format(Math.round(x)))}</td><td class="r num">${h.o.ik} / ${h.o.bc} / ${h.o.fb}</td><td class="r num">${celda(h.o.g,h.ob?.g,money)}</td><td>${estado(h)}</td></tr>`).join('')}</tbody></table></div>` : '';

  return `<section class="panel"><div class="panel-head"><div><h2>Proyección del mes</h2><span class="sub">${MES[mo]} · día ${dia} de ${diasMes} · según el ritmo que llevás${dia<5?' (todavía es temprano, puede variar bastante)':''}</span></div></div>
    ${cur.t||cur.u?`
    <section class="kpis" style="margin-bottom:14px">
      <div class="kpi"><span class="l">Objetivo de unidades</span><span class="v num">${obj?u(obj.u):'—'}</span><span class="h">${obj?est(cur.u,obj.u,proy.u):'Todavía no hay meses anteriores'}</span></div>
      <div class="kpi"><span class="l">Objetivo de ganancia</span><span class="v num">${obj?money(obj.g):'—'}</span><span class="h">${obj?est(cur.g,obj.g,proy.g):'Todavía no hay meses anteriores'}</span></div>
      <div class="kpi"><span class="l">Unidades hasta hoy</span><span class="v num">${u(cur.u)}</span><span class="h">${cur.ik} Ice King · ${cur.bc} EBCREATE${cur.fb?` · ${cur.fb} Flavor Beast`:''}${uHasta==null?'':` · <span style="color:${uHasta>=0?'var(--ok)':'var(--bad)'}">${uHasta>=0?'+':''}${uHasta}%</span> vs ${mPrev}`}</span></div>
      <div class="kpi"><span class="l">Ganancia hasta hoy</span><span class="v num">${money(cur.g)}</span><span class="h">${cur.u?`${money(cur.g/cur.u)} por vape`:''}${gHasta==null?'':` · <span style="color:${gHasta>=0?'var(--ok)':'var(--bad)'}">${gHasta>=0?'+':''}${gHasta}%</span> vs ${mPrev}`}</span></div>
      <div class="kpi"><span class="l">Estimado a fin de mes</span><span class="v num">${u(proy.u)}</span><span class="h">${money(proy.g)} de ganancia · ${money(proy.t)} facturados</span></div>
    </section>
    <div style="display:grid;gap:8px">
      <span class="sub"><b>Unidades</b></span>
      ${(()=>{ const mx=Math.max(proy.u,obj?.u||0,cur.u); return bar(cur.u,mx,'var(--accent)','Hasta hoy',u)+bar(proy.u,mx,'color-mix(in srgb,var(--accent) 40%,var(--surface-2))','Estimado',u)+(obj?bar(obj.u,mx,'var(--ok)','Objetivo',u):''); })()}
      <span class="sub" style="margin-top:6px"><b>Ganancia</b></span>
      ${(()=>{ const mx=Math.max(proy.g,obj?.g||0,cur.g); return bar(cur.g,mx,'var(--accent)','Hasta hoy',money)+bar(proy.g,mx,'color-mix(in srgb,var(--accent) 40%,var(--surface-2))','Estimado',money)+(obj?bar(obj.g,mx,'var(--ok)','Objetivo',money):''); })()}
    </div>
    ${consejo?`<p class="sub" style="margin:12px 0 0">${consejo}</p>`:''}`
    :`<p class="empty">Todavía no hay ventas este mes. Cuando cargues la primera aparece la estimación${obj?` (el objetivo de ${MES[mo]} es ${u(obj.u)} y ${money(obj.g)} de ganancia)`:''}.</p>`}
    ${tabla}
  </section>`;
}

// Días del mes con más compras. Usa todo el historial (no el período elegido).
// Una compra = un cliente en un día, lleve lo que lleve; no cuentan canjes ni ventas en $0.
// Se compara el promedio por mes porque no todos los días pasaron la misma cantidad de veces (29, 30, 31 y el mes en curso).
function diasMes(){
  const t=today(), vs=Object.values(S.ventas).filter(v=>/^\d{4}-\d\d-\d\d$/.test(v.fecha||'') && v.fecha<=t && !v.canje && ventaTotal(v)>0);
  if(!vs.length) return null;
  const desde=vs.reduce((a,v)=>v.fecha<a?v.fecha:a, t), dias=Array.from({length:31},(_,i)=>({d:i+1,n:0,set:new Set(),u:0,plata:0}));
  for(const d=dParse(desde), fin=dParse(t); d<=fin; d.setDate(d.getDate()+1)) dias[d.getDate()-1].n++;
  vs.forEach(v=>{ const x=dias[Number(v.fecha.slice(8))-1]; x.set.add(v.fecha+'|'+v.clienteId); x.u+=Number(v.cantidad)||0; x.plata+=ventaTotal(v); });
  dias.forEach(x=>{ x.c=x.set.size; x.prom=x.n?x.c/x.n:0; });
  const top=dias.filter(x=>x.c).sort((a,b)=>b.prom-a.prom||b.c-a.c||b.plata-a.plata).slice(0,3);
  const tramos=[['Del 1 al 10',1,10],['Del 11 al 20',11,20],['Del 21 a fin de mes',21,31]].map(([l,a,b])=>{ const g=dias.slice(a-1,b), s=k=>g.reduce((z,x)=>z+x[k],0); return {l, c:s('c'), u:s('u'), plata:s('plata'), prom:s('n')?s('c')/s('n'):0}; });
  return {desde, dias, top, tramos, compras:dias.reduce((a,x)=>a+x.c,0), meses:new Set(vs.map(v=>v.fecha.slice(0,7))).size};
}
const diaMesTxt = x => x.n ? `Día ${x.d}: ${x.c} compra${x.c===1?'':'s'}, ${n0.format(x.u)} u. y ${money(x.plata)} (ese día pasó ${x.n} ${x.n===1?'vez':'veces'})` : `Día ${x.d}: todavía no pasó desde que cargás ventas`;
function viewDiasMes(){
  const s=diasMes(); if(!s) return '';
  const n1=new Intl.NumberFormat('es-AR',{maximumFractionDigits:1}), mx=Math.max(...s.dias.map(x=>x.prom))||1, esTop=x=>s.top.includes(x), mejor=s.tramos.reduce((a,x)=>x.prom>a.prom?x:a);
  const lista=s.top.map(x=>x.d).sort((a,b)=>a-b), dTxt=lista.length>1?`${lista.slice(0,-1).join(', ')} y ${lista[lista.length-1]}`:lista[0];
  return `<section class="panel"><div class="panel-head"><div><h2>Qué días del mes te compran más</h2><span class="sub">${n0.format(s.compras)} compras desde el ${fmtDate(s.desde)}. Usa todas las ventas, no solo el período elegido</span></div></div>
    <p style="margin:0">${lista.length>1?`Los días más fuertes son el <b>${dTxt}</b>`:`El día más fuerte es el <b>${dTxt}</b>`}, y el mejor tramo es <b>${mejor.l.toLowerCase()}</b>.</p>
    <div class="dmes" role="img" aria-label="Promedio de compras por mes según el día. Los más fuertes: ${dTxt}">${s.dias.map(x=>`<div class="dm ${esTop(x)?'fuerte':''}" data-dm="${x.d}" title="${esc(diaMesTxt(x))}"><div class="dm-b">${x===s.top[0]?`<span class="num">${n1.format(x.prom)}</span>`:''}<i style="height:${x.prom?(x.prom/mx*100).toFixed(1):0}%"></i></div><em class="num ${esTop(x)||x.d===1||x.d%5===0&&!s.top.some(y=>Math.abs(y.d-x.d)===1)?'':'no'}">${x.d}</em></div>`).join('')}</div>
    <p class="sub" id="dm-txt" style="margin:0;min-height:1.5em" aria-live="polite">Compras promedio por mes en cada día. Tocá una barra para ver el detalle.</p>
    <div class="kpis" style="border:0">${s.tramos.map(x=>`<div class="kpi"><span class="l">${x.l}</span><span class="v num">${n0.format(x.c)} compra${x.c===1?'':'s'}</span><span class="h">${n1.format(x.prom)} por día · ${n0.format(x.u)} u. · ${money(x.plata)}</span></div>`).join('')}</div>
    <details><summary>Ver los 31 días en tabla</summary><div class="tbl-wrap"><table><thead><tr><th class="r">Día</th><th class="r">Compras</th><th class="r">Promedio por mes</th><th class="r">Unidades</th><th class="r">Facturación</th></tr></thead><tbody>${s.dias.map(x=>`<tr><td class="r num">${esTop(x)?`<b>${x.d}</b>`:x.d}</td><td class="r num">${x.c}</td><td class="r num">${x.n?n1.format(x.prom):'—'}</td><td class="r num">${n0.format(x.u)}</td><td class="r num">${money(x.plata)}</td></tr>`).join('')}</tbody></table></div></details>
    <p class="sub" style="margin:0">Si un cliente lleva varios vapes el mismo día, cuenta como una compra. No cuentan los canjes ni las ventas en $0.${s.meses<6?` Con ${s.meses} mes${s.meses===1?'':'es'} de datos es una primera tendencia: se afina a medida que cargues ventas.`:''}</p>
  </section>`;
}

function viewResumen(){
  const vs=Object.values(S.ventas).filter(v=>inPeriod(v.fecha));
  const total=vs.reduce((a,v)=>a+ventaTotal(v),0);
  const unid=vs.reduce((a,v)=>a+(Number(v.cantidad)||0),0);
  const gan=vs.reduce((a,v)=>a+ventaGanancia(v),0);
  const sinCosto=vs.some(v=>!Number(v.costoUnit));
  const ops=vs.length;
  const stockTot=Object.keys(S.prods).reduce((a,id)=>a+Math.max(0,stockOf(id)),0);
  const valorStock=Object.keys(S.prods).reduce((a,id)=>a+variantsOf(id).reduce((b,g)=>b+Math.max(0,g.restante)*g.precio,0),0);
  const reponer=Object.values(S.prods).filter(p=>stockOf(p.id)<=(Number(p.stockMin)||0)).length;
  const clientesPer=new Set(vs.map(v=>v.clienteId)).size;

  const bySabor={}; vs.forEach(v=>bySabor[v.productoId]=(bySabor[v.productoId]||0)+(Number(v.cantidad)||0));
  const rankSabor=Object.entries(bySabor).map(([id,q])=>[prodName(id),q]).sort((a,b)=>b[1]-a[1]);
  const byVend={}; vs.forEach(v=>{const k=v.vendedor; byVend[k]=byVend[k]||{t:0,u:0}; byVend[k].t+=ventaTotal(v); byVend[k].u+=Number(v.cantidad)||0;});
  const rankVend=Object.entries(byVend).map(([k,o])=>[userName(k),o.t,`${o.u} u.`]).sort((a,b)=>b[1]-a[1]);
  const byMedio={}; vs.forEach(v=>byMedio[v.medio||'—']=(byMedio[v.medio||'—']||0)+ventaTotal(v));
  const rankMedio=Object.entries(byMedio).sort((a,b)=>b[1]-a[1]);
  const byCli={}; vs.forEach(v=>{byCli[v.clienteId]=byCli[v.clienteId]||{t:0,u:0}; byCli[v.clienteId].t+=ventaTotal(v); byCli[v.clienteId].u+=Number(v.cantidad)||0;});
  const topCli=Object.entries(byCli).map(([id,o])=>[clientName(id),o.u,money(o.t)]).sort((a,b)=>b[1]-a[1]).slice(0,10);

  // last 6 months
  const now=new Date(); const months=[];
  for(let i=5;i>=0;i--){ const d=new Date(now.getFullYear(), now.getMonth()-i, 1); months.push({k:`${d.getFullYear()}-${pad(d.getMonth()+1)}`, l:MES[d.getMonth()], t:0, u:0}); }
  Object.values(S.ventas).forEach(v=>{ const m=months.find(m=>m.k===v.fecha?.slice(0,7)); if(m){ m.t+=ventaTotal(v); m.u+=Number(v.cantidad)||0; } });
  const mmax=Math.max(...months.map(m=>m.t), ...months.map(m=>m.u))||1;
  const useUnits = months.every(m=>m.t===0);
  const mval = m => useUnits? m.u : m.t;
  const mmax2=Math.max(...months.map(mval))||1;

  const cs=Object.values(clientStats()).filter(o=>o.estado[0]==='Contactar'||o.estado[0]==='Inactivo').sort((a,b)=>(b.desde||0)-(a.desde||0)).slice(0,8);
  const low=Object.values(S.prods).map(p=>({p,s:stockOf(p.id)})).filter(o=>o.s<=(Number(o.p.stockMin)||0)).sort((a,b)=>a.s-b.s);

  return `
  <div class="panel-head"><div><h2 class="page-title">Resumen</h2><span class="sub">Se actualiza solo con cada venta que carga cualquier usuario.</span></div>${periodSelect()}</div>
  <section class="kpis">
    <div class="kpi"><span class="l">Facturación</span><span class="v num">${money(total)}</span><span class="h">${ops} venta${ops===1?'':'s'}${(()=>{const d=vs.reduce((a,v)=>a+(Number(v.descuento)||0),0); return d?` · ${money(d)} en descuentos`:'';})()}</span></div>
    <div class="kpi"><span class="l">Unidades vendidas</span><span class="v num">${n0.format(unid)}</span><span class="h">Ticket prom. ${money(ops?total/ops:0)}</span></div>
    <div class="kpi"><span class="l">Ganancia</span><span class="v num">${money(gan)}</span><span class="h">${sinCosto?'Faltan costos en algunos sabores':(total?`Margen ${Math.round(gan/total*100)}%`:'—')}</span></div>
    <div class="kpi"><span class="l">Clientes que compraron</span><span class="v num">${clientesPer}</span><span class="h">${Object.keys(S.clients).length} en total</span></div>
    <div class="kpi"><span class="l">Stock disponible</span><span class="v num">${n0.format(stockTot)}</span><span class="h">${valorStock?`Vale ${money(valorStock)} a precio de venta`:'Cargá precios en Stock'}</span></div>
    <div class="kpi"><span class="l">Te deben (fiado)</span><span class="v num" style="color:${totalDeuda()?'var(--bad)':'inherit'}">${money(totalDeuda())}</span><span class="h">${deudas().length} cliente${deudas().length===1?'':'s'} · ver pestaña Fiado</span></div>
    ${S.users[S.me]?.rol==='admin'?(()=>{ const sc=saldoCuenta(); return sc?`<div class="kpi"><span class="l">Saldo en cuenta</span><span class="v num">${money(sc.total)}</span><span class="h">Cobros ${money(sc.cobros)}${sc.salidas?` · salidas −${money(sc.salidas)}`:''}${sc.ganancia?` · ganancia dividida ${money(sc.ganancia)}`:''} · <a href="#" data-goto-cuenta>ver movimientos</a></span></div>`:`<div class="kpi"><span class="l">Saldo en cuenta</span><span class="v num" style="color:var(--muted,#888)">—</span><span class="h"><a href="#" data-goto-cuenta>Cargar saldo</a></span></div>`; })():''}
    <div class="kpi"><span class="l">Sabores a reponer</span><span class="v num" style="color:${reponer?'var(--warn)':'inherit'}">${reponer}</span><span class="h">Stock en el mínimo o debajo</span></div>
  </section>
  ${viewProyeccion()}
  ${viewDiasMes()}
  ${S.users[S.me]?.rol==='admin'?viewVisitas():''}
  <div class="grid2">
    <section class="panel"><div class="panel-head"><h2>Sabores más vendidos</h2><span class="sub">unidades</span></div>${barList(rankSabor, n0.format, '', true)}</section>
    <section class="panel"><div class="panel-head"><h2>${useUnits?'Unidades':'Facturación'} por mes</h2><span class="sub">últimos 6 meses</span></div>
      <div class="months">${months.map((m,i)=>`<div class="mcol ${i===5?'cur':''}"><span class="val num">${mval(m)? (useUnits? n0.format(mval(m)) : (mval(m)>=1000? '$'+Math.round(mval(m)/1000)+'k' : money(mval(m)))) : ''}</span><div class="stick"><i style="height:${(mval(m)/mmax2*100).toFixed(1)}%"></i></div><span>${m.l}</span></div>`).join('')}</div></section>
    <section class="panel"><div class="panel-head"><h2>Ventas por vendedor</h2><span class="sub">facturación</span></div>${barList(rankVend, money, 'ice')}</section>
    <section class="panel"><div class="panel-head"><h2>Medio de pago</h2><span class="sub">facturación</span></div>${barList(rankMedio, money, 'ice')}</section>
    <section class="panel"><div class="panel-head"><h2>Top 10 clientes</h2><span class="sub">unidades en el período</span></div>${barList(topCli, n0.format)}</section>
    <section class="panel"><div class="panel-head"><div><h2>Para contactar</h2><span class="sub">pasaron su frecuencia habitual</span></div>${paraContactarIds().length?`<button class="btn sm" data-bulk-pc-go>${WA_ICON.replace('<svg','<svg style="width:14px;height:14px;fill:currentColor;vertical-align:-2px"')} Enviar a todos (${paraContactarIds().length})</button>`:''}</div>
      ${cs.length?`<div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Última</th><th class="r">Días</th><th>Estado</th><th></th></tr></thead><tbody>${cs.map(o=>`<tr><td>${esc(o.c.nombre)}</td><td class="num">${fmtDate(o.ultima)}</td><td class="r num">${o.desde}</td><td><span class="pill ${o.estado[1]}">${o.estado[0]}</span></td><td class="r">${waBtn(o.c)||(S.users[S.me]?.rol==='admin'?`<button class="btn ghost sm" data-cli-goedit="${o.c.id}">Cargar teléfono</button>`:'<span class="sub">Sin teléfono</span>')}</td></tr>`).join('')}</tbody></table></div>`:`<p class="empty">Nadie atrasado por ahora.</p>`}</section>
    <section class="panel"><div class="panel-head"><div><h2>Próximos pedidos</h2><span class="sub">les toca comprar en los próximos 7 días · promedio general: ${S.freqGeneral?`cada ${S.freqGeneral} días`:'sin datos'}</span></div></div>
      ${(()=>{ const ps=Object.values(clientStats()).filter(o=>o.faltan!=null && o.faltan>=-o.tol && o.faltan<=7).sort((a,b)=>a.faltan-b.faltan);
        return ps.length?`<div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Cuándo</th><th class="r">Cada</th><th>Suele llevar</th><th></th></tr></thead><tbody>${ps.map(o=>`<tr><td>${esc(o.c.nombre)}</td><td class="num"><span class="pill ${o.faltan<=0?'warn':'mid'}">${faltanTxt(o)}</span></td><td class="r num" style="white-space:nowrap">${freqTxt(o)}</td><td>${esc(o.fav)}</td><td class="r">${waBtn(o.c)}</td></tr>`).join('')}</tbody></table></div>`:`<p class="empty">Nadie tiene previsto comprar esta semana.</p>`; })()}
    </section>
  </div>
  ${low.length?`<section class="panel"><div class="panel-head"><h2>Reponer</h2></div><div class="split">${low.map(o=>`<span class="pill ${o.s<=0?'bad':'warn'}">${flDot(o.p.sabor)}${esc(o.p.sabor)}: ${o.s}</span>`).join('')}</div></section>`:''}`;
}

function viewVentas(){
  const me=S.users[S.me]; const admin=me?.rol==='admin';
  const prods=Object.values(S.prods).sort((a,b)=>a.sabor.localeCompare(b.sabor));
  const clients=Object.values(S.clients).sort((a,b)=>a.nombre.localeCompare(b.nombre));
  const list=sortedVentas().filter(v=>inPeriod(v.fecha));
  const tot=list.reduce((a,v)=>a+ventaTotal(v),0);
  if(!S.vLines || !S.vLines.length) S.vLines=[newLine()];
  const lines=S.vLines;
  const prodOpts = sel => prods.map(p=>{const vs=variantsOf(p.id).filter(g=>g.restante>0||(p.id+'::'+g.key)===sel);
      if(!vs.length) return `<option disabled>${esc(p.sabor)} (0 en stock)</option>`;
      return vs.map(g=>{const val=p.id+'::'+g.key; return `<option value="${val}" ${val===sel?'selected':''}>${esc(p.sabor)}${vs.length>1||g.precio?` — ${money(g.precio)}`:''} (${g.restante} en stock)</option>`}).join('')}).join('');
  return `
  <section class="panel"><div class="panel-head"><h2>Cargar venta</h2><span class="sub">Podés cargar varios sabores para el mismo cliente. El stock se descuenta solo</span></div>
  ${prods.length?'':'<p class="note">Primero hay que cargar sabores en la pestaña Stock.</p>'}
  <form id="f-venta" autocomplete="off">
    <div class="form">
    <label>Fecha<input type="date" id="v-fecha" value="${esc(S.vf.fecha||today())}" required></label>
    <label>Cliente ${S.ventaClienteNuevo
      ? `<input id="v-cli-nuevo" placeholder="Nombre del cliente nuevo" required maxlength="50" value="${esc(S.vf.cliNuevo||'')}">`
      : `<span class="cli-pick"><input id="v-cli-q" type="search" placeholder="Escribí el nombre…" autocomplete="off" autocapitalize="words" enterkeyhint="done" value="${esc(S.clients[S.vf.cli]?.nombre||'')}" aria-label="Buscar cliente"><input type="hidden" id="v-cli" value="${esc(S.clients[S.vf.cli]?S.vf.cli:'')}"><span id="v-cli-list" class="cli-list" hidden></span></span>`}</label>
    <label>Medio de pago<select id="v-medio">${MEDIOS.map(m=>`<option ${S.vf.medio===m?'selected':''}>${m}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" id="v-cat" ${S.vf.cat?'checked':''}> Vino del catálogo</label>
    <label class="chk" title="El vape sale gratis y se descuentan ${puntosTxt(CANJE_BC)} puntos por cada EBCREATE, ${puntosTxt(CANJE_FB)} por cada Flavor Beast o ${puntosTxt(CANJE_IK)} por cada Ice King"><input type="checkbox" id="v-canje" ${S.vf.canje?'checked':''}> Canje con puntos <span class="sub" id="v-pts">${S.clients[S.vf.cli]?`(tiene ${puntosTxt(puntosDe(S.vf.cli).saldo)} pts)`:''}</span></label>
    <label>Descuento <span style="display:flex;gap:6px"><input id="v-desc" type="number" min="0" step="1" placeholder="0" value="${esc(S.vf.desc||'')}" aria-label="Descuento"><select id="v-desc-tipo" style="width:auto" aria-label="Tipo de descuento"><option value="$" ${S.vf.descTipo!=='%'?'selected':''}>$</option><option value="%" ${S.vf.descTipo==='%'?'selected':''}>%</option></select></span></label>
    </div>
    <div class="vlines">
      <div class="vline vhead"><span>Sabor</span><span>Cant.</span><span>Precio u.</span><span class="r">Subtotal</span><span></span></div>
      ${lines.map((l,i)=>`<div class="vline">
        <select id="vl-prod-${i}" data-vl="${i}" data-vf="prod" aria-label="Sabor ${i+1}" required><option value="">Elegí sabor…</option>${prodOpts(l.prod)}</select>
        <input id="vl-cant-${i}" data-vl="${i}" data-vf="cant" type="number" min="1" step="1" value="${esc(l.cant)}" aria-label="Cantidad ${i+1}" required>
        <input id="vl-precio-${i}" data-vl="${i}" data-vf="precio" type="number" min="0" step="1" value="${esc(l.precio)}" placeholder="$" aria-label="Precio unitario ${i+1}">
        <span class="r num" id="vl-sub-${i}">${money(lineTotal(l))}</span>
        ${lines.length>1?`<button type="button" class="btn ghost sm" data-vl-del="${i}" aria-label="Quitar sabor ${i+1}">Quitar</button>`:'<span></span>'}
      </div>`).join('')}
    </div>
    <div class="vfoot">
      <button type="button" class="btn ghost" id="vl-add" ${prods.length?'':'disabled'}>+ Agregar otro sabor</button>
      ${(()=>{const sub=lines.reduce((a,l)=>a+lineTotal(l),0); const d=descDe(sub); return `<span class="sub" id="vl-desc-txt">${d?`Subtotal ${money(sub)} · Descuento −${money(d)}`:''}</span>`;})()}
      <span class="vtotal">Total <b class="num" id="vl-total">${money((()=>{const sub=lines.reduce((a,l)=>a+lineTotal(l),0); return sub-descDe(sub);})())}</b> <span class="sub" id="vl-units">${lines.reduce((a,l)=>a+(parseInt(l.cant,10)||0),0)} u.</span></span>
      <button class="btn" type="submit" ${prods.length?'':'disabled'}>Guardar venta</button>
    </div>
  </form></section>
  <section class="panel"><div class="panel-head"><div><h2>Ventas</h2><span class="sub num">${list.length} ventas · ${money(tot)}</span></div>${periodSelect()}</div>
  ${list.length?`<div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Sabor</th><th class="r">Cant.</th><th class="r">Precio u.</th><th class="r">Total</th><th>Pago</th><th>Vendedor</th><th></th></tr></thead><tbody>
  ${list.map(v=>`<tr><td class="num">${fmtDate(v.fecha)}</td><td>${esc(clientName(v.clienteId))}</td><td>${flDot(prodName(v.productoId))}${esc(prodName(v.productoId))}${v.catalogo?' <span class="pill mid">Catálogo</span>':''}${v.canje?` <span class="pill ok">Canje −${puntosTxt(v.puntos)} pts</span>`:''}</td><td class="r num">${v.cantidad}</td><td class="r num">${money(v.precioUnit)}</td><td class="r num">${money(ventaTotal(v))}${Number(v.descuento)?`<br><span class="sub" title="Precio de lista ${money(ventaBruto(v))}">−${money(v.descuento)} desc.</span>`:''}</td><td>${esFiado(v)?'<span class="pill bad">Debe</span>':esc(v.medio||'')+(v.cobrado?' <span class="sub">(fiado, cobrado '+fmtDate(v.cobrado)+')</span>':'')}</td><td>${esc(userName(v.vendedor))}</td>
  <td class="r">${(admin||v.vendedor===S.me)? delBtn('ventas',v.id) : ''}</td></tr>`).join('')}</tbody></table></div>`:`<p class="empty">No hay ventas en este período. Cargá la primera arriba.</p>`}
  </section>`;
}

function delBtn(col,id){
  if(S.confirm===`${col}/${id}`) return `<span class="inline-confirm">¿Borrar? <button class="btn danger sm" data-del-yes="${col}/${id}">Sí</button><button class="btn ghost sm" data-del-no>No</button></span>`;
  return `<button class="btn ghost sm" data-del="${col}/${id}" aria-label="Borrar">Borrar</button>`;
}

function viewStock(){
  const admin=S.users[S.me]?.rol==='admin';
  const prods=Object.values(S.prods).sort((a,b)=>stockOf(b.id)-stockOf(a.id));
  const sold={}; Object.values(S.ventas).forEach(v=>sold[v.productoId]=(sold[v.productoId]||0)+(Number(v.cantidad)||0));
  return `
  ${admin?`<section class="panel"><div class="panel-head"><h2>Agregar sabor</h2><span class="sub">Aparece al toque en Ventas y Compras</span></div>
  <form class="form" id="f-prod" autocomplete="off">
    <label>Sabor<input id="p-sabor" required maxlength="50" placeholder="Grape Ice"></label>
    <label>Marca<select id="p-modelo">${MODELOS().map(m=>`<option value="${esc(m)}" ${m===(S.ultModelo||'Elf Bar Ice King')?'selected':''}>${esc(m)}</option>`).join('')}</select></label>
    <label>Puffs<input id="p-puffs" type="number" min="0" value="40000"></label>
    <label>Costo unitario en US$<input id="p-usd" type="number" min="0" step="0.01" placeholder="US$"></label>
    <label>o costo en pesos<input id="p-costo" type="number" min="0" placeholder="$"></label>
    <label>Precio de venta<input id="p-precio" type="number" min="0" placeholder="$"></label>
    <label>Stock inicial<input id="p-stock" type="number" min="0" value="0"></label>
    <label>Stock mínimo<input id="p-min" type="number" min="0" value="2"></label>
    <button class="btn" type="submit">Agregar</button>
  </form></section>`:''}
  ${viewPedido()}
  <section class="panel"><div class="panel-head"><h2>Stock por sabor</h2><span class="sub">Stock actual = inicial + compras − ventas</span></div>
  ${admin&&prods.length?`<div class="split note" style="color:var(--fg)"><span>Precio de venta para todos los</span><select id="pm-mod" style="width:auto">${MODELOS().map(m=>`<option>${esc(m)}</option>`).join('')}</select><input id="pm-precio" type="number" min="0" placeholder="$" style="width:110px"><button class="btn sm" data-pm-all>Aplicar</button><span class="sub">Cambia también el precio de las unidades que ya tenés en stock</span></div>`:''}
  ${admin&&prods.length?`<div class="split note" style="color:var(--fg)"><span>Costo en US$ para <b>todos</b> los sabores</span><input id="usd-all" type="number" min="0" step="0.01" placeholder="US$" style="width:110px"><button class="btn sm" data-usd-all>Aplicar</button>
    <span class="sub">${S.blue?`Se pasa a pesos con el dólar blue venta de hoy (${money(S.blue.prom)})`:(S.blueErr||'Buscando cotización del dólar…')}</span></div>`:''}
  ${prods.length?`<div class="tbl-wrap"><table><thead><tr><th>Sabor</th><th>Modelo</th><th class="r">Costo US$</th><th class="r">Costo $</th><th class="r">Precio</th><th class="r">Vendidas</th><th class="r">Stock</th><th>Por precio</th><th>Estado</th>${admin?'<th></th>':''}</tr></thead><tbody>
  ${prods.map(p=>{const s=stockOf(p.id); const st= s<=0?['Sin stock','bad']: s<=(Number(p.stockMin)||0)?['Reponer','warn']:['OK','ok'];
    return `<tr><td>${admin&&S.renProd===p.id?`<span class="split" style="flex-wrap:nowrap"><input id="ren-in" maxlength="50" value="${esc(p.sabor)}" style="width:160px" aria-label="Nuevo nombre"><button class="btn sm" data-ren-save="${p.id}">Guardar</button><button class="btn ghost sm" data-ren-cancel>Cancelar</button></span>`
      :`${flDot(p.sabor)}<b>${esc(p.sabor)}</b>${admin?` <button class="btn ghost sm" data-ren="${p.id}" aria-label="Cambiar nombre de ${esc(p.sabor)}" title="Cambiar nombre">✏️</button>`:''}`}</td><td class="sub">${admin?`<select data-mod="${p.id}" aria-label="Marca de ${esc(p.sabor)}" style="max-width:160px">${(()=>{ const ef=BC_SUF.test(p.sabor)&&!esModeloBC(p.modelo)?'EBCREATE BC PRO':(p.modelo||''); return [...new Set([...(ef?[]:['']),...MODELOS()])].map(m=>`<option value="${esc(m)}" ${m===ef?'selected':''}>${m?esc(m):'—'}</option>`).join(''); })()}</select>`:esc(p.modelo||'')} ${p.puffs?`· ${n0.format(p.puffs)} puffs`:''}</td>
    <td class="r">${admin?`<input class="num" style="width:84px;text-align:right" type="number" min="0" step="0.01" data-usd="${p.id}" value="${Number(p.costoUSD)||''}" placeholder="US$" aria-label="Costo en dólares de ${esc(p.sabor)}">`:(p.costoUSD?usd(p.costoUSD):'—')}</td>
    <td class="r">${admin?`<input class="num" style="width:96px;text-align:right" type="number" min="0" data-edit="${p.id}" data-f="costo" value="${Number(p.costo)||''}" placeholder="$" aria-label="Costo de ${esc(p.sabor)}">`:money(p.costo)}${p.costoUSD&&p.tc?`<br><span class="sub num" style="white-space:nowrap">× ${money(p.tc)}</span>`:''}</td>
    <td class="r">${admin?`<input class="num" style="width:96px;text-align:right" type="number" min="0" data-edit="${p.id}" data-f="precio" value="${Number(p.precio)||''}" placeholder="$" aria-label="Precio de ${esc(p.sabor)}">`:money(p.precio)}</td>
    <td class="r num">${sold[p.id]||0}</td><td class="r num"><b>${s}</b></td><td class="sub">${(()=>{const vs=variantsOf(p.id).filter(g=>g.restante>0); return vs.length>1? vs.map(g=>`<span style="white-space:nowrap">${g.restante} a ${money(g.precio)} <span title="costo">(c. ${money(g.costo)})</span></span>`).join('<br>') : '—';})()}</td><td><span class="pill ${st[1]}">${st[0]}</span></td>${admin?`<td class="r">${delBtn('productos',p.id)}</td>`:''}</tr>`}).join('')}
  </tbody></table></div>${admin?'<p class="sub">Si ponés el costo en US$, el costo en pesos se calcula solo con el dólar blue venta del día y queda guardada la cotización. Costo y precio de acá son los del stock inicial (y se usan de base para nuevas reposiciones). Cada reposición tiene su propio costo y precio, que se editan en Compras. Si un sabor tiene unidades a precios distintos, se ven separadas en "Por precio" y en Ventas.</p>':''}`:`<p class="empty">Todavía no hay sabores cargados.</p>`}
  </section>`;
}

function viewClientes(){
  const cs=Object.values(clientStats()).sort((a,b)=>b.unidades-a.unidades);
  const admin=S.users[S.me]?.rol==='admin';
  return `
  <section class="panel"><div class="panel-head"><h2>Nuevo cliente</h2></div>
  <form class="form" id="f-cli" autocomplete="off">
    <label>Nombre<input id="c-nombre" required maxlength="50"></label>
    <label>Teléfono (WhatsApp) / Instagram<input id="c-contacto" maxlength="60" placeholder="11 2345-6789"></label>
    <button class="btn" type="submit">Agregar cliente</button>
  </form></section>
  ${viewBulk()}
  <section class="panel">
    <details id="msg-det"><summary>Mensaje de WhatsApp que se envía</summary>
      <p class="sub" style="margin:8px 0">Se arma solo con los sabores que tienen stock en este momento.</p>
      <pre class="msg-preview">${esc(mensajeStock())}</pre>
    </details>
  </section>
  <section class="panel"><div class="panel-head"><h2>Clientes</h2><span class="sub">Promedio general: los clientes hacen pedidos cada <b>${S.freqGeneral?S.freqGeneral+' días':'—'}</b>${S.freqGeneralN?` (sale de ${S.freqGeneralN} recompras)`:''}. "Cada" y "Próxima" usan ese promedio para todos (± es el margen). Pasá el mouse por "Cada" para ver el ritmo propio de cada cliente. <b>Puntos:</b> 1 cada $${PUNTOS_CADA} pagados desde el ${fmtDate(PUNTOS_DESDE)}; con ${puntosTxt(CANJE_BC)} canjea un EBCREATE, con ${puntosTxt(CANJE_FB)} un Flavor Beast y con ${puntosTxt(CANJE_IK)} un Ice King (se carga en Ventas tildando "Canje con puntos"). Tocá WhatsApp para abrir el chat con la lista de sabores</span></div>
  ${cs.length?`<div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Contacto</th><th class="r">Compras</th><th class="r">Unid.</th><th class="r">Gastó</th><th class="r" title="1 punto cada $${PUNTOS_CADA}. Canje: ${puntosTxt(CANJE_BC)} EBCREATE · ${puntosTxt(CANJE_FB)} Flavor Beast · ${puntosTxt(CANJE_IK)} Ice King">Puntos</th><th>Sabor favorito</th><th>Última</th><th class="r">Cada</th><th>Próxima</th><th>Estado</th>${admin?'<th></th>':''}</tr></thead><tbody>
  ${cs.map(o=>{const ed=admin&&S.editCli===o.c.id; return `<tr><td>${ed?`<input id="ec-nombre" maxlength="50" value="${esc(o.c.nombre)}" style="width:140px" aria-label="Nombre">`:`<b>${esc(o.c.nombre)}</b>${o.c.cuentaUid?` <span class="pill ok" title="Tiene cuenta en el catálogo${S.cuentas?.[o.c.cuentaUid]?.email?': '+esc(S.cuentas[o.c.cuentaUid].email):''}">Cuenta</span>`:''}`}</td><td class="sub">${ed?`<input id="ec-contacto" maxlength="60" value="${esc(o.c.contacto||'')}" style="width:140px" placeholder="Teléfono / Instagram" aria-label="Contacto">`:`<span class="contact-cell">${esc(o.c.contacto||'')}${waBtn(o.c)}</span>`}</td><td class="r num">${o.compras}</td><td class="r num">${o.unidades}</td><td class="r num">${money(o.gasto)}</td><td class="r num" style="white-space:nowrap">${(()=>{const pt=puntosDe(o.c.id).saldo; return `${puntosTxt(pt)}${pt>=CANJE_IK?' <span class="pill ok">Canjea Ice King</span>':pt>=CANJE_FB?' <span class="pill ok">Canjea Flavor Beast</span>':pt>=CANJE_BC?' <span class="pill ok">Canjea EBCREATE</span>':''}`;})()}</td><td>${esc(o.fav)}</td><td class="num">${fmtDate(o.ultima)}</td><td class="r num" style="white-space:nowrap">${freqTxt(o)}</td><td class="num" style="white-space:nowrap">${fmtDate(o.proxima)} <span class="sub">${faltanTxt(o)}</span></td><td><span class="pill ${o.estado[1]}">${o.estado[0]}</span></td>${admin?`<td class="r"><span class="split" style="justify-content:flex-end;flex-wrap:nowrap">${ed?`<button class="btn sm" data-cli-save="${o.c.id}">Guardar</button><button class="btn ghost sm" data-cli-cancel>Cancelar</button>`:`<button class="btn ghost sm" data-cli-edit="${o.c.id}">Editar</button>${delBtn('clientes',o.c.id)}`}</span></td>`:''}</tr>`}).join('')}
  </tbody></table></div>`:`<p class="empty">Sin clientes todavía. También se crean solos al cargar una venta con "+ Cliente nuevo".</p>`}
  </section>`;
}

// ---------- Dólar blue (misma cotización que DolarHoy, vía dolarapi.com) ----------
const usd = v => 'US$ ' + new Intl.NumberFormat('es-AR',{maximumFractionDigits:2}).format(v||0);
async function cargarBlue(force){
  if(S.bluePend || (!force && (S.blueErr || (S.blue && Date.now()-S.blue.cargado < 10*60*1000)))) return;
  S.blueErr=null; S.bluePend=true;
  try{ const r=await fetch('https://dolarapi.com/v1/dolares/blue',{cache:'no-store'}); if(!r.ok) throw new Error(r.status);
    const d=await r.json(); const compra=Number(d.compra), venta=Number(d.venta);
    if(!(compra>0&&venta>0)) throw new Error('sin datos');
    S.blue={compra, venta, prom:Math.round(venta), fecha:d.fechaActualizacion, cargado:Date.now()};
  }catch(e){ console.error(e); S.blueErr='No se pudo traer la cotización. Escribila a mano.'; }
  S.bluePend=false; scheduleRender();
}

// ---------- Asesor financiero ----------
const ASE_DEF={margen:35, ref:32990, refBC:26990, refFB:0, redondeo:500, refModo:'min'};
const ASE_MODS=[['ik','Ice King'],['bc','EBCREATE BC Pro'],['fb','Flavor Beast']];
const MERCADO_URL='https://raw.githubusercontent.com/matipe851/control-vapes/main/precios-mercado.json';
const MERCADO_RUN='https://github.com/matipe851/control-vapes/actions/workflows/precios-mercado.yml';
async function cargarMercado(force){
  if(S.mercPend || (!force && S.mercado!==undefined)) return; S.mercPend=true;
  try{ const r=await fetch(MERCADO_URL+'?t='+Date.now(),{cache:'no-store'}); if(!r.ok) throw new Error(r.status); S.mercado=await r.json(); S.mercErr=null; }
  catch(e){ console.error(e); S.mercado=S.mercado||null; S.mercErr='No se pudieron leer los precios de mercado.'; }
  S.mercPend=false; scheduleRender();
}
const modKey = p => (esModeloFB(p?.modelo) || FB_SUF.test(p?.sabor||'')) ? 'fb' : (esModeloBC(p?.modelo) || BC_SUF.test(p?.sabor||'')) ? 'bc' : 'ik';
// precios de mercado de un modelo (el archivo viejo solo tenía Ice King arriba de todo)
const mercadoDe = mk => S.mercado?.modelos?.[mk] || (mk==='ik' && S.mercado?.minimo ? S.mercado : null);
function aseCfg(){ let c={}; try{ c=JSON.parse(ssGet('cv_asesor')||'{}')||{}; }catch(e){} const cfg={...ASE_DEF, ...c};
  cfg.manual={ik:Number(cfg.ref)||ASE_DEF.ref, bc:Number(cfg.refBC)||ASE_DEF.refBC, fb:Number(cfg.refFB)||0};
  cfg.refDe = mk => { const m=mercadoDe(mk); if(cfg.refModo!=='manual' && m?.minimo) return cfg.refModo==='prom' ? m.promedio : m.minimo; return cfg.manual[mk]; };
  return cfg; }
const redondear=(v,r)=> r>0 ? Math.round(v/r)*r : Math.round(v);
const pct = v => (v>=0?'':'−')+Math.abs(Math.round(v*100))+'%';
function asesor(){
  const cfg=aseCfg(); const t=today(); const blue=S.blue?.prom||0;
  const compras=Object.values(S.compras);
  const usdCompras=compras.filter(c=>Number(c.costoUSD)>0).sort((a,b)=>(b.creado||0)-(a.creado||0));
  const ultTc = usdCompras[0]?.tc || 0;
  const vs30=Object.values(S.ventas).filter(v=>v.fecha && daysBetween(v.fecha,t)>=0 && daysBetween(v.fecha,t)<30);
  const mods={}; const rows=[]; const tips=[];
  for(const [mk,nombre] of ASE_MODS){
    const prods=Object.values(S.prods).filter(p=>modKey(p)===mk); if(!prods.length) continue;
    const ids=new Set(prods.map(p=>p.id)); const ref=cfg.refDe(mk);
    const usdProds=prods.map(p=>Number(p.costoUSD)).filter(x=>x>0);
    const usdCm=usdCompras.filter(c=>ids.has(c.productoId));
    const usdProm = usdProds.length ? usdProds.reduce((a,b)=>a+b,0)/usdProds.length : usdCm.length ? usdCm.slice(0,10).reduce((a,c)=>a+Number(c.costoUSD),0)/Math.min(10,usdCm.length) : 0;
    const vsM=vs30.filter(v=>ids.has(v.productoId));
    const mrows=prods.map(p=>{
      const st=Math.max(0,stockOf(p.id));
      const v30=vsM.filter(v=>v.productoId===p.id).reduce((a,v)=>a+(Number(v.cantidad)||0),0);
      // última reposición (o alta del sabor): el ritmo se mide desde ahí si fue hace menos de 30 días
      const ultCompra = compras.filter(c=>c.productoId===p.id && c.fecha).map(c=>c.fecha).sort().pop() || (p.creado? new Date(p.creado).toISOString().slice(0,10) : '');
      const hace = ultCompra ? Math.max(0, daysBetween(ultCompra, t)) : null;
      const ventana = hace!=null && hace<30 ? Math.max(1, hace+1) : 30;
      const vDesde = ventana<30 ? vsM.filter(v=>v.productoId===p.id && v.fecha>=ultCompra).reduce((a,v)=>a+(Number(v.cantidad)||0),0) : v30;
      const porDia=vDesde/ventana; const dias= porDia>0 ? Math.round(st/porDia) : null;
      const recien = st>0 && hace!=null && hace<14;
      const vg=variantsOf(p.id).filter(g=>g.restante>0);
      const precio=(vg[0]&&vg[0].precio)||Number(p.precio)||0;
      const lots=lotsOf(p.id).filter(l=>l.restante>0);
      const costoHist = lots.length ? lots.reduce((a,l)=>a+l.costo*l.restante,0)/lots.reduce((a,l)=>a+l.restante,0) : (Number(p.costo)||0);
      const ultUsd = Number(p.costoUSD) || usdCm.filter(c=>c.productoId===p.id)[0]?.costoUSD || usdProm;
      const costoRepo = (ultUsd && blue) ? Math.round(ultUsd*blue) : (costoHist||Number(p.costo)||0);
      const margenHoy = precio ? (precio-costoRepo)/precio : null;
      let base = costoRepo ? costoRepo/(1-cfg.margen/100) : 0;
      let accion, motivo;
      const lento = !recien && st>0 && (vDesde===0 || (dias!=null && dias>60));
      const fuerte = v30>=2 && dias!=null && dias<21;
      if(!costoRepo){ accion='Falta costo'; motivo='Cargá el costo (en Compras) para poder calcular el precio.'; base=precio; }
      else if(lento){ base=Math.max(costoRepo*1.12, Math.min(precio||base, base)*0.9); accion='Promo'; motivo = vDesde===0 ? (ventana<30?`No se vendió desde que lo compraste hace ${hace} días y tenés ${st}.`:`No se vendió en 30 días y tenés ${st}.`) : `Tenés stock para ~${dias} días.`; }
      else if(recien){ accion='Recién comprado'; motivo = hace===0 ? `Lo compraste hoy${vDesde?` y ya vendiste ${vDesde}`:''}. Todavía es pronto para saber cómo rota.` : `Lo compraste hace ${hace} día${hace===1?'':'s'}${vDesde?` y ya vendiste ${vDesde}`:''}. Todavía es pronto para saber cómo rota.`; }
      else if(fuerte){ base=base*1.03; accion='Demanda alta'; motivo=`Se vende rápido (${v30} en 30 días).`; }
      else { accion='Normal'; motivo=v30?`Rotación normal (${v30} en 30 días).`:'Sin stock ni ventas recientes.'; }
      if(ref && !lento && base>ref*1.08 && costoRepo/(ref*1.08) < 0.85) base=ref*1.08;
      const sug = base ? redondear(base, cfg.redondeo) : 0;
      return {p, mk, st, v30, dias, hace, recien, precio, costoHist, costoRepo, ultUsd, margenHoy, sug, accion, motivo};
    });
    rows.push(...mrows);
    const conStock=mrows.filter(r=>r.st>0);
    const precios=(conStock.length?conStock:mrows).map(r=>r.precio).filter(Boolean); const cnt={}; precios.forEach(x=>cnt[x]=(cnt[x]||0)+1);
    const precioActual = Number(Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0]?.[0]) || 0;
    const costoGlobal = (usdProm && blue) ? Math.round(usdProm*blue) : (conStock.length ? Math.round(conStock.reduce((a,r)=>a+(r.costoHist||0)*r.st,0)/Math.max(1,conStock.reduce((a,r)=>a+r.st,0))) : 0);
    // sugerido: lo que pide tu margen, pero si el mercado da para más, quedate apenas debajo de la tienda más barata
    const precioCosto = costoGlobal ? redondear(costoGlobal/(1-cfg.margen/100), cfg.redondeo) : 0;
    const precioMerc = ref ? redondear(ref*0.98, cfg.redondeo) : 0;
    const porMercado = !!(precioCosto && precioMerc && precioMerc>precioCosto);
    const precioSug = porMercado ? precioMerc : precioCosto;
    const margenActual = precioActual&&costoGlobal ? (precioActual-costoGlobal)/precioActual : null;
    const margenSug = precioSug&&costoGlobal ? (precioSug-costoGlobal)/precioSug : null;
    const margenRef = ref&&costoGlobal ? (ref-costoGlobal)/ref : null;
    const difPrecio = precioActual&&precioSug ? (precioSug-precioActual)/precioActual : 0;
    const unid30 = mrows.reduce((a,r)=>a+r.v30,0);
    const lentos = mrows.filter(r=>r.accion==='Promo');
    const combo = precioActual ? redondear(precioActual*2*0.92, cfg.redondeo) : 0;
    const comboMargen = combo&&costoGlobal ? (combo-2*costoGlobal)/combo : null;
    const fact=vsM.reduce((a,v)=>a+ventaTotal(v),0), gan=vsM.reduce((a,v)=>a+ventaGanancia(v),0);
    const stock=conStock.reduce((a,r)=>a+r.st,0);
    const parado=lentos.reduce((a,r)=>a+r.st*(r.costoHist||0),0);
    const vsMercado = ref&&precioActual ? (precioActual-ref)/ref : null;
    const m=mercadoDe(mk);
    mods[mk]={mk, nombre, ref, porMercado, precioCosto, refAuto:!!(cfg.refModo!=='manual'&&m?.minimo), mercado:m, usdProm, rows:mrows, precioActual, costoGlobal, precioSug, margenActual, margenSug, margenRef, difPrecio, unid30, lentos, combo, comboMargen, fact, gan, stock, parado, vsMercado, ganUnidad: precioActual&&costoGlobal ? precioActual-costoGlobal : 0};
    // consejos de este modelo
    const P=x=>`${nombre}: ${x}`;
    if(margenActual!=null && margenActual<0.15) tips.push(['bad',P(`con el costo de reponer hoy (${money(costoGlobal)}) y tu precio de ${money(precioActual)}, ganás solo ${pct(margenActual)} por vape. Tenés que subir el precio.`)]);
    else if(difPrecio>0.03) tips.push(['warn',P(`para llegar a tu margen del ${cfg.margen}% el precio debería ser ${money(precioSug)} (hoy ${money(precioActual)}).${unid30?` Con lo que vendiste en 30 días (${unid30} u.) serían ≈${money((precioSug-precioActual)*unid30)} más de ganancia.`:''}`)]);
    else if(difPrecio<-0.03) tips.push(['ok',P(`tu precio (${money(precioActual)}) deja más margen que tu objetivo (${pct(margenActual)}).${porMercado?'':` Si querés vender más, podrías bajar a ${money(precioSug)} y seguir en ${cfg.margen}%.`}`)]);
    if(ref && precioActual){
      if(precioActual>ref*1.05) tips.push(['warn',P(`estás ${pct(vsMercado)} arriba de la tienda online más barata (${money(ref)}). Si te cuesta vender, acercate a ese precio: igual ganarías ${pct(margenRef)}.`)]);
      else if(precioActual<ref*0.95 && margenRef!=null) tips.push(['ok',P(`estás ${pct(-vsMercado)} debajo de las tiendas online (${money(ref)}). Tenés margen para subir hasta ~${money(redondear(ref*0.97,cfg.redondeo))} y seguir siendo más barato.`)]);
    }
    if(precioSug && ref && precioSug>ref*1.03) tips.push(['warn',P(`el precio que necesitás para tu margen (${money(precioSug)}) queda arriba de las tiendas online (${money(ref)}). Negociá el costo con tu proveedor o aceptá un margen menor.`)]);
    if(parado>0 && lentos.length) tips.push(['warn',P(`tenés ${money(parado)} (a costo) parados en ${lentos.map(r=>sinMarca(r.p.sabor)).join(', ')}. Ofrecé un combo de ${nombre} (2 por ${money(combo)}${comboMargen!=null?`, deja ${pct(comboMargen)}`:''}) y no compres más de esos hasta liquidarlos.`)]);
    if(!stock && unid30) tips.push(['bad',P(`te quedaste sin stock y vendiste ${unid30} en 30 días. Reponé.`)]);
  }
  // comparación entre modelos
  const mi=mods.ik, mb=mods.bc;
  if(mi&&mb&&mi.ganUnidad&&mb.ganUnidad){
    const mejor = mi.margenActual>mb.margenActual ? mi : mb, otro = mejor===mi?mb:mi;
    tips.push(['mid',`Por vape, un ${mi.nombre} te deja ${money(mi.ganUnidad)} (${pct(mi.margenActual)}) y un ${mb.nombre} ${money(mb.ganUnidad)} (${pct(mb.margenActual)}). En porcentaje rinde más el ${mejor.nombre}${mejor.ganUnidad<otro.ganUnidad?`, pero en plata por unidad gana el ${otro.nombre}`:''}.${mi.unid30+mb.unid30?` En 30 días vendiste ${mi.unid30} ${mi.nombre} y ${mb.unid30} ${mb.nombre}.`:''}`]);
  }
  // números del mes (todo junto)
  const fact=vs30.reduce((a,v)=>a+ventaTotal(v),0), gan=vs30.reduce((a,v)=>a+ventaGanancia(v),0);
  const desc=vs30.reduce((a,v)=>a+(Number(v.descuento)||0),0);
  const sinCosto=vs30.filter(v=>!Number(v.costoUnit)).length;
  const capital=rows.reduce((a,r)=>a+r.st*(r.costoHist||0),0), capitalRepo=rows.reduce((a,r)=>a+r.st*(r.costoRepo||0),0);
  const valorVenta=rows.reduce((a,r)=>a+r.st*(r.precio||0),0);
  const parado=Object.values(mods).reduce((a,m)=>a+m.parado,0);
  const deuda=totalDeuda(); const ds=deudas(); const deudaVieja=ds.filter(o=>o.dias>14).reduce((a,o)=>a+o.total,0);
  const g=[];
  if(blue && ultTc && blue>ultTc*1.01){ const sub=(blue-ultTc)/ultTc; g.push(['bad',`El dólar blue subió ${pct(sub)} desde tu última compra (${money(ultTc)} → ${money(blue)}). Reponer te sale más caro: revisá los precios.`]); }
  if(blue && ultTc && blue<ultTc*0.99) g.push(['ok',`El dólar bajó desde tu última compra (${money(ultTc)} → ${money(blue)}). Buen momento para reponer.`]);
  if(fact && desc/(fact+desc) > 0.05) g.push(['warn',`En 30 días diste ${money(desc)} en descuentos (${pct(desc/(fact+desc))} de lo que hubieras facturado). Ojo que se come el margen.`]);
  if(deudaVieja>0) g.push(['bad',`Te deben ${money(deudaVieja)} hace más de 2 semanas. Cobrá antes de seguir fiando.`]); else if(deuda>0) g.push(['mid',`Tenés ${money(deuda)} en fiado. Mandá recordatorio desde la pestaña Fiado.`]);
  if(sinCosto) g.push(['mid',`${sinCosto} venta${sinCosto>1?'s':''} del mes no tienen costo cargado: la ganancia real puede ser menor a la que ves.`]);
  if(fact && gan/fact>0 && gan/fact < cfg.margen/100 - 0.05) g.push(['warn',`Tu margen real del mes es ${pct(gan/fact)}, por debajo de tu objetivo de ${cfg.margen}%.`]);
  const allTips=[...g, ...tips];
  if(!allTips.length) allTips.push(['ok','Todo en orden: precios alineados con tu costo y tu margen objetivo.']);
  return {cfg, blue, ultTc, mods, rows, fact, gan, desc, capital, capitalRepo, valorVenta, parado, deuda, tips:allTips};
}
function textoAsesor(a){
  const L=[`Sos mi asesor financiero para un pequeño negocio de reventa de vapes en Buenos Aires: Elf Bar Ice King 40K, EBCREATE BC Pro 40K y Flavor Beast 50K. Pago la mercadería en dólares (blue). Dentro de cada modelo todos los sabores valen lo mismo, pero cada modelo tiene su precio. Analizá estos datos y decime qué precio poner a cada modelo, qué sabores comprar, cuáles liquidar (con combos) y cómo mejorar la ganancia. Sé concreto y con números.`,
  ``,`Dólar blue venta hoy: ${a.blue?money(a.blue):'s/d'} · última compra a: ${a.ultTc?money(a.ultTc):'s/d'} · margen objetivo ${a.cfg.margen}%`,
  `Últimos 30 días (todo): facturación ${money(a.fact)}, ganancia ${money(a.gan)}, descuentos ${money(a.desc)}, fiado pendiente ${money(a.deuda)}`,
  `Stock: ${money(a.capital)} a costo, ${money(a.valorVenta)} a precio de venta`];
  for(const m of Object.values(a.mods)){
    L.push(``,`== ${m.nombre} ==`,`Precio actual ${money(m.precioActual)} · costo de reponer hoy ${money(m.costoGlobal)}${m.usdProm?` (US$ ${m.usdProm.toFixed(2)})`:''} · tiendas online desde ${m.ref?money(m.ref):'s/d'}`,
      `30 días: ${m.unid30} u., facturación ${money(m.fact)}, ganancia ${money(m.gan)}`, `Sabor | stock | vendidas 30d`, ...m.rows.map(r=>`${r.p.sabor} | ${r.st} | ${r.v30}`));
  }
  return L.join('\n');
}
function viewAsesor(){
  const a=asesor(); const c=a.cfg; const M=Object.values(a.mods);
  const fecha=x=>x?new Date(x).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}):'';
  const bloque=m=>`<section class="panel"><div class="panel-head"><div><h2>Precio de venta · ${esc(m.nombre)}</h2><span class="sub">Todos los sabores de ${esc(m.nombre)} al mismo precio. Calculado con el costo de reponer hoy (US$ × blue) + tu margen objetivo</span></div></div>
    <section class="kpis">
      <div class="kpi"><span class="l">Precio actual</span><span class="v num">${m.precioActual?money(m.precioActual):'—'}</span><span class="h">${m.margenActual!=null?`margen hoy ${pct(m.margenActual)} · ${money(m.ganUnidad)} por vape`:'cargá costos'}</span></div>
      <div class="kpi"><span class="l">Costo de reponer hoy</span><span class="v num">${m.costoGlobal?money(m.costoGlobal):'—'}</span><span class="h">${m.usdProm&&a.blue?`US$ ${m.usdProm.toFixed(2)} × ${money(a.blue)}`:'según costos en pesos'}</span></div>
      <div class="kpi"><span class="l">Precio sugerido</span><span class="v num" style="color:var(--accent)">${m.precioSug?money(m.precioSug):'—'}</span><span class="h">${m.margenSug!=null?`margen ${pct(m.margenSug)}${m.difPrecio?` · ${m.difPrecio>0?'+':''}${pct(m.difPrecio)} vs hoy`:''}${m.porMercado?` · apenas debajo de la tienda más barata (tu margen pide ${money(m.precioCosto)})`:''}`:''}</span></div>
      <div class="kpi"><span class="l">Tiendas online${m.refAuto?(c.refModo==='prom'?' (promedio)':' (más barata)'):' (manual)'}</span><span class="v num">${m.ref?money(m.ref):'—'}</span><span class="h">${m.vsMercado!=null?`estás ${m.vsMercado>=0?pct(m.vsMercado)+' arriba':pct(-m.vsMercado)+' abajo'}${m.margenRef!=null?` · a ese precio ganarías ${pct(m.margenRef)}`:''}`:''}</span></div>
    </section>
    <section class="kpis">
      <div class="kpi"><span class="l">Vendidas 30 días</span><span class="v num">${m.unid30}</span><span class="h">${m.fact?`${money(m.fact)} facturados`:'sin ventas'}</span></div>
      <div class="kpi"><span class="l">Ganancia 30 días</span><span class="v num">${money(m.gan)}</span><span class="h">${m.fact?`margen real ${pct(m.gan/m.fact)}`:''}</span></div>
      <div class="kpi"><span class="l">Stock</span><span class="v num">${m.stock}</span><span class="h">${m.rows.filter(r=>r.st>0).length} sabores</span></div>
    </section>
    ${m.mercado?.tiendas?.length?`<div class="split"><span class="sub">Tiendas:</span>${m.mercado.tiendas.map(t=>`<a class="pill mid" style="text-decoration:none" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.tienda)} · ${money(t.precio)}</a>`).join('')}</div>`:`<p class="sub">Todavía no hay precios de tiendas guardados para ${esc(m.nombre)}${c.refModo!=='manual'?': se usa el precio manual de Ajustes':''}.</p>`}
    ${m.precioSug && m.precioSug!==m.precioActual?`<div class="split"><button class="btn" data-ase-all data-mod="${m.mk}" data-v="${m.precioSug}">Poner ${money(m.precioSug)} a todos los ${esc(m.nombre)}</button>${m.ref&&m.ref!==m.precioSug&&m.ref!==m.precioActual?`<button class="btn ghost" data-ase-all data-mod="${m.mk}" data-v="${m.ref}">Usar precio de mercado (${money(m.ref)})</button>`:''}</div>
    <p class="sub">Cambia el precio de todo el stock de ${esc(m.nombre)} y de sus próximas reposiciones. El catálogo se actualiza solo.</p>`:`<p class="note">El precio de ${esc(m.nombre)} ya está en el sugerido.</p>`}
  </section>`;
  return `<section class="panel"><div class="panel-head"><div><h2>Asesor financiero</h2><span class="sub">Analiza por separado Ice King, EBCREATE y Flavor Beast: costos en dólares, el blue de hoy, precios de las tiendas online, la rotación de cada sabor y tu margen objetivo.</span></div>
    <span class="sub">${a.blue?`Blue venta hoy <b>${money(a.blue)}</b>`:(S.blueErr||'Buscando cotización…')}</span></div>
    <section class="kpis">
      <div class="kpi"><span class="l">Ganancia 30 días</span><span class="v num">${money(a.gan)}</span><span class="h">${a.fact?`margen real ${pct(a.gan/a.fact)} · objetivo ${c.margen}%`:'sin ventas'}</span></div>
      <div class="kpi"><span class="l">Capital en stock</span><span class="v num">${money(a.capital)}</span><span class="h">${a.capitalRepo&&a.capitalRepo!==a.capital?`reponerlo hoy cuesta ${money(a.capitalRepo)}`:'a costo de compra'}</span></div>
      <div class="kpi"><span class="l">Si vendés todo</span><span class="v num">${money(a.valorVenta)}</span><span class="h">ganancia potencial ${money(a.valorVenta-a.capital)}</span></div>
      <div class="kpi"><span class="l">Plata parada</span><span class="v num" style="color:${a.parado?'var(--warn)':'inherit'}">${money(a.parado)}</span><span class="h">en sabores que no rotan</span></div>
    </section>
  </section>
  <section class="panel"><h2>Lo que te recomiendo</h2>
    <div style="display:grid;gap:8px">${a.tips.map(([k,txt])=>`<div class="note" style="border-left:3px solid var(--${k==='mid'?'accent':k});color:var(--fg)">${esc(txt)}</div>`).join('')}</div>
  </section>
  ${M.map(bloque).join('')}
  <section class="panel"><div class="panel-head"><div><h2>Análisis por sabor</h2><span class="sub">Qué hacer con cada uno, separado por modelo</span></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Sabor</th><th>Modelo</th><th class="r">Stock</th><th class="r">Vend. 30d</th><th class="r">Alcanza</th><th>Qué hacer</th></tr></thead><tbody>
    ${M.flatMap(m=>m.rows.slice().sort((x,y)=>y.v30-x.v30||y.st-x.st)).map(r=>{ const k = r.st===0&&r.v30?['Reponer','bad']: r.accion==='Recién comprado'?['Recién comprado','mid']: r.accion==='Promo'?['Liquidar con combo','warn']: r.accion==='Demanda alta'?['Se vende rápido','ok']: r.st===0?['Sin stock','mid']:['Normal','mid'];
      const txt = r.st===0&&r.v30? `Vendiste ${r.v30} en 30 días y no te queda: reponelo${r.v30>=5?' primero, es de los que más salen':''}.` : r.accion==='Promo'? r.motivo+' Metelo en un combo y no compres más por ahora.' : r.accion==='Demanda alta'? 'Es de los que más salen: que no te falte.' : r.motivo;
      return `<tr><td><b>${esc(sinMarca(r.p.sabor))}</b></td><td><span class="pill ${r.mk==='ik'?'ok':'mid'}">${MOD_NOM[r.mk]}</span></td><td class="r num">${r.st}</td><td class="r num">${r.v30}</td><td class="r num">${r.dias!=null&&r.st>0?r.dias+' d':'—'}</td><td><span class="pill ${k[1]}">${k[0]}</span> <span class="sub">${esc(txt)}</span></td></tr>`; }).join('')}
    </tbody></table></div>
  </section>
  <section class="panel"><h2>Ajustes del asesor</h2>
    <form class="form" id="f-ase">
      <label>Margen objetivo (%)<input type="number" id="ase-m" min="5" max="80" value="${c.margen}"></label>
      <label>Precio de mercado<select id="ase-modo"><option value="min" ${c.refModo==='min'?'selected':''}>Automático: el más barato</option><option value="prom" ${c.refModo==='prom'?'selected':''}>Automático: promedio de tiendas</option><option value="manual" ${c.refModo==='manual'?'selected':''}>Lo pongo yo</option></select></label>
      <label>Precio manual Ice King ($)<input type="number" id="ase-r" min="0" step="100" value="${c.manual.ik}"></label>
      <label>Precio manual EBCREATE ($)<input type="number" id="ase-rbc" min="0" step="100" value="${c.manual.bc}"></label>
      <label>Precio manual Flavor Beast ($)<input type="number" id="ase-rfb" min="0" step="100" value="${c.manual.fb||''}"></label>
      <label>Redondear a<select id="ase-red">${[100,500,1000].map(n=>`<option value="${n}" ${c.redondeo===n?'selected':''}>$${n}</option>`).join('')}</select></label>
      <button class="btn ghost" type="submit">Guardar ajustes</button>
    </form>
    <p class="sub">Margen = lo que te queda de cada venta sobre el precio. Los precios manuales se usan cuando elegís "Lo pongo yo" o cuando no hay precios de tiendas guardados para ese modelo.</p>
    <div class="note" style="color:var(--fg);display:grid;gap:8px">
      <div class="panel-head"><b>Precios de mercado</b><span class="sub">${S.mercado?.actualizado?`actualizado ${fecha(S.mercado.actualizado)}`:(S.mercErr||'cargando…')}</span></div>
      ${ASE_MODS.map(([mk,n])=>{ const m=mercadoDe(mk); return m?.minimo?`<span class="sub"><b>${n}:</b> más barato ${money(m.minimo)} · promedio ${money(m.promedio)} (${(m.tiendas||[]).length} tienda${(m.tiendas||[]).length===1?'':'s'})</span>`:`<span class="sub"><b>${n}:</b> sin datos todavía</span>`; }).join('')}
      <span class="sub">Se buscan solos todos los días a las 8:47. Para buscarlos ya: tocá "Buscar ahora", en GitHub tocá <b>Run workflow</b> → <b>Run workflow</b>, esperá ~1 minuto y volvé a tocar "Recargar".</span>
      <div class="split"><a class="btn ghost sm" href="${MERCADO_RUN}" target="_blank" rel="noopener" style="text-decoration:none">Buscar ahora</a><button type="button" class="btn ghost sm" data-merc-reload>Recargar</button></div>
    </div>
  </section>
  <section class="panel"><div class="panel-head"><div><h2>Análisis con Claude</h2><span class="sub">Copia un resumen de tus números para pegarlo en Claude y pedirle un análisis más profundo.</span></div>
    <div class="split"><button class="btn ghost" data-ase-copy>Copiar datos</button><a class="btn ghost" href="https://claude.ai/new" target="_blank" rel="noopener" style="text-decoration:none">Abrir Claude</a></div></div>
  </section>`;
}
async function aplicarPrecio(pid, precio){
  const b=S.db.batch(); b.update(S.db.doc('productos/'+pid),{precio});
  const vivos=new Set(lotsOf(pid).filter(l=>l.restante>0 && !l.ini).map(l=>l.id));
  Object.values(S.compras).filter(c=>c.productoId===pid && vivos.has(c.id)).forEach(c=>b.update(S.db.doc('compras/'+c.id),{precioUnit:precio}));
  await b.commit();
}


// ---------- Cambios por falla ----------
// Se guardan en "compras" con tipo:'falla'. Al registrarlo sale 1 del stock (el que le di al cliente);
// cuando el proveedor lo cambia entra 1 al stock del sabor que te dio (repuestoId).
const FALLA_EST = {pendiente:['Esperando al proveedor','warn'], repuesto:['Me lo cambió','ok'], reintegro:['Me devolvió la plata','ok'], rechazado:['No me lo cambió','bad']};
function textoProveedor(){
  const m={}; Object.values(S.fallas).filter(f=>(f.estado||'pendiente')==='pendiente').forEach(f=>{ const k=prodName(f.fallaId||f.productoId); m[k]=(m[k]||0)+(Number(f.cantidad)||1); });
  const rows=Object.entries(m).sort((a,b)=>b[1]-a[1]);
  return rows.length ? `Hola! Te paso los que vinieron fallados para cambiar:\n${rows.map(([s,n])=>`- ${n} × ${s}`).join('\n')}\nTotal: ${rows.reduce((a,r)=>a+r[1],0)}` : '';
}
function viewFallas(){
  const prods=Object.values(S.prods).sort((a,b)=>a.sabor.localeCompare(b.sabor));
  const clis=Object.values(S.clients).sort((a,b)=>String(a.nombre).localeCompare(String(b.nombre)));
  const list=Object.values(S.fallas).sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||'')||(b.creado||0)-(a.creado||0));
  const cnt=k=>list.filter(f=>(f.estado||'pendiente')===k).reduce((a,f)=>a+(Number(f.cantidad)||1),0);
  const pend=cnt('pendiente'), rep=cnt('repuesto'), rech=cnt('rechazado'), rei=cnt('reintegro');
  const reiMonto=list.filter(f=>f.estado==='reintegro').reduce((a,f)=>a+(Number(f.monto)||0),0);
  const perdida=list.filter(f=>f.estado==='rechazado').reduce((a,f)=>a+(Number(f.cantidad)||1)*(Number(S.prods[f.fallaId||f.productoId]?.costo)||0),0);
  const ff=S.ff;
  return `<section class="kpis">
    <div class="kpi"><span class="l">Esperando al proveedor</span><span class="v num">${pend}</span><span class="h">ya salieron del stock</span></div>
    <div class="kpi"><span class="l">Cambiados por el proveedor</span><span class="v num">${rep}</span><span class="h">volvieron al stock</span></div>
    <div class="kpi"><span class="l">Te devolvió la plata</span><span class="v num">${rei}</span><span class="h">${reiMonto?`${money(reiMonto)} acreditados en Cuenta`:'sin devoluciones'}</span></div>
    <div class="kpi"><span class="l">No cambiados</span><span class="v num">${rech}</span><span class="h">${perdida?`pérdida ${money(perdida)}`:'sin pérdidas'}</span></div>
  </section>
  <section class="panel"><div class="panel-head"><div><h2>Registrar cambio por falla</h2><span class="sub">El cliente te trae el que falló y le das otro sin costo: sale 1 del stock. Cuando el proveedor te lo cambia, tocás "Me lo cambió", elegís qué sabor te dio y entra al stock. Si en vez de cambiarlo te devuelve la plata, tocás "Me devolvió la plata" y se acredita en Cuenta.</span></div></div>
  <form class="form" id="f-falla" autocomplete="off">
    <label>Fecha<input type="date" id="ff-fecha" value="${esc(ff.fecha||today())}" required></label>
    <label>Cliente<select id="ff-cli"><option value="">Sin especificar</option>${clis.map(c=>`<option value="${c.id}" ${ff.cli===c.id?'selected':''}>${esc(c.nombre)}</option>`).join('')}</select></label>
    <label>Sabor que falló<select id="ff-falla" required><option value="">Elegí…</option>${prods.map(p=>`<option value="${p.id}" ${ff.falla===p.id?'selected':''}>${esc(p.sabor)}</option>`).join('')}</select></label>
    <label>Sabor que le di<select id="ff-prod"><option value="">El mismo</option>${prods.map(p=>`<option value="${p.id}" ${ff.prod===p.id?'selected':''}>${esc(p.sabor)} (stock ${stockOf(p.id)})</option>`).join('')}</select></label>
    <label>Cantidad<input type="number" id="ff-cant" min="1" value="${esc(ff.cant||'1')}" required></label>
    <label>Qué falla tenía<input type="text" id="ff-nota" maxlength="80" placeholder="Ej: no tira, pierde líquido" value="${esc(ff.nota||'')}"></label>
    <button class="btn" type="submit">Guardar cambio</button>
  </form></section>
  ${pend?`<section class="panel"><div class="panel-head"><div><h2>Para mandarle al proveedor</h2><span class="sub">Los que todavía no te cambió, agrupados por sabor</span></div><button class="btn sm" data-falla-copy>Copiar mensaje</button></div>
    <pre class="note" style="white-space:pre-wrap;margin:0;font:inherit">${esc(textoProveedor())}</pre></section>`:''}
  <section class="panel"><div class="panel-head"><div><h2>Cambios</h2><span class="sub num">${list.length} registrados</span></div></div>
  ${list.length?`<div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Falló</th><th>Le di</th><th class="r">Cant.</th><th>Falla</th><th>Estado</th><th></th><th></th></tr></thead><tbody>
  ${list.map(f=>{ const e=FALLA_EST[f.estado||'pendiente']||FALLA_EST.pendiente; const fa=f.fallaId||f.productoId;
    return `<tr><td class="num">${fmtDate(f.fecha)}</td><td>${f.clienteId?esc(clientName(f.clienteId)):'<span class="sub">—</span>'}</td><td>${flDot(prodName(fa))}${esc(prodName(fa))}</td><td>${fa===f.productoId?'<span class="sub">El mismo</span>':flDot(prodName(f.productoId))+esc(prodName(f.productoId))}</td><td class="r num">${Number(f.cantidad)||1}</td><td class="sub">${esc(f.nota||'—')}</td>
    <td><span class="pill ${e[1]}">${e[0]}</span>${f.estado==='repuesto'&&f.repuestoId&&f.repuestoId!==fa?` <span class="sub">por ${flDot(prodName(f.repuestoId))}${esc(prodName(f.repuestoId))}</span>`:''}${f.estado==='reintegro'?` <span class="sub num">${money(f.monto)}</span>`:''}${(f.estado==='repuesto'||f.estado==='reintegro')&&f.fechaRepuesto?` <span class="sub num">${fmtDate(f.fechaRepuesto)}</span>`:''}</td>
    <td class="r" style="white-space:nowrap">${S.fallaPlata===f.id?`<span class="inline-confirm">Me devolvió $ <input type="number" id="fr-monto" min="1" class="num" style="width:96px;text-align:right" value="${(Number(f.cantidad)||1)*(Number(S.prods[fa]?.costo)||0)||''}"> <button class="btn sm" data-falla-plyes="${f.id}">Guardar</button><button class="btn ghost sm" data-falla-okno>Cancelar</button></span>`:S.fallaPick===f.id?`<span class="inline-confirm">Me dio <select id="fr-sabor">${Object.values(S.prods).sort((a,b)=>a.sabor.localeCompare(b.sabor)).map(p=>`<option value="${p.id}" ${p.id===fa?'selected':''}>${esc(p.sabor)}${p.id===fa?' (el mismo)':''}</option>`).join('')}</select> <button class="btn sm" data-falla-okyes="${f.id}">Guardar</button><button class="btn ghost sm" data-falla-okno>Cancelar</button></span>`:(f.estado||'pendiente')==='pendiente'?`<button class="btn sm" data-falla-ok="${f.id}">Me lo cambió</button> <button class="btn ghost sm" data-falla-pl="${f.id}">Me devolvió la plata</button> <button class="btn ghost sm" data-falla-no="${f.id}">No me lo cambió</button>`:`<button class="btn ghost sm" data-falla-undo="${f.id}">Volver a pendiente</button>`}</td>
    <td class="r">${delBtn('compras',f.id)}</td></tr>`; }).join('')}
  </tbody></table></div>`:`<p class="empty">Todavía no registraste cambios por falla.</p>`}</section>`;
}

const tcUsado = () => Number(S.kf.tc)||S.blue?.prom||0;

function viewCompras(){
  const admin=S.users[S.me]?.rol==='admin';
  const prods=Object.values(S.prods).sort((a,b)=>a.sabor.localeCompare(b.sabor));
  const list=Object.values(S.compras).sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||'')||(b.creado||0)-(a.creado||0));
  const inv=list.reduce((a,c)=>a+(Number(c.cantidad)||0)*(Number(c.costoUnit)||0),0);
  const invUsd=list.reduce((a,c)=>a+(Number(c.cantidad)||0)*(Number(c.costoUSD)||0),0);
  if(admin && S.kf.mon!=='ARS') cargarBlue();
  return `
  <section class="panel"><div class="panel-head"><h2>Registrar reposición</h2><span class="sub">Suma al stock del sabor. Si el costo o precio es distinto, queda separado</span></div>
  ${admin?`<form class="form" id="f-compra" autocomplete="off">
    <label>Fecha<input type="date" id="k-fecha" value="${esc(S.kf.fecha||today())}" required></label>
    <label>Sabor<select id="k-prod" required><option value="">Elegí…</option>${prods.map(p=>`<option value="${p.id}" ${S.kf.prod===p.id?'selected':''}>${esc(p.sabor)}</option>`).join('')}</select></label>
    <label>Cantidad<input type="number" id="k-cant" min="1" value="${esc(S.kf.cant||'1')}" required></label>
    <label>Pagado en<select id="k-mon"><option value="USD" ${S.kf.mon!=='ARS'?'selected':''}>Dólares (US$)</option><option value="ARS" ${S.kf.mon==='ARS'?'selected':''}>Pesos ($)</option></select></label>
    ${S.kf.mon!=='ARS'
      ? `<label>Costo unitario en US$<input type="number" id="k-usd" min="0" step="0.01" placeholder="US$" value="${esc(S.kf.usd||'')}"></label>
         <label>Dólar blue (venta)<input type="number" id="k-tc" min="0" step="1" placeholder="${S.blue?S.blue.prom:'$'}" value="${esc(S.kf.tc||'')}"></label>`
      : `<label>Costo unitario<input type="number" id="k-costo" min="0" placeholder="$" value="${esc(S.kf.costo||'')}"></label>`}
    <label>Precio de venta<input type="number" id="k-precio" min="0" placeholder="$" value="${esc(S.kf.precio||'')}"></label>
    <button class="btn" type="submit">Guardar compra</button>
  </form>
  ${S.kf.mon!=='ARS'?`<div class="note" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
    <span>${S.blue?`Dólar blue hoy: compra <b>${money(S.blue.compra)}</b> · venta <b>${money(S.blue.venta)}</b> → se usa <b>${money(S.blue.prom)}</b> (venta)${S.blue.fecha?` <span class="sub">(act. ${new Date(S.blue.fecha).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})})</span>`:''}`:(S.blueErr||'Buscando cotización del dólar blue…')}
      ${Number(S.kf.usd)>0&&tcUsado()?`<br>Costo en pesos: <b class="num">${usd(Number(S.kf.usd))} × ${money(tcUsado())} = ${money(Math.round(Number(S.kf.usd)*tcUsado()))}</b> por unidad${Number(S.kf.cant)>1?` · total <b class="num">${money(Math.round(Number(S.kf.usd)*tcUsado()*Number(S.kf.cant)))}</b>`:''}`:''}</span>
    <button type="button" class="btn ghost sm" data-blue-refresh>Actualizar cotización</button></div>
    <p class="sub">La cotización que se usa es el precio de venta del dólar blue (el mismo que muestra DolarHoy). Si pagaste a otro valor, escribilo en "Dólar blue". Queda guardada en cada compra.</p>`:''}`:`<p class="note">Solo el administrador registra compras de mercadería.</p>`}</section>
  <section class="panel"><div class="panel-head"><div><h2>Compras</h2><span class="sub num">Invertido: ${money(inv)}${invUsd?` · ${usd(invUsd)} en compras en dólares`:''}</span></div></div>
  ${list.length?`<div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Sabor</th><th class="r">Cant.</th><th class="r">Costo u.</th><th class="r">Precio u.</th><th class="r">Total</th><th>Cargó</th>${admin?'<th></th>':''}</tr></thead><tbody>
  ${list.map(c=>`<tr><td class="num">${fmtDate(c.fecha)}</td><td>${flDot(prodName(c.productoId))}${esc(prodName(c.productoId))}</td><td class="r num">${c.cantidad}</td><td class="r">${admin?cInput(c,'costoUnit'):money(c.costoUnit)}${c.costoUSD?`<br><span class="sub num" style="white-space:nowrap">${usd(c.costoUSD)} × ${money(c.tc)}</span>`:''}</td><td class="r">${admin?cInput(c,'precioUnit'):money(c.precioUnit!=null?c.precioUnit:S.prods[c.productoId]?.precio)}</td><td class="r num">${money((c.cantidad||0)*(c.costoUnit||0))}</td><td>${esc(userName(c.vendedor))}</td>${admin?`<td class="r">${delBtn('compras',c.id)}</td>`:''}</tr>`).join('')}
  </tbody></table></div>`:`<p class="empty">Sin reposiciones registradas.</p>`}</section>`;
}

function cInput(c,f){ const v=c[f]!=null?c[f]:(f==='precioUnit'?S.prods[c.productoId]?.precio:''); return `<input class="num" style="width:96px;text-align:right" type="number" min="0" data-cedit="${c.id}" data-f="${f}" value="${Number(v)||''}" placeholder="$" aria-label="${f==='costoUnit'?'Costo':'Precio'}">`; }
function viewMatrix(){
  const prods=Object.values(S.prods).sort((a,b)=>a.sabor.localeCompare(b.sabor));
  const m={}; Object.values(S.ventas).forEach(v=>{ m[v.clienteId]=m[v.clienteId]||{}; m[v.clienteId][v.productoId]=(m[v.clienteId][v.productoId]||0)+(Number(v.cantidad)||0); });
  const cids=Object.keys(m).filter(id=>S.clients[id]).sort((a,b)=>clientName(a).localeCompare(clientName(b)));
  return `<section class="panel"><div class="panel-head"><h2>Clientes × sabor</h2><span class="sub">Unidades compradas de cada sabor, histórico</span></div>
  ${cids.length?`<div class="tbl-wrap"><table class="matrix"><thead><tr><th>Cliente</th>${prods.map(p=>`<th title="${esc(p.sabor)}">${esc(p.sabor)}</th>`).join('')}<th>Total</th></tr></thead><tbody>
  ${cids.map(cid=>{const row=m[cid]; const t=Object.values(row).reduce((a,b)=>a+b,0); const mx=Math.max(...Object.values(row));
    return `<tr><td><b>${esc(clientName(cid))}</b></td>${prods.map(p=>{const q=row[p.id]||0; return q?`<td class="num" style="background:color-mix(in srgb, var(--accent) ${Math.round(12+q/mx*40)}%, transparent);font-weight:${q===mx?700:500}">${q}</td>`:`<td class="z">·</td>`}).join('')}<td class="num"><b>${t}</b></td></tr>`}).join('')}
  </tbody></table></div>`:`<p class="empty">Aparece cuando haya ventas cargadas.</p>`}</section>`;
}

function viewUsuarios(){
  const us=Object.values(S.users).sort((a,b)=>(a.rol==='admin'?0:1)-(b.rol==='admin'?0:1)||(a.nombre||'').localeCompare(b.nombre||''));
  const cnt={}; Object.values(S.ventas).forEach(v=>cnt[v.vendedor]=(cnt[v.vendedor]||0)+1);
  return `<section class="panel"><div class="panel-head"><h2>Nuevo usuario</h2><span class="sub">Cada vendedor entra con su usuario y sus ventas quedan a su nombre</span></div>
  <form class="form" id="f-user" autocomplete="off">
    <label>Nombre<input id="u-nombre" required maxlength="40"></label>
    <label>Usuario<input id="u-user" required maxlength="24" autocapitalize="none"></label>
    <label>Contraseña<input id="u-pass" type="text" required minlength="6" placeholder="mínimo 6"></label>
    <label>Rol<select id="u-rol"><option value="vendedor">Vendedor</option><option value="admin">Administrador</option></select></label>
    <button class="btn" type="submit">Crear usuario</button>
  </form>
  <p class="note">Pasale al vendedor el link de la página, su usuario y su contraseña. Después la puede cambiar desde "Mi cuenta". Si das de baja a alguien, pierde el acceso al instante.</p></section>
  <section class="panel"><div class="panel-head"><h2>Usuarios</h2></div><div class="tbl-wrap"><table><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th class="r">Ventas cargadas</th><th></th></tr></thead><tbody>
  ${us.map(u=>`<tr><td><b>${esc(u.nombre)}</b></td><td class="num">${esc(u.usuario)}</td><td><span class="pill ${u.rol==='admin'?'mid':'ok'}">${u.rol==='admin'?'Administrador':'Vendedor'}</span></td><td class="r num">${cnt[u.id]||0}</td>
  <td class="r">${u.id===S.me?'<span class="sub">vos</span>':delBtn('usuarios',u.id)}</td></tr>`).join('')}
  </tbody></table></div></section>`;
}

function viewCuenta(){
  const me=S.users[S.me];
  return `<section class="panel" style="max-width:520px"><div class="panel-head"><h2>Mi cuenta</h2><span class="sub">Usuario: <b>${esc(me?.usuario)}</b></span></div>
  <form class="form" id="f-pass" autocomplete="off" style="grid-template-columns:1fr">
    <label>Contraseña actual<input id="pw-old" type="password" required autocomplete="current-password"></label>
    <label>Contraseña nueva<input id="pw-new" type="password" required minlength="6" autocomplete="new-password"></label>
    <button class="btn" type="submit">Cambiar contraseña</button>
  </form></section>
  ${me?.rol==='admin'?`<section class="panel" style="max-width:520px"><div class="panel-head"><div><h2>Backup</h2><span class="sub">Descargá una copia de todo en Excel: ventas, compras, clientes, stock, movimientos de la cuenta y visitas al catálogo.</span></div></div>
    <button class="btn" id="btn-backup" type="button">Descargar backup en Excel</button>
    <p class="sub" style="margin:0">${(()=>{ const t=Number(me?.ultimoBackup)||0; if(!t) return 'Todavía no descargaste ningún backup.'; const d=Math.floor((Date.now()-t)/86400000); return `Último backup: ${new Date(t).toLocaleDateString('es-AR')}${d>=7?` (hace ${d} días, conviene bajar uno nuevo)`:''}.`; })()} Guardalo en tu Drive o mandátelo por mail.</p>
  </section>`:''}
`;
}

// ---------- backup en Excel ----------
function loadXLSX(){ if(window.XLSX) return Promise.resolve(window.XLSX); return new Promise((ok,bad)=>{ const sc=document.createElement('script'); sc.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; sc.onload=()=>ok(window.XLSX); sc.onerror=()=>bad(new Error('xlsx')); document.head.appendChild(sc); }); }
async function hacerBackup(btn){
  btn.disabled=true; const txt=btn.textContent; btn.textContent='Armando el archivo…';
  try{
    const X=await loadXLSX(); const wb=X.utils.book_new();
    const add=(nombre, filas)=>{ const ws=X.utils.json_to_sheet(filas.length?filas:[{'(vacío)':''}]); X.utils.book_append_sheet(wb, ws, nombre); };
    const byFecha=(a,b)=>String(a.fecha||'').localeCompare(String(b.fecha||''));
    add('Ventas', Object.values(S.ventas).sort(byFecha).map(v=>({Fecha:v.fecha, Cliente:clientName(v.clienteId), Sabor:prodName(v.productoId), Cantidad:Number(v.cantidad)||0, 'Precio unitario':Number(v.precioUnit)||0, Descuento:Number(v.descuento)||0, Total:ventaTotal(v), 'Costo unitario':Number(v.costoUnit)||0, Ganancia:ventaGanancia(v), 'Medio de pago':v.medio||'', 'Debe (fiado)':esFiado(v)?'Sí':'', 'Cobrado el':v.cobrado||'', 'Vino del catálogo':v.catalogo?'Sí':'', Vendedor:userName(v.vendedor), Pedido:v.pedidoId||''})));
    add('Compras', Object.values(S.compras).sort(byFecha).map(c=>({Fecha:c.fecha, Sabor:prodName(c.productoId), Cantidad:Number(c.cantidad)||0, 'Costo unitario $':Number(c.costoUnit)||0, 'Costo unitario US$':Number(c.costoUSD)||'', 'Dólar usado':Number(c.tc)||'', 'Precio de venta':Number(c.precioUnit)||'', 'Total $':(Number(c.cantidad)||0)*(Number(c.costoUnit)||0), Cargó:userName(c.vendedor)})));
    add('Cambios por falla', Object.values(S.fallas).sort(byFecha).map(f=>({Fecha:f.fecha, Cliente:f.clienteId?clientName(f.clienteId):'', 'Sabor que falló':prodName(f.fallaId||f.productoId), 'Sabor entregado':prodName(f.productoId), Cantidad:Number(f.cantidad)||1, Falla:f.nota||'', Estado:(FALLA_EST[f.estado||'pendiente']||FALLA_EST.pendiente)[0], 'Plata devuelta':f.estado==='reintegro'?Number(f.monto)||0:'', 'Sabor que dio el proveedor':f.estado==='repuesto'?prodName(f.repuestoId||f.fallaId||f.productoId):'', 'Fecha cambio proveedor':f.fechaRepuesto||''})));
    add('Clientes', Object.values(S.clients).sort((a,b)=>String(a.nombre).localeCompare(String(b.nombre))).map(c=>({Nombre:c.nombre, Contacto:c.contacto||'', 'Alta':c.creado?new Date(c.creado).toLocaleDateString('es-AR'):''})));
    add('Stock', Object.values(S.prods).sort((a,b)=>String(a.sabor).localeCompare(String(b.sabor))).map(p=>({Sabor:p.sabor, Modelo:p.modelo||'', Puffs:Number(p.puffs)||'', 'Stock actual':stockOf(p.id), 'Stock inicial':Number(p.stockInicial)||0, 'Stock mínimo':Number(p.stockMin)||0, 'Costo $':Number(p.costo)||0, 'Costo US$':Number(p.costoUSD)||'', 'Precio':Number(p.precio)||0})));
    const sc=saldoCuenta();
    add('Cuenta', [ ...(sc?[{Fecha:sc.desde, Tipo:'Saldo anterior', Detalle:'', Monto:sc.inicial}]:[]), ...movsCuenta().slice().reverse().map(m=>({Fecha:m.fecha, Tipo:movTipo(m), Detalle:m.concepto||'', Monto:movSigno(m)*(Number(m.monto)||0)})) ]);
    add('Visitas catálogo', Object.entries(S.stats||{}).sort((a,b)=>a[0].localeCompare(b[0])).map(([d,o])=>({Fecha:d, Visitas:Number(o.visitas)||0, 'Personas nuevas':Number(o.nuevos)||0, 'Tocaron Pedir':Number(o.pedidos)||0})));
    X.writeFile(wb, `Backup Control Vapes ${today()}.xlsx`);
    S.db.doc('usuarios/'+S.me).update({ultimoBackup:Date.now()}).catch(()=>{});
    toast('Backup descargado');
  }catch(e){ console.error(e); toast('No se pudo armar el backup. Probá de nuevo.'); }
  btn.disabled=false; btn.textContent=txt;
}

function viewCaja(){
  const sc=saldoCuenta(); const desde=sc?.desde||primeraVenta(); const mf=S.mf||{};
  const movs=movsCuenta();
  // historial: cobros + movimientos, con saldo acumulado
  let rows=[];
  if(sc){
    Object.values(S.ventas).filter(v=>!esFiado(v)&&CUENTA_MEDIOS.includes(v.medio)&&(ventaFechaCobro(v)||'')>=sc.desde)
      .forEach(v=>rows.push({fecha:ventaFechaCobro(v), creado:v.creado||0, det:`Venta · ${clientName(v.clienteId)} · ${prodName(v.productoId)}${v.cobrado?' (fiado cobrado)':''}`, tipo:v.medio, monto:ventaTotal(v)}));
    movs.filter(m=>(m.fecha||'')>=sc.desde).forEach(m=>rows.push({fecha:m.fecha, creado:m.creado||0, det:m.concepto||'', tipo:movTipo(m), monto:movSigno(m)*(Number(m.monto)||0), mov:m}));
    rows.sort((a,b)=>(a.fecha||'').localeCompare(b.fecha||'')||a.creado-b.creado);
    let run=sc.inicial; rows.forEach(r=>{ run+=r.monto; r.saldo=run; }); rows.reverse();
  }
  const opt=(arr,sel)=>arr.map(t=>`<option ${sel===t?'selected':''}>${t}</option>`).join('');
  return `<div class="panel-head"><div><h2 class="page-title">Cuenta</h2><span class="sub">Saldo de Mercado Pago / transferencias: suma sola las ventas cobradas por esos medios y resta lo que cargues acá.</span></div></div>
  ${sc?`<section class="kpis">
    <div class="kpi"><span class="l">Saldo en cuenta</span><span class="v num">${money(sc.total)}</span><span class="h">Al día de hoy</span></div>
    <div class="kpi"><span class="l">Saldo anterior</span><span class="v num">${money(sc.inicial)}</span><span class="h">Antes del ${fmtDate(sc.desde)}</span></div>
    <div class="kpi"><span class="l">Cobros de ventas</span><span class="v num" style="color:var(--ok,inherit)">+${money(sc.cobros)}</span><span class="h">Mercado Pago y Transferencia</span></div>
    <div class="kpi"><span class="l">Salidas</span><span class="v num" style="color:${sc.salidas?'var(--bad)':'inherit'}">−${money(sc.salidas)}</span><span class="h">${sc.entradas?`Entradas extra +${money(sc.entradas)}`:'Gastos, envíos, comisiones…'}</span></div>
    <div class="kpi"><span class="l">Ganancia dividida</span><span class="v num">${money(sc.ganancia)}</span><span class="h">Lo que retiraste para vos · no cuenta como salida</span></div>
  </section>`:''}
  <div class="grid2">
  <section class="panel"><div class="panel-head"><div><h2>Cargar movimiento</h2><span class="sub">Plata que sale o entra a la cuenta y no es una venta</span></div></div>
    ${sc?`<form class="form" id="f-mov" autocomplete="off" style="grid-template-columns:1fr 1fr">
      <label>Fecha<input id="m-fecha" type="date" required value="${mf.fecha||today()}"></label>
      <label>Tipo<select id="m-tipo"><optgroup label="Retiro para mí">${opt([MOV_GANANCIA],mf.tipo||MOV_GANANCIA)}</optgroup><optgroup label="Sale de la cuenta">${opt(MOV_SALIDAS,mf.tipo)}</optgroup><optgroup label="Entra a la cuenta">${opt(MOV_ENTRADAS,mf.tipo)}</optgroup></select></label>
      <label>Monto<input id="m-monto" type="number" min="1" step="1" required placeholder="$"></label>
      <label>Detalle<input id="m-concepto" type="text" maxlength="80" placeholder="Opcional"></label>
      <button class="btn" type="submit" style="grid-column:1/-1">Guardar movimiento</button>
    </form>`:`<p class="empty">Primero cargá el saldo de la cuenta (al costado).</p>`}
  </section>
  <section class="panel"><div class="panel-head"><div><h2>Ajustar saldo</h2><span class="sub">Si no coincide con lo que ves en la cuenta, poné el saldo real</span></div></div>
    <form class="form" id="f-saldo" autocomplete="off" style="grid-template-columns:1fr 1fr">
      <label>Saldo real en la cuenta hoy<input id="sc-real" type="number" min="0" step="1" required placeholder="Ej: 908000" value="${sc?sc.total:''}"></label>
      <label>Contar desde<input id="sc-desde" type="date" required value="${desde}"></label>
      <button class="btn ghost" type="submit" style="grid-column:1/-1">Guardar saldo</button>
    </form>
    <p class="note">Recalcula el saldo anterior restando los cobros y movimientos desde esa fecha. El efectivo y las compras no se tocan.</p>
  </section>
  </div>
  ${sc?`<section class="panel"><div class="panel-head"><h2>Movimientos</h2><span class="sub">${rows.length} desde el ${fmtDate(sc.desde)}</span></div>
    ${rows.length?`<div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Detalle</th><th>Tipo</th><th class="r">Monto</th><th class="r">Saldo</th><th></th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td class="num">${fmtDate(r.fecha)}</td><td>${esc(r.det)||'<span class="sub">—</span>'}</td><td>${esc(r.tipo)}</td><td class="r num" style="color:${r.tipo===MOV_GANANCIA?'inherit':r.monto<0?'var(--bad)':'inherit'}">${r.monto<0?'−':'+'}${money(Math.abs(r.monto))}</td><td class="r num">${money(r.saldo)}</td>
      <td class="r">${r.mov?(S.confirm==='mov/'+r.mov.id?`<span class="inline-confirm">¿Borrar? <button class="btn danger sm" data-mov-del-yes="${r.mov.id}">Sí</button><button class="btn ghost sm" data-del-no>No</button></span>`:`<button class="btn ghost sm" data-mov-del="${r.mov.id}">Borrar</button>`):''}</td></tr>`).join('')}
    <tr><td class="num">${fmtDate(sc.desde)}</td><td><b>Saldo anterior</b></td><td></td><td></td><td class="r num"><b>${money(sc.inicial)}</b></td><td></td></tr>
    </tbody></table></div>`:`<p class="empty">Sin movimientos todavía.</p>`}</section>`:''}`;
}

// ---------- events ----------
const SEED=[['Grape Ice',19,3],['Blue Razz Ice',7,2],['Straw Watermelon',7,2],['Watermelon Ice',5,2],['Strawberry Ice',5,2],['Mango Magic',3,2],['Peach',2,2],['Cranberry Pineapple Juice',1,2],['Miami Mint',1,2],['Sour Dragon Fruit',1,2]];
function authErrMsg(err){
  const c=err?.code||'';
  if(c.includes('invalid-credential')||c.includes('wrong-password')||c.includes('user-not-found')||c.includes('invalid-login')) return 'Usuario o contraseña incorrectos.';
  if(c.includes('too-many-requests')) return 'Demasiados intentos. Esperá unos minutos.';
  if(c.includes('weak-password')) return 'La contraseña tiene que tener al menos 6 caracteres.';
  if(c.includes('email-already-in-use')) return 'Ese usuario ya existe.';
  if(c.includes('network')) return 'Sin conexión. Revisá internet.';
  console.error(err); return 'No se pudo completar. Probá de nuevo.';
}
function bindAuth(){
  const fs=document.getElementById('f-setup');
  if(fs) fs.onsubmit=async e=>{ e.preventDefault();
    const nombre=document.getElementById('s-nombre').value.trim(); const u=normUser(document.getElementById('s-user').value); const p=document.getElementById('s-pass').value;
    if(!u){ S.authErr='Usuario inválido: usá letras y números.'; return render(); }
    const btn=fs.querySelector('button'); btn.disabled=true;
    try{
      S.settingUp=true;
      const cred=await S.auth.createUserWithEmailAndPassword(toEmail(u), p);
      const uid=cred.user.uid; const b=S.db.batch();
      b.set(S.db.doc('usuarios/'+uid), {usuario:u, nombre, rol:'admin', creado:Date.now()});
      b.set(S.db.doc('config/admin'), {uid, creado:Date.now()});
      await b.commit();
      const pb=S.db.batch(); const now=Date.now();
      SEED.forEach(([sabor,stock,min])=>pb.set(S.db.collection('productos').doc(), {sabor, modelo:'Elf Bar Ice King', puffs:40000, costo:0, precio:0, stockInicial:stock, stockMin:min, creado:now}));
      await pb.commit();
      S.adminExists=true; S.settingUp=false; S.authErr=''; startData(uid); toast('Cuenta creada');
    } catch(err){ S.settingUp=false; S.authErr = err?.code==='permission-denied' ? 'Ya existe un administrador. Iniciá sesión.' : authErrMsg(err); if(S.auth.currentUser && err?.code==='permission-denied') S.auth.signOut(); render(); }
  };
  const fl=document.getElementById('f-login');
  if(fl) fl.onsubmit=async e=>{ e.preventDefault();
    const u=normUser(document.getElementById('l-user').value); const p=document.getElementById('l-pass').value;
    const btn=fl.querySelector('button'); btn.disabled=true;
    try{ await S.auth.signInWithEmailAndPassword(toEmail(u), p); S.authErr=''; }
    catch(err){ S.authErr=authErrMsg(err); render(); const el=document.getElementById('l-user'); if(el) el.value=u; }
  };
}
function writeErr(err){
  const c=err?.code||'';
  if(c==='permission-denied') return 'No tenés permiso para hacer eso.';
  if(c==='sin-blue') return 'Falta la cotización del dólar. Probá en unos segundos.';
  if(c==='unavailable') return 'Sin conexión: se va a guardar cuando vuelva internet.';
  return 'No se pudo guardar. Probá de nuevo.';
}
async function save(fn, ok){ try{ await fn(); if(ok) toast(ok); } catch(err){ console.error(err); toast(writeErr(err)); } }

function bindApp(){
  bindLogout();
  const q=(sel,fn)=>document.querySelectorAll(sel).forEach(fn);
  q('[data-bulk-c]',cb=>cb.onchange=()=>{ S.bulkSel=S.bulkSel||new Set(); cb.checked?S.bulkSel.add(cb.dataset.bulkC):S.bulkSel.delete(cb.dataset.bulkC); render(); });
  q('[data-bulk-all]',b=>b.onclick=()=>{ S.bulkSel=new Set(conTel().map(c=>c.id)); render(); });
  q('[data-bulk-pc]',b=>b.onclick=()=>{ S.bulkSel=new Set(paraContactarIds()); render(); });
  q('[data-bulk-none]',b=>b.onclick=()=>{ S.bulkSel=new Set(); render(); });
  q('[data-bulk-go]',b=>b.onclick=()=>startBulk([...(S.bulkSel||[])]));
  q('[data-bulk-msg]',b=>b.onclick=()=>{ S.bulkMsg=b.dataset.bulkMsg; render(); });
  q('[data-so-remind]',b=>b.onclick=()=>startBulk(conTel().map(c=>c.id),'sorteo'));
  q('[data-so-remind-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(sorteoRecordatorio()); toast('Mensaje copiado'); }catch(e){ toast('No se pudo copiar'); } });
  q('[data-bulk-pc-go]',b=>b.onclick=()=>startBulk(paraContactarIds(),'stock'));
  q('[data-bulk-next]',a=>a.onclick=()=>{ setTimeout(()=>{ if(S.bulk){ S.bulk.i++; render(); } },400); });
  q('[data-bulk-skip]',b=>b.onclick=()=>{ S.bulk.i++; render(); });
  q('[data-bulk-end]',b=>b.onclick=()=>{ S.bulk=null; S.bulkSel=null; render(); });
  q('[data-bulk-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(mensajeBulk()); toast('Mensaje copiado'); }catch(e){ toast('No se pudo copiar'); } });
  const cm=document.getElementById('cobro-medio'); if(cm) cm.onchange=()=>{ S.cobroMedio=cm.value; };
  q('[data-cobrar]',b=>b.onclick=()=>{ S.confirm='cobrar/'+b.dataset.cobrar; render(); });
  q('[data-cobrar-yes]',b=>b.onclick=async()=>{ const cid=b.dataset.cobrarYes; S.confirm=null; const vs=Object.values(S.ventas).filter(v=>v.clienteId===cid&&esFiado(v));
    await save(async()=>{ const bt=S.db.batch(); vs.forEach(v=>bt.update(S.db.doc('ventas/'+v.id),{medio:S.cobroMedio, fiado:true, cobrado:today(), cobradoPor:S.me})); await bt.commit(); }, `Cobrado: ${money(vs.reduce((a,v)=>a+ventaTotal(v),0))} de ${clientName(cid)}`); render(); });
  q('[data-cobrar-v]',b=>b.onclick=()=>{ const v=S.ventas[b.dataset.cobrarV]; save(()=>S.db.doc('ventas/'+v.id).update({medio:S.cobroMedio, fiado:true, cobrado:today(), cobradoPor:S.me}), `Cobrado ${money(ventaTotal(v))} en ${S.cobroMedio}`); });
  const ps=document.getElementById('ped-sem'); if(ps) ps.onchange=()=>{ S.pedSem=Number(ps.value)||2; ssSet('cv_pedsem',String(S.pedSem)); render(); };
  q('[data-ped-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(textoPedido(pedido())); toast('Pedido copiado'); }catch(e){ toast('No se pudo copiar'); } });

  const fso=document.getElementById('f-sorteo');
  if(fso) fso.onsubmit=e=>{ e.preventDefault();
    save(()=>S.db.doc('catalogo/sorteo').set({activo:document.getElementById('so-act').checked, premio:document.getElementById('so-premio').value.trim()||'un Elf Bar Ice King', fecha:document.getElementById('so-fecha').value||'', minimo:Math.min(20,Math.max(1,parseInt(document.getElementById('so-min').value,10)||2)), actualizado:Date.now()},{merge:true}), 'Sorteo guardado'); };
  q('[data-so-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(sorteoLink()); toast('Link copiado'); }catch(e){ toast('No se pudo copiar'); } });
  q('[data-so-draw]',b=>b.onclick=()=>{ const ok=sorteoRows().filter(r=>r.ok); if(!ok.length) return;
    const tot=ok.reduce((a,r)=>a+r.trajo,0); const x=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*tot; let acc=0, win=ok[ok.length-1];
    for(const r of ok){ acc+=r.trajo; if(x<acc){ win=r; break; } }
    const g={id:win.p.id, nombre:win.p.nombre, tel:win.p.tel, fecha:Date.now(), chances:win.trajo, total:tot};
    S.ganador=g; render(); save(()=>S.db.doc('catalogo/sorteo').set({ganador:g},{merge:true}), `Ganó ${win.p.nombre}`); });
  q('[data-so-reset]',b=>b.onclick=()=>{ S.ganador=null; save(()=>S.db.doc('catalogo/sorteo').set({ganador:firebase.firestore.FieldValue.delete()},{merge:true}), 'Ganador borrado'); });
  q('[data-so-del]',b=>b.onclick=()=>{ S.confirm='so-del/'+b.dataset.soDel; render(); });
  q('[data-so-del-no]',b=>b.onclick=()=>{ S.confirm=null; render(); });
  q('[data-so-del-yes]',b=>b.onclick=()=>{ const id=b.dataset.soDelYes; S.confirm=null; save(()=>S.db.doc('sorteo/'+id).delete(), 'Quitado del sorteo'); });
  const fra=document.getElementById('f-raspa');
  if(fra) fra.onsubmit=e=>{ e.preventDefault(); const n=Math.min(50,Math.max(0,parseInt(document.getElementById('ra-n').value,10)||0)); const vence=document.getElementById('ra-vence').value||'';
    crearRaspa(n, vence, document.getElementById('ra-quienes').value==='part'); };
  q('[data-rb-go]',b=>b.onclick=()=>{ S.rbulk={ids:raspaList().filter(r=>waNumber(r.tel)).map(r=>r.id), i:0}; render(); });
  q('[data-rb-next]',a=>a.onclick=()=>{ setTimeout(()=>{ if(S.rbulk){ S.rbulk.i++; render(); } },400); });
  q('[data-rb-skip]',b=>b.onclick=()=>{ S.rbulk.i++; render(); });
  q('[data-rb-end]',b=>b.onclick=()=>{ S.rbulk=null; render(); });
  q('[data-ra-canje]',b=>b.onclick=()=>{ const r=S.raspa[b.dataset.raCanje]; save(()=>S.db.doc('raspa/'+r.id).update({canjeado:true, canjeadoEn:Date.now()}), `Canjeado: ${r.codigo} de ${r.nombre}`); });
  const fcj=document.getElementById('f-canje');
  if(fcj) fcj.onsubmit=e=>{ e.preventDefault(); const k=document.getElementById('ra-cod').value.trim().toUpperCase().replace(/\s/g,''); const r=raspaList().find(x=>x.codigo&&(x.codigo===k||x.codigo.replace('-','')===k.replace('-','')));
    if(!r) return toast('Ese código no existe');
    if(!r.raspado) return toast(`${r.nombre} todavía no raspó su tarjeta`);
    if(r.canjeado) return toast(`Ese código ya se usó el ${fechaTs(r.canjeadoEn)}`);
    if(r.vence && today()>r.vence) return toast(`El código venció el ${fechaCorta(r.vence)}`);
    save(()=>S.db.doc('raspa/'+r.id).update({canjeado:true, canjeadoEn:Date.now()}), `Válido ✔ 10% OFF para ${r.nombre}. Marcado como usado`); };
  q('[data-ra-reset]',b=>b.onclick=()=>{ S.confirm='ra-reset'; render(); });
  q('[data-ra-reset-no]',b=>b.onclick=()=>{ S.confirm=null; render(); });
  q('[data-ra-reset-yes]',b=>b.onclick=()=>{ S.confirm=null; save(async()=>{ const bt=S.db.batch(); raspaList().forEach(r=>bt.delete(S.db.doc('raspa/'+r.id))); bt.delete(S.db.doc('catalogo/raspa')); await bt.commit(); }, 'Tarjetas borradas'); });
  q('[data-cat-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(catalogoURL()); toast('Link copiado'); }catch(e){ toast('No se pudo copiar'); } });
  const fcat=document.getElementById('f-cat');
  if(fcat) fcat.onsubmit=e=>{ e.preventDefault(); const txt=document.getElementById('cat-tel').value.trim(); const num=waNumber(txt);
    if(!num) return toast('Ese número no parece un celular válido');
    save(()=>S.db.doc('catalogo/actual').set({telefono:num, telefonoTxt:txt, titulo:document.getElementById('cat-tit').value.trim()||MSG_HEADER, promo:document.getElementById('cat-promo').value.trim(), promoBC:document.getElementById('cat-promo-bc').value.trim(), promoFB:document.getElementById('cat-promo-fb').value.trim(), entrega:document.getElementById('cat-entrega').value.trim(), alias:document.getElementById('cat-alias').value.trim().replace(/\s+/g,''), mpLink:(v=>/^https:\/\/\S+$/.test(v)?v:'')(document.getElementById('cat-mplink').value.trim()), activo:document.getElementById('cat-act').checked, ...itemsPorMarca(), actualizado:Date.now()},{merge:true}), 'Catálogo publicado'); };
  if(S.tab==='asesor'){ cargarBlue(); cargarMercado(); }
  q('[data-ase-all]',b=>b.onclick=async()=>{ const v=Number(b.dataset.v); if(!(v>0)) return; const mk=b.dataset.mod; const ids=Object.values(S.prods).filter(p=>!mk||modKey(p)===mk).map(p=>p.id);
    await save(async()=>{ for(const id of ids) await aplicarPrecio(id, v); }, `Precio ${money(v)} aplicado a ${ids.length} sabores${mk?` de ${MOD_NOM[mk]}`:''}`); });
  q('[data-ase-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(textoAsesor(asesor())); toast('Datos copiados: pegalos en Claude'); }catch(e){ toast('No se pudo copiar'); } });
  const fase=document.getElementById('f-ase'); if(fase) fase.onsubmit=e=>{ e.preventDefault();
    ssSet('cv_asesor', JSON.stringify({margen:Math.min(80,Math.max(5,Number(document.getElementById('ase-m').value)||35)), ref:Number(document.getElementById('ase-r').value)||ASE_DEF.ref, refBC:Number(document.getElementById('ase-rbc').value)||ASE_DEF.refBC, refFB:Number(document.getElementById('ase-rfb').value)||0, refModo:document.getElementById('ase-modo').value, redondeo:Number(document.getElementById('ase-red').value)||500})); toast('Ajustes guardados'); render(); };
  q('[data-merc-reload]',b=>b.onclick=()=>{ toast('Buscando precios guardados…'); cargarMercado(true); });
  q('[data-cli-goedit]',b=>b.onclick=()=>{ S.tab='clientes'; ssSet('cv_tab','clientes'); S.editCli=b.dataset.cliGoedit; render(); document.getElementById('ec-contacto')?.focus(); });
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{ S.tab=b.dataset.tab; S.confirm=null; S.editCli=null; ssSet('cv_tab',S.tab); render(); window.scrollTo(0,0); });
  const per=document.getElementById('period'); if(per) per.onchange=()=>{ S.period=per.value; ssSet('cv_period',S.period); render(); };
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ S.confirm=b.dataset.del; render(); });
  document.querySelectorAll('[data-del-no]').forEach(b=>b.onclick=()=>{ S.confirm=null; render(); });
  document.querySelectorAll('[data-del-yes]').forEach(b=>b.onclick=()=>{ const path=b.dataset.delYes; S.confirm=null; const fl=path.startsWith('compras/')&&S.fallas[path.slice(8)];
    if(fl?.movId){ const bt=S.db.batch(); bt.delete(S.db.doc(path)); bt.update(S.db.doc('usuarios/'+cuentaOwner().id), {['cuentaMovs.'+fl.movId]:firebase.firestore.FieldValue.delete()}); return save(()=>bt.commit(),'Borrado (y su devolución en Cuenta)'); }
    save(()=>S.db.doc(path).delete(),'Borrado'); });

  // buscador de clientes: escribís el nombre y elegís de la lista
  const vcq=document.getElementById('v-cli-q'), vcli=document.getElementById('v-cli'), vcl=document.getElementById('v-cli-list');
  if(vcq){
    const norm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    const todos=()=>Object.values(S.clients).sort((a,b)=>a.nombre.localeCompare(b.nombre));
    const pick=c=>{ S.vf.cli=c.id; vcli.value=c.id; vcq.value=c.nombre; vcl.hidden=true; vcq.blur(); const vp=document.getElementById('v-pts'); if(vp) vp.textContent=`(tiene ${puntosTxt(puntosDe(c.id).saldo)} pts)`; };
    const nuevo=()=>{ S.ventaClienteNuevo=true; S.vf.cli=''; S.vf.cliNuevo=vcq.value.trim(); render(); document.getElementById('v-cli-nuevo')?.focus(); };
    const show=()=>{ const ws=norm(vcq.value).split(/\s+/).filter(Boolean);
      const hits=todos().filter(c=>{ const n=norm(c.nombre); return ws.every(w=>n.includes(w)); });
      vcl.innerHTML=hits.slice(0,30).map(c=>`<button type="button" data-cid="${esc(c.id)}">${esc(c.nombre)}</button>`).join('')
        +(hits.length?'':'<span class="cli-none">No hay clientes con ese nombre</span>')
        +`<button type="button" class="cli-new" data-cnew>+ Cliente nuevo${vcq.value.trim()?` "${esc(vcq.value.trim())}"`:''}</button>`;
      vcl.hidden=false;
      vcl.querySelectorAll('[data-cid]').forEach(b=>b.onclick=()=>pick(S.clients[b.dataset.cid]));
      vcl.querySelector('[data-cnew]').onclick=nuevo; };
    vcl.onpointerdown=e=>e.preventDefault();   // que tocar la lista no cierre el teclado antes de elegir
    vcq.onfocus=()=>{ vcq.select(); show(); };
    vcq.oninput=()=>{ S.vf.cli=''; vcli.value=''; show(); };
    vcq.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); const b=vcl.querySelector('[data-cid]'); if(b) b.click(); } else if(e.key==='Escape'){ vcl.hidden=true; } };
    vcq.onblur=()=>setTimeout(()=>{ vcl.hidden=true; if(!vcli.value){ const m=todos().find(c=>norm(c.nombre)===norm(vcq.value.trim())); if(m) pick(m); } },150);
  }
  const vcn=document.getElementById('v-cli-nuevo'); if(vcn) vcn.oninput=()=>S.vf.cliNuevo=vcn.value;
  const vfe=document.getElementById('v-fecha'); if(vfe) vfe.onchange=()=>S.vf.fecha=vfe.value;
  const vme=document.getElementById('v-medio'); if(vme) vme.onchange=()=>S.vf.medio=vme.value;
  const vcat=document.getElementById('v-cat'); if(vcat) vcat.onchange=()=>S.vf.cat=vcat.checked;
  const vcj=document.getElementById('v-canje'); if(vcj) vcj.onchange=()=>S.vf.canje=vcj.checked;
  const vde=document.getElementById('v-desc'); if(vde) vde.oninput=()=>{ S.vf.desc=vde.value; refreshTotals(); };
  const vdt=document.getElementById('v-desc-tipo'); if(vdt) vdt.onchange=()=>{ S.vf.descTipo=vdt.value; refreshTotals(); };
  const refreshTotals=()=>{ S.vLines.forEach((l,i)=>{ const el=document.getElementById('vl-sub-'+i); if(el) el.textContent=money(lineTotal(l)); });
    const sub=S.vLines.reduce((a,l)=>a+lineTotal(l),0); const dd=descDe(sub);
    const t=document.getElementById('vl-total'); if(t) t.textContent=money(sub-dd);
    const dt=document.getElementById('vl-desc-txt'); if(dt) dt.textContent = dd?`Subtotal ${money(sub)} · Descuento −${money(dd)}`:'';
    const u=document.getElementById('vl-units'); if(u) u.textContent=S.vLines.reduce((a,l)=>a+(parseInt(l.cant,10)||0),0)+' u.'; };
  document.querySelectorAll('[data-vl]').forEach(el=>{ const i=+el.dataset.vl, f=el.dataset.vf;
    if(f==='prod') el.onchange=()=>{ const l=S.vLines[i]; l.prod=el.value; const [pid,key]=el.value.split('::'); const g=variantsOf(pid).find(x=>x.key===key);
      l.precio = g&&g.precio ? String(g.precio) : ''; const pr=document.querySelector(`[data-vl="${i}"][data-vf="precio"]`); if(pr) pr.value=l.precio; refreshTotals(); };
    else el.oninput=()=>{ S.vLines[i][f]=el.value; refreshTotals(); };
  });
  document.querySelectorAll('[data-vl-del]').forEach(b=>b.onclick=()=>{ S.vLines.splice(+b.dataset.vlDel,1); render(); });
  const vadd=document.getElementById('vl-add');
  if(vadd) vadd.onclick=()=>{ S.vLines.push(newLine()); render(); const ss=document.querySelectorAll('[data-vf="prod"]'); ss[ss.length-1]?.focus(); };
  const fv=document.getElementById('f-venta');
  if(fv) fv.onsubmit=async e=>{ e.preventDefault();
    const fecha=document.getElementById('v-fecha').value; const medio=document.getElementById('v-medio').value; const deCat=!!document.getElementById('v-cat')?.checked;
    const items=[]; const need={};
    for(const l of S.vLines){ if(!l.prod) continue;
      const [pid,vkey]=l.prod.split('::'); const vg=variantsOf(pid).find(x=>x.key===vkey); const cant=parseInt(l.cant,10);
      if(!vg) return toast(`Elegí de nuevo ${prodName(pid)}`);
      if(!(cant>0)) return toast(`Poné la cantidad de ${prodName(pid)}`);
      need[l.prod]=(need[l.prod]||0)+cant;
      if(need[l.prod]>vg.restante) return toast(`Solo hay ${vg.restante} de ${prodName(pid)} a ${money(vg.precio)}`);
      items.push({pid, vg, cant, precio:l.precio!==''?(Number(l.precio)||0):(vg.precio||0)});
    }
    if(!items.length) return toast('Elegí al menos un sabor');
    let cid;
    if(S.ventaClienteNuevo){ const nombre=document.getElementById('v-cli-nuevo').value.trim(); if(!nombre) return toast('Escribí el nombre del cliente');
      const ex=Object.values(S.clients).find(c=>c.nombre.toLowerCase()===nombre.toLowerCase());
      if(ex) cid=ex.id; else { try{ const ref=await S.db.collection('clientes').add({nombre, contacto:'', creado:Date.now(), creadoPor:S.me}); cid=ref.id; }catch(err){ return toast(writeErr(err)); } }
    } else { cid=document.getElementById('v-cli').value; if(!cid){ const t=(document.getElementById('v-cli-q')?.value||'').trim().toLowerCase(); cid=Object.values(S.clients).find(c=>c.nombre.toLowerCase()===t)?.id||''; } if(!cid) return toast('Elegí un cliente de la lista'); }
    const esCanje=!!document.getElementById('v-canje')?.checked;
    if(esCanje){
      if(S.ventaClienteNuevo) return toast('El canje es solo para clientes que ya tienen puntos');
      const nec=items.reduce((a,x)=>a+x.cant*canjeCosto(x.pid),0); const tiene=puntosDe(cid).saldo;
      if(nec>tiene) return toast(`${clientName(cid)} tiene ${puntosTxt(tiene)} puntos y el canje necesita ${puntosTxt(nec)}`);
    }
    const btn=fv.querySelector('button[type=submit]'); btn.disabled=true;
    const now=Date.now(); const pedidoId = items.length>1 ? S.db.collection('ventas').doc().id : null;
    const units=items.reduce((a,x)=>a+x.cant,0);
    const subT=items.reduce((a,x)=>a+x.cant*x.precio,0); const descT=esCanje? subT : descDe(subT);
    // reparte el descuento entre los sabores, proporcional a cada subtotal
    let resto=descT; items.forEach((x,k)=>{ const part = k===items.length-1 ? resto : Math.round(descT*(x.cant*x.precio)/(subT||1)); x.desc=Math.min(part, x.cant*x.precio); resto-=x.desc; });
    let ok=false;
    await save(async()=>{ const b=S.db.batch();
      items.forEach((x,k)=>{ const lote=x.vg.lots.find(l=>l.restante>0)||x.vg.lots[0];
        const d={fecha, clienteId:cid, productoId:x.pid, cantidad:x.cant, precioUnit:x.precio, costoUnit:x.vg.costo, loteId:lote.id, medio, vendedor:S.me, creado:now+k};
        if(x.desc>0) d.descuento=x.desc;
        if(esCanje){ d.canje=true; d.puntos=x.cant*canjeCosto(x.pid); }
        if(deCat) d.catalogo=true;
        if(pedidoId) d.pedidoId=pedidoId; b.set(S.db.collection('ventas').doc(), d); });
      await b.commit(); ok=true; },
      esCanje ? `Canje guardado: ${units} u. para ${clientName(cid)} (−${puntosTxt(items.reduce((a,x)=>a+x.cant*canjeCosto(x.pid),0))} pts)` : (items.length>1 ? `Venta guardada: ${items.length} sabores, ${units} u. para ${clientName(cid)}` : `Venta guardada: ${items[0].cant} × ${prodName(items[0].pid)}`) + (descT?` (descuento ${money(descT)})`:'') + (puntosVenta({fecha, medio, cantidad:1, precioUnit:subT-descT})?` · +${puntosTxt(Math.floor((subT-descT)/PUNTOS_CADA))} pts`:''));
    if(ok){ S.ventaClienteNuevo=false; S.vLines=[newLine()]; S.vf={fecha, medio}; }
    render();
  };

  const fp=document.getElementById('f-prod');
  if(fp) fp.onsubmit=e=>{ e.preventDefault(); const v=id=>document.getElementById(id).value;
    const modelo=v('p-modelo').trim(); const sabor=nombreConModelo(v('p-sabor').trim(), modelo); if(!sabor) return; S.ultModelo=modelo;
    if(Object.values(S.prods).some(p=>p.sabor.toLowerCase()===sabor.toLowerCase())) return toast('Ese sabor ya existe');
    const pu=Number(v('p-usd'))||0; const bl=S.blue?.prom||0;
    if(pu && !bl) return toast('Todavía no cargó la cotización del dólar. Probá en unos segundos');
    const extraU = pu ? {costoUSD:pu, tc:bl} : {};
    save(()=>S.db.collection('productos').add({sabor, modelo, puffs:Number(v('p-puffs'))||0, costo: pu? Math.round(pu*bl) : (Number(v('p-costo'))||0), ...extraU, precio:Number(v('p-precio'))||0, stockInicial:Number(v('p-stock'))||0, stockMin:Number(v('p-min'))||0, creado:Date.now()}), 'Sabor agregado'); };
  if(S.tab==='stock') cargarBlue();
  q('[data-ren]',b=>b.onclick=()=>{ S.renProd=b.dataset.ren; render(); const i=document.getElementById('ren-in'); if(i){ i.focus(); i.select(); } });
  q('[data-ren-cancel]',b=>b.onclick=()=>{ S.renProd=null; render(); });
  q('[data-mod]',sel=>sel.onchange=()=>{ const id=sel.dataset.mod, p=S.prods[id]; if(!p) return; const modelo=sel.value; const nuevo=nombreConModelo(p.sabor, modelo);
    if(nuevo!==p.sabor && Object.values(S.prods).some(o=>o.id!==id && o.sabor.toLowerCase()===nuevo.toLowerCase())){ toast('Ya hay un sabor con ese nombre en esa marca'); return render(); }
    save(()=>S.db.doc('productos/'+id).update({modelo, sabor:nuevo}), `${nuevo} ahora es ${modelo}`); });
  const renSave=id=>{ const nuevo=(document.getElementById('ren-in')?.value||'').trim(); const viejo=S.prods[id]?.sabor;
    if(!nuevo) return toast('Escribí un nombre'); if(nuevo===viejo){ S.renProd=null; return render(); }
    if(Object.values(S.prods).some(p=>p.id!==id && p.sabor.toLowerCase()===nuevo.toLowerCase())) return toast('Ya hay un sabor con ese nombre');
    S.renProd=null; document.activeElement?.blur(); save(()=>S.db.doc('productos/'+id).update({sabor:nuevo}), `"${viejo}" ahora es "${nuevo}" en toda la planilla`); render(); };
  q('[data-ren-save]',b=>b.onclick=()=>renSave(b.dataset.renSave));
  const rin=document.getElementById('ren-in'); if(rin) rin.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); renSave(S.renProd); } else if(e.key==='Escape'){ S.renProd=null; render(); } };
  const setUsd=async(ids,u)=>{ const bl=S.blue?.prom||0; if(!bl) throw Object.assign(new Error('sin cotización'),{code:'sin-blue'});
    const b=S.db.batch(); ids.forEach(id=>b.update(S.db.doc('productos/'+id),{costoUSD:u, costo:Math.round(u*bl), tc:bl})); await b.commit(); };
  q('[data-usd]',inp=>inp.onchange=()=>{ const id=inp.dataset.usd, u=Number(inp.value)||0; if(!(u>0)) return; if(Number(S.prods[id]?.costoUSD)===u) return;
    if(!S.blue) return toast('Todavía no cargó la cotización del dólar');
    save(()=>setUsd([id],u), `${prodName(id)}: ${usd(u)} = ${money(Math.round(u*S.blue.prom))}`); });
  q('[data-pm-all]',b=>b.onclick=async()=>{ const m=document.getElementById('pm-mod').value, v=Number(document.getElementById('pm-precio').value)||0; if(!(v>0)) return toast('Poné el precio');
    const esBCm=esModeloBC(m); const ids=Object.values(S.prods).filter(p=>(p.modelo||'')===m || (esBCm && !p.modelo && BC_SUF.test(p.sabor))).map(p=>p.id); if(!ids.length) return toast('No hay sabores de ese modelo');
    await save(async()=>{ for(const id of ids) await aplicarPrecio(id, v); }, `Precio ${money(v)} aplicado a ${ids.length} sabores de ${m}`); });
  q('[data-usd-all]',b=>b.onclick=()=>{ const u=Number(document.getElementById('usd-all').value)||0; if(!(u>0)) return toast('Poné el costo en dólares');
    if(!S.blue) return toast('Todavía no cargó la cotización del dólar'); const ids=Object.keys(S.prods);
    save(()=>setUsd(ids,u), `Costo ${usd(u)} (${money(Math.round(u*S.blue.prom))}) en los ${ids.length} sabores`); });
  document.querySelectorAll('[data-edit]').forEach(inp=>inp.onchange=()=>{ const id=inp.dataset.edit, f=inp.dataset.f; const val=Number(inp.value)||0;
    if((Number(S.prods[id]?.[f])||0)===val) return; save(()=>S.db.doc('productos/'+id).update({[f]:val}), f==='costo'?'Costo actualizado':'Precio actualizado'); });

  document.querySelectorAll('[data-cli-edit]').forEach(b=>b.onclick=()=>{ S.editCli=b.dataset.cliEdit; S.confirm=null; render(); document.getElementById('ec-nombre')?.focus(); });
  document.querySelectorAll('[data-cli-cancel]').forEach(b=>b.onclick=()=>{ S.editCli=null; render(); });
  const saveCli=async id=>{ const nombre=document.getElementById('ec-nombre').value.trim(); const contacto=document.getElementById('ec-contacto').value.trim();
    if(!nombre) return toast('El nombre no puede quedar vacío');
    if(Object.values(S.clients).some(c=>c.id!==id && c.nombre.toLowerCase()===nombre.toLowerCase())) return toast('Ya existe un cliente con ese nombre');
    const c=S.clients[id]; if(c && c.nombre===nombre && (c.contacto||'')===contacto){ S.editCli=null; return render(); }
    S.editCli=null; document.activeElement?.blur(); await save(()=>S.db.doc('clientes/'+id).update({nombre, contacto, editado:Date.now(), editadoPor:S.me}), 'Cliente actualizado'); render(); };
  document.querySelectorAll('[data-cli-save]').forEach(b=>b.onclick=()=>saveCli(b.dataset.cliSave));
  ['ec-nombre','ec-contacto'].forEach(id=>{ const el=document.getElementById(id); if(el) el.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); saveCli(S.editCli); } else if(e.key==='Escape'){ S.editCli=null; render(); } }; });

  const fc=document.getElementById('f-cli');
  if(fc) fc.onsubmit=e=>{ e.preventDefault(); const nombre=document.getElementById('c-nombre').value.trim(); if(!nombre) return;
    if(Object.values(S.clients).some(c=>c.nombre.toLowerCase()===nombre.toLowerCase())) return toast('Ya existe un cliente con ese nombre');
    save(()=>S.db.collection('clientes').add({nombre, contacto:document.getElementById('c-contacto').value.trim(), creado:Date.now(), creadoPor:S.me}), 'Cliente agregado'); };

  const fF=document.getElementById('f-falla');
  if(fF) fF.onsubmit=e=>{ e.preventDefault(); const g=id=>document.getElementById(id).value;
    const fa=g('ff-falla'), pid=g('ff-prod')||fa, cant=parseInt(g('ff-cant'),10);
    if(!fa||!(cant>0)) return toast('Elegí el sabor que falló');
    const d={tipo:'falla', fecha:g('ff-fecha')||today(), productoId:pid, fallaId:fa, cantidad:cant, estado:'pendiente', nota:g('ff-nota').trim().slice(0,80), vendedor:S.me, creado:Date.now()};
    if(g('ff-cli')) d.clienteId=g('ff-cli');
    save(()=>S.db.collection('compras').add(d).then(()=>{ S.ff={fecha:S.ff.fecha}; render(); }), `Cambio guardado · salió 1 de ${prodName(pid)}`); };
  [['ff-fecha','fecha'],['ff-cli','cli'],['ff-falla','falla'],['ff-prod','prod'],['ff-cant','cant'],['ff-nota','nota']].forEach(([id,k])=>{ const el=document.getElementById(id); if(el) el[el.tagName==='SELECT'?'onchange':'oninput']=()=>{ S.ff[k]=el.value; }; });
  q('[data-falla-ok]',b=>b.onclick=()=>{ S.fallaPick=b.dataset.fallaOk; S.fallaPlata=null; render(); });
  q('[data-falla-pl]',b=>b.onclick=()=>{ S.fallaPlata=b.dataset.fallaPl; S.fallaPick=null; render(); });
  q('[data-falla-okno]',b=>b.onclick=()=>{ S.fallaPick=null; S.fallaPlata=null; render(); });
  q('[data-falla-plyes]',b=>b.onclick=()=>{ const id=b.dataset.fallaPlyes, f=S.fallas[id]; const monto=Number(document.getElementById('fr-monto')?.value);
    if(!f) return; if(!(monto>0)) return toast('Poné cuánto te devolvió'); S.fallaPlata=null;
    const movId=S.db.collection('_').doc().id, fecha=today(); const bt=S.db.batch();
    bt.update(S.db.doc('compras/'+id), {estado:'reintegro', fechaRepuesto:fecha, monto, movId, repuestoId:null});
    bt.update(S.db.doc('usuarios/'+cuentaOwner().id), {['cuentaMovs.'+movId]:{fecha, tipo:MOV_DEVOL, monto, concepto:`Falla ${prodName(f.fallaId||f.productoId)}${f.clienteId?' · '+clientName(f.clienteId):''}`, por:S.me, creado:Date.now(), fallaId:id}});
    save(()=>bt.commit(), `Listo, ${money(monto)} acreditados en Cuenta`); });
  q('[data-falla-okyes]',b=>b.onclick=()=>{ const id=b.dataset.fallaOkyes, rid=document.getElementById('fr-sabor')?.value; S.fallaPick=null;
    save(()=>S.db.doc('compras/'+id).update({estado:'repuesto', fechaRepuesto:today(), repuestoId:rid||null}), `Listo, sumé 1 de ${prodName(rid)} al stock`); });
  // Si tenía una devolución en plata, también se saca de Cuenta
  const fallaSet=(id,data,ok)=>{ const f=S.fallas[id]; const bt=S.db.batch(); bt.update(S.db.doc('compras/'+id), {...data, fechaRepuesto:null, repuestoId:null, monto:null, movId:null});
    if(f?.movId) bt.update(S.db.doc('usuarios/'+cuentaOwner().id), {['cuentaMovs.'+f.movId]:firebase.firestore.FieldValue.delete()}); save(()=>bt.commit(), ok); };
  q('[data-falla-no]',b=>b.onclick=()=>fallaSet(b.dataset.fallaNo,{estado:'rechazado'},'Marcado como no cambiado'));
  q('[data-falla-undo]',b=>b.onclick=()=>fallaSet(b.dataset.fallaUndo,{estado:'pendiente'},S.fallas[b.dataset.fallaUndo]?.movId?'Volvió a pendiente y se sacó la plata de Cuenta':'Volvió a pendiente'));
  q('[data-falla-copy]',b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(textoProveedor()); toast('Mensaje copiado'); }catch(e){ toast('No se pudo copiar'); } });

  const fk=document.getElementById('f-compra');
  if(fk) fk.onsubmit=e=>{ e.preventDefault(); const pid=document.getElementById('k-prod').value; const cant=parseInt(document.getElementById('k-cant').value,10);
    if(!pid||!(cant>0)) return toast('Elegí sabor y cantidad');
    const p=S.prods[pid]; const kp=document.getElementById('k-precio').value; const enUsd=S.kf.mon!=='ARS';
    const kc=enUsd?'':document.getElementById('k-costo').value;
    let costo=kc!==''?Number(kc)||0:Number(p?.costo)||0; const precio=kp!==''?Number(kp)||0:Number(p?.precio)||0;
    const extra={};
    if(enUsd){ const u=Number(document.getElementById('k-usd').value)||0; const tc=tcUsado();
      if(!(u>0)) return toast('Poné el costo en dólares'); if(!(tc>0)) return toast('Falta la cotización del dólar');
      costo=Math.round(u*tc); Object.assign(extra,{moneda:'USD', costoUSD:u, tc, tcFuente: Number(S.kf.tc)?'manual':'blue venta (DolarHoy)'}); }
    const otros=variantsOf(pid).filter(g=>g.restante>0&&(g.costo!==costo||g.precio!==precio));
    save(()=>S.db.collection('compras').add({fecha:document.getElementById('k-fecha').value, productoId:pid, cantidad:cant, costoUnit:costo, precioUnit:precio, ...extra, vendedor:S.me, creado:Date.now()}).then(()=>{ S.kf={mon:S.kf.mon, tc:S.kf.tc, fecha:S.kf.fecha}; render(); }),
      `Sumadas ${cant} de ${prodName(pid)}`+(otros.length?' · quedan separadas por tener otro costo/precio':'')); };
  const kprod=document.getElementById('k-prod');
  if(kprod) kprod.onchange=()=>{ S.kf.prod=kprod.value; const ls=lotsOf(kprod.value); const last=ls[ls.length-1]; if(!last) return;
    const lastC=Object.values(S.compras).filter(c=>c.productoId===kprod.value&&c.costoUSD).sort((a,b)=>(b.creado||0)-(a.creado||0))[0];
    if(last.precio) S.kf.precio=String(last.precio);
    if(S.kf.mon==='ARS'){ if(last.costo) S.kf.costo=String(last.costo); } else if(Number(S.prods[kprod.value]?.costoUSD)) S.kf.usd=String(S.prods[kprod.value].costoUSD); else if(lastC) S.kf.usd=String(lastC.costoUSD);
    render(); };
  [['k-fecha','fecha'],['k-cant','cant'],['k-usd','usd'],['k-tc','tc'],['k-costo','costo'],['k-precio','precio']].forEach(([id,k])=>{ const el=document.getElementById(id); if(el) el.oninput=()=>{ S.kf[k]=el.value;
    if(k==='usd'||k==='tc'||k==='cant'){ clearTimeout(S._kt); S._kt=setTimeout(()=>{ const a=document.activeElement?.id, pos=document.activeElement?.selectionStart; render(); const e2=document.getElementById(a); if(e2){ e2.focus(); } },500); } }; });
  const kmon=document.getElementById('k-mon'); if(kmon) kmon.onchange=()=>{ S.kf.mon=kmon.value; ssSet('cv_kmon',kmon.value); render(); };
  q('[data-blue-refresh]',b=>b.onclick=()=>{ S.kf.tc=''; cargarBlue(true); toast('Actualizando cotización…'); });
  document.querySelectorAll('[data-cedit]').forEach(inp=>inp.onchange=()=>{ const id=inp.dataset.cedit, f=inp.dataset.f; const val=Number(inp.value)||0;
    if(S.compras[id] && S.compras[id][f]!=null && (Number(S.compras[id][f])||0)===val) return;
    save(()=>S.db.doc('compras/'+id).update({[f]:val}), f==='costoUnit'?'Costo actualizado':'Precio actualizado'); });

  const fu=document.getElementById('f-user');
  if(fu) fu.onsubmit=async e=>{ e.preventDefault(); const u=normUser(document.getElementById('u-user').value);
    if(!u) return toast('Usuario inválido: usá letras y números');
    if(Object.values(S.users).some(x=>x.usuario===u)) return toast('Ese usuario ya existe');
    const btn=fu.querySelector('button'); btn.disabled=true;
    try{
      const sec = firebase.apps.find(a=>a.name==='secundaria') || firebase.initializeApp(window.FIREBASE_CONFIG,'secundaria');
      const cred = await sec.auth().createUserWithEmailAndPassword(toEmail(u), document.getElementById('u-pass').value);
      const uid=cred.user.uid; await sec.auth().signOut();
      await S.db.doc('usuarios/'+uid).set({usuario:u, nombre:document.getElementById('u-nombre').value.trim(), rol:document.getElementById('u-rol').value, creado:Date.now()});
      toast(`Usuario ${u} creado`); fu.reset();
    } catch(err){ toast(err?.code?.startsWith('auth/')?authErrMsg(err):writeErr(err)); }
    btn.disabled=false;
  };
  const fsc=document.getElementById('f-saldo');
  if(fsc) fsc.onsubmit=e=>{ e.preventDefault();
    const real=Number(document.getElementById('sc-real').value); const desde=document.getElementById('sc-desde').value;
    if(!(real>=0) || !desde) return toast('Completá el saldo y la fecha');
    const inicial=real-cobrosCuenta(desde)-movsNeto(desde);
    save(()=>S.db.doc('usuarios/'+cuentaOwner().id).update({cuenta:{saldoInicial:inicial, desde, actualizado:Date.now()}}), `Saldo guardado: ${money(real)} (anterior ${money(inicial)})`);
  };
  const fmov=document.getElementById('f-mov');
  if(fmov) fmov.onsubmit=e=>{ e.preventDefault();
    const fecha=document.getElementById('m-fecha').value, tipo=document.getElementById('m-tipo').value, monto=Number(document.getElementById('m-monto').value), concepto=document.getElementById('m-concepto').value.trim();
    if(!fecha||!(monto>0)) return toast('Completá fecha y monto');
    const id=S.db.collection('_').doc().id; S.mf={fecha, tipo};
    save(()=>S.db.doc('usuarios/'+cuentaOwner().id).update({['cuentaMovs.'+id]:{fecha, tipo, monto, concepto, por:S.me, creado:Date.now()}}), `${tipo===MOV_GANANCIA?'Ganancia dividida':MOV_ENTRADAS.includes(tipo)?'Entrada':'Salida'} de ${money(monto)} guardada`);
  };
  document.querySelectorAll('[data-mov-del]').forEach(b=>b.onclick=()=>{ S.confirm='mov/'+b.dataset.movDel; render(); });
  document.querySelectorAll('[data-mov-del-yes]').forEach(b=>b.onclick=()=>{ const id=b.dataset.movDelYes; S.confirm=null;
    save(()=>S.db.doc('usuarios/'+cuentaOwner().id).update({['cuentaMovs.'+id]:firebase.firestore.FieldValue.delete()}), 'Movimiento borrado'); });
  q('[data-dm]',b=>{ const ver=()=>{ const s=diasMes(), o=document.getElementById('dm-txt'); if(s&&o) o.textContent=diaMesTxt(s.dias[b.dataset.dm-1]); document.querySelectorAll('.dm.sel').forEach(x=>x.classList.remove('sel')); b.classList.add('sel'); }; b.onclick=ver; b.onmouseenter=ver; });
  document.querySelectorAll('[data-goto-cuenta]').forEach(a=>a.onclick=e=>{ e.preventDefault(); S.tab='caja'; ssSet('cv_tab','caja'); render(); window.scrollTo(0,0); });
  const bbk=document.getElementById('btn-backup'); if(bbk) bbk.onclick=()=>hacerBackup(bbk);
  const fpw=document.getElementById('f-pass');
  if(fpw) fpw.onsubmit=async e=>{ e.preventDefault();
    const user=S.auth.currentUser; const oldp=document.getElementById('pw-old').value, newp=document.getElementById('pw-new').value;
    try{ const cred=firebase.auth.EmailAuthProvider.credential(user.email, oldp); await user.reauthenticateWithCredential(cred); await user.updatePassword(newp); fpw.reset(); toast('Contraseña cambiada'); }
    catch(err){ toast(authErrMsg(err)); }
  };
}
// ---------- boot ----------
let rTimer=null; const scheduleRender=()=>{ if(rTimer) return; rTimer=requestAnimationFrame(()=>{ rTimer=null;
  // don't wipe a form someone is typing in
  const a=document.activeElement; if(S.me && a && (a.tagName==='SELECT' || a.id==='v-cli-q' || (a.tagName==='INPUT' && a.value && a.type!=='date'))){ pending=true; return; }  // un <select> abierto se cierra si se redibuja la pantalla (celular)
  render(); }); };
let pending=false;
document.addEventListener('focusout',()=>{ if(pending){ pending=false; setTimeout(()=>{ const a=document.activeElement; if(!(a && (a.tagName==='INPUT'||a.tagName==='SELECT'))) render(); else pending=true; },0);} });

let unsubs=[];
function sub(col, key){
  unsubs.push(S.db.collection(col).onSnapshot(snap=>{
    const m={}, fl={}; snap.docs.forEach(d=>{ const o={id:d.id, ...d.data()}; if(col==='compras' && o.tipo==='falla') fl[d.id]=o; else m[d.id]=o; });
    S[key]=m; if(col==='compras') S.fallas=fl; S.ready[col]=true; scheduleRender(); if(col==='ventas'||col==='clientes') syncCuentasPronto();
  }, err=>{ console.error(col, err); S.ready[col]=true; if(err.code==='permission-denied'){ scheduleRender(); } else toast('Se cortó la conexión. Recargá la página.'); }));
}
function stopData(){ unsubs.forEach(u=>u()); unsubs=[]; Object.keys(S.ready).forEach(k=>S.ready[k]=false); S.users={};S.prods={};S.clients={};S.ventas={};S.compras={};S.fallas={}; S.cuentas=null; S.ruleta=null; S.telefonos=null; }
function startData(uid){
  stopData(); S.me=uid;
  // usuarios first: the other reads only work once this person has a user record
  unsubs.push(S.db.collection('usuarios').onSnapshot(snap=>{
    const m={}; snap.docs.forEach(d=>{ m[d.id]={id:d.id, ...d.data()}; }); S.users=m;
    const first=!S.ready.usuarios; S.ready.usuarios=true;
    if(first && m[uid]){ sub('productos','prods'); sub('clientes','clients'); sub('ventas','ventas'); sub('compras','compras');
      unsubs.push(S.db.doc('catalogo/actual').onSnapshot(d=>{ S.catalogo=d.exists?d.data():null; S.catReady=true; S.catErr=null; scheduleRender(); }, err=>{ S.catErr=err.code||'error'; S.catReady=true; scheduleRender(); }));
      if(m[uid].rol==='admin'){
        unsubs.push(S.db.collection('sorteo').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>o[d.id]={id:d.id,...d.data()}); S.sorteo=o; S.sorteoReady=true; S.sorteoErr=null; scheduleRender(); }, err=>{ console.error('sorteo',err); S.sorteoErr=err.code||'error'; S.sorteoReady=true; scheduleRender(); }));
        unsubs.push(S.db.collectionGroup('visitas').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>{ const pid=d.ref.parent.parent?.id; if(!pid) return; (o[pid]=o[pid]||{})[d.id]=d.data().t||0; }); S.sorteoVis=o; scheduleRender(); }, err=>{ console.error('visitas',err); }));
        unsubs.push(S.db.collection('raspa').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>o[d.id]={id:d.id,...d.data()}); S.raspa=o; S.raspaErr=null; scheduleRender(); }, err=>{ console.error('raspa',err); S.raspaErr=err.code||'error'; scheduleRender(); }));
        unsubs.push(S.db.doc('catalogo/raspa').onSnapshot(d=>{ S.raspaCfg=d.exists?d.data():null; scheduleRender(); }, err=>{ console.error('raspa cfg',err); }));
        unsubs.push(S.db.doc('catalogo/sorteo').onSnapshot(d=>{ S.sorteoCfg=d.exists?d.data():null; scheduleRender(); }, err=>{ console.error('sorteo cfg',err); }));
        unsubs.push(S.db.collection('telefonos').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>o[d.id]=d.data()); S.telefonos=o; syncCuentasPronto(); }, err=>{ console.error('telefonos',err); }));
        unsubs.push(S.db.collection('ruleta').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>o[d.id]=d.data()); S.ruleta=o; scheduleRender(); }, err=>{ console.error('ruleta',err); }));
        unsubs.push(S.db.collection('cuentas').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>o[d.id]={id:d.id,...d.data()}); S.cuentas=o; scheduleRender(); syncCuentasPronto(); }, err=>{ console.error('cuentas',err); }));
      }
      if(m[uid].rol==='admin') unsubs.push(S.db.collection('stats').onSnapshot(snap=>{ const o={}; snap.docs.forEach(d=>o[d.id]=d.data()); S.stats=o; scheduleRender(); }, err=>{ console.error('stats',err); S.stats=null; })); }
    scheduleRender();
  }, err=>{ S.ready.usuarios=true; S.users={}; scheduleRender(); }));
  render();
}

(async()=>{
  const cfg=window.FIREBASE_CONFIG;
  if(!window.firebase || !cfg || !cfg.apiKey || String(cfg.apiKey).includes('PEGAR')){
    $app.innerHTML=screen('Falta configurar Firebase: pegá tu configuración en el archivo <b>config.js</b> (ver README).'); return;
  }
  firebase.initializeApp(cfg);
  S.auth=firebase.auth(); S.db=firebase.firestore();
  try{ S.db.enablePersistence({synchronizeTabs:true}).catch(()=>{}); }catch(e){}
  try{ const d=await S.db.doc('config/admin').get(); S.adminExists=d.exists; }
  catch(err){ console.error(err); $app.innerHTML=screen('No se pudo conectar con la base de datos. Revisá config.js y las reglas de Firestore.'); return; }
  S.auth.onAuthStateChanged(user=>{
    S.authChecked=true;
    if(S.settingUp) return;
    if(user){ if(S.me!==user.uid) startData(user.uid); else render(); }
    else { stopData(); S.me=null; render(); }
  });
})();
})();
