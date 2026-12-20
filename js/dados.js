/* Gestão de Postagens: listas fixas, datas e armazenamento.
   Os dados ficam neste navegador (localStorage); as mídias ficam no IndexedDB (js/midias.js). */

// Formatos de post. "modelo" entra no Conteúdo quando ele está vazio.
const TIPOS = [
  { id: 'reels', nome: 'Reels', icone: 'reels', dica: 'Roteiro do Reels: gancho, desenvolvimento e chamada para ação.',
    modelo: 'GANCHO (0-3s):\n\nDESENVOLVIMENTO:\n\nCHAMADA PARA AÇÃO:\n\nÁUDIO / TRILHA:\n\nTEXTO NA TELA:\n' },
  { id: 'carrossel', nome: 'Carrossel', icone: 'carrossel', dica: 'O texto de cada lâmina do carrossel.',
    modelo: 'LÂMINA 1 (capa):\n\nLÂMINA 2:\n\nLÂMINA 3:\n\nLÂMINA 4:\n\nLÂMINA FINAL (chamada para ação):\n' },
  { id: 'imagem', nome: 'Post de imagem', icone: 'image', dica: 'O que a arte mostra e o texto que vai nela.',
    modelo: 'IDEIA DA ARTE:\n\nTEXTO NA ARTE:\n\nREFERÊNCIAS:\n' },
  { id: 'stories', nome: 'Stories', icone: 'stories', dica: 'A sequência de telas dos stories.',
    modelo: 'TELA 1:\n\nTELA 2:\n\nTELA 3:\n\nINTERAÇÃO (enquete, caixinha, link):\n' },
  { id: 'video', nome: 'Vídeo', icone: 'video', dica: 'Roteiro do vídeo, com abertura, blocos e encerramento.',
    modelo: 'ABERTURA:\n\nBLOCO 1:\n\nBLOCO 2:\n\nBLOCO 3:\n\nENCERRAMENTO E CHAMADA:\n' },
  { id: 'short', nome: 'Short', icone: 'short', dica: 'Roteiro curto e vertical, com gancho forte.',
    modelo: 'GANCHO (0-3s):\n\nDESENVOLVIMENTO:\n\nFECHAMENTO:\n' },
  { id: 'artigo', nome: 'Artigo', icone: 'text', dica: 'Título, introdução, tópicos e conclusão do artigo.',
    modelo: 'TÍTULO:\n\nINTRODUÇÃO:\n\nTÓPICO 1:\n\nTÓPICO 2:\n\nTÓPICO 3:\n\nCONCLUSÃO:\n' },
  { id: 'texto', nome: 'Texto / Thread', icone: 'texto', dica: 'O texto do post ou cada parte da thread.',
    modelo: '1/\n\n2/\n\n3/\n' },
  { id: 'live', nome: 'Live', icone: 'live', dica: 'Pauta da live: tema, convidados e roteiro.',
    modelo: 'TEMA:\n\nCONVIDADOS:\n\nPAUTA:\n\nCHAMADA PARA AÇÃO:\n' },
];

// Redes sociais. "limite" é o máximo de caracteres da legenda em cada uma.
const REDES = [
  { id: 'instagram', nome: 'Instagram', icone: 'instagram', cor: '#F2569B', limite: 2200 },
  { id: 'facebook', nome: 'Facebook', icone: 'facebook', cor: '#6F86FF', limite: 63206 },
  { id: 'tiktok', nome: 'TikTok', icone: 'tiktok', cor: '#3FE0D0', limite: 4000 },
  { id: 'youtube', nome: 'YouTube', icone: 'youtube', cor: '#FF5A4E', limite: 5000 },
  { id: 'linkedin', nome: 'LinkedIn', icone: 'linkedin', cor: '#3AA6F0', limite: 3000 },
  { id: 'gmn', nome: 'Google Meu Negócio', curto: 'Google', icone: 'loja', cor: '#F2C14E', limite: 1500 },
  { id: 'x', nome: 'X (Twitter)', curto: 'X', icone: 'xrede', cor: '#DCE3EE', limite: 280 },
  { id: 'threads', nome: 'Threads', icone: 'threads', cor: '#B79BFF', limite: 500 },
  { id: 'pinterest', nome: 'Pinterest', icone: 'pinterest', cor: '#FF8A5B', limite: 500 },
];

