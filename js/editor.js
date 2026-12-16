/* Editor de texto com formatação, no jeito do Notion.
   - Colar do Notion (ou do Google Docs, de sites) mantém títulos, listas, tarefas, citação, negrito, itálico, sublinhado, riscado, código e links.
   - Atalhos enquanto digita: "# ", "## ", "### ", "- ", "1. ", "[] ", "> " e "---" + Enter.
   - Teclas: ⌘B, ⌘I, ⌘U, ⌘⇧S (riscado), ⌘E (código), ⌘K (link).
   - Selecionar um trecho mostra a barra de formatação.
   Cada campo guarda duas coisas: o texto puro (busca, contagem de caracteres, copiar para a rede) e o HTML limpo. */
const Editor = (() => {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ================= Limpeza do HTML (o que entra e o que fica guardado) ================= */
  const BLOCOS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH',
    'DETAILS', 'SUMMARY', 'FIGURE', 'FIGCAPTION', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'ASIDE', 'MAIN', 'NAV', 'DL', 'DT', 'DD', 'ADDRESS', 'CENTER']);
  const DESCARTAR = new Set(['SCRIPT', 'STYLE', 'META', 'TITLE', 'HEAD', 'LINK', 'IMG', 'SVG', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO', 'CANVAS',
    'BUTTON', 'SELECT', 'TEXTAREA', 'TEMPLATE', 'NOSCRIPT', 'INPUT', 'FORM', 'MATH', 'PICTURE', 'SOURCE', 'COLGROUP', 'COL']);
  const LINK_OK = /^(https?:|mailto:|tel:)/i;

  const temBloco = n => [...n.children].some(c => BLOCOS.has(c.tagName) || temBloco(c));
  const ehCaixa = n => n && n.nodeType === 1 && /checkbox/i.test(n.className || '');

  // Formatos de um elemento inline: pela tag e pelo estilo (o Google Docs marca negrito só no estilo).
  function formatos(n) {
    const tag = n.tagName, st = n.style || {}, f = [];
    const peso = st.fontWeight;
    const negritoTag = (tag === 'B' || tag === 'STRONG') && !/^(normal|[1-4]00)$/.test(peso);
    if (negritoTag || /^(bold|bolder|[6-9]00)$/.test(peso)) f.push('strong');
    if (tag === 'I' || tag === 'EM' || tag === 'CITE' || st.fontStyle === 'italic') f.push('em');
    const deco = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`;
    if (tag === 'U' || tag === 'INS' || /underline/.test(deco)) f.push('u');
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || /line-through/.test(deco)) f.push('s');
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || tag === 'TT') f.push('code');
    if (tag === 'MARK') f.push('mark');
    if (tag === 'A') { const h = (n.getAttribute('href') || '').trim(); if (LINK_OK.test(h)) f.push('a:' + h); }
    return f;
  }

  // Copia o conteúdo inline de "orig" para dentro de "alvo". Blocos que aparecem no meio viram quebra de linha.
  function inline(orig, alvo, ativos) {
    for (const n of [...orig.childNodes]) {
      if (n.nodeType === 3) {
        // quebras de linha do código-fonte viram espaço; espaços digitados ficam como estão
        const t = n.nodeValue.replace(/\s*[\r\n]+\s*/g, ' ').replace(/\t/g, ' ').replace(/\u00a0/g, ' ');
        if (t) alvo.appendChild(document.createTextNode(t));
        continue;
      }
      if (n.nodeType !== 1 || DESCARTAR.has(n.tagName) || ehCaixa(n)) continue;
      if (n.tagName === 'BR') { alvo.appendChild(document.createElement('br')); continue; }
      if (BLOCOS.has(n.tagName)) {
        if (n.tagName === 'UL' || n.tagName === 'OL') continue; // listas dentro de item são tratadas por quem chamou
        if (temConteudo(alvo) && alvo.lastChild && alvo.lastChild.nodeName !== 'BR') alvo.appendChild(document.createElement('br'));
        inline(n, alvo, ativos);
        continue;
      }
      const novos = formatos(n).filter(f => !ativos.has(f.startsWith('a:') ? 'a' : f));
      let topo = null, fundo = alvo;
      for (const f of novos) {
        let el;
        if (f.startsWith('a:')) { el = document.createElement('a'); el.href = f.slice(2); el.target = '_blank'; el.rel = 'noopener noreferrer'; }
        else el = document.createElement(f);
        if (topo) fundo.appendChild(el); else topo = el;
        fundo = el;
      }
      const prox = new Set(ativos); novos.forEach(f => prox.add(f.startsWith('a:') ? 'a' : f));
      if (topo) { inline(n, fundo, prox); if (temConteudo(topo)) alvo.appendChild(topo); }
      else inline(n, alvo, prox);
    }
  }
  const temConteudo = el => !!(el.textContent.trim() || el.querySelector('br'));

  function marcado(li) {
    const cx = li.querySelector('input[type="checkbox"]');
    if (cx) return cx.checked || cx.hasAttribute('checked');
    if (li.querySelector('.checkbox-on, .to-do-children-checked, [aria-checked="true"]')) return true;
    if (li.getAttribute('data-feito') === '1' || li.getAttribute('aria-checked') === 'true') return true;
    return /^\s*(\[x\]|☑|✅|✓)/i.test(li.textContent);
  }
  const ehTarefa = (lista) => {
    const itens = [...lista.children].filter(li => li.tagName === 'LI');
    return /to-?do|todo|task|checklist/i.test(lista.className || '') || lista.getAttribute('data-tipo') === 'todo'
      || itens.some(li => li.querySelector(':scope > input[type="checkbox"], :scope > .checkbox, :scope > label > input[type="checkbox"], :scope > p > input[type="checkbox"], .checkbox-off, .checkbox-on'))
      || (itens.length > 0 && itens.every(li => /^\s*(\[[ xX]?\]|☐|☑)/.test(li.textContent)));
  };

  function lista(orig) {
    const todo = ehTarefa(orig);
    const out = document.createElement(orig.tagName === 'OL' && !todo ? 'ol' : 'ul');
    if (todo) out.className = 'todo';
    let ultimo = null;
    for (const c of [...orig.childNodes]) {
      if (c.nodeType === 1 && (c.tagName === 'UL' || c.tagName === 'OL')) { // lista aninhada fora de <li> (Google Docs)
        const sub = lista(c);
        if (!sub.children.length) continue;
        if (!ultimo) { ultimo = document.createElement('li'); out.appendChild(ultimo); }
        ultimo.appendChild(sub);
        continue;
      }
      if (c.nodeType === 3 && !c.nodeValue.trim()) continue;
      if (c.nodeType === 1 && DESCARTAR.has(c.tagName)) continue;
      const li = document.createElement('li');
      if (c.nodeType === 1) {
        inline(c, li, new Set());
        if (todo && marcado(c)) li.setAttribute('data-feito', '1');
        // listas dentro deste item (sub-itens), sem pegar as que estão dentro de sub-itens
        [...c.querySelectorAll('ul, ol')].filter(s => (s.parentElement.closest('li') || c) === c).forEach(s => {
          const sub = lista(s); if (sub.children.length) li.appendChild(sub);
        });
      } else li.appendChild(document.createTextNode(c.nodeValue.trim()));
      if (todo) { // tira a marcação de texto "[ ]" / "[x]" que algumas fontes deixam no começo
        const p = li.firstChild;
        if (p && p.nodeType === 3) p.nodeValue = p.nodeValue.replace(/^\s*(\[[ xX]?\]|☐|☑|✅|✓)\s*/, '');
      }
      if (!temConteudo(li) && !li.querySelector('ul, ol')) li.appendChild(document.createElement('br'));
      out.appendChild(li); ultimo = li;
    }
    return out;
  }

  // Converte os nós de "orig" em blocos dentro de "destino".
  function blocos(orig, destino) {
    let atual = null;
    const paragrafo = () => { if (!atual) { atual = document.createElement('p'); destino.appendChild(atual); } return atual; };
    for (const n of [...orig.childNodes]) {
      if (n.nodeType === 3) {
        if (!atual && !n.nodeValue.trim()) continue;
        inline({ childNodes: [n] }, paragrafo(), new Set());
        continue;
      }
      if (n.nodeType !== 1 || DESCARTAR.has(n.tagName) || ehCaixa(n)) continue;
      const tag = n.tagName;
      if (tag === 'BR') { if (atual) atual.appendChild(document.createElement('br')); else destino.appendChild(document.createElement('p')).appendChild(document.createElement('br')); continue; }
      if (!BLOCOS.has(tag)) {
        if (temBloco(n)) { atual = null; blocos(n, destino); atual = null; }
        else inline({ childNodes: [n] }, paragrafo(), new Set());
        continue;
      }
      atual = null;
      if (/^H[1-6]$/.test(tag)) {
        const h = document.createElement(tag === 'H1' ? 'h1' : tag === 'H2' ? 'h2' : 'h3');
        inline(n, h, new Set(['strong']));
        if (h.textContent.trim()) destino.appendChild(h);
      } else if (tag === 'UL' || tag === 'OL') {
        const l = lista(n); if (l.children.length) destino.appendChild(l);
      } else if (tag === 'LI') {
        const ul = document.createElement('ul'); destino.appendChild(ul);
        const li = document.createElement('li'); inline(n, li, new Set()); ul.appendChild(li);
      } else if (tag === 'BLOCKQUOTE' || (tag === 'ASIDE') || /callout|quote/i.test(n.className || '')) {
        const q = document.createElement('blockquote');
        inline(n, q, new Set());
        while (q.lastChild && q.lastChild.nodeName === 'BR') q.lastChild.remove();
        if (temConteudo(q)) destino.appendChild(q);
      } else if (tag === 'PRE') {
        const pre = document.createElement('pre'); pre.textContent = n.textContent.replace(/\n$/, '');
        destino.appendChild(pre);
      } else if (tag === 'HR') {
        destino.appendChild(document.createElement('hr'));
      } else if (tag === 'TABLE' || tag === 'THEAD' || tag === 'TBODY' || tag === 'TFOOT') {
        [...n.querySelectorAll('tr')].filter(tr => tr.closest('table') === (tag === 'TABLE' ? n : n.closest('table'))).forEach(tr => {
          const p = document.createElement('p');
          [...tr.children].forEach((td, i) => { if (i) p.appendChild(document.createTextNode(' · ')); inline(td, p, td.tagName === 'TH' ? new Set() : new Set()); });
          if (temConteudo(p)) destino.appendChild(p);
        });
      } else if (tag === 'TR') {
        const p = document.createElement('p');
        [...n.children].forEach((td, i) => { if (i) p.appendChild(document.createTextNode(' · ')); inline(td, p, new Set()); });
        if (temConteudo(p)) destino.appendChild(p);
      } else if (temBloco(n)) {
        blocos(n, destino);
      } else {
        const p = document.createElement('p');
        inline(n, p, new Set());
        if (temConteudo(p)) destino.appendChild(p);
        else if (tag === 'P') { p.appendChild(document.createElement('br')); destino.appendChild(p); } // linha em branco
      }
    }
  }

  function arrumarFinal(raiz) {
    // tira <br> sobrando no fim dos blocos, que o navegador deixa ao digitar
    raiz.querySelectorAll('p, h1, h2, h3, li, blockquote').forEach(b => {
      const ult = b.lastChild;
      if (ult && ult.nodeName === 'BR' && b.childNodes.length > 1 && !(ult.previousSibling && ult.previousSibling.nodeName === 'BR')) ult.remove();
    });
    return raiz;
  }

  // HTML qualquer → HTML limpo, só com as tags que o editor conhece.
  function limpar(html) {
    if (!html) return '';
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const raiz = document.createElement('div');
    blocos(doc.body, raiz);
    arrumarFinal(raiz);
    return raiz.innerHTML;
  }

  /* ================= Texto puro ================= */
  // Texto puro antigo → HTML, uma linha por parágrafo, sem interpretar nada (o texto continua igual).
  function deTexto(t) {
    if (!t) return '';
    return String(t).split('\n').map(l => `<p>${l ? esc(l) : '<br>'}</p>`).join('');
  }

  // Markdown (é o que o Notion põe no texto puro) → HTML.
  function deMarkdown(md) {
    const linhas = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const inl = s => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>')
      .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    let out = '', listaAberta = null, emCodigo = false, codigo = [];
    const fechar = () => { if (listaAberta) { out += `</${listaAberta === 'todo' ? 'ul' : listaAberta}>`; listaAberta = null; } };
    const abrir = t => { if (listaAberta !== t) { fechar(); out += t === 'todo' ? '<ul class="todo">' : `<${t}>`; listaAberta = t; } };
    for (const linha of linhas) {
      if (/^\s*```/.test(linha)) {
        if (emCodigo) { out += `<pre>${esc(codigo.join('\n'))}</pre>`; codigo = []; emCodigo = false; }
        else { fechar(); emCodigo = true; }
        continue;
      }
      if (emCodigo) { codigo.push(linha); continue; }
      let m;
      if ((m = linha.match(/^\s*[-*+]\s+\[([ xX]?)\]\s+(.*)$/))) { abrir('todo'); out += `<li${m[1].trim() ? ' data-feito="1"' : ''}>${inl(m[2]) || '<br>'}</li>`; continue; }
      if ((m = linha.match(/^\s*[-*+•]\s+(.*)$/))) { abrir('ul'); out += `<li>${inl(m[1]) || '<br>'}</li>`; continue; }
      if ((m = linha.match(/^\s*\d+[.)]\s+(.*)$/))) { abrir('ol'); out += `<li>${inl(m[1]) || '<br>'}</li>`; continue; }
      fechar();
      if ((m = linha.match(/^(#{1,6})\s+(.*)$/))) { const n = Math.min(m[1].length, 3); out += `<h${n}>${inl(m[2])}</h${n}>`; continue; }
      if ((m = linha.match(/^>\s?(.*)$/))) { out += `<blockquote>${inl(m[1]) || '<br>'}</blockquote>`; continue; }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(linha)) { out += '<hr>'; continue; }
      out += `<p>${inl(linha) || '<br>'}</p>`;
    }
    if (emCodigo) out += `<pre>${esc(codigo.join('\n'))}</pre>`;
    fechar();
    return limpar(out);
  }
  const pareceMarkdown = t => /^(#{1,3} |\s*[-*+] |\s*\d+[.)] |> |```|-{3,}\s*$)/m.test(t) || /\*\*[^*]+\*\*|\[[^\]]+\]\(https?:/.test(t);

  // HTML → texto puro, do jeito que vai para a legenda da rede social.
  function paraTexto(html) {
    const raiz = typeof html === 'string' ? new DOMParser().parseFromString(html, 'text/html').body : html;
    const linhas = [];
    const txt = el => {
      let s = '';
      el.childNodes.forEach(n => {
        if (n.nodeType === 3) s += n.nodeValue.replace(/[\r\n]+/g, ' ');
        else if (n.nodeName === 'BR') s += '\n';
        else if (n.nodeType === 1 && n.nodeName !== 'UL' && n.nodeName !== 'OL') s += txt(n);
      });
      return s;
    };
    const lista = (l, nivel) => {
      let i = 0;
      [...l.children].forEach(li => {
        if (li.tagName !== 'LI') return;
        i++;
        const marca = l.classList.contains('todo') ? (li.getAttribute('data-feito') === '1' ? '☑ ' : '☐ ') : l.tagName === 'OL' ? `${i}. ` : '• ';
        linhas.push('   '.repeat(nivel) + marca + txt(li).replace(/\n$/, ''));
        [...li.children].filter(c => c.tagName === 'UL' || c.tagName === 'OL').forEach(s => lista(s, nivel + 1));
      });
    };
    const bloco = el => {
      el.childNodes.forEach(n => {
        if (n.nodeType === 3) { if (n.nodeValue.trim()) linhas.push(n.nodeValue.trim()); return; }
        if (n.nodeType !== 1) return;
        const t = n.tagName;
        if (t === 'UL' || t === 'OL') lista(n, 0);
        else if (t === 'HR') linhas.push('———');
        else if (t === 'PRE') linhas.push(n.textContent);
        else if (t === 'DIV' && temBloco(n)) bloco(n);
        else linhas.push(txt(n).replace(/\n$/, ''));
      });
    };
    bloco(raiz);
    return linhas.join('\n').replace(/\s+$/, '');
  }

  // O HTML de um campo: o formatado, se existir; senão, o texto antigo linha a linha.
  // Texto antigo que veio do Notion (com "# ", "- ", "**") aparece formatado.
  const htmlDe = (fmt, texto) => fmt ? limpar(fmt) : (pareceMarkdown(texto || '') ? deMarkdown(texto) : deTexto(texto));

  /* ================= O editor na tela ================= */
  let barra = null, linkModo = false, faixaSalva = null, aoMudar = null;
  const editorDe = n => { const el = n && (n.nodeType === 1 ? n : n.parentElement); return el ? el.closest('.rt') : null; };
  const BLOCO_SEL = 'p, h1, h2, h3, li, blockquote, pre, div.rt';

  function blocoAtual() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    const n = s.anchorNode, el = n.nodeType === 1 ? n : n.parentElement;
    const b = el && el.closest(BLOCO_SEL);
    return b && editorDe(b) ? b : null;
  }

  function avisar(ed) {
    if (!ed) return;
    if (!ed.firstChild && document.activeElement === ed) { const p = document.createElement('p'); p.appendChild(document.createElement('br')); ed.appendChild(p); colocarCursor(p, false); }
    ed.classList.toggle('vazio', !ed.textContent.trim() && !ed.querySelector('hr, li'));
    if (aoMudar) aoMudar(ed);
  }

  // O navegador às vezes põe <span style> e <font> ao juntar linhas. Tira isso sem mexer no cursor.
  const INLINE_SOLTO = n => n.nodeType === 3 ? !!n.nodeValue : n.nodeType === 1 && !BLOCOS.has(n.tagName);
  function arrumarDom(ed) {
    const sujos = ed.querySelectorAll('span, font, [style], div:not(.rt)');
    const soltos = [...ed.childNodes].some(INLINE_SOLTO);
    const presos = ed.querySelectorAll(':is(p, h1, h2, h3) > :is(ul, ol, blockquote, h1, h2, h3, hr)'); // o Chrome põe a lista dentro do <p>
    if (!sujos.length && !soltos && !presos.length) return;
    const s = getSelection(), a = s.rangeCount ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] : null;
    presos.forEach(b => {
      const pai = b.parentElement;
      if (!pai || !pai.parentElement) return;
      // divide o parágrafo em volta do bloco: antes | bloco | depois
      const depois = pai.cloneNode(false);
      while (b.nextSibling) depois.appendChild(b.nextSibling);
      pai.after(b); b.after(depois);
      [pai, depois].forEach(x => { if (!x.textContent.trim() && !x.querySelector('br, hr, img')) x.remove(); });
    });
    // texto digitado direto no campo (sem parágrafo): vai para dentro de um <p>
    if (soltos) {
      let p = null;
      [...ed.childNodes].forEach(n => {
        if (INLINE_SOLTO(n)) { if (!p) { p = document.createElement('p'); ed.insertBefore(p, n); } p.appendChild(n); }
        else p = null;
      });
    }
    sujos.forEach(el => {
      if (el.tagName === 'DIV') { // Enter em alguns navegadores cria <div> em vez de <p>
        const p = document.createElement('p');
        while (el.firstChild) p.appendChild(el.firstChild);
        el.replaceWith(p);
        return;
      }
      el.removeAttribute('style');
      if (el.tagName === 'SPAN' || el.tagName === 'FONT') {
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
        el.remove();
      }
    });
    if (a && a[0] && a[0].isConnected && a[2] && a[2].isConnected) {
      try { s.setBaseAndExtent(a[0], Math.min(a[1], comprimento(a[0])), a[2], Math.min(a[3], comprimento(a[2]))); } catch (e) { /* cursor fica onde está */ }
    }
  }
  const comprimento = n => n.nodeType === 3 ? n.nodeValue.length : n.childNodes.length;

  function cmd(nome, valor) { document.execCommand(nome, false, valor); }

  function inserirHtml(html) {
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    // um parágrafo só: entra no meio da linha atual, sem quebrar
    if (tmp.children.length === 1 && tmp.firstElementChild.tagName === 'P' && !tmp.querySelector('hr')) html = tmp.firstElementChild.innerHTML;
    cmd('insertHTML', html);
  }

  function aoColar(e) {
    const ed = editorDe(e.target);
    if (!ed) return;
    const dt = e.clipboardData || e.dataTransfer;
    if (!dt) return;
    if (dt.files && dt.files.length && !dt.getData('text/plain')) { e.preventDefault(); return; } // arquivos vão no bloco de Mídia
    const html = dt.getData('text/html'), texto = dt.getData('text/plain');
    e.preventDefault();
    if (e.type === 'drop' && document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    }
    if (ed.dataset.simples === '1') { // campo de uma linha só de texto
      cmd('insertText', texto || paraTexto(limpar(html)));
      return;
    }
    let limpo = '';
    if (html && /<[a-z]/i.test(html)) limpo = limpar(html);
    if (!limpo || !limpo.replace(/<[^>]+>/g, '').trim()) limpo = texto ? (pareceMarkdown(texto) ? deMarkdown(texto) : deTexto(texto)) : '';
    if (!limpo) return;
    // tira linhas em branco do começo e do fim do que foi colado
    limpo = limpo.replace(/^(<p><br><\/p>)+|(<p><br><\/p>)+$/g, '');
    inserirHtml(limpo);
    arrumarDom(ed); avisar(ed);
  }

  function aoCopiar(e) {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) return;
    const ed = editorDe(s.anchorNode);
    if (!ed || editorDe(s.focusNode) !== ed) return;
    const caixa = document.createElement('div');
    caixa.appendChild(s.getRangeAt(0).cloneContents());
    // se a seleção começa no meio de uma lista, leva a lista junto para o Notion entender
    const li = (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('li');
    if (li && !caixa.querySelector('li')) { const l = li.parentElement.cloneNode(false); const item = li.cloneNode(false); while (caixa.firstChild) item.appendChild(caixa.firstChild); l.appendChild(item); caixa.appendChild(l); }
    const html = limpar(caixa.innerHTML);
    e.clipboardData.setData('text/html', html);
    e.clipboardData.setData('text/plain', paraMarkdown(html));
    e.preventDefault();
    if (e.type === 'cut') { cmd('delete'); avisar(ed); }
  }

  // HTML limpo → Markdown, que é o que o Notion entende melhor quando só chega texto.
  function paraMarkdown(html) {
    const raiz = new DOMParser().parseFromString(html, 'text/html').body;
    const inl = el => [...el.childNodes].map(n => {
      if (n.nodeType === 3) return n.nodeValue;
      if (n.nodeType !== 1) return '';
      const d = inl(n);
      switch (n.tagName) {
        case 'BR': return '\n';
        case 'STRONG': case 'B': return d.trim() ? `**${d}**` : d;
        case 'EM': case 'I': return d.trim() ? `*${d}*` : d;
        case 'S': return d.trim() ? `~~${d}~~` : d;
        case 'CODE': return `\`${d}\``;
        case 'A': return `[${d}](${n.getAttribute('href')})`;
        case 'UL': case 'OL': return '';
        default: return d;
      }
    }).join('');
    const linhas = [];
    const lista = (l, nivel) => {
      let i = 0;
      [...l.children].forEach(li => {
        i++;
        const marca = l.classList.contains('todo') ? `- [${li.getAttribute('data-feito') === '1' ? 'x' : ' '}] ` : l.tagName === 'OL' ? `${i}. ` : '- ';
        linhas.push('    '.repeat(nivel) + marca + inl(li).trim());
        [...li.children].filter(c => c.tagName === 'UL' || c.tagName === 'OL').forEach(s => lista(s, nivel + 1));
      });
    };
    [...raiz.childNodes].forEach(n => {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) linhas.push(n.nodeValue); return; }
      const t = n.tagName;
      if (t === 'H1') linhas.push(`# ${inl(n)}`);
      else if (t === 'H2') linhas.push(`## ${inl(n)}`);
      else if (t === 'H3') linhas.push(`### ${inl(n)}`);
      else if (t === 'UL' || t === 'OL') lista(n, 0);
      else if (t === 'BLOCKQUOTE') linhas.push(inl(n).split('\n').map(l => `> ${l}`).join('\n'));
      else if (t === 'HR') linhas.push('---');
      else if (t === 'PRE') linhas.push('```\n' + n.textContent + '\n```');
      else linhas.push(inl(n));
    });
    return linhas.join('\n').replace(/\s+$/, '');
  }

  /* ---------- Comandos de bloco ---------- */
  function virarBloco(tipo) {
    const b = blocoAtual(), ed = editorDe(b || getSelection().anchorNode);
    if (!ed) return;
    const atual = b && b.tagName.toLowerCase();
    const lst = b && b.closest('ul, ol');
    if (tipo === 'ul' || tipo === 'ol' || tipo === 'todo') {
      const ehTodo = lst && lst.classList.contains('todo');
      if (tipo === 'todo') {
        if (lst && ehTodo) cmd('insertUnorderedList'); // tira a lista
        else if (lst && lst.tagName === 'UL') lst.classList.add('todo');
        else { if (lst) cmd('insertOrderedList'); cmd('insertUnorderedList'); const n = blocoAtual(); const l = n && n.closest('ul'); if (l) l.classList.add('todo'); }
      } else if (tipo === 'ul') {
        if (lst && lst.tagName === 'UL' && ehTodo) lst.classList.remove('todo');
        else cmd('insertUnorderedList');
      } else cmd('insertOrderedList');
    } else if (tipo === 'blockquote') {
      const q = b && b.closest('blockquote');
      if (q) {
        const p = document.createElement('p');
        while (q.firstChild) p.appendChild(q.firstChild);
        if (!p.firstChild) p.appendChild(document.createElement('br'));
        q.replaceWith(p); colocarCursor(p, true);
      } else cmd('formatBlock', '<blockquote>');
    } else {
      if (lst) { lst.tagName === 'OL' ? cmd('insertOrderedList') : cmd('insertUnorderedList'); }
      cmd('formatBlock', atual === tipo ? '<p>' : `<${tipo}>`);
    }
    arrumarDom(ed); avisar(ed); atualizarBarra();
  }

  function colocarCursor(el, fim) {
    const r = document.createRange();
    r.selectNodeContents(el); r.collapse(!fim);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }

  function linhaDivisoria(b) {
    const ed = editorDe(b);
    const hr = document.createElement('hr'), p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    if (b === ed) { ed.appendChild(hr); ed.appendChild(p); }
    else { b.replaceWith(hr); hr.after(p); }
    colocarCursor(p, false); avisar(ed);
  }

  function codigoInline() {
    const s = getSelection();
    if (!s.rangeCount) return;
    const no = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
    const dentro = no.closest('code');
    if (dentro && editorDe(dentro)) {
      const r = document.createRange(); r.selectNode(dentro); s.removeAllRanges(); s.addRange(r);
      cmd('insertHTML', esc(dentro.textContent));
    } else if (!s.isCollapsed) cmd('insertHTML', `<code>${esc(s.toString())}</code>`);
    avisar(editorDe(s.anchorNode));
  }

  /* ---------- Atalhos enquanto digita ---------- */
  function textoAntes(b) {
    const s = getSelection();
    if (!s.rangeCount || !s.isCollapsed) return null;
    const r = document.createRange();
    r.setStart(b, 0);
    try { r.setEnd(s.anchorNode, s.anchorOffset); } catch (e) { return null; }
    return r.toString();
  }
  function apagarAntes(b) {
    const s = getSelection(), r = document.createRange();
    r.setStart(b, 0); r.setEnd(s.anchorNode, s.anchorOffset);
    s.removeAllRanges(); s.addRange(r); cmd('delete');
  }

  function aoTeclar(e) {
    const ed = editorDe(e.target);
    if (!ed) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && !e.altKey) {
      if (ed.dataset.simples === '1' && ['b', 'i', 'u'].includes(k)) { e.preventDefault(); return; }
      if (k === 'k') { e.preventDefault(); e.stopPropagation(); abrirLink(); return; }
      if (k === 'e') { e.preventDefault(); codigoInline(); return; }
      if (k === 's' && e.shiftKey) { e.preventDefault(); cmd('strikeThrough'); avisar(ed); return; }
      if (e.shiftKey && (k === '7' || k === '&')) { e.preventDefault(); virarBloco('ol'); return; }
      if (e.shiftKey && (k === '8' || k === '*')) { e.preventDefault(); virarBloco('ul'); return; }
      if (e.shiftKey && (k === '9' || k === '(')) { e.preventDefault(); virarBloco('todo'); return; }
      return;
    }
    if (ed.dataset.simples === '1') return;
    const b = blocoAtual();
    if (!b) return;
    if (e.key === ' ' && !e.shiftKey) {
      const antes = textoAntes(b);
      if (antes == null || antes.length > 4) return;
      const naLista = !!b.closest('li');
      const mapa = { '#': 'h1', '##': 'h2', '###': 'h3', '-': 'ul', '*': 'ul', '•': 'ul', '1.': 'ol', '[]': 'todo', '[ ]': 'todo', '>': 'blockquote' };
      const tipo = mapa[antes.replace(/ /g, ' ')];
      if (!tipo || (naLista && tipo !== 'todo') || (/^H/.test(b.tagName) && tipo !== 'h1' && tipo !== 'h2' && tipo !== 'h3')) return;
      e.preventDefault();
      apagarAntes(b);
      virarBloco(tipo);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      if (b.tagName === 'P' && b.textContent === '---' || (b === ed && textoAntes(b) === '---')) { e.preventDefault(); linhaDivisoria(b); return; }
      // Enter num título: a linha nova é parágrafo comum
      if (/^H[1-3]$/.test(b.tagName)) {
        const s = getSelection(), r = document.createRange();
        r.selectNodeContents(b); r.setStart(s.anchorNode, s.anchorOffset);
        if (!r.toString().length) {
          e.preventDefault();
          const p = document.createElement('p'); p.appendChild(document.createElement('br'));
          b.after(p); colocarCursor(p, false); avisar(ed); return;
        }
      }
      // tarefa nova começa desmarcada; citação vazia sai da citação
      if (b.tagName === 'LI' && b.closest('ul.todo')) setTimeout(() => { const n = blocoAtual(); if (n && n.tagName === 'LI' && n !== b) n.removeAttribute('data-feito'); });
      if (b.tagName === 'BLOCKQUOTE' && !b.textContent.trim()) { e.preventDefault(); virarBloco('blockquote'); return; }
    }
    if (e.key === 'Backspace') {
      const antes = textoAntes(b);
      if (antes === '' && getSelection().isCollapsed) {
        if (/^H[1-3]$/.test(b.tagName) || b.tagName === 'BLOCKQUOTE') { e.preventDefault(); virarBloco(b.tagName === 'BLOCKQUOTE' ? 'blockquote' : b.tagName.toLowerCase()); return; }
      }
    }
  }

  // Clique na caixinha da tarefa marca e desmarca. ⌘ + clique num link abre o link.
  function aoClicar(e) {
    const ed = editorDe(e.target);
    if (!ed) return;
    const a = e.target.closest('a[href]');
    if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); return; }
    const li = e.target.closest('ul.todo > li');
    if (li && e.target === li) {
      const x = e.clientX - li.getBoundingClientRect().left;
      if (x < 26) {
        e.preventDefault();
        li.toggleAttribute('data-feito');
        if (li.hasAttribute('data-feito')) li.setAttribute('data-feito', '1');
        avisar(ed);
      }
    }
  }

  /* ---------- Barra de formatação (aparece ao selecionar) ---------- */
  const BOTOES = [
    ['bold', '<b>B</b>', 'Negrito (⌘B)'], ['italic', '<i>I</i>', 'Itálico (⌘I)'], ['underline', '<u>U</u>', 'Sublinhado (⌘U)'],
    ['strikeThrough', '<s>S</s>', 'Riscado (⌘⇧S)'], ['code', '<span class="rt-mono">&lt;/&gt;</span>', 'Código (⌘E)'], ['link', 'link', 'Link (⌘K)'],
    '|', ['h1', 'T1', 'Título grande (# espaço)'], ['h2', 'T2', 'Título médio (## espaço)'], ['h3', 'T3', 'Título pequeno (### espaço)'],
    '|', ['ul', 'list', 'Lista (- espaço)'], ['ol', '<span class="rt-num">1.</span>', 'Lista numerada (1. espaço)'], ['todo', 'listcheck', 'Tarefas ([] espaço)'], ['blockquote', '<span class="rt-aspas">“</span>', 'Citação (> espaço)'],
  ];
  function criarBarra() {
    barra = document.createElement('div');
    barra.className = 'rt-barra hidden';
    barra.setAttribute('role', 'toolbar');
    barra.setAttribute('aria-label', 'Formatação');
    barra.innerHTML = `<div class="rt-botoes">${BOTOES.map(b => b === '|' ? '<i class="rt-sep"></i>' : `<button type="button" data-rt-cmd="${b[0]}" title="${b[2]}" aria-label="${b[2]}">${/^[a-z]+$/.test(b[1]) ? icon(b[1], 15) : b[1]}</button>`).join('')}</div>
      <form class="rt-link hidden"><input type="url" placeholder="Cole o link e aperte Enter" aria-label="Endereço do link"><button type="button" data-rt-cmd="unlink" title="Tirar o link" aria-label="Tirar o link">${icon('unlink', 15)}</button></form>`;
    document.body.appendChild(barra);
    barra.addEventListener('mousedown', e => { if (!e.target.closest('input')) e.preventDefault(); });
    barra.addEventListener('click', e => {
      const b = e.target.closest('[data-rt-cmd]');
      if (!b) return;
      const c = b.dataset.rtCmd, ed = editorDe(getSelection().anchorNode);
      if (c === 'unlink') { restaurarFaixa(); cmd('unlink'); fecharLink(); avisar(editorDe(getSelection().anchorNode)); return; }
      if (!ed) return;
      if (['bold', 'italic', 'underline', 'strikeThrough'].includes(c)) { cmd(c); avisar(ed); }
      else if (c === 'code') codigoInline();
      else if (c === 'link') abrirLink();
      else virarBloco(c);
      atualizarBarra();
    });
    barra.querySelector('.rt-link').addEventListener('submit', e => {
      e.preventDefault();
      let url = e.target.querySelector('input').value.trim();
      restaurarFaixa();
      const ed = editorDe(getSelection().anchorNode);
      if (url) {
        if (!/^[a-z]+:/i.test(url)) url = (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url) ? 'mailto:' : 'https://') + url;
        if (LINK_OK.test(url)) {
          cmd('createLink', url);
          getSelection().anchorNode && editorDe(getSelection().anchorNode) && editorDe(getSelection().anchorNode).querySelectorAll('a[href]').forEach(a => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
        }
      }
      fecharLink(); avisar(ed);
    });
    barra.querySelector('.rt-link input').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); restaurarFaixa(); fecharLink(); } });
  }
  function restaurarFaixa() { if (faixaSalva) { const s = getSelection(); s.removeAllRanges(); s.addRange(faixaSalva); } }
  function abrirLink() {
    const s = getSelection();
    if (!s.rangeCount) return;
    const no = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
    const a = no.closest('a[href]');
    if (s.isCollapsed && a) { const r = document.createRange(); r.selectNodeContents(a); s.removeAllRanges(); s.addRange(r); }
    if (s.isCollapsed) return;
    faixaSalva = s.getRangeAt(0).cloneRange();
    linkModo = true;
    posicionar(true);
    barra.querySelector('.rt-botoes').classList.add('hidden');
    const f = barra.querySelector('.rt-link');
    f.classList.remove('hidden');
    f.querySelector('[data-rt-cmd="unlink"]').classList.toggle('hidden', !a);
    const inp = f.querySelector('input'); inp.value = a ? a.getAttribute('href') : '';
    setTimeout(() => inp.focus());
  }
  function fecharLink() {
    linkModo = false; faixaSalva = null;
    barra.querySelector('.rt-botoes').classList.remove('hidden');
    barra.querySelector('.rt-link').classList.add('hidden');
    atualizarBarra();
  }

  function posicionar(forcar) {
    const s = getSelection();
    if (!s.rangeCount) return;
    const r = (forcar && faixaSalva ? faixaSalva : s.getRangeAt(0)).getBoundingClientRect();
    if (!r.width && !r.height) return;
    barra.classList.remove('hidden');
    const bw = barra.offsetWidth, bh = barra.offsetHeight, toque = matchMedia('(pointer: coarse)').matches;
    let x = r.left + r.width / 2 - bw / 2;
    x = Math.max(8, Math.min(x, innerWidth - bw - 8));
    let y = toque ? r.bottom + 10 : r.top - bh - 10;
    if (!toque && y < 8) y = r.bottom + 10;
    if (toque && y + bh > innerHeight - 8) y = r.top - bh - 10;
    barra.style.left = `${Math.round(x)}px`; barra.style.top = `${Math.round(y)}px`;
  }

  function atualizarBarra() {
    if (!barra || linkModo) return;
    const s = getSelection();
    const ed = s.rangeCount && editorDe(s.anchorNode);
    if (!ed || s.isCollapsed || editorDe(s.focusNode) !== ed || ed.dataset.simples === '1') { barra.classList.add('hidden'); return; }
    const b = blocoAtual(), lst = b && b.closest('ul, ol'), no = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
    const ativo = {
      bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline'),
      strikeThrough: document.queryCommandState('strikeThrough'), code: !!no.closest('code'), link: !!no.closest('a'),
      h1: !!(b && b.tagName === 'H1'), h2: !!(b && b.tagName === 'H2'), h3: !!(b && b.tagName === 'H3'),
      ul: !!(lst && lst.tagName === 'UL' && !lst.classList.contains('todo')), ol: !!(lst && lst.tagName === 'OL'),
      todo: !!(lst && lst.classList.contains('todo')), blockquote: !!(b && b.closest('blockquote')),
    };
    barra.querySelectorAll('[data-rt-cmd]').forEach(bt => { const on = !!ativo[bt.dataset.rtCmd]; bt.classList.toggle('on', on); bt.setAttribute('aria-pressed', on); });
    posicionar();
  }

  /* ---------- Ligar tudo ---------- */
  function iniciar(opcoes) {
    aoMudar = opcoes.aoMudar;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false); } catch (e) { /* navegador antigo */ }
    criarBarra();
    document.addEventListener('paste', aoColar, true);
    document.addEventListener('drop', e => { if (editorDe(e.target)) aoColar(e); }, true);
    document.addEventListener('copy', aoCopiar);
    document.addEventListener('cut', aoCopiar);
    document.addEventListener('keydown', aoTeclar, true);
    document.addEventListener('click', aoClicar, true);
    document.addEventListener('input', e => { const ed = editorDe(e.target); if (ed) { arrumarDom(ed); avisar(ed); } }, true);
    document.addEventListener('selectionchange', () => requestAnimationFrame(atualizarBarra));
    addEventListener('scroll', () => { if (barra && !barra.classList.contains('hidden')) linkModo ? posicionar(true) : atualizarBarra(); }, true);
    addEventListener('resize', () => atualizarBarra());
    document.addEventListener('mousedown', e => { if (linkModo && !barra.contains(e.target)) fecharLink(); });
  }

  // HTML do editor, pronto para usar em template
  function campo({ nome, html, placeholder, classe = '', simples = false, rotulo = '' }) {
    const vazio = !html || !html.replace(/<(?!hr|li)[^>]+>/g, '').trim();
    return `<div class="rt ${classe}${vazio ? ' vazio' : ''}" contenteditable="true" role="textbox" aria-multiline="${!simples}" spellcheck="true" data-rt="${nome}"${simples ? ' data-simples="1"' : ''} data-ph="${esc(placeholder || '')}"${rotulo ? ` aria-label="${esc(rotulo)}"` : ''}>${vazio ? '<p><br></p>' : html}</div>`;
  }

  // Lê um editor: { html, texto }
  function ler(ed) {
    const html = limpar(ed.innerHTML);
    return { html, texto: paraTexto(html) };
  }

  return { iniciar, campo, ler, limpar, deTexto, deMarkdown, paraTexto, paraMarkdown, htmlDe, inserirHtml };
})();
