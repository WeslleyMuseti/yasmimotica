import { isSameClient } from './firebaseSync.js';

export const parseCurrencyValue = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = String(val).replace(/R\$\s?/g, '').trim();
  if (!str) return 0;
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else {
    const parts = str.split('.');
    if (parts.length > 2) {
      str = parts.join('');
    } else if (parts.length === 2 && parts[1].length === 3 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
      // Formato milhar pt-BR sem vírgula (ex: "1.200" -> 1200)
      str = parts.join('');
    }
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
};

const firstNonEmptyValue = (...vals) => {
  for (const v of vals) {
    if (v !== null && v !== undefined && String(v).trim() !== '') {
      return v;
    }
  }
  return null;
};

export const formatMoneyBr = (val) => {
  const num = parseCurrencyValue(val);
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const formatCurrencyBr = (val) => {
  const num = parseCurrencyValue(val);
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

/**
 * REGRA UNIVERSAL DE CONSISTÊNCIA FINANCEIRA DE ORDENS DE SERVIÇO & VENDAS
 * Garante matematicamente a invariância:
 * Valor Total = Valor Entrada + Restante
 * NUNCA permite que o Valor Total fique zerado (R$ 0,00) quando há Valor de Entrada > 0,
 * Restante > 0, Itens com preço ou Parcelas registradas.
 */
export const resolveOSFinancials = (primarySource = {}, secondarySource = {}) => {
  const p = primarySource || {};
  const s = secondarySource || {};
  const pRaw = p.raw || {};
  const sRaw = s.raw || {};

  // Identifica se secondarySource é uma ficha de CLIENTES_CADASTRADOS (evita vazar dados de vendas antigas do cliente!)
  const isSecondaryClientDoc = Boolean(
    (s['Nome Completo'] || s['Data de Cadastro'] || s['Valor Devido'] || s['Status de Pagamento'] || s['Foto Documento Titular'] || s['Data de Nascimento']) &&
    !s.saleId && !s.parentSaleId && !s.isMultiOS && !Array.isArray(s.pagamentosLista) && !s.FINANCEIRO_UNIFICADO
  );
  const safeS = isSecondaryClientDoc ? {} : s;
  const safeSRaw = isSecondaryClientDoc ? {} : sRaw;

  // OS secundária em venda Multi-OS com faturamento unificado SEMPRE exibe 0,00 (nunca re-infla com itensSum!)
  const rawOsNumberCheck = String(p.numeroOS || p['OS DA VENDA'] || p['OS'] || p['VENDA_OS'] || pRaw['OS DA VENDA'] || pRaw['OS'] || '').trim();
  const isPrimaryIdx = Number(p.osIndex ?? pRaw.osIndex) === 1 || /-1$/.test(rawOsNumberCheck);
  const isSecondaryUnified = !isPrimaryIdx && Boolean(
    p.isSecondaryOS === true ||
    pRaw.isSecondaryOS === true ||
    (
      (p.financeiroUnificado === true || p.FINANCEIRO_UNIFICADO === true || pRaw.FINANCEIRO_UNIFICADO === true) &&
      parseCurrencyValue(firstNonEmptyValue(p.valorTotal, p['VALOR TOTAL'], p['VALOR DA VENDA'], pRaw['VALOR TOTAL'], pRaw['VALOR DA VENDA'])) === 0 &&
      !p.isCortesia && !p.CORTESIA && !pRaw.isCortesia && !pRaw.CORTESIA
    )
  );
  if (isSecondaryUnified) {
    return {
      total: 0,
      entrada: 0,
      restante: 0,
      totalFmt: '0,00',
      entradaFmt: '0,00',
      restanteFmt: '0,00',
      totalCurrency: formatCurrencyBr(0),
      entradaCurrency: formatCurrencyBr(0),
      restanteCurrency: formatCurrencyBr(0),
      subtotal: 0,
      subtotalFmt: '0,00',
      desconto: 0,
      descontoFmt: '0,00',
      descontoVoucher: 0,
      descontoVoucherFmt: '0,00',
      descontoTotal: 0,
      descontoTotalFmt: '0,00',
      descontoPercentual: 0,
      isCortesia: false,
      isVoucherFullDiscount: false,
      isFreeOrder: false,
      isSecondaryUnified: true
    };
  }

  // 1. Extração robusta do Total declarado em todos os aliases (pulando null, undefined e "")
  const rawTotal = firstNonEmptyValue(
    p.valorTotal,
    p['VALOR TOTAL'],
    p['VALOR DA VENDA'],
    p['VALOR_TOTAL'],
    p['Valor Total'],
    p['VALOR DO ORÇAMENTO'],
    p['VALOR'],
    p.totalVenda,
    pRaw.valorTotal,
    pRaw['VALOR TOTAL'],
    pRaw['VALOR DA VENDA'],
    pRaw['VALOR_TOTAL'],
    pRaw['Valor Total'],
    pRaw['VALOR'],
    safeS.valorTotal,
    safeS['VALOR TOTAL'],
    safeS['VALOR DA VENDA'],
    safeS['VALOR_TOTAL'],
    safeS['Valor Total'],
    safeS['VALOR'],
    safeSRaw.valorTotal,
    safeSRaw['VALOR TOTAL'],
    safeSRaw['VALOR DA VENDA'],
    safeSRaw['VALOR_TOTAL']
  );

  // 2. Extração da Entrada declarada
  const rawEntrada = firstNonEmptyValue(
    p.valorEntrada,
    p['VALOR ENTRADA'],
    p['VALOR_ENTRADA'],
    p['Valor Entrada'],
    p['SINAL'],
    p.sinal,
    p.entrada,
    pRaw.valorEntrada,
    pRaw['VALOR ENTRADA'],
    pRaw['VALOR_ENTRADA'],
    pRaw['SINAL'],
    safeS.valorEntrada,
    safeS['VALOR ENTRADA'],
    safeS['VALOR_ENTRADA'],
    safeS['Valor Entrada'],
    safeS['SINAL'],
    safeSRaw.valorEntrada,
    safeSRaw['VALOR ENTRADA']
  );

  // 3. Extração do Restante declarado
  const rawRestante = firstNonEmptyValue(
    p.restante,
    p['RESTANTE'],
    p['VALOR RESTANTE'],
    p['VALOR_RESTANTE'],
    p['Valor Restante'],
    p.saldo,
    pRaw.restante,
    pRaw['RESTANTE'],
    pRaw['VALOR RESTANTE'],
    safeS.restante,
    safeS['RESTANTE'],
    safeS['VALOR RESTANTE'],
    safeS['Valor Restante'],
    safeSRaw.restante,
    safeSRaw['RESTANTE']
  );

  let totalNum = parseCurrencyValue(rawTotal);
  let entradaNum = parseCurrencyValue(rawEntrada);
  let restanteNum = parseCurrencyValue(rawRestante);

  // 4. Soma de Itens do pedido (se existirem — nunca herda itens antigos de clientData)
  let rawItens = p.itens || pRaw.itens || safeS.itens || safeSRaw.itens || [];
  if (!Array.isArray(rawItens) || rawItens.length === 0) {
    const rawItensJson = p.ITENS_JSON || pRaw.ITENS_JSON || safeS.ITENS_JSON || safeSRaw.ITENS_JSON;
    if (typeof rawItensJson === 'string') {
      try { rawItens = JSON.parse(rawItensJson); } catch (e) {}
    }
  }

  let itensSum = 0;
  if (Array.isArray(rawItens) && rawItens.length > 0) {
    itensSum = rawItens.reduce((acc, it) => {
      if (!it) return acc;
      const preco = parseCurrencyValue(it.preco ?? it.valor ?? it.precoUnit ?? it.PRECO ?? it.VALOR ?? 0);
      const qtd = Number(it.qtd ?? it.quantidade ?? it.QTD) || 1;
      const tot = parseCurrencyValue(it.total ?? (preco * qtd));
      return acc + (tot > 0 ? tot : (preco * qtd));
    }, 0);
  }

  const valArmacao = parseCurrencyValue(firstNonEmptyValue(p.valorArmacao, pRaw['VALOR ARMAÇÃO'], pRaw['VALOR_ARMACAO'], safeS['VALOR ARMAÇÃO'], 0));
  const valLente = parseCurrencyValue(firstNonEmptyValue(p.valorLente, pRaw['VALOR LENTE'], pRaw['VALOR_LENTE'], safeS['VALOR LENTE'], 0));
  const armLenteSum = valArmacao + valLente;
  if (armLenteSum > itensSum) {
    itensSum = armLenteSum;
  }

  // 5. Soma de parcelas (se existirem — nunca herda parcelas antigas de clientData)
  let rawParcelas = p.parcelas || pRaw.parcelas || safeS.parcelas || safeSRaw.parcelas || [];
  if (!Array.isArray(rawParcelas) || rawParcelas.length === 0) {
    const rawParcJson = p.PARCELAS_JSON || pRaw.PARCELAS_JSON || safeS.PARCELAS_JSON || safeSRaw.PARCELAS_JSON;
    if (typeof rawParcJson === 'string') {
      try { rawParcelas = JSON.parse(rawParcJson); } catch (e) {}
    }
  }

  let parcelasSum = 0;
  if (Array.isArray(rawParcelas) && rawParcelas.length > 0) {
    parcelasSum = rawParcelas.reduce((acc, parc) => {
      return acc + parseCurrencyValue(parc?.valor ?? parc?.VALOR ?? 0);
    }, 0);
  }

  // 6. Detecção de forma de pagamento exclusiva Boleto/Carnê
  const formasPgto = String(
    firstNonEmptyValue(
      p.formasPagamento,
      p['FORMAS_PAGAMENTO'],
      p['FORMA_PAGTO'],
      p['FORMA DE PAGAMENTO'],
      pRaw['FORMAS_PAGAMENTO'],
      pRaw['FORMA_PAGTO'],
      safeS['FORMAS_PAGAMENTO'],
      safeS['FORMA_PAGTO'],
      ''
    ) || ''
  ).toLowerCase();
  const isBoletoDeclared = formasPgto.includes('boleto') || formasPgto.includes('carnê') || formasPgto.includes('carne');
  const isCombinarDeclared = formasPgto.includes('combinar') || formasPgto.includes('na retirada');
  const isApenasBoleto =
    isBoletoDeclared &&
    !formasPgto.includes('dinheiro') &&
    !formasPgto.includes('pix') &&
    !formasPgto.includes('débito') &&
    !formasPgto.includes('debito') &&
    !formasPgto.includes('crédito') &&
    !formasPgto.includes('credito') &&
    !formasPgto.includes('entrada') &&
    !formasPgto.includes('sinal');
  const isApenasCombinar =
    isCombinarDeclared &&
    !formasPgto.includes('dinheiro') &&
    !formasPgto.includes('pix') &&
    !formasPgto.includes('débito') &&
    !formasPgto.includes('debito') &&
    !formasPgto.includes('crédito') &&
    !formasPgto.includes('credito') &&
    !formasPgto.includes('entrada') &&
    !formasPgto.includes('sinal');

  // 6.1 Detecção de Cortesia (100% de desconto) e Descontos do Produto / Voucher (nunca herda de clientData)
  const rawSubtotal = firstNonEmptyValue(
    p.subtotal, p['SUBTOTAL'], p['Subtotal'],
    pRaw.subtotal, pRaw['SUBTOTAL'],
    safeS.subtotal, safeS['SUBTOTAL'],
    safeSRaw.subtotal, safeSRaw['SUBTOTAL']
  );
  const rawDescontoManual = firstNonEmptyValue(
    p.desconto, p['DESCONTO'], p['valorDesconto'], p['VALOR_DESCONTO'],
    pRaw.desconto, pRaw['DESCONTO'], pRaw['valorDesconto'],
    safeS.desconto, safeS['DESCONTO'], safeS['valorDesconto'],
    safeSRaw.desconto, safeSRaw['DESCONTO']
  );
  const rawDescontoVoucher = firstNonEmptyValue(
    p.descontoVoucher, p['DESCONTO_VOUCHER'],
    pRaw.descontoVoucher, pRaw['DESCONTO_VOUCHER'],
    safeS.descontoVoucher, safeS['DESCONTO_VOUCHER'],
    safeSRaw.descontoVoucher, safeSRaw['DESCONTO_VOUCHER']
  );
  const rawDescontoPercentual = firstNonEmptyValue(
    p.descontoPercentual, p['DESCONTO_PERCENTUAL'],
    pRaw.descontoPercentual, pRaw['DESCONTO_PERCENTUAL'],
    safeS.descontoPercentual, safeS['DESCONTO_PERCENTUAL'],
    safeSRaw.descontoPercentual, safeSRaw['DESCONTO_PERCENTUAL'],
    0
  );

  const subtotalDeclared = parseCurrencyValue(rawSubtotal);
  let descontoManualNum = parseCurrencyValue(rawDescontoManual);
  let descontoVoucherNum = parseCurrencyValue(rawDescontoVoucher);
  const descontoPercentualNum = parseCurrencyValue(rawDescontoPercentual);
  let descontoTotalNum = +(descontoManualNum + descontoVoucherNum).toFixed(2);

  const explicitCortesiaFlag = Boolean(
    p.isCortesia === true || p.CORTESIA === true || String(p.CORTESIA || '').toLowerCase() === 'sim' ||
    pRaw.isCortesia === true || pRaw.CORTESIA === true || String(pRaw.CORTESIA || '').toLowerCase() === 'sim' ||
    safeS.isCortesia === true || safeS.CORTESIA === true || String(safeS.CORTESIA || '').toLowerCase() === 'sim' ||
    safeSRaw.isCortesia === true || safeSRaw.CORTESIA === true || String(safeSRaw.CORTESIA || '').toLowerCase() === 'sim' ||
    formasPgto.includes('cortesia')
  );

  const rawVoucherCode = String(
    firstNonEmptyValue(
      p.voucher, p['VOUCHER'], pRaw.voucher, pRaw['VOUCHER'],
      safeS.voucher, safeS['VOUCHER'], safeSRaw.voucher, safeSRaw['VOUCHER'],
      ''
    ) || ''
  ).trim();
  const hasVoucherCode = Boolean(rawVoucherCode);

  const baseGrossForCortesia = Math.max(subtotalDeclared, itensSum);
  const isFullDiscountZero =
    totalNum <= 0 &&
    entradaNum <= 0 &&
    restanteNum <= 0 &&
    (
      descontoPercentualNum >= 100 ||
      (descontoTotalNum > 0 && baseGrossForCortesia > 0 && descontoTotalNum >= baseGrossForCortesia - 0.05) ||
      (hasVoucherCode && formasPgto.includes('voucher'))
    );

  const isVoucherFullDiscount = Boolean(
    !explicitCortesiaFlag &&
    isFullDiscountZero &&
    (
      (descontoVoucherNum > 0 && (baseGrossForCortesia <= 0 || descontoVoucherNum >= baseGrossForCortesia - 0.05 || descontoVoucherNum >= descontoManualNum)) ||
      (hasVoucherCode && formasPgto.includes('voucher'))
    )
  );

  const isCortesia = explicitCortesiaFlag || (isFullDiscountZero && !isVoucherFullDiscount);

  // ─── REGRAS MATEMÁTICAS INQUEBRÁVEIS ─────────────────────────────
  // 0. Se for Cortesia ou Voucher 100%, TODOS os valores a cobrar da OS ficam rigorosamente R$ 0,00
  if (isCortesia || isVoucherFullDiscount) {
    totalNum = 0;
    entradaNum = 0;
    restanteNum = 0;
    if (isCortesia) {
      descontoVoucherNum = 0;
      descontoManualNum = baseGrossForCortesia > 0 ? baseGrossForCortesia : descontoManualNum;
      descontoTotalNum = descontoManualNum;
    } else if (descontoTotalNum <= 0 && baseGrossForCortesia > 0) {
      descontoVoucherNum = baseGrossForCortesia;
      descontoTotalNum = baseGrossForCortesia;
    } else if (baseGrossForCortesia > 0 && descontoTotalNum < baseGrossForCortesia) {
      descontoTotalNum = baseGrossForCortesia;
      descontoVoucherNum = baseGrossForCortesia;
    }
  } else {
    // A. Se o total está zerado ou menor que a soma de Entrada + Restante:
    const entradaPlusRestante = entradaNum + restanteNum;
    if (totalNum <= 0) {
      if (entradaPlusRestante > 0) {
        totalNum = entradaPlusRestante;
      } else if (itensSum > 0) {
        totalNum = Math.max(0, +(itensSum - descontoTotalNum).toFixed(2));
      } else if (parcelasSum > 0) {
        totalNum = parcelasSum;
      }
    } else if (entradaPlusRestante > totalNum + 0.01 && descontoTotalNum <= 0) {
      // Se não há desconto explícito e entrada + restante superam o total digitado, o total real é a soma de ambos
      totalNum = entradaPlusRestante;
    }

    // B. Se temos Total positivo:
    if (totalNum > 0) {
      // Se não há restante nem entrada especificados:
      if (entradaNum <= 0 && restanteNum <= 0) {
        if (isApenasBoleto || isApenasCombinar || (isBoletoDeclared && parcelasSum >= totalNum - 0.05)) {
          restanteNum = totalNum;
          entradaNum = 0;
        } else {
          // Venda à vista padrão: tudo é entrada/pago
          entradaNum = totalNum;
          restanteNum = 0;
        }
      } else if (entradaNum > 0 && restanteNum <= 0) {
        // Se há entrada e não há restante:
        if (totalNum > entradaNum + 0.01) {
          // Se há parcelas ou é a prazo, o restante é a diferença
          if (parcelasSum > 0 || formasPgto.includes('boleto') || formasPgto.includes('combinar') || formasPgto.includes('retirada') || formasPgto.includes('restante') || formasPgto.includes('prazo')) {
            restanteNum = Math.max(0, +(totalNum - entradaNum).toFixed(2));
          } else if (Math.abs(itensSum - entradaNum) < 0.05 && descontoTotalNum <= 0) {
            // Os itens somam o mesmo que a entrada: total é a entrada
            totalNum = entradaNum;
            restanteNum = 0;
          } else {
            restanteNum = Math.max(0, +(totalNum - entradaNum).toFixed(2));
          }
        } else if (totalNum < entradaNum) {
          if (descontoTotalNum > 0) {
            // Desconto aplicado reduziu o total abaixo da entrada anterior: limita a entrada ao novo total
            entradaNum = totalNum;
            restanteNum = 0;
          } else {
            totalNum = entradaNum;
            restanteNum = 0;
          }
        }
      } else if (restanteNum > 0 && entradaNum <= 0) {
        // Se há restante e entrada não foi informada:
        if (totalNum > restanteNum + 0.01) {
          entradaNum = Math.max(0, +(totalNum - restanteNum).toFixed(2));
        } else {
          // Restante cobre o total todo
          entradaNum = 0;
        }
      } else if (entradaNum > 0 && restanteNum > 0) {
        // Ambos informados: garantir consistência
        if (Math.abs(totalNum - (entradaNum + restanteNum)) > 0.01) {
          totalNum = +(entradaNum + restanteNum).toFixed(2);
        }
      }
    }

    // C. Invariante final absoluta: Total = Entrada + Restante
    if (totalNum <= 0 && (entradaNum > 0 || restanteNum > 0)) {
      totalNum = +(entradaNum + restanteNum).toFixed(2);
    }
  }

  // Se não houve desconto explícito, mas a soma dos itens é maior que o total cobrado e há subtotal declarado:
  if (descontoTotalNum <= 0 && subtotalDeclared > totalNum + 0.01) {
    descontoManualNum = +(subtotalDeclared - totalNum).toFixed(2);
    descontoTotalNum = descontoManualNum;
  }

  const effectiveSubtotal = descontoTotalNum > 0
    ? Math.max(subtotalDeclared, itensSum, +(totalNum + descontoTotalNum).toFixed(2))
    : (subtotalDeclared > 0 ? subtotalDeclared : (itensSum > 0 ? itensSum : totalNum));
  const effectiveDescontoPercentual = (isCortesia || isVoucherFullDiscount)
    ? 100
    : (descontoPercentualNum > 0
        ? descontoPercentualNum
        : (effectiveSubtotal > 0 && descontoTotalNum > 0
            ? Math.round((descontoTotalNum / effectiveSubtotal) * 10000) / 100
            : 0));

  return {
    total: totalNum,
    entrada: entradaNum,
    restante: restanteNum,
    totalFmt: formatMoneyBr(totalNum),
    entradaFmt: formatMoneyBr(entradaNum),
    restanteFmt: formatMoneyBr(restanteNum),
    totalCurrency: formatCurrencyBr(totalNum),
    entradaCurrency: formatCurrencyBr(entradaNum),
    restanteCurrency: formatCurrencyBr(restanteNum),
    subtotal: effectiveSubtotal,
    subtotalFmt: formatMoneyBr(effectiveSubtotal),
    desconto: descontoManualNum,
    descontoFmt: formatMoneyBr(descontoManualNum),
    descontoVoucher: descontoVoucherNum > 0 ? descontoVoucherNum : (isVoucherFullDiscount ? descontoTotalNum : 0),
    descontoVoucherFmt: formatMoneyBr(descontoVoucherNum > 0 ? descontoVoucherNum : (isVoucherFullDiscount ? descontoTotalNum : 0)),
    descontoTotal: descontoTotalNum,
    descontoTotalFmt: formatMoneyBr(descontoTotalNum),
    descontoPercentual: effectiveDescontoPercentual,
    isCortesia,
    isVoucherFullDiscount,
    isFreeOrder: isCortesia || isVoucherFullDiscount || (totalNum <= 0 && entradaNum <= 0 && restanteNum <= 0),
    hasEntrada: entradaNum > 0,
    hasRestante: restanteNum > 0
  };
};

/**
 * 🛡️ Blindagem contra erro de virada de ano no 1º Vencimento de boletos (ex.: venda em Dez/2026 com 1º vencimento digitado como Jan/2026 -> corrige automaticamente para Jan/2027).
 * Só ajusta quando a data digitada cai no mesmo ano da venda porém em mês/data anterior (> 15 dias antes da venda).
 */
export const ensureFutureInstallmentDueDate = (dueDateInput, referenceSaleDateInput) => {
  const dueIso = normalizeInstallmentDateIso(dueDateInput);
  const saleIso = normalizeInstallmentDateIso(referenceSaleDateInput) || (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  })();

  if (!dueIso || !/^\d{4}-\d{2}-\d{2}$/.test(dueIso)) {
    return { adjusted: false, dateIso: String(dueDateInput || ''), originalDateIso: String(dueDateInput || '') };
  }
  if (!saleIso || !/^\d{4}-\d{2}-\d{2}$/.test(saleIso)) {
    return { adjusted: false, dateIso: dueIso, originalDateIso: dueIso };
  }

  const [dy, dm, dd] = dueIso.split('-').map(Number);
  const [sy, sm, sd] = saleIso.split('-').map(Number);

  const dueDt = new Date(dy, dm - 1, dd);
  const saleDt = new Date(sy, sm - 1, sd);
  const diffDays = Math.round((saleDt.getTime() - dueDt.getTime()) / 86400000);

  // Se o operador digitou um vencimento no mesmo ano (ou anterior) mais de 15 dias ANTES da data da venda (ex: venda 01/12/2026, digitou 25/01/2026)
  if (dy <= sy && diffDays > 15) {
    let targetYear = sy;
    if (dm < sm || (dm === sm && dd < sd)) {
      targetYear = sy + 1;
    }
    const maxDayInMonth = new Date(targetYear, dm, 0).getDate();
    const safeDay = Math.min(dd, maxDayInMonth);
    const adjustedIso = `${targetYear}-${String(dm).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    return {
      adjusted: adjustedIso !== dueIso,
      dateIso: adjustedIso,
      originalDateIso: dueIso,
      newYear: targetYear
    };
  }

  return { adjusted: false, dateIso: dueIso, originalDateIso: dueIso, newYear: dy };
};

/**
 * Normaliza qualquer formato de data (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, Date, Serial Excel) para ISO YYYY-MM-DD
 */
export const normalizeInstallmentDateIso = (raw) => {
  if (raw === null || raw === undefined || raw === '') return '';
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return '';
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && raw > 30000 && raw < 60000) {
    const dt = new Date((raw - 25569) * 86400 * 1000);
    if (!isNaN(dt.getTime())) {
      return dt.toISOString().split('T')[0];
    }
  }
  const str = String(raw).trim();
  if (!str || str === '—' || str === '-') return '';

  const datePart = str.split(/[T\s]/)[0];

  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return datePart;
  }

  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(datePart)) {
    const [d, m, y] = datePart.split('/');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(datePart)) {
    const [d, m, y] = datePart.split('-');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return '';
};

/**
 * Formata qualquer data para o padrão brasileiro DD/MM/AAAA
 */
export const formatInstallmentDateBr = (raw) => {
  const iso = normalizeInstallmentDateIso(raw);
  if (!iso) return String(raw || '—');
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

/**
 * Extrai o número da OS de uma linha financeira ou de venda
 */
export const extractOSFromRow = (row) => {
  if (!row || typeof row !== 'object') return '';
  const direct =
    row.VENDA_OS ||
    row.venda_os ||
    row.OS ||
    row.os ||
    row['OS DA VENDA'] ||
    row['Nº DA OS'] ||
    row.NUMERO_OS ||
    row.osNumero ||
    '';
  if (direct && String(direct).trim() !== '' && String(direct).trim() !== '—') {
    return String(direct).trim().replace(/^#/, '');
  }
  const doc = String(row.DOCUMENTO || row.documento || '');
  const desc = String(row.DESCRICAO || row.descricao || '');
  const obs = String(row.OBSERVACOES || row.observacoes || '');
  const combined = `${doc} ${desc} ${obs}`;
  const match = combined.match(/OS\s*#?\s*([A-Z]{2,4}-\d+|\d+)/i);
  if (match && match[1]) {
    return match[1].toUpperCase();
  }
  return '';
};

/**
 * Extrai o nome do cliente de um registro financeiro, cruzando com clientsData e salesData quando necessário
 */
export const resolveInstallmentClientName = (item, clientsData = [], salesData = []) => {
  if (!item || typeof item !== 'object') return 'Cliente não identificado';
  const direct = (
    item.CLIENTE ||
    item.cliente ||
    item['NOME DO CLIENTE'] ||
    item['NOME CLIENTE'] ||
    item.NOME ||
    item.nome ||
    item['Nome Completo'] ||
    item.PAGADOR ||
    item.PAGADOR_NOME ||
    item.BOLETO_PAGADOR_NOME ||
    item.TITULAR_PARCELA ||
    item.TITULAR ||
    item.PACIENTE ||
    item.RESPONSAVEL_NOME ||
    item.RESPONSAVEL ||
    item['Responsável Nome'] ||
    item['Responsável Legal'] ||
    item.DOCUMENTO ||
    ''
  ).toString().trim();

  if (direct && direct !== '—' && direct !== '-') {
    return direct;
  }

  if (Array.isArray(clientsData) && clientsData.length > 0) {
    const matchedClient = clientsData.find(c => isSameClient(c, item));
    if (matchedClient) {
      const cName = (matchedClient['Nome Completo'] || matchedClient.NOME || matchedClient.CLIENTE || '').toString().trim();
      if (cName) return cName;
    }
  }

  const osNum = extractOSFromRow(item);
  if (osNum && Array.isArray(salesData) && salesData.length > 0) {
    const cleanTarget = osNum.toLowerCase().replace(/^os-?/i, '');
    const matchedSale = salesData.find(s => {
      const sOs = extractOSFromRow(s).toLowerCase().replace(/^os-?/i, '');
      return sOs && sOs === cleanTarget;
    });
    if (matchedSale) {
      const sName = (
        matchedSale['NOME CLIENTE'] ||
        matchedSale['NOME DO CLIENTE'] ||
        matchedSale.CLIENTE ||
        matchedSale.NOME ||
        matchedSale['Nome Completo'] ||
        ''
      ).toString().trim();
      if (sName) return sName;
    }
  }

  return 'Cliente não identificado';
};

/**
 * Filtra parcelas (CONTAS_RECEBER ou CONTAS_PAGAR) por datas personalizadas, períodos rápidos, status e busca por cliente/OS
 */
export const filterInstallmentsByDateRange = (rows = [], filterConfig = {}, referenceTodayIso = null) => {
  if (!Array.isArray(rows)) return [];
  const {
    period = '',
    periodMode = 'ALL',
    startDate = '',
    endDate = '',
    dateField = 'VENCIMENTO', // 'VENCIMENTO' | 'PAGAMENTO' | 'CADASTRO'
    statusFilter = 'ALL',     // 'ALL'/'TODOS' | 'PENDING'/'PENDENTE' | 'OVERDUE'/'VENCIDO' | 'PAID'/'RECEBIDO'/'PAGO'
    osQuery = '',
    searchQuery = '',
    clientsData = [],
    salesData = []
  } = filterConfig || {};

  const effectivePeriod = (period || periodMode || 'ALL').toUpperCase();
  const effectiveStatus = (statusFilter || 'ALL').toUpperCase();
  const todayIso = referenceTodayIso || new Date().toISOString().split('T')[0];

  const getRowTargetDateIso = (row) => {
    if (!row) return '';
    if (dateField === 'PAGAMENTO') {
      const rawPag =
        row.DATA_RECEBIMENTO ||
        row['DATA RECEBIMENTO'] ||
        row.data_recebimento ||
        row.DATA_PAGAMENTO ||
        row['DATA PAGAMENTO'] ||
        row.data_pagamento ||
        row.RECEBIMENTO ||
        row.PAGAMENTO ||
        '';
      return normalizeInstallmentDateIso(rawPag);
    }
    if (dateField === 'CADASTRO') {
      const rawCad =
        row.DATA_CADASTRO ||
        row.data_cadastro ||
        row.DATA_REPARCELAMENTO ||
        row['DATA DO CADASTRAMENTO'] ||
        row['DATA DA VENDA'] ||
        row['DATA  DA VENDA'] ||
        row.DATA ||
        '';
      return normalizeInstallmentDateIso(rawCad);
    }
    const rawVenc =
      row.DATA_VENCIMENTO ||
      row['DATA VENCIMENTO'] ||
      row.data_vencimento ||
      row.VENCIMENTO ||
      row.vencimento ||
      row['Data de Vencimento'] ||
      '';
    return normalizeInstallmentDateIso(rawVenc);
  };

  let minIso = '';
  let maxIso = '';

  const cleanStart = normalizeInstallmentDateIso(startDate);
  const cleanEnd = normalizeInstallmentDateIso(endDate);
  const isPresetPeriod = [
    'HOJE', 'TODAY',
    'PROXIMOS_7_DIAS', 'NEXT_7_DAYS', 'SEMANA',
    'MES_ATUAL', 'THIS_MONTH', 'MES',
    'PROXIMO_MES', 'NEXT_MONTH',
    'VENCIDAS', 'OVERDUE'
  ].includes(effectivePeriod);

  if (effectivePeriod === 'HOJE' || effectivePeriod === 'TODAY') {
    minIso = todayIso;
    maxIso = todayIso;
  } else if (effectivePeriod === 'PROXIMOS_7_DIAS' || effectivePeriod === 'NEXT_7_DAYS' || effectivePeriod === 'SEMANA') {
    minIso = todayIso;
    const [y, m, d] = todayIso.split('-').map(Number);
    const next7 = new Date(y, m - 1, d + 7);
    maxIso = normalizeInstallmentDateIso(next7);
  } else if (effectivePeriod === 'MES_ATUAL' || effectivePeriod === 'THIS_MONTH' || effectivePeriod === 'MES') {
    const [y, m] = todayIso.split('-');
    minIso = `${y}-${m}-01`;
    const lastDay = new Date(Number(y), Number(m), 0).getDate();
    maxIso = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
  } else if (effectivePeriod === 'PROXIMO_MES' || effectivePeriod === 'NEXT_MONTH') {
    const [y, m] = todayIso.split('-').map(Number);
    const nextMonthDate = new Date(y, m, 1);
    const ny = nextMonthDate.getFullYear();
    const nm = String(nextMonthDate.getMonth() + 1).padStart(2, '0');
    const lastDay = new Date(ny, nextMonthDate.getMonth() + 1, 0).getDate();
    minIso = `${ny}-${nm}-01`;
    maxIso = `${ny}-${nm}-${String(lastDay).padStart(2, '0')}`;
  } else if (!isPresetPeriod && (effectivePeriod === 'PERSONALIZADO' || effectivePeriod === 'CUSTOM' || cleanStart || cleanEnd)) {
    if (cleanStart && cleanEnd) {
      if (cleanStart <= cleanEnd) {
        minIso = cleanStart;
        maxIso = cleanEnd;
      } else {
        minIso = cleanEnd;
        maxIso = cleanStart;
      }
    } else if (cleanStart) {
      minIso = cleanStart;
    } else if (cleanEnd) {
      maxIso = cleanEnd;
    }
  }

  const q = String(searchQuery || '').trim().toLowerCase();
  const qOs = String(osQuery || '').replace(/^#/, '').trim().toLowerCase();

  return rows.filter(row => {
    if (!row || typeof row !== 'object') return false;

    const stRaw = String(row.STATUS || row.status || 'Pendente').trim().toLowerCase();
    const isPaid = ['recebido', 'pago', 'liquidado'].includes(stRaw);
    const isCanceled = ['cancelado', 'cancelada', 'reparcelado', 'substituido'].includes(stRaw);

    const rowVencIso = normalizeInstallmentDateIso(
      row.DATA_VENCIMENTO || row['DATA VENCIMENTO'] || row.data_vencimento || row.VENCIMENTO || row.vencimento || ''
    );
    const isOverdue =
      !isPaid &&
      !isCanceled &&
      ((rowVencIso && rowVencIso <= todayIso) ||
        stRaw === 'atrasado' ||
        stRaw === 'inadimplente' ||
        stRaw === 'vencido');

    // 1. Filtro de Status
    if (effectiveStatus === 'RECEBIDO' || effectiveStatus === 'PAGO' || effectiveStatus === 'PAID') {
      if (!isPaid) return false;
    } else if (effectiveStatus === 'PENDENTE' || effectiveStatus === 'PENDING') {
      if (isPaid || isCanceled) return false;
    } else if (effectiveStatus === 'VENCIDO' || effectiveStatus === 'VENCIDAS' || effectiveStatus === 'OVERDUE') {
      if (!isOverdue) return false;
    }

    // Se o período rápido for VENCIDAS / OVERDUE, exige estar vencida/não paga
    if (effectivePeriod === 'VENCIDAS' || effectivePeriod === 'OVERDUE') {
      if (!isOverdue) return false;
    }

    // 2. Filtro por intervalo de datas
    // Se houver busca ativa por cliente/texto/OS, não corta parcelas por períodos predefinidos (ex: Mês Atual),
    // garantindo que TODAS as parcelas do cliente (passadas e futuras) apareçam na Gestão Financeira.
    const hasSearch = Boolean(q || qOs);
    const applyDateFilter = hasSearch
      ? (effectivePeriod === 'PERSONALIZADO' || effectivePeriod === 'CUSTOM') && Boolean(cleanStart || cleanEnd)
      : Boolean(minIso || maxIso);

    if (applyDateFilter) {
      const targetIso = getRowTargetDateIso(row);
      if (!targetIso) return false;
      if (minIso && targetIso < minIso) return false;
      if (maxIso && targetIso > maxIso) return false;
    }

    // 3. Filtro por OS específica
    if (qOs) {
      const rowOs = extractOSFromRow(row).toLowerCase();
      if (!rowOs.includes(qOs)) return false;
    }

    // 4. Filtro por texto (Cliente direto ou resolvido via cadastro/OS, Responsável, OS, CPF, Descrição, Fornecedor)
    if (q) {
      const rawClientStr = String(row.CLIENTE || row.cliente || row.NOME || row['NOME DO CLIENTE'] || row['NOME CLIENTE'] || '').toLowerCase();
      const resolvedClientStr =
        (Array.isArray(clientsData) && clientsData.length > 0) || (Array.isArray(salesData) && salesData.length > 0)
          ? resolveInstallmentClientName(row, clientsData, salesData).toLowerCase()
          : '';
      const respStr = String(row.RESPONSAVEL || row.responsavel || row.NOME_RESPONSAVEL || '').toLowerCase();
      const osStr = extractOSFromRow(row).toLowerCase();
      const descStr = String(row.DESCRICAO || row.descricao || row.DOCUMENTO || row.documento || '').toLowerCase();
      const cpfStr = String(row.CLIENTE_CPF || row.CPF || row.cpf || '').toLowerCase();
      const cleanCpfDigits = cpfStr.replace(/\D/g, '');
      const cleanQDigits = q.replace(/\D/g, '');
      const fornStr = String(row.FORNECEDOR || row.fornecedor || '').toLowerCase();
      const matchesCpf = cleanQDigits.length >= 3 && cleanCpfDigits.includes(cleanQDigits);

      if (
        !rawClientStr.includes(q) &&
        !resolvedClientStr.includes(q) &&
        !respStr.includes(q) &&
        !osStr.includes(q) &&
        !descStr.includes(q) &&
        !cpfStr.includes(q) &&
        !matchesCpf &&
        !fornStr.includes(q)
      ) {
        return false;
      }
    }

    return true;
  });
};

/**
 * Constrói os alertas de parcelas/contas vencidas garantindo referência explícita ao nome do cliente
 */
export const buildOverdueInstallmentAlerts = (
  receberData = [],
  pagarData = [],
  clientsData = [],
  salesData = [],
  referenceTodayIso = null
) => {
  const todayStr = referenceTodayIso || new Date().toISOString().split('T')[0];
  const list = [];

  const calcDaysDiff = (isoDate) => {
    if (!isoDate) return 0;
    const [ty, tm, td] = todayStr.split('-').map(Number);
    const [vy, vm, vd] = isoDate.split('-').map(Number);
    const tDate = new Date(ty, tm - 1, td);
    const vDate = new Date(vy, vm - 1, vd);
    return Math.max(0, Math.round((tDate.getTime() - vDate.getTime()) / (1000 * 60 * 60 * 24)));
  };

  if (Array.isArray(receberData)) {
    receberData.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const st = String(item.STATUS || item.status || 'Pendente').trim();
      const stLower = st.toLowerCase();
      if (['recebido', 'pago', 'liquidado', 'cancelado', 'cancelada', 'reparcelado'].includes(stLower)) return;

      const rawDt =
        item.DATA_VENCIMENTO ||
        item['DATA VENCIMENTO'] ||
        item.data_vencimento ||
        item.VENCIMENTO ||
        item.vencimento ||
        '';
      const isoDt = normalizeInstallmentDateIso(rawDt);
      const isMarkedOverdue = stLower === 'atrasado' || stLower === 'inadimplente' || stLower === 'vencido';

      if ((isoDt && isoDt <= todayStr) || (!isoDt && isMarkedOverdue)) {
        const clienteNome = resolveInstallmentClientName(item, clientsData, salesData);
        const osNumero = extractOSFromRow(item);
        const rawDesc = item.DESCRICAO || item.descricao || item.DOCUMENTO || item.documento || 'Parcela / Boleto';
        const valor = parseCurrencyValue(item.VALOR || item.valor || item['VALOR PARCELA']);
        const diasAtraso = isoDt ? calcDaysDiff(isoDt) : 0;
        const isDueToday = isoDt === todayStr;

        const matchParc =
          String(rawDesc).match(/(?:parcela|boleto)\s*(\d+\s*\/\s*\d+)/i) ||
          String(item.DOCUMENTO || '').match(/(\d+\s*\/\s*\d+)/);
        const parcelaCurta = item.PARCELA || (matchParc ? matchParc[1].replace(/\s+/g, '') : '');

        const descricaoComCliente = osNumero
          ? `${clienteNome} — OS #${osNumero}${parcelaCurta ? ` (Parcela ${parcelaCurta})` : ''} · ${rawDesc}`
          : `${clienteNome} — ${rawDesc}`;

        list.push({
          type: 'Receber',
          cliente: clienteNome,
          clienteNome,
          clientId: item.CLIENTE_ID || item.cliente_id || '',
          clientCpf: item.CLIENTE_CPF || item.CPF || item.cpf || '',
          osNumero,
          parcela: parcelaCurta,
          descricaoOriginal: rawDesc,
          descricao: descricaoComCliente,
          valor,
          vencimento: isoDt || String(rawDt),
          vencimentoBr: isoDt ? formatInstallmentDateBr(isoDt) : String(rawDt || '—'),
          diasAtraso,
          isDueToday,
          rawItem: item
        });
      }
    });
  }

  if (Array.isArray(pagarData)) {
    pagarData.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const st = String(item.STATUS || item.status || 'Pendente').trim();
      const stLower = st.toLowerCase();
      if (['pago', 'liquidado', 'recebido', 'cancelado', 'cancelada'].includes(stLower)) return;

      const rawDt =
        item.DATA_VENCIMENTO ||
        item['DATA VENCIMENTO'] ||
        item.data_vencimento ||
        item.VENCIMENTO ||
        item.vencimento ||
        '';
      const isoDt = normalizeInstallmentDateIso(rawDt);
      const isMarkedOverdue = stLower === 'atrasado' || stLower === 'vencido';

      if ((isoDt && isoDt <= todayStr) || (!isoDt && isMarkedOverdue)) {
        const fornecedor = (item.FORNECEDOR || item.fornecedor || item.FAVORECIDO || '').toString().trim();
        const rawDesc = item.DESCRICAO || item.descricao || 'Despesa';
        const valor = parseCurrencyValue(item.VALOR || item.valor);
        const diasAtraso = isoDt ? calcDaysDiff(isoDt) : 0;
        const isDueToday = isoDt === todayStr;

        list.push({
          type: 'Pagar',
          cliente: fornecedor || rawDesc,
          clienteNome: fornecedor || rawDesc,
          osNumero: '',
          parcela: '',
          descricaoOriginal: rawDesc,
          descricao: fornecedor ? `${fornecedor} — ${rawDesc}` : rawDesc,
          valor,
          vencimento: isoDt || String(rawDt),
          vencimentoBr: isoDt ? formatInstallmentDateBr(isoDt) : String(rawDt || '—'),
          diasAtraso,
          isDueToday,
          rawItem: item
        });
      }
    });
  }

  return list.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'Receber' ? -1 : 1;
    return String(a.vencimento || '').localeCompare(String(b.vencimento || ''));
  });
};