const OBJETIVOS = [
  { id: 'alcance', nome: 'Alcance', desc: 'Ser visto por gente nova' },
  { id: 'engajamento', nome: 'Engajamento', desc: 'Curtidas, comentários, salvamentos e compartilhamentos' },
  { id: 'autoridade', nome: 'Autoridade', desc: 'Ensinar e mostrar que entende do assunto' },
  { id: 'relacionamento', nome: 'Relacionamento', desc: 'Aproximar e criar confiança com quem já segue' },
  { id: 'leads', nome: 'Captar contatos', desc: 'Levar para o WhatsApp, formulário ou direct' },
  { id: 'venda', nome: 'Venda', desc: 'Oferecer o produto ou serviço' },
  { id: 'trafego', nome: 'Levar ao site', desc: 'Cliques no link' },
  { id: 'institucional', nome: 'Institucional', desc: 'Datas, avisos e bastidores da marca' },
];

// Situação do post, na ordem em que ele anda.
const STATUS = [
  { id: 'ideia', nome: 'Ideia' },
  { id: 'producao', nome: 'Em produção' },
  { id: 'aprovacao', nome: 'Em aprovação' },
  { id: 'aprovado', nome: 'Aprovado' },
  { id: 'agendado', nome: 'Agendado' },
  { id: 'publicado', nome: 'Publicado' },
];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const tipoDe = id => TIPOS.find(t => t.id === id) || TIPOS[0];
const redeDe = id => REDES.find(r => r.id === id);
const objetivoDe = id => OBJETIVOS.find(o => o.id === id);
const statusDe = id => STATUS.find(s => s.id === id) || STATUS[0];

// As três primeiras etapas andam sozinhas, pelo que o post já tem:
// nada escrito = Ideia; algo escrito, mas falta legenda ou mídia = Em produção; legenda e mídia = Em aprovação.
// Se o cliente pediu alteração, fica em produção até a equipe reenviar.
// Link do Drive conta como mídia. Se a pessoa escolheu a etapa à mão (etapaManual), ela não muda sozinha.
const ETAPAS_AUTO = ['ideia', 'producao', 'aprovacao'];
function etapaAutomatica(p) {
  const tem = v => !!String(v || '').trim();
  const temLegenda = tem(p.legenda), temMidia = (p.midias || []).length > 0 || (p.links || []).length > 0;
  if (!tem(p.conteudo) && !temLegenda && !temMidia) return 'ideia';
  if (!temLegenda || !temMidia) return 'producao';
  return p.aprovacao && p.aprovacao.estado === 'alterar' ? 'producao' : 'aprovacao';
}
// Devolve true se a etapa mudou.
function ajustarEtapa(p) {
  if (p.etapaManual || !ETAPAS_AUTO.includes(p.status)) return false;
  const nova = etapaAutomatica(p);
  if (nova === p.status) return false;
  p.status = nova;
  return true;
}

