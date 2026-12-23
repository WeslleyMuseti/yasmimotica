import { resolveOSUnit, resolveOSFinancials, normalizeInstallmentDateIso } from './reparcelamentoUtils.js';

export const parseCurrency = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = String(val).replace(/R\$\s?/g, '').trim();
  if (!str) return 0;
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes('.')) {
    const parts = str.split('.');
    if (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1) {
      str = parts.join('');
    } else if (parts.length > 2) {
      str = str.replace(/\./g, '');
    }
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
};

export const formatCurrency = (val) => {
  const n = typeof val === 'number' ? val : parseCurrency(val);
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatLocalDateIso = (dt) => {
  if (!(dt instanceof Date) || isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

const HAS_EXPLICIT_TZ_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * 🛡️ Extrai a data representativa de um item em formato ISO estrito 'YYYY-MM-DD'
 * Prioriza datas locais brasileiras (DD/MM/AAAA) e converte timestamps UTC (...Z) para o dia LOCAL.
 */
export const extractItemDateIso = (item) => {
  if (!item) return '';
  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) && HAS_EXPLICIT_TZ_RE.test(trimmed)) {
      const dt = new Date(trimmed);
      if (!isNaN(dt.getTime())) return formatLocalDateIso(dt);
    }
    const s = trimmed.split(/[T\s]/)[0];
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
      const [d, m, y] = s.split('/');
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(s)) {
      const [d, m, y] = s.split('-');
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return normalizeInstallmentDateIso(item);
  }
  if (item instanceof Date) {
    return formatLocalDateIso(item);
  }
  if (typeof item === 'number') {
    if (item > 1000000000000) {
      const dt = new Date(item);
      if (!isNaN(dt.getTime())) {
        return formatLocalDateIso(dt);
      }
    }
    return normalizeInstallmentDateIso(item);
  }

  // 1. Campos explícitos de data local em formato pt-BR DD/MM/AAAA (prioridade máxima sobre ISO UTC)
  const explicitBr = item.data || item.DATA || item['DATA  DA VENDA'] || item['DATA DA VENDA'] || item['DATA_VENDA'] || item['Data da Venda'] || item.dataVenda || item.dataAbertura || item.dataFechamento;
  if (explicitBr) {
    const res = extractItemDateIso(explicitBr);
    if (res) return res;
  }

  // 2. Demais candidatos
  const candidates = [
    item.dataHoraAbertura,
    item.dataHoraFechamento,
    item.dataHora,
    item.DATA_HORA,
    item.timestamp,
    item.createdAt,
    item.created_at
  ];

  for (const c of candidates) {
    if (c !== null && c !== undefined && c !== '') {
      const res = extractItemDateIso(c);
      if (res) return res;
    }
  }

  return '';
};

/**
 * 🛡️ Parser universal e tolerante a datas em múltiplos formatos (ISO com fuso/UTC, pt-BR DD/MM/YYYY, Timestamp, etc.)
 * Converte timestamps ISO com fuso (`...Z` / `±HH:MM`) corretamente para o horário LOCAL sem deslocamento de +3h.
 */
export const parseItemDate = (item) => {
  if (!item) return null;
  if (item instanceof Date) return isNaN(item.getTime()) ? null : item;

  if (typeof item === 'number') {
    const d = new Date(item);
    return isNaN(d.getTime()) ? null : d;
  }

  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) && HAS_EXPLICIT_TZ_RE.test(trimmed)) {
      const parsedTz = new Date(trimmed);
      if (!isNaN(parsedTz.getTime())) return parsedTz;
    }
  }

  const iso = extractItemDateIso(item);

  // Se o item for um objeto com timestamp numérico ou ISO com timezone explícito, converte UTC -> Local primeiro
  if (item && typeof item === 'object') {
    const explicitLocalHora = String(item.hora || item.HORA || '').trim();
    const tzSource = [item.dataHora, item.DATA_HORA, item.dataHoraAbertura, item.dataHoraFechamento, item.timestamp, item.createdAt, item.created_at]
      .find(v => (typeof v === 'number' && v > 1000000000000) || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v.trim()) && HAS_EXPLICIT_TZ_RE.test(v.trim())));

    if (tzSource !== undefined) {
      const parsedTz = new Date(typeof tzSource === 'string' ? tzSource.trim() : tzSource);
      if (!isNaN(parsedTz.getTime())) {
        const tzLocalIso = formatLocalDateIso(parsedTz);
        if (!iso || iso === tzLocalIso) {
          if (explicitLocalHora && explicitLocalHora.includes(':')) {
            const hm = explicitLocalHora.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
            if (hm) {
              const adjusted = new Date(parsedTz.getTime());
              adjusted.setHours(parseInt(hm[1], 10), parseInt(hm[2], 10), parseInt(hm[3] || 0, 10), 0);
              return adjusted;
            }
          }
          return parsedTz;
        }
        // Data explícita (retroativa/editada) difere do timestamp: aplica o horário local sobre o dia explícito
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
          const [y, m, d] = iso.split('-').map(Number);
          const dateObj = new Date(y, m - 1, d, parsedTz.getHours(), parsedTz.getMinutes(), parsedTz.getSeconds());
          if (explicitLocalHora && explicitLocalHora.includes(':')) {
            const hm = explicitLocalHora.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
            if (hm) dateObj.setHours(parseInt(hm[1], 10), parseInt(hm[2], 10), parseInt(hm[3] || 0, 10), 0);
          }
          return dateObj;
        }
      }
    }
  }

  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d, 12, 0, 0);

    const rawTimeCandidate = (item && typeof item === 'object')
      ? (item.hora || item.HORA || item.dataHora || item.DATA_HORA || '')
      : (typeof item === 'string' ? item : '');

    if (typeof rawTimeCandidate === 'string' && rawTimeCandidate.includes(':')) {
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawTimeCandidate.trim()) && HAS_EXPLICIT_TZ_RE.test(rawTimeCandidate.trim())) {
        const tzDt = new Date(rawTimeCandidate.trim());
        if (!isNaN(tzDt.getTime())) {
          dateObj.setHours(tzDt.getHours(), tzDt.getMinutes(), tzDt.getSeconds(), 0);
          return dateObj;
        }
      }
      const match = rawTimeCandidate.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (match) {
        dateObj.setHours(parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3] || 0, 10));
      }
    }
    return dateObj;
  }

  const raw = (item && typeof item === 'object')
    ? (item.dataHora || item.timestamp || item.DATA_HORA || item.dataHoraAbertura || item.dataHoraFechamento ||
       item['DATA  DA VENDA'] || item['DATA DA VENDA'] || item['DATA_VENDA'] || item['Data da Venda'] || item['data_venda'] || 
       item.dataVenda || item.DATA || item.data || item.createdAt || item.created_at)
    : item;

  if (!raw) return null;
  if (typeof raw === 'number') {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'string') {
    const d = new Date(raw.trim());
    if (!isNaN(d.getTime())) return d;
  }
  return null;
};