/**
 * Gera o cronograma de novas parcelas com distribuição exata de centavos
 */
export const generateInstallmentSchedule = ({
  totalAmount = 0,
  count = 1,
  firstDueDateIso = '',
  intervalType = '30_DIAS' // '30_DIAS' | 'MESMO_DIA_MES' | 'MONTHLY' | '15_DIAS' | 'DAYS_15' | '7_DIAS' | 'WEEKLY'
}) => {
  const numParcelas = Math.max(1, Math.min(36, parseInt(count, 10) || 1));
  const cleanTotal = Math.max(0, Math.round(parseCurrencyValue(totalAmount) * 100) / 100);

  let baseIso = normalizeInstallmentDateIso(firstDueDateIso);
  if (!baseIso) {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    baseIso = normalizeInstallmentDateIso(d);
  }

  const [baseY, baseM, baseD] = baseIso.split('-').map(Number);
  const baseValueCents = Math.floor((cleanTotal * 100) / numParcelas);
  const remainderCents = Math.round(cleanTotal * 100) - baseValueCents * numParcelas;

  const schedule = [];
  for (let i = 0; i < numParcelas; i++) {
    const cents = i === numParcelas - 1 ? baseValueCents + remainderCents : baseValueCents;
    const valNum = cents / 100;

    let dueIso = baseIso;
    if (i > 0) {
      if (intervalType === 'MESMO_DIA_MES' || intervalType === 'MONTHLY') {
        const targetMonthIndex = baseM - 1 + i;
        const targetYear = baseY + Math.floor(targetMonthIndex / 12);
        const targetMonth = (targetMonthIndex % 12) + 1;
        const maxDayInMonth = new Date(targetYear, targetMonth, 0).getDate();
        const clampedDay = Math.min(baseD, maxDayInMonth);
        dueIso = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
      } else {
        const stepDays =
          intervalType === '15_DIAS' || intervalType === 'DAYS_15'
            ? 15
            : intervalType === '7_DIAS' || intervalType === 'WEEKLY'
            ? 7
            : 30;
        const dt = new Date(baseY, baseM - 1, baseD + stepDays * i);
        dueIso = normalizeInstallmentDateIso(dt);
      }
    }

    schedule.push({
      numero: i + 1,
      totalParcelas: numParcelas,
      parcelaLabel: `${i + 1}/${numParcelas}`,
      valor: formatMoneyBr(valNum),
      valorNum: valNum,
      vencimento: dueIso,
      vencimentoBr: formatInstallmentDateBr(dueIso)
    });
  }

  return schedule;
};