/* ---------------- Datas (sempre no fuso local, como texto AAAA-MM-DD) ---------------- */
const pad = n => String(n).padStart(2, '0');
const isoDe = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dataDe = iso => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d || 1); };
const hojeIso = () => isoDe(new Date());
const somarDias = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
const mesIso = iso => iso.slice(0, 7);
const somarMeses = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const nomeMes = mes => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]} de ${a}`; };
const maiuscula = s => s.charAt(0).toUpperCase() + s.slice(1);
function dataLonga(iso, comAno) {
  const d = dataDe(iso);
  return `${maiuscula(DIAS_SEMANA[d.getDay()])}, ${d.getDate()} de ${MESES[d.getMonth()]}${comAno ? ` de ${d.getFullYear()}` : ''}`;
}
function dataCurta(iso) { const d = dataDe(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; }

/* ---------------- Armazenamento ---------------- */
const CHAVE = 'gestao-postagens.v1';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function novoBanco() {
  return {
    versao: 1,
    settings: { tema: 'interestelar', autor: '', redes: ['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'gmn'] },
    posts: [],
  };
}

// Completa o que faltar num banco vindo do navegador ou do servidor.
function normalizarBanco(db) {
  const base = novoBanco();
  db = db && typeof db === 'object' ? db : base;
  db.settings = Object.assign(base.settings, db.settings || {});
  db.posts = Array.isArray(db.posts) ? db.posts.map(normalizarPost) : [];
  return db;
}

function carregarBanco() {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (bruto) return normalizarBanco(JSON.parse(bruto));
  } catch (e) { console.warn('Banco ilegível, começando de novo', e); }
  const db = novoBanco();
  db.posts = exemplos();
  return db;
}

function normalizarPost(p) {
  const q = Object.assign({
    id: uid(), titulo: 'Post sem título', data: hojeIso(), hora: '', tipo: 'imagem', redes: [], publicadoEm: {},
    objetivo: '', objetivoNota: '', status: 'ideia', cliente: '', clienteId: '', conteudo: '', legenda: '',
    midias: [], links: [], comentarios: [], aprovacao: null, etapaManual: false, criado: new Date().toISOString(), atualizado: new Date().toISOString(),
  }, p);
  // já saiu em alguma rede: é Publicado, e as redes que faltam ficam pendentes
  if (q.status === 'agendado' && q.redes.some(r => q.publicadoEm[r])) q.status = 'publicado';
  ajustarEtapa(q);
  return q;
}

// Posts de exemplo no mês atual, para o calendário não abrir vazio. Saem em Ajustes.
function exemplos() {
  const mes = mesIso(hojeIso());
  const dia = n => `${mes}-${pad(n)}`;
  const hoje = dataDe(hojeIso()).getDate();
  const passado = n => n < hoje;
  const linhas = [
    [2, '09:00', 'Bastidores da semana', 'stories', ['instagram'], 'relacionamento'],
    [3, '12:00', '5 erros que travam suas vendas', 'carrossel', ['instagram', 'linkedin'], 'autoridade'],
    [5, '18:30', 'Antes e depois do cliente', 'reels', ['instagram', 'tiktok', 'facebook'], 'alcance'],
    [8, '10:00', 'Promoção de fim de ano', 'imagem', ['instagram', 'facebook', 'gmn'], 'venda'],
    [10, '19:00', 'Como funciona o nosso atendimento', 'video', ['youtube', 'facebook'], 'autoridade'],
    [12, '11:00', 'Pergunta da semana', 'stories', ['instagram'], 'engajamento'],
    [15, '09:30', 'Dica rápida: responda em até 5 minutos', 'reels', ['instagram', 'tiktok'], 'alcance'],
    [15, '12:00', 'Depoimento de cliente', 'carrossel', ['instagram', 'facebook'], 'relacionamento'],
    [15, '18:00', 'Chamada para o diagnóstico gratuito', 'short', ['youtube', 'tiktok'], 'leads'],
    [17, '08:30', 'O que aprendemos em 2026', 'artigo', ['linkedin'], 'autoridade'],
    [19, '17:00', 'Horário de fim de ano', 'imagem', ['instagram', 'gmn'], 'institucional'],
    [22, '19:30', 'Live: planejamento de 2027', 'live', ['instagram', 'youtube'], 'relacionamento'],
    [24, '10:00', 'Feliz Natal', 'imagem', ['instagram', 'facebook', 'linkedin'], 'institucional'],
    [29, '12:00', 'Retrospectiva do ano', 'reels', ['instagram', 'tiktok', 'facebook'], 'engajamento'],
  ];
  const ultimo = new Date(dataDe(dia(1)).getFullYear(), dataDe(dia(1)).getMonth() + 1, 0).getDate();
  return linhas.filter(l => l[0] <= ultimo).map(([d, hora, titulo, t, redes, obj], i) => {
    const pub = passado(d) && i % 4 !== 3;
    const st = pub ? 'publicado' : d === hoje ? 'agendado' : d - hoje <= 4 ? (i % 2 ? 'aprovacao' : 'agendado') : i % 3 ? 'producao' : 'ideia';
    const publicadoEm = {};
    if (pub) redes.forEach(r => { publicadoEm[r] = `${dia(d)}T${hora}`; });
    return normalizarPost({
      id: 'ex' + i, exemplo: true, titulo, data: dia(d), hora, tipo: t, redes, objetivo: obj, status: st, publicadoEm,
      conteudo: tipoDe(t).modelo,
      legenda: i % 3 === 0 ? '' : `${titulo}.\n\nEscreva aqui a legenda do post, com a chamada para ação no final.\n\n#marketing #redessociais`,
      comentarios: i === 7 ? [{ id: 'exc', autor: 'Equipe', texto: 'Falta a autorização do cliente para usar o depoimento.', em: new Date().toISOString() }] : [],
    });
  });
}

const Banco = { CHAVE, carregar: carregarBanco, normalizar: normalizarBanco, vazio: () => normalizarBanco(novoBanco()), normalizarPost, uid };
