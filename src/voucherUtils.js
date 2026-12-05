/**
 * voucherUtils.js
 * Motor unificado de busca, validação, priorização por loja e saneamento de Vouchers / Cupons.
 * Suporta códigos exatos, códigos com sufixo sequencial (-01) e códigos individuais dentro de faixas
 * (ex: EX007 -> EX001ATEEX100, BS012J -> BS001ATE50J, BD05J -> BD001ATE50J, CEX08 -> CEX001ATEEX100).
 */

const normalizeText = (v) =>
  String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const formatVoucherValidityBr = (validity) => {
  if (!validity) return '';
  const s = String(validity).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [y, m, d] = s.split('T')[0].split('-');
    return `${d}/${m}/${y}`;
  }
  return s;
};

export const isVoucherExpired = (voucherOrValidity, now = new Date()) => {
  const validity = (voucherOrValidity && typeof voucherOrValidity === 'object')
    ? (voucherOrValidity.VALIDADE || voucherOrValidity.validade)
    : voucherOrValidity;
  if (!validity) return false;
  const s = String(validity).trim();
  let iso = s;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [d, m, y] = s.split('/');
    iso = `${y}-${m}-${d}`;
  }
  const valDate = new Date(iso + 'T23:59:59');
  if (isNaN(valDate.getTime())) return false;
  return now > valDate;
};

export const isVoucherActiveAndAvailable = (voucher, now = new Date()) => {
  if (!voucher || typeof voucher !== 'object') return false;
  const status = String(voucher.STATUS || voucher.status || 'Ativo').trim().toLowerCase();
  if (status !== 'ativo') return false;
  if (isVoucherExpired(voucher, now)) return false;
  const totalQtd = parseInt(voucher.QUANTIDADE_TOTAL || voucher.quantidade_total || 0, 10);
  const usedQtd = parseInt(voucher.QUANTIDADE_USADA || voucher.quantidade_usada || 0, 10);
  if (totalQtd > 0 && usedQtd >= totalQtd) return false;
  return true;
};

const getStoreInitial = (storeCity) => {
  const n = normalizeText(storeCity);
  if (n.includes('jacupiranga')) return 'J';
  if (n.includes('cajati')) return 'C';
  if (n.includes('registro')) return 'R';
  if (n.includes('extern')) return 'E';
  return '';
};