/**
 * Constrói o pacote completo de dados para efetivar o Reparcelamento referente à OS no ERP
 */
export const buildReparcelamentoOSPayload = ({
  osNumber = '',
  osNumero = '',
  clientName = '',
  responsibleName = '',
  responsavel = '',
  clientId = '',
  clientCpf = '',
  unit = '',
  unidade = 'Central',
  selectedPendingRows = null,
  selectedOldRows = null,
  entradaValor = 0,
  entradaMeioPagamento = 'Dinheiro',
  descontoValor = 0,
  acrescimoValor = 0,
  meioPagamento = 'Boleto',
  meioPagamentoParcelas = '',
  schedule = [],
  dataAcordoIso = '',
  referenceTodayIso = '',
  observacoes = '',
  observacaoRenegociacao = '',
  operador = 'ERP'
}) => {
  const effectiveOS = osNumber || osNumero || '';
  const cleanOS = String(effectiveOS).trim().replace(/^#/, '').toUpperCase() || 'AVULSO';
  const cleanClient = String(clientName || 'Cliente').trim();
  const cleanResponsible = String(responsibleName || responsavel || '').trim();
  const rawMeio = meioPagamentoParcelas || meioPagamento || 'Boleto';
  const cleanMeio = /carn[eê]|boleto/i.test(String(rawMeio)) ? 'Boleto' : String(rawMeio);
  const effectiveUnit = unit || unidade || 'Central';
  const effectiveObs = observacoes || observacaoRenegociacao || '';
  const effectiveOldRows = Array.isArray(selectedPendingRows)
    ? selectedPendingRows
    : Array.isArray(selectedOldRows)
    ? selectedOldRows
    : [];

  const todayIso =
    normalizeInstallmentDateIso(dataAcordoIso || referenceTodayIso) || new Date().toISOString().split('T')[0];
  const todayBr = formatInstallmentDateBr(todayIso);

  const saldoOriginal = effectiveOldRows.reduce(
    (acc, r) => acc + parseCurrencyValue(r.VALOR || r.valor || r['VALOR PARCELA'] || 0),
    0
  );
  const entNum = Math.max(0, parseCurrencyValue(entradaValor));
  const descNum = Math.max(0, parseCurrencyValue(descontoValor));
  const acrescNum = Math.max(0, parseCurrencyValue(acrescimoValor));

  const novoSaldoParcelado = Math.max(0, Math.round((saldoOriginal - descNum + acrescNum - entNum) * 100) / 100);

  const validCustomSchedule = Array.isArray(schedule)
    ? schedule.filter(s => parseCurrencyValue(s?.valorNum !== undefined ? s.valorNum : s?.valor) > 0)
    : [];

  const effectiveSchedule =
    novoSaldoParcelado <= 0 && effectiveOldRows.length > 0
      ? []
      : validCustomSchedule.length > 0
      ? validCustomSchedule
      : novoSaldoParcelado > 0
      ? generateInstallmentSchedule({ totalAmount: novoSaldoParcelado, count: 1, firstDueDateIso: todayIso })
      : [];

  const totalScheduleSum = effectiveSchedule.reduce(
    (acc, s) => acc + parseCurrencyValue(s.valorNum !== undefined ? s.valorNum : s.valor),
    0
  );

  let entradaReceberRow = null;
  let entradaFluxoRow = null;

  if (entNum > 0) {
    entradaReceberRow = {
      id: `rec_ent_rep_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      CLIENTE_ID: clientId,
      CLIENTE_CPF: clientCpf,
      CPF: clientCpf,
      CLIENTE: cleanClient,
      'NOME CLIENTE': cleanClient,
      NOME: cleanClient,
      RESPONSAVEL: cleanResponsible,
      'RESPONSÁVEL': cleanResponsible,
      responsavel: cleanResponsible,
      DESCRICAO: `Entrada de Reparcelamento OS #${cleanOS} (${cleanClient})`,
      DOCUMENTO: `ENTRADA REPARCELAMENTO - OS ${cleanOS}`,
      VENDA_OS: cleanOS,
      OS: cleanOS,
      PARCELA: 'ENTRADA',
      VALOR: formatMoneyBr(entNum),
      DATA_VENCIMENTO: todayIso,
      'DATA VENCIMENTO': todayIso,
      VENCIMENTO: todayIso,
      DATA_RECEBIMENTO: todayBr,
      STATUS: 'Recebido',
      MEIO_PAGAMENTO: entradaMeioPagamento || 'Dinheiro',
      CIDADE: effectiveUnit,
      LOJA: effectiveUnit,
      UNIDADE: effectiveUnit,
      REPARCELADO: true,
      ORIGEM_REPARCELAMENTO: cleanOS,
      DATA_REPARCELAMENTO: todayIso,
      OBSERVACOES: `Amortização / Entrada paga no ato do reparcelamento da OS #${cleanOS}. ${effectiveObs}`.trim(),
      DATA_CADASTRO: todayBr
    };

    entradaFluxoRow = {
      id: `mov_rep_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      tipo: 'RECEBIMENTO',
      dataHora: `${todayIso}T12:00:00.000Z`,
      data: todayBr,
      unidade: effectiveUnit,
      operador: operador || 'ERP',
      valor: entNum,
      formaPagamento: String(entradaMeioPagamento || 'DINHEIRO').toUpperCase(),
      motivo: `Entrada Reparcelamento OS #${cleanOS} - ${cleanClient}`,
      detalhes: `Entrada de reparcelamento ref. OS #${cleanOS} (${effectiveOldRows.length} parcela(s) renegociada(s))`,
      osNumero: cleanOS,
      CLIENTE_ID: clientId,
      CLIENTE_CPF: clientCpf,
      CPF: clientCpf
    };
  }

  const qtdParcelas = effectiveSchedule.length;
  const newInstallmentRows =
    effectiveSchedule.length > 0
      ? effectiveSchedule.map((item, idx) => {
          const num = item.numero || idx + 1;
          const tot = item.totalParcelas || qtdParcelas;
          const valFormatted = formatMoneyBr(item.valorNum !== undefined ? item.valorNum : item.valor);
          const vencIso = normalizeInstallmentDateIso(item.vencimento) || todayIso;
          return {
            id: `rec_rep_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 5)}`,
            CLIENTE_ID: clientId,
            CLIENTE_CPF: clientCpf,
            CPF: clientCpf,
            CLIENTE: cleanClient,
            'NOME CLIENTE': cleanClient,
            NOME: cleanClient,
            RESPONSAVEL: cleanResponsible,
            'RESPONSÁVEL': cleanResponsible,
            responsavel: cleanResponsible,
            DESCRICAO: `OS #${cleanOS} - Parcela ${num}/${tot} (Reparcelamento)`,
            DOCUMENTO: `BOLETO ${num}/${tot} - OS ${cleanOS} (REPARCELAMENTO)`,
            VENDA_OS: cleanOS,
            OS: cleanOS,
            PARCELA: `${num}/${tot}`,
            VALOR: valFormatted,
            'VALOR PARCELA': valFormatted,
            DATA_VENCIMENTO: vencIso,
            'DATA VENCIMENTO': vencIso,
            VENCIMENTO: vencIso,
            DATA_RECEBIMENTO: '',
            STATUS: 'Pendente',
            MEIO_PAGAMENTO: cleanMeio,
            FORMA_PAGAMENTO: cleanMeio,
            CIDADE: effectiveUnit,
            LOJA: effectiveUnit,
            UNIDADE: effectiveUnit,
            REPARCELADO: true,
            ORIGEM_REPARCELAMENTO: cleanOS,
            DATA_REPARCELAMENTO: todayIso,
            OBSERVACOES: effectiveObs
              ? `Reparcelamento OS #${cleanOS} em ${todayBr}: ${effectiveObs}`
              : `Reparcelamento referente à OS #${cleanOS} realizado em ${todayBr} (${tot}x de R$ ${valFormatted})`,
            DATA_CADASTRO: todayBr
          };
        })
      : [];

  return {
    osNumber: cleanOS,
    osNumero: cleanOS,
    clientName: cleanClient,
    responsibleName: cleanResponsible,
    responsavel: cleanResponsible,
    clientId,
    clientCpf,
    unit: effectiveUnit,
    originalSelectedTotal: Math.round(saldoOriginal * 100) / 100,
    entradaValor: entNum,
    entradaMeioPagamento: entradaMeioPagamento || 'Dinheiro',
    descontoValor: descNum,
    acrescimoValor: acrescNum,
    totalNovoParcelado: Math.round(totalScheduleSum * 100) / 100,
    rowsToDelete: effectiveOldRows,
    entradaReceberRow,
    entradaFluxoRow,
    newInstallmentRows,
    updatedParcelasJson: JSON.stringify(
      effectiveSchedule.map((p, idx) => ({
        numero: idx + 1,
        vencimento: normalizeInstallmentDateIso(p.vencimento) || todayIso,
        valor: Math.round(parseCurrencyValue(p.valorNum !== undefined ? p.valorNum : p.valor) * 100) / 100,
        status: 'Pendente'
      }))
    ),
    summary: {
      saldoOriginal,
      entradaValor: entNum,
      descontoValor: descNum,
      acrescimoValor: acrescNum,
      novoSaldoParcelado,
      totalScheduleSum: Math.round(totalScheduleSum * 100) / 100,
      qtdParcelas: newInstallmentRows.length,
      proximoVencimento: newInstallmentRows[0]?.DATA_VENCIMENTO || ''
    }
  };
};

/**
 * Utilitários para o Termo Oficial de Acordo e Reparcelamento de Dívida
 */
export const parseAgreementCurrency = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  let str = String(val).replace(/R\$\s?/gi, '').trim();
  if (!str) return 0;
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes('.')) {
    const parts = str.split('.');
    if (parts.length === 2 && parts[1].length === 3 && parts[0].replace(/^-/, '').length >= 1) {
      str = parts.join('');
    } else if (parts.length > 2) {
      str = str.replace(/\./g, '');
    }
  }
  const parsed = parseFloat(str);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const formatAgreementMoney = (val) => {
  const num = parseAgreementCurrency(val);
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const formatAgreementDateBr = (dateVal) => {
  if (!dateVal) return 'Não definida';
  if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
    return dateVal.toLocaleDateString('pt-BR');
  }
  const str = String(dateVal).trim();
  if (str.includes('/')) return str.split(/\s+/)[0];
  const parts = str.split('-');
  if (parts.length === 3) {
    const day = parts[2].substring(0, 2);
    return `${day}/${parts[1]}/${parts[0]}`;
  }
  return str;
};

