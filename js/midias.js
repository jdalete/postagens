/* Mídias dos posts (imagens, vídeos e outros arquivos).
   Ficam no IndexedDB deste navegador (abre na hora) e sobem para o armazenamento do Supabase
   (aparecem em qualquer computador ou celular com o login). O arquivo original fica intacto
   (para baixar e publicar); imagens e vídeos ganham uma miniatura. Limite da nuvem: 50 MB por arquivo. */
const Midias = (() => {
  const BANCO = 'gestao-postagens-midias', LOJA = 'arquivos';
  let conexao = null;
  const urls = new Map(); // id -> URL temporária já criada
  const LIMITE_NUVEM = 50 * 1024 * 1024;
  const nuvem = () => !!(window.Nuvem && Nuvem.ativo && Nuvem.sessao());

  function abrir() {
    if (conexao) return conexao;
    conexao = new Promise((ok, erro) => {
      const req = indexedDB.open(BANCO, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(LOJA);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => erro(req.error);
    });
    return conexao;
  }
  async function loja(modo) { const db = await abrir(); return db.transaction(LOJA, modo).objectStore(LOJA); }
  const pedir = req => new Promise((ok, erro) => { req.onsuccess = () => ok(req.result); req.onerror = () => erro(req.error); });

  // Miniatura de até 480px em JPEG, a partir de uma imagem ou de um quadro do vídeo.
  function miniaturaDe(fonte, w, h) {
    const lado = 480, k = Math.min(1, lado / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
    return new Promise(ok => c.toBlob(b => ok(b), 'image/jpeg', 0.82));
  }
  function lerImagem(arquivo) {
    return new Promise(ok => {
      const url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = async () => { const r = { w: img.naturalWidth, h: img.naturalHeight, thumb: await miniaturaDe(img, img.naturalWidth, img.naturalHeight) }; URL.revokeObjectURL(url); ok(r); };
      img.onerror = () => { URL.revokeObjectURL(url); ok({}); };
      img.src = url;
    });
  }
  function lerVideo(arquivo) {
    return new Promise(ok => {
      const url = URL.createObjectURL(arquivo), v = document.createElement('video');
      let feito = false;
      const fim = r => { if (feito) return; feito = true; URL.revokeObjectURL(url); ok(r); };
      v.muted = true; v.preload = 'auto'; v.playsInline = true;
      v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
      v.onseeked = async () => fim({ w: v.videoWidth, h: v.videoHeight, duracao: v.duration, thumb: v.videoWidth ? await miniaturaDe(v, v.videoWidth, v.videoHeight) : null });
      v.onerror = () => fim({});
      setTimeout(() => fim({}), 8000);
      v.src = url;
    });
  }

  async function guardar(arquivo) {
    const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const ehImagem = arquivo.type.startsWith('image/'), ehVideo = arquivo.type.startsWith('video/');
    const extra = ehImagem ? await lerImagem(arquivo) : ehVideo ? await lerVideo(arquivo) : {};
    const s = await loja('readwrite');
    await pedir(s.put({ blob: arquivo, thumb: extra.thumb || null }, id));
    return {
      id, nome: arquivo.name, mime: arquivo.type, tamanho: arquivo.size,
      tipo: ehImagem ? 'imagem' : ehVideo ? 'video' : 'arquivo',
      w: extra.w || 0, h: extra.h || 0, duracao: extra.duracao || 0, em: new Date().toISOString(),
    };
  }
  async function ler(id) { const s = await loja('readonly'); return pedir(s.get(id)); }
  // Endereço para mostrar ou baixar: primeiro o que está neste navegador, senão um endereço assinado da nuvem (vale 1 hora).
  async function url(id, miniatura) {
    const chave = id + (miniatura ? ':t' : '');
    const guardado = urls.get(chave);
    if (guardado && (!guardado.ate || guardado.ate > Date.now())) return guardado.u;
    const r = await ler(id).catch(() => null);
    if (r) {
      const u = URL.createObjectURL(miniatura ? (r.thumb || r.blob) : r.blob);
      urls.set(chave, { u });
      return u;
    }
    if (!nuvem()) return null;
    try {
      const out = await Nuvem.midias('ler', { ids: [id], miniatura: !!miniatura });
      const u = out && out.urls && out.urls[id];
      if (!u) return null;
      urls.set(chave, { u, ate: Date.now() + 50 * 60 * 1000 });
      return u;
    } catch (e) { return null; }
  }
  // Arquivo inteiro (para baixar com o nome certo): do navegador ou da nuvem.
  async function arquivo(id) {
    const r = await ler(id).catch(() => null);
    if (r) return r.blob;
    const u = await url(id);
    if (!u) return null;
    const resp = await fetch(u);
    return resp.ok ? resp.blob() : null;
  }
  // Sobe o original e a miniatura. Devolve 'ok', 'grande' (passa de 50 MB) ou 'falhou'.
  async function subir(id) {
    if (!nuvem()) return 'falhou';
    const r = await ler(id).catch(() => null);
    if (!r) return 'falhou';
    if (r.blob.size > LIMITE_NUVEM) return 'grande';
    try {
      const out = await Nuvem.midias('enviar', { id, miniatura: !!r.thumb });
      const put = (destino, blob) => fetch(destino, { method: 'PUT', headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-upsert': 'true' }, body: blob })
        .then(x => { if (!x.ok) throw new Error('envio ' + x.status); });
      await put(out.original, r.blob);
      if (r.thumb && out.miniatura) await put(out.miniatura, r.thumb);
      return 'ok';
    } catch (e) { console.warn('Mídia não subiu', id, e); return 'falhou'; }
  }
  async function apagar(id, naNuvem) {
    const s = await loja('readwrite');
    await pedir(s.delete(id));
    [id, id + ':t'].forEach(k => { const g = urls.get(k); if (g) { if (!g.ate) URL.revokeObjectURL(g.u); urls.delete(k); } });
    if (naNuvem && nuvem()) await Nuvem.midias('apagar', { ids: [id] }).catch(() => {});
  }
  // Cópia para outro post: no navegador (se o arquivo está aqui) e na nuvem (se já tinha subido).
  async function copiar(id, naNuvem) {
    const novo = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const r = await ler(id).catch(() => null);
    if (r) { const s = await loja('readwrite'); await pedir(s.put(r, novo)); }
    let subiu = false;
    if (naNuvem && nuvem()) subiu = await Nuvem.midias('copiar', { de: id, para: novo }).then(() => true).catch(() => false);
    return r || subiu ? { id: novo, nuvem: subiu } : null;
  }
  return { guardar, ler, url, arquivo, subir, apagar, copiar, LIMITE_NUVEM };
})();