const doesVoucherMatchStore = (voucher, storeCity) => {
  if (!storeCity) return false;
  const target = normalizeText(storeCity);
  if (!target) return false;

  const vUnit = normalizeText(
    voucher?.UNIDADE || voucher?.unidade || voucher?.LOJA || voucher?.loja || voucher?.CIDADE || voucher?.cidade || ''
  );
  if (vUnit && vUnit !== 'todas' && (vUnit.includes(target) || target.includes(vUnit))) {
    return true;
  }

  // Inferência por sufixo/prefixo de código (ex: BS001ATE50J -> Jacupiranga, CEX... -> Cajati, REX... -> Registro)
  const code = String(voucher?.CODIGO || voucher?.codigo || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const initial = getStoreInitial(storeCity);
  if (initial && code) {
    if (code.endsWith(initial) && /\d+[A-Z]$/.test(code)) return true;
    if (initial === 'C' && code.startsWith('CEX')) return true;
    if (initial === 'R' && code.startsWith('REX')) return true;
  }
  return false;
};

const parseRangeVoucherCode = (cleanCode) => {
  const m = String(cleanCode || '').match(/^([A-Z]+?)(\d+)ATE([A-Z]*?)(\d+)([A-Z]*)$/);
  if (!m) return null;
  const start = parseInt(m[2], 10);
  const end = parseInt(m[4], 10);
  if (isNaN(start) || isNaN(end) || end < start) return null;
  return {
    prefix: m[1],
    start,
    endPrefix: m[3] || '',
    end,
    suffix: m[5] || ''
  };
};

/**
 * Busca inteligente de voucher por código exato, código sequencial (-01),
 * ou código individual dentro de uma faixa (ex: EX007 -> EX001ATEEX100, BS012J -> BS001ATE50J).
 * Prioriza vouchers ativos/válidos e da loja atual (storeCity).
 */
export const findMatchingVoucher = (rawInput, vouchersData = [], storeCity = '', now = new Date()) => {
  const code = String(rawInput || '').trim().toUpperCase();
  if (!code || !Array.isArray(vouchersData) || vouchersData.length === 0) return null;

  const cleanInput = code.replace(/[^A-Z0-9]/gi, '');
  const strippedSeq = code.replace(/[-_]\d+$/, '');
  const cleanStripped = strippedSeq.replace(/[^A-Z0-9]/gi, '');
  const basePart = (code.includes('-') || code.includes('_')) ? code.split(/[-_]/)[0] : '';
  const cleanBase = basePart.replace(/[^A-Z0-9]/gi, '');

  const parsedInput = cleanInput.match(/^([A-Z]+?)(\d+)([A-Z]*)$/);
  const inPrefix = parsedInput ? parsedInput[1] : '';
  const inNum = parsedInput ? parseInt(parsedInput[2], 10) : NaN;
  const inSuffix = parsedInput ? (parsedInput[3] || '') : '';

  let bestMatch = null;
  let bestScore = -1;

  for (const v of vouchersData) {
    if (!v || typeof v !== 'object') continue;
    const rawCode = String(v.CODIGO || v.codigo || v.Codigo || v.CUPOM || v.cupom || v.VOUCHER || v.voucher || v.NOME || v.nome || '').trim().toUpperCase();
    const cleanC = rawCode.replace(/[^A-Z0-9]/gi, '');
    if (!cleanC) continue;

    let matchScore = -1;

    // 1. Correspondência exata ou com sufixo sequencial (-01, _02)
    if (rawCode === code || (cleanInput && cleanC === cleanInput)) {
      matchScore = 500;
    } else if (cleanStripped && cleanC === cleanStripped) {
      matchScore = 450;
    } else if (cleanBase && cleanC === cleanBase) {
      matchScore = 400;
    } else if (parsedInput && !isNaN(inNum)) {
      // 2. Correspondência de código individual dentro de uma faixa (ex: EX007 -> EX001ATEEX100, BS012J -> BS001ATE50J)
      const range = parseRangeVoucherCode(cleanC);
      if (range && inPrefix === range.prefix && inNum >= range.start && inNum <= range.end) {
        if (inSuffix === range.suffix) {
          matchScore = 350;
        } else if (!inSuffix && range.suffix) {
          // Operadora digitou sem a letra final da loja (ex: BS012 em vez de BS012J)
          matchScore = 250;
        }
      }
    }

    if (matchScore < 0) continue;

    // Prioriza vouchers ativos, não vencidos e não esgotados
    if (isVoucherActiveAndAvailable(v, now)) {
      matchScore += 1000;
    }
    // Prioriza voucher pertencente à loja atual (ex: Jacupiranga)
    if (doesVoucherMatchStore(v, storeCity)) {
      matchScore += 180;
    } else {
      const vUnit = normalizeText(v.UNIDADE || v.unidade || v.LOJA || v.CIDADE || 'todas');
      if (!vUnit || vUnit === 'todas') {
        matchScore += 40;
      }
    }

    if (matchScore > bestScore) {
      bestScore = matchScore;
      bestMatch = v;
    }
  }

  return bestMatch;
};

/**
 * Retorna a lista de vouchers ativos e válidos ordenados com prioridade para a loja atual
 * (ex: em Jacupiranga, exibe primeiro EX001ATEEX100, BS001ATE50J, BD001ATE50J).
 */
export const getAvailableVouchersForStore = (vouchersData = [], storeCity = '', now = new Date()) => {
  if (!Array.isArray(vouchersData)) return [];
  const active = vouchersData.filter(v => isVoucherActiveAndAvailable(v, now));

  const getRank = (v) => {
    if (doesVoucherMatchStore(v, storeCity)) return 0;
    const vUnit = normalizeText(v.UNIDADE || v.unidade || v.LOJA || v.CIDADE || 'todas');
    if (!vUnit || vUnit === 'todas') return 1;
    return 2;
  };

  return [...active].sort((a, b) => {
    const rA = getRank(a);
    const rB = getRank(b);
    if (rA !== rB) return rA - rB;
    return String(a.CODIGO || a.NOME || '').localeCompare(String(b.CODIGO || b.NOME || ''));
  });
};

/**
 * Remove propriedades efêmeras de UI/carrinho antes de persistir o documento em VOUCHERS no Firestore.
 */
export const sanitizeVoucherForFirestore = (voucherObj = {}) => {
  const clean = { ...voucherObj };
  delete clean.instanceId;
  delete clean.sequentialCode;
  delete clean.sequenceNumber;
  delete clean.progressLabel;
  delete clean.totalQtd;
  delete clean.usedQtd;
  delete clean.calculatedDiscount;
  delete clean.matchedInputCode;
  delete clean.discountAmount;
  return clean;
};