export const formatAgreementLongDate = (dateVal, city = 'Cajati') => {
  const months = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];
  let d = new Date();
  if (dateVal) {
    if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
      d = dateVal;
    } else {
      const s = String(dateVal).trim();
      if (s.includes('-')) {
        const p = s.split('-');
        if (p.length === 3) {
          d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2].substring(0, 2), 10));
        }
      } else if (s.includes('/')) {
        const p = s.split('/');
        if (p.length === 3) {
          d = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        }
      }
    }
  }
  if (isNaN(d.getTime())) d = new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const monthName = months[d.getMonth()];
  const year = d.getFullYear();
  const safeCity = city || 'Cajati';
  return `${safeCity}/SP, ${day} de ${monthName} de ${year}`;
};

/**
 * Conversor numérico de valores em Reais para extenso em Português do Brasil
 */
export const numeroPorExtenso = (valor) => {
  const n = parseCurrencyValue(valor);
  if (n <= 0) return 'zero reais';

  const unidades = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
  const especiais = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

  const converterGrupo = (num) => {
    if (num === 0) return '';
    if (num === 100) return 'cem';
    let r = [];
    const c = Math.floor(num / 100);
    const d = Math.floor((num % 100) / 10);
    const u = num % 10;

    if (c > 0) r.push(centenas[c]);

    if (d === 1) {
      r.push(especiais[u]);
    } else {
      if (d > 1) r.push(dezenas[d]);
      if (u > 0) r.push(unidades[u]);
    }
    return r.join(' e ');
  };

  const parteInteira = Math.floor(n);
  const centavos = Math.round((n - parteInteira) * 100);

  let textoReais = '';
  if (parteInteira > 0) {
    const milhares = Math.floor(parteInteira / 1000);
    const resto = parteInteira % 1000;

    let partes = [];
    if (milhares > 0) {
      if (milhares === 1) {
        partes.push('mil');
      } else {
        partes.push(converterGrupo(milhares) + ' mil');
      }
    }
    if (resto > 0) {
      partes.push(converterGrupo(resto));
    }
    textoReais = partes.join(' e ') + (parteInteira === 1 ? ' real' : ' reais');
  }

  let textoCentavos = '';
  if (centavos > 0) {
    textoCentavos = converterGrupo(centavos) + (centavos === 1 ? ' centavo' : ' centavos');
  }

  if (textoReais && textoCentavos) {
    return `${textoReais} e ${textoCentavos}`;
  }
  return textoReais || textoCentavos || 'zero reais';
};