const normalizePaymentMethodLabel = (fp) => {
  const up = String(fp || '').trim().toUpperCase();
  if (!up) return 'DINHEIRO';
  if (up.includes('CORTESIA')) return 'CORTESIA';
  if (up.includes('PIX') || up.includes('TRANSFERENCIA') || up.includes('TRANSFERÊNCIA')) return 'PIX';
  if (up.includes('DEBITO') || up.includes('DÉBITO')) return 'DEBITO';
  if (up.includes('CREDITO') || up.includes('CRÉDITO') || up.includes('CARTAO') || up.includes('CARTÃO')) return 'CREDITO';
  if (up.includes('BOLETO') || up.includes('CARNE') || up.includes('CARNÊ') || up.includes('CREDIARIO') || up.includes('CREDIÁRIO')) return 'BOLETO';
  if (up.includes('DINHEIRO') || up.includes('ESPECIE') || up.includes('ESPÉCIE')) return 'DINHEIRO';
  return up;
};

const formatFriendlyMethodLabel = (metodo, installments = 1) => {
  const m = String(metodo || '').toLowerCase().trim();
  if (m === 'dinheiro' || m.includes('dinheiro') || m.includes('espécie') || m.includes('especie')) return 'Dinheiro';
  if (m === 'pix' || m.includes('pix')) return 'PIX';
  if (m === 'debito' || m.includes('débito') || m.includes('debito')) return 'Cartão de Débito';
  if (m === 'credito' || m.includes('crédito') || m.includes('credito') || m.includes('cartão') || m.includes('cartao')) {
    return installments > 1 ? `Cartão de Crédito (${installments}x)` : 'Cartão de Crédito';
  }
  if (m === 'carne' || m === 'boleto' || m.includes('boleto') || m.includes('carnê') || m.includes('carne')) {
    return installments > 1 ? `Boleto (${installments}x)` : 'Boleto';
  }
  if (m === 'combinar' || m.includes('combinar') || m.includes('retirada')) return 'A Combinar';
  return String(metodo || '').trim() || 'Dinheiro';
};

