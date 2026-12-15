/* Gestão de Postagens: calendário editorial, controle do dia e ficha de cada post.
   Telas: #/mes/AAAA-MM · #/meses/AAAA · #/dia/AAAA-MM-DD · #/post/<id> · #/lista · #/ajustes */
(() => {
  'use strict';
  let DB = Banco.carregar();
  const viewEl = document.getElementById('view'), sideEl = document.getElementById('side'), topEl = document.getElementById('top');
  const modalRoot = document.getElementById('modal-root'), toastRoot = document.getElementById('toast-root');
  const UI = { cliente: '', lista: { periodo: 'proximos', status: '', rede: '', tipo: '' }, ultimoMes: mesIso(hojeIso()) };

  /* ---------------- Utilidades ---------------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const tamanho = b => b > 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
  function quando(iso) {
    const d = new Date(iso), seg = (Date.now() - d) / 1000;
    if (seg < 60) return 'agora';
    if (seg < 3600) return `há ${Math.floor(seg / 60)} min`;
    if (seg < 86400 && d.getDate() === new Date().getDate()) return `hoje às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return `${dataCurta(isoDe(d))} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function salvar() {
    try { localStorage.setItem(Banco.CHAVE, JSON.stringify(DB)); marcarSalvo(); }
    catch (e) { toast('Não foi possível salvar neste navegador. Exporte um backup em Ajustes.', 'alert'); }
    if (window.Nuvem && Nuvem.ativo) Nuvem.salvou();
  }
  let salvarTimer;
  function salvarLogo() { marcarSalvando(); clearTimeout(salvarTimer); salvarTimer = setTimeout(salvar, 400); }
  function marcarSalvando() { const el = document.getElementById('salvo'); if (el) el.innerHTML = `${icon('clock', 14)} Salvando…`; }
  function marcarSalvo() { const el = document.getElementById('salvo'); if (el) el.innerHTML = `${icon('check', 14)} Salvo`; }

  function toast(msg, ic = 'check') {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${icon(ic, 16)}<span>${esc(msg)}</span>`;
    toastRoot.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  /* ---------------- Consultas ---------------- */
  const porId = id => DB.posts.find(p => p.id === id);
  const ordenar = (a, b) => (a.data + (a.hora || '99')).localeCompare(b.data + (b.hora || '99')) || a.titulo.localeCompare(b.titulo);
  const visiveis = () => DB.posts.filter(p => !UI.cliente || p.cliente === UI.cliente);
  const doDia = iso => visiveis().filter(p => p.data === iso).sort(ordenar);
  const doMes = mes => visiveis().filter(p => mesIso(p.data) === mes);
  const atrasado = p => p.status !== 'publicado' && p.data < hojeIso();
  const clientes = () => [...new Set(DB.posts.map(p => (p.cliente || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const redesAtivas = () => REDES.filter(r => DB.settings.redes.includes(r.id));
  const nomeRede = r => r.curto || r.nome;

  // O post fica "Publicado" quando todas as redes dele foram marcadas.
  function ajustarStatus(p) {
    Object.keys(p.publicadoEm).forEach(r => { if (!p.redes.includes(r)) delete p.publicadoEm[r]; });
    const tudo = p.redes.length > 0 && p.redes.every(r => p.publicadoEm[r]);
    if (tudo) p.status = 'publicado';
    else if (p.status === 'publicado') p.status = 'agendado';
  }
  function tocar(p) { p.atualizado = new Date().toISOString(); }

  /* ---------------- Peças visuais ---------------- */
  const pillStatus = p => `<span class="pill st-${p.status}">${statusDe(p.status).nome}</span>${atrasado(p) ? '<span class="pill late">Atrasado</span>' : ''}`;
  const redeIc = (r, tam = 14, pub) => `<span class="rede-ic${pub ? ' pub' : ''}" style="--rc:${r.cor}" title="${esc(r.nome)}${pub ? ' · publicado' : ''}">${icon(r.icone, tam)}</span>`;
  const redesDoPost = (p, tam) => p.redes.map(redeDe).filter(Boolean).map(r => redeIc(r, tam, p.publicadoEm[r.id])).join('');
  const tipoTag = p => { const t = tipoDe(p.tipo); return `<span class="tipo-tag">${icon(t.icone, 14)}${esc(t.nome)}</span>`; };

  /* ---------------- Rotas ---------------- */
  function rota() {
    const partes = (location.hash || '#/').replace(/^#\/?/, '').split('/');
    const nome = partes[0] || 'mes', id = partes.slice(1).join('/');
    if (nome === 'mes') return { nome: 'mes', id: /^\d{4}-\d{2}$/.test(id) ? id : UI.ultimoMes };
    if (nome === 'meses') return { nome: 'meses', id: /^\d{4}$/.test(id) ? id : UI.ultimoMes.slice(0, 4) };
    if (nome === 'dia') return { nome: 'dia', id: /^\d{4}-\d{2}-\d{2}$/.test(id) ? id : hojeIso() };
    if (['post', 'lista', 'ajustes'].includes(nome)) return { nome, id };
    return { nome: 'mes', id: UI.ultimoMes };
  }

  function render() {
    const r = rota();
    if (r.nome === 'mes') UI.ultimoMes = r.id;
    if (r.nome === 'dia') UI.ultimoMes = mesIso(r.id);
    if (r.nome === 'post') { const p = porId(r.id); if (p) UI.ultimoMes = mesIso(p.data); }
    document.body.classList.toggle('tela-painel', r.nome === 'mes' || r.nome === 'meses');
    renderDock(r);
    renderCaminho(r);
    viewEl.innerHTML = (VIEWS[r.nome] || VIEWS.mes)(r.id);
    if (r.nome === 'post') depoisDoPost(r.id);
  }

  /* ---------------- Menu e topo ---------------- */
  function renderDock(r) {
    const atr = DB.posts.filter(atrasado).length;
    const nav = [
      ['mes', `#/mes/${UI.ultimoMes}`, 'calendar', 'Calendário'],
      ['meses', `#/meses/${UI.ultimoMes.slice(0, 4)}`, 'grid', 'Meses'],
      ['dia', `#/dia/${hojeIso()}`, 'clock', 'Hoje'],
      ['lista', '#/lista', 'list', 'Lista', atr],
      ['ajustes', '#/ajustes', 'sliders', 'Ajustes'],
    ];
    const ativo = n => n === 'dia' ? r.nome === 'dia' && r.id === hojeIso() : n === 'mes' ? ['mes', 'post'].includes(r.nome) || (r.nome === 'dia' && r.id !== hojeIso()) : r.nome === n;
    const antes = sideEl.querySelector('.dock-ind.visivel');
    const de = antes ? { t: antes.style.transform, w: antes.style.width } : null;
    sideEl.innerHTML = `
      <a class="dock-marca" href="#/mes/${mesIso(hojeIso())}" title="Gestão de Postagens" aria-label="Calendário"><span class="marca-ponto"></span></a>
      <div class="dock-nav">
        <span class="dock-ind" aria-hidden="true"></span>
        ${nav.map(([n, href, ic, lbl, cont]) => `<a href="${href}" class="${ativo(n) ? 'active' : ''}" title="${lbl}"${ativo(n) ? ' aria-current="page"' : ''}>${icon(ic)}<span class="lbl">${lbl}</span>${cont ? `<span class="cont" title="${plural(cont, 'post atrasado', 'posts atrasados')}">${cont}</span>` : ''}</a>`).join('')}
      </div>
      <button class="btn btn-primary btn-novo" data-act="novo-post" title="Novo post">${icon('plus', 18)}<span>Novo post</span></button>`;
    const ind = sideEl.querySelector('.dock-ind');
    if (de && ind) { ind.style.transition = 'none'; ind.style.transform = de.t; ind.style.width = de.w; ind.classList.add('visivel'); void ind.offsetWidth; ind.style.transition = ''; }
    moverIndicador();
  }
  function moverIndicador() {
    const ind = sideEl.querySelector('.dock-ind'), a = sideEl.querySelector('.dock-nav a.active');
    if (!ind) return;
    if (!a) { ind.classList.remove('visivel'); return; }
    ind.style.transform = `translateX(${a.offsetLeft}px)`;
    ind.style.width = `${a.offsetWidth}px`;
    ind.classList.add('visivel');
  }
  addEventListener('resize', moverIndicador);

  function montarTopo() {
    topEl.innerHTML = `
      <nav class="crumbs" id="crumbs" aria-label="Você está em"></nav>
      <div class="search">${icon('search', 16)}<input id="busca" type="search" placeholder="Buscar post, legenda ou cliente" autocomplete="off" aria-label="Buscar"><kbd>⌘K</kbd><div class="search-results hidden" id="busca-res"></div></div>`;
  }
  function renderCaminho(r) {
    const sep = icon('right', 14);
    let partes = [['Calendário', `#/mes/${UI.ultimoMes}`]];
    if (r.nome === 'mes') partes = [['Calendário', `#/mes/${r.id}`], [maiuscula(nomeMes(r.id))]];
    else if (r.nome === 'meses') partes = [['Calendário', `#/mes/${UI.ultimoMes}`], [`Todos os meses de ${r.id}`]];
    else if (r.nome === 'dia') partes.push([maiuscula(nomeMes(mesIso(r.id))), `#/mes/${mesIso(r.id)}`], [dataLonga(r.id)]);
    else if (r.nome === 'post') {
      const p = porId(r.id);
      if (p) partes.push([maiuscula(nomeMes(mesIso(p.data))), `#/mes/${mesIso(p.data)}`], [dataLonga(p.data), `#/dia/${p.data}`], [p.titulo]);
    } else if (r.nome === 'lista') partes = [['Lista de posts']];
    else if (r.nome === 'ajustes') partes = [['Ajustes']];
    document.getElementById('crumbs').innerHTML = partes.map(([t, h], i) => (i ? sep : '') + (h && i < partes.length - 1 ? `<a href="${h}">${esc(t)}</a>` : `<span class="${i === partes.length - 1 ? 'cur' : ''}">${esc(t)}</span>`)).join('');
  }

  // Busca
  function buscar(q) {
    const res = document.getElementById('busca-res');
    q = q.trim().toLowerCase();
    if (!q) { res.classList.add('hidden'); return; }
    const achados = DB.posts.filter(p => [p.titulo, p.legenda, p.conteudo, p.cliente].some(t => (t || '').toLowerCase().includes(q))).sort(ordenar).slice(0, 12);
    res.innerHTML = achados.length
      ? achados.map((p, i) => `<a href="#/post/${p.id}" class="${i ? '' : 'on'}">${icon(tipoDe(p.tipo).icone, 16)}<span>${esc(p.titulo)}</span><small>${dataCurta(p.data)}${p.hora ? ' · ' + p.hora : ''}</small></a>`).join('')
      : '<div class="empty">Nada encontrado</div>';
    res.classList.remove('hidden');
  }

  /* ---------------- Cabeçalho das telas ---------------- */
  function filtroCliente() {
    const cs = clientes();
    if (!cs.length) return '';
    return `<label class="sel-pill" title="Filtrar por cliente">${icon('users', 16)}<select data-act="filtro-cliente" aria-label="Cliente"><option value="">Todos os clientes</option>${cs.map(c => `<option${c === UI.cliente ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
  }

  /* ================= TELAS ================= */
  const VIEWS = {};

  /* ---------- Calendário do mês ---------- */
  VIEWS.mes = mes => {
    const [a, m] = mes.split('-').map(Number);
    const primeiro = new Date(a, m - 1, 1), diasNoMes = new Date(a, m, 0).getDate();
    const semanas = Math.ceil((primeiro.getDay() + diasNoMes) / 7);
    const inicio = somarDias(isoDe(primeiro), -primeiro.getDay());
    const hoje = hojeIso();
    const posts = doMes(mes);
    const pub = posts.filter(p => p.status === 'publicado').length;
    const atr = posts.filter(atrasado).length;
    const aPublicar = posts.length - pub - atr;
    const usoRedes = REDES.map(r => ({ r, n: posts.filter(p => p.redes.includes(r.id)).length })).filter(x => x.n);

    let celulas = '';
    for (let i = 0; i < semanas * 7; i++) {
      const iso = somarDias(inicio, i), d = dataDe(iso), lista = doDia(iso);
      const fora = mesIso(iso) !== mes;
      const redes = [...new Set(lista.flatMap(p => p.redes))].map(redeDe).filter(Boolean);
      const temAtraso = lista.some(atrasado);
      celulas += `
        <a class="cal-dia${fora ? ' fora' : ''}${iso === hoje ? ' hoje' : ''}${iso < hoje ? ' passado' : ''}${lista.length ? ' tem' : ''}" href="#/dia/${iso}" aria-label="${esc(dataLonga(iso))}: ${plural(lista.length, 'post', 'posts')}">
          <span class="cal-topo"><span class="cal-num">${d.getDate()}</span>${lista.length ? `<span class="cal-qtd${temAtraso ? ' atraso' : ''}"><b>${lista.length}</b><span>${lista.length === 1 ? "post" : "posts"}</span></span>` : ''}</span>
          ${lista.length ? `<span class="cal-posts">${lista.slice(0, 3).map(p => `<span class="cal-post st-${p.status}${atrasado(p) ? ' atraso' : ''}"><i></i>${icon(tipoDe(p.tipo).icone, 12)}<span>${esc(p.titulo)}</span></span>`).join('')}${lista.length > 3 ? `<span class="cal-mais">+${lista.length - 3} ${lista.length - 3 === 1 ? 'outro' : 'outros'}</span>` : ''}</span>` : ''}
          ${redes.length ? `<span class="cal-redes">${redes.map(r => redeIc(r, 12)).join('')}</span>` : ''}
        </a>`;
    }
    return `
      <section class="page-head">
        <div>
          <p class="eyebrow">Calendário editorial</p>
          <h1>${maiuscula(nomeMes(mes))}<span class="ponto">.</span></h1>
          <p>${posts.length ? `${plural(posts.length, 'post programado', 'posts programados')} em ${plural(usoRedes.length, 'rede', 'redes')}` : 'Nenhum post programado neste mês ainda'}${UI.cliente ? ` · ${esc(UI.cliente)}` : ''}</p>
        </div>
        <div class="actions">
          ${filtroCliente()}
          <div class="nav-grupo">
            <a class="icon-btn" href="#/mes/${somarMeses(mes, -1)}" title="Mês anterior" aria-label="Mês anterior">${icon('left', 18)}</a>
            <a class="btn sm" href="#/mes/${mesIso(hoje)}">Hoje</a>
            <a class="icon-btn" href="#/mes/${somarMeses(mes, 1)}" title="Próximo mês" aria-label="Próximo mês">${icon('right', 18)}</a>
          </div>
          <a class="btn" href="#/meses/${a}">${icon('grid', 16)}Todos os meses</a>
          <button class="btn btn-primary" data-act="novo-post" data-data="${mesIso(hoje) === mes ? hoje : mes + '-01'}">${icon('plus', 16)}Novo post</button>
        </div>
      </section>
      <section class="kpis-mes">
        <div class="kpi"><span class="k">${icon('calendar', 14)}No mês</span><span class="v">${posts.length}</span></div>
        <div class="kpi"><span class="k">${icon('check', 14)}Publicados</span><span class="v">${pub}</span></div>
        <div class="kpi"><span class="k">${icon('clock', 14)}A publicar</span><span class="v">${aPublicar}</span></div>
        <div class="kpi${atr ? ' alerta' : ''}"><span class="k">${icon('alert', 14)}Atrasados</span><span class="v">${atr}</span></div>
      </section>
      <section class="panel cal">
        <div class="cal-semana">${DIAS_CURTOS.map(d => `<span>${d}</span>`).join('')}</div>
        <div class="cal-grade" style="--semanas:${semanas}">${celulas}</div>
        <footer class="cal-rodape">
          <div class="legenda-st">${STATUS.map(s => `<span class="st-${s.id}"><i></i>${s.nome}</span>`).join('')}<span class="atraso"><i></i>Atrasado</span></div>
          ${usoRedes.length ? `<div class="uso-redes">${usoRedes.map(({ r, n }) => `<span title="${esc(r.nome)}">${redeIc(r, 13)}<b>${n}</b></span>`).join('')}</div>` : ''}
        </footer>
      </section>`;
  };

  /* ---------- Todos os meses do ano ---------- */
  VIEWS.meses = ano => {
    const a = Number(ano), hoje = hojeIso();
    const total = visiveis().filter(p => p.data.startsWith(ano)).length;
    const cards = MESES.map((nome, i) => {
      const mes = `${ano}-${pad(i + 1)}`, posts = doMes(mes);
      const primeiro = new Date(a, i, 1), dias = new Date(a, i + 1, 0).getDate();
      const pub = posts.filter(p => p.status === 'publicado').length, atr = posts.filter(atrasado).length;
      let grade = '';
      for (let k = 0; k < primeiro.getDay(); k++) grade += '<span class="mini-d vazio"></span>';
      for (let d = 1; d <= dias; d++) {
        const iso = `${mes}-${pad(d)}`, n = posts.filter(p => p.data === iso).length;
        grade += `<a class="mini-d${n ? ` n${Math.min(n, 3)}` : ''}${iso === hoje ? ' hoje' : ''}" href="#/dia/${iso}" title="${esc(dataLonga(iso))}: ${plural(n, 'post', 'posts')}">${d}</a>`;
      }
      // sempre 6 semanas, para os cartões ficarem alinhados lado a lado
      for (let k = primeiro.getDay() + dias; k < 42; k++) grade += '<span class="mini-d vazio"></span>';
      const pct = x => posts.length ? (x / posts.length * 100).toFixed(1) : 0;
      return `
        <article class="panel mini-mes${mes === mesIso(hoje) ? ' atual' : ''}">
          <a class="mini-head" href="#/mes/${mes}"><h3>${maiuscula(nome)}</h3><span class="mini-qtd"><b>${posts.length}</b> ${posts.length === 1 ? 'post' : 'posts'}</span></a>
          <div class="mini-sem">${DIAS_CURTOS.map(d => `<span>${d[0]}</span>`).join('')}</div>
          <div class="mini-grade">${grade}</div>
          <div class="mini-barra" title="${pub} publicados, ${atr} atrasados, ${posts.length - pub - atr} a publicar"><i class="pub" style="width:${pct(pub)}%"></i><i class="atr" style="width:${pct(atr)}%"></i><i class="fut" style="width:${pct(posts.length - pub - atr)}%"></i></div>
          <p class="mini-info">${posts.length ? `${pub} ${pub === 1 ? 'publicado' : 'publicados'}${atr ? ` · <span class="txt-atraso">${atr} ${atr === 1 ? 'atrasado' : 'atrasados'}</span>` : ''}` : 'Sem posts'}</p>
        </article>`;
    }).join('');
    return `
      <section class="page-head">
        <div>
          <p class="eyebrow">Todos os meses</p>
          <h1>${ano}<span class="ponto">.</span></h1>
          <p>${plural(total, 'post no ano', 'posts no ano')}${UI.cliente ? ` · ${esc(UI.cliente)}` : ''}</p>
        </div>
        <div class="actions">
          ${filtroCliente()}
          <div class="nav-grupo">
            <a class="icon-btn" href="#/meses/${a - 1}" title="Ano anterior" aria-label="Ano anterior">${icon('left', 18)}</a>
            <a class="btn sm" href="#/meses/${hoje.slice(0, 4)}">Este ano</a>
            <a class="icon-btn" href="#/meses/${a + 1}" title="Próximo ano" aria-label="Próximo ano">${icon('right', 18)}</a>
          </div>
          <a class="btn" href="#/mes/${UI.ultimoMes.startsWith(ano) ? UI.ultimoMes : ano + '-01'}">${icon('calendar', 16)}Ver o mês</a>
        </div>
      </section>
      <section class="ano-grade">${cards}</section>`;
  };

  /* ---------- Controle de social media do dia ---------- */
  VIEWS.dia = iso => {
    const posts = doDia(iso), hoje = hojeIso();
    const colunas = [...new Set([...DB.settings.redes, ...posts.flatMap(p => p.redes)])].map(redeDe).filter(Boolean)
      .sort((x, y) => REDES.indexOf(x) - REDES.indexOf(y));
    const redesUsadas = new Set(posts.flatMap(p => p.redes)).size;
    const cards = posts.map(p => {
      const ob = objetivoDe(p.objetivo);
      const nPub = p.redes.filter(r => p.publicadoEm[r]).length;
      return `
        <a class="panel post-card st-${p.status}${atrasado(p) ? ' atraso' : ''}" href="#/post/${p.id}">
          <span class="pc-topo"><span class="pc-hora">${icon('clock', 14)}${p.hora || 'Sem horário'}</span><span class="pc-pills">${pillStatus(p)}</span></span>
          <h3>${esc(p.titulo)}</h3>
          <span class="pc-linha">${tipoTag(p)}${ob ? `<span class="obj-tag" title="${esc(ob.desc)}">${icon('target', 14)}${esc(ob.nome)}</span>` : '<span class="obj-tag vazio">Sem objetivo</span>'}</span>
          ${p.cliente ? `<span class="pc-cliente">${icon('users', 13)}${esc(p.cliente)}</span>` : ''}
          <span class="pc-redes">${p.redes.length ? p.redes.map(redeDe).filter(Boolean).map(r => `<span class="rede-nome${p.publicadoEm[r.id] ? ' pub' : ''}" style="--rc:${r.cor}">${icon(r.icone, 13)}${esc(nomeRede(r))}${p.publicadoEm[r.id] ? icon('check', 12) : ''}</span>`).join('') : '<span class="dim">Nenhuma rede escolhida</span>'}</span>
          <span class="pc-rodape">
            <span title="Mídias">${icon('image', 14)}${p.midias.length}</span>
            <span title="Comentários">${icon('chat', 14)}${p.comentarios.length}</span>
            <span class="${p.legenda.trim() ? '' : 'falta'}" title="Legenda">${icon('text', 14)}${p.legenda.trim() ? 'Legenda pronta' : 'Sem legenda'}</span>
            ${p.redes.length ? `<span class="pc-prog">${nPub}/${p.redes.length} no ar</span>` : ''}
          </span>
        </a>`;
    }).join('');

    const mapa = posts.length ? `
      <section class="panel mapa">
        <div class="panel-head">
          <div><h3>Onde cada post vai sair</h3><p class="sub">Clique no quadro para marcar: planejado, depois publicado. Mais um clique tira a rede.</p></div>
          <div class="mapa-legenda"><span><i class="m-plan"></i>Planejado</span><span><i class="m-pub"></i>Publicado</span></div>
        </div>
        <div class="mapa-rolar">
          <table class="mapa-tab" style="--cols:${colunas.length}">
            <thead><tr><th class="mapa-post">Post</th>${colunas.map(r => `<th style="--rc:${r.cor}" title="${esc(r.nome)}">${icon(r.icone, 16)}<span>${esc(nomeRede(r))}</span></th>`).join('')}</tr></thead>
            <tbody>${posts.map(p => `<tr>
              <th class="mapa-post"><a href="#/post/${p.id}"><b>${esc(p.titulo)}</b><small>${p.hora || 'Sem horário'} · ${esc(tipoDe(p.tipo).nome)}</small></a></th>
              ${colunas.map(r => {
                const est = p.publicadoEm[r.id] ? 'pub' : p.redes.includes(r.id) ? 'plan' : 'vazio';
                const txt = est === 'pub' ? 'Publicado' : est === 'plan' ? 'Planejado' : 'Não vai sair aqui';
                return `<td><button class="mapa-cel ${est}" style="--rc:${r.cor}" data-act="mapa" data-id="${p.id}" data-rede="${r.id}" title="${esc(r.nome)}: ${txt}" aria-label="${esc(p.titulo)} no ${esc(r.nome)}: ${txt}">${est === 'pub' ? icon('check', 15) : est === 'plan' ? '<i></i>' : ''}</button></td>`;
              }).join('')}
            </tr>`).join('')}</tbody>
            <tfoot><tr><th class="mapa-post">No dia</th>${colunas.map(r => {
              const n = posts.filter(p => p.redes.includes(r.id)).length, np = posts.filter(p => p.publicadoEm[r.id]).length;
              return `<td>${n ? `<b>${n}</b><small>${np}/${n} no ar</small>` : '<small>—</small>'}</td>`;
            }).join('')}</tr></tfoot>
          </table>
        </div>
      </section>` : '';

    return `
      <section class="page-head">
        <div>
          <p class="eyebrow">Controle de social media${iso === hoje ? ' · hoje' : ''}</p>
          <h1>${dataLonga(iso)}<span class="ponto">.</span></h1>
          <p>${posts.length ? `${plural(posts.length, 'post', 'posts')} em ${plural(redesUsadas, 'rede social', 'redes sociais')}` : 'Nenhum post programado'} · ${nomeMes(mesIso(iso))}</p>
        </div>
        <div class="actions">
          <div class="nav-grupo">
            <a class="icon-btn" href="#/dia/${somarDias(iso, -1)}" title="Dia anterior" aria-label="Dia anterior">${icon('left', 18)}</a>
            <a class="btn sm" href="#/dia/${hoje}">Hoje</a>
            <a class="icon-btn" href="#/dia/${somarDias(iso, 1)}" title="Próximo dia" aria-label="Próximo dia">${icon('right', 18)}</a>
          </div>
          <a class="btn" href="#/mes/${mesIso(iso)}">${icon('calendar', 16)}Ver o mês</a>
          <button class="btn btn-primary" data-act="novo-post" data-data="${iso}">${icon('plus', 16)}Novo post</button>
        </div>
      </section>
      ${posts.length ? `<section class="dia-posts">${cards}</section>${mapa}` : `
        <section class="empty-state">
          <h3>Nenhum post neste dia</h3>
          <p>Crie o primeiro post e escolha em quais redes ele vai sair.</p>
          <button class="btn btn-primary" data-act="novo-post" data-data="${iso}">${icon('plus', 16)}Novo post para ${dataCurta(iso)}</button>
        </section>`}`;
  };

  /* ---------- Ficha do post ---------- */
  VIEWS.post = id => {
    const p = porId(id);
    if (!p) return `<section class="empty-state"><h3>Post não encontrado</h3><p>Ele pode ter sido excluído.</p><a class="btn" href="#/mes/${UI.ultimoMes}">Voltar ao calendário</a></section>`;
    const t = tipoDe(p.tipo), ob = objetivoDe(p.objetivo);
    const cs = clientes();
    const redesMostrar = [...new Set([...DB.settings.redes, ...p.redes])].map(redeDe).filter(Boolean).sort((x, y) => REDES.indexOf(x) - REDES.indexOf(y));
    return `
      <div class="post-barra">
        <a class="btn btn-ghost sm" href="#/dia/${p.data}">${icon('back', 16)}${dataLonga(p.data)}</a>
        <span class="saved" id="salvo">${icon('check', 14)} Salvo</span>
      </div>
      <section class="post-topo">
        <input class="title-input" data-campo="titulo" value="${esc(p.titulo)}" aria-label="Título do post" placeholder="Título do post" maxlength="140">
        <div class="post-resumo">${tipoTag(p)}<span class="pc-hora">${icon('calendar', 14)}${dataCurta(p.data)}${p.hora ? ' · ' + p.hora : ''}</span>${pillStatus(p)}</div>
        <div class="seg seg-status" role="group" aria-label="Situação">${STATUS.map(s => `<button class="${p.status === s.id ? 'on' : ''} st-${s.id}" data-act="status" data-v="${s.id}" aria-pressed="${p.status === s.id}">${s.nome}</button>`).join('')}</div>
      </section>
      <div class="post-grade">
        <div class="post-main">
          <section class="panel">
            <div class="panel-head"><h3>Tipo de post</h3><span class="sub">${esc(t.nome)}</span></div>
            <div class="tipo-escolha">${TIPOS.map(x => `<button class="tipo-op${x.id === p.tipo ? ' on' : ''}" data-act="tipo" data-v="${x.id}" aria-pressed="${x.id === p.tipo}">${icon(x.icone, 20)}<span>${esc(x.nome)}</span></button>`).join('')}</div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <div><h3>Conteúdo</h3><p class="sub">${esc(t.dica)}</p></div>
              <button class="btn sm" data-act="modelo" title="Coloca a estrutura de ${esc(t.nome)} no conteúdo">${icon('sparkle', 15)}Usar modelo</button>
            </div>
            <textarea class="input campo-grande" data-campo="conteudo" rows="10" placeholder="${esc(t.dica)}">${esc(p.conteudo)}</textarea>
          </section>

          <section class="panel">
            <div class="panel-head">
              <div><h3>Legenda</h3><p class="sub">O texto que vai junto do post.</p></div>
              <button class="btn sm" data-act="copiar-legenda">${icon('copy', 15)}Copiar</button>
            </div>
            <textarea class="input campo-grande" data-campo="legenda" rows="8" placeholder="Escreva a legenda, com a chamada para ação e as hashtags">${esc(p.legenda)}</textarea>
            <div class="legenda-info" id="legenda-info">${infoLegenda(p)}</div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <div><h3>Mídia</h3><p class="sub">${p.midias.length ? plural(p.midias.length, 'arquivo anexado', 'arquivos anexados') : 'Imagens, vídeos ou outros arquivos do post.'}</p></div>
              <label class="btn sm">${icon('paperclip', 15)}Anexar<input type="file" multiple hidden data-act="anexar"></label>
            </div>
            <label class="soltar" id="soltar">
              <input type="file" multiple hidden data-act="anexar">
              ${icon('upload', 22)}<span><b>Arraste os arquivos aqui</b> ou clique para escolher</span><small>Fotos, vídeos, PDFs, até 50 MB cada. O arquivo original fica guardado e abre em qualquer aparelho com o seu login.</small>
            </label>
            ${p.midias.length ? `<div class="midia-grade">${p.midias.map(m => `
              <figure class="midia${m.grande ? ' so-aqui' : ''}" data-mid="${m.id}"${m.grande ? ' title="Passa de 50 MB: fica só no computador onde foi anexado"' : ''}>
                <button class="midia-ver" data-act="ver-midia" data-mid="${m.id}" title="Abrir ${esc(m.nome)}">
                  ${m.tipo === 'arquivo' ? `<span class="midia-arq">${icon('file', 28)}</span>` : '<img alt="" loading="lazy">'}
                  ${m.tipo === 'video' ? `<span class="midia-play">${icon('play', 18)}</span>` : ''}
                </button>
                <figcaption><span title="${esc(m.nome)}">${esc(m.nome)}</span><small>${m.tipo === 'imagem' && m.w ? `${m.w}×${m.h} · ` : ''}${m.tipo === 'video' && m.duracao ? `${Math.round(m.duracao)}s · ` : ''}${tamanho(m.tamanho)}</small></figcaption>
                <span class="midia-acoes">
                  <button class="icon-btn sm" data-act="baixar-midia" data-mid="${m.id}" title="Baixar" aria-label="Baixar ${esc(m.nome)}">${icon('download', 15)}</button>
                  <button class="icon-btn sm danger" data-act="tirar-midia" data-mid="${m.id}" title="Remover" aria-label="Remover ${esc(m.nome)}">${icon('trash', 15)}</button>
                </span>
              </figure>`).join('')}</div>` : ''}
          </section>
        </div>

        <aside class="post-lado">
          <section class="panel">
            <div class="panel-head"><h3>Publicação</h3></div>
            <div class="form-grid">
              <label class="field"><span>Data</span><input type="date" data-campo="data" value="${p.data}" required></label>
              <label class="field"><span>Horário</span><input type="time" data-campo="hora" value="${p.hora}"></label>
            </div>
            <div class="field bloco">
              <span>Redes sociais</span>
              <div class="redes-escolha">${redesMostrar.map(r => `<button class="rede-op${p.redes.includes(r.id) ? ' on' : ''}" style="--rc:${r.cor}" data-act="rede" data-v="${r.id}" aria-pressed="${p.redes.includes(r.id)}">${icon(r.icone, 15)}${esc(nomeRede(r))}</button>`).join('')}</div>
              <a class="mini-link" href="#/ajustes">Mostrar outras redes</a>
            </div>
            ${p.redes.length ? `<div class="field bloco"><span>Já saiu em</span><div class="pub-lista">${p.redes.map(redeDe).filter(Boolean).map(r => `
              <label class="pub-linha" style="--rc:${r.cor}">${icon(r.icone, 15)}<span>${esc(r.nome)}</span>${p.publicadoEm[r.id] ? `<small>${quando(p.publicadoEm[r.id].length > 16 ? p.publicadoEm[r.id] : p.publicadoEm[r.id] + ':00')}</small>` : ''}<input type="checkbox" data-act="publicado" data-v="${r.id}"${p.publicadoEm[r.id] ? ' checked' : ''}><i class="chave"></i></label>`).join('')}</div></div>` : ''}
            <label class="field bloco"><span>Objetivo</span>
              <select data-campo="objetivo"><option value="">Escolha o objetivo</option>${OBJETIVOS.map(o => `<option value="${o.id}"${o.id === p.objetivo ? ' selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>
              <small class="ajuda" id="obj-desc">${ob ? esc(ob.desc) : 'Para que serve este post'}</small>
            </label>
            <label class="field bloco"><span>Detalhe do objetivo</span><textarea data-campo="objetivoNota" rows="2" placeholder="Ex.: levar 20 pessoas para o WhatsApp">${esc(p.objetivoNota)}</textarea></label>
            <label class="field bloco"><span>Cliente</span><input data-campo="cliente" value="${esc(p.cliente)}" list="lista-clientes" placeholder="Para qual cliente é este post"><datalist id="lista-clientes">${cs.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
            <div class="lado-acoes">
              <button class="btn sm" data-act="duplicar">${icon('duplicate', 15)}Duplicar</button>
              <button class="btn sm btn-danger" data-act="excluir">${icon('trash', 15)}Excluir</button>
            </div>
          </section>

          <section class="panel comentarios">
            <div class="panel-head"><h3>Comentários</h3><span class="sub">${p.comentarios.length || ''}</span></div>
            ${p.comentarios.length ? `<ul class="coment-lista">${p.comentarios.map(c => `
              <li><span class="avatar" style="background:${corPessoa(c.autor)}">${esc(iniciais(c.autor))}</span>
                <div><p class="coment-topo"><b>${esc(c.autor)}</b><small>${quando(c.em)}</small><button class="icon-btn ghost sm" data-act="tirar-comentario" data-cid="${c.id}" title="Apagar comentário" aria-label="Apagar comentário">${icon('x', 14)}</button></p><p class="coment-texto">${esc(c.texto)}</p></div></li>`).join('')}</ul>` : '<p class="coment-vazio">Nenhum comentário ainda. Use para pedir ajustes, registrar a aprovação do cliente ou deixar recados para a equipe.</p>'}
            <form class="coment-novo" data-act="comentar">
              ${DB.settings.autor ? '' : '<input class="input" name="autor" placeholder="Seu nome" required autocomplete="name">'}
              <textarea class="input" name="texto" rows="2" placeholder="Escreva um comentário" required></textarea>
              <div class="coment-pe"><small>${DB.settings.autor ? `Comentando como <b>${esc(DB.settings.autor)}</b>` : 'O nome fica salvo para os próximos'}</small><button class="btn btn-primary sm">${icon('send', 14)}Comentar</button></div>
            </form>
          </section>
        </aside>
      </div>`;
  };

  function infoLegenda(p) {
    const n = p.legenda.length;
    const tags = (p.legenda.match(/#[\p{L}\p{N}_]+/gu) || []).length;
    const limites = p.redes.map(redeDe).filter(Boolean).map(r => `<span class="lim${n > r.limite ? ' passou' : ''}" title="${esc(r.nome)}: até ${r.limite.toLocaleString('pt-BR')} caracteres">${icon(r.icone, 13)}${n.toLocaleString('pt-BR')}/${r.limite.toLocaleString('pt-BR')}</span>`).join('');
    const muitasTags = tags > 30 && p.redes.includes('instagram');
    return `<span>${plural(n, 'caractere', 'caracteres')}</span><span class="${muitasTags ? 'passou' : ''}">${icon('hash', 13)}${plural(tags, 'hashtag', 'hashtags')}${muitasTags ? ' (o Instagram aceita 30)' : ''}</span>${limites ? `<span class="lims">${limites}</span>` : ''}`;
  }
  const iniciais = nome => (nome || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
  function corPessoa(nome) {
    const cores = ['#A9CBFF', '#8FDCE6', '#B79BFF', '#F2C14E', '#45D49A', '#FF9AA8', '#FFB07A'];
    let h = 0; for (const c of nome || '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return cores[h % cores.length];
  }

  // Miniaturas das mídias e área de soltar arquivos.
  function depoisDoPost(id) {
    viewEl.querySelectorAll('.midia[data-mid]').forEach(async fig => {
      const img = fig.querySelector('img');
      if (!img) return;
      const u = await Midias.url(fig.dataset.mid, true);
      if (u) img.src = u; else fig.classList.add('perdida');
    });
    const zona = document.getElementById('soltar');
    if (!zona) return;
    ['dragenter', 'dragover'].forEach(ev => zona.addEventListener(ev, e => { e.preventDefault(); zona.classList.add('sobre'); }));
    ['dragleave', 'drop'].forEach(ev => zona.addEventListener(ev, e => { e.preventDefault(); zona.classList.remove('sobre'); }));
    zona.addEventListener('drop', e => anexar(id, e.dataTransfer.files));
  }
  async function anexar(id, arquivos) {
    const p = porId(id);
    if (!p || !arquivos || !arquivos.length) return;
    const lista = [...arquivos];
    toast(lista.length > 1 ? `Guardando ${lista.length} arquivos…` : 'Guardando o arquivo…', 'upload');
    for (const f of lista) {
      try { p.midias.push(await Midias.guardar(f)); }
      catch (e) { console.error(e); toast(`Não deu para guardar ${f.name}`, 'alert'); }
    }
    tocar(p); salvar(); render();
    toast(lista.length > 1 ? 'Arquivos anexados' : 'Arquivo anexado');
    subirPendentes();
  }
  /* Sobe para a nuvem as mídias que ainda só estão neste navegador (anexadas agora, ou sem internet antes).
     Arquivo acima de 50 MB fica só aqui e ganha um aviso no cartão. */
  let subindo = false;
  async function subirPendentes() {
    if (subindo || !(window.Nuvem && Nuvem.ativo && Nuvem.sessao())) return;
    subindo = true;
    try {
      for (const p of DB.posts) for (const m of p.midias) {
        if (m.nuvem || m.grande) continue;
        const r = await Midias.subir(m.id);
        if (r === 'falhou') continue;
        const atual = porId(p.id), alvo = atual && atual.midias.find(x => x.id === m.id);
        if (!alvo) continue;
        if (r === 'ok') alvo.nuvem = true; else alvo.grande = true;
        salvar();
        const fig = viewEl.querySelector(`.midia[data-mid="${m.id}"]`);
        if (fig) fig.classList.toggle('so-aqui', !!alvo.grande);
        if (r === 'grande') toast(`${m.nome} passa de 50 MB e fica só neste computador`, 'alert');
      }
    } finally { subindo = false; }
  }

  /* ---------- Lista ---------- */
  VIEWS.lista = () => {
    const f = UI.lista, hoje = hojeIso();
    let posts = visiveis();
    if (f.periodo === 'proximos') posts = posts.filter(p => p.data >= hoje && p.data <= somarDias(hoje, 30));
    else if (f.periodo === 'mes') posts = posts.filter(p => mesIso(p.data) === mesIso(hoje));
    else if (f.periodo === 'atrasados') posts = posts.filter(atrasado);
    if (f.status) posts = posts.filter(p => p.status === f.status);
    if (f.rede) posts = posts.filter(p => p.redes.includes(f.rede));
    if (f.tipo) posts = posts.filter(p => p.tipo === f.tipo);
    posts.sort(ordenar);
    const dias = [...new Set(posts.map(p => p.data))];
    const sel = (campo, opcoes, rotulo) => `<label class="sel-pill">${rotulo}<select data-act="filtro-lista" data-campo="${campo}">${opcoes.map(([v, t]) => `<option value="${v}"${f[campo] === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    return `
      <section class="page-head">
        <div>
          <p class="eyebrow">Todas as postagens</p>
          <h1>Lista<span class="ponto">.</span></h1>
          <p>${plural(posts.length, 'post encontrado', 'posts encontrados')}</p>
        </div>
        <div class="actions">${filtroCliente()}<button class="btn btn-primary" data-act="novo-post">${icon('plus', 16)}Novo post</button></div>
      </section>
      <section class="filtros">
        ${sel('periodo', [['proximos', 'Próximos 30 dias'], ['mes', 'Este mês'], ['atrasados', 'Atrasados'], ['todos', 'Todos']], icon('calendar', 15))}
        ${sel('status', [['', 'Todas as situações'], ...STATUS.map(s => [s.id, s.nome])], icon('flag', 15))}
        ${sel('rede', [['', 'Todas as redes'], ...REDES.map(r => [r.id, r.nome])], icon('globe', 15))}
        ${sel('tipo', [['', 'Todos os tipos'], ...TIPOS.map(t => [t.id, t.nome])], icon('layers', 15))}
      </section>
      ${dias.length ? `<section class="panel lista">${dias.map(d => `
        <div class="lista-dia">
          <a class="lista-data${d === hoje ? ' hoje' : ''}" href="#/dia/${d}"><b>${dataDe(d).getDate()}</b><span>${DIAS_CURTOS[dataDe(d).getDay()]} · ${MESES[dataDe(d).getMonth()].slice(0, 3)}</span></a>
          <div class="lista-posts">${posts.filter(p => p.data === d).map(p => `
            <a class="lista-row" href="#/post/${p.id}">
              <span class="lr-hora">${p.hora || '—'}</span>
              <span class="lr-tit"><b>${esc(p.titulo)}</b><small>${esc(tipoDe(p.tipo).nome)}${p.objetivo ? ' · ' + esc(objetivoDe(p.objetivo).nome) : ''}${p.cliente ? ' · ' + esc(p.cliente) : ''}</small></span>
              <span class="lr-redes">${redesDoPost(p, 14)}</span>
              <span class="lr-st">${pillStatus(p)}</span>
            </a>`).join('')}</div>
        </div>`).join('')}</section>` : `<section class="empty-state"><h3>Nenhum post com esses filtros</h3><p>Mude os filtros acima ou crie um post novo.</p></section>`}`;
  };

  /* ---------- Ajustes ---------- */
  VIEWS.ajustes = () => {
    const nEx = DB.posts.filter(p => p.exemplo).length;
    return `
      <section class="page-head">
        <div><p class="eyebrow">Sistema de postagens</p><h1>Ajustes<span class="ponto">.</span></h1><p>Aparência, suas redes e cópia de segurança.</p></div>
      </section>
      <div class="ajustes">
        <section class="panel">
          <div class="panel-head"><h3>Tema</h3><span class="sub">O mesmo do sistema de projetos</span></div>
          <div class="temas">${Cosmos.TEMAS.map(t => `
            <button class="tema${DB.settings.tema === t.id ? ' on' : ''}" data-act="tema" data-v="${t.id}">
              <span class="previa" style="background:${t.fundo}"><i style="background:${t.acento}"></i><b style="background:${t.acento};box-shadow:0 0 12px ${t.acento}"></b></span>
              <strong>${esc(t.nome)}</strong><small>${esc(t.descricao)}</small>
            </button>`).join('')}</div>
        </section>
        <div class="ajustes-col">
          <section class="panel">
            <div class="panel-head"><h3>Redes que você usa</h3></div>
            <p class="sub-p">Elas aparecem para escolher nos posts e no controle do dia.</p>
            <div class="redes-escolha">${REDES.map(r => `<button class="rede-op${DB.settings.redes.includes(r.id) ? ' on' : ''}" style="--rc:${r.cor}" data-act="rede-ativa" data-v="${r.id}" aria-pressed="${DB.settings.redes.includes(r.id)}">${icon(r.icone, 15)}${esc(r.nome)}</button>`).join('')}</div>
          </section>
          ${window.Nuvem && Nuvem.sessao() ? `<section class="panel">
            <div class="panel-head"><h3>Sua conta</h3><span class="sub sub-ic">${icon('check', 13)}Salvando no banco</span></div>
            <p class="sub-p">Você entrou como <b>${esc(Nuvem.sessao().email)}</b>. É o mesmo acesso do sistema de projetos.</p>
            <div class="actions"><button class="btn" data-act="sair">${icon('logout', 16)}Sair</button></div>
          </section>` : ''}
          <section class="panel">
            <div class="panel-head"><h3>Seu nome</h3></div>
            <label class="field"><span>Aparece nos comentários</span><input class="input" data-act="autor" value="${esc(DB.settings.autor)}" placeholder="Seu nome"></label>
          </section>
          <section class="panel">
            <div class="panel-head"><h3>Cópia de segurança</h3></div>
            <p class="sub-p">${window.Nuvem && Nuvem.ativo ? 'Os posts ficam salvos no banco e abrem em qualquer aparelho. A cópia é uma garantia extra. As mídias não entram no arquivo.' : 'Os posts ficam salvos neste navegador. Baixe uma cópia de vez em quando. As mídias não entram no arquivo: elas continuam guardadas aqui.'}</p>
            <div class="actions">
              <button class="btn" data-act="exportar">${icon('download', 16)}Baixar cópia</button>
              <label class="btn">${icon('upload', 16)}Restaurar cópia<input type="file" accept="application/json,.json" hidden data-act="importar"></label>
            </div>
          </section>
          ${nEx ? `<section class="panel">
            <div class="panel-head"><h3>Posts de exemplo</h3></div>
            <p class="sub-p">${plural(nEx, 'post de exemplo está', 'posts de exemplo estão')} no calendário para você ver como fica.</p>
            <div class="actions"><button class="btn btn-danger" data-act="limpar-exemplos">${icon('trash', 16)}Apagar os exemplos</button></div>
          </section>` : ''}
        </div>
      </div>`;
  };

  /* ================= JANELAS ================= */
  function abrirModal(html, aoAbrir) {
    modalRoot.innerHTML = `<div class="scrim" data-act="fechar-modal"></div><div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    const primeiro = modalRoot.querySelector('[autofocus], input, select, textarea, button:not([data-act="fechar-modal"])');
    if (primeiro) setTimeout(() => primeiro.focus(), 30);
    if (aoAbrir) aoAbrir(modalRoot.querySelector('.modal'));
  }
  const fecharModal = () => { modalRoot.innerHTML = ''; };
  function confirmar(titulo, texto, rotulo, acao) {
    abrirModal(`<h2>${esc(titulo)}</h2><p class="msub">${esc(texto)}</p>
      <div class="mfoot"><button class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-danger" id="confirmar-sim">${esc(rotulo)}</button></div>`,
    m => m.querySelector('#confirmar-sim').addEventListener('click', () => { fecharModal(); acao(); }));
  }

  function modalNovoPost(data) {
    const ativas = redesAtivas();
    abrirModal(`
      <h2>Novo post<span class="ponto">.</span></h2>
      <p class="msub">Depois você completa o conteúdo, a legenda e as mídias.</p>
      <form id="form-novo">
        <div class="mcorpo">
          <label class="field"><span>Título</span><input name="titulo" required maxlength="140" placeholder="Ex.: 5 erros que travam suas vendas" autofocus></label>
          <div class="form-grid">
            <label class="field"><span>Data</span><input type="date" name="data" value="${data || hojeIso()}" required></label>
            <label class="field"><span>Horário</span><input type="time" name="hora"></label>
            <label class="field"><span>Tipo</span><select name="tipo">${TIPOS.map(t => `<option value="${t.id}">${esc(t.nome)}</option>`).join('')}</select></label>
            <label class="field"><span>Objetivo</span><select name="objetivo"><option value="">Escolher depois</option>${OBJETIVOS.map(o => `<option value="${o.id}">${esc(o.nome)}</option>`).join('')}</select></label>
          </div>
          <div class="field"><span>Redes sociais</span>
            <div class="redes-escolha">${ativas.map((r, i) => `<label class="rede-op chk" style="--rc:${r.cor}"><input type="checkbox" name="redes" value="${r.id}"${i === 0 ? ' checked' : ''}>${icon(r.icone, 15)}${esc(nomeRede(r))}</label>`).join('')}</div>
          </div>
          ${clientes().length || UI.cliente ? `<label class="field"><span>Cliente</span><input name="cliente" list="lista-clientes-novo" value="${esc(UI.cliente)}" placeholder="Para qual cliente"><datalist id="lista-clientes-novo">${clientes().map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>` : ''}
        </div>
        <div class="mfoot"><button type="button" class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-primary">${icon('plus', 16)}Criar post</button></div>
      </form>`, m => {
      m.querySelector('#form-novo').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const p = Banco.normalizarPost({
          id: Banco.uid(), titulo: fd.get('titulo').trim() || 'Post sem título', data: fd.get('data'), hora: fd.get('hora'),
          tipo: fd.get('tipo'), objetivo: fd.get('objetivo'), redes: fd.getAll('redes'), cliente: (fd.get('cliente') || '').trim(),
        });
        DB.posts.push(p); salvar(); fecharModal();
        location.hash = `#/post/${p.id}`;
        toast('Post criado');
      });
    });
  }

  async function verMidia(p, mid) {
    const m = p.midias.find(x => x.id === mid);
    if (!m) return;
    const u = await Midias.url(mid);
    if (!u) { toast('Não foi possível abrir este arquivo agora', 'alert'); return; }
    if (m.tipo === 'arquivo') { window.open(u, '_blank'); return; }
    modalRoot.innerHTML = `<div class="scrim" data-act="fechar-modal"></div>
      <div class="visor" role="dialog" aria-modal="true" aria-label="${esc(m.nome)}">
        <div class="visor-topo"><span>${esc(m.nome)}</span><button class="icon-btn sm" data-act="baixar-midia" data-mid="${m.id}" title="Baixar" aria-label="Baixar ${esc(m.nome)}">${icon('download', 15)}</button><button class="icon-btn sm" data-act="fechar-modal" title="Fechar" aria-label="Fechar">${icon('x', 15)}</button></div>
        ${m.tipo === 'video' ? `<video src="${u}" controls autoplay playsinline></video>` : `<img src="${u}" alt="${esc(m.nome)}">`}
      </div>`;
  }

  /* ================= AÇÕES ================= */
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.tagName === 'FORM' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'checkbox')) return;
    const act = el.dataset.act, r = rota(), p = r.nome === 'post' ? porId(r.id) : null;
    if (act === 'anexar' || act === 'importar') return;
    if (act === 'publicado') return; // tratado no change
    switch (act) {
      case 'fechar-modal': fecharModal(); break;
      case 'novo-post': modalNovoPost(el.dataset.data); break;
      case 'mapa': {
        const q = porId(el.dataset.id), rd = el.dataset.rede;
        if (!q) break;
        if (q.publicadoEm[rd]) { delete q.publicadoEm[rd]; q.redes = q.redes.filter(x => x !== rd); }
        else if (q.redes.includes(rd)) q.publicadoEm[rd] = new Date().toISOString();
        else q.redes.push(rd);
        ajustarStatus(q); tocar(q); salvar(); render();
        break;
      }
      case 'status': if (p) {
        const v = el.dataset.v;
        if (v === 'publicado') p.redes.forEach(x => { if (!p.publicadoEm[x]) p.publicadoEm[x] = new Date().toISOString(); });
        else p.publicadoEm = {};
        p.status = v; tocar(p); salvar(); render();
      } break;
      case 'tipo': if (p) { p.tipo = el.dataset.v; tocar(p); salvar(); render(); } break;
      case 'modelo': if (p) {
        const t = tipoDe(p.tipo), campo = viewEl.querySelector('[data-campo="conteudo"]');
        const aplicar = () => { p.conteudo = p.conteudo.trim() ? `${p.conteudo.trimEnd()}\n\n${t.modelo}` : t.modelo; tocar(p); salvar(); campo.value = p.conteudo; campo.focus(); };
        aplicar();
      } break;
      case 'copiar-legenda': if (p) {
        try { await navigator.clipboard.writeText(p.legenda); toast('Legenda copiada'); }
        catch (err) { const c = viewEl.querySelector('[data-campo="legenda"]'); c.select(); document.execCommand('copy'); toast('Legenda copiada'); }
      } break;
      case 'rede': if (p) {
        const v = el.dataset.v;
        p.redes = p.redes.includes(v) ? p.redes.filter(x => x !== v) : [...p.redes, v].sort((x, y) => REDES.findIndex(q => q.id === x) - REDES.findIndex(q => q.id === y));
        ajustarStatus(p); tocar(p); salvar(); render();
      } break;
      case 'ver-midia': if (p) verMidia(p, el.dataset.mid); break;
      case 'baixar-midia': if (p) {
        const m = p.midias.find(x => x.id === el.dataset.mid);
        if (!m) break;
        const blob = await Midias.arquivo(m.id).catch(() => null);
        if (!blob) { toast('Não foi possível baixar este arquivo agora', 'alert'); break; }
        const u = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = u; a.download = m.nome; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 4000);
      } break;
      case 'tirar-midia': if (p) {
        const m = p.midias.find(x => x.id === el.dataset.mid);
        confirmar('Remover a mídia?', `"${m.nome}" sai deste post e é apagada.`, 'Remover', async () => {
          await Midias.apagar(m.id, true).catch(() => {});
          p.midias = p.midias.filter(x => x.id !== m.id); tocar(p); salvar(); render(); toast('Mídia removida');
        });
      } break;
      case 'tirar-comentario': if (p) {
        confirmar('Apagar o comentário?', 'Ele sai deste post.', 'Apagar', () => {
          p.comentarios = p.comentarios.filter(c => c.id !== el.dataset.cid); salvar(); render();
        });
      } break;
      case 'duplicar': if (p) {
        const novo = Banco.normalizarPost(JSON.parse(JSON.stringify(p)));
        Object.assign(novo, { id: Banco.uid(), titulo: `${p.titulo} (cópia)`, status: 'ideia', publicadoEm: {}, comentarios: [], exemplo: false, criado: new Date().toISOString() });
        novo.midias = [];
        for (const m of p.midias) { const c = await Midias.copiar(m.id, m.nuvem).catch(() => null); if (c) novo.midias.push({ ...m, id: c.id, nuvem: c.nuvem }); }
        DB.posts.push(novo); salvar(); location.hash = `#/post/${novo.id}`; toast('Post duplicado');
      } break;
      case 'excluir': if (p) {
        confirmar('Excluir este post?', `"${p.titulo}" sai do calendário com as mídias e os comentários. Não dá para desfazer.`, 'Excluir post', async () => {
          for (const m of p.midias) await Midias.apagar(m.id, true).catch(() => {});
          DB.posts = DB.posts.filter(x => x.id !== p.id); salvar();
          location.hash = `#/dia/${p.data}`; toast('Post excluído');
        });
      } break;
      case 'tema': DB.settings.tema = Cosmos.aplicar(el.dataset.v); salvar(); render(); break;
      case 'rede-ativa': {
        const v = el.dataset.v, s = DB.settings;
        s.redes = s.redes.includes(v) ? s.redes.filter(x => x !== v) : REDES.map(x => x.id).filter(x => x === v || s.redes.includes(x));
        salvar(); render();
      } break;
      case 'exportar': {
        const blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `postagens-${hojeIso()}.json`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } break;
      case 'sair': confirmar('Sair do sistema?', 'Para entrar de novo, use o seu e-mail e senha. Os posts continuam salvos no banco.', 'Sair', async () => {
        const ok = await Nuvem.sair();
        if (!ok) toast('Uma alteração ainda não tinha subido. Ela fica neste navegador até você entrar de novo.', 'alert');
        telaAcesso();
      }); break;
      case 'limpar-exemplos':
        confirmar('Apagar os posts de exemplo?', 'Os posts que você criou continuam.', 'Apagar exemplos', () => {
          DB.posts = DB.posts.filter(x => !x.exemplo); salvar(); render(); toast('Exemplos apagados');
        });
        break;
    }
  });

  // Digitação na ficha do post: salva sozinho, sem redesenhar a tela.
  viewEl.addEventListener('input', e => {
    const campo = e.target.dataset.campo;
    if (e.target.dataset.act === 'autor') { DB.settings.autor = e.target.value.trim(); salvarLogo(); return; }
    if (!campo || ['data', 'hora', 'objetivo'].includes(campo)) return;
    const p = porId(rota().id);
    if (!p) return;
    p[campo] = e.target.value; tocar(p); salvarLogo();
    if (campo === 'legenda') document.getElementById('legenda-info').innerHTML = infoLegenda(p);
    if (campo === 'titulo') renderCaminho(rota());
  });
  viewEl.addEventListener('change', e => {
    const t = e.target, r = rota();
    if (t.dataset.act === 'anexar') { anexar(r.id, t.files); t.value = ''; return; }
    if (t.dataset.act === 'filtro-cliente') { UI.cliente = t.value; render(); return; }
    if (t.dataset.act === 'filtro-lista') { UI.lista[t.dataset.campo] = t.value; render(); return; }
    if (t.dataset.act === 'importar') { importar(t.files[0]); t.value = ''; return; }
    const p = r.nome === 'post' ? porId(r.id) : null;
    if (!p) return;
    if (t.dataset.act === 'publicado') {
      if (t.checked) p.publicadoEm[t.dataset.v] = new Date().toISOString(); else delete p.publicadoEm[t.dataset.v];
      ajustarStatus(p); tocar(p); salvar(); render(); return;
    }
    const campo = t.dataset.campo;
    if (campo === 'data' && !t.value) { t.value = p.data; return; }
    if (['data', 'hora', 'objetivo'].includes(campo)) { p[campo] = t.value; tocar(p); salvar(); render(); }
    if (campo === 'cliente') { p.cliente = t.value.trim(); salvar(); }
  });
  viewEl.addEventListener('submit', e => {
    if (e.target.dataset.act !== 'comentar') return;
    e.preventDefault();
    const p = porId(rota().id), fd = new FormData(e.target);
    const texto = (fd.get('texto') || '').trim();
    if (!p || !texto) return;
    if (fd.get('autor')) DB.settings.autor = fd.get('autor').trim();
    p.comentarios.push({ id: Banco.uid(), autor: DB.settings.autor || 'Eu', texto, em: new Date().toISOString() });
    tocar(p); salvar(); render();
    const lista = viewEl.querySelector('.coment-lista');
    if (lista) lista.lastElementChild.scrollIntoView({ block: 'nearest' });
  });
  viewEl.addEventListener('keydown', e => {
    if (e.target.name === 'texto' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.target.form.requestSubmit(); }
  });

  function importar(arquivo) {
    if (!arquivo) return;
    const leitor = new FileReader();
    leitor.onload = () => {
      try {
        const novo = JSON.parse(leitor.result);
        if (!Array.isArray(novo.posts)) throw new Error('sem posts');
        confirmar('Restaurar esta cópia?', `Ela tem ${plural(novo.posts.length, 'post', 'posts')} e substitui o que está aqui agora.`, 'Restaurar', () => {
          localStorage.setItem(Banco.CHAVE, JSON.stringify(novo));
          DB = Banco.carregar(); salvar(); Cosmos.aplicar(DB.settings.tema); render(); toast('Cópia restaurada');
        });
      } catch (err) { toast('Esse arquivo não é uma cópia do sistema de postagens', 'alert'); }
    };
    leitor.readAsText(arquivo);
  }

  /* ---------------- Teclado e busca ---------------- */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modalRoot.innerHTML) { fecharModal(); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('busca').focus(); return; }
    const digitando = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || modalRoot.innerHTML;
    if (digitando || e.metaKey || e.ctrlKey || e.altKey) return;
    const r = rota();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const n = e.key === 'ArrowLeft' ? -1 : 1;
      if (r.nome === 'mes') location.hash = `#/mes/${somarMeses(r.id, n)}`;
      else if (r.nome === 'dia') location.hash = `#/dia/${somarDias(r.id, n)}`;
      else if (r.nome === 'meses') location.hash = `#/meses/${Number(r.id) + n}`;
    }
    if (e.key === 'n' && r.nome !== 'post') modalNovoPost(r.nome === 'dia' ? r.id : undefined);
  });
  topEl.addEventListener('input', e => { if (e.target.id === 'busca') buscar(e.target.value); });
  topEl.addEventListener('keydown', e => {
    if (e.target.id !== 'busca') return;
    if (e.key === 'Enter') { const a = document.querySelector('#busca-res a.on'); if (a) { location.hash = a.getAttribute('href'); e.target.value = ''; buscar(''); e.target.blur(); } }
    if (e.key === 'Escape') { e.target.value = ''; buscar(''); e.target.blur(); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('.search')) { const r = document.getElementById('busca-res'); if (r) r.classList.add('hidden'); } });

  /* ---------------- Início ---------------- */
  Cosmos.aplicar(DB.settings.tema);
  montarTopo();
  if (!localStorage.getItem(Banco.CHAVE)) salvar();
  addEventListener('hashchange', () => { fecharModal(); render(); window.scrollTo(0, 0); });
  // Outra aba mudou os dados: recarrega.
  addEventListener('storage', e => { if (e.key === Banco.CHAVE) { DB = Banco.carregar(); render(); } });
  render();

  /* ---------------- Entrar e banco de dados ----------------
     Com o banco ligado (js/config.js), sem sessão nada aparece: só a tela de entrada.
     O acesso é o mesmo do sistema de projetos (e-mail e senha do dono). */
  function telaAcesso() {
    if (document.getElementById('acesso')) return;
    fecharModal();
    const el = document.createElement('div');
    el.id = 'acesso'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'acesso-t');
    el.innerHTML = `<div class="acesso-cartao"><div class="acesso-marca">${BRAND_MARK}<span>Gestão de Postagens</span></div><div id="acesso-corpo"><p class="acesso-sub">Conferindo o acesso…</p></div></div>`;
    document.body.appendChild(el);
    document.documentElement.classList.add('sem-acesso');
    montarAcesso();
  }
  async function montarAcesso() {
    const corpo = document.getElementById('acesso-corpo'); if (!corpo) return;
    let existe = true;
    try { existe = await Nuvem.existeDono(); } catch (e) { corpo.innerHTML = `<h1 id="acesso-t">Sem conexão<span class="ponto">.</span></h1><p class="acesso-sub">Não foi possível falar com o banco de dados. Confira a internet e recarregue a página.</p>`; return; }
    if (!existe) { corpo.innerHTML = `<h1 id="acesso-t">Acesso ainda não criado<span class="ponto">.</span></h1><p class="acesso-sub">Crie o seu acesso no sistema de projetos. Depois é só entrar aqui com o mesmo e-mail e senha.</p>`; return; }
    corpo.innerHTML = `<h1 id="acesso-t">Entrar<span class="ponto">.</span></h1>
      <p class="acesso-sub">Use o mesmo e-mail e senha do sistema de projetos.</p>
      <form id="acesso-form" class="acesso-form" novalidate>
        <label class="field"><span>E-mail</span><input type="email" name="email" autocomplete="username" required></label>
        <label class="field"><span>Senha</span><input type="password" name="senha" autocomplete="current-password" required></label>
        <p class="acesso-erro" id="acesso-erro" role="alert"></p>
        <button class="btn btn-primary" type="submit">Entrar</button>
      </form>`;
    const form = document.getElementById('acesso-form'), erro = document.getElementById('acesso-erro');
    setTimeout(() => form.elements.email.focus(), 30);
    form.addEventListener('submit', async e => {
      e.preventDefault(); erro.textContent = '';
      const email = form.elements.email.value.trim(), senha = form.elements.senha.value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { erro.textContent = 'Digite um e-mail válido.'; form.elements.email.focus(); return; }
      if (!senha) { erro.textContent = 'Digite a senha.'; form.elements.senha.focus(); return; }
      const b = form.querySelector('button'); b.disabled = true; b.textContent = 'Entrando…';
      try {
        const r = await Nuvem.entrar(email, senha);
        if (!r.ok) {
          b.disabled = false; b.textContent = 'Entrar';
          erro.textContent = r.erro === 'bloqueado' ? 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.' : 'E-mail ou senha não conferem.';
          return;
        }
        document.getElementById('acesso')?.remove(); document.documentElement.classList.remove('sem-acesso');
        render(); toast('Bem-vindo');
        setTimeout(subirPendentes, 3000);
      } catch (err) { b.disabled = false; b.textContent = 'Entrar'; erro.textContent = 'Não foi possível agora. Confira a internet e tente de novo.'; }
    });
  }

  if (window.Nuvem && Nuvem.ativo) {
    if (!Nuvem.sessao()) telaAcesso();
    Nuvem.iniciar({
      chave: Banco.CHAVE,
      // Navegador que só tem os posts de exemplo: adota o que está no banco.
      novo: () => DB.posts.every(p => p.exemplo),
      obter: () => DB,
      trocar: novo => {
        try { localStorage.setItem(Banco.CHAVE, JSON.stringify(novo)); } catch (e) { /* sem espaço */ }
        DB = Banco.carregar(); Cosmos.aplicar(DB.settings.tema); render();
      },
      // Alguém digitando ou com uma janela aberta: a busca espera, para não trocar os dados no meio.
      ocupado: () => !!modalRoot.innerHTML.trim() || (viewEl.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)),
      aviso: msg => toast(msg, 'alert'),
      semAcesso: () => telaAcesso(),
      sincronizou: () => {},
    });
    if (Nuvem.sessao()) setTimeout(subirPendentes, 3000);
  }
})();