/**
 * Construtor padronizado de payload para o Recibo Oficial de Reparcelamento (Folha A4)
 */
export const buildReparcelamentoReceiptPayload = ({
  osNumero = 'AVULSO',
  clienteNome = 'Cliente',
  responsavelNome = '',
  responsavelCpf = '',
  clienteCpf = '',
  clienteTelefone = '',
  clienteEndereco = '',
  unidade = 'Cajati',
  operador = 'Yasmin Ótica',
  tipoPagamento = 'Parcela do Acordo',
  numeroParcela = null,
  totalParcelas = null,
  vencimentoOriginal = '',
  dataPagamento = '',
  valorPago = 0,
  meioPagamento = 'Dinheiro',
  totalAcordo = null,
  totalJaPago = null,
  saldoRestante = null,
  parcelasRestantes = null,
  observacoes = '',
  acordoId = ''
}) => {
  const osClean = String(osNumero || 'AVULSO').replace(/^#/, '');
  return {
    reciboNumero: `REC-${osClean}-${Date.now().toString().slice(-5)}`,
    dataPagamento: dataPagamento || new Date().toLocaleDateString('pt-BR'),
    horaPagamento: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    unidade,
    operador,
    clienteNome,
    responsavelNome,
    responsavelCpf,
    clienteCpf,
    clienteTelefone,
    clienteEndereco,
    osNumero: osClean,
    acordoId: acordoId || `REP-${osClean}-${Date.now().toString().slice(-6)}`,
    tipoPagamento,
    numeroParcela,
    totalParcelas,
    vencimentoOriginal: formatAgreementDateBr(vencimentoOriginal),
    valorPago: parseCurrencyValue(valorPago),
    meioPagamento,
    totalAcordo: totalAcordo !== null && totalAcordo !== undefined ? parseCurrencyValue(totalAcordo) : null,
    totalJaPago: totalJaPago !== null && totalJaPago !== undefined ? parseCurrencyValue(totalJaPago) : null,
    saldoRestante: saldoRestante !== null && saldoRestante !== undefined ? parseCurrencyValue(saldoRestante) : null,
    parcelasRestantes,
    observacoes
  };
};

/**
 * Construtor padronizado de payload para o Recibo Oficial A4 de Pagamento Geral / Débito do Cliente
 */
export const buildGeneralPaymentReceiptPayload = ({
  amount = 0,
  osNumero = '',
  paymentDate = '',
  paymentMethod = 'Dinheiro',
  clientData = {},
  currentUser = null,
  observacoes = '',
  saldoRestante = null,
  vencimentoOriginal = '',
  vencimentoDate = '',
  responsavelNome = '',
  responsavelCpf = '',
  tipoPagamento = '',
  numeroParcela = null,
  totalParcelas = null,
  parcelasRestantes = null
}) => {
  const osClean = String(osNumero || '').replace(/^#/, '').trim();
  const val = parseCurrencyValue(amount);
  
  // Converte data ISO (YYYY-MM-DD) ou mantém formato pt-BR (DD/MM/YYYY)
  const dateStr = paymentDate
    ? (paymentDate.includes('-') ? paymentDate.split('-').reverse().join('/') : paymentDate)
    : new Date().toLocaleDateString('pt-BR');

  const resolvedStore = resolveOSUnit({ numeroOS: osClean }, clientData) || clientData?.['Cidade'] || 'Cajati';
  const clientName = clientData?.['Nome Completo'] || clientData?.['NOME'] || clientData?.['Nome'] || 'Cliente';
  const clientResp = responsavelNome || clientData?.['Responsável'] || clientData?.['RESPONSÁVEL'] || clientData?.['Nome Responsável'] || clientData?.['Responsável Legal'] || clientData?.['RESPONSAVEL'] || clientData?.['responsavel'] || '';
  const clientRespCpf = responsavelCpf || clientData?.['Responsável CPF'] || clientData?.['RESPONSAVEL_CPF'] || clientData?.['responsavelCpf'] || '';
  const clientCpf = clientData?.['CPF / CNPJ'] || clientData?.['CPF'] || '';
  const clientPhone = clientData?.['WhatsApp'] || clientData?.['TELEFONE'] || clientData?.['Telefone'] || '';
  const clientAddress = [clientData?.['Rua'], clientData?.['Número'], clientData?.['Bairro'], clientData?.['Cidade']].filter(Boolean).join(', ');

  const venc = vencimentoOriginal || vencimentoDate || clientData?.['Data Vencimento'] || clientData?.['VENCIMENTO'] || clientData?.['DATA_VENCIMENTO'] || clientData?.['DATA VENCIMENTO'] || '';

  const currentDebt = parseCurrencyValue(clientData?.['Valor Devido'] || 0);
  const calculatedRemaining = saldoRestante !== null && saldoRestante !== undefined 
    ? parseCurrencyValue(saldoRestante) 
    : Math.max(0, currentDebt - val);

  return {
    reciboNumero: `REC-${osClean || 'PAG'}-${Date.now().toString().slice(-5)}`,
    dataPagamento: dateStr,
    horaPagamento: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    unidade: resolvedStore,
    operador: currentUser?.username || 'Yasmin Ótica',
    clienteNome: clientName,
    responsavelNome: clientResp,
    responsavelCpf: clientRespCpf,
    clienteCpf: clientCpf,
    clienteTelefone: clientPhone,
    clienteEndereco: clientAddress,
    osNumero: osClean || 'AVULSO',
    acordoId: '',
    tipoPagamento: tipoPagamento || (osClean ? `Pagamento Referente à OS #${osClean}` : 'Pagamento de Débito / Mensalidade'),
    numeroParcela: numeroParcela,
    totalParcelas: totalParcelas,
    vencimentoOriginal: venc || dateStr,
    valorPago: val,
    meioPagamento: paymentMethod || 'Dinheiro',
    totalAcordo: null,
    totalJaPago: null,
    saldoRestante: calculatedRemaining,
    parcelasRestantes: parcelasRestantes,
    observacoes: observacoes || `Pagamento registrado no sistema com sucesso via ${paymentMethod || 'Dinheiro'}.`
  };
};

/**
 * 🛡️ Resolvedor Inteligente e Blindado da Unidade da Loja da OS
 * Prioriza o prefixo oficial da OS (REG-, JAC-, EXT-, CAJ-), seguido pelos dados da venda e loja selecionada,
 * impedindo que a cidade residencial do cliente ou fallbacks indevidos forcem Cajati.
 */
export const resolveOSUnit = (osData = {}, clientData = {}) => {
  const osNum = String(
    osData?.numeroOS || 
    osData?.osNumero || 
    osData?.['OS DA VENDA'] || 
    osData?.['OS da VENDA'] || 
    osData?.['Nº DA OS'] || 
    osData?.['Num OS'] || 
    osData?.OS || 
    osData?.os || 
    osData?.VENDA_OS || 
    osData?.venda_os || 
    ''
  ).toUpperCase().trim().replace(/^#+/, '').replace(/^OS[-_\s]+/i, '');

  const matchCityName = (raw) => {
    const c = String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
    if (!c) return '';
    if (c.includes('extern')) return 'Venda Externa';
    if (c.includes('registro')) return 'Registro';
    if (c.includes('jacupiranga')) return 'Jacupiranga';
    if (c.includes('eldorado')) return 'Eldorado';
    if (c.includes('pariquera')) return 'Pariquera-Açu';
    if (c.includes('sete barras')) return 'Sete Barras';
    if (c.includes('iguape')) return 'Iguape';
    if (c.includes('cananeia')) return 'Cananéia';
    if (c.includes('ilha comprida')) return 'Ilha Comprida';
    if (c.includes('juquia')) return 'Juquiá';
    if (c.includes('miracatu')) return 'Miracatu';
    if (c.includes('barra do turvo')) return 'Barra do Turvo';
    if (c.includes('itariri')) return 'Itariri';
    if (c.includes('pedro de toledo')) return 'Pedro de Toledo';
    if (c.includes('cajati')) return 'Cajati';
    return '';
  };

  // 1. Unidade explicitamente definida na OS/Venda
  const explicitUnitRaw = String(
    osData?.selectedCity ||
    osData?.unidade ||
    osData?.UNIDADE ||
    osData?.LOJA ||
    osData?.loja ||
    ''
  ).trim();
  const explicitUnitMatched = matchCityName(explicitUnitRaw);
  const cidadeOsMatched = matchCityName(osData?.CIDADE || osData?.Cidade || osData?.cidade || '');

  // 2. Prefixo oficial explícito no número da OS tem soberania sobre defaults genéricos (ex: REG-015, JAC-003, JUQ-001, EXT-002)
  const prefixUnitMap = [
    ['EXT', 'Venda Externa'],
    ['REG', 'Registro'],
    ['JAC', 'Jacupiranga'],
    ['ELD', 'Eldorado'],
    ['PAR', 'Pariquera-Açu'],
    ['SET', 'Sete Barras'],
    ['IGU', 'Iguape'],
    ['CAN', 'Cananéia'],
    ['ILH', 'Ilha Comprida'],
    ['JUQ', 'Juquiá'],
    ['MIR', 'Miracatu'],
    ['BDT', 'Barra do Turvo'],
    ['ITA', 'Itariri'],
    ['PDT', 'Pedro de Toledo']
  ];
  for (const [pref, unitLabel] of prefixUnitMap) {
    if (osNum.startsWith(`${pref}-`) || new RegExp(`^${pref}\\d`).test(osNum)) {
      return unitLabel;
    }
  }
  if (osNum.startsWith('CAJ-') || /^CAJ\d/.test(osNum)) {
    if (explicitUnitMatched === 'Venda Externa') return 'Venda Externa';
    if (!explicitUnitMatched) {
      const clientExplicitUnit = matchCityName(clientData?.['selectedCity'] || clientData?.['UNIDADE'] || clientData?.['LOJA'] || '');
      if (clientExplicitUnit === 'Venda Externa') return 'Venda Externa';
    }
    return 'Cajati';
  }

  // Se não houver loja física explícita definida nem prefixo oficial, respeita Venda Externa no campo CIDADE
  if (!explicitUnitMatched && cidadeOsMatched === 'Venda Externa') {
    return 'Venda Externa';
  }

  if (explicitUnitMatched) return explicitUnitMatched;
  if (cidadeOsMatched) return cidadeOsMatched;

  // 3. Unidade explicitamente gravada na OS / Venda (texto customizado)
  const directUnit = osData?.unidade || osData?.selectedCity || osData?.CIDADE || osData?.LOJA || osData?.Cidade;
  if (directUnit && String(directUnit).trim()) {
    return String(directUnit).trim();
  }

  // 4. Unidade da venda vinculada
  const clientSaleUnit = clientData?.['UNIDADE'] || clientData?.['LOJA'] || clientData?.['selectedCity'];
  if (clientSaleUnit && String(clientSaleUnit).trim()) {
    return matchCityName(clientSaleUnit) || String(clientSaleUnit).trim();
  }

  // 5. Fallback na cidade do cadastro ou padrão Cajati
  const fallbackCity = clientData?.['Cidade'] || clientData?.['CIDADE'] || 'Cajati';
  return matchCityName(fallbackCity) || 'Cajati';
};

/**
 * 📊 Calcula o resumo financeiro detalhado de um conjunto de parcelas
 * (recebidas/pagas, vencidas em atraso, a vencer no prazo, saldo em aberto e total geral)
 */
export const computeInstallmentFinancialSummary = (rows = [], referenceTodayIso = null) => {
  let recebido = 0;
  let pendente = 0;
  let vencido = 0;
  let aVencer = 0;
  let cancelado = 0;
  let countRecebido = 0;
  let countVencido = 0;
  let countAVencer = 0;
  let countCancelado = 0;

  const todayIso = referenceTodayIso || new Date().toISOString().split('T')[0];

  if (Array.isArray(rows)) {
    rows.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const val = parseCurrencyValue(item.VALOR || item.valor || 0);
      const st = String(item.STATUS || item.status || 'Pendente').trim().toLowerCase();

      if (st === 'cancelado' || st === 'cancelada') {
        cancelado += val;
        countCancelado++;
        return;
      }

      if (st === 'recebido' || st === 'pago' || st === 'liquidado') {
        recebido += val;
        countRecebido++;
        return;
      }

      // Parcela em aberto (pendente)
      pendente += val;

      const rawVenc = item.DATA_VENCIMENTO || item['DATA VENCIMENTO'] || item.data_vencimento || item.VENCIMENTO || item.vencimento || '';
      const vencIso = normalizeInstallmentDateIso(rawVenc);

      const isOverdue = (vencIso && vencIso < todayIso) || st === 'atrasado' || st === 'inadimplente' || st === 'vencido';

      if (isOverdue) {
        vencido += val;
        countVencido++;
      } else {
        aVencer += val;
        countAVencer++;
      }
    });
  }

  return {
    recebido,
    pago: recebido, // alias para contas a pagar
    pendente,
    vencido,
    aVencer,
    cancelado,
    totalValor: recebido + pendente,
    totalCount: Array.isArray(rows) ? rows.length : 0,
    countRecebido,
    countVencido,
    countAVencer,
    countCancelado
  };
};

/**
 * 📄 Helper universal para detecção de Boletos ou Carnês
 * Aceita strings ("Boleto", "Carnê 5x", etc.) ou objetos de pagamento/parcela
 */
export const isBoletoOrCarne = (val) => {
  if (!val) return false;
  if (typeof val === 'object') {
    const s = String(
      val.method || 
      val.metodo || 
      val.formaPagamento || 
      val.forma || 
      val.FORMA_PAGTO || 
      val.FORMA_PAGAMENTO || 
      val.MEIO_PAGAMENTO || 
      val.formaPagamentoRestante || 
      val.formaPagamentoEntrada || 
      val.formasPagamento || 
      ''
    );
    return /boleto|carn[eê]/i.test(s);
  }
  return /boleto|carn[eê]/i.test(String(val));
};

/**
 * 🛡️ Verifica e restaura se uma parcela já foi paga no sistema:
 * 1. Já está marcada como Recebido/Pago no Contas a Receber
 * 2. Possui comprovante ou anexo de pagamento
 * 3. Possui data de pagamento ou baixa preenchida
 * 4. Possui lançamento correspondente de RECEBIMENTO no Fluxo de Caixa
 * 5. A venda de origem não possui restante a pagar (quitada na emissão / sem saldo pendente)
 * 6. Existe duplicata/quitação de saldo correspondente já recebida
 */
export const isInstallmentActuallyPaid = (
  inv,
  { fluxoCaixa = [], salesData = [], receberList = [] } = {}
) => {
  if (!inv || typeof inv !== 'object') return false;

  const st = String(inv.STATUS || inv.status || '').toLowerCase().trim();
  if (['recebido', 'pago', 'liquidado'].includes(st)) {
    return true;
  }

  // 1. Possui comprovante anexado
  if (inv.COMPROVANTE || inv.comprovante || inv.RECIBO || inv.recibo || inv.RECIBO_PAGAMENTO || inv.DATA_COMPROVANTE) {
    return true;
  }

  // 2. Possui data de pagamento ou baixa preenchida
  if (inv.DATA_PAGAMENTO || inv.DATA_RECEBIMENTO || inv.data_pagamento || inv.data_recebimento || inv.dataPagamento || inv.dataRecebimento || inv.DATA_BAIXA) {
    return true;
  }

  // Se o próprio registro carrega flag explícita de pago
  if (inv.pago === true || inv.pago === 'sim' || inv.PAGO === 'sim') {
    return true;
  }

  const clean = (val) => String(val || '').toLowerCase().trim();
  const cleanDigits = (val) => String(val || '').replace(/\D/g, '');

  const invOS = clean(inv.VENDA_OS || inv.OS || inv.os || extractOSFromRow(inv) || '');
  const invDoc = clean(inv.DOCUMENTO || inv.documento || '');
  const invDesc = clean(inv.DESCRICAO || inv.descricao || '');
  const invVal = parseCurrencyValue(inv.VALOR || inv.valor || 0);

  // Extrair número da parcela (ex: 1 de 1/3)
  const numMatch = (invDoc + ' ' + invDesc).match(/(\d+)\s*(?:\/|de)\s*(\d+)/i) || (invDoc + ' ' + invDesc).match(/parcela\s*(\d+)/i);
  const numP = numMatch ? parseInt(numMatch[1], 10) : null;
  const totP = (numMatch && numMatch[2]) ? parseInt(numMatch[2], 10) : null;

  // 3. Checar no FLUXO_CAIXA se há lançamento específico de recebimento desta parcela
  if (Array.isArray(fluxoCaixa) && fluxoCaixa.length > 0 && invOS) {
    const hasCashReceipt = fluxoCaixa.some(m => {
      if (!m || typeof m !== 'object') return false;
      const mTipo = clean(m.tipo || m.TIPO || '');
      if (mTipo !== 'recebimento') return false;

      const mOS = clean(m.osNumero || m.OS || m.VENDA_OS || m['OS DA VENDA'] || '');
      if (!mOS || (mOS !== invOS && !invOS.includes(mOS) && !mOS.includes(invOS))) return false;

      const mVal = parseCurrencyValue(m.valor || m.VALOR || 0);
      const matchesValue = Math.abs(mVal - invVal) < 0.05;
      const mMotivo = clean(m.motivo || m.detalhes || '');

      const mNumMatch = mMotivo.match(/(\d+)\s*(?:\/|de)\s*(\d+)/i) || mMotivo.match(/parcela\s*(\d+)/i);
      const mNumP = mNumMatch ? parseInt(mNumMatch[1], 10) : null;

      // Só considera pago se o lançamento de caixa especificar exatamente a parcela e bater o valor
      if (numP && mNumP && numP === mNumP && matchesValue) return true;
      if (numP && mMotivo.includes(`parcela ${numP}`) && matchesValue) return true;

      return false;
    });

    if (hasCashReceipt) return true;
  }

  // 4. Checar se a venda de origem foi parcela única (1/1) totalmente quitada na emissão
  if (Array.isArray(salesData) && salesData.length > 0 && invOS && numP === 1 && totP === 1) {
    const matchedSale = salesData.find(s => {
      if (!s) return false;
      const sOS = clean(s['OS DA VENDA'] || s.OS || s.VENDA_OS || s.numeroOS || '');
      return sOS && (sOS === invOS || sOS.includes(invOS) || invOS.includes(sOS));
    });

    if (matchedSale) {
      const rest = parseCurrencyValue(matchedSale.RESTANTE || matchedSale['VALOR RESTANTE'] || matchedSale.restante);
      const tot = parseCurrencyValue(matchedSale['VALOR TOTAL'] || matchedSale['VALOR DA VENDA'] || matchedSale.valorTotal || matchedSale.VALOR_TOTAL);
      const sPago = clean(matchedSale.PAGO || matchedSale.pago || '');
      
      if (tot > 0 && rest <= 0 && (sPago === 'sim' || sPago === 'pago' || sPago === 'recebido')) {
        return true;
      }
    }
  }

  return false;
};

/**
 * Normaliza e restaura o status 'Recebido' para parcelas comprovadamente pagas
 */
export const ensureInstallmentPaidStatus = (inv, helpers = {}) => {
  if (!inv || typeof inv !== 'object') return inv;
  if (isInstallmentActuallyPaid(inv, helpers)) {
    const st = String(inv.STATUS || inv.status || '').toLowerCase().trim();
    if (!['recebido', 'pago', 'liquidado'].includes(st)) {
      const todayBr = new Date().toLocaleDateString('pt-BR');
      const todayIso = new Date().toISOString().split('T')[0];
      return {
        ...inv,
        STATUS: 'Recebido',
        status: 'Recebido',
        DATA_RECEBIMENTO: inv.DATA_RECEBIMENTO || inv.DATA_PAGAMENTO || todayBr,
        DATA_PAGAMENTO: inv.DATA_PAGAMENTO || inv.DATA_RECEBIMENTO || todayBr,
        data_recebimento: inv.data_recebimento || inv.data_pagamento || todayIso,
        data_pagamento: inv.data_pagamento || inv.data_recebimento || todayIso
      };
    }
  }
  return inv;
};

/**
 * Normaliza o nome oficial da cidade/unidade da loja (Cajati, Registro, Jacupiranga, Venda Externa, Eldorado, etc.).
 * Suporta todas as cidades da rede de óticas sem forçar Cajati indevidamente.
 */
export const normalizeStoreCity = (city, fallback = 'Cajati') => {
  if (!city) return fallback;
  const c = String(city)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!c) return fallback;
  if (c.includes('registro') || c === 'reg' || c.startsWith('reg-')) return 'Registro';
  if (c.includes('jacupiranga') || c === 'jac' || c.startsWith('jac-')) return 'Jacupiranga';
  if (c.includes('extern') || c === 'ext' || c.startsWith('ext-')) return 'Venda Externa';
  if (c.includes('cajati') || c === 'caj' || c.startsWith('caj-')) return 'Cajati';
  if (c.includes('eldorado') || c === 'eld' || c.startsWith('eld-')) return 'Eldorado';
  if (c.includes('pariquera') || c === 'par' || c.startsWith('par-')) return 'Pariquera-Açu';
  if (c.includes('sete barras') || c === 'set' || c.startsWith('set-')) return 'Sete Barras';
  if (c.includes('iguape') || c === 'igu' || c.startsWith('igu-')) return 'Iguape';
  if (c.includes('cananeia') || c === 'can' || c.startsWith('can-')) return 'Cananéia';
  if (c.includes('ilha comprida') || c === 'ilh' || c.startsWith('ilh-')) return 'Ilha Comprida';
  if (c.includes('juquia') || c === 'juq' || c.startsWith('juq-')) return 'Juquiá';
  if (c.includes('miracatu') || c === 'mir' || c.startsWith('mir-')) return 'Miracatu';
  if (c.includes('barra do turvo') || c === 'bdt' || c.startsWith('bdt-')) return 'Barra do Turvo';
  if (c.includes('itariri') || c === 'ita' || c.startsWith('ita-')) return 'Itariri';
  if (c.includes('pedro de toledo') || c === 'pdt' || c.startsWith('pdt-')) return 'Pedro de Toledo';
  return fallback;
};

