/* Dados do sistema de postagens no Supabase (tabela post_state, funções post_state_get/post_state_put).
   O navegador guarda uma cópia (abre rápido e funciona sem internet); o banco é a versão oficial.
   Cada gravação leva a versão de onde partiu (rev): se outra chegou antes (outro computador, o celular),
   junta as duas post por post antes de gravar de novo. O login é o mesmo do sistema de projetos. */
const Nuvem = (() => {
  'use strict';
  const CFG = window.APP_CONFIG && window.APP_CONFIG.supabaseUrl && window.APP_CONFIG.supabaseKey ? window.APP_CONFIG : null;
  const CHAVE_SESSAO = 'gestao-postagens.sessao';
  const lerSessao = () => { try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO) || 'null'); } catch (e) { return null; } };
  let sessao = lerSessao(); // { token, email, papel, nome }
  // papel: dono (vê e edita tudo) · editar (time, edita tudo) · ver (time, só vê) · cliente (só vê os posts dele)
  const papel = () => (sessao && sessao.papel) || 'dono';
  const soLeitura = () => ['ver', 'cliente'].includes(papel());
  const COLS = ['posts'];
  let app = null;          // { chave, novo, obter, trocar, aviso, ocupado, semAcesso, sincronizou }
  let meta = { rev: 0, base: null, dirty: false };
  let metaKey = '';
  let timer = null, enviando = null, avisouErro = false, pronto = false, mudancas = 0;

  /* JSON com as chaves em ordem: o banco devolve as chaves noutra ordem e a comparação não pode depender disso. */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function hash(v) {
    const s = canon(v); let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + s.length.toString(36);
  }
  function retrato(db) {
    const r = { settings: hash(db.settings || {}) };
    COLS.forEach(c => (db[c] || []).forEach(x => { r[c + ':' + x.id] = hash(x); }));
    return r;
  }
  function lerMeta() { try { Object.assign(meta, JSON.parse(localStorage.getItem(metaKey) || '{}')); } catch (e) { /* começa do zero */ } }
  function gravarMeta() { if (soLeitura()) return; try { localStorage.setItem(metaKey, JSON.stringify(meta)); } catch (e) { /* sem espaço */ } }

  /* Junta a versão daqui (local) com a do banco (remoto), usando o retrato da última sincronização (base).
     Post que só um lado mudou: vale a mudança. Os dois mudaram: vale o daqui.
     Post novo de qualquer lado entra; apagado de um lado sai, a menos que o outro lado o tenha mudado. */
  function juntar(local, remoto, base) {
    base = base || {};
    const out = { ...remoto, ...local };
    out.settings = hash(local.settings || {}) === base.settings ? remoto.settings : local.settings;
    COLS.forEach(c => {
      const L = local[c] || [], R = remoto[c] || [];
      const mapR = new Map(R.map(x => [x.id, x])), mapL = new Map(L.map(x => [x.id, x]));
      const res = [];
      L.forEach(x => {
        const k = c + ':' + x.id, r = mapR.get(x.id), hl = hash(x);
        if (r) res.push(hl === base[k] ? r : x);
        else if (!(k in base) || hl !== base[k]) res.push(x);
      });
      R.forEach(r => {
        if (mapL.has(r.id)) return;
        const k = c + ':' + r.id;
        if (!(k in base) || hash(r) !== base[k]) res.push(r);
      });
      out[c] = res;
    });
    return out;
  }

  function perdeuAcesso() {
    sessao = null; try { localStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* segue */ }
    if (app && app.semAcesso) app.semAcesso();
  }
  async function rpc(fn, body) {
    const r = await fetch(`${CFG.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: sessao && sessao.token, ...body }),
    });
    const out = await r.json().catch(() => null);
    if (!r.ok) {
      if (out && /forbidden/.test(out.message || '')) perdeuAcesso();
      throw new Error((out && out.message) || `Erro ${r.status}`);
    }
    return out;
  }
  async function rpcLivre(fn, body) {
    const r = await fetch(`${CFG.supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => null);
    if (!r.ok) throw new Error((out && out.message) || `Erro ${r.status}`);
    return out;
  }
  // Mídias: a função "postagens-midias" confere o login e devolve endereços assinados do armazenamento.
  async function midias(acao, body) {
    if (!CFG || !sessao) throw new Error('sem sessão');
    const r = await fetch(`${CFG.supabaseUrl}/functions/v1/postagens-midias`, {
      method: 'POST',
      headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: sessao.token, acao, ...body }),
    });
    const out = await r.json().catch(() => null);
    if (r.status === 403) { perdeuAcesso(); throw new Error('sem acesso'); }
    if (!r.ok) throw new Error((out && out.erro) || `Erro ${r.status}`);
    return out;
  }

  function falhou() {
    if (!avisouErro) { avisouErro = true; app.aviso('Sem conexão com o banco: as alterações ficam neste computador e sobem quando a internet voltar.'); }
  }
  function adotar(dados, rev) {
    app.trocar(dados);
    meta.rev = rev; meta.base = retrato(app.obter()); meta.dirty = false; gravarMeta();
  }
  function trocarJunto(junto, remoto, rev) {
    app.trocar(junto);
    meta.rev = rev; meta.base = retrato(remoto); meta.dirty = true; gravarMeta();
  }

  async function enviar() {
    if (!CFG || !pronto || !sessao || soLeitura()) return;
    if (enviando) return enviando.then(() => { if (meta.dirty) return enviar(); });
    enviando = (async () => {
      try {
        for (let tentativa = 0; tentativa < 4; tentativa++) {
          const marca = mudancas;
          const db = JSON.parse(JSON.stringify(app.obter()));
          const r = await rpc('post_state_put', { p_data: db, p_base_rev: meta.rev });
          if (r && r.ok) {
            meta.rev = r.rev; meta.base = retrato(db); meta.dirty = mudancas !== marca; gravarMeta();
            avisouErro = false;
            if (app.sincronizou) app.sincronizou();
            if (!meta.dirty) return;
            continue;
          }
          trocarJunto(juntar(app.obter(), r.data, meta.base), r.data, r.rev);
        }
      } catch (e) { falhou(); }
    })();
    return enviando.finally(() => { enviando = null; });
  }

  async function buscar() {
    if (!CFG || enviando || !sessao) return;
    if (app.ocupado()) return; // alguém digitando ou com janela aberta: busca depois
    try {
      const r = await rpc('post_state_get', {});
      avisouErro = false;
      // Quem só vê: o banco vale sempre, nada daqui sobe.
      if (soLeitura()) {
        if (r && r.rev !== meta.rev) { meta.rev = r.rev; app.trocar(r.data); }
        pronto = true;
        return;
      }
      if (!r) { meta.rev = 0; pronto = true; return enviar(); }   // banco vazio: sobe o que está aqui
      if (r.rev === meta.rev) { pronto = true; if (meta.dirty) return enviar(); return; }
      if (!meta.base) {
        try { localStorage.setItem(metaKey + '.copia-antiga', JSON.stringify(app.obter())); } catch (e) { /* sem espaço */ }
        // Navegador que só tinha os posts de exemplo: o banco vale.
        if (app.novo()) { adotar(r.data, r.rev); pronto = true; return; }
        trocarJunto(juntar(app.obter(), r.data, {}), r.data, r.rev);
        pronto = true;
        return enviar();
      }
      if (!meta.dirty) { adotar(r.data, r.rev); pronto = true; return; }
      trocarJunto(juntar(app.obter(), r.data, meta.base), r.data, r.rev);
      pronto = true;
      return enviar();
    } catch (e) { falhou(); }
  }

  function guardarSessao(nova) {
    sessao = nova;
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
    ligar();
  }
  let ligado = false;
  function ligar() {
    if (ligado || !CFG || !sessao || !app) return;
    ligado = true;
    buscar();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') buscar(); });
    window.addEventListener('focus', () => buscar());
    setInterval(() => { if (document.visibilityState === 'visible') buscar(); }, 60000);
  }
  return {
    ativo: !!CFG,
    sessao: () => sessao,
    pendente: () => !!meta.dirty,
    async existeDono() { return !!(await rpcLivre('dono_existe', {})); },
    papel,
    soLeitura,
    async entrar(email, senha) {
      const r = await rpcLivre('post_entrar', { p_email: email, p_senha: senha });
      if (r && r.sessao) {
        sessao = { token: r.sessao, email: email.trim().toLowerCase(), papel: r.papel || 'dono', nome: r.nome || '' };
        localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
        return { ok: true, papel: sessao.papel };
      }
      return r || { erro: 'invalido' };
    },
    // Confere no servidor o papel desta sessão (pode ter mudado desde o login). Devolve true se mudou.
    async conferir() {
      if (!CFG || !sessao) return false;
      try {
        const q = await rpc('post_eu', {});
        if (q && q.papel && q.papel !== papel()) { sessao = { ...sessao, papel: q.papel, nome: q.nome || sessao.nome }; localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao)); return true; }
      } catch (e) { /* sem internet: segue com o que tem */ }
      return false;
    },
    chamar: (fn, body) => rpc(fn, body || {}),
    async sair() {
      if (meta.dirty) { try { await enviar(); } catch (e) { /* segue */ } }
      const t = sessao && sessao.token;
      sessao = null; try { localStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* segue */ }
      if (t) { try { await rpcLivre('post_sair', { p_sessao: t }); } catch (e) { /* segue */ } }
      return !meta.dirty;
    },
    midias,
    buscar: () => buscar(),
    juntar, retrato, // usados nos testes
    iniciar(opcoes) { app = opcoes; metaKey = opcoes.chave + '.nuvem'; if (!soLeitura()) lerMeta(); ligar(); },
    salvou() {
      if (!app || soLeitura()) return;
      mudancas++; meta.dirty = true; gravarMeta();
      clearTimeout(timer); timer = setTimeout(enviar, 800);
    },
  };
})();
window.Nuvem = Nuvem;
