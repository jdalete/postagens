/* Gestão de Postagens: calendário editorial, controle do dia e ficha de cada post.
   Telas: #/mes/AAAA-MM · #/meses/AAAA · #/dia/AAAA-MM-DD · #/post/<id> · #/lista · #/ajustes */
(() => {
  'use strict';
  // Quem entrou: dono (vê e edita tudo) · editar (time) · ver (time, só vê) · cliente (só vê os posts dele)
  const PAPEL = window.Nuvem && Nuvem.ativo && Nuvem.sessao() ? Nuvem.papel() : 'dono';
  const LEITURA = PAPEL === 'ver' || PAPEL === 'cliente', CLIENTE = PAPEL === 'cliente';
  document.documentElement.dataset.papel = PAPEL;
  document.documentElement.classList.toggle('leitura', LEITURA);
  // Quem só vê não guarda nada neste navegador: tudo vem do banco a cada abertura.
  let DB = LEITURA ? Banco.vazio() : Banco.carregar();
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
    if (LEITURA) return;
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

  // O post fica "Publicado" quando já saiu em pelo menos uma rede; as outras aparecem como pendentes.
  const pendenteEm = (p, r) => p.status === 'publicado' && p.redes.includes(r) && !p.publicadoEm[r];
  const redesPendentes = p => p.redes.filter(r => pendenteEm(p, r)).map(redeDe).filter(Boolean);
  // Agendado vira Publicado sozinho no banco, na hora marcada (ferramentas/publicar-agendados.sql). autoPub = horário já tratado.
  const horarioDe = p => `${p.data}T${p.hora || '23:59'}`;
  const agoraBrasilia = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16).replace(' ', 'T');
  const horarioPassou = p => horarioDe(p) <= agoraBrasilia();
  const textoHorario = p => `${dataCurta(p.data)} às ${p.hora || '23:59'}`;
  // Voltou para Agendado depois da hora: foi de propósito (não saiu), então não marca de novo até mudar a data.
  function voltouAgendado(p) { p.status = 'agendado'; if (horarioPassou(p)) p.autoPub = horarioDe(p); }
  function ajustarStatus(p) {
    Object.keys(p.publicadoEm).forEach(r => { if (!p.redes.includes(r)) delete p.publicadoEm[r]; });
    if (p.redes.some(r => p.publicadoEm[r])) p.status = 'publicado';
    else if (p.status === 'publicado') voltouAgendado(p);
  }
  function tocar(p) {
    p.atualizado = new Date().toISOString();
    if (ajustarEtapa(p)) mostrarEtapa(p);
  }
  // Etapa mudou sozinha enquanto a ficha está aberta: troca só o topo e o quadro de aprovação (sem tirar o cursor do texto).
  function mostrarEtapa(p) {
    const r = rota();
    if (r.nome !== 'post' || r.id !== p.id) return;
    const topo = viewEl.querySelector('.post-topo');
    if (!topo) return;
    topo.querySelector('.post-resumo').outerHTML = resumoPost(p);
    topo.querySelector('.seg-status').outerHTML = segEtapas(p);
    const ap = viewEl.querySelector('#bloco-aprovacao');
    if (ap) ap.innerHTML = blocoAprovacao(p);
    centralizarEtapa();
    toast(`O post passou para ${statusDe(p.status).nome}`, 'flag');
  }

  // Tema escolhido por quem só vê: fica neste aparelho (o dele não muda o do administrador).
  function temaLocal(v) {
    try { if (v) localStorage.setItem('gestao-postagens.tema', v); return localStorage.getItem('gestao-postagens.tema'); } catch (e) { return null; }
  }
  if (LEITURA && temaLocal()) DB.settings.tema = Cosmos.aplicar(temaLocal());

  /* ---------------- Clientes do sistema de projetos ---------------- */
  const CHAVE_CLIENTES = 'gestao-postagens.clientes';
  let CLIENTES = (() => { try { return LEITURA ? [] : JSON.parse(localStorage.getItem(CHAVE_CLIENTES) || '[]'); } catch (e) { return []; } })();
  const clienteDe = id => CLIENTES.find(c => c.id === id);
  const semAcento = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const editandoAlgo = () => viewEl.contains(document.activeElement) && (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable);
  async function carregarClientes() {
    if (CLIENTE || !(window.Nuvem && Nuvem.ativo && Nuvem.sessao())) return;
    try {
      const lista = await Nuvem.chamar('post_clientes');
      if (!Array.isArray(lista)) return;
      CLIENTES = lista;
      try { localStorage.setItem(CHAVE_CLIENTES, JSON.stringify(lista)); } catch (e) { /* sem espaço */ }
      ligarClientesAntigos();
      if (['post', 'acessos', 'dia'].includes(rota().nome) && !editandoAlgo() && !modalRoot.innerHTML) render();
    } catch (e) { /* sem internet: fica a lista guardada */ }
  }
  // Posts com o nome do cliente digitado à mão: liga ao cadastro quando o nome bate (sem contar acentos e maiúsculas).
  function ligarClientesAntigos() {
    if (LEITURA || !CLIENTES.length) return;
    let mudou = false;
    DB.posts.forEach(p => {
      if (p.clienteId) { const c = clienteDe(p.clienteId); if (c && c.nome !== p.cliente) { p.cliente = c.nome; mudou = true; } return; }
      if (!p.cliente) return;
      const c = CLIENTES.find(x => semAcento(x.nome) === semAcento(p.cliente));
      if (c) { p.clienteId = c.id; p.cliente = c.nome; mudou = true; }
    });
    if (mudou) salvar();
  }
  // Seletor de cliente com os cadastros do sistema de projetos
  function seletorCliente(p, attrs) {
    const id = p ? p.clienteId : ((CLIENTES.find(c => c.nome === UI.cliente) || {}).id || '');
    const texto = p ? p.cliente : '';
    const atual = id && clienteDe(id);
    const solto = !atual && texto ? `<option value="" data-solto="1" selected>${esc(texto)} (não está no sistema de projetos)</option>` : '';
    return `<select ${attrs}>${solto}<option value=""${!atual && !texto ? ' selected' : ''}>Sem cliente</option>${CLIENTES.map(c => `<option value="${esc(c.id)}"${c.id === id ? ' selected' : ''}>${esc(c.nome)}${c.empresas && c.empresas.length ? ` · ${esc(c.empresas.join(', '))}` : ''}</option>`).join('')}</select>`;
  }

  /* ---------------- Peças visuais ---------------- */
  const pillStatus = p => `<span class="pill st-${p.status}">${statusDe(p.status).nome}</span>${atrasado(p) ? '<span class="pill late">Atrasado</span>' : ''}${pillPendente(p)}`;
  const pillPendente = p => {
    const f = redesPendentes(p);
    return f.length ? `<span class="pill pend" title="Falta publicar em: ${esc(f.map(r => r.nome).join(', '))}">${icon('clock', 12)}<span>${f.length === 1 ? `${esc(nomeRede(f[0]))} pendente` : `${f.length} redes pendentes`}</span></span>` : '';
  };
  const redeIc = (r, tam = 14, pub, pend) => `<span class="rede-ic${pub ? ' pub' : ''}${pend ? ' pend' : ''}" style="--rc:${r.cor}" title="${esc(r.nome)}${pub ? ' · publicado' : pend ? ' · pendente' : ''}">${icon(r.icone, tam)}${pend ? `<i class="selo-pend">${icon('clock', 9)}</i>` : ''}</span>`;
  const redesDoPost = (p, tam) => p.redes.map(redeDe).filter(Boolean).map(r => redeIc(r, tam, p.publicadoEm[r.id], pendenteEm(p, r.id))).join('');
  const tipoTag = p => { const t = tipoDe(p.tipo); return `<span class="tipo-tag">${icon(t.icone, 14)}${esc(t.nome)}</span>`; };

  /* ---------------- Rotas ---------------- */
  function rota() {
    const partes = (location.hash || '#/').replace(/^#\/?/, '').split('/');
    const nome = partes[0] || 'mes', id = partes.slice(1).join('/');
    if (nome === 'mes') return { nome: 'mes', id: /^\d{4}-\d{2}$/.test(id) ? id : UI.ultimoMes };
    if (nome === 'meses') return { nome: 'meses', id: /^\d{4}$/.test(id) ? id : UI.ultimoMes.slice(0, 4) };
    if (nome === 'dia') return { nome: 'dia', id: /^\d{4}-\d{2}-\d{2}$/.test(id) ? id : hojeIso() };
    if (['post', 'lista', 'ajustes', 'acessos'].includes(nome)) return { nome, id };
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
      ['lista', '#/lista', 'list', 'Lista', LEITURA ? 0 : atr],
      ...(PAPEL === 'dono' && window.Nuvem && Nuvem.ativo ? [['acessos', '#/acessos', 'users', 'Acessos']] : []),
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
      ${LEITURA ? '' : `<button class="btn btn-primary btn-novo" data-act="novo-post" title="Novo post">${icon('plus', 18)}<span>Novo post</span></button>`}`;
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
    else if (r.nome === 'acessos') partes = [['Ajustes', '#/ajustes'], ['Time e acessos']];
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
    if (!cs.length || CLIENTE) return '';
    return `<label class="sel-pill" title="Filtrar por cliente">${icon('users', 16)}<select data-act="filtro-cliente" aria-label="Cliente"><option value="">Todos os clientes</option>${cs.map(c => `<option${c === UI.cliente ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
  }

  /* ================= TELAS ================= */
  const VIEWS = {};

  /* ---------- Calendário do mês ---------- */
  // Para o cliente: os posts que esperam a aprovação dele, em qualquer mês.
  function esperandoAprovacao() {
    const lista = DB.posts.filter(p => p.status === 'aprovacao').sort(ordenar);
    if (!lista.length) return '';
    return `<section class="panel aprov aprov-espera aprov-lista">
        <div class="aprov-topo">${icon('clock', 20)}<div><h3>${lista.length === 1 ? '1 post espera' : `${lista.length} posts esperam`} a sua aprovação</h3><p>Abra o post, confira e aprove ou peça alteração.</p></div></div>
        <ul>${lista.map(p => `<li><a href="#/post/${p.id}">${icon(tipoDe(p.tipo).icone, 15)}<span>${esc(p.titulo)}</span><small>${dataCurta(p.data)}${p.hora ? ' · ' + p.hora : ''}</small>${icon('right', 15)}</a></li>`).join('')}</ul>
      </section>`;
  }

  // Arrastar um post do calendário para outro dia. Ao soltar, confirma o horário.
  let arrastado = null;
  viewEl.addEventListener('dragstart', e => {
    const el = e.target.closest && e.target.closest('.cal-post[data-post]');
    if (!el || LEITURA) return;
    arrastado = el.dataset.post;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', arrastado);
    el.classList.add('arrastando');
    document.documentElement.classList.add('movendo-post');
  });
  viewEl.addEventListener('dragend', () => {
    arrastado = null;
    document.documentElement.classList.remove('movendo-post');
    viewEl.querySelectorAll('.arrastando, .cal-dia.alvo').forEach(x => x.classList.remove('arrastando', 'alvo'));
  });
  viewEl.addEventListener('dragover', e => {
    const dia = arrastado && e.target.closest && e.target.closest('.cal-dia[data-dia]');
    if (!dia) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!dia.classList.contains('alvo')) { viewEl.querySelectorAll('.cal-dia.alvo').forEach(x => x.classList.remove('alvo')); dia.classList.add('alvo'); }
  });
  viewEl.addEventListener('dragleave', e => {
    const dia = e.target.closest && e.target.closest('.cal-dia.alvo');
    if (dia && !dia.contains(e.relatedTarget)) dia.classList.remove('alvo');
  });
  viewEl.addEventListener('drop', e => {
    const dia = arrastado && e.target.closest && e.target.closest('.cal-dia[data-dia]');
    if (!dia) return;
    e.preventDefault();
    const p = porId(arrastado), novo = dia.dataset.dia;
    dia.classList.remove('alvo');
    if (p && novo !== p.data) modalMover(p, novo);
  });
  function modalMover(p, novo) {
    abrirModal(`<h2>Mover post<span class="ponto">.</span></h2>
      <p class="msub"><b>${esc(p.titulo)}</b> sai de ${esc(dataLonga(p.data))} e vai para <b>${esc(dataLonga(novo))}</b>. Confira o horário.</p>
      <form id="form-mover">
        <div class="mcorpo"><div class="form-grid">
          <label class="field"><span>Dia</span><input type="date" name="data" value="${novo}" required></label>
          <label class="field"><span>Horário</span><input type="time" name="hora" value="${p.hora}" autofocus></label>
        </div></div>
        <div class="mfoot"><button type="button" class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-primary">${icon('calendar', 16)}Mover post</button></div>
      </form>`, m => m.querySelector('#form-mover').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target), data = fd.get('data');
      if (!data) return;
      p.data = data; p.hora = fd.get('hora') || '';
      tocar(p); salvar(); fecharModal(); render();
      toast(`Post movido para ${dataCurta(data)}${p.hora ? ' às ' + p.hora : ''}`, 'calendar');
    }));
  }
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
        <a class="cal-dia${fora ? ' fora' : ''}${iso === hoje ? ' hoje' : ''}${iso < hoje ? ' passado' : ''}${lista.length ? ' tem' : ''}" href="#/dia/${iso}" data-dia="${iso}" draggable="false" aria-label="${esc(dataLonga(iso))}: ${plural(lista.length, 'post', 'posts')}">
          <span class="cal-topo"><span class="cal-num">${d.getDate()}</span>${lista.length ? `<span class="cal-qtd${temAtraso ? ' atraso' : ''}"><b>${lista.length}</b><span>${lista.length === 1 ? "post" : "posts"}</span></span>` : ''}</span>
          ${lista.length ? `<span class="cal-posts">${lista.slice(0, 3).map(p => `<span class="cal-post st-${p.status}${atrasado(p) ? ' atraso' : ''}"${LEITURA ? '' : ` draggable="true" data-post="${p.id}" title="Arraste para outro dia"`}><i></i>${icon(tipoDe(p.tipo).icone, 12)}<span>${esc(p.titulo)}</span>${redesPendentes(p).length ? `<b class="cal-pend" title="Falta publicar em: ${esc(redesPendentes(p).map(r => r.nome).join(', '))}">${icon('clock', 12)}</b>` : ''}</span>`).join('')}${lista.length > 3 ? `<span class="cal-mais">+${lista.length - 3} ${lista.length - 3 === 1 ? 'outro' : 'outros'}</span>` : ''}</span>` : ''}
          ${redes.length ? `<span class="cal-redes">${redes.map(r => redeIc(r, 12, false, lista.some(p => pendenteEm(p, r.id)))).join('')}</span>` : ''}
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
      ${CLIENTE ? esperandoAprovacao() : ''}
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
          <span class="pc-redes">${p.redes.length ? p.redes.map(redeDe).filter(Boolean).map(r => `<span class="rede-nome${p.publicadoEm[r.id] ? ' pub' : pendenteEm(p, r.id) ? ' pend' : ''}" style="--rc:${r.cor}"${pendenteEm(p, r.id) ? ' title="Pendente: ainda não saiu nesta rede"' : ''}>${icon(r.icone, 13)}${esc(nomeRede(r))}${p.publicadoEm[r.id] ? icon('check', 12) : pendenteEm(p, r.id) ? icon('clock', 12) : ''}</span>`).join('') : '<span class="dim">Nenhuma rede escolhida</span>'}</span>
          <span class="pc-rodape">
            <span title="Mídias">${icon('image', 14)}${totalMidias(p)}</span>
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
          <div class="mapa-legenda"><span><i class="m-plan"></i>Planejado</span><span><i class="m-pend"></i>Pendente</span><span><i class="m-pub"></i>Publicado</span></div>
        </div>
        <div class="mapa-rolar">
          <table class="mapa-tab" style="--cols:${colunas.length}">
            <thead><tr><th class="mapa-post">Post</th>${colunas.map(r => `<th style="--rc:${r.cor}" title="${esc(r.nome)}">${icon(r.icone, 16)}<span>${esc(nomeRede(r))}</span></th>`).join('')}</tr></thead>
            <tbody>${posts.map(p => `<tr>
              <th class="mapa-post"><a href="#/post/${p.id}"><b>${esc(p.titulo)}</b><small>${p.hora || 'Sem horário'} · ${esc(tipoDe(p.tipo).nome)}</small></a></th>
              ${colunas.map(r => {
                const est = p.publicadoEm[r.id] ? 'pub' : pendenteEm(p, r.id) ? 'pend' : p.redes.includes(r.id) ? 'plan' : 'vazio';
                const txt = est === 'pub' ? 'Publicado' : est === 'pend' ? 'Pendente' : est === 'plan' ? 'Planejado' : 'Não vai sair aqui';
                return `<td><button class="mapa-cel ${est}" style="--rc:${r.cor}" data-act="mapa" data-id="${p.id}" data-rede="${r.id}" title="${esc(r.nome)}: ${txt}" aria-label="${esc(p.titulo)} no ${esc(r.nome)}: ${txt}">${est === 'pub' ? icon('check', 15) : est === 'pend' ? icon('clock', 15) : est === 'plan' ? '<i></i>' : ''}</button></td>`;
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

  // Grade de mídias da ficha. Quem só vê não tem o botão de remover.
  function midiaGrade(p, editar) {
    return p.midias.length ? `<div class="midia-grade${editar && p.midias.length > 1 ? ' ordenavel' : ''}">${p.midias.map((m, i) => `
              <figure class="midia${m.grande ? ' so-aqui' : ''}" data-mid="${m.id}"${m.grande ? ' title="Passa de 50 MB: fica só no computador onde foi anexado"' : ''}>
                <button class="midia-ver" data-act="ver-midia" data-mid="${m.id}" title="Abrir ${esc(m.nome)}">
                  ${m.tipo === 'arquivo' ? `<span class="midia-arq">${icon('file', 28)}</span>` : '<img alt="" loading="lazy" draggable="false">'}
                  ${m.tipo === 'video' ? `<span class="midia-play">${icon('play', 18)}</span>` : ''}
                </button>
                ${editar && p.midias.length > 1 ? `<span class="midia-ordem">${i + 1}</span>` : ''}
                <figcaption><span title="${esc(m.nome)}">${esc(m.nome)}</span><small>${m.tipo === 'imagem' && m.w ? `${m.w}×${m.h} · ` : ''}${m.tipo === 'video' && m.duracao ? `${Math.round(m.duracao)}s · ` : ''}${tamanho(m.tamanho)}</small></figcaption>
                <span class="midia-acoes">
                  <button class="icon-btn sm" data-act="baixar-midia" data-mid="${m.id}" title="Baixar" aria-label="Baixar ${esc(m.nome)}">${icon('download', 15)}</button>
                  ${editar ? `<button class="icon-btn sm danger" data-act="tirar-midia" data-mid="${m.id}" title="Remover" aria-label="Remover ${esc(m.nome)}">${icon('trash', 15)}</button>` : ''}
                </span>
              </figure>`).join('')}</div>` : '';
  }

  // Links de arquivos pesados (Drive, Dropbox, WeTransfer): abrem numa aba nova.
  const urlSegura = u => /^https?:\/\/[^\s]+$/i.test(String(u || '').trim()) ? String(u).trim() : '';
  function origemLink(url) {
    try {
      const u = new URL(url), h = u.hostname.replace(/^www\./, '');
      if (/(^|\.)(drive|docs)\.google\.com$/.test(h)) return /\/folders\//.test(u.pathname) ? 'Pasta do Google Drive' : 'Google Drive';
      if (/dropbox\.com$/.test(h)) return 'Dropbox';
      if (/wetransfer\.com$|we\.tl$/.test(h)) return 'WeTransfer';
      return h;
    } catch (e) { return 'Link'; }
  }
  const totalMidias = p => p.midias.length + (p.links || []).length;
  function linksLista(p, editar) {
    const ls = (p.links || []).filter(l => urlSegura(l.url));
    return ls.length ? `<ul class="links-midia">${ls.map(l => `
              <li class="link-item">
                <a class="link-abrir" href="${esc(urlSegura(l.url))}" target="_blank" rel="noopener noreferrer" title="Abrir em uma aba nova">
                  <span class="link-ic">${icon(/Pasta/.test(origemLink(l.url)) ? 'folder' : 'link', 18)}</span>
                  <span class="link-txt"><b>${esc(l.nome || origemLink(l.url))}</b><small>${esc(origemLink(l.url))}</small></span>
                  <span class="link-ir">${icon('external', 15)}</span>
                </a>
                ${editar ? `<span class="link-acoes"><button class="icon-btn sm" data-act="editar-link" data-lid="${l.id}" title="Editar link" aria-label="Editar ${esc(l.nome || 'link')}">${icon('edit', 15)}</button><button class="icon-btn sm danger" data-act="tirar-link" data-lid="${l.id}" title="Remover link" aria-label="Remover ${esc(l.nome || 'link')}">${icon('trash', 15)}</button></span>` : ''}
              </li>`).join('')}</ul>` : '';
  }
  function modalLink(p, l) {
    abrirModal(`<h2>${l ? 'Editar link' : 'Link do Drive'}<span class="ponto">.</span></h2>
      <p class="msub">Para arquivos pesados demais para anexar. Cole o link de compartilhamento do Google Drive (ou Dropbox, WeTransfer). Confira se ele está liberado para quem tem o link.</p>
      <form id="form-link">
        <div class="mcorpo">
          <label class="field"><span>Link</span><input class="input" type="url" name="url" value="${l ? esc(l.url) : ''}" required placeholder="https://drive.google.com/…" autofocus></label>
          <label class="field"><span>Nome <small class="dim">(opcional)</small></span><input class="input" name="nome" value="${l ? esc(l.nome || '') : ''}" maxlength="120" placeholder="Ex.: Vídeo final em 4K"></label>
        </div>
        <div class="mfoot"><button type="button" class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-primary">${icon('link', 16)}${l ? 'Salvar link' : 'Adicionar link'}</button></div>
      </form>`, m => m.querySelector('#form-link').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target), url = urlSegura(fd.get('url')), nome = String(fd.get('nome') || '').trim();
      if (!url) { toast('O link precisa começar com https://', 'alert'); return; }
      p.links = p.links || [];
      if (l) Object.assign(l, { url, nome });
      else p.links.push({ id: Banco.uid(), url, nome, em: new Date().toISOString() });
      tocar(p); salvar(); fecharModal(); render();
      toast(l ? 'Link atualizado' : 'Link adicionado', 'link');
    }));
  }

  /* ---------- Ficha do post ---------- */
  VIEWS.post = id => {
    const p = porId(id);
    if (!p) return `<section class="empty-state"><h3>Post não encontrado</h3><p>Ele pode ter sido excluído.</p><a class="btn" href="#/mes/${UI.ultimoMes}">Voltar ao calendário</a></section>`;
    if (LEITURA) return postLeitura(p);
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
        ${resumoPost(p)}
        ${segEtapas(p)}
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
              <div class="panel-acoes"><button class="btn sm" data-act="modelo" title="Coloca a estrutura de ${esc(t.nome)} no conteúdo">${icon('sparkle', 15)}Usar modelo</button><button class="btn sm" data-act="copiar-campo" data-v="conteudo" title="Copia com a formatação, para colar no Notion">${icon('copy', 15)}Copiar</button></div>
            </div>
            <div class="recolhe">${Editor.campo({ nome: 'conteudo', html: Editor.htmlDe(p.conteudoFmt, p.conteudo), placeholder: `${t.dica}. Cole do Notion ou use # para título, - para lista, [] para tarefa.`, classe: 'input campo-grande', rotulo: 'Conteúdo' })}${botaoVerMais}</div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <div><h3>Legenda</h3><p class="sub">O texto que vai junto do post.</p></div>
              <button class="btn sm" data-act="copiar-campo" data-v="legenda" title="Copia o texto para colar na rede social ou no Notion">${icon('copy', 15)}Copiar</button>
            </div>
            ${Editor.campo({ nome: 'legenda', html: Editor.htmlDe(p.legendaFmt, p.legenda), placeholder: 'Escreva a legenda, com a chamada para ação e as hashtags', classe: 'input campo-grande campo-legenda', rotulo: 'Legenda' })}
            <div class="legenda-info" id="legenda-info">${infoLegenda(p)}</div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <div><h3>Mídia</h3><p class="sub">${totalMidias(p) ? plural(totalMidias(p), 'item anexado', 'itens anexados') + (p.midias.length > 1 ? '. Arraste para mudar a ordem.' : '') : 'Imagens, vídeos ou outros arquivos do post.'}</p></div>
              <div class="panel-acoes"><button class="btn sm" data-act="novo-link" title="Para arquivos pesados: cole o link do Google Drive">${icon('link', 15)}Link do Drive</button><label class="btn sm">${icon('paperclip', 15)}Anexar<input type="file" multiple hidden data-act="anexar"></label></div>
            </div>
            <label class="soltar" id="soltar">
              <input type="file" multiple hidden data-act="anexar">
              ${icon('upload', 22)}<span><b>Arraste os arquivos aqui</b> ou clique para escolher</span><small>Fotos, vídeos, PDFs, até 50 MB cada. Arquivo mais pesado? Use o botão Link do Drive.</small>
            </label>
            ${linksLista(p, true)}
            ${midiaGrade(p, true)}
          </section>
        </div>

        <aside class="post-lado">
          <div id="bloco-aprovacao">${blocoAprovacao(p)}</div>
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
              <label class="pub-linha" style="--rc:${r.cor}">${icon(r.icone, 15)}<span>${esc(r.nome)}</span>${p.publicadoEm[r.id] ? `<small>${quando(p.publicadoEm[r.id].length > 16 ? p.publicadoEm[r.id] : p.publicadoEm[r.id] + ':00')}</small>` : pendenteEm(p, r.id) ? `<small class="pend">${icon('clock', 13)}Pendente</small>` : ''}<input type="checkbox" data-act="publicado" data-v="${r.id}"${p.publicadoEm[r.id] ? ' checked' : ''}><i class="chave"></i></label>`).join('')}</div></div>` : ''}
            <label class="field bloco"><span>Objetivo</span>
              <select data-campo="objetivo"><option value="">Escolha o objetivo</option>${OBJETIVOS.map(o => `<option value="${o.id}"${o.id === p.objetivo ? ' selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>
              <small class="ajuda" id="obj-desc">${ob ? esc(ob.desc) : 'Para que serve este post'}</small>
            </label>
            <div class="field bloco"><span id="rot-objnota">Detalhe do objetivo</span>${Editor.campo({ nome: 'objetivoNota', html: Editor.htmlDe(p.objetivoNotaFmt, p.objetivoNota), placeholder: 'Ex.: levar 20 pessoas para o WhatsApp', classe: 'input campo-curto', rotulo: 'Detalhe do objetivo' })}</div>
            ${CLIENTES.length ? `<label class="field bloco"><span>Cliente</span>${seletorCliente(p, 'data-campo="clienteId"')}
              <small class="ajuda">${p.clienteId ? `${esc(p.cliente)} vê este post quando entra com o e-mail dele.${PAPEL === 'dono' ? ' <a class="mini-link" href="#/acessos">Ver acessos</a>' : ''}` : 'Os clientes vêm do sistema de projetos.'}</small></label>`
              : `<label class="field bloco"><span>Cliente</span><input data-campo="cliente" value="${esc(p.cliente)}" list="lista-clientes" placeholder="Para qual cliente é este post"><datalist id="lista-clientes">${cs.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>`}
            <div class="lado-acoes">
              <button class="btn sm" data-act="duplicar">${icon('duplicate', 15)}Duplicar</button>
              <button class="btn sm btn-danger" data-act="excluir">${icon('trash', 15)}Excluir</button>
            </div>
          </section>

          <section class="panel comentarios">
            <div class="panel-head"><h3>Comentários</h3><span class="sub">${p.comentarios.length || ''}</span></div>
            ${p.comentarios.length ? `<ul class="coment-lista">${p.comentarios.map(c => `
              <li><span class="avatar" style="background:${corPessoa(c.autor)}">${esc(iniciais(c.autor))}</span>
                <div><p class="coment-topo"><b>${esc(c.autor)}</b><small>${quando(c.em)}</small><button class="icon-btn ghost sm" data-act="tirar-comentario" data-cid="${c.id}" title="Apagar comentário" aria-label="Apagar comentário">${icon('x', 14)}</button></p><div class="coment-texto rt-ver">${Editor.htmlDe(c.fmt, c.texto)}</div></div></li>`).join('')}</ul>` : '<p class="coment-vazio">Nenhum comentário ainda. Use para pedir ajustes, registrar a aprovação do cliente ou deixar recados para a equipe.</p>'}
            <form class="coment-novo" data-act="comentar">
              ${DB.settings.autor ? '' : '<input class="input" name="autor" placeholder="Seu nome" required autocomplete="name">'}
              ${Editor.campo({ nome: 'comentario', placeholder: 'Escreva um comentário', classe: 'input campo-coment', rotulo: 'Comentário' })}
              <div class="coment-pe"><small>${DB.settings.autor ? `Comentando como <b>${esc(DB.settings.autor)}</b>` : 'O nome fica salvo para os próximos'}</small><button class="btn btn-primary sm">${icon('send', 14)}Comentar</button></div>
            </form>
          </section>
        </aside>
      </div>`;
  };


  const resumoPost = p => `<div class="post-resumo">${tipoTag(p)}<span class="pc-hora">${icon('calendar', 14)}${dataCurta(p.data)}${p.hora ? ' · ' + p.hora : ''}</span>${pillStatus(p)}</div>`;
  // Ideia, Em produção e Em aprovação andam sozinhas pelo que o post tem; qualquer etapa também pode ser escolhida à mão.
  const etapaNoAuto = p => !p.etapaManual && ETAPAS_AUTO.includes(p.status);
  function segEtapas(p) {
    const auto = etapaNoAuto(p);
    return `<div class="seg-etapas"><div class="seg seg-status" role="group" aria-label="Etapa do post">${STATUS.map(s => {
      const ehAuto = ETAPAS_AUTO.includes(s.id);
      return `<button class="${p.status === s.id ? 'on' : ''} st-${s.id}${ehAuto ? ' auto' : ''}" data-act="status" data-v="${s.id}" aria-pressed="${p.status === s.id}" title="Marcar como ${s.nome}">${s.nome}</button>`;
    }).join('')}</div>${auto
      ? `<small class="etapa-dica">${icon('sparkle', 13)}<span>Automática: nada escrito é Ideia, com texto é Em produção, com legenda e mídia vai para aprovação. Clique numa etapa para escolher à mão.</span></small>`
      : p.status === 'agendado' ? `<small class="etapa-dica${p.autoPub === horarioDe(p) ? ' parado' : ''}">${icon(p.autoPub === horarioDe(p) ? 'alert' : 'clock', 13)}<span>${p.autoPub === horarioDe(p) ? 'O horário já passou e o post não será marcado sozinho. Mude a data ou marque Publicado.' : `Vai para Publicado sozinho em ${textoHorario(p)}${p.hora ? '' : ', por estar sem horário'}.`}</span></small>`
      : `<small class="etapa-dica manual">${icon('edit', 13)}<span>Etapa escolhida à mão: ela não muda sozinha. <button class="link-btn" data-act="etapa-auto">Voltar ao automático</button></span></small>`}</div>`;
  }
  const primeiroNome = n => String(n || '').trim().split(/\s+/)[0] || 'O cliente';
  // Quadro de aprovação na ficha de quem edita (e de quem só vê, sem botões).
  function blocoAprovacao(p, comBotoes = true) {
    const a = p.aprovacao;
    if (p.status === 'aprovacao') return `<section class="panel aprov aprov-espera">
        <div class="aprov-topo">${icon('clock', 18)}<div><h3>Esperando aprovação</h3>
        <p>${p.clienteId ? `${esc(p.cliente)} vê os botões Aprovar e Pedir alteração ao abrir este post pelo link.` : 'Escolha o cliente na ficha para ele aprovar pelo link dele.'}</p></div></div>
        ${comBotoes ? `<div class="aprov-acoes"><button class="btn sm" data-act="pedir-alteracao">${icon('edit', 15)}Registrar alteração</button><button class="btn sm btn-primary" data-act="aprovar">${icon('check', 15)}Marcar aprovado</button></div>` : ''}
      </section>`;
    if (a && a.estado === 'alterar' && ETAPAS_AUTO.includes(p.status)) {
      const pronto = p.etapaManual || etapaAutomatica({ ...p, aprovacao: null }) === 'aprovacao';
      return `<section class="panel aprov aprov-alterar">
        <div class="aprov-topo">${icon('alert', 18)}<div><h3>${esc(primeiroNome(a.por))} pediu alteração</h3><p class="aprov-quando">${quando(a.em)}</p></div></div>
        <blockquote class="aprov-nota">${esc(a.nota)}</blockquote>
        ${comBotoes ? `<div class="aprov-acoes"><button class="btn sm btn-primary" data-act="reenviar"${pronto ? '' : ' disabled'}>${icon('send', 15)}Reenviar para aprovação</button></div>
        ${pronto ? '' : '<small class="ajuda">Para reenviar, o post precisa ter legenda e mídia.</small>'}` : ''}
      </section>`;
    }
    if (a && a.estado === 'aprovado' && !ETAPAS_AUTO.includes(p.status)) return `<section class="panel aprov aprov-ok">
        <div class="aprov-topo">${icon('check', 18)}<div><h3>Aprovado por ${esc(primeiroNome(a.por))}</h3><p class="aprov-quando">${quando(a.em)}</p></div></div>
      </section>`;
    return '';
  }
  // Quadro do cliente: aprovar ou pedir alteração.
  function aprovacaoCliente(p) {
    const a = p.aprovacao;
    if (p.status === 'aprovacao') return `<section class="panel aprov aprov-espera aprov-cliente">
        <div class="aprov-topo">${icon('clock', 20)}<div><h3>Este post espera a sua aprovação</h3><p>Confira o conteúdo, a legenda e as mídias abaixo. Se estiver tudo certo, aprove. Se algo precisa mudar, conte para a equipe.</p></div></div>
        <div class="aprov-acoes"><button class="btn" data-act="pedir-alteracao">${icon('edit', 16)}Pedir alteração</button><button class="btn btn-primary" data-act="aprovar">${icon('check', 16)}Aprovar post</button></div>
      </section>`;
    if (a && a.estado === 'alterar' && ETAPAS_AUTO.includes(p.status)) return `<section class="panel aprov aprov-alterar aprov-cliente">
        <div class="aprov-topo">${icon('edit', 18)}<div><h3>Você pediu alteração</h3><p class="aprov-quando">${quando(a.em)}. A equipe está ajustando e manda de novo para você aprovar.</p></div></div>
        <blockquote class="aprov-nota">${esc(a.nota)}</blockquote>
      </section>`;
    if (a && a.estado === 'aprovado' && !ETAPAS_AUTO.includes(p.status)) return `<section class="panel aprov aprov-ok aprov-cliente">
        <div class="aprov-topo">${icon('check', 18)}<div><h3>Você aprovou este post</h3><p class="aprov-quando">${quando(a.em)}</p></div></div>
      </section>`;
    return '';
  }
  async function responderAprovacao(p, aprovado, nota) {
    if (CLIENTE) {
      try {
        const r = await Nuvem.chamar('post_aprovar', { p_post: p.id, p_aprovado: aprovado, p_nota: nota || '' });
        if (!r || !r.ok) {
          toast(r && r.erro === 'etapa' ? 'Este post já saiu da aprovação. A página vai atualizar.' : 'Não foi possível enviar agora.', 'alert');
          if (r && r.erro === 'etapa') Nuvem.buscar();
          return;
        }
        p.status = r.status; p.aprovacao = r.aprovacao;
        render();
        toast(aprovado ? 'Post aprovado. Obrigado!' : 'Pedido enviado para a equipe');
      } catch (e) { toast('Não foi possível agora. Confira a internet.', 'alert'); }
      return;
    }
    const por = DB.settings.autor || 'Equipe', em = new Date().toISOString();
    p.aprovacao = { estado: aprovado ? 'aprovado' : 'alterar', nota: aprovado ? '' : nota, por: p.cliente ? `${p.cliente} (registrado por ${por})` : por, em };
    p.status = aprovado ? 'aprovado' : 'producao';
    p.comentarios.push({ id: Banco.uid(), autor: por, texto: aprovado ? `Registrou a aprovação${p.cliente ? ` de ${p.cliente}` : ''}.` : `Registrou um pedido de alteração${p.cliente ? ` de ${p.cliente}` : ''}: ${nota}`, em });
    tocar(p); salvar(); render();
    toast(aprovado ? 'Post marcado como aprovado' : 'Alteração registrada');
  }
  function modalAlteracao(p) {
    abrirModal(`<h2>O que precisa mudar<span class="ponto">?</span></h2>
      <p class="msub">${CLIENTE ? 'Conte para a equipe o que você quer diferente neste post. Ele volta para produção e chega de novo para você aprovar.' : 'O post volta para produção até você reenviar para aprovação.'}</p>
      <form id="form-alteracao">
        <div class="mcorpo"><label class="field"><span>Alterações</span><textarea class="input" name="nota" rows="5" required maxlength="3000" placeholder="Ex.: trocar a foto do card 2 e deixar o título mais curto" autofocus></textarea></label></div>
        <div class="mfoot"><button type="button" class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-primary">${icon('send', 16)}Enviar pedido</button></div>
      </form>`, m => m.querySelector('#form-alteracao').addEventListener('submit', e => {
      e.preventDefault();
      const nota = new FormData(e.target).get('nota').trim();
      if (!nota) return;
      fecharModal(); responderAprovacao(p, false, nota);
    }));
  }
  // Ficha de quem só vê (cliente ou time com acesso de leitura): sem campos de edição.
  function postLeitura(p) {
    const t = tipoDe(p.tipo), ob = objetivoDe(p.objetivo);
    const conteudo = Editor.htmlDe(p.conteudoFmt, p.conteudo), legenda = Editor.htmlDe(p.legendaFmt, p.legenda);
    const redes = p.redes.map(redeDe).filter(Boolean);
    return `
      <div class="post-barra">
        <a class="btn btn-ghost sm" href="#/dia/${p.data}">${icon('back', 16)}${dataLonga(p.data)}</a>
      </div>
      <section class="post-topo">
        <h1 class="titulo-ver">${esc(p.titulo)}</h1>
        ${resumoPost(p)}
      </section>
      ${CLIENTE ? aprovacaoCliente(p) : ''}
      <div class="post-grade">
        <div class="post-main">
          <section class="panel">
            <div class="panel-head"><div><h3>Conteúdo</h3><p class="sub">${esc(t.nome)}</p></div>${p.conteudo.trim() ? `<button class="btn sm" data-act="copiar-campo" data-v="conteudo">${icon('copy', 15)}Copiar</button>` : ''}</div>
            ${p.conteudo.trim() ? `<div class="recolhe"><div class="rt-ver campo-ver">${conteudo}</div>${botaoVerMais}</div>` : '<p class="vazio-ver">O conteúdo ainda não foi escrito.</p>'}
          </section>
          <section class="panel">
            <div class="panel-head"><div><h3>Legenda</h3><p class="sub">O texto que vai junto do post.</p></div>${p.legenda.trim() ? `<button class="btn sm" data-act="copiar-campo" data-v="legenda">${icon('copy', 15)}Copiar</button>` : ''}</div>
            ${p.legenda.trim() ? `<div class="rt-ver campo-ver">${legenda}</div>` : '<p class="vazio-ver">A legenda ainda não foi escrita.</p>'}
          </section>
          <section class="panel">
            <div class="panel-head"><div><h3>Mídia</h3><p class="sub">${totalMidias(p) ? plural(totalMidias(p), 'item', 'itens') : 'Nenhum arquivo ainda.'}</p></div></div>
            ${linksLista(p, false)}
            ${midiaGrade(p, false)}
          </section>
        </div>
        <aside class="post-lado">
          ${CLIENTE ? '' : `<div id="bloco-aprovacao">${blocoAprovacao(p, false)}</div>`}
          <section class="panel">
            <div class="panel-head"><h3>Publicação</h3></div>
            <dl class="ficha-ver">
              <div><dt>Data</dt><dd>${dataLonga(p.data)}${p.hora ? ` às ${p.hora}` : ''}</dd></div>
              <div><dt>Redes</dt><dd>${redes.length ? `<span class="pub-lista">${redes.map(r => `<span class="pub-linha" style="--rc:${r.cor}">${icon(r.icone, 15)}<span>${esc(r.nome)}</span>${p.publicadoEm[r.id] ? `<small>Publicado</small>` : pendenteEm(p, r.id) ? `<small class="pend">${icon('clock', 13)}Pendente</small>` : '<small>Planejado</small>'}</span>`).join('')}</span>` : 'Ainda não definidas'}</dd></div>
              ${ob ? `<div><dt>Objetivo</dt><dd>${esc(ob.nome)}<small>${esc(ob.desc)}</small></dd></div>` : ''}
              ${!CLIENTE && p.cliente ? `<div><dt>Cliente</dt><dd>${esc(p.cliente)}</dd></div>` : ''}
            </dl>
          </section>
          ${!CLIENTE && p.comentarios.length ? `<section class="panel comentarios">
            <div class="panel-head"><h3>Comentários</h3><span class="sub">${p.comentarios.length}</span></div>
            <ul class="coment-lista">${p.comentarios.map(c => `
              <li><span class="avatar" style="background:${corPessoa(c.autor)}">${esc(iniciais(c.autor))}</span>
                <div><p class="coment-topo"><b>${esc(c.autor)}</b><small>${quando(c.em)}</small></p><div class="coment-texto rt-ver">${Editor.htmlDe(c.fmt, c.texto)}</div></div></li>`).join('')}</ul>
          </section>` : ''}
        </aside>
      </div>`;
  }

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
  // Conteúdo longo fica recolhido com "Ver mais". Clicar para escrever abre tudo.
  const ALTURA_RECOLHIDA = 440;
  const botaoVerMais = `<button type="button" class="ver-mais" data-act="ver-mais" aria-expanded="false"><span>Ver mais</span>${icon('down', 15)}</button>`;
  UI.abertos = UI.abertos || new Set();
  function prepararRecolhe(id) {
    viewEl.querySelectorAll('.recolhe').forEach(box => {
      const campo = box.firstElementChild;
      const longo = campo.scrollHeight > ALTURA_RECOLHIDA + 80; // só recolhe se sobrar um bom pedaço escondido
      box.classList.toggle('longo', longo);
      ajustarRecolhe(box, longo && !UI.abertos.has(id));
    });
  }
  function ajustarRecolhe(box, fechado) {
    box.classList.toggle('fechado', fechado);
    const b = box.querySelector('.ver-mais');
    if (!b) return;
    b.setAttribute('aria-expanded', !fechado);
    b.querySelector('span').textContent = fechado ? 'Ver mais' : 'Ver menos';
  }
  const abrirAoEscrever = e => {
    const box = e.target.closest && e.target.closest('.recolhe.fechado');
    if (box && box.firstElementChild.isContentEditable && !e.target.closest('.ver-mais')) { UI.abertos.add(rota().id); ajustarRecolhe(box, false); }
  };
  viewEl.addEventListener('focusin', abrirAoEscrever);
  viewEl.addEventListener('pointerdown', abrirAoEscrever);
  viewEl.addEventListener('focusout', e => {
    const box = e.target.closest && e.target.closest('.recolhe');
    if (box && !box.classList.contains('longo') && box.firstElementChild.scrollHeight > ALTURA_RECOLHIDA + 80) box.classList.add('longo');
  });

  // No celular a faixa de etapas desliza: deixa a etapa atual à vista.
  function centralizarEtapa() {
    const seg = viewEl.querySelector('.seg-status'), on = seg && seg.querySelector('.on');
    if (on && seg.scrollWidth > seg.clientWidth) seg.scrollLeft = on.offsetLeft - (seg.clientWidth - on.offsetWidth) / 2;
  }
  function depoisDoPost(id) {
    prepararRecolhe(id);
    centralizarEtapa();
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
  /* Arrastar as mídias da ficha para mudar a ordem (a mesma do carrossel).
     Mouse: clica e arrasta. Dedo: segura um instante e arrasta, para não atrapalhar a rolagem.
     Durante o arraste os cartões só deslizam na tela; a ordem muda no post ao soltar. Esc cancela. */
  let arrasto = null, engolirClique = false;
  function comecarArrasto() {
    const a = arrasto, r = a.fig.getBoundingClientRect();
    clearTimeout(a.espera);
    a.ativo = true;
    a.figs = [...a.grade.children];
    a.de = a.para = a.figs.indexOf(a.fig);
    a.vagas = a.figs.map(f => { const b = f.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height }; });
    a.dx = a.x0 - r.left; a.dy = a.y0 - r.top; // o ponto do cartão que foi pego
    a.copia = a.fig.cloneNode(true);
    a.copia.classList.add('midia-voando');
    a.copia.setAttribute('aria-hidden', 'true');
    a.copia.style.width = r.width + 'px'; a.copia.style.height = r.height + 'px';
    document.body.appendChild(a.copia);
    a.grade.classList.add('ordenando'); a.fig.classList.add('lugar');
    document.documentElement.classList.add('movendo-midia');
    if (a.toque && navigator.vibrate) navigator.vibrate(12);
    const rolar = () => {
      if (arrasto !== a) return;
      const borda = 90, v = a.y < borda ? a.y - borda : a.y > innerHeight - borda ? a.y - (innerHeight - borda) : 0;
      if (v) { scrollBy(0, Math.max(-14, Math.min(14, v / 5))); moverArrasto(); }
      a.quadro = requestAnimationFrame(rolar);
    };
    a.quadro = requestAnimationFrame(rolar);
    moverArrasto();
  }
  function moverArrasto() {
    const a = arrasto;
    a.copia.style.transform = `translate(${a.x - a.dx}px, ${a.y - a.dy}px) scale(1.03)`;
    // a vaga mais perto do centro do cartão que está na mão
    const cx = a.x - a.dx + a.vagas[a.de].w / 2 + scrollX, cy = a.y - a.dy + a.vagas[a.de].h / 2 + scrollY;
    let para = a.para, menor = Infinity;
    a.vagas.forEach((v, i) => { const d = Math.hypot(v.x + v.w / 2 - cx, v.y + v.h / 2 - cy); if (d < menor) { menor = d; para = i; } });
    if (para === a.para) return;
    a.para = para;
    a.figs.forEach((f, i) => {
      const j = i === a.de ? para : i > a.de && i <= para ? i - 1 : i < a.de && i >= para ? i + 1 : i;
      f.style.transform = j === i ? '' : `translate(${a.vagas[j].x - a.vagas[i].x}px, ${a.vagas[j].y - a.vagas[i].y}px)`;
      f.querySelector('.midia-ordem').textContent = j + 1;
    });
    a.copia.querySelector('.midia-ordem').textContent = para + 1;
  }
  function soltarArrasto(vale) {
    const a = arrasto;
    if (!a) return;
    arrasto = null;
    clearTimeout(a.espera);
    if (!a.ativo) return;
    cancelAnimationFrame(a.quadro);
    a.copia.remove();
    document.documentElement.classList.remove('movendo-midia');
    a.grade.classList.remove('ordenando'); a.fig.classList.remove('lugar');
    if (vale) { engolirClique = true; setTimeout(() => { engolirClique = false; }, 60); }
    const p = porId(a.id), mudou = vale && p && a.para !== a.de;
    if (mudou) a.grade.insertBefore(a.fig, a.para > a.de ? a.figs[a.para].nextSibling : a.figs[a.para]);
    [...a.grade.children].forEach((f, i) => { f.style.transform = ''; f.querySelector('.midia-ordem').textContent = i + 1; });
    if (!mudou) return;
    const ordem = [...a.grade.children].map(f => f.dataset.mid), pos = m => { const i = ordem.indexOf(m.id); return i < 0 ? ordem.length : i; };
    p.midias.sort((x, y) => pos(x) - pos(y));
    tocar(p); salvar();
    toast('Ordem das mídias atualizada');
  }
  viewEl.addEventListener('pointerdown', e => {
    const grade = e.target.closest('.midia-grade.ordenavel'), fig = grade && e.target.closest('.midia');
    if (!fig || LEITURA || arrasto || e.button || !e.isPrimary || e.target.closest('.midia-acoes')) return;
    const toque = e.pointerType === 'touch';
    arrasto = { id: rota().id, grade, fig, toque, ponteiro: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, ativo: false };
    if (toque) arrasto.espera = setTimeout(() => { if (arrasto && !arrasto.ativo) comecarArrasto(); }, 260);
  });
  document.addEventListener('pointermove', e => {
    if (!arrasto || e.pointerId !== arrasto.ponteiro) return;
    arrasto.x = e.clientX; arrasto.y = e.clientY;
    if (arrasto.ativo) { moverArrasto(); return; }
    const andou = Math.hypot(e.clientX - arrasto.x0, e.clientY - arrasto.y0);
    if (arrasto.toque) { if (andou > 10) soltarArrasto(false); }  // era rolagem
    else if (andou > 6) comecarArrasto();
  });
  document.addEventListener('pointerup', e => {
    if (!arrasto || e.pointerId !== arrasto.ponteiro) return;
    if (arrasto.ativo) { arrasto.x = e.clientX; arrasto.y = e.clientY; moverArrasto(); } // soltou rápido: vale onde o mouse está agora
    soltarArrasto(true);
  });
  document.addEventListener('pointercancel', e => { if (arrasto && e.pointerId === arrasto.ponteiro) soltarArrasto(false); });
  window.addEventListener('blur', () => soltarArrasto(false));
  window.addEventListener('hashchange', () => soltarArrasto(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && arrasto && arrasto.ativo) { e.stopPropagation(); soltarArrasto(false); engolirClique = true; setTimeout(() => { engolirClique = false; }, 1500); } }, true);
  viewEl.addEventListener('touchmove', e => { if (arrasto && arrasto.ativo && e.cancelable) e.preventDefault(); }, { passive: false });
  viewEl.addEventListener('contextmenu', e => { if (arrasto && arrasto.toque) e.preventDefault(); });
  // o clique que vem logo depois de soltar não abre a mídia
  viewEl.addEventListener('click', e => { if (engolirClique && e.target.closest('.midia-grade')) { engolirClique = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);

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
    if (subindo || LEITURA || !(window.Nuvem && Nuvem.ativo && Nuvem.sessao())) return;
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
  const PAPEIS = {
    dono: 'Administrador: vê e edita todos os posts e libera os acessos.',
    editar: 'Time: vê e edita todos os posts.',
    ver: 'Time: vê todos os posts, sem editar.',
    cliente: 'Você vê os posts preparados para você.',
  };
  function painelConta() {
    if (!(window.Nuvem && Nuvem.sessao())) return '';
    const s = Nuvem.sessao();
    return `<section class="panel">
      <div class="panel-head"><h3>Sua conta</h3>${LEITURA ? '' : `<span class="sub sub-ic">${icon('check', 13)}Salvando no banco</span>`}</div>
      <p class="sub-p">Você entrou como <b>${esc(s.email)}</b>. ${PAPEIS[PAPEL] || ''}</p>
      <div class="actions">${PAPEL === 'dono' ? `<a class="btn" href="#/acessos">${icon('users', 16)}Time e acessos</a>` : ''}<button class="btn" data-act="sair">${icon('logout', 16)}Sair</button></div>
    </section>`;
  }
  function temasHtml() {
    return `<div class="temas">${Cosmos.TEMAS.map(t => `
            <button class="tema${DB.settings.tema === t.id ? ' on' : ''}" data-act="tema" data-v="${t.id}">
              <span class="previa" style="background:${t.fundo}"><i style="background:${t.acento}"></i><b style="background:${t.acento};box-shadow:0 0 12px ${t.acento}"></b></span>
              <strong>${esc(t.nome)}</strong><small>${esc(t.descricao)}</small>
            </button>`).join('')}</div>`;
  }
  VIEWS.ajustes = () => {
    if (LEITURA) return `
      <section class="page-head">
        <div><p class="eyebrow">Calendário de posts</p><h1>Ajustes<span class="ponto">.</span></h1><p>Sua conta e a aparência.</p></div>
      </section>
      <div class="ajustes">
        <section class="panel">
          <div class="panel-head"><h3>Tema</h3><span class="sub">Vale só neste aparelho</span></div>
          ${temasHtml()}
        </section>
        <div class="ajustes-col">${painelConta()}</div>
      </div>`;
    const nEx = DB.posts.filter(p => p.exemplo).length;
    return `
      <section class="page-head">
        <div><p class="eyebrow">Sistema de postagens</p><h1>Ajustes<span class="ponto">.</span></h1><p>Aparência, suas redes e cópia de segurança.</p></div>
      </section>
      <div class="ajustes">
        <section class="panel">
          <div class="panel-head"><h3>Tema</h3><span class="sub">O mesmo do sistema de projetos</span></div>
          ${temasHtml()}
        </section>
        <div class="ajustes-col">
          <section class="panel">
            <div class="panel-head"><h3>Redes que você usa</h3></div>
            <p class="sub-p">Elas aparecem para escolher nos posts e no controle do dia.</p>
            <div class="redes-escolha">${REDES.map(r => `<button class="rede-op${DB.settings.redes.includes(r.id) ? ' on' : ''}" style="--rc:${r.cor}" data-act="rede-ativa" data-v="${r.id}" aria-pressed="${DB.settings.redes.includes(r.id)}">${icon(r.icone, 15)}${esc(r.nome)}</button>`).join('')}</div>
          </section>
          ${painelConta()}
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

  /* ---------- Time e acessos (só o administrador) ---------- */
  let ACESSOS = null, carregandoAcessos = false;
  const CHAVE_CODIGOS = 'gestao-postagens.codigos'; // códigos gerados aqui: só neste navegador, para reenviar o convite
  const codigos = () => { try { return JSON.parse(localStorage.getItem(CHAVE_CODIGOS) || '{}'); } catch (e) { return {}; } };
  function guardarCodigo(id, cod) { const c = codigos(); if (cod) c[id] = cod; else delete c[id]; try { localStorage.setItem(CHAVE_CODIGOS, JSON.stringify(c)); } catch (e) { /* sem espaço */ } }
  const linkSistema = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  async function carregarAcessos() {
    if (carregandoAcessos) return;
    carregandoAcessos = true;
    try { ACESSOS = await Nuvem.chamar('post_acessos_listar'); } catch (e) { ACESSOS = { erro: true }; }
    carregandoAcessos = false;
    if (rota().nome === 'acessos' && !modalRoot.innerHTML) render();
  }
  const ERROS_ACESSO = { email: 'Esse e-mail não parece certo.', dono: 'Esse é o e-mail do administrador.', email_em_uso: 'Esse e-mail já tem um acesso.', cliente: 'Escolha o cliente.', tipo: 'Tipo de acesso inválido.', nivel: 'Nível inválido.' };
  function estadoAcesso(a) {
    if (a.suspenso) return '<span class="pill ac-pausado">Pausado</span>';
    if (a.bloqueado) return '<span class="pill late">Bloqueado 15 min</span>';
    return a.ultimo_acesso ? `<span class="pill ac-ok" title="Último acesso">Entrou ${quando(a.ultimo_acesso)}</span>` : '<span class="pill">Ainda não entrou</span>';
  }
  const botoesAcesso = a => `
    <button class="icon-btn sm" data-act="ac-convite" data-id="${a.id}" title="Copiar o convite" aria-label="Copiar o convite de ${esc(a.nome || a.email)}">${icon('send', 15)}</button>
    <button class="icon-btn sm" data-act="ac-codigo" data-id="${a.id}" title="Gerar um código novo" aria-label="Gerar um código novo para ${esc(a.nome || a.email)}">${icon('key', 15)}</button>
    <button class="icon-btn sm" data-act="ac-pausar" data-id="${a.id}" title="${a.suspenso ? 'Reativar o acesso' : 'Pausar o acesso'}" aria-label="${a.suspenso ? 'Reativar' : 'Pausar'} o acesso de ${esc(a.nome || a.email)}">${icon(a.suspenso ? 'eye' : 'lock', 15)}</button>
    <button class="icon-btn sm danger" data-act="ac-remover" data-id="${a.id}" title="Remover o acesso" aria-label="Remover o acesso de ${esc(a.nome || a.email)}">${icon('trash', 15)}</button>`;

  VIEWS.acessos = () => {
    const topo = `<section class="page-head">
        <div><p class="eyebrow">Sistema de postagens</p><h1>Time e acessos<span class="ponto">.</span></h1>
        <p>Todos entram pelo mesmo link, <b>${esc(linkSistema().replace(/^https?:\/\//, ''))}</b>. Cada um vê só o que foi liberado.</p></div>
      </section>`;
    if (PAPEL !== 'dono' || !(window.Nuvem && Nuvem.ativo)) return `<section class="empty-state"><h3>Só o administrador vê esta página</h3><a class="btn" href="#/mes/${UI.ultimoMes}">Voltar ao calendário</a></section>`;
    if (!ACESSOS) { carregarAcessos(); return `${topo}<section class="panel"><p class="sub-p ac-carregando">Carregando os acessos…</p></section>`; }
    if (ACESSOS.erro) return `${topo}<section class="panel"><p class="sub-p">Não foi possível carregar os acessos agora.</p><div class="actions"><button class="btn" data-act="ac-recarregar">Tentar de novo</button></div></section>`;
    const lista = ACESSOS.acessos || [];
    const porCliente = new Map(lista.filter(a => a.tipo === 'cliente').map(a => [a.cliente_id, a]));
    const time = lista.filter(a => a.tipo === 'time');
    const nPosts = id => DB.posts.filter(p => p.clienteId === id).length;
    const ids = new Set([...DB.posts.map(p => p.clienteId).filter(Boolean), ...porCliente.keys()]);
    const linhas = [...ids].map(id => {
      const a = porCliente.get(id), c = clienteDe(id) || { id, nome: (a && a.nome) || 'Cliente', email: '', empresas: [] };
      return { c, a };
    }).sort((x, y) => x.c.nome.localeCompare(y.c.nome));
    const outros = CLIENTES.filter(c => !ids.has(c.id));
    const soltos = DB.posts.filter(p => !p.clienteId && p.cliente).length;
    const linhaCliente = ({ c, a }) => `
      <li class="ac-linha">
        <span class="avatar" style="background:${esc(c.cor || corPessoa(c.nome))}">${esc(iniciais(c.nome))}</span>
        <div class="ac-info"><b>${esc(c.nome)}</b><small>${c.empresas && c.empresas.length ? `${esc(c.empresas.join(', '))} · ` : ''}${plural(nPosts(c.id), 'post', 'posts')}</small><small class="ac-email">${esc((a && a.email) || c.email || 'Sem e-mail no cadastro')}</small></div>
        <div class="ac-estado">${a ? estadoAcesso(a) : ''}</div>
        <div class="ac-acoes">${a ? botoesAcesso(a) : `<button class="btn sm btn-primary" data-act="ac-liberar" data-cliente="${esc(c.id)}">${icon('key', 15)}Liberar acesso</button>`}</div>
      </li>`;
    const conta = Nuvem.sessao();
    return `${topo}
      <div class="acessos">
        <section class="panel">
          <div class="panel-head"><div><h3>Clientes</h3><p class="sub">Cada cliente vê só os posts dele, sem os comentários internos e sem poder mudar nada.</p></div></div>
          ${linhas.length ? `<ul class="ac-lista">${linhas.map(linhaCliente).join('')}</ul>` : '<p class="sub-p">Nenhum post tem cliente ainda. Escolha o cliente na ficha do post e ele aparece aqui.</p>'}
          ${soltos ? `<p class="ac-aviso">${icon('alert', 15)}<span>${plural(soltos, 'post tem', 'posts têm')} um cliente escrito à mão que não está no sistema de projetos. Nenhum cliente vê esses posts até você escolher o cadastro na ficha.</span></p>` : ''}
          ${outros.length ? `<div class="ac-outro"><label class="sel-pill">${icon('plus', 16)}<select data-act="ac-outro" aria-label="Liberar outro cliente"><option value="">Liberar outro cliente</option>${outros.map(c => `<option value="${esc(c.id)}">${esc(c.nome)}${c.empresas && c.empresas.length ? ` · ${esc(c.empresas.join(', '))}` : ''}</option>`).join('')}</select></label></div>` : ''}
        </section>
        <section class="panel">
          <div class="panel-head"><div><h3>Time</h3><p class="sub">Quem é da sua equipe e pode ver ou editar todos os posts.</p></div><button class="btn sm" data-act="ac-convidar">${icon('plus', 15)}Convidar</button></div>
          <ul class="ac-lista">
            <li class="ac-linha">
              <span class="avatar" style="background:${corPessoa(conta.email)}">${esc(iniciais(conta.email))}</span>
              <div class="ac-info"><b>Você</b><small>Administrador: vê e edita tudo e libera os acessos</small><small class="ac-email">${esc(ACESSOS.dono || conta.email)}</small></div>
              <div class="ac-estado"><span class="pill ac-adm">Administrador</span></div>
              <div class="ac-acoes"></div>
            </li>
            ${time.map(a => `
            <li class="ac-linha">
              <span class="avatar" style="background:${corPessoa(a.nome || a.email)}">${esc(iniciais(a.nome || a.email))}</span>
              <div class="ac-info"><b>${esc(a.nome || a.email)}</b><label class="ac-nivel"><select data-act="ac-nivel" data-id="${a.id}" aria-label="O que ${esc(a.nome || a.email)} pode fazer"><option value="ver"${a.pode === 'ver' ? ' selected' : ''}>Vê todos os posts</option><option value="editar"${a.pode === 'editar' ? ' selected' : ''}>Vê e edita todos os posts</option></select></label><small class="ac-email">${esc(a.email)}</small></div>
              <div class="ac-estado">${estadoAcesso(a)}</div>
              <div class="ac-acoes">${botoesAcesso(a)}</div>
            </li>`).join('')}
          </ul>
          ${time.length ? '' : '<p class="sub-p ac-dica">Ninguém do time ainda. Use "Convidar" para liberar alguém.</p>'}
        </section>
      </div>`;
  };

  // Janela do convite: o código aparece uma vez; fica guardado só neste navegador para reenviar.
  function modalConvite(a, codigo) {
    const primeiro = (a.nome || '').trim().split(/\s+/)[0];
    const msg = `Olá${primeiro ? `, ${primeiro}` : ''}! ${a.tipo === 'cliente' ? 'Este é o calendário dos seus posts' : 'Este é o nosso calendário de posts'}: ${linkSistema()}\n\nPara entrar, use o e-mail ${a.email} e o código ${codigo}.`;
    abrirModal(`<h2>Convite pronto<span class="ponto">.</span></h2>
      <p class="msub">Envie esta mensagem para ${esc(a.nome || a.email)}. O código só funciona com este e-mail.</p>
      <div class="mcorpo">
        <div class="convite-codigo"><small>Código de acesso</small><b>${esc(codigo)}</b></div>
        <textarea class="input convite-texto" rows="5" readonly aria-label="Mensagem do convite">${esc(msg)}</textarea>
      </div>
      <div class="mfoot"><button class="btn btn-ghost" data-act="fechar-modal">Fechar</button><button class="btn btn-primary" id="copiar-convite">${icon('copy', 16)}Copiar mensagem</button></div>`,
    m => m.querySelector('#copiar-convite').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(msg); toast('Mensagem copiada'); }
      catch (e) { const t = m.querySelector('textarea'); t.select(); document.execCommand('copy'); toast('Mensagem copiada'); }
    }));
  }

  async function salvarAcesso(dados, novoCodigo) {
    const r = await Nuvem.chamar('post_acesso_salvar', {
      p_id: dados.id || null, p_email: dados.email, p_nome: dados.nome || '', p_tipo: dados.tipo,
      p_cliente_id: dados.cliente_id || null, p_pode: dados.pode || 'ver', p_novo_codigo: !!novoCodigo,
    });
    if (r && r.codigo) guardarCodigo(r.id, r.codigo);
    return r;
  }

  // Liberar um cliente ou convidar alguém do time
  function modalAcesso(tipo, cliente) {
    const c = cliente || {};
    abrirModal(`<h2>${tipo === 'cliente' ? `Liberar ${esc(c.nome)}` : 'Convidar para o time'}<span class="ponto">.</span></h2>
      <p class="msub">${tipo === 'cliente' ? 'O cliente entra com este e-mail e um código e vê só os posts ligados a ele.' : 'A pessoa entra com este e-mail e um código.'}</p>
      <form id="form-acesso">
        <div class="mcorpo">
          ${tipo === 'time' ? '<label class="field"><span>Nome</span><input name="nome" required maxlength="120" placeholder="Nome da pessoa" autofocus></label>' : ''}
          <label class="field"><span>E-mail</span><input type="email" name="email" required value="${esc(c.email || '')}" placeholder="email@exemplo.com"${tipo === 'cliente' ? ' autofocus' : ''}>
            ${tipo === 'cliente' ? `<small class="ajuda">${c.email ? 'Veio do cadastro do sistema de projetos.' : 'O cadastro não tem e-mail: escreva o e-mail que o cliente vai usar.'}</small>` : ''}</label>
          ${tipo === 'time' ? '<label class="field"><span>Pode</span><select name="pode"><option value="ver">Ver todos os posts</option><option value="editar">Ver e editar todos os posts</option></select></label>' : ''}
          <p class="acesso-erro" id="ac-erro" role="alert"></p>
        </div>
        <div class="mfoot"><button type="button" class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-primary">${icon('key', 16)}${tipo === 'cliente' ? 'Liberar e gerar código' : 'Convidar e gerar código'}</button></div>
      </form>`, m => {
      m.querySelector('#form-acesso').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target), bt = e.target.querySelector('.btn-primary'), erro = m.querySelector('#ac-erro');
        const dados = { tipo, email: (fd.get('email') || '').trim(), nome: tipo === 'cliente' ? c.nome : (fd.get('nome') || '').trim(), cliente_id: c.id, pode: fd.get('pode') || 'ver' };
        bt.disabled = true;
        try {
          const r = await salvarAcesso(dados, true);
          if (!r || r.erro) { erro.textContent = ERROS_ACESSO[r && r.erro] || 'Não foi possível salvar.'; bt.disabled = false; return; }
          ACESSOS = null; carregarAcessos();
          modalConvite(dados, r.codigo);
        } catch (err) { erro.textContent = 'Não foi possível agora. Confira a internet.'; bt.disabled = false; }
      });
    });
  }
  const acessoPorId = id => ((ACESSOS && ACESSOS.acessos) || []).find(a => a.id === id);
  async function novoCodigo(a) {
    try {
      const r = await salvarAcesso(a, true);
      if (!r || r.erro) { toast(ERROS_ACESSO[r && r.erro] || 'Não foi possível gerar o código', 'alert'); return; }
      ACESSOS = null; carregarAcessos();
      modalConvite(a, r.codigo);
    } catch (e) { toast('Não foi possível agora. Confira a internet.', 'alert'); }
  }

  /* ================= JANELAS ================= */
  function abrirModal(html, aoAbrir) {
    modalRoot.innerHTML = `<div class="scrim" data-act="fechar-modal"></div><div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    const primeiro = modalRoot.querySelector('[autofocus], input, select, textarea, button:not([data-act="fechar-modal"])');
    if (primeiro) setTimeout(() => primeiro.focus(), 30);
    if (aoAbrir) aoAbrir(modalRoot.querySelector('.modal'));
  }
  const fecharModal = () => { modalRoot.innerHTML = ''; visor = null; };
  function confirmar(titulo, texto, rotulo, acao, classe = 'btn-danger') {
    abrirModal(`<h2>${esc(titulo)}</h2><p class="msub">${esc(texto)}</p>
      <div class="mfoot"><button class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn ${classe}" id="confirmar-sim">${esc(rotulo)}</button></div>`,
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
          ${CLIENTES.length ? `<label class="field"><span>Cliente</span>${seletorCliente(null, 'name="clienteId"')}</label>`
            : clientes().length || UI.cliente ? `<label class="field"><span>Cliente</span><input name="cliente" list="lista-clientes-novo" value="${esc(UI.cliente)}" placeholder="Para qual cliente"><datalist id="lista-clientes-novo">${clientes().map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>` : ''}
        </div>
        <div class="mfoot"><button type="button" class="btn btn-ghost" data-act="fechar-modal">Cancelar</button><button class="btn btn-primary">${icon('plus', 16)}Criar post</button></div>
      </form>`, m => {
      m.querySelector('#form-novo').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const p = Banco.normalizarPost({
          id: Banco.uid(), titulo: fd.get('titulo').trim() || 'Post sem título', data: fd.get('data'), hora: fd.get('hora'),
          tipo: fd.get('tipo'), objetivo: fd.get('objetivo'), redes: fd.getAll('redes'),
          clienteId: clienteDe(fd.get('clienteId')) ? fd.get('clienteId') : '',
          cliente: clienteDe(fd.get('clienteId')) ? clienteDe(fd.get('clienteId')).nome : (fd.get('cliente') || '').trim(),
        });
        DB.posts.push(p); salvar(); fecharModal();
        location.hash = `#/post/${p.id}`;
        toast('Post criado');
      });
    });
  }

  // Visor das mídias em carrossel: setas, teclas ← →, arrastar o dedo e miniaturas embaixo.
  let visor = null; // { pid, i, vez }
  function verMidia(p, mid) {
    const i = p.midias.findIndex(x => x.id === mid);
    if (i < 0) return;
    const varias = p.midias.length > 1;
    visor = { pid: p.id, i, vez: 0 };
    modalRoot.innerHTML = `<div class="scrim" data-act="fechar-modal"></div>
      <div class="visor" role="dialog" aria-modal="true" aria-roledescription="carrossel" aria-label="Mídias do post">
        <div class="visor-topo"><span class="visor-nome"></span><small class="visor-cont"></small><button class="icon-btn sm" data-act="baixar-midia" title="Baixar" aria-label="Baixar">${icon('download', 15)}</button><button class="icon-btn sm" data-act="fechar-modal" title="Fechar" aria-label="Fechar">${icon('x', 15)}</button></div>
        <div class="visor-palco${varias ? '' : ' uma'}">
          ${varias ? `<button class="icon-btn visor-seta ant" data-act="midia-passo" data-v="-1" title="Anterior (←)" aria-label="Mídia anterior">${icon('left', 20)}</button>` : ''}
          <div class="visor-item" aria-live="polite"></div>
          ${varias ? `<button class="icon-btn visor-seta prox" data-act="midia-passo" data-v="1" title="Próxima (→)" aria-label="Próxima mídia">${icon('right', 20)}</button>` : ''}
        </div>
        ${varias ? `<div class="visor-minis">${p.midias.map((m, k) => `<button class="visor-mini" data-act="midia-ir" data-v="${k}" aria-label="Ver ${esc(m.nome)}">${m.tipo === 'arquivo' ? icon('file', 20) : '<img alt="" loading="lazy">'}${m.tipo === 'video' ? `<span class="midia-play">${icon('play', 12)}</span>` : ''}</button>`).join('')}</div>` : ''}
      </div>`;
    modalRoot.querySelectorAll('.visor-mini').forEach(async (b, k) => {
      const img = b.querySelector('img'), m = p.midias[k];
      if (img && m) { const u = await Midias.url(m.id, true); if (u) img.src = u; }
    });
    // arrastar para o lado troca de mídia (celular)
    const palco = modalRoot.querySelector('.visor-item');
    let x0 = null;
    palco.addEventListener('pointerdown', e => { x0 = e.clientX; });
    palco.addEventListener('pointerup', e => { if (x0 != null && Math.abs(e.clientX - x0) > 50) passoMidia(e.clientX < x0 ? 1 : -1); x0 = null; });
    mostrarMidia();
  }
  function passoMidia(d) {
    const p = visor && porId(visor.pid);
    if (!p || p.midias.length < 2) return;
    visor.i = (visor.i + d + p.midias.length) % p.midias.length;
    mostrarMidia();
  }
  async function mostrarMidia() {
    const p = visor && porId(visor.pid), caixa = modalRoot.querySelector('.visor-item');
    if (!p || !caixa) return;
    const m = p.midias[visor.i];
    if (!m) { fecharModal(); return; }
    const vez = ++visor.vez;
    modalRoot.querySelector('.visor-nome').textContent = m.nome;
    modalRoot.querySelector('.visor-cont').textContent = p.midias.length > 1 ? `${visor.i + 1} de ${p.midias.length}` : '';
    const bx = modalRoot.querySelector('[data-act="baixar-midia"]'); bx.dataset.mid = m.id; bx.setAttribute('aria-label', `Baixar ${m.nome}`);
    modalRoot.querySelectorAll('.visor-mini').forEach((b, k) => { b.classList.toggle('on', k === visor.i); b.setAttribute('aria-current', k === visor.i); });
    const mini = modalRoot.querySelector('.visor-mini.on'); if (mini) mini.scrollIntoView({ block: 'nearest', inline: 'center' });
    caixa.innerHTML = '<span class="visor-carregando"></span>';
    const u = await Midias.url(m.id);
    if (!visor || vez !== visor.vez) return; // já trocou de mídia
    if (!u) { caixa.innerHTML = `<div class="visor-arq">${icon('alert', 28)}<b>Não foi possível abrir agora</b><small>${esc(m.nome)}</small></div>`; return; }
    caixa.innerHTML = m.tipo === 'video' ? `<video src="${u}" controls autoplay playsinline></video>`
      : m.tipo === 'arquivo' ? `<div class="visor-arq">${icon('file', 32)}<b>${esc(m.nome)}</b><small>${tamanho(m.tamanho)}</small><a class="btn btn-primary sm" href="${u}" target="_blank" rel="noopener">${icon('external', 15)}Abrir arquivo</a></div>`
      : `<img src="${u}" alt="${esc(m.nome)}" draggable="false">`;
  }

  /* ================= AÇÕES ================= */
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.tagName === 'FORM' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'checkbox')) return;
    const act = el.dataset.act, r = rota(), p = r.nome === 'post' ? porId(r.id) : null;
    if (LEITURA && !['fechar-modal', 'ver-mais', ...(CLIENTE ? ['aprovar', 'pedir-alteracao'] : []), 'ver-midia', 'baixar-midia', 'midia-passo', 'midia-ir', 'copiar-campo', 'tema', 'sair'].includes(act)) return;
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
        if (v === p.status && (p.etapaManual || !ETAPAS_AUTO.includes(v))) break;
        if (v === 'publicado') p.redes.forEach(x => { if (!p.publicadoEm[x]) p.publicadoEm[x] = new Date().toISOString(); });
        else p.publicadoEm = {};
        // voltar para antes de Aprovado: a aprovação antiga deixa de valer; ir para Em aprovação conta como reenvio
        if (ETAPAS_AUTO.includes(v) && p.aprovacao && (p.aprovacao.estado === 'aprovado' || v === 'aprovacao')) p.aprovacao = null;
        if (v === 'aprovado' && !(p.aprovacao && p.aprovacao.estado === 'aprovado')) p.aprovacao = { estado: 'aprovado', nota: '', por: DB.settings.autor || 'Equipe', em: new Date().toISOString() };
        if (v === 'agendado') voltouAgendado(p); else p.status = v;
        p.etapaManual = true;
        p.atualizado = new Date().toISOString(); salvar(); render();
        if (ETAPAS_AUTO.includes(v)) toast(`Etapa fixada em ${statusDe(v).nome}. Ela não muda mais sozinha.`, 'flag');
        if (v === 'agendado') toast(horarioPassou(p) ? 'O horário deste post já passou. Mude a data para ele ser marcado sozinho.' : `Vai para Publicado sozinho em ${textoHorario(p)}`, horarioPassou(p) ? 'alert' : 'clock');
      } break;
      case 'etapa-auto': if (p) {
        p.etapaManual = false;
        if (!ETAPAS_AUTO.includes(p.status)) { p.status = 'ideia'; p.publicadoEm = {}; }
        if (p.aprovacao && p.aprovacao.estado === 'aprovado') p.aprovacao = null;
        ajustarEtapa(p);
        p.atualizado = new Date().toISOString(); salvar(); render();
        toast(`Etapa automática: ${statusDe(p.status).nome}`, 'sparkle');
      } break;
      case 'aprovar': if (p) {
        if (CLIENTE) confirmar('Aprovar este post?', 'A equipe é avisada e o post segue para o agendamento.', 'Aprovar', () => responderAprovacao(p, true, ''), 'btn-primary');
        else responderAprovacao(p, true, '');
      } break;
      case 'pedir-alteracao': if (p) modalAlteracao(p); break;
      case 'reenviar': if (p) {
        const nota = p.aprovacao && p.aprovacao.nota;
        p.aprovacao = null;
        if (p.etapaManual) p.status = 'aprovacao';
        p.comentarios.push({ id: Banco.uid(), autor: DB.settings.autor || 'Equipe', texto: `Ajustou e reenviou para aprovação.${nota ? ` Pedido: ${nota}` : ''}`, em: new Date().toISOString() });
        tocar(p); salvar(); render();
        toast(p.status === 'aprovacao' ? 'Reenviado para aprovação' : 'Falta legenda ou mídia para reenviar', p.status === 'aprovacao' ? 'check' : 'alert');
      } break;
      case 'tipo': if (p) { p.tipo = el.dataset.v; tocar(p); salvar(); render(); } break;
      case 'modelo': if (p) {
        const t = tipoDe(p.tipo), ed = viewEl.querySelector('[data-rt="conteudo"]');
        // cada rótulo do modelo ("GANCHO (0-3s):") vira um título pequeno com uma linha em branco embaixo para escrever
        const modelo = t.modelo.split('\n').filter(l => l.trim()).map(l => /:$/.test(l.trim()) ? `<h3>${esc(l.trim())}</h3><p><br></p>` : `<p>${esc(l.trim())}</p><p><br></p>`).join('');
        ed.innerHTML = (p.conteudo.trim() ? Editor.htmlDe(p.conteudoFmt, p.conteudo) + '<p><br></p>' : '') + modelo;
        guardarEditor(ed); salvar();
        ed.focus();
        const alvo = ed.querySelector('h3 + p') || ed.lastElementChild;
        if (alvo) { const r = document.createRange(); r.selectNodeContents(alvo); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
      } break;
      case 'copiar-campo': if (p) {
        const c = el.dataset.v, texto = p[c] || '', html = Editor.htmlDe(p[c + 'Fmt'], texto);
        if (!texto.trim()) { toast(c === 'legenda' ? 'A legenda está vazia' : 'O conteúdo está vazio', 'alert'); break; }
        const nome = c === 'legenda' ? 'Legenda copiada' : 'Conteúdo copiado';
        try {
          // texto puro para a rede social; HTML para o Notion e o Google Docs manterem a formatação
          await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([texto], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
          toast(nome);
        } catch (err) {
          try { await navigator.clipboard.writeText(texto); toast(nome); }
          catch (err2) { toast('Não foi possível copiar. Selecione o texto e use ⌘C.', 'alert'); }
        }
      } break;
      case 'rede': if (p) {
        const v = el.dataset.v;
        p.redes = p.redes.includes(v) ? p.redes.filter(x => x !== v) : [...p.redes, v].sort((x, y) => REDES.findIndex(q => q.id === x) - REDES.findIndex(q => q.id === y));
        ajustarStatus(p); tocar(p); salvar(); render();
      } break;
      case 'ver-midia': if (p) verMidia(p, el.dataset.mid); break;
      case 'midia-passo': passoMidia(+el.dataset.v); break;
      case 'midia-ir': if (visor) { visor.i = +el.dataset.v; mostrarMidia(); } break;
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
      case 'novo-link': if (p) modalLink(p); break;
      case 'editar-link': if (p) { const l = (p.links || []).find(x => x.id === el.dataset.lid); if (l) modalLink(p, l); } break;
      case 'tirar-link': if (p) {
        const l = (p.links || []).find(x => x.id === el.dataset.lid);
        if (!l) break;
        confirmar('Remover o link?', `"${l.nome || origemLink(l.url)}" sai deste post. O arquivo continua no Drive.`, 'Remover', () => {
          p.links = p.links.filter(x => x.id !== l.id); tocar(p); salvar(); render(); toast('Link removido');
        });
      } break;
      case 'tirar-comentario': if (p) {
        confirmar('Apagar o comentário?', 'Ele sai deste post.', 'Apagar', () => {
          p.comentarios = p.comentarios.filter(c => c.id !== el.dataset.cid); salvar(); render();
        });
      } break;
      case 'duplicar': if (p) {
        const novo = Banco.normalizarPost(JSON.parse(JSON.stringify(p)));
        Object.assign(novo, { id: Banco.uid(), titulo: `${p.titulo} (cópia)`, status: 'ideia', publicadoEm: {}, autoPub: '', comentarios: [], exemplo: false, criado: new Date().toISOString() });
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
      case 'ac-recarregar': ACESSOS = null; render(); break;
      case 'ac-liberar': { const c = clienteDe(el.dataset.cliente); if (c) modalAcesso('cliente', c); break; }
      case 'ac-convidar': modalAcesso('time'); break;
      case 'ac-convite': {
        const a = acessoPorId(el.dataset.id), cod = a && codigos()[a.id];
        if (!a) break;
        if (cod) modalConvite(a, cod);
        else confirmar('Gerar um código novo?', `O código deste acesso foi criado em outro aparelho. Um código novo substitui o anterior, e ${a.nome || a.email} vai precisar entrar de novo.`, 'Gerar código novo', () => novoCodigo(a));
        break;
      }
      case 'ac-codigo': {
        const a = acessoPorId(el.dataset.id);
        if (a) confirmar('Gerar um código novo?', `O código atual de ${a.nome || a.email} deixa de valer e quem estiver dentro precisa entrar de novo.`, 'Gerar código novo', () => novoCodigo(a));
        break;
      }
      case 'ac-pausar': {
        const a = acessoPorId(el.dataset.id);
        if (!a) break;
        const fazer = async () => {
          try { await Nuvem.chamar('post_acesso_suspender', { p_id: a.id, p_suspenso: !a.suspenso }); a.suspenso = !a.suspenso; render(); toast(a.suspenso ? 'Acesso pausado' : 'Acesso reativado'); }
          catch (e) { toast('Não foi possível agora. Confira a internet.', 'alert'); }
        };
        if (a.suspenso) fazer();
        else confirmar('Pausar este acesso?', `${a.nome || a.email} sai do sistema e não consegue entrar até você reativar. O código continua o mesmo.`, 'Pausar', fazer);
        break;
      }
      case 'ac-remover': {
        const a = acessoPorId(el.dataset.id);
        if (a) confirmar('Remover este acesso?', `${a.nome || a.email} sai do sistema e o código deixa de valer. Os posts não mudam.`, 'Remover', async () => {
          try { await Nuvem.chamar('post_acesso_remover', { p_id: a.id }); guardarCodigo(a.id, null); ACESSOS.acessos = ACESSOS.acessos.filter(x => x.id !== a.id); render(); toast('Acesso removido'); }
          catch (e) { toast('Não foi possível agora. Confira a internet.', 'alert'); }
        });
        break;
      }
      case 'ver-mais': {
        const box = el.closest('.recolhe'), abrir = box.classList.contains('fechado'), id = rota().id;
        if (abrir) UI.abertos.add(id); else UI.abertos.delete(id);
        ajustarRecolhe(box, !abrir);
        if (!abrir && box.getBoundingClientRect().top < 0) box.closest('.panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
        break;
      }
      case 'tema': DB.settings.tema = Cosmos.aplicar(el.dataset.v); if (LEITURA) temaLocal(DB.settings.tema); salvar(); render(); break;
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
        setTimeout(() => location.reload(), ok ? 0 : 1800);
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
    if (!campo || ['data', 'hora', 'objetivo', 'clienteId'].includes(campo) || LEITURA) return;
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
    if (t.dataset.act === 'ac-outro') { const c = clienteDe(t.value); t.value = ''; if (c) modalAcesso('cliente', c); return; }
    if (t.dataset.act === 'ac-nivel') {
      const a = acessoPorId(t.dataset.id);
      if (!a) return;
      salvarAcesso({ ...a, pode: t.value }, false).then(r => {
        if (!r || r.erro) { toast('Não foi possível mudar agora', 'alert'); t.value = a.pode; return; }
        a.pode = t.value; toast(t.value === 'editar' ? `${a.nome || a.email} agora vê e edita` : `${a.nome || a.email} agora só vê`);
      }).catch(() => { toast('Não foi possível agora. Confira a internet.', 'alert'); t.value = a.pode; });
      return;
    }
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
    if (campo === 'clienteId') {
      const c = clienteDe(t.value), solto = t.selectedOptions[0] && t.selectedOptions[0].dataset.solto;
      p.clienteId = c ? c.id : '';
      p.cliente = c ? c.nome : (solto ? p.cliente : '');
      tocar(p); salvar(); render();
    }
  });
  // Campos com formatação: guardam o texto puro (busca, contagem, copiar para a rede) e o HTML limpo.
  function guardarEditor(ed) {
    const campo = ed.dataset.rt;
    if (!['conteudo', 'legenda', 'objetivoNota'].includes(campo)) return;
    const p = porId(rota().id);
    if (!p) return;
    const { html, texto } = Editor.ler(ed);
    if (html === (p[campo + 'Fmt'] || '') && texto === p[campo]) return;
    p[campo] = texto; p[campo + 'Fmt'] = html; tocar(p); salvarLogo();
    if (campo === 'legenda') document.getElementById('legenda-info').innerHTML = infoLegenda(p);
  }
  Editor.iniciar({ aoMudar: guardarEditor });

  viewEl.addEventListener('submit', e => {
    if (e.target.dataset.act !== 'comentar') return;
    e.preventDefault();
    const p = porId(rota().id), fd = new FormData(e.target), ed = e.target.querySelector('[data-rt="comentario"]');
    const { html, texto } = Editor.ler(ed);
    if (!p) return;
    if (!texto.trim()) { ed.focus(); return; }
    if (fd.get('autor')) DB.settings.autor = fd.get('autor').trim();
    p.comentarios.push({ id: Banco.uid(), autor: DB.settings.autor || 'Eu', texto, fmt: html, em: new Date().toISOString() });
    tocar(p); salvar(); render();
    const lista = viewEl.querySelector('.coment-lista');
    if (lista) lista.lastElementChild.scrollIntoView({ block: 'nearest' });
  });
  viewEl.addEventListener('keydown', e => {
    if (e.target.dataset && e.target.dataset.rt === 'comentario' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.target.closest('form').requestSubmit(); }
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
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && modalRoot.querySelector('.visor')) { e.preventDefault(); passoMidia(e.key === 'ArrowRight' ? 1 : -1); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('busca').focus(); return; }
    const digitando = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable || modalRoot.innerHTML;
    if (digitando || e.metaKey || e.ctrlKey || e.altKey) return;
    const r = rota();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const n = e.key === 'ArrowLeft' ? -1 : 1;
      if (r.nome === 'mes') location.hash = `#/mes/${somarMeses(r.id, n)}`;
      else if (r.nome === 'dia') location.hash = `#/dia/${somarDias(r.id, n)}`;
      else if (r.nome === 'meses') location.hash = `#/meses/${Number(r.id) + n}`;
    }
    if (e.key === 'n' && r.nome !== 'post' && !LEITURA) modalNovoPost(r.nome === 'dia' ? r.id : undefined);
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
      <p class="acesso-sub">Entre com o seu e-mail. Quem recebeu um convite usa o código que veio nele.</p>
      <form id="acesso-form" class="acesso-form" novalidate>
        <label class="field"><span>E-mail</span><input type="email" name="email" autocomplete="username" required></label>
        <label class="field"><span>Senha ou código de acesso</span><input type="password" name="senha" autocomplete="current-password" required></label>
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
          erro.textContent = r.erro === 'bloqueado' ? 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.'
            : r.erro === 'suspenso' ? 'Este acesso está pausado. Fale com quem enviou o convite.'
            : 'E-mail, senha ou código não conferem.';
          return;
        }
        // Recarrega para abrir do jeito certo para quem entrou (administrador, time ou cliente).
        location.reload();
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
        if (LEITURA) { DB = Banco.normalizar(novo); if (temaLocal()) DB.settings.tema = temaLocal(); }
        else {
          try { localStorage.setItem(Banco.CHAVE, JSON.stringify(novo)); } catch (e) { /* sem espaço */ }
          DB = Banco.carregar(); ligarClientesAntigos();
        }
        Cosmos.aplicar(DB.settings.tema);
        render();
      },
      // Alguém digitando ou com uma janela aberta: a busca espera, para não trocar os dados no meio.
      ocupado: () => !!arrasto || !!modalRoot.innerHTML.trim() || (viewEl.contains(document.activeElement) && (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable)),
      aviso: msg => toast(msg, 'alert'),
      semAcesso: () => telaAcesso(),
      sincronizou: () => {},
    });
    if (Nuvem.sessao()) {
      Nuvem.conferir().then(mudou => { if (mudou) location.reload(); });
      setTimeout(subirPendentes, 3000);
      carregarClientes();
    }
  }
})();