/**
 * Obtém o prefixo de OS correspondente à cidade/unidade (CAJ, REG, JAC, EXT, ELD, PAR, etc.)
 */
export const getCityPrefix = (city) => {
  const normalized = normalizeStoreCity(city, 'Cajati');
  if (normalized === 'Registro') return 'REG';
  if (normalized === 'Jacupiranga') return 'JAC';
  if (normalized === 'Venda Externa') return 'EXT';
  if (normalized === 'Eldorado') return 'ELD';
  if (normalized === 'Pariquera-Açu') return 'PAR';
  if (normalized === 'Sete Barras') return 'SET';
  if (normalized === 'Iguape') return 'IGU';
  if (normalized === 'Cananéia') return 'CAN';
  if (normalized === 'Ilha Comprida') return 'ILH';
  if (normalized === 'Juquiá') return 'JUQ';
  if (normalized === 'Miracatu') return 'MIR';
  if (normalized === 'Barra do Turvo') return 'BDT';
  if (normalized === 'Itariri') return 'ITA';
  if (normalized === 'Pedro de Toledo') return 'PDT';
  return 'CAJ';
};

/**
 * Verifica se o número de OS possui sufixo de sub-índice multi-OS (ex: CAJ-050-1 -> true, CAJ-050 -> false).
 */