const cleanOSKeyForCash = (v) =>
  String(v || '')
    .replace(/^#/, '')
    .replace(/^os[-_\s]?/i, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();

/**
 * 🛡️ Verifica de forma robusta se um lançamento de FLUXO_CAIXA (tipo VENDA/ENTRADA/SINAL)
 * pertence a uma determinada OS (verificando saleId, osNumero, OS DA VENDA, motivo, detalhes, etc.).
 * Nunca casa lançamentos de RECEBIMENTO (parcela), ABERTURA, SANGRIA, SUPRIMENTO, SAÍDA ou FECHAMENTO.
 */
export const isCashMovementMatchingOS = (mov, { saleId = '', oldOSNum = '', newOSNum = '' } = {}) => {
  if (!mov || typeof mov !== 'object') return false;
  const tipo = String(mov.tipo || mov.TIPO || '').toUpperCase().trim();
  if (tipo && !(tipo === 'VENDA' || tipo.startsWith('VENDA') || tipo === 'ENTRADA' || tipo === 'SINAL')) {
    return false;
  }

  const targetSaleId = String(saleId || '').trim();
  if (targetSaleId && mov.saleId && String(mov.saleId).trim() === targetSaleId) {
    return true;
  }

  const targets = [oldOSNum, newOSNum].map(cleanOSKeyForCash).filter(Boolean);
  if (targets.length === 0) return false;

  const directCandidates = [
    mov.osNumero,
    mov['OS DA VENDA'],
    mov['OS da VENDA'],
    mov['Nº DA OS'],
    mov['Num OS'],
    mov.OS,
    mov.os,
    mov.VENDA_OS,
    mov.venda_os,
    mov.numeroOS
  ].map(cleanOSKeyForCash).filter(Boolean);

  for (const c of directCandidates) {
    if (targets.includes(c)) return true;
  }

  const textPool = `${mov.motivo || ''} ${mov.detalhes || ''} ${mov.DOCUMENTO || ''} ${mov.DESCRICAO || ''}`;
  const osMatches = [...textPool.matchAll(/OS\s*#?\s*([A-Z0-9][A-Z0-9\-_]*)/gi)];
  for (const m of osMatches) {
    const extracted = cleanOSKeyForCash(m[1]);
    if (extracted && targets.includes(extracted)) return true;
  }

  return false;
};

/**
 * 🛡️ Extrai os splits de pagamento imediato (excluindo Boleto/Carnê/Restante) diretamente da OS (`saleRow`).
 */
export const extractImmediatePaymentSplitsFromSale = (saleRow = {}) => {
  if (!saleRow || typeof saleRow !== 'object') return [];
  const fin = resolveOSFinancials(saleRow);
  const isCortesia = Boolean(
    fin.isCortesia ||
    saleRow.isCortesia === true ||
    saleRow.CORTESIA === true ||
    String(saleRow.TIPO_DESCONTO || saleRow.tipo_desconto || saleRow.descontoTipo || '').toUpperCase() === 'CORTESIA'
  );
  if (isCortesia) return [];

  let rawPayments = saleRow.payments || saleRow.pagamentosLista || saleRow.pagamentos_json;
  if (typeof rawPayments === 'string') {
    try { rawPayments = JSON.parse(rawPayments); } catch { rawPayments = []; }
  }
  if ((!Array.isArray(rawPayments) || rawPayments.length === 0) && Array.isArray(saleRow.pagamentosLista) && saleRow.pagamentosLista.length > 0) {
    rawPayments = saleRow.pagamentosLista;
  }

  if (Array.isArray(rawPayments) && rawPayments.length > 0) {
    const splits = [];
    rawPayments.forEach((p) => {
      if (!p || typeof p !== 'object') return;
      const m = String(p.metodo || p.method || p.forma || '').toLowerCase().trim();
      const isDeferred = m === 'carne' || m === 'boleto' || m === 'combinar' || p.stage === 'restante';
      if (isDeferred) return;
      const val = parseCurrency(p.valor ?? p.amount ?? 0);
      if (val <= 0) return;
      const normMethod = normalizePaymentMethodLabel(m || p.texto);
      if (normMethod === 'BOLETO' || normMethod === 'CORTESIA') return;
      const friendly = formatFriendlyMethodLabel(m || p.forma || normMethod, p.installments || 1);
      splits.push({
        forma: normMethod,
        formaRaw: friendly,
        valor: Number(val.toFixed(2))
      });
    });
    if (splits.length > 0) return splits;
  }

  if (Array.isArray(saleRow.paymentSplits) && saleRow.paymentSplits.length > 0) {
    const splits = saleRow.paymentSplits
      .map((sp) => ({
        forma: normalizePaymentMethodLabel(sp.forma || sp.metodo || sp.formaPagamento),
        formaRaw: String(sp.formaRaw || sp.forma || sp.metodo || '').trim(),
        valor: Number(parseCurrency(sp.valor).toFixed(2))
      }))
      .filter((sp) => sp.valor > 0 && sp.forma !== 'BOLETO' && sp.forma !== 'CORTESIA');
    if (splits.length > 0) return splits;
  }

  return [];
};

/**
 * 🛡️ Projeta todos os campos atualizados de uma OS (`saleRow`) sobre um movimento de FLUXO_CAIXA
 * (ou gera um movimento de VENDA completo quando `existingMov` é nulo), garantindo que edições de
 * valor, entrada, restante, desconto/cortesia, forma de pagamento, paymentSplits, nº da OS,
 * unidade/loja, cliente e data reflitam 100% no Histórico do PDV, Fechamento e Ficha Contábil.
 */
export const buildSyncedCashMovementFromSale = (saleRow = {}, existingMov = null, options = {}) => {
  if (!saleRow || typeof saleRow !== 'object') return existingMov;
  const { preserveLegacyPartialLeg = false } = options;

  const resolvedFin = resolveOSFinancials(saleRow);
  const isCortesia = Boolean(
    resolvedFin.isCortesia ||
    saleRow.isCortesia === true ||
    saleRow.CORTESIA === true ||
    String(saleRow.TIPO_DESCONTO || saleRow.tipo_desconto || saleRow.descontoTipo || '').toUpperCase() === 'CORTESIA' ||
    /cortesia/i.test(String(saleRow.FORMAS_PAGAMENTO || saleRow.FORMA_PAGTO || ''))
  );

  const osNum = String(
    saleRow['OS DA VENDA'] || saleRow['OS da VENDA'] || saleRow['Nº DA OS'] || saleRow['Num OS'] ||
    saleRow.OS || saleRow.os || saleRow.numeroOS || saleRow.osNumero || existingMov?.osNumero || ''
  ).trim();

  const clientName = String(
    saleRow.CLIENTE || saleRow['NOME CLIENTE'] || saleRow['NOME DO CLIENTE'] || saleRow.NOME ||
    saleRow.Cliente || existingMov?.cliente || 'Consumidor Final'
  ).trim();

  const resolvedUnit = resolveOSUnit({ numeroOS: osNum, ...saleRow });
  const unitName = String(
    saleRow.UNIDADE || saleRow.CIDADE || saleRow.LOJA || saleRow.unidade || saleRow.cidade || saleRow.loja ||
    resolvedUnit || existingMov?.unidade || existingMov?.cidade || existingMov?.loja || 'Cajati'
  ).trim();

  const rawTotalOS = parseCurrency(
    saleRow['VALOR TOTAL'] ?? saleRow['VALOR_TOTAL'] ?? saleRow['VALOR DA VENDA'] ?? saleRow.valorTotal ?? saleRow.VALOR ?? 0
  );
  const totalOS = isCortesia ? 0 : (resolvedFin.total > 0 ? resolvedFin.total : rawTotalOS);
  const rawEntradaOS = isCortesia
    ? 0
    : (resolvedFin.total > 0
        ? resolvedFin.entrada
        : parseCurrency(saleRow['VALOR ENTRADA'] ?? saleRow.ENTRADA ?? saleRow.SINAL ?? saleRow.valorEntrada ?? 0));
  const rawRestanteOS = isCortesia
    ? 0
    : (resolvedFin.total > 0
        ? resolvedFin.restante
        : parseCurrency(saleRow.RESTANTE ?? saleRow['VALOR RESTANTE'] ?? saleRow.restante ?? 0));

  const immediateSplits = extractImmediatePaymentSplitsFromSale(saleRow);
  const hasExplicitPayments = (
    (Array.isArray(saleRow.payments) && saleRow.payments.length > 0) ||
    (Array.isArray(saleRow.pagamentosLista) && saleRow.pagamentosLista.length > 0) ||
    (typeof saleRow.payments === 'string' && saleRow.payments.trim().startsWith('[') && saleRow.payments.trim() !== '[]') ||
    (typeof saleRow.pagamentos_json === 'string' && saleRow.pagamentos_json.trim().startsWith('[') && saleRow.pagamentos_json.trim() !== '[]')
  );
  const wasEdited = Boolean(
    saleRow.DATA_EDICAO || saleRow.FOI_AJUSTADA || saleRow.AJUSTE_REALIZADO || isCortesia || hasExplicitPayments
  );

  const formaRaw = String(
    saleRow.FORMAS_PAGAMENTO || saleRow.FORMA_PAGTO || saleRow['FORMA DE PAGAMENTO'] ||
    saleRow.MEIO_PAGAMENTO || saleRow.formaPagamento || existingMov?.formaPagamento || ''
  ).trim();
  const formaEntradaExplicit = String(
    saleRow.FORMA_ENTRADA || saleRow.formaPagamentoEntrada || ''
  ).trim();
  const formaRestanteExplicit = String(
    saleRow.FORMA_RESTANTE || saleRow.formaPagamentoRestante || ''
  ).trim();

  const isBoletoMethod = /boleto|carn[eê]|carne|crediario|crediário/i.test(formaRaw);
  const isRestanteActuallyBoleto = rawRestanteOS > 0 && (
    /boleto|carn[eê]|carne|crediario|crediário/i.test(formaRestanteExplicit) ||
    (!formaRestanteExplicit && isBoletoMethod) ||
    (Array.isArray(saleRow.parcelas) && saleRow.parcelas.length > 0) ||
    (typeof saleRow.PARCELAS_JSON === 'string' && saleRow.PARCELAS_JSON.trim().startsWith('[') && saleRow.PARCELAS_JSON.trim() !== '[]')
  );
  const hasBoleto = !isCortesia && (isBoletoMethod || isRestanteActuallyBoleto);

  let entradaOS = rawEntradaOS;
  let restanteOS = rawRestanteOS;
  if (isCortesia) {
    entradaOS = 0;
    restanteOS = 0;
  } else if (immediateSplits.length > 0) {
    const sumSplits = Number(immediateSplits.reduce((acc, sp) => acc + sp.valor, 0).toFixed(2));
    entradaOS = sumSplits;
    if (restanteOS === 0 && totalOS > sumSplits + 0.01 && hasBoleto) {
      restanteOS = Number((totalOS - sumSplits).toFixed(2));
    }
  } else if (hasBoleto) {
    if (restanteOS > 0) {
      entradaOS = entradaOS > 0 ? entradaOS : Math.max(0, Number((totalOS - restanteOS).toFixed(2)));
    } else if (entradaOS > 0 && entradaOS < totalOS) {
      restanteOS = Number((totalOS - entradaOS).toFixed(2));
    } else {
      entradaOS = 0;
      restanteOS = totalOS;
    }
  } else if (entradaOS === 0 && restanteOS === 0 && totalOS > 0) {
    entradaOS = totalOS;
  }

  // Preservar perna parcial legada SOMENTE quando a OS NÃO foi editada e NÃO possui array `payments` estruturado
  const existingVal = parseCurrency(existingMov?.valor ?? existingMov?.VALOR ?? 0);
  const isUneditedPartialLegacyLeg = Boolean(
    preserveLegacyPartialLeg &&
    existingMov &&
    !wasEdited &&
    !isCortesia &&
    existingVal > 0 &&
    entradaOS > existingVal + 0.05 &&
    (!Array.isArray(existingMov.paymentSplits) || existingMov.paymentSplits.length <= 1)
  );

  const effectiveValor = isCortesia
    ? 0
    : (isUneditedPartialLegacyLeg ? existingVal : Number(entradaOS.toFixed(2)));

  let effectiveFormaPagamento = '';
  if (isCortesia) {
    effectiveFormaPagamento = '🎁 Cortesia (100% Desconto)';
  } else if (isUneditedPartialLegacyLeg) {
    effectiveFormaPagamento = String(existingMov.formaPagamento || existingMov.forma || formaEntradaExplicit || formaRaw || 'Dinheiro').trim();
  } else if (immediateSplits.length > 1) {
    effectiveFormaPagamento = immediateSplits.map(sp => `${sp.forma} (R$ ${formatCurrency(sp.valor)})`).join(' + ');
  } else if (immediateSplits.length === 1) {
    effectiveFormaPagamento = immediateSplits[0].formaRaw || immediateSplits[0].forma;
  } else if (entradaOS === 0 && restanteOS > 0) {
    effectiveFormaPagamento = formaRestanteExplicit ? `${formaRestanteExplicit.toUpperCase()} (A PRAZO)` : 'BOLETO (A PRAZO)';
  } else if (formaEntradaExplicit) {
    effectiveFormaPagamento = formaEntradaExplicit;
  } else {
    const existingFp = String(existingMov?.formaPagamento || existingMov?.forma || '').trim();
    const existingNorm = normalizePaymentMethodLabel(existingFp);
    const saleFpNorm = normalizePaymentMethodLabel(formaRaw);
    if (existingFp && !wasEdited && formaRaw && formaRaw.toUpperCase().includes(existingNorm) && isBoletoMethod) {
      effectiveFormaPagamento = existingFp;
    } else {
      effectiveFormaPagamento = formaRaw || existingFp || (saleFpNorm === 'DINHEIRO' ? 'Dinheiro' : saleFpNorm);
    }
  }

  const existingSplitsValid = Array.isArray(existingMov?.paymentSplits) && existingMov.paymentSplits.length > 0 &&
    Math.abs(existingMov.paymentSplits.reduce((s, sp) => s + parseCurrency(sp.valor), 0) - effectiveValor) <= 0.05;
  const effectiveSplits = isCortesia
    ? []
    : (isUneditedPartialLegacyLeg
        ? (Array.isArray(existingMov?.paymentSplits) ? existingMov.paymentSplits : [])
        : (immediateSplits.length > 0
            ? immediateSplits
            : (existingSplitsValid
                ? existingMov.paymentSplits
                : (effectiveValor > 0 && !effectiveFormaPagamento.includes('+')
                    ? [{
                        forma: normalizePaymentMethodLabel(effectiveFormaPagamento),
                        formaRaw: effectiveFormaPagamento,
                        valor: effectiveValor
                      }]
                    : []))));

  const saleBrDate = saleRow['DATA  DA VENDA'] || saleRow['DATA DA VENDA'] || saleRow.DATA_VENDA || saleRow['Data da Venda'] || saleRow.DATA || saleRow.data || existingMov?.DATA || existingMov?.data || '';
  const saleDataHora = saleRow.dataHora || saleRow.DATA_HORA || existingMov?.dataHora || saleBrDate;
  const saleHora = saleRow.HORA || saleRow.hora || existingMov?.HORA || existingMov?.hora || '';
  const saleTimestamp = saleRow.timestamp || existingMov?.timestamp || (parseItemDate({ data: saleBrDate, dataHora: saleDataHora, hora: saleHora })?.getTime() || Date.now());

  const labelRestante = formaRestanteExplicit && !/boleto|carn[eê]|carne/i.test(formaRestanteExplicit)
    ? `Restante (${formaRestanteExplicit})`
    : 'Parcelado Boleto';

  const produto = String(saleRow.PRODUTO || saleRow['SERVIÇO'] || [saleRow['ARMAÇÃO'], saleRow['LENTE']].filter(Boolean).join(' + ') || '').trim();

  const motivo = osNum
    ? `Venda OS #${osNum} - ${clientName}${isCortesia ? ' (Cortesia 100%)' : ''}`
    : (existingMov?.motivo || `Venda PDV - ${clientName}`);

  const detalhes = isCortesia
    ? `OS #${osNum || '—'} • Cliente: ${clientName} • Total OS: R$ 0,00 (🎁 Cortesia 100% Desconto)`
    : (restanteOS > 0
        ? `OS #${osNum || '—'} • Cliente: ${clientName} • Total OS: R$ ${formatCurrency(totalOS)} (Entrada: R$ ${formatCurrency(entradaOS)}${formaEntradaExplicit ? ` [${formaEntradaExplicit}]` : ''} | ${labelRestante}: R$ ${formatCurrency(restanteOS)})`
        : `OS #${osNum || '—'} • Cliente: ${clientName} • Total OS: R$ ${formatCurrency(totalOS)} (${effectiveFormaPagamento || formaRaw || 'À Vista'})${produto ? ` | ${produto}` : ''}`);

  const base = existingMov ? { ...existingMov } : {};

  return {
    ...base,
    id: base.id || `mov_sale_${saleRow.id || cleanOSKeyForCash(osNum) || Date.now()}`,
    saleId: saleRow.id || saleRow._id || base.saleId || '',
    tipo: 'VENDA',
    osNumero: osNum,
    'OS DA VENDA': osNum,
    cliente: clientName,
    unidade: unitName,
    cidade: unitName,
    loja: unitName,
    CIDADE: unitName,
    LOJA: unitName,
    UNIDADE: unitName,
    operador: saleRow.VENDEDOR || saleRow.OPERADOR || base.operador || 'Caixa',
    vendedor: saleRow.VENDEDOR || saleRow.OPERADOR || base.vendedor || base.operador || 'Caixa',
    data: saleBrDate,
    DATA: saleBrDate,
    dataHora: saleDataHora,
    DATA_HORA: saleRow.DATA_HORA || base.DATA_HORA || '',
    hora: saleHora,
    HORA: saleHora,
    timestamp: saleTimestamp,
    valor: effectiveValor,
    VALOR: effectiveValor,
    valorTotalOS: Number(totalOS.toFixed(2)),
    'VALOR TOTAL': Number(totalOS.toFixed(2)),
    valorEntradaOS: Number(entradaOS.toFixed(2)),
    valorEntrada: Number(entradaOS.toFixed(2)),
    valorRestanteBoleto: hasBoleto ? Number(restanteOS.toFixed(2)) : 0,
    RESTANTE: Number(restanteOS.toFixed(2)),
    formaEntradaOS: isCortesia ? '' : (formaEntradaExplicit || (effectiveSplits.length > 0 ? effectiveSplits.map(s => s.formaRaw || s.forma).join(' + ') : '')),
    formaRestanteOS: isCortesia ? '' : (formaRestanteExplicit || (restanteOS > 0 ? 'Boleto' : '')),
    formaPagamento: effectiveFormaPagamento,
    forma: effectiveFormaPagamento,
    FORMA_PAGAMENTO: effectiveFormaPagamento,
    paymentSplits: effectiveSplits,
    payments: Array.isArray(saleRow.payments) ? saleRow.payments : (base.payments || []),
    isCortesia,
    CORTESIA: isCortesia,
    subtotal: parseCurrency(saleRow.SUBTOTAL ?? saleRow.subtotal ?? resolvedFin.subtotal ?? totalOS),
    desconto: parseCurrency(saleRow.DESCONTO ?? saleRow.desconto ?? resolvedFin.desconto ?? 0),
    descontoPercentual: Number(saleRow.DESCONTO_PERCENTUAL ?? saleRow.descontoPercentual ?? resolvedFin.descontoPercentual ?? 0),
    motivo,
    detalhes,
    _syncedFromSale: !isUneditedPartialLegacyLeg,
    _saleUpdatedAtMs: Number(saleRow._updatedAtMs || (saleRow.DATA_EDICAO ? new Date(saleRow.DATA_EDICAO).getTime() : 0) || 0)
  };
};

/**
 * 🛡️ Consolida e desduplica movimentações de VENDA da mesma OS / saleId
 * - Evita que uma venda paga com 2+ formas imediatas (ex: Dinheiro + Crédito) apareça duplicada,
 *   duplique o Valor Total da OS, duplique o Saldo de Boleto ou some a entrada inteira em cada método.
 * - Preserva `paymentSplits: [{ forma, valor }]` com os valores exatos de cada forma de pagamento.
 * - Remove duplicatas exatas (mesmo id ou mesma OS + método + valor).
 * - Quando o registro já foi sincronizado diretamente da OS editada (`_syncedFromSale`), respeita
 *   seus valores soberanos (inclusive reduções por desconto ou conversão para Cortesia R$ 0,00).
 */
export const consolidateSplitSalesMovements = (movements = []) => {
  if (!Array.isArray(movements) || movements.length === 0) return [];

  const cleanSaleKey = (val) => String(val || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

  const seenExactIds = new Set();
  const result = [];
  const saleGroupIndexByKey = new Map();

  movements.forEach((m, idx) => {
    if (!m || typeof m !== 'object') return;

    const rawId = m.id ? String(m.id).trim() : '';
    if (rawId && seenExactIds.has(rawId)) return;
    if (rawId) seenExactIds.add(rawId);

    const tipo = String(m.tipo || m.TIPO || '').toUpperCase().trim();
    const isVenda = tipo === 'VENDA' || tipo.startsWith('VENDA');

    if (!isVenda) {
      result.push(m);
      return;
    }

    const osRaw = String(m.osNumero || m['OS DA VENDA'] || m['Nº DA OS'] || m.OS || '').trim();
    const osKey = cleanSaleKey(osRaw);
    const saleIdKey = cleanSaleKey(m.saleId);
    const canonicalKey = (osKey && /\d/.test(osKey))
      ? `os:${osKey}`
      : (saleIdKey ? `sale:${saleIdKey}` : '');

    if (!canonicalKey) {
      result.push(m);
      return;
    }

    const legVal = parseCurrency(m.valor ?? m.VALOR ?? 0);
    const legFormaRaw = String(m.formaPagamento || m.forma || m.FORMA_PAGTO || m['FORMA DE PAGAMENTO'] || '').trim();
    const legTotalOS = parseCurrency(
      m.valorTotalOS ?? m['VALOR TOTAL'] ?? m['VALOR_TOTAL'] ?? m['VALOR DA VENDA'] ?? m.valorTotal ?? 0
    );
    const legEntradaOS = parseCurrency(
      m.valorEntradaOS ?? m.valorEntrada ?? m['VALOR ENTRADA'] ?? m.ENTRADA ?? 0
    );
    const legRestBoleto = parseCurrency(
      m.valorRestanteBoleto ?? m.RESTANTE ?? m['RESTANTE'] ?? m['VALOR RESTANTE'] ?? 0
    );

    const incomingSplits = Array.isArray(m.paymentSplits) && m.paymentSplits.length > 0
      ? m.paymentSplits
          .map(sp => ({
            forma: normalizePaymentMethodLabel(sp.forma || sp.metodo || sp.formaPagamento),
            formaRaw: String(sp.formaRaw || sp.forma || sp.metodo || '').trim(),
            valor: parseCurrency(sp.valor)
          }))
          .filter(sp => sp.valor > 0)
      : (legVal > 0 ? [{
          forma: normalizePaymentMethodLabel(legFormaRaw),
          formaRaw: legFormaRaw || normalizePaymentMethodLabel(legFormaRaw),
          valor: legVal
        }] : []);

    if (!saleGroupIndexByKey.has(canonicalKey)) {
      const initialObj = {
        ...m,
        _mergedRawItems: Array.isArray(m._mergedRawItems)
          ? [...m._mergedRawItems]
          : [m.rawItem || m],
        _splitLegs: incomingSplits.map(sp => ({ ...sp, _legId: rawId || `leg_${idx}` }))
      };
      if (Array.isArray(m.paymentSplits) && m.paymentSplits.length > 0) {
        initialObj.paymentSplits = incomingSplits;
      }
      saleGroupIndexByKey.set(canonicalKey, result.length);
      result.push(initialObj);
      return;
    }

    const targetIdx = saleGroupIndexByKey.get(canonicalKey);
    const existing = result[targetIdx];

    if (!Array.isArray(existing._mergedRawItems)) {
      existing._mergedRawItems = [existing.rawItem || existing];
    }
    existing._mergedRawItems.push(m.rawItem || m);

    // 🛡️ Se qualquer perna já traz o estado soberano sincronizado da OS editada (`_syncedFromSale`),
    // não somar nem aplicar Math.max sobre pernas antigas (permite reduções de valor, descontos e Cortesia R$ 0,00!)
    if (existing._syncedFromSale || m._syncedFromSale) {
      const winner = (m._syncedFromSale && (!existing._syncedFromSale || (Number(m._saleUpdatedAtMs || 0) > Number(existing._saleUpdatedAtMs || 0))))
        ? m
        : existing;
      result[targetIdx] = {
        ...winner,
        _mergedRawItems: existing._mergedRawItems,
        _splitLegs: Array.isArray(winner.paymentSplits)
          ? winner.paymentSplits.map((sp, spIdx) => ({ ...sp, _legId: `${winner.id || 'sync'}_${spIdx}` }))
          : []
      };
      return;
    }

    if (!Array.isArray(existing._splitLegs)) {
      existing._splitLegs = [];
    }

    incomingSplits.forEach(sp => {
      const isExactDupLeg = existing._splitLegs.some(
        el => el.forma === sp.forma && Math.abs(el.valor - sp.valor) < 0.01
      );
      if (!isExactDupLeg) {
        existing._splitLegs.push({ ...sp, _legId: rawId || `leg_${idx}` });
      }
    });

    const combinedTotalOS = Math.max(
      parseCurrency(existing.valorTotalOS ?? existing['VALOR TOTAL'] ?? existing['VALOR DA VENDA'] ?? 0),
      legTotalOS
    );
    const combinedRestBoleto = Math.max(
      parseCurrency(existing.valorRestanteBoleto ?? existing.RESTANTE ?? 0),
      legRestBoleto
    );

    const sumSplits = Number(
      existing._splitLegs.reduce((acc, sp) => acc + parseCurrency(sp.valor), 0).toFixed(2)
    );
    const maxEntrada = Math.max(
      parseCurrency(existing.valorEntradaOS ?? existing.valorEntrada ?? 0),
      legEntradaOS,
      sumSplits
    );
    const effectiveImmediate = sumSplits > 0 ? sumSplits : maxEntrada;

    const distinctSplits = existing._splitLegs.map(sp => ({
      forma: sp.forma,
      formaRaw: sp.formaRaw || sp.forma,
      valor: Number(parseCurrency(sp.valor).toFixed(2))
    }));

    const consolidatedForma = distinctSplits.length > 1
      ? distinctSplits.map(sp => `${sp.forma} (R$ ${formatCurrency(sp.valor)})`).join(' + ')
      : (distinctSplits[0]?.formaRaw || existing.formaPagamento || legFormaRaw);

    result[targetIdx] = {
      ...existing,
      osNumero: existing.osNumero || osRaw,
      saleId: existing.saleId || m.saleId,
      cliente: existing.cliente || m.cliente,
      valor: effectiveImmediate,
      valorTotalOS: combinedTotalOS > 0 ? combinedTotalOS : Math.max(effectiveImmediate + combinedRestBoleto, 0),
      valorEntradaOS: effectiveImmediate,
      valorRestanteBoleto: combinedRestBoleto,
      formaPagamento: consolidatedForma,
      forma: consolidatedForma,
      paymentSplits: distinctSplits,
      _isConsolidatedSplit: distinctSplits.length > 1,
      _mergedRawItems: existing._mergedRawItems,
      _splitLegs: existing._splitLegs
    };
  });

  return result.map(item => {
    if (!item || !item._splitLegs) return item;
    const { _splitLegs, ...clean } = item;
    return clean;
  });
};

/**
 * 🛡️ Helper soberano para unificar e desduplicar movimentações do turno (FLUXO_CAIXA + Vendas / OS)
 * Garante que vendas como CAJ25, mesmo parceladas ou sem entrada, apareçam no extrato e relatórios contábeis.
 */
export const buildCombinedShiftMovements = (movList = [], salesList = [], unitName = 'Central', defaultOp = 'Caixa') => {
  const cleanKey = (v) => String(v || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const buildUnitScopedDigitKey = (osRaw, rowObj) => {
    const dig = String(osRaw || '').replace(/\D/g, '');
    if (!dig) return '';
    const prefixMatch = String(osRaw || '').trim().toUpperCase().match(/^([A-Z]{2,5})/);
    const unitTag = prefixMatch
      ? prefixMatch[1]
      : String(rowObj?.UNIDADE || rowObj?.unidade || rowObj?.CIDADE || rowObj?.cidade || rowObj?.LOJA || rowObj?.loja || '').trim().toUpperCase().slice(0, 4);
    return unitTag ? `${unitTag}:${dig}` : `DIG:${dig}`;
  };
  const salesByOs = new Map();
  const salesById = new Map();
  const salesByScopedDigits = new Map();

  (salesList || []).forEach(s => {
    if (!s || typeof s !== 'object') return;
    const osRaw = s['OS DA VENDA'] || s['OS da VENDA'] || s['Nº DA OS'] || s['Num OS'] || s.OS || s.os || s.osNumero || s.numeroOS;
    const osK = cleanKey(osRaw);
    const idK = cleanKey(s.id || s._id || s.saleId || s.sale_id);
    const scopedDigK = buildUnitScopedDigitKey(osRaw, s);

    if (osK) salesByOs.set(osK, s);
    if (idK) salesById.set(idK, s);
    if (scopedDigK) salesByScopedDigits.set(scopedDigK, s);
  });

  const seenSaleKeys = new Set();

  const mappedMovs = (movList || []).map(m => {
    const osRaw = m.osNumero || m['OS DA VENDA'] || m.OS || m['Nº DA OS'] || '';
    const osK = cleanKey(osRaw);
    const idK = cleanKey(m.saleId || m.id);
    const scopedDigK = buildUnitScopedDigitKey(osRaw, m);

    const mTipo = String(m.tipo || m.TIPO || '').toUpperCase();
    if (mTipo === 'VENDA') {
      if (osK) seenSaleKeys.add(osK);
      if (idK) seenSaleKeys.add(idK);
      if (scopedDigK) seenSaleKeys.add(scopedDigK);
    }

    const matchedSale = (osK && salesByOs.get(osK)) ||
                        (idK && salesById.get(idK)) ||
                        (scopedDigK && salesByScopedDigits.get(scopedDigK)) ||
                        null;

    if (mTipo === 'VENDA' && matchedSale) {
      const synced = buildSyncedCashMovementFromSale(matchedSale, m, { preserveLegacyPartialLeg: true });
      return {
        ...synced,
        matchedSale
      };
    }

    const resolvedUnit = resolveOSUnit({ numeroOS: osRaw, ...m });
    const clienteNome = m.cliente || (matchedSale && (matchedSale.CLIENTE || matchedSale.NOME || matchedSale['NOME CLIENTE'] || matchedSale.Cliente)) || m.motivo || m.descricao || m.favorecido;

    const totalVal = matchedSale
      ? parseCurrency(matchedSale['VALOR TOTAL'] || matchedSale['VALOR DA VENDA'] || matchedSale.valorTotal || matchedSale.VALOR || 0)
      : parseCurrency(m['VALOR TOTAL'] || m['VALOR DA VENDA'] || m.valorTotalOS || m.valorTotal || 0);

    const entradaVal = matchedSale
      ? parseCurrency(matchedSale['VALOR ENTRADA'] || matchedSale['ENTRADA'] || matchedSale['SINAL'] || matchedSale['valorEntrada'] || matchedSale['sinal'] || 0)
      : parseCurrency(m.valorEntradaOS || m.valorEntrada || m['VALOR ENTRADA'] || m['ENTRADA'] || 0);

    const restanteVal = matchedSale
      ? parseCurrency(matchedSale['RESTANTE'] || matchedSale['VALOR RESTANTE'] || matchedSale['restante'] || 0)
      : parseCurrency(m.valorRestanteBoleto || m.RESTANTE || 0);

    return {
      ...m,
      unidade: m.unidade || m.CIDADE || m.LOJA || resolvedUnit || unitName,
      tipo: m.tipo || 'MOVIMENTO',
      valor: m.valor,
      valorTotalOS: totalVal > 0 ? totalVal : (m.valorTotalOS || m.valorTotal || m['VALOR TOTAL'] || m['VALOR DA VENDA'] || m.valor),
      valorEntradaOS: entradaVal > 0 ? entradaVal : (m.valorEntradaOS || m.valorEntrada || m.valor),
      valorRestanteBoleto: restanteVal > 0 ? restanteVal : m.valorRestanteBoleto,
      'VALOR TOTAL': totalVal > 0 ? totalVal : (m['VALOR TOTAL'] || m['VALOR DA VENDA'] || m.valorTotalOS || m.valorTotal || m.valor),
      matchedSale: matchedSale || undefined,
      forma: m.formaPagamento || m.forma,
      formaPagamento: m.formaPagamento || m.forma,
      dataHora: m.dataHora || m.timestamp || m.DATA_HORA || m.DATA || m.data,
      cliente: clienteNome,
      vendedor: m.vendedor || m.operador || (matchedSale && (matchedSale.VENDEDOR || matchedSale.OPERADOR)) || defaultOp,
      osNumero: osRaw || (matchedSale && (matchedSale['OS DA VENDA'] || matchedSale['Nº DA OS'] || matchedSale.OS || matchedSale.osNumero)) || ''
    };
  });

  (salesList || []).forEach(s => {
    if (!s || typeof s !== 'object') return;
    if (s.MULTI_OS_PRINCIPAL === false || s.isSecondaryOS === true || s.FATURAMENTO_UNIFICADO === 'SECUNDARIA') return;
    const prod = String(s['PRODUTO'] || s['SERVIÇO'] || s['Produto'] || '').toLowerCase();
    const sTipo = String(s.tipo || s.TIPO || '').toUpperCase();
    const isParcelaReceipt = sTipo === 'RECEBIMENTO' ||
      s.isInstallmentReceipt === true ||
      s.isInstallment === true ||
      s.isParcelaReceipt === true ||
      /recebimento|quitação|quitacao|mensalidade|carne|carnê|parcela|pagamento de boleto/i.test(prod);
    if (isParcelaReceipt) return;

    const osRaw = s['OS DA VENDA'] || s['OS da VENDA'] || s['Nº DA OS'] || s['Num OS'] || s.OS || s.os || s.osNumero || s.numeroOS || '';
    const idRaw = s.id || s._id || s.saleId || '';
    const osK = cleanKey(osRaw);
    const idK = cleanKey(idRaw);
    const scopedDigK = buildUnitScopedDigitKey(osRaw, s);

    if ((osK && seenSaleKeys.has(osK)) || (idK && seenSaleKeys.has(idK)) || (scopedDigK && seenSaleKeys.has(scopedDigK))) {
      return;
    }
    if (osK) seenSaleKeys.add(osK);
    if (idK) seenSaleKeys.add(idK);
    if (scopedDigK) seenSaleKeys.add(scopedDigK);

    const syncedFromSale = buildSyncedCashMovementFromSale(s, null);
    const sUnit = syncedFromSale.unidade || unitName;

    // 🛡️ Filtro estrito por loja/unidade: se unitName foi informado, nunca incorporar vendas de outra cidade (ex: Cajati em relatório de Registro)
    if (unitName && unitName !== 'Central' && unitName !== 'Todas' && unitName !== 'Todas as Lojas' && unitName !== 'ALL') {
      const norm = (str) => String(str || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
      const targetNorm = norm(unitName);
      const sUnitNorm = norm(sUnit);
      if (sUnitNorm && targetNorm && !sUnitNorm.includes(targetNorm) && !targetNorm.includes(sUnitNorm)) {
        return;
      }
    }

    mappedMovs.push({
      ...s,
      ...syncedFromSale,
      vendedor: syncedFromSale.vendedor || defaultOp,
      osNumero: osRaw || idRaw
    });
  });

  // 🛡️ Consolida vendas com pagamento misto (múltiplas formas da mesma OS) e remove duplicatas exatas
  const consolidated = consolidateSplitSalesMovements(mappedMovs);

  // 🕒 Ordenação cronológica rigorosa das movimentações (do início do turno até o lançamento mais recente)
  consolidated.sort((a, b) => {
    const da = parseItemDate(a)?.getTime() || (typeof a.timestamp === 'number' ? a.timestamp : 0);
    const db = parseItemDate(b)?.getTime() || (typeof b.timestamp === 'number' ? b.timestamp : 0);
    return da - db;
  });

  return consolidated;
};
