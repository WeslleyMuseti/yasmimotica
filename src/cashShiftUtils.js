import { resolveOSUnit, normalizeInstallmentDateIso } from './reparcelamentoUtils.js';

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

/**
 * 🛡️ Extrai a data representativa de um item em formato ISO estrito 'YYYY-MM-DD'
 * Prioriza datas locais brasileiras (DD/MM/AAAA) para prevenir deslocamento de fuso horário UTC (UTC-3).
 */
export const extractItemDateIso = (item) => {
  if (!item) return '';
  if (typeof item === 'string') {
    const s = item.trim().split(/[T\s]/)[0];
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
    if (isNaN(item.getTime())) return '';
    const y = item.getFullYear();
    const m = String(item.getMonth() + 1).padStart(2, '0');
    const d = String(item.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof item === 'number') {
    if (item > 1000000000000) {
      const dt = new Date(item);
      if (!isNaN(dt.getTime())) {
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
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
 * 🛡️ Parser universal e tolerante a datas em múltiplos formatos (ISO, pt-BR DD/MM/YYYY, Timestamp, etc.)
 */
export const parseItemDate = (item) => {
  if (!item) return null;
  if (item instanceof Date) return isNaN(item.getTime()) ? null : item;

  const iso = extractItemDateIso(item);
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d, 12, 0, 0);

    const rawTimeCandidate = (item && typeof item === 'object')
      ? (item.hora || item.HORA || item.dataHora || item.DATA_HORA || '')
      : (typeof item === 'string' ? item : '');

    if (typeof rawTimeCandidate === 'string' && rawTimeCandidate.includes(':')) {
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

/**
 * 🛡️ Consolida e desduplica movimentações de VENDA da mesma OS / saleId
 * - Evita que uma venda paga com 2+ formas imediatas (ex: Dinheiro + Crédito) apareça duplicada,
 *   duplique o Valor Total da OS, duplique o Saldo de Boleto ou some a entrada inteira em cada método.
 * - Preserva `paymentSplits: [{ forma, valor }]` com os valores exatos de cada forma de pagamento.
 * - Remove duplicatas exatas (mesmo id ou mesma OS + método + valor).
 */
export const consolidateSplitSalesMovements = (movements = []) => {
  if (!Array.isArray(movements) || movements.length === 0) return [];

  const cleanSaleKey = (val) => String(val || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const normalizePaymentMethodLabel = (fp) => {
    const up = String(fp || '').trim().toUpperCase();
    if (!up) return 'DINHEIRO';
    if (up.includes('PIX') || up.includes('TRANSFERENCIA') || up.includes('TRANSFERÊNCIA')) return 'PIX';
    if (up.includes('DEBITO') || up.includes('DÉBITO')) return 'DEBITO';
    if (up.includes('CREDITO') || up.includes('CRÉDITO') || up.includes('CARTAO') || up.includes('CARTÃO')) return 'CREDITO';
    if (up.includes('BOLETO') || up.includes('CARNE') || up.includes('CARNÊ') || up.includes('CREDIARIO') || up.includes('CREDIÁRIO')) return 'BOLETO';
    if (up.includes('DINHEIRO') || up.includes('ESPECIE') || up.includes('ESPÉCIE')) return 'DINHEIRO';
    return up;
  };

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
  const salesByOs = new Map();
  const salesById = new Map();
  const salesByDigits = new Map();
  const salesByCpf = new Map();

  (salesList || []).forEach(s => {
    if (!s || typeof s !== 'object') return;
    const osRaw = s['OS DA VENDA'] || s['OS da VENDA'] || s['Nº DA OS'] || s['Num OS'] || s.OS || s.os || s.osNumero || s.numeroOS;
    const osK = cleanKey(osRaw);
    const idK = cleanKey(s.id || s._id || s.saleId || s.sale_id);
    const digK = String(osRaw || '').replace(/\D/g, '');
    const cpfK = String(s['CPF / CNPJ'] || s.CPF || s.cpf || '').replace(/\D/g, '');

    if (osK) salesByOs.set(osK, s);
    if (idK) salesById.set(idK, s);
    if (digK) salesByDigits.set(digK, s);
    if (cpfK) salesByCpf.set(cpfK, s);
  });

  const seenSaleKeys = new Set();

  const mappedMovs = (movList || []).map(m => {
    const osRaw = m.osNumero || m['OS DA VENDA'] || m.OS || m['Nº DA OS'] || '';
    const osK = cleanKey(osRaw);
    const idK = cleanKey(m.saleId || m.id);
    const digK = String(osRaw || '').replace(/\D/g, '');
    const cpfK = String(m.CLIENTE_CPF || m.CPF || m.cpf || '').replace(/\D/g, '');

    const mTipo = String(m.tipo || m.TIPO || '').toUpperCase();
    if (mTipo === 'VENDA') {
      if (osK) seenSaleKeys.add(osK);
      if (idK) seenSaleKeys.add(idK);
      if (digK) seenSaleKeys.add(digK);
    }

    const matchedSale = (osK && salesByOs.get(osK)) ||
                        (idK && salesById.get(idK)) ||
                        (digK && salesByDigits.get(digK)) ||
                        (cpfK && salesByCpf.get(cpfK)) ||
                        null;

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
    const digK = String(osRaw || '').replace(/\D/g, '');

    if ((osK && seenSaleKeys.has(osK)) || (idK && seenSaleKeys.has(idK)) || (digK && seenSaleKeys.has(digK))) {
      return;
    }
    if (osK) seenSaleKeys.add(osK);
    if (idK) seenSaleKeys.add(idK);
    if (digK) seenSaleKeys.add(digK);

    const totalVal = parseCurrency(s['VALOR TOTAL'] || s['VALOR DA VENDA'] || s.valorTotal || s.VALOR || 0);
    const entradaVal = parseCurrency(s['VALOR ENTRADA'] ?? s['ENTRADA'] ?? s['SINAL'] ?? s['valorEntrada'] ?? s['sinal'] ?? 0);
    const restanteVal = parseCurrency(s['RESTANTE'] ?? s['VALOR RESTANTE'] ?? s['restante'] ?? 0);
    const fp = String(s['FORMA_PAGTO'] || s['FORMAS_PAGAMENTO'] || s.formaPagamento || s['MEIO_PAGAMENTO'] || 'Dinheiro');
    const hasBoleto = /boleto|carn[eê]|crediario/i.test(fp) || restanteVal > 0;
    const valorCaixa = hasBoleto ? (entradaVal > 0 ? entradaVal : (restanteVal > 0 ? Math.max(0, totalVal - restanteVal) : 0)) : totalVal;
    const saldoBoleto = hasBoleto ? (restanteVal > 0 ? restanteVal : Math.max(0, totalVal - valorCaixa)) : 0;
    const resolvedUnit = resolveOSUnit({ numeroOS: osRaw, ...s });
    const sUnit = s.UNIDADE || s.CIDADE || s.LOJA || s.unidade || s.cidade || resolvedUnit || unitName;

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
      unidade: sUnit,
      tipo: 'VENDA',
      valor: valorCaixa,
      valorTotalOS: totalVal,
      valorEntradaOS: entradaVal,
      valorRestanteBoleto: saldoBoleto,
      'VALOR TOTAL': totalVal,
      forma: fp,
      formaPagamento: fp,
      dataHora: s.dataHora || s.timestamp || s.DATA_HORA || s['DATA  DA VENDA'] || s['DATA DA VENDA'] || s['DATA_VENDA'] || s.dataVenda || s.DATA || s.data || new Date().toISOString(),
      cliente: s.CLIENTE || s.NOME || s['NOME CLIENTE'] || s.Cliente || 'Consumidor Final',
      vendedor: s.VENDEDOR || s.OPERADOR || s.Vendedor || defaultOp,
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