export const hasOSSubIndex = (osStr = '') => {
  const str = String(osStr || '').trim();
  if (!str) return false;
  if (/^OS[-_\s]+\d{4}[-_\s]+\d+$/i.test(str)) return false; // Preserva OS-YYYY-NNN
  return /^(?:#|OS[-_\s]*)?[A-Z]{2,5}[-#_\s]*\d+\s*-\s*\d+$/i.test(str) || /^\d+\s*-\s*\d+$/.test(str);
};

/**
 * Remove APENAS o sufixo de sub-índice multi-OS (ex: CAJ-050-1 -> CAJ-050, CAJ-050 - 2 -> CAJ-050),
 * preservando integralmente o número sequencial principal e formatos OS-YYYY-NNN.
 */
export const stripOSSubIndex = (osStr = '') => {
  const str = String(osStr || '').trim();
  if (!str) return '';
  if (/^OS[-_\s]+\d{4}[-_\s]+\d+$/i.test(str)) return str; // Preserva OS-YYYY-NNN
  const prefixedMultiMatch = str.match(/^((?:#|OS[-_\s]*)?[A-Z]{2,5}[-#_\s]*\d+)\s*-\s*\d+$/i);
  if (prefixedMultiMatch) return prefixedMultiMatch[1].trim();
  const numericMultiMatch = str.match(/^(\d+)\s*-\s*\d+$/);
  if (numericMultiMatch) return numericMultiMatch[1].trim();
  return str;
};

/**
 * Calcula o próximo número base sequencial de OS (Ex: CAJ-001, REG-001, JAC-007, EXT-001)
 * Inspeciona todos os aliases de OS de cada venda ativa (ignorando recibos de parcelas)
 * para garantir incremento contínuo de 1 em 1 sem pular nem duplicar números.
 */
export const calculateNextBaseOS = (city, sData = []) => {
  const prefix = getCityPrefix(city);
  const prefixRegex = new RegExp(`^(?:#|OS[-_\\s]*)?${prefix}[-#_\\s]*(\\d+)`, 'i');
  let maxNum = 0;

  const inspectCandidate = (rawOs) => {
    if (!rawOs) return;
    const str = String(rawOs).trim();
    if (!str || str === '—' || str === '-') return;
    const match = str.match(prefixRegex);
    if (match && match[1]) {
      const numPart = parseInt(match[1], 10);
      if (!isNaN(numPart) && numPart > maxNum) {
        maxNum = numPart;
      }
    }
  };

  (sData || []).forEach(sale => {
    if (!sale || typeof sale !== 'object') return;
    if (sale.isInstallmentReceipt === true || sale.isInstallment === true) return;
    const candidates = [
      sale['OS DA VENDA'],
      sale['OS'],
      sale['VENDA_OS'],
      sale.numeroOS,
      sale.osNumero,
      sale.osNumber,
      sale['Nº DA OS'],
      sale['Num OS'],
      sale['OS da COMPRA'],
      sale['OS da VENDA']
    ];
    candidates.forEach(inspectCandidate);
    if (Array.isArray(sale.allLinkedOS)) {
      sale.allLinkedOS.forEach(inspectCandidate);
    }
  });

  return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
};

/**
 * 🛡️ Garante soberania absoluta do prefixo da cidade/unidade no Número da OS (CAJ, REG, JAC, EXT).
 * Impede que Venda Externa jamais saia como CAJ (ou qualquer divergência entre unidade e prefixo).
 * Se o número informado estiver vazio, sem dígitos ou com prefixo de outra unidade, gera/corrige automaticamente
 * para o próximo sequencial oficial da unidade selecionada (ex: EXT-002).
 */
export const enforceCityOSPrefix = (rawOS, city, sData = [], options = {}) => {
  const normalizedCity = normalizeStoreCity(city, 'Cajati');
  const expectedPrefix = getCityPrefix(normalizedCity);
  const { osIndex = null, totalOS = 1, preserveExistingValidFormat = false, neverResetToSequence = false } = options || {};

  const cleanRaw = String(rawOS || '').trim().replace(/^#+/, '').replace(/^OS[-_\s]+/i, '').trim().toUpperCase();
  if (neverResetToSequence && cleanRaw) {
    return cleanRaw;
  }
  if (preserveExistingValidFormat && new RegExp(`^${expectedPrefix}-\\d+(?:-\\d+)?$`, 'i').test(cleanRaw)) {
    return cleanRaw;
  }

  const expectedMatch = cleanRaw.match(new RegExp(`^${expectedPrefix}[-#_\\s]*(\\d+)(?:\\s*-\\s*(\\d+))?$`, 'i'));
  if (expectedMatch && expectedMatch[1]) {
    const rawDigits = expectedMatch[1];
    const seqNum = rawDigits.length >= 3 ? rawDigits : rawDigits.padStart(3, '0');
    const subIdx = totalOS > 1 && osIndex ? osIndex : (expectedMatch[2] ? parseInt(expectedMatch[2], 10) : null);
    return subIdx ? `${expectedPrefix}-${seqNum}-${subIdx}` : `${expectedPrefix}-${seqNum}`;
  }

  // Na impressão com sData vazio, jamais destruir uma OS legada numérica ou cross-unit substituindo por XXX-001
  if (preserveExistingValidFormat && (!Array.isArray(sData) || sData.length === 0) && cleanRaw && /\d/.test(cleanRaw)) {
    return cleanRaw;
  }

  const nextBase = calculateNextBaseOS(normalizedCity, sData);
  if (totalOS > 1 && osIndex) {
    return `${nextBase}-${osIndex}`;
  }
  return nextBase;
};

/**
 * 🛡️ Resolvedor Canônico e Blindado do Responsável Legal para OS e Impressão.
 * Ignora falsos positivos onde o próprio nome do cliente titular foi gravado em campos de pagador/responsável,
 * garantindo que o verdadeiro Responsável Legal saia impresso na OS sempre que cadastrado ou informado.
 */
export const resolveDistinctResponsible = (osData = {}, clientData = {}) => {
  const safeOS = osData || {};
  const safeRaw = safeOS.raw || {};
  const safeClient = {
    ...(safeOS.clientData || {}),
    ...(safeOS.matchedClient || {}),
    ...(clientData || {})
  };

  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const normDigits = (s) => String(s || '').replace(/\D/g, '');

  const clientName = String(
    safeOS['TITULAR_NOME'] ||
    safeOS['TITULAR_COMPRA'] ||
    safeOS['COMPRADOR_NOME'] ||
    safeOS['CLIENTE'] ||
    safeOS['nomeCliente'] ||
    safeOS.clientName ||
    safeRaw['TITULAR_NOME'] ||
    safeRaw['CLIENTE'] ||
    safeRaw['NOME'] ||
    safeClient['Nome Completo'] ||
    safeClient['NOME'] ||
    safeClient['CLIENTE'] ||
    safeClient['Nome'] ||
    ''
  ).trim();
  const clientNameNorm = norm(clientName);

  const clientCpf = String(
    safeOS['CLIENTE_CPF'] ||
    safeOS['CPF'] ||
    safeOS.clientCPF ||
    safeRaw['CLIENTE_CPF'] ||
    safeRaw['CPF'] ||
    safeClient['CPF / CNPJ'] ||
    safeClient['CPF'] ||
    ''
  ).trim();
  const clientCpfDigits = normDigits(clientCpf);

  const titularTipo = String(
    safeOS.boletoTitularTipo ||
    safeOS.BOLETO_TITULAR_TIPO ||
    safeRaw.BOLETO_TITULAR_TIPO ||
    safeRaw.boletoTitularTipo ||
    safeClient.BOLETO_TITULAR_TIPO ||
    safeClient.boletoTitularTipo ||
    ''
  ).trim().toLowerCase();

  // Se o responsável foi explicitamente limpo na OS, respeita a remoção sem ressuscitar do cadastro do cliente
  if (safeOS.RESPONSAVEL_CLEARED === true || safeRaw.RESPONSAVEL_CLEARED === true) {
    const explicitNewName = String(safeOS.customRespName || safeOS.RESPONSAVEL_NOME || safeOS.responsavelNome || '').trim();
    if (!explicitNewName) {
      return { respName: '', respCpf: '' };
    }
  }

  // Prioriza o Responsável definido/editado na própria OS acima do cadastro do cliente
  const nameCandidates = [
    safeOS.customRespName,
    safeRaw.customRespName,
    safeOS.responsavelNome,
    safeOS.RESPONSAVEL_NOME,
    safeOS['Responsável Nome'],
    safeOS['Responsável Legal'],
    safeOS.RESPONSAVEL_LEGAL,
    safeOS['Responsável'],
    safeOS.RESPONSAVEL,
    safeOS.responsavel,
    safeRaw['Responsável Nome'],
    safeRaw['Responsável Legal'],
    safeRaw['Responsável'],
    safeRaw.RESPONSAVEL_NOME,
    safeRaw.RESPONSAVEL_LEGAL,
    safeRaw.RESPONSAVEL,
    safeRaw.responsavelNome,
    safeRaw.responsavel,
    safeClient['Responsável Nome'],
    safeClient['Responsável Legal'],
    safeClient['Responsável'],
    safeClient['RESPONSAVEL_NOME'],
    safeClient['RESPONSAVEL_LEGAL'],
    safeClient['RESPONSAVEL'],
    safeClient['NOME RESPONSAVEL'],
    safeClient['Nome Responsável'],
    safeClient.responsavelNome,
    safeClient.responsavel,
    ...(titularTipo === 'responsavel' ? [
      safeOS.boletoPagadorNome,
      safeOS.BOLETO_PAGADOR_NOME,
      safeRaw.BOLETO_PAGADOR_NOME,
      safeRaw.boletoPagadorNome
    ] : [])
  ];

  let respName = '';
  for (const cand of nameCandidates) {
    const cleanCand = String(cand || '').trim();
    if (!cleanCand) continue;
    if (clientNameNorm && norm(cleanCand) === clientNameNorm) continue;
    respName = cleanCand;
    break;
  }

  const cpfCandidates = [
    safeOS.customRespCpf,
    safeRaw.customRespCpf,
    safeOS.responsavelCpf,
    safeOS.RESPONSAVEL_CPF,
    safeOS['Responsável CPF'],
    safeRaw['Responsável CPF'],
    safeRaw.RESPONSAVEL_CPF,
    safeRaw.responsavelCpf,
    safeClient['Responsável CPF'],
    safeClient['RESPONSAVEL_CPF'],
    safeClient['CPF Responsável'],
    safeClient.responsavelCpf,
    ...(titularTipo === 'responsavel' ? [
      safeOS.boletoPagadorCpf,
      safeOS.BOLETO_PAGADOR_CPF,
      safeRaw.BOLETO_PAGADOR_CPF,
      safeRaw.boletoPagadorCpf
    ] : [])
  ];

  let respCpf = '';
  // Prioriza CPF distinto do CPF do titular (quando titular tem CPF próprio)
  for (const cand of cpfCandidates) {
    const cleanCpf = String(cand || '').trim();
    if (!cleanCpf) continue;
    const digits = normDigits(cleanCpf);
    if (clientCpfDigits && digits && digits === clientCpfDigits) continue;
    respCpf = cleanCpf;
    break;
  }
  // Caso dependente compartilhe o CPF do responsável no cadastro, aceita o CPF do responsável
  if (!respCpf && respName) {
    for (const cand of cpfCandidates) {
      const cleanCpf = String(cand || '').trim();
      if (cleanCpf) {
        respCpf = cleanCpf;
        break;
      }
    }
  }

  return {
    respName,
    respCpf,
    hasDistinctResp: Boolean(respName && (!clientNameNorm || norm(respName) !== clientNameNorm))
  };
};

/**
 * Calcula valores financeiros líquidos de uma OS / Venda com suporte unificado a:
 * - Desconto em Valor Fixo (R$)
 * - Desconto em Porcentagem (%)
 * - Desconto de Voucher
 * - Modo Cortesia (100% de desconto -> totalFinal = 0)
 */
export const calculateDiscountedOrderTotals = ({
  subtotal = 0,
  discountType = 'VALOR',
  discountInput = '',
  voucherDiscount = 0,
  isCortesia = false
} = {}) => {
  const gross = Math.max(0, +(parseCurrencyValue(subtotal) || 0).toFixed(2));
  const rawInput = Math.max(0, parseCurrencyValue(discountInput) || 0);
  const vDesc = Math.max(0, +(parseCurrencyValue(voucherDiscount) || 0).toFixed(2));
  const normalizedType = String(discountType || 'VALOR').toUpperCase();
  const isPctMode = normalizedType === 'PORCENTAGEM' || normalizedType === 'PERCENTUAL' || normalizedType === '%';

  if (isCortesia) {
    return {
      subtotal: gross,
      discountAmount: gross,
      discountPercent: 100,
      voucherDiscount: 0,
      totalFinal: 0,
      effectiveIsCortesia: true,
      discountTipo: 'CORTESIA'
    };
  }

  let discountAmount = 0;
  let discountPercent = 0;

  if (isPctMode) {
    const clampedPct = Math.min(100, Math.max(0, rawInput));
    discountPercent = Math.round(clampedPct * 100) / 100;
    discountAmount = Math.round((gross * (clampedPct / 100)) * 100) / 100;
  } else {
    discountAmount = Math.min(gross, Math.round(rawInput * 100) / 100);
    discountPercent = gross > 0 && discountAmount > 0
      ? Math.round((discountAmount / gross) * 10000) / 100
      : 0;
  }

  const effectiveVoucher = Math.min(Math.max(0, +(gross - discountAmount).toFixed(2)), vDesc);
  const totalFinal = Math.max(0, +(gross - discountAmount - effectiveVoucher).toFixed(2));
  const effectiveIsCortesia = Boolean(gross > 0 && discountAmount >= gross - 0.005 && effectiveVoucher <= 0);

  return {
    subtotal: gross,
    discountAmount,
    discountPercent: effectiveIsCortesia ? 100 : discountPercent,
    voucherDiscount: effectiveVoucher,
    totalFinal: effectiveIsCortesia ? 0 : totalFinal,
    effectiveIsCortesia,
    discountTipo: effectiveIsCortesia ? 'CORTESIA' : (isPctMode ? 'PORCENTAGEM' : 'VALOR')
  };
};





