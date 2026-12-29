import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, 
  Save, 
  ClipboardList, 
  Eye, 
  Calendar, 
  DollarSign, 
  PackageCheck, 
  AlertCircle,
  Building2, 
  User, 
  Stethoscope, 
  Glasses,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  QrCode,
  FileText,
  ShieldCheck,
  Clock,
  AlertOctagon,
  Sparkles,
  Users,
  Gift,
  Percent
} from 'lucide-react';
import { buildNormalizedDateTime } from '../dateSyncUtils';
import { extractOSDeliveryDates, buildDeliveryDatesPayload } from '../osDeliveryUtils';
import DocumentAttachmentInput from './DocumentAttachmentInput';
import { 
  resolveOSFinancials, 
  resolveOSUnit,
  normalizeStoreCity, 
  getCityPrefix, 
  calculateNextBaseOS, 
  enforceCityOSPrefix,
  resolveDistinctResponsible,
  calculateDiscountedOrderTotals
} from '../reparcelamentoUtils';

const cleanVal = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  let str = String(v).replace(/R\$\s?/g, '').trim();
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

const fmtMoeda = (v) => `R$ ${Number(cleanVal(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatMoney = (val) => {
  return Number(cleanVal(val) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * 🛡️ Sincroniza o array `itens` / `ITENS_JSON` quando o operador edita Armação, Lente, Cor, Material,
 * Tratamento, SKU, Detalhes ou Valor Total na edição da OS, impedindo que a OS Impressa ou os Cards
 * continuem exibindo produtos/preços antigos vindos do carrinho do PDV.
 */
const buildSyncedEditedItems = (osData = {}, formData = {}, targetSubtotal = 0, isCortesiaEdit = false) => {
  let existingItems = [];
  if (Array.isArray(osData?.itens)) {
    existingItems = osData.itens.map(it => (it && typeof it === 'object' ? { ...it } : it)).filter(Boolean);
  } else if (typeof osData?.ITENS_JSON === 'string' && osData.ITENS_JSON.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(osData.ITENS_JSON);
      if (Array.isArray(parsed)) existingItems = parsed.map(it => (it && typeof it === 'object' ? { ...it } : it)).filter(Boolean);
    } catch {}
  }

  const prevArm = String(osData['ARMAÇÃO'] || osData['Armação'] || osData.armacao || '').trim();
  const prevLen = String(osData['LENTE'] || osData['Lente'] || osData.lente || '').trim();
  const nextArm = String(formData.armacao || '').trim();
  const nextLen = String(formData.lente || '').trim();
  const prevTotal = cleanVal(osData['SUBTOTAL'] ?? osData.subtotal ?? osData['VALOR TOTAL'] ?? osData['VALOR DA VENDA'] ?? 0);
  const nextSubtotal = Number(targetSubtotal || 0);

  const productChanged =
    nextArm !== prevArm ||
    nextLen !== prevLen ||
    String(formData.cor || '').trim() !== String(osData['COR'] || osData['Cor'] || osData.cor || '').trim() ||
    String(formData.material || '').trim() !== String(osData['MATERIAL'] || osData['Material'] || osData.material || '').trim() ||
    String(formData.tratamento || '').trim() !== String(osData['TRATAMENTO'] || osData['Tratamento'] || osData.tratamento || '').trim() ||
    String(formData.referenciaSku || '').trim() !== String(osData['REFERENCIA_SKU'] || osData.referenciaSku || osData['CODIGO'] || '').trim() ||
    String(formData.detalhes || '').trim() !== String(osData['DETALHES'] || osData.detalhes || '').trim();

  const priceChanged = Math.abs(nextSubtotal - prevTotal) > 0.01;

  if (existingItems.length === 0) return existingItems;
  if (!productChanged && !priceChanged && !isCortesiaEdit) return existingItems;

  const isFrameItem = (it) => {
    const t = String(it?.type || it?.tipo || it?.categoria || '').toLowerCase();
    const n = String(it?.nome || it?.produto || it?.PRODUTO || '').toLowerCase();
    return t.includes('armac') || t.includes('armaç') || n.includes('armaç') || n.includes('armac');
  };
  const isLensItem = (it) => {
    const t = String(it?.type || it?.tipo || it?.categoria || '').toLowerCase();
    const n = String(it?.nome || it?.produto || it?.PRODUTO || '').toLowerCase();
    return t.includes('lent') || n.includes('lente');
  };

  let updatedFrame = false;
  let updatedLens = false;

  const nextItems = existingItems
    .map((it) => {
      if (!it || typeof it !== 'object') return it;
      if (isFrameItem(it) && !updatedFrame) {
        updatedFrame = true;
        if (!nextArm) return null; // Operador removeu a armação
        return {
          ...it,
          nome: nextArm,
          descricao: nextArm,
          produto: nextArm,
          PRODUTO: nextArm,
          cor: formData.cor || '',
          material: formData.material || '',
          referenciaSku: formData.referenciaSku || '',
          ref: formData.referenciaSku || '',
          sku: formData.referenciaSku || '',
          codigo: formData.referenciaSku || '',
          detalhes: formData.detalhes || ''
        };
      }
      if (isLensItem(it) && !updatedLens) {
        updatedLens = true;
        if (!nextLen) return null; // Operador removeu a lente
        return {
          ...it,
          nome: nextLen,
          descricao: nextLen,
          produto: nextLen,
          PRODUTO: nextLen,
          material: formData.material || '',
          tratamento: formData.tratamento || '',
          detalhes: formData.detalhes || ''
        };
      }
      return it;
    })
    .filter(Boolean);

  if (nextArm && !updatedFrame) {
    nextItems.unshift({
      type: 'armacoes',
      tipo: 'Armação',
      nome: nextArm,
      produto: nextArm,
      qtd: 1,
      cor: formData.cor || '',
      material: formData.material || '',
      referenciaSku: formData.referenciaSku || '',
      detalhes: formData.detalhes || '',
      preco: 0,
      subtotal: 0
    });
  }
  if (nextLen && !updatedLens) {
    nextItems.push({
      type: 'lentes',
      tipo: 'Lente',
      nome: nextLen,
      produto: nextLen,
      qtd: 1,
      material: formData.material || '',
      tratamento: formData.tratamento || '',
      detalhes: formData.detalhes || '',
      preco: 0,
      subtotal: 0
    });
  }

  // Se o subtotal/total foi editado, reajusta proporcionalmente (ou no único item) para não exibir preços velhos do carrinho na OS impressa
  if ((priceChanged || isCortesiaEdit) && nextItems.length > 0) {
    const targetSum = nextSubtotal > 0 ? nextSubtotal : 0;
    const paidItems = nextItems.filter(it => !/brinde|cortesia/i.test(String(it.type || it.tipo || '')));
    if (paidItems.length === 1) {
      const qty = Math.max(1, Number(paidItems[0].qtd || paidItems[0].quantidade || 1));
      const unitP = Number((targetSum / qty).toFixed(2));
      const lineSub = Number(targetSum.toFixed(2));
      paidItems[0].preco = unitP;
      paidItems[0].valor = unitP;
      paidItems[0].subtotal = lineSub;
      paidItems[0].total = lineSub;
    } else if (paidItems.length > 1) {
      const currentSum = paidItems.reduce((acc, it) => acc + (cleanVal(it.subtotal ?? it.total ?? it.preco) || 0), 0);
      if (targetSum > 0) {
        let running = 0;
        paidItems.forEach((it, idx) => {
          const prevSub = currentSum > 0 ? (cleanVal(it.subtotal ?? it.total ?? it.preco) || 0) : 1;
          const denom = currentSum > 0 ? currentSum : paidItems.length;
          const qty = Math.max(1, Number(it.qtd || it.quantidade || 1));
          const newSub = idx === paidItems.length - 1
            ? Number(Math.max(0, targetSum - running).toFixed(2))
            : Number(((prevSub / denom) * targetSum).toFixed(2));
          running += newSub;
          const unitP = Number((newSub / qty).toFixed(2));
          it.subtotal = newSub;
          it.total = newSub;
          it.preco = unitP;
          it.valor = unitP;
        });
      } else {
        paidItems.forEach(it => {
          it.subtotal = 0;
          it.total = 0;
          it.preco = 0;
          it.valor = 0;
        });
      }
    }
  }

  return nextItems;
};

const buildDioptriaSummaryString = (fd = {}) => {
  const parts = [];
  if (fd.odEsf || fd.odCil || fd.odEixo) {
    parts.push(`OD: ${fd.odEsf || '0.00'}/${fd.odCil || '0.00'}${fd.odEixo ? ` (${fd.odEixo}°)` : ''}`);
  }
  if (fd.oeEsf || fd.oeCil || fd.oeEixo) {
    parts.push(`OE: ${fd.oeEsf || '0.00'}/${fd.oeCil || '0.00'}${fd.oeEixo ? ` (${fd.oeEixo}°)` : ''}`);
  }
  if (fd.adicao) {
    parts.push(`AD: ${fd.adicao}`);
  }
  return parts.join(' ');
};

const parseCurrency = cleanVal;

const formatSafeDate = (dStr) => {
  if (!dStr) return new Date().toLocaleDateString('pt-BR');
  if (dStr.includes('/')) return dStr;
  const parts = dStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dStr;
};

const getInstallmentDate = (firstDateStr, offset) => {
  if (!firstDateStr) {
    const d = new Date();
    d.setDate(d.getDate() + 30 * (offset + 1));
    return d.toISOString().split('T')[0];
  }
  const parts = firstDateStr.split('-');
  if (parts.length === 3) {
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    d.setMonth(d.getMonth() + offset);
    return d.toISOString().split('T')[0];
  }
  return firstDateStr;
};

const formatEditMethodLabel = (method, installments = 1) => {
  const m = String(method || '').toLowerCase();
  const n = parseInt(installments, 10) || 1;
  if (m === 'pix') return 'PIX';
  if (m === 'debito') return 'Cartão de Débito';
  if (m === 'credito') return n > 1 ? `Cartão de Crédito (${n}x)` : 'Cartão de Crédito';
  if (m === 'carne' || m === 'boleto') return n > 1 ? `Boleto (${n}x)` : 'Boleto';
  if (m === 'dinheiro') return 'Dinheiro';
  if (m === 'combinar' || /combinar|retirada/i.test(m)) return 'A Combinar na Retirada';
  return method || '';
};

const buildPaymentObject = (method, val, cashReceivedVal, installmentsCount, dueDate, customDates = {}, stage = 'entrada') => {
  let texto = '';
  let parcelasDetalhe = [];
  let trocoLocal = 0;
  const n = parseInt(installmentsCount, 10) || 1;
  const valorNumerico = Math.max(0, cleanVal(val));
  const isBoletoMethod = method === 'carne' || method === 'boleto';
  const isCombinarMethod = method === 'combinar';
  const effectiveStage = (isBoletoMethod || isCombinarMethod) ? 'restante' : (stage === 'restante' ? 'restante' : 'entrada');
  const stageTag = effectiveStage === 'restante' && !isBoletoMethod && !isCombinarMethod ? ' (Restante)' : '';

  if (method === 'dinheiro') {
    const recebido = cleanVal(cashReceivedVal) || valorNumerico;
    trocoLocal = Math.max(0, recebido - valorNumerico);
    texto = `💵 Dinheiro${stageTag}: ${fmtMoeda(valorNumerico)}${trocoLocal > 0 ? ` (Recebido: ${fmtMoeda(recebido)} | Troco: ${fmtMoeda(trocoLocal)})` : ''}`;
  } else if (method === 'pix') {
    texto = `⚡ PIX${stageTag}: ${fmtMoeda(valorNumerico)}`;
  } else if (method === 'debito') {
    texto = `💳 Cartão Débito${stageTag}: ${fmtMoeda(valorNumerico)}`;
  } else if (method === 'credito') {
    const vParc = n > 0 ? valorNumerico / n : valorNumerico;
    if (n > 1) {
      for (let i = 1; i <= n; i++) {
        parcelasDetalhe.push({
          numero: i,
          totalParcelas: n,
          valor: vParc.toFixed(2).replace('.', ',')
        });
      }
      texto = `💳 Cartão Crédito (${effectiveStage === 'restante' ? 'Restante - ' : ''}${n}x de ${fmtMoeda(vParc)}): ${fmtMoeda(valorNumerico)}`;
    } else {
      texto = `💳 Cartão Crédito (${effectiveStage === 'restante' ? 'Restante - ' : ''}1x à vista): ${fmtMoeda(valorNumerico)}`;
    }
  } else if (method === 'combinar') {
    texto = `🤝 A Combinar na Retirada (Restante): ${fmtMoeda(valorNumerico)}`;
  } else if (method === 'carne' || method === 'boleto') {
    const vParc = n > 0 ? valorNumerico / n : valorNumerico;
    for (let i = 1; i <= n; i++) {
      const rawDue = customDates[i] || getInstallmentDate(dueDate, i - 1);
      const formattedDue = formatSafeDate(rawDue);
      parcelasDetalhe.push({
        numero: i,
        totalParcelas: n,
        vencimento: formattedDue,
        valor: vParc.toFixed(2).replace('.', ',')
      });
    }
    const vencsTexto = parcelasDetalhe.map(p => `${p.numero}ª ${p.vencimento}`).join(', ');
    texto = `📄 Boleto (${n}x de ${fmtMoeda(vParc)} | Venc: ${vencsTexto}): ${fmtMoeda(valorNumerico)}`;
  }

  return {
    id: `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
    metodo: method,
    stage: effectiveStage,
    installments: n,
    valor: valorNumerico,
    texto,
    parcelas: parcelasDetalhe,
    troco: trocoLocal,
    valorRecebido: cleanVal(cashReceivedVal)
  };
};

const parsePaymentsFromString = (fpStr, totalExpected, defaultDue, entradaExpected = 0, restanteExpected = 0) => {
  if (!fpStr || typeof fpStr !== 'string') return null;
  const parts = fpStr.split(/\n|\s*\+\s*/).map(s => s.trim()).filter(Boolean);
  if (parts.length <= 1) return null;
  
  let accEntrada = 0;
  const parsed = [];
  for (const part of parts) {
    let metodo = 'dinheiro';
    if (/pix/i.test(part)) metodo = 'pix';
    else if (/d[eé]bito/i.test(part)) metodo = 'debito';
    else if (/cr[eé]dito/i.test(part)) metodo = 'credito';
    else if (/boleto|carn[eê]/i.test(part)) metodo = 'carne';
    else if (/combinar|retirada/i.test(part)) metodo = 'combinar';
    
    const xMatch = part.match(/(\d+)x/i);
    const n = xMatch ? parseInt(xMatch[1], 10) : 1;
    
    const valMatches = [...part.matchAll(/R\$\s*([\d.,]+)/gi)];
    let val = 0;
    if (valMatches.length > 0) {
      val = cleanVal(valMatches[valMatches.length - 1][1]);
    }
    
    if (val > 0) {
      let stage = 'entrada';
      if (metodo === 'carne' || metodo === 'combinar' || /restante|falta|na retirada|na entrega|a pagar|a prazo/i.test(part)) {
        stage = 'restante';
      } else if (!/entrada|sinal/i.test(part) && restanteExpected > 0 && entradaExpected > 0 && accEntrada >= entradaExpected - 0.05 && Math.abs(val - restanteExpected) < 0.05) {
        stage = 'restante';
      }
      if (stage === 'entrada') accEntrada += val;
      parsed.push(buildPaymentObject(metodo, val, val, n, defaultDue, {}, stage));
    }
  }
  return parsed.length > 0 ? parsed : null;
};

const EditOSModal = ({
  isOpen,
  onClose,
  osData,
  clientData,
  currentUser,
  salesData = [],
  onSave
}) => {
  const normalizedEditRole = String(currentUser?.role || '').trim().toLowerCase();
  const isAdmin = ['admin', 'administrativo'].includes(normalizedEditRole);
  const [formData, setFormData] = useState({
    numeroOS: '',
    unidade: 'Cajati',
    status: 'Aguardando Confirmação',
    pacienteNome: '',
    armacao: '',
    lente: '',
    laboratorio: '',
    medico: '',
    dataVenda: '',
    dataEntrega: '',
    dataChegada: '',
    dataRetirada: '',
    valorTotal: '',
    valorEntrada: '',
    restante: '',
    formaPagamentoEntrada: '',
    formaPagamentoRestante: '',
    formasPagamento: '',
    observacoes: '',
    fotoReceita: '',
    odEsf: '',
    odCil: '',
    odEixo: '',
    odDnp: '',
    odAlt: '',
    odDp: '',
    odOpa: '',
    oeEsf: '',
    oeCil: '',
    oeEixo: '',
    oeDnp: '',
    oeAlt: '',
    oeDp: '',
    oeOpa: '',
    odPertoEsf: '',
    odPertoCil: '',
    odPertoEixo: '',
    odPertoDnp: '',
    odPertoAlt: '',
    odPertoDp: '',
    odPertoOpa: '',
    oePertoEsf: '',
    oePertoCil: '',
    oePertoEixo: '',
    oePertoDnp: '',
    oePertoAlt: '',
    oePertoDp: '',
    oePertoOpa: '',
    adicao: '',
    cor: '',
    material: '',
    tratamento: '',
    referenciaSku: '',
    detalhes: '',
    ponteAro: '',
    diagonalMaior: '',
    alturaVertical: '',
    ponte: '',
    aro: '',
    boletoTitularTipo: 'cliente',
    boletoTitularType: 'cliente',
    boletoPagadorNome: '',
    boletoPagadorCpf: '',
    customRespName: '',
    customRespCpf: '',
    instagram: '',
    facebook: '',
    tiktok: '',
    responsavelInstagram: '',
    responsavelFacebook: '',
    responsavelTiktok: ''
  });

  const [activeTab, setActiveTab] = useState('geral'); // 'geral', 'receita', 'financeiro'

  // Construtor Dinâmico de Formas de Pagamento (Idêntico ao Caixa / PDV)
  const [payments, setPayments] = useState([]);
  const [currentMethod, setCurrentMethod] = useState('dinheiro'); // 'dinheiro', 'pix', 'debito', 'credito', 'carne'
  const [currentStage, setCurrentStage] = useState('entrada'); // 'entrada' | 'restante'
  const [paymentInputVal, setPaymentInputVal] = useState('');
  const [payInstallments, setPayInstallments] = useState(1);
  const [payFirstDueDate, setPayFirstDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split('T')[0];
  });
  const [customDueDates, setCustomDueDates] = useState({});
  const [cashTendered, setCashTendered] = useState('');

  // 🏷️ Desconto Extra (R$ ou %) e Modo Cortesia (100% de Desconto) — Idêntico ao PDV
  const [subtotalBase, setSubtotalBase] = useState(0);
  const [subtotalInput, setSubtotalInput] = useState('');
  const [discountType, setDiscountType] = useState('VALOR'); // 'VALOR' | 'PORCENTAGEM'
  const [discountInput, setDiscountInput] = useState('');
  const [isCortesia, setIsCortesia] = useState(false);
  const [voucherDiscountBase, setVoucherDiscountBase] = useState(0);

  // 🛡️ Guarda de sessão aberta: impede que atualizações em segundo plano do Firestore apaguem os campos enquanto o operador edita a OS
  const initializedOsKeyRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !osData) {
      initializedOsKeyRef.current = null;
      return;
    }
    const osSessionKey = String(
      osData.id || osData._id || osData.saleId ||
      osData['OS DA VENDA'] || osData['OS'] || osData.numeroOS || osData.osNumber || 'open'
    );
    if (initializedOsKeyRef.current === osSessionKey) {
      return;
    }
    initializedOsKeyRef.current = osSessionKey;
    if (osData) {
      const rawNumOS = String(osData['OS DA VENDA'] || osData['OS'] || osData['VENDA_OS'] || osData['OS da COMPRA'] || osData.numeroOS || osData.osNumber || osData['Nº DA OS'] || osData['Num OS'] || '').trim();
      const resolvedUnit = normalizeStoreCity(
        resolveOSUnit(osData, clientData),
        'Cajati'
      );
      const numOS = rawNumOS || calculateNextBaseOS(resolvedUnit, salesData);
      const resolvedFin = resolveOSFinancials(osData);
      const totalNum = resolvedFin.total;
      const entradaNum = resolvedFin.entrada;
      const restanteNum = resolvedFin.restante;
      const fpStr = osData['FORMAS_PAGAMENTO'] || osData['FORMA_PAGTO'] || osData['FORMA DE PAGAMENTO'] || osData['MEIO_PAGAMENTO'] || '';

      // Inicializa estado de Desconto (R$ / %) e Cortesia (100%)
      const initIsCortesia = Boolean(
        resolvedFin.isCortesia ||
        osData.isCortesia === true ||
        osData.CORTESIA === true ||
        String(osData.CORTESIA || '').toLowerCase() === 'sim' ||
        String(fpStr).toLowerCase().includes('cortesia')
      );
      const initVoucherDesc = Number(resolvedFin.descontoVoucher || 0);
      const initSubtotal = Number(resolvedFin.subtotal || totalNum || 0);
      const rawTipoDesc = String(osData['TIPO_DESCONTO'] || osData['tipo_desconto'] || osData['descontoTipo'] || '').toUpperCase();
      const initDescType = (rawTipoDesc === 'PORCENTAGEM' || rawTipoDesc === 'PERCENTUAL' || rawTipoDesc === '%')
        ? 'PORCENTAGEM'
        : 'VALOR';
      const initDescVal = Number(resolvedFin.desconto || 0);
      const initDescPct = Number(resolvedFin.descontoPercentual || 0);

      setSubtotalBase(initSubtotal);
      setSubtotalInput(initSubtotal > 0 ? formatMoney(initSubtotal) : '');
      setVoucherDiscountBase(initVoucherDesc);
      setIsCortesia(initIsCortesia);
      setDiscountType(initDescType);
      if (initIsCortesia) {
        setDiscountInput('');
      } else if (initDescType === 'PORCENTAGEM' && initDescPct > 0) {
        setDiscountInput(String(initDescPct).replace('.', ','));
      } else if (initDescVal > 0) {
        setDiscountInput(formatMoney(initDescVal));
      } else {
        setDiscountInput('');
      }
      const rawFormaEntrada = osData['FORMA_ENTRADA'] || osData['formaPagamentoEntrada'] || '';
      const rawFormaRestante = osData['FORMA_RESTANTE'] || osData['formaPagamentoRestante'] || '';
      const rawPaciente = osData['PACIENTE'] || osData['NOME_BENEFICIARIO'] || osData['CLIENTE_BENEFICIARIO'] || osData['nomePessoa'] || osData['beneficiario'] || '';

      // 🛡️ Resolver Responsável Legal real (NUNCA confundir BOLETO_PAGADOR_NOME do próprio titular com o Responsável Legal!)
      const resolvedEditResp = resolveDistinctResponsible(osData, clientData);
      const respN = resolvedEditResp.respName;
      const respC = resolvedEditResp.respCpf;
      const initialTitular = osData['BOLETO_TITULAR_TIPO'] || osData['boletoTitularTipo'] || osData['TITULAR_BOLETO'] || 'cliente';
      const initialDeliveryDates = extractOSDeliveryDates(osData, osData['STATUS_OS'] || osData['SITUAÇÃO'] || '');

      setFormData({
        numeroOS: numOS,
        unidade: resolvedUnit,
        status: osData['STATUS_OS'] || osData['SITUAÇÃO'] || 'No Laboratório',
        pacienteNome: rawPaciente,
        armacao: osData['ARMAÇÃO'] || osData['Armação'] || ((!osData['LENTE'] && !osData['Lente'] && !/lente/i.test(String(osData['PRODUTO'] || ''))) ? (osData['PRODUTO'] || '') : ''),
        lente: osData['LENTE'] || osData['Lente'] || '',
        cor: osData['COR'] || osData['Cor'] || '',
        material: osData['MATERIAL'] || osData['Material'] || '',
        tratamento: osData['TRATAMENTO'] || osData['Tratamento'] || '',
        referenciaSku: osData['REFERENCIA_SKU'] || osData['referenciaSku'] || osData['CODIGO'] || '',
        detalhes: osData['DETALHES'] || osData['detalhes'] || osData['DETALHES_PRODUTO'] || osData['OBS_PRODUTO'] || '',
        boletoTitularTipo: initialTitular,
        boletoTitularType: initialTitular,
        boletoPagadorNome: respN || osData['CLIENTE'] || '',
        boletoPagadorCpf: respC || osData['CPF'] || '',
        customRespName: respN,
        customRespCpf: respC,
        laboratorio: osData['LABORATORIO'] || osData['Laboratório'] || osData['LAB'] || '',
        medico: osData['MEDICO'] || osData['Médico'] || '',
        dataVenda: osData['DATA  DA VENDA'] || osData['DATA DA VENDA'] || osData['DATA_VENDA'] || osData['Data da Venda'] || osData['data_venda'] || osData['dataVenda'] || osData['DATA'] || osData['Data'] || '',
        dataEntrega: initialDeliveryDates.dtEntrega,
        dataChegada: initialDeliveryDates.dtChegada,
        dataRetirada: initialDeliveryDates.dtRetirada,
        valorTotal: formatMoney(totalNum),
        valorEntrada: formatMoney(entradaNum),
        restante: formatMoney(restanteNum),
        formaPagamentoEntrada: rawFormaEntrada,
        formaPagamentoRestante: rawFormaRestante,
        formasPagamento: fpStr,
        observacoes: osData['OBSERVACOES'] || osData['OBS'] || osData['Observações'] || '',
        // Prescrição OD
        odEsf: osData['OD_ESF'] || osData['odEsf'] || osData['OD ESF'] || '',
        odCil: osData['OD_CIL'] || osData['odCil'] || osData['OD CIL'] || '',
        odEixo: osData['OD_EIXO'] || osData['odEixo'] || osData['OD EIXO'] || '',
        odDnp: osData['OD_DNP'] || osData['odDnp'] || osData['OD DNP'] || '',
        odAlt: osData['OD_ALT'] || osData['odAlt'] || osData['OD ALT'] || '',
        odDp: osData['OD_DP'] || osData['odDp'] || osData['OD DP'] || '',
        odOpa: osData['OD_OPA'] || osData['odOpa'] || osData['OD OPA'] || '',
        // Prescrição OE
        oeEsf: osData['OE_ESF'] || osData['oeEsf'] || osData['OE ESF'] || '',
        oeCil: osData['OE_CIL'] || osData['oeCil'] || osData['OE CIL'] || '',
        oeEixo: osData['OE_EIXO'] || osData['oeEixo'] || osData['OE EIXO'] || '',
        oeDnp: osData['OE_DNP'] || osData['oeDnp'] || osData['OE DNP'] || '',
        oeAlt: osData['OE_ALT'] || osData['oeAlt'] || osData['OE ALT'] || '',
        oeDp: osData['OE_DP'] || osData['oeDp'] || osData['OE DP'] || '',
        oeOpa: osData['OE_OPA'] || osData['oeOpa'] || osData['OE OPA'] || '',
        // Perto OD
        odPertoEsf: osData['OD_PERTO_ESF'] || osData['odPertoEsf'] || '',
        odPertoCil: osData['OD_PERTO_CIL'] || osData['odPertoCil'] || '',
        odPertoEixo: osData['OD_PERTO_EIXO'] || osData['odPertoEixo'] || '',
        odPertoDnp: osData['OD_PERTO_DNP'] || osData['odPertoDnp'] || '',
        odPertoAlt: osData['OD_PERTO_ALT'] || osData['odPertoAlt'] || '',
        odPertoDp: osData['OD_PERTO_DP'] || osData['odPertoDp'] || '',
        odPertoOpa: osData['OD_PERTO_OPA'] || osData['odPertoOpa'] || '',
        // Perto OE
        oePertoEsf: osData['OE_PERTO_ESF'] || osData['oePertoEsf'] || '',
        oePertoCil: osData['OE_PERTO_CIL'] || osData['oePertoCil'] || '',
        oePertoEixo: osData['OE_PERTO_EIXO'] || osData['oePertoEixo'] || '',
        oePertoDnp: osData['OE_PERTO_DNP'] || osData['oePertoDnp'] || '',
        oePertoAlt: osData['OE_PERTO_ALT'] || osData['oePertoAlt'] || '',
        oePertoDp: osData['OE_PERTO_DP'] || osData['oePertoDp'] || '',
        oePertoOpa: osData['OE_PERTO_OPA'] || osData['oePertoOpa'] || '',
        // Adição
        adicao: osData['ADICAO'] || osData['adicao'] || osData['ADIÇÃO'] || '',
        // Medidas da Armação (Laboratório)
        ponteAro: osData['PONTE_ARO'] || osData['ponteAro'] || '',
        diagonalMaior: osData['DIAGONAL_MAIOR'] || osData['diagonalMaior'] || '',
        alturaVertical: osData['ALTURA_VERTICAL'] || osData['alturaVertical'] || '',
        ponte: osData['PONTE'] || osData['ponte'] || '',
        aro: osData['ARO'] || osData['aro'] || '',
        instagram: osData['Instagram'] || osData['instagram'] || osData['INSTAGRAM'] || clientData?.['Instagram'] || clientData?.['instagram'] || clientData?.['INSTAGRAM'] || '',
        facebook: osData['Facebook'] || osData['facebook'] || osData['FACEBOOK'] || clientData?.['Facebook'] || clientData?.['facebook'] || clientData?.['FACEBOOK'] || '',
        tiktok: osData['TikTok'] || osData['tiktok'] || osData['TIKTOK'] || clientData?.['TikTok'] || clientData?.['tiktok'] || clientData?.['TIKTOK'] || '',
        responsavelInstagram: osData['Responsável Instagram'] || osData['responsavelInstagram'] || osData['RESPONSAVEL_INSTAGRAM'] || clientData?.['Responsável Instagram'] || clientData?.['RESPONSAVEL_INSTAGRAM'] || '',
        responsavelFacebook: osData['Responsável Facebook'] || osData['responsavelFacebook'] || osData['RESPONSAVEL_FACEBOOK'] || clientData?.['Responsável Facebook'] || clientData?.['RESPONSAVEL_FACEBOOK'] || '',
        responsavelTiktok: osData['Responsável TikTok'] || osData['responsavelTiktok'] || osData['RESPONSAVEL_TIKTOK'] || clientData?.['Responsável TikTok'] || clientData?.['RESPONSAVEL_TIKTOK'] || '',
        fotoReceita: osData['RECEITA_FOTO'] || osData['FOTO_RECEITA'] || osData['Foto da Receita'] || osData.fotoReceita || clientData?.['Foto da Receita'] || clientData?.['RECEITA_FOTO'] || clientData?.['FOTO_RECEITA'] || clientData?.fotoReceita || ''
      });

      // Inicializa pagamentos a partir dos dados existentes da OS
      let initialPays = [];
      let rawPayments = osData.payments;
      if (typeof rawPayments === 'string') {
        try { rawPayments = JSON.parse(rawPayments); } catch (e) {}
      }
      if (Array.isArray(rawPayments) && rawPayments.length > 0) {
        initialPays = rawPayments;
      } else {
        const parsedFromString = parsePaymentsFromString(fpStr, totalNum, payFirstDueDate, entradaNum, restanteNum);
        if (parsedFromString && parsedFromString.length > 0) {
          initialPays = parsedFromString;
        } else {
          let boletoParcs = [];
          try {
            if (osData.PARCELAS_JSON) boletoParcs = JSON.parse(osData.PARCELAS_JSON);
            else if (Array.isArray(osData.parcelas)) boletoParcs = osData.parcelas;
          } catch (e) {}

        if (boletoParcs.length > 0) {
          const boletoVal = restanteNum > 0 ? restanteNum : boletoParcs.reduce((acc, p) => acc + cleanVal(p.valor), 0);
          const n = boletoParcs.length;
          const vParc = boletoVal / n;
          const vencsTexto = boletoParcs.map(p => `${p.numero}ª ${p.vencimento}`).join(', ');
          initialPays.push({
            id: 'init_carne',
            metodo: 'carne',
            stage: 'restante',
            valor: boletoVal,
            texto: `📄 Boleto (${n}x de ${fmtMoeda(vParc)} | Venc: ${vencsTexto}): ${fmtMoeda(boletoVal)}`,
            parcelas: boletoParcs
          });

          if (entradaNum > 0) {
            let m = 'dinheiro';
            if (/pix/i.test(rawFormaEntrada || fpStr)) m = 'pix';
            else if (/d[eé]bito/i.test(rawFormaEntrada || fpStr)) m = 'debito';
            else if (/cr[eé]dito/i.test(rawFormaEntrada || fpStr)) m = 'credito';
            initialPays.unshift(buildPaymentObject(m, entradaNum, entradaNum, 1, '', {}, 'entrada'));
          }
        } else if (totalNum > 0) {
          const isApenasBoleto = /boleto|carn[eê]/i.test(fpStr) && !/dinheiro|pix|d[eé]bito|cr[eé]dito/i.test(fpStr);
          if (isApenasBoleto) {
            const match = fpStr.match(/(\d+)x/i);
            const n = match ? parseInt(match[1], 10) : 1;
            const defDue = new Date();
            defDue.setDate(defDue.getDate() + 30);
            initialPays.push(buildPaymentObject('carne', totalNum, totalNum, n, defDue.toISOString().split('T')[0], {}, 'restante'));
          } else if (entradaNum > 0 && restanteNum > 0) {
            let mEnt = 'dinheiro';
            const entRef = rawFormaEntrada || fpStr;
            if (/pix/i.test(entRef)) mEnt = 'pix';
            else if (/d[eé]bito/i.test(entRef)) mEnt = 'debito';
            else if (/cr[eé]dito/i.test(entRef)) mEnt = 'credito';
            initialPays.push(buildPaymentObject(mEnt, entradaNum, entradaNum, 1, '', {}, 'entrada'));

            let mRest = 'carne';
            const restRef = rawFormaRestante || fpStr;
            if (rawFormaRestante || /combinar|retirada/i.test(fpStr)) {
              const targetRestStr = rawFormaRestante || fpStr;
              if (/pix/i.test(targetRestStr)) mRest = 'pix';
              else if (/d[eé]bito/i.test(targetRestStr)) mRest = 'debito';
              else if (/cr[eé]dito/i.test(targetRestStr)) mRest = 'credito';
              else if (/dinheiro/i.test(targetRestStr)) mRest = 'dinheiro';
              else if (/combinar|retirada/i.test(targetRestStr)) mRest = 'combinar';
              else if (/boleto|carn[eê]/i.test(targetRestStr)) mRest = 'carne';
            }
            const xRestMatch = String(restRef).match(/(\d+)x/i);
            const nRest = xRestMatch ? parseInt(xRestMatch[1], 10) : 1;
            const defDue = new Date();
            defDue.setDate(defDue.getDate() + 30);
            initialPays.push(buildPaymentObject(mRest, restanteNum, restanteNum, nRest, defDue.toISOString().split('T')[0], {}, 'restante'));
          } else {
            const singleRef = (entradaNum === 0 && restanteNum > 0) ? (rawFormaRestante || fpStr) : (rawFormaEntrada || fpStr);
            let m = 'dinheiro';
            if (/pix/i.test(singleRef)) m = 'pix';
            else if (/d[eé]bito/i.test(singleRef)) m = 'debito';
            else if (/cr[eé]dito/i.test(singleRef)) m = 'credito';
            else if (/combinar|retirada/i.test(singleRef)) m = 'combinar';
            else if (/boleto|carn[eê]/i.test(singleRef)) m = 'carne';
            const xSingleMatch = String(singleRef || fpStr).match(/(\d+)x/i);
            const nSingle = xSingleMatch ? parseInt(xSingleMatch[1], 10) : 1;
            const defDue = new Date();
            defDue.setDate(defDue.getDate() + 30);
            const stageInit = (m === 'carne' || m === 'combinar' || (entradaNum === 0 && restanteNum > 0)) ? 'restante' : 'entrada';
            initialPays.push(buildPaymentObject(m, totalNum, totalNum, nSingle, defDue.toISOString().split('T')[0], {}, stageInit));
          }
        }
      }
    }
    setPayments(initialPays);
  }
}, [isOpen, osData]);

  if (!isOpen || !osData) return null;

  // Cálculos de Cobertura e Valores
  const discountCalc = calculateDiscountedOrderTotals({
    subtotal: subtotalBase > 0 ? subtotalBase : cleanVal(formData.valorTotal),
    discountType,
    discountInput,
    voucherDiscount: voucherDiscountBase,
    isCortesia
  });
  const totalFinal = isCortesia ? 0 : cleanVal(formData.valorTotal);
  const covered = isCortesia ? 0 : payments.reduce((acc, p) => acc + (cleanVal(p.valor) || 0), 0);
  const remaining = isCortesia ? 0 : Math.max(0, totalFinal - covered);
  const isFullyCovered = Boolean(isCortesia || (Math.abs(covered - totalFinal) < 0.01 && totalFinal > 0));

  const applyEditDiscountOrCortesia = (nextSubtotal, nextType, nextInput, nextCortesia) => {
    const calc = calculateDiscountedOrderTotals({
      subtotal: nextSubtotal,
      discountType: nextType,
      discountInput: nextInput,
      voucherDiscount: voucherDiscountBase,
      isCortesia: nextCortesia
    });
    setSubtotalBase(calc.subtotal);
    setDiscountType(nextType);
    setDiscountInput(nextInput);
    setIsCortesia(nextCortesia);
    if (nextCortesia) {
      setPayments([]);
      setFormData(prev => ({
        ...prev,
        valorTotal: '0,00',
        valorEntrada: '0,00',
        restante: '0,00',
        formaPagamentoEntrada: '',
        formaPagamentoRestante: '',
        formasPagamento: '🎁 Cortesia (100% Desconto)'
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        valorTotal: formatMoney(calc.totalFinal),
        formasPagamento: /cortesia/i.test(String(prev.formasPagamento || '')) ? '' : prev.formasPagamento
      }));
    }
  };

  const totalPagoImediato = payments.reduce((acc, p) => {
    const m = String(p.metodo || '').toLowerCase();
    if (m === 'boleto' || m === 'carne' || p.stage === 'restante') return acc;
    return acc + (cleanVal(p.valor) || 0);
  }, 0);

  const totalBoletoCarne = payments.reduce((acc, p) => {
    const m = String(p.metodo || '').toLowerCase();
    if (m === 'boleto' || m === 'carne' || p.stage === 'restante') return acc + (cleanVal(p.valor) || 0);
    return acc;
  }, 0);

  const handleChange = (field, value) => {
    if (field === 'boletoTitularType' || field === 'boletoTitularTipo') {
      setFormData(prev => ({
        ...prev,
        boletoTitularType: value,
        boletoTitularTipo: value
      }));
      return;
    }
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  // Adicionar forma de pagamento à lista fracionada
  const handleAddPayment = () => {
    if (payments.length > 0 && isFullyCovered) {
      alert(`O valor total da OS (${fmtMoeda(totalFinal)}) já está 100% coberto. Se deseja alterar as formas de pagamento, remova um pagamento clicando na lixeira 🗑️ abaixo.`);
      return;
    }

    if (currentMethod === 'carne' && String(clientData?.['Status de Pagamento'] || '').toLowerCase() === 'inadimplente') {
      const clientName = clientData?.['Nome Completo'] || clientData?.['NOME'] || 'o cliente';
      const allow = window.confirm(
        `⚠️ ALERTA DE RISCO DE CRÉDITO:\n\n${clientName} possui pendências financeiras registradas no cadastro.\n\nDeseja autorizar o parcelamento em BOLETO para este cliente?`
      );
      if (!allow) return;
    }

    const rawVal = cleanVal(paymentInputVal) || (currentMethod === 'dinheiro' ? cleanVal(cashTendered) : 0) || remaining;
    const val = remaining > 0 ? Math.min(rawVal, remaining) : (rawVal || totalFinal);

    if (val <= 0) {
      alert('Informe o valor a ser pago nesta forma de pagamento.');
      return;
    }

    const effectiveStage = (currentMethod === 'carne' || currentMethod === 'combinar') ? 'restante' : currentStage;
    const newPay = buildPaymentObject(currentMethod, val, cashTendered, payInstallments, payFirstDueDate, customDueDates, effectiveStage);
    const nextList = [...payments, newPay];
    setPayments(nextList);
    setPaymentInputVal('');
    setCashTendered('');
    setPayInstallments(1);
    setCustomDueDates({});
    const nextCov = nextList.reduce((acc, p) => acc + (cleanVal(p.valor) || 0), 0);
    if (effectiveStage === 'entrada' && totalFinal > nextCov + 0.01) {
      setCurrentStage('restante');
    } else {
      setCurrentStage('entrada');
    }
  };

  const togglePaymentStage = (id) => {
    setPayments(prev => prev.map(p => {
      if (p.id !== id || p.metodo === 'carne' || p.metodo === 'boleto' || p.metodo === 'combinar') return p;
      const nextStage = p.stage === 'restante' ? 'entrada' : 'restante';
      const rebuilt = buildPaymentObject(p.metodo, p.valor, p.valorRecebido || p.valor, p.installments || (p.parcelas?.length || 1), payFirstDueDate, {}, nextStage);
      return {
        ...p,
        stage: nextStage,
        texto: rebuilt.texto
      };
    }));
  };

  const removePayment = (id) => {
    setPayments(prev => prev.filter(p => p.id !== id));
  };

  const handleClearPayments = () => {
    setPayments([]);
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    const osNumSubmitStr = String(formData.numeroOS || osData?.['OS DA VENDA'] || osData?.['OS'] || osData?.numeroOS || '').trim();
    const isPrimaryOSByNum = Number(osData?.osIndex) === 1 || /-1$/.test(osNumSubmitStr);
    const isCortesiaEdit = Boolean(isCortesia || discountCalc.effectiveIsCortesia);
    const isSecondary = !isPrimaryOSByNum && Boolean(
      osData?.isSecondaryOS || 
      (!isCortesiaEdit && (
        osData?.FINANCEIRO_UNIFICADO ||
        osData?.financeiroUnificado ||
        osData?.cobrançaUnica ||
        osData?.COBRANCA_UNICA
      ) && (cleanVal(osData?.['VALOR TOTAL']) === 0 || osData?.['VALOR TOTAL'] === '0,00'))
    );

    const resolvedSubmitUnit = normalizeStoreCity(formData.unidade || resolveOSUnit(osData, clientData), 'Cajati');
    const rawCandidateOS = (formData.numeroOS && formData.numeroOS.trim()) || osData['OS DA VENDA'] || osData['OS'] || osData['VENDA_OS'] || osData['numeroOS'] || '';
    const finalNumeroOS = enforceCityOSPrefix(rawCandidateOS, resolvedSubmitUnit, salesData, {
      preserveExistingValidFormat: true,
      osIndex: osData?.osIndex || null,
      totalOS: osData?.totalOS || (Array.isArray(osData?.allLinkedOS) ? osData.allLinkedOS.length : 1)
    });
    const oldOSNumber = String(osData['OS DA VENDA'] || osData['OS'] || osData['VENDA_OS'] || osData['OS da COMPRA'] || osData.numeroOS || '').trim();
    const updatedLinkedOS = Array.isArray(osData.allLinkedOS)
      ? osData.allLinkedOS.map(num => String(num).trim().toLowerCase() === oldOSNumber.toLowerCase() ? finalNumeroOS : num)
      : [finalNumeroOS];

    // Respeita literalmente o Responsável editado ou limpo pelo usuário no formulário
    const effectiveRespName = String(formData.customRespName || '').trim();
    const effectiveRespCpf = effectiveRespName ? String(formData.customRespCpf || '').trim() : '';
    const respExplicitlyCleared = !effectiveRespName;

    const isRespTitular = (formData.boletoTitularType === 'responsavel' || formData.boletoTitularTipo === 'responsavel') && Boolean(effectiveRespName);
    const titularPagadorName = isRespTitular
      ? effectiveRespName
      : (osData?.['CLIENTE'] || 'Cliente');
    const titularPagadorCpf = isRespTitular
      ? effectiveRespCpf
      : (osData?.['CPF'] || '');

    if (isSecondary) {
      const secNormDate = buildNormalizedDateTime(formData.dataVenda, osData.hora || osData.HORA);

      // Identifica se a OS estava aguardando confirmação ou sob solicitação de ajuste (NUNCA confundir Em Produção / Pronto para Retirada com Amarelo de ajuste!)
      const isSecProductionStatus = ['No Laboratório', 'Aguardando Lente', 'Em Produção', 'Pronto para Retirada', 'Pendente de Entrega', 'Entregue', 'Cancelada'].includes(osData['STATUS_OS']);
      const wasAwaitingConfirmation = !isSecProductionStatus && (
        osData['STATUS_OS'] === 'Aguardando Confirmação' ||
        osData['STATUS_OS'] === 'Pendente de Correção' ||
        osData['STATUS_OS'] === 'Ajustada / Editada' ||
        osData['COR_SEMAFORO'] === 'Azul' ||
        (osData['COR_SEMAFORO'] === 'Amarelo' && Boolean(osData['MOTIVO_AJUSTE'] || osData.motivoAjuste || osData['STATUS_OS'] === 'Pendente de Correção')) ||
        osData['COR_SEMAFORO'] === 'Roxo' ||
        Boolean(osData['MOTIVO_AJUSTE'] || osData.motivoAjuste) ||
        osData['PAGAMENTO_CONFERIDO'] === 'Pendente de Ajuste' ||
        osData['PAGAMENTO_CONFERIDO'] === 'Pendente' ||
        osData['PAGAMENTO_CONFERIDO'] === 'Não' ||
        osData['PAGAMENTO_CONFERIDO'] === false ||
        !osData['STATUS_OS']
      );

      const originalSecStatus = osData['STATUS_OS'] || osData['SITUAÇÃO'] || 'No Laboratório';
      const userChangedSecStatus = Boolean(formData.status && formData.status !== originalSecStatus);
      const finalStatusOS = userChangedSecStatus
        ? formData.status
        : (wasAwaitingConfirmation ? 'Ajustada / Editada' : originalSecStatus);
      const finalCorSemaforo = finalStatusOS === 'Entregue'
        ? 'Verde'
        : finalStatusOS === 'Pendente de Entrega'
        ? 'Branco'
        : finalStatusOS === 'Pendente de Correção'
        ? 'Amarelo'
        : finalStatusOS === 'Ajustada / Editada'
        ? 'Roxo'
        : finalStatusOS === 'Aguardando Confirmação'
        ? 'Azul'
        : 'Vermelho';
      const secSyncedItems = buildSyncedEditedItems(osData, formData, 0, false);
      const secDioptriaStr = buildDioptriaSummaryString(formData);
      const secWasAdjusted = finalStatusOS === 'Ajustada / Editada' || wasAwaitingConfirmation;

      const updatedRow = {
        ...osData,
        'OS DA VENDA': finalNumeroOS,
        'OS': finalNumeroOS,
        'VENDA_OS': finalNumeroOS,
        'OS da COMPRA': finalNumeroOS,
        'OS da VENDA': finalNumeroOS,
        'Nº DA OS': finalNumeroOS,
        'Num OS': finalNumeroOS,
        'numeroOS': finalNumeroOS,
        'osNumber': finalNumeroOS,
        'osNumero': finalNumeroOS,
        'os': finalNumeroOS,
        'allLinkedOS': updatedLinkedOS,
        'STATUS_OS': finalStatusOS,
        'SITUAÇÃO': finalStatusOS,
        'STATUS': finalStatusOS,
        'status': finalStatusOS,
        'COR_SEMAFORO': finalCorSemaforo,
        'FOI_AJUSTADA': secWasAdjusted ? true : Boolean(osData['FOI_AJUSTADA']),
        'AJUSTE_REALIZADO': secWasAdjusted ? true : Boolean(osData['AJUSTE_REALIZADO']),
        'DATA_AJUSTE_REALIZADO': new Date().toLocaleDateString('pt-BR') + ' ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        'AJUSTADO_POR_USUARIO': currentUser?.username || 'Atendente',
        'DATA_ULTIMA_EDICAO': new Date().toISOString(),
        'MOTIVO_AJUSTE_ANTERIOR': osData['MOTIVO_AJUSTE'] || osData.motivoAjuste || osData['MOTIVO_AJUSTE_ANTERIOR'] || '',
        'MOTIVO_AJUSTE': '',
        'ITENS_AJUSTE_ANTERIOR': osData['ITENS_AJUSTE'] || osData.itensAjuste || osData['ITENS_AJUSTE_ANTERIOR'] || [],
        'ITENS_AJUSTE': [],
        'PAGAMENTO_CONFERIDO': 'Sim',
        'DUPLICATAS_GERADAS': true,
        'isSecondaryOS': true,
        'isMultiOS': true,
        'saleId': osData.saleId || osData.parentSaleId || '',
        'parentSaleId': osData.parentSaleId || osData.saleId || '',
        'FINANCEIRO_UNIFICADO': true,
        'COBRANCA_UNICA': true,
        'PACIENTE': formData.pacienteNome || '',
        'NOME_BENEFICIARIO': formData.pacienteNome || '',
        'CLIENTE_BENEFICIARIO': formData.pacienteNome || '',
        'nomePessoa': formData.pacienteNome || '',
        'beneficiario': formData.pacienteNome || '',
        'pacienteNome': formData.pacienteNome || '',
        'ARMAÇÃO': formData.armacao || '',
        'Armação': formData.armacao || '',
        'ARMACAO': formData.armacao || '',
        'armacao': formData.armacao || '',
        'LENTE': formData.lente || '',
        'Lente': formData.lente || '',
        'lente': formData.lente || '',
        'PRODUTO': [formData.armacao, formData.lente].filter(Boolean).join(' + ') || 'Óculos Completo',
        'Produto': [formData.armacao, formData.lente].filter(Boolean).join(' + ') || 'Óculos Completo',
        'COR': formData.cor || '',
        'Cor': formData.cor || '',
        'cor': formData.cor || '',
        'MATERIAL': formData.material || '',
        'Material': formData.material || '',
        'material': formData.material || '',
        'TRATAMENTO': formData.tratamento || '',
        'Tratamento': formData.tratamento || '',
        'tratamento': formData.tratamento || '',
        'REFERENCIA_SKU': formData.referenciaSku || '',
        'referenciaSku': formData.referenciaSku || '',
        'CODIGO': formData.referenciaSku || '',
        'DETALHES': formData.detalhes || '',
        'detalhes': formData.detalhes || '',
        'DETALHE': formData.detalhes || '',
        'DETALHES_PRODUTO': formData.detalhes || '',
        'DETALHE DO PRODUTO': formData.detalhes || '',
        'DETALHES DO PRODUTO': formData.detalhes || '',
        'OBS_PRODUTO': formData.detalhes || '',
        itens: secSyncedItems,
        ITENS_JSON: JSON.stringify(secSyncedItems),
        'BOLETO_TITULAR_TIPO': formData.boletoTitularType || formData.boletoTitularTipo || 'cliente',
        'boletoTitularTipo': formData.boletoTitularType || formData.boletoTitularTipo || 'cliente',
        'BOLETO_PAGADOR_NOME': titularPagadorName,
        'boletoPagadorNome': titularPagadorName,
        'BOLETO_PAGADOR_CPF': titularPagadorCpf,
        'boletoPagadorCpf': titularPagadorCpf,
        'TITULAR_BOLETO': isRespTitular ? 'Responsável' : 'Cliente',
        'titularBoleto': isRespTitular ? 'Responsável' : 'Cliente',
        'RESPONSAVEL_CLEARED': respExplicitlyCleared,
        'customRespName': effectiveRespName,
        'customRespCpf': effectiveRespCpf,
        'RESPONSAVEL_NOME': effectiveRespName,
        'RESPONSAVEL_CPF': effectiveRespCpf,
        'RESPONSAVEL_LEGAL': effectiveRespName,
        'RESPONSAVEL': effectiveRespName,
        'Responsável Nome': effectiveRespName,
        'Responsável CPF': effectiveRespCpf,
        'Responsável Legal': effectiveRespName,
        'Responsável': effectiveRespName,
        'responsavelNome': effectiveRespName,
        'responsavel': effectiveRespName,
        'responsavelCpf': effectiveRespCpf,
        'CIDADE': resolvedSubmitUnit,
        'LOJA': resolvedSubmitUnit,
        'UNIDADE': resolvedSubmitUnit,
        'cidade': resolvedSubmitUnit,
        'loja': resolvedSubmitUnit,
        'unidade': resolvedSubmitUnit,
        'selectedCity': resolvedSubmitUnit,
        'PONTE_ARO': formData.ponteAro ?? '',
        'DIAGONAL_MAIOR': formData.diagonalMaior ?? '',
        'ALTURA_VERTICAL': formData.alturaVertical ?? '',
        'PONTE': formData.ponte ?? '',
        'ARO': formData.aro ?? '',
        'ponteAro': formData.ponteAro ?? '',
        'diagonalMaior': formData.diagonalMaior ?? '',
        'alturaVertical': formData.alturaVertical ?? '',
        'ponte': formData.ponte ?? '',
        'aro': formData.aro ?? '',
        'Instagram': formData.instagram || '',
        'instagram': formData.instagram || '',
        'INSTAGRAM': formData.instagram || '',
        'Facebook': formData.facebook || '',
        'facebook': formData.facebook || '',
        'FACEBOOK': formData.facebook || '',
        'TikTok': formData.tiktok || '',
        'tiktok': formData.tiktok || '',
        'TIKTOK': formData.tiktok || '',
        'Responsável Instagram': formData.responsavelInstagram || '',
        'responsavelInstagram': formData.responsavelInstagram || '',
        'RESPONSAVEL_INSTAGRAM': formData.responsavelInstagram || '',
        'Responsável Facebook': formData.responsavelFacebook || '',
        'responsavelFacebook': formData.responsavelFacebook || '',
        'RESPONSAVEL_FACEBOOK': formData.responsavelFacebook || '',
        'Responsável TikTok': formData.responsavelTiktok || '',
        'responsavelTiktok': formData.responsavelTiktok || '',
        'RESPONSAVEL_TIKTOK': formData.responsavelTiktok || '',
        'LABORATORIO': formData.laboratorio || '',
        'Laboratório': formData.laboratorio || '',
        'LAB': formData.laboratorio || '',
        'laboratorio': formData.laboratorio || '',
        'MEDICO': formData.medico || '',
        'Médico': formData.medico || '',
        'medico': formData.medico || '',
        'DATA  DA VENDA': secNormDate.brDate,
        'DATA DA VENDA': secNormDate.brDate,
        'DATA_VENDA': secNormDate.brDate,
        'Data da Venda': secNormDate.brDate,
        'data_venda': secNormDate.brDate,
        'DATA': secNormDate.brDate,
        dataVenda: secNormDate.isoDate,
        data: secNormDate.brDate,
        dataHora: secNormDate.isoDateTime,
        DATA_HORA: secNormDate.brDateTime,
        timestamp: secNormDate.timestamp,
        hora: secNormDate.timeStr,
        HORA: secNormDate.timeStr,
        ...buildDeliveryDatesPayload({
          dataEntrega: formData.dataEntrega || '',
          dataChegada: formData.dataChegada || '',
          dataRetirada: formData.dataRetirada || ''
        }),
        'VALOR TOTAL': '0,00',
        'VALOR': '0,00',
        'VALOR DA VENDA': '0,00',
        'VALOR_TOTAL': '0,00',
        'Valor': '0,00',
        'valorTotal': '0,00',
        'VALOR ENTRADA': '0,00',
        'SINAL': '0,00',
        'ENTRADA': '0,00',
        'valorEntrada': '0,00',
        'RESTANTE': '0,00',
        'VALOR RESTANTE': '0,00',
        'restante': '0,00',
        'FORMAS_PAGAMENTO': osData['FORMAS_PAGAMENTO'] || `Cobrança Unificada (Venda #${osData.saleId || ''})`,
        'FORMA_PAGTO': osData['FORMA_PAGTO'] || `Cobrança Unificada (Venda #${osData.saleId || ''})`,
        'DIOPTRIA': secDioptriaStr,
        'OD_ESF': formData.odEsf || '', 'odEsf': formData.odEsf || '',
        'OD_CIL': formData.odCil || '', 'odCil': formData.odCil || '',
        'OD_EIXO': formData.odEixo || '', 'odEixo': formData.odEixo || '',
        'OD_DNP': formData.odDnp || '', 'odDnp': formData.odDnp || '',
        'OD_ALT': formData.odAlt || '', 'odAlt': formData.odAlt || '',
        'OD_DP': formData.odDp || '', 'odDp': formData.odDp || '',
        'OD_OPA': formData.odOpa || '', 'odOpa': formData.odOpa || '',
        'OE_ESF': formData.oeEsf || '', 'oeEsf': formData.oeEsf || '',
        'OE_CIL': formData.oeCil || '', 'oeCil': formData.oeCil || '',
        'OE_EIXO': formData.oeEixo || '', 'oeEixo': formData.oeEixo || '',
        'OE_DNP': formData.oeDnp || '', 'oeDnp': formData.oeDnp || '',
        'OE_ALT': formData.oeAlt || '', 'oeAlt': formData.oeAlt || '',
        'OE_DP': formData.oeDp || '', 'oeDp': formData.oeDp || '',
        'OE_OPA': formData.oeOpa || '', 'oeOpa': formData.oeOpa || '',
        'OD_PERTO_ESF': formData.odPertoEsf || '', 'odPertoEsf': formData.odPertoEsf || '',
        'OD_PERTO_CIL': formData.odPertoCil || '', 'odPertoCil': formData.odPertoCil || '',
        'OD_PERTO_EIXO': formData.odPertoEixo || '', 'odPertoEixo': formData.odPertoEixo || '',
        'OD_PERTO_DNP': formData.odPertoDnp || '', 'odPertoDnp': formData.odPertoDnp || '',
        'OD_PERTO_ALT': formData.odPertoAlt || '', 'odPertoAlt': formData.odPertoAlt || '',
        'OD_PERTO_DP': formData.odPertoDp || '', 'odPertoDp': formData.odPertoDp || '',
        'OD_PERTO_OPA': formData.odPertoOpa || '', 'odPertoOpa': formData.odPertoOpa || '',
        'OE_PERTO_ESF': formData.oePertoEsf || '', 'oePertoEsf': formData.oePertoEsf || '',
        'OE_PERTO_CIL': formData.oePertoCil || '', 'oePertoCil': formData.oePertoCil || '',
        'OE_PERTO_EIXO': formData.oePertoEixo || '', 'oePertoEixo': formData.oePertoEixo || '',
        'OE_PERTO_DNP': formData.oePertoDnp || '', 'oePertoDnp': formData.oePertoDnp || '',
        'OE_PERTO_ALT': formData.oePertoAlt || '', 'oePertoAlt': formData.oePertoAlt || '',
        'OE_PERTO_DP': formData.oePertoDp || '', 'oePertoDp': formData.oePertoDp || '',
        'OE_PERTO_OPA': formData.oePertoOpa || '', 'oePertoOpa': formData.oePertoOpa || '',
        'ADICAO': formData.adicao || '', 'adicao': formData.adicao || '', 'ADIÇÃO': formData.adicao || '', 'Adição': formData.adicao || '',
        'OBSERVACOES': formData.observacoes || '',
        'OBS': formData.observacoes || '',
        'Observações': formData.observacoes || '',
        'observacoes': formData.observacoes || '',
        'RECEITA_FOTO': formData.fotoReceita || '',
        'FOTO_RECEITA': '',
        'Foto da Receita': '',
        'fotoReceita': '',
        'DATA_EDICAO': new Date().toISOString(),
        'EDITADO_POR': currentUser?.username || 'Usuário'
      };

      if (onSave) {
        onSave(updatedRow);
      }
      return;
    }

    const totalVal = isCortesiaEdit ? 0 : cleanVal(formData.valorTotal);
    if (totalVal <= 0 && !isCortesiaEdit) {
      alert('Por favor, informe um Valor Total válido para a OS ou ative o modo Cortesia (100%).');
      setActiveTab('financeiro');
      return;
    }

    // Se nenhum pagamento adicionado, tenta auto-gerar cobrindo 100%
    let effectivePayments = [...payments];
    if (isCortesiaEdit) {
      effectivePayments = [];
    } else if (effectivePayments.length === 0) {
      const valDigitado = cleanVal(paymentInputVal);
      if (valDigitado > 0 && valDigitado < totalVal - 0.01) {
        alert(`O valor digitado (${fmtMoeda(valDigitado)}) é menor que o total da OS (${fmtMoeda(totalVal)}). Clique em "+ Dividir / Adicionar Pagamento" para lançar e adicione a forma de pagamento do restante.`);
        setActiveTab('financeiro');
        return;
      }
      const autoPay = buildPaymentObject(currentMethod, totalVal, cashTendered, payInstallments, payFirstDueDate, customDueDates, currentStage);
      effectivePayments = [autoPay];
    }

    const sumPayments = effectivePayments.reduce((acc, p) => acc + (cleanVal(p.valor) || 0), 0);
    if (Math.abs(sumPayments - totalVal) > 0.05) {
      alert(`⚠️ Erro de Validação Financeira!\n\nA soma das formas de pagamento (R$ ${formatMoney(sumPayments)}) deve ser exatamente igual ao Valor Total da OS (R$ ${formatMoney(totalVal)}).\nDiferença: R$ ${formatMoney(Math.abs(sumPayments - totalVal))}`);
      setActiveTab('financeiro');
      return;
    }

    // Cálculo exato de Entrada vs Restante (suportando tanto Boleto quanto Restante em PIX/Cartão/Dinheiro)
    const entradaPays = effectivePayments.filter(p => {
      const m = String(p.metodo || '').toLowerCase();
      return m !== 'boleto' && m !== 'carne' && p.stage !== 'restante';
    });
    const restantePays = effectivePayments.filter(p => {
      const m = String(p.metodo || '').toLowerCase();
      return m === 'boleto' || m === 'carne' || p.stage === 'restante';
    });

    const entradaFinal = entradaPays.reduce((acc, p) => acc + (cleanVal(p.valor) || 0), 0);
    const restanteFinal = Math.max(0, totalVal - entradaFinal);

    const derivedFormaEntrada = [...new Set(entradaPays.map(p => formatEditMethodLabel(p.metodo, p.installments || (p.parcelas?.length || 1))).filter(Boolean))].join(' + ');
    const derivedFormaRestante = [...new Set(restantePays.map(p => formatEditMethodLabel(p.metodo, p.installments || (p.parcelas?.length || 1))).filter(Boolean))].join(' + ');

    const finalFormaEntrada = entradaFinal > 0 ? (derivedFormaEntrada || formData.formaPagamentoEntrada || '') : '';
    const finalFormaRestante = restanteFinal > 0 ? (derivedFormaRestante || formData.formaPagamentoRestante || '') : '';

    // Extração de parcelas estruturadas de boleto
    const allBoletoParcelas = effectivePayments
      .filter(p => p.metodo === 'carne' || p.metodo === 'boleto')
      .flatMap(p => p.parcelas || []);

    const normDate = buildNormalizedDateTime(formData.dataVenda, osData.hora || osData.HORA);

    // Identifica se a OS estava aguardando confirmação ou sob solicitação de ajuste (NUNCA confundir Em Produção / Pronto para Retirada com Amarelo de ajuste!)
    const isPrimaryProductionStatus = ['No Laboratório', 'Aguardando Lente', 'Em Produção', 'Pronto para Retirada', 'Pendente de Entrega', 'Entregue', 'Cancelada'].includes(osData['STATUS_OS']);
    const wasAwaitingConfirmation = !isPrimaryProductionStatus && (
      osData['STATUS_OS'] === 'Aguardando Confirmação' ||
      osData['STATUS_OS'] === 'Pendente de Correção' ||
      osData['STATUS_OS'] === 'Ajustada / Editada' ||
      osData['COR_SEMAFORO'] === 'Azul' ||
      (osData['COR_SEMAFORO'] === 'Amarelo' && Boolean(osData['MOTIVO_AJUSTE'] || osData.motivoAjuste || osData['STATUS_OS'] === 'Pendente de Correção')) ||
      osData['COR_SEMAFORO'] === 'Roxo' ||
      Boolean(osData['MOTIVO_AJUSTE'] || osData.motivoAjuste) ||
      osData['PAGAMENTO_CONFERIDO'] === 'Pendente de Ajuste' ||
      osData['PAGAMENTO_CONFERIDO'] === 'Pendente' ||
      osData['PAGAMENTO_CONFERIDO'] === 'Não' ||
      osData['PAGAMENTO_CONFERIDO'] === false ||
      !osData['STATUS_OS']
    );

    const originalPrimaryStatus = osData['STATUS_OS'] || osData['SITUAÇÃO'] || 'No Laboratório';
    const userChangedPrimaryStatus = Boolean(formData.status && formData.status !== originalPrimaryStatus);
    const finalStatusOS = userChangedPrimaryStatus
      ? formData.status
      : (wasAwaitingConfirmation ? 'Ajustada / Editada' : originalPrimaryStatus);
    const finalCorSemaforo = finalStatusOS === 'Entregue'
      ? 'Verde'
      : finalStatusOS === 'Pendente de Entrega'
      ? 'Branco'
      : finalStatusOS === 'Pendente de Correção'
      ? 'Amarelo'
      : finalStatusOS === 'Ajustada / Editada'
      ? 'Roxo'
      : finalStatusOS === 'Aguardando Confirmação'
      ? 'Azul'
      : 'Vermelho';

    const finalFormasText = isCortesiaEdit
      ? '🎁 Cortesia (100% Desconto)'
      : effectivePayments.map(p => p.texto).join(' + ');
    const primarySyncedItems = buildSyncedEditedItems(osData, formData, discountCalc.subtotal || totalVal, isCortesiaEdit);
    const primaryDioptriaStr = buildDioptriaSummaryString(formData);
    const primaryWasAdjusted = finalStatusOS === 'Ajustada / Editada' || wasAwaitingConfirmation;
    const syncedPagamentosLista = isCortesiaEdit
      ? []
      : effectivePayments.map(p => ({
          method: p.metodo === 'dinheiro' ? 'Dinheiro' : p.metodo === 'pix' ? 'PIX' : p.metodo === 'debito' ? 'Cartão de Débito' : p.metodo === 'credito' ? 'Cartão de Crédito' : p.metodo === 'combinar' ? 'A Combinar na Retirada' : 'Boleto',
          metodo: p.metodo,
          amount: cleanVal(p.valor),
          valor: cleanVal(p.valor),
          stage: p.stage || (p.metodo === 'carne' || p.metodo === 'boleto' || p.metodo === 'combinar' ? 'restante' : 'entrada'),
          installments: Number(p.numParcelas || p.parcelas?.length || 1),
          label: p.texto || ''
        }));

    const updatedRow = {
      ...osData,
      'OS DA VENDA': finalNumeroOS,
      'OS': finalNumeroOS,
      'VENDA_OS': finalNumeroOS,
      'OS da COMPRA': finalNumeroOS,
      'OS da VENDA': finalNumeroOS,
      'Nº DA OS': finalNumeroOS,
      'Num OS': finalNumeroOS,
      'numeroOS': finalNumeroOS,
      'osNumber': finalNumeroOS,
      'osNumero': finalNumeroOS,
      'os': finalNumeroOS,
      'allLinkedOS': updatedLinkedOS,
      // OS ajustada assume Roxo 🟣 (diferente de Azul 🔵) para fácil visualização na Gestão de OS, respeitando alteração explícita de status
      'STATUS_OS': finalStatusOS,
      'SITUAÇÃO': finalStatusOS,
      'STATUS': finalStatusOS,
      'status': finalStatusOS,
      'COR_SEMAFORO': finalCorSemaforo,
      'FOI_AJUSTADA': primaryWasAdjusted ? true : Boolean(osData['FOI_AJUSTADA']),
      'AJUSTE_REALIZADO': primaryWasAdjusted ? true : Boolean(osData['AJUSTE_REALIZADO']),
      'DATA_AJUSTE_REALIZADO': new Date().toLocaleDateString('pt-BR') + ' ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      'AJUSTADO_POR_USUARIO': currentUser?.username || 'Atendente',
      'DATA_ULTIMA_EDICAO': new Date().toISOString(),
      'MOTIVO_AJUSTE_ANTERIOR': osData['MOTIVO_AJUSTE'] || osData.motivoAjuste || osData['MOTIVO_AJUSTE_ANTERIOR'] || '',
      'MOTIVO_AJUSTE': '',
      'ITENS_AJUSTE_ANTERIOR': osData['ITENS_AJUSTE'] || osData.itensAjuste || osData['ITENS_AJUSTE_ANTERIOR'] || [],
      'ITENS_AJUSTE': [],
      'PAGAMENTO_CONFERIDO': wasAwaitingConfirmation ? (osData['PAGAMENTO_CONFERIDO'] === 'Sim' || osData['PAGAMENTO_CONFERIDO'] === true ? 'Sim' : 'Pendente') : (osData['PAGAMENTO_CONFERIDO'] ?? 'Sim'),
      'DUPLICATAS_GERADAS': osData['DUPLICATAS_GERADAS'] !== undefined ? osData['DUPLICATAS_GERADAS'] : (wasAwaitingConfirmation ? false : true),
      'isSecondaryOS': Boolean(!isPrimaryOSByNum && osData.isSecondaryOS),
      'isMultiOS': Boolean(osData.isMultiOS),
      'saleId': osData.saleId || osData.parentSaleId || '',
      'parentSaleId': osData.parentSaleId || osData.saleId || '',
      'FINANCEIRO_UNIFICADO': Boolean(osData.FINANCEIRO_UNIFICADO || (!isPrimaryOSByNum && osData.isSecondaryOS)),
      'COBRANCA_UNICA': Boolean(osData.COBRANCA_UNICA || (!isPrimaryOSByNum && osData.isSecondaryOS)),
      'PACIENTE': formData.pacienteNome || '',
      'NOME_BENEFICIARIO': formData.pacienteNome || '',
      'CLIENTE_BENEFICIARIO': formData.pacienteNome || '',
      'nomePessoa': formData.pacienteNome || '',
      'beneficiario': formData.pacienteNome || '',
      'pacienteNome': formData.pacienteNome || '',
      'ARMAÇÃO': formData.armacao || '',
      'Armação': formData.armacao || '',
      'ARMACAO': formData.armacao || '',
      'armacao': formData.armacao || '',
      'LENTE': formData.lente || '',
      'Lente': formData.lente || '',
      'lente': formData.lente || '',
      'PRODUTO': [formData.armacao, formData.lente].filter(Boolean).join(' + ') || 'Óculos Completo',
      'Produto': [formData.armacao, formData.lente].filter(Boolean).join(' + ') || 'Óculos Completo',
      'COR': formData.cor || '',
      'Cor': formData.cor || '',
      'cor': formData.cor || '',
      'MATERIAL': formData.material || '',
      'Material': formData.material || '',
      'material': formData.material || '',
      'TRATAMENTO': formData.tratamento || '',
      'Tratamento': formData.tratamento || '',
      'tratamento': formData.tratamento || '',
      'REFERENCIA_SKU': formData.referenciaSku || '',
      'referenciaSku': formData.referenciaSku || '',
      'CODIGO': formData.referenciaSku || '',
      'DETALHES': formData.detalhes || '',
      'detalhes': formData.detalhes || '',
      'DETALHE': formData.detalhes || '',
      'DETALHES_PRODUTO': formData.detalhes || '',
      'DETALHE DO PRODUTO': formData.detalhes || '',
      'DETALHES DO PRODUTO': formData.detalhes || '',
      'OBS_PRODUTO': formData.detalhes || '',
      itens: primarySyncedItems,
      ITENS_JSON: JSON.stringify(primarySyncedItems),
      'BOLETO_TITULAR_TIPO': formData.boletoTitularType || formData.boletoTitularTipo || 'cliente',
      'boletoTitularTipo': formData.boletoTitularType || formData.boletoTitularTipo || 'cliente',
      'BOLETO_PAGADOR_NOME': titularPagadorName,
      'boletoPagadorNome': titularPagadorName,
      'BOLETO_PAGADOR_CPF': titularPagadorCpf,
      'boletoPagadorCpf': titularPagadorCpf,
      'TITULAR_BOLETO': isRespTitular ? 'Responsável' : 'Cliente',
      'titularBoleto': isRespTitular ? 'Responsável' : 'Cliente',
      'RESPONSAVEL_CLEARED': respExplicitlyCleared,
      'customRespName': effectiveRespName,
      'customRespCpf': effectiveRespCpf,
      'RESPONSAVEL_NOME': effectiveRespName,
      'RESPONSAVEL_CPF': effectiveRespCpf,
      'RESPONSAVEL_LEGAL': effectiveRespName,
      'RESPONSAVEL': effectiveRespName,
      'Responsável Nome': effectiveRespName,
      'Responsável CPF': effectiveRespCpf,
      'Responsável Legal': effectiveRespName,
      'Responsável': effectiveRespName,
      'responsavelNome': effectiveRespName,
      'responsavel': effectiveRespName,
      'responsavelCpf': effectiveRespCpf,
      'CIDADE': resolvedSubmitUnit,
      'LOJA': resolvedSubmitUnit,
      'UNIDADE': resolvedSubmitUnit,
      'cidade': resolvedSubmitUnit,
      'loja': resolvedSubmitUnit,
      'unidade': resolvedSubmitUnit,
      'selectedCity': resolvedSubmitUnit,
      'PONTE_ARO': formData.ponteAro ?? '',
      'DIAGONAL_MAIOR': formData.diagonalMaior ?? '',
      'ALTURA_VERTICAL': formData.alturaVertical ?? '',
      'PONTE': formData.ponte ?? '',
      'ARO': formData.aro ?? '',
      'ponteAro': formData.ponteAro ?? '',
      'diagonalMaior': formData.diagonalMaior ?? '',
      'alturaVertical': formData.alturaVertical ?? '',
      'ponte': formData.ponte ?? '',
      'aro': formData.aro ?? '',
      'Instagram': formData.instagram || '',
      'instagram': formData.instagram || '',
      'INSTAGRAM': formData.instagram || '',
      'Facebook': formData.facebook || '',
      'facebook': formData.facebook || '',
      'FACEBOOK': formData.facebook || '',
      'TikTok': formData.tiktok || '',
      'tiktok': formData.tiktok || '',
      'TIKTOK': formData.tiktok || '',
      'Responsável Instagram': formData.responsavelInstagram || '',
      'responsavelInstagram': formData.responsavelInstagram || '',
      'RESPONSAVEL_INSTAGRAM': formData.responsavelInstagram || '',
      'Responsável Facebook': formData.responsavelFacebook || '',
      'responsavelFacebook': formData.responsavelFacebook || '',
      'RESPONSAVEL_FACEBOOK': formData.responsavelFacebook || '',
      'Responsável TikTok': formData.responsavelTiktok || '',
      'responsavelTiktok': formData.responsavelTiktok || '',
      'RESPONSAVEL_TIKTOK': formData.responsavelTiktok || '',
      'LABORATORIO': formData.laboratorio || '',
      'Laboratório': formData.laboratorio || '',
      'LAB': formData.laboratorio || '',
      'laboratorio': formData.laboratorio || '',
      'MEDICO': formData.medico || '',
      'Médico': formData.medico || '',
      'medico': formData.medico || '',
      'DATA  DA VENDA': normDate.brDate,
      'DATA DA VENDA': normDate.brDate,
      'DATA_VENDA': normDate.brDate,
      'Data da Venda': normDate.brDate,
      'data_venda': normDate.brDate,
      'DATA': normDate.brDate,
      dataVenda: normDate.isoDate,
      data: normDate.brDate,
      dataHora: normDate.isoDateTime,
      DATA_HORA: normDate.brDateTime,
      timestamp: normDate.timestamp,
      hora: normDate.timeStr,
      HORA: normDate.timeStr,
      ...buildDeliveryDatesPayload({
        dataEntrega: formData.dataEntrega || '',
        dataChegada: formData.dataChegada || '',
        dataRetirada: formData.dataRetirada || ''
      }),
      'VALOR TOTAL': formatMoney(totalVal),
      'VALOR': formatMoney(totalVal),
      'VALOR DA VENDA': formatMoney(totalVal),
      'VALOR_TOTAL': formatMoney(totalVal),
      'Valor': formatMoney(totalVal),
      'valorTotal': formatMoney(totalVal),
      'VALOR ENTRADA': formatMoney(entradaFinal),
      'SINAL': formatMoney(entradaFinal),
      'ENTRADA': formatMoney(entradaFinal),
      'valorEntrada': formatMoney(entradaFinal),
      'RESTANTE': formatMoney(restanteFinal),
      'VALOR RESTANTE': formatMoney(restanteFinal),
      'restante': formatMoney(restanteFinal),
      'SUBTOTAL': discountCalc.subtotal || totalVal,
      'subtotal': discountCalc.subtotal || totalVal,
      'DESCONTO': discountCalc.discountAmount || 0,
      'desconto': discountCalc.discountAmount || 0,
      'VALOR_DESCONTO': discountCalc.discountAmount || 0,
      'DESCONTO_PERCENTUAL': discountCalc.discountPercent || 0,
      'descontoPercentual': discountCalc.discountPercent || 0,
      'TIPO_DESCONTO': discountCalc.discountTipo || 'VALOR',
      'tipo_desconto': discountCalc.discountTipo || 'VALOR',
      'descontoTipo': discountCalc.discountTipo || 'VALOR',
      'isCortesia': isCortesiaEdit,
      'CORTESIA': isCortesiaEdit,
      ...(isCortesiaEdit ? {
        'VOUCHER': '',
        'voucher': '',
        'DESCONTO_VOUCHER': 0,
        'descontoVoucher': 0
      } : {}),
      'FORMA_ENTRADA': isCortesiaEdit ? '' : finalFormaEntrada,
      'formaPagamentoEntrada': isCortesiaEdit ? '' : finalFormaEntrada,
      'FORMA_RESTANTE': isCortesiaEdit ? '' : finalFormaRestante,
      'formaPagamentoRestante': isCortesiaEdit ? '' : finalFormaRestante,
      'FORMAS_PAGAMENTO': finalFormasText,
      'FORMA_PAGTO': finalFormasText,
      'FORMA DE PAGAMENTO': finalFormasText,
      'FORMA_PAGAMENTO': finalFormasText,
      'MEIO_PAGAMENTO': finalFormasText,
      'FORMA': finalFormasText,
      'formasPagamento': finalFormasText,
      'PARCELAS_JSON': JSON.stringify(isCortesiaEdit ? [] : allBoletoParcelas),
      'parcelas': isCortesiaEdit ? [] : allBoletoParcelas,
      'payments': isCortesiaEdit ? [] : effectivePayments,
      'pagamentosLista': syncedPagamentosLista,
      'pagamentos_json': JSON.stringify(syncedPagamentosLista),
      'trocoTotal': 0,
      'TROCO': 0,
      'TROCO_TOTAL': 0,
      'troco': 0,
      'DIOPTRIA': primaryDioptriaStr,
      'OD_ESF': formData.odEsf || '', 'odEsf': formData.odEsf || '', 'OD ESF': formData.odEsf || '',
      'OD_CIL': formData.odCil || '', 'odCil': formData.odCil || '', 'OD CIL': formData.odCil || '',
      'OD_EIXO': formData.odEixo || '', 'odEixo': formData.odEixo || '', 'OD EIXO': formData.odEixo || '',
      'OD_DNP': formData.odDnp || '', 'odDnp': formData.odDnp || '', 'OD DNP': formData.odDnp || '',
      'OD_ALT': formData.odAlt || '', 'odAlt': formData.odAlt || '', 'OD ALT': formData.odAlt || '',
      'OD_DP': formData.odDp || '', 'odDp': formData.odDp || '', 'OD DP': formData.odDp || '',
      'OD_OPA': formData.odOpa || '', 'odOpa': formData.odOpa || '', 'OD OPA': formData.odOpa || '',
      'OE_ESF': formData.oeEsf || '', 'oeEsf': formData.oeEsf || '', 'OE ESF': formData.oeEsf || '',
      'OE_CIL': formData.oeCil || '', 'oeCil': formData.oeCil || '', 'OE CIL': formData.oeCil || '',
      'OE_EIXO': formData.oeEixo || '', 'oeEixo': formData.oeEixo || '', 'OE EIXO': formData.oeEixo || '',
      'OE_DNP': formData.oeDnp || '', 'oeDnp': formData.oeDnp || '', 'OE DNP': formData.oeDnp || '',
      'OE_ALT': formData.oeAlt || '', 'oeAlt': formData.oeAlt || '', 'OE ALT': formData.oeAlt || '',
      'OE_DP': formData.oeDp || '', 'oeDp': formData.oeDp || '', 'OE DP': formData.oeDp || '',
      'OE_OPA': formData.oeOpa || '', 'oeOpa': formData.oeOpa || '', 'OE OPA': formData.oeOpa || '',
      'OD_PERTO_ESF': formData.odPertoEsf || '', 'odPertoEsf': formData.odPertoEsf || '',
      'OD_PERTO_CIL': formData.odPertoCil || '', 'odPertoCil': formData.odPertoCil || '',
      'OD_PERTO_EIXO': formData.odPertoEixo || '', 'odPertoEixo': formData.odPertoEixo || '',
      'OD_PERTO_DNP': formData.odPertoDnp || '', 'odPertoDnp': formData.odPertoDnp || '',
      'OD_PERTO_ALT': formData.odPertoAlt || '', 'odPertoAlt': formData.odPertoAlt || '',
      'OD_PERTO_DP': formData.odPertoDp || '', 'odPertoDp': formData.odPertoDp || '',
      'OD_PERTO_OPA': formData.odPertoOpa || '', 'odPertoOpa': formData.odPertoOpa || '',
      'OE_PERTO_ESF': formData.oePertoEsf || '', 'oePertoEsf': formData.oePertoEsf || '',
      'OE_PERTO_CIL': formData.oePertoCil || '', 'oePertoCil': formData.oePertoCil || '',
      'OE_PERTO_EIXO': formData.oePertoEixo || '', 'oePertoEixo': formData.oePertoEixo || '',
      'OE_PERTO_DNP': formData.oePertoDnp || '', 'oePertoDnp': formData.oePertoDnp || '',
      'OE_PERTO_ALT': formData.oePertoAlt || '', 'oePertoAlt': formData.oePertoAlt || '',
      'OE_PERTO_DP': formData.oePertoDp || '', 'oePertoDp': formData.oePertoDp || '',
      'OE_PERTO_OPA': formData.oePertoOpa || '', 'oePertoOpa': formData.oePertoOpa || '',
      'ADICAO': formData.adicao || '', 'adicao': formData.adicao || '', 'ADIÇÃO': formData.adicao || '', 'Adição': formData.adicao || '',
      'OBSERVACOES': formData.observacoes || '',
      'OBS': formData.observacoes || '',
      'Observações': formData.observacoes || '',
      'observacoes': formData.observacoes || '',
      'RECEITA_FOTO': formData.fotoReceita || '',
      'FOTO_RECEITA': '',
      'Foto da Receita': '',
      'fotoReceita': '',
      'DATA_EDICAO': new Date().toISOString(),
      'EDITADO_POR': currentUser?.username || 'Usuário'
    };

    if (onSave) {
      onSave(updatedRow);
    }
  };

  const clientName = clientData?.['Nome Completo'] || clientData?.['NOME'] || osData?.['NOME CLIENTE'] || osData?.['CLIENTE'] || 'Cliente';
  const clientCPF = clientData?.['CPF / CNPJ'] || clientData?.['CPF'] || osData?.['CPF'] || '';
  const renderOsNumStr = String(formData.numeroOS || osData?.['OS DA VENDA'] || osData?.['OS'] || osData?.numeroOS || '').trim();
  const isPrimaryRenderOS = Number(osData?.osIndex) === 1 || /-1$/.test(renderOsNumStr);
  const isCortesiaRender = Boolean(osData?.isCortesia || osData?.CORTESIA || String(osData?.['FORMAS_PAGAMENTO'] || osData?.['FORMA_PAGTO'] || '').toLowerCase().includes('cortesia'));
  const isSecondaryOS = !isPrimaryRenderOS && Boolean(
    osData?.isSecondaryOS || 
    (!isCortesiaRender && (
      osData?.FINANCEIRO_UNIFICADO || 
      osData?.financeiroUnificado ||
      osData?.cobrançaUnica ||
      osData?.COBRANCA_UNICA ||
      (cleanVal(osData?.['VALOR TOTAL']) === 0 && cleanVal(osData?.['VALOR DA VENDA']) === 0 && (osData?.parentSaleId || osData?.saleId))
    ))
  );

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[99990] flex items-center justify-center p-2.5 sm:p-6 bg-slate-950/85 backdrop-blur-md overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="relative w-full max-w-lg lg:max-w-4xl bg-slate-900 border border-slate-700/80 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]"
        >
          {/* Cabeçalho do Modal */}
          <div className="p-4 sm:p-6 border-b border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 flex items-center justify-between gap-3 sm:gap-4 shrink-0">
            <div className="flex items-center gap-3 sm:gap-3.5">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-pink-500 to-rose-600 flex items-center justify-center text-white shadow-lg shadow-pink-500/25 shrink-0">
                <ClipboardList size={22} />
              </div>
              <div>
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase tracking-widest bg-pink-500/20 text-pink-400 border border-pink-500/30 px-2.5 py-0.5 rounded-full">
                    Edição de OS
                  </span>
                  <span className="text-xs font-mono font-black text-pink-300">
                    {formData.numeroOS ? `#${formData.numeroOS}` : 'Sem número'}
                  </span>
                  {(osData?.['STATUS_OS'] === 'Pendente de Correção' || Boolean(osData?.['MOTIVO_AJUSTE'] || osData?.motivoAjuste)) ? (
                    <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                      🟡 Em Ajuste / Correção
                    </span>
                  ) : osData?.['STATUS_OS'] === 'Pendente de Entrega' || osData?.['COR_SEMAFORO'] === 'Branco' ? (
                    <span className="text-[10px] font-black uppercase tracking-wider bg-white text-slate-900 border border-slate-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                      ⚪ Pendente de Entrega
                    </span>
                  ) : osData?.['STATUS_OS'] === 'Entregue' ? (
                    <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                      🟢 Entregue
                    </span>
                  ) : osData?.['STATUS_OS'] === 'Ajustada / Editada' || osData?.['COR_SEMAFORO'] === 'Roxo' ? (
                    <span className="text-[10px] font-black uppercase tracking-wider bg-purple-500/20 text-purple-200 border border-purple-500/40 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-[0_0_10px_rgba(168,85,247,0.3)]">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse" />
                      🟣 Semáforo Roxo (Ajustada)
                    </span>
                  ) : (
                    <span className="text-[10px] font-black uppercase tracking-wider bg-sky-500/20 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
                      {osData?.['STATUS_OS'] || '🔵 Semáforo Azul'}
                    </span>
                  )}
                  {isSecondaryOS && (
                    <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full">
                      OS Adicional
                    </span>
                  )}
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white tracking-tight mt-0.5 flex items-center gap-2 flex-wrap">
                  <span>{clientName}</span>
                  {clientCPF && (
                    <span className="text-xs font-normal text-slate-400">({clientCPF})</span>
                  )}
                  {formData.pacienteNome && formData.pacienteNome.trim() && formData.pacienteNome.trim().toLowerCase() !== clientName.trim().toLowerCase() && (
                    <span className="text-xs font-bold text-pink-400 bg-pink-500/10 border border-pink-500/30 px-2 py-0.5 rounded-lg flex items-center gap-1">
                      <User size={12} />
                      <span>Paciente: {formData.pacienteNome}</span>
                    </span>
                  )}
                </h3>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-all shrink-0"
              title="Fechar (ESC)"
            >
              <X size={18} />
            </button>
          </div>

          {/* Aviso de Ajuste Solicitado pela Administração */}
          {(osData?.['MOTIVO_AJUSTE'] || osData?.motivoAjuste || (Array.isArray(osData?.['ITENS_AJUSTE']) && osData['ITENS_AJUSTE'].length > 0)) && (
            <div className="mx-3 sm:mx-6 mt-3 p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-200 shrink-0">
              <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-black text-amber-300 uppercase tracking-wide flex items-center gap-1.5">
                  <span>⚠️ Ajuste Solicitado pela Administração:</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/25 border border-amber-400/40 text-amber-200">Semáforo Amarelo 🟡</span>
                </div>
                {osData?.['MOTIVO_AJUSTE'] && (
                  <p className="mt-1 font-mono italic text-slate-200 bg-black/30 px-2 py-1 rounded-lg border border-white/5">
                    "{osData['MOTIVO_AJUSTE']}"
                  </p>
                )}
                {Array.isArray(osData?.['ITENS_AJUSTE']) && osData['ITENS_AJUSTE'].length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {osData['ITENS_AJUSTE'].map((it, idx) => (
                      <span key={idx} className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] text-amber-200 border border-amber-400/30 font-bold">
                        {it}
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-1.5 text-[11px] text-purple-300 font-bold flex items-center gap-1">
                  <span>🟣</span> Ao salvar as correções, a OS assumirá automaticamente a cor <strong>Roxa (Ajustada / Editada)</strong> para nova conferência da gerência.
                </p>
              </div>
            </div>
          )}

          {/* Abas de Navegação Interna */}
          <div className="px-3 sm:px-6 pt-2 sm:pt-3 pb-0 bg-slate-950/60 border-b border-slate-800 flex items-center gap-2 shrink-0 overflow-x-auto erp-scroll whitespace-nowrap">
            <button
              type="button"
              onClick={() => setActiveTab('geral')}
              className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-t-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 border-b-2 shrink-0 ${
                activeTab === 'geral'
                  ? 'text-pink-400 border-pink-500 bg-slate-900'
                  : 'text-slate-400 border-transparent hover:text-white hover:bg-slate-900/50'
              }`}
            >
              <Glasses size={15} />
              <span>Produto, Laboratório & Prazos</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('receita')}
              className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-t-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 border-b-2 shrink-0 ${
                activeTab === 'receita'
                  ? 'text-sky-400 border-sky-500 bg-slate-900'
                  : 'text-slate-400 border-transparent hover:text-white hover:bg-slate-900/50'
              }`}
            >
              <Eye size={15} />
              <span>Prescrição Óptica (OD / OE)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('financeiro')}
              className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-t-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 border-b-2 shrink-0 ${
                activeTab === 'financeiro'
                  ? 'text-emerald-400 border-emerald-500 bg-slate-900'
                  : 'text-slate-400 border-transparent hover:text-white hover:bg-slate-900/50'
              }`}
            >
              <DollarSign size={15} />
              <span>Financeiro & Formas de Pagamento (PDV)</span>
            </button>
          </div>

          {/* Conteúdo do Formulário */}
          <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6 flex-1 custom-scrollbar">
            
            {/* ─── ABA 1: GERAL (PRODUTOS & PRAZOS) ─── */}
            {activeTab === 'geral' && (
              <div className="space-y-6">
                
                {/* Banner de Cidade, Número Automático da OS e Semáforo */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-sky-400 mb-1.5 flex items-center gap-1">
                      <Building2 size={12} />
                      <span>Unidade / Cidade</span>
                    </label>
                    <select
                      value={formData.unidade || 'Cajati'}
                      onChange={e => {
                        const newUnit = normalizeStoreCity(e.target.value, 'Cajati');
                        const nextOS = calculateNextBaseOS(newUnit, salesData);
                        setFormData(prev => ({
                          ...prev,
                          unidade: newUnit,
                          numeroOS: nextOS
                        }));
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-sky-300 font-bold focus:outline-none focus:border-sky-500 shadow-inner"
                    >
                      <option value="Cajati">Cajati (CAJ)</option>
                      <option value="Registro">Registro (REG)</option>
                      <option value="Jacupiranga">Jacupiranga (JAC)</option>
                      <option value="Venda Externa">Venda Externa (EXT)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center justify-between">
                      <span>Número da OS</span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextOS = calculateNextBaseOS(formData.unidade || 'Cajati', salesData);
                          handleChange('numeroOS', nextOS);
                        }}
                        className="text-[9px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.2 rounded font-bold hover:bg-emerald-500/25 transition-all"
                        title="Gerar próximo número automático de OS para a cidade selecionada"
                      >
                        ⚡ Auto
                      </button>
                    </label>
                    <input
                      type="text"
                      value={formData.numeroOS}
                      onChange={e => handleChange('numeroOS', e.target.value.toUpperCase())}
                      onBlur={e => handleChange('numeroOS', e.target.value.trim())}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-pink-300 font-mono font-bold uppercase focus:outline-none focus:border-pink-500 shadow-inner"
                      placeholder={`Ex: ${getCityPrefix(formData.unidade)}-001`}
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-col justify-center">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 block">
                      Status da OS (Reconfirmação Automática)
                    </label>
                    <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-200 text-xs">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse shrink-0" />
                      <span>Ao salvar qualquer alteração, a OS voltará para <strong>🔵 Aguardando Confirmação</strong> (Semáforo Azul) para conferência obrigatória do Financeiro.</span>
                    </div>
                  </div>
                </div>

                {/* Identificação da Pessoa nesta OS (Beneficiário / Paciente) */}
                <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                  <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                    <label className="text-[10px] font-black uppercase tracking-wider text-pink-400 flex items-center gap-1.5">
                      <User size={13} className="text-pink-400" />
                      <span>Nome da Pessoa nesta OS (Beneficiário / Paciente)</span>
                    </label>
                    {isSecondaryOS ? (
                      <span className="text-[9px] font-black uppercase tracking-wider text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full">
                        OS Adicional / Dependente
                      </span>
                    ) : (
                      <span className="text-[9px] font-bold text-slate-400 bg-slate-800/60 border border-slate-700 px-2 py-0.5 rounded-full">
                        OS Principal
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={formData.pacienteNome}
                    onChange={e => handleChange('pacienteNome', e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-500 shadow-inner"
                    placeholder={clientName ? `Ex: ${clientName} (Titular) ou Nome do Dependente/Familiar` : 'Nome da pessoa que usará os óculos'}
                  />
                  <p className="text-[10px] text-slate-500 mt-1.5 flex items-center gap-1">
                    <span>💡 Este nome sai impresso no campo <strong>Paciente</strong> da OS e identifica quem usará os óculos no histórico do cliente.</span>
                  </p>
                </div>

                {/* 🛡️ Responsável Legal na OS (Pais / Tutores / Avalistas) */}
                <div className="bg-slate-950/70 p-4 rounded-2xl border border-amber-500/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Users size={13} className="text-amber-400" />
                      <span>Responsável Legal na OS (Pai / Mãe / Tutor)</span>
                    </label>
                    {formData.customRespName && (
                      <span className="text-[9px] font-black uppercase tracking-wider text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                        ✓ Sairá Impresso na OS
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={formData.customRespName || ''}
                      onChange={e => handleChange('customRespName', e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-amber-100 placeholder-slate-500 focus:outline-none focus:border-amber-500 shadow-inner"
                      placeholder="Nome completo do Responsável Legal (se houver)"
                    />
                    <input
                      type="text"
                      value={formData.customRespCpf || ''}
                      onChange={e => handleChange('customRespCpf', e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono text-amber-100 placeholder-slate-500 focus:outline-none focus:border-amber-500 shadow-inner"
                      placeholder="CPF do Responsável Legal"
                    />
                  </div>
                </div>

                {/* Redes Sociais do Cliente & Responsável (Igual na Aba de Clientes) */}
                <div className="bg-gradient-to-r from-pink-950/30 via-slate-900 to-indigo-950/30 border border-pink-500/20 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-white/5 pb-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-pink-400 flex items-center gap-1.5">
                      <Sparkles size={13} className="text-pink-400" /> Redes Sociais do Cliente (Instagram, Facebook, TikTok)
                    </span>
                    <span className="text-[9px] text-slate-400 uppercase font-bold">
                      Igual na aba de Clientes
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 block mb-1">
                        Instagram (@)
                      </label>
                      <input
                        type="text"
                        value={formData.instagram}
                        onChange={e => handleChange('instagram', e.target.value)}
                        placeholder="@usuario"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-pink-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 block mb-1">
                        Facebook (Link ou Perfil)
                      </label>
                      <input
                        type="text"
                        value={formData.facebook}
                        onChange={e => handleChange('facebook', e.target.value)}
                        placeholder="facebook.com/perfil"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 block mb-1">
                        TikTok (@)
                      </label>
                      <input
                        type="text"
                        value={formData.tiktok}
                        onChange={e => handleChange('tiktok', e.target.value)}
                        placeholder="@usuario"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-rose-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Linha 2: Datas & Gestão de Entrega */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Calendar size={13} className="text-sky-400" /> Data da Venda
                    </label>
                    <input
                      type="text"
                      value={formData.dataVenda}
                      onChange={e => handleChange('dataVenda', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                      placeholder="DD/MM/AAAA ou AAAA-MM-DD"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Calendar size={13} className="text-amber-400" /> Previsão de Entrega
                    </label>
                    <input
                      type="text"
                      value={formData.dataEntrega}
                      onChange={e => handleChange('dataEntrega', e.target.value)}
                      disabled={!isAdmin}
                      title={!isAdmin ? 'Gestão de Entrega: edição restrita a administradores' : 'Previsão de entrega dos óculos'}
                      className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 ${!isAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
                      placeholder="DD/MM/AAAA ou AAAA-MM-DD"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <PackageCheck size={13} className="text-cyan-400" /> Data de Chegada
                      {!isAdmin && <span className="text-[9px] text-amber-400/80">(Admin)</span>}
                    </label>
                    <input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}$/.test(String(formData.dataChegada || '').trim()) ? String(formData.dataChegada).trim() : (/^\d{2}\/\d{2}\/\d{4}$/.test(String(formData.dataChegada || '').trim()) ? String(formData.dataChegada).trim().split('/').reverse().join('-') : '')}
                      onChange={e => handleChange('dataChegada', e.target.value)}
                      disabled={!isAdmin}
                      title={!isAdmin ? 'Gestão de Entrega: somente administradores podem editar' : 'Data em que os óculos chegaram do laboratório na loja'}
                      className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 ${!isAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="text-emerald-400" /> Data de Retirada
                      {!isAdmin && <span className="text-[9px] text-amber-400/80">(Admin)</span>}
                    </label>
                    <input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}$/.test(String(formData.dataRetirada || '').trim()) ? String(formData.dataRetirada).trim() : (/^\d{2}\/\d{2}\/\d{4}$/.test(String(formData.dataRetirada || '').trim()) ? String(formData.dataRetirada).trim().split('/').reverse().join('-') : '')}
                      onChange={e => handleChange('dataRetirada', e.target.value)}
                      disabled={!isAdmin}
                      title={!isAdmin ? 'Gestão de Entrega: somente administradores podem editar' : 'Data efetiva de retirada dos óculos pelo cliente'}
                      className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 ${!isAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
                    />
                  </div>
                </div>

                {/* Linha 3: Armação & Lente */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Glasses size={13} className="text-amber-400" /> Armação / Modelo
                    </label>
                    <input
                      type="text"
                      value={formData.armacao}
                      onChange={e => handleChange('armacao', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                      placeholder="Marca e Modelo da Armação"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Eye size={13} className="text-sky-400" /> Lente Oftálmica
                    </label>
                    <input
                      type="text"
                      value={formData.lente}
                      onChange={e => handleChange('lente', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                      placeholder="Marca, Tipo e Tratamentos da Lente"
                    />
                  </div>
                </div>

                {/* Linha 3.5: Detalhes do Produto (Ref/SKU, Cor, Material, Tratamento, Especificações) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                      Ref / SKU
                    </label>
                    <input
                      type="text"
                      value={formData.referenciaSku || ''}
                      onChange={e => handleChange('referenciaSku', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 font-mono"
                      placeholder="Código / Ref"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                      Cor da Armação
                    </label>
                    <input
                      type="text"
                      value={formData.cor || ''}
                      onChange={e => handleChange('cor', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                      placeholder="Ex: Preto Fosco"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                      Material
                    </label>
                    <input
                      type="text"
                      value={formData.material || ''}
                      onChange={e => handleChange('material', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                      placeholder="Ex: Acetato, Titânio"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                      Tratamento
                    </label>
                    <input
                      type="text"
                      value={formData.tratamento || ''}
                      onChange={e => handleChange('tratamento', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                      placeholder="Ex: Antirreflexo"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                    Descrição Detalhada / Especificações do Produto
                  </label>
                  <input
                    type="text"
                    value={formData.detalhes || ''}
                    onChange={e => handleChange('detalhes', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-fuchsia-500"
                    placeholder="Observações do produto, modelo, especificações técnicas..."
                  />
                </div>

                {/* Linha 4: Laboratório & Médico */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Building2 size={13} className="text-purple-400" /> Laboratório Óptico
                    </label>
                    <input
                      type="text"
                      value={formData.laboratorio}
                      onChange={e => handleChange('laboratorio', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                      placeholder="Ex: Haytek, Braslab, Essilor, Central"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Stethoscope size={13} className="text-teal-400" /> Médico Oftalmo / Optometrista
                    </label>
                    <input
                      type="text"
                      value={formData.medico}
                      onChange={e => handleChange('medico', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-teal-500"
                      placeholder="Nome do Doutor ou Clínica"
                    />
                  </div>
                </div>

                {/* Observações */}
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 block">
                    Observações Gerais da OS
                  </label>
                  <textarea
                    rows={2}
                    value={formData.observacoes}
                    onChange={e => handleChange('observacoes', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-500 resize-none"
                    placeholder="Anotações técnicas, especificações de montagem ou observações do cliente..."
                  />
                </div>

              </div>
            )}

            {/* ─── ABA 2: PRESCRIÇÃO ÓPTICA (OD / OE / ADIÇÃO) ─── */}
            {activeTab === 'receita' && (
              <div className="space-y-6">
                <div className="p-3 bg-sky-500/10 border border-sky-500/20 rounded-2xl flex items-center gap-2.5 text-xs text-sky-300">
                  <Eye size={16} className="shrink-0 text-sky-400" />
                  <span>Dioptrias vinculadas a esta Ordem de Serviço. Os dados impressos no A4 e na OS do Laboratório usarão estes parâmetros.</span>
                </div>

                {/* Tabela Olho Direito (OD) - Longe */}
                <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-widest text-sky-400 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    1. Visão de Longe — Olho Direito (OD)
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5 sm:gap-3">
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Esférico</label>
                      <input
                        type="text"
                        value={formData.odEsf}
                        onChange={e => handleChange('odEsf', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Cilíndrico</label>
                      <input
                        type="text"
                        value={formData.odCil}
                        onChange={e => handleChange('odCil', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Eixo (°)</label>
                      <input
                        type="text"
                        value={formData.odEixo}
                        onChange={e => handleChange('odEixo', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="180"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DNP (mm)</label>
                      <input
                        type="text"
                        value={formData.odDnp}
                        onChange={e => handleChange('odDnp', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="31"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Altura (mm)</label>
                      <input
                        type="text"
                        value={formData.odAlt}
                        onChange={e => handleChange('odAlt', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="18"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DP (mm)</label>
                      <input
                        type="text"
                        value={formData.odDp}
                        onChange={e => handleChange('odDp', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="mm"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">OPA</label>
                      <input
                        type="text"
                        value={formData.odOpa}
                        onChange={e => handleChange('odOpa', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="---"
                      />
                    </div>
                  </div>
                </div>

                {/* Tabela Olho Esquerdo (OE) - Longe */}
                <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-widest text-indigo-400 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-indigo-400" />
                    1. Visão de Longe — Olho Esquerdo (OE)
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5 sm:gap-3">
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Esférico</label>
                      <input
                        type="text"
                        value={formData.oeEsf}
                        onChange={e => handleChange('oeEsf', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Cilíndrico</label>
                      <input
                        type="text"
                        value={formData.oeCil}
                        onChange={e => handleChange('oeCil', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Eixo (°)</label>
                      <input
                        type="text"
                        value={formData.oeEixo}
                        onChange={e => handleChange('oeEixo', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="180"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DNP (mm)</label>
                      <input
                        type="text"
                        value={formData.oeDnp}
                        onChange={e => handleChange('oeDnp', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="31"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Altura (mm)</label>
                      <input
                        type="text"
                        value={formData.oeAlt}
                        onChange={e => handleChange('oeAlt', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="18"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DP (mm)</label>
                      <input
                        type="text"
                        value={formData.oeDp}
                        onChange={e => handleChange('oeDp', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="mm"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">OPA</label>
                      <input
                        type="text"
                        value={formData.oeOpa}
                        onChange={e => handleChange('oeOpa', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-indigo-500"
                        placeholder="---"
                      />
                    </div>
                  </div>
                </div>

                {/* ─── VISÃO DE PERTO & ADIÇÃO ─── */}
                <div className="bg-slate-950/70 p-4 rounded-2xl border border-amber-500/25 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2">
                    <h4 className="text-xs font-black uppercase tracking-widest text-amber-300 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-400" />
                      2. Visão de Perto (OD / OE) &amp; Adição
                    </h4>
                    <div className="flex items-center gap-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                        Adição (Perto)
                      </label>
                      <input
                        type="text"
                        value={formData.adicao}
                        onChange={e => handleChange('adicao', e.target.value)}
                        className="w-24 bg-slate-900 border border-amber-500/40 rounded-lg px-2.5 py-1 text-xs text-amber-300 font-mono text-center focus:outline-none focus:border-amber-400 font-bold"
                        placeholder="+2.00"
                      />
                    </div>
                  </div>

                  {/* OD Perto */}
                  <div className="space-y-2">
                    <h5 className="text-[11px] font-bold text-amber-400 uppercase">Olho Direito (OD - Perto)</h5>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5 sm:gap-3">
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Esférico</label>
                        <input
                          type="text"
                          value={formData.odPertoEsf}
                          onChange={e => handleChange('odPertoEsf', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Cilíndrico</label>
                        <input
                          type="text"
                          value={formData.odPertoCil}
                          onChange={e => handleChange('odPertoCil', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Eixo (°)</label>
                        <input
                          type="text"
                          value={formData.odPertoEixo}
                          onChange={e => handleChange('odPertoEixo', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="180"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DNP (mm)</label>
                        <input
                          type="text"
                          value={formData.odPertoDnp}
                          onChange={e => handleChange('odPertoDnp', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="31"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Altura (mm)</label>
                        <input
                          type="text"
                          value={formData.odPertoAlt}
                          onChange={e => handleChange('odPertoAlt', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="18"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DP (mm)</label>
                        <input
                          type="text"
                          value={formData.odPertoDp}
                          onChange={e => handleChange('odPertoDp', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="mm"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">OPA</label>
                        <input
                          type="text"
                          value={formData.odPertoOpa}
                          onChange={e => handleChange('odPertoOpa', e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-amber-400"
                          placeholder="---"
                        />
                      </div>
                    </div>
                  </div>

                  {/* OE Perto */}
                  <div className="space-y-2 pt-2 border-t border-white/5">
                    <h5 className="text-[11px] font-bold text-orange-400 uppercase">Olho Esquerdo (OE - Perto)</h5>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5 sm:gap-3">
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Esférico</label>
                        <input
                          type="text"
                          value={formData.oePertoEsf}
                          onChange={e => handleChange('oePertoEsf', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Cilíndrico</label>
                        <input
                          type="text"
                          value={formData.oePertoCil}
                          onChange={e => handleChange('oePertoCil', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Eixo (°)</label>
                        <input
                          type="text"
                          value={formData.oePertoEixo}
                          onChange={e => handleChange('oePertoEixo', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="180"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DNP (mm)</label>
                        <input
                          type="text"
                          value={formData.oePertoDnp}
                          onChange={e => handleChange('oePertoDnp', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="31"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Altura (mm)</label>
                        <input
                          type="text"
                          value={formData.oePertoAlt}
                          onChange={e => handleChange('oePertoAlt', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="18"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">DP (mm)</label>
                        <input
                          type="text"
                          value={formData.oePertoDp}
                          onChange={e => handleChange('oePertoDp', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="mm"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">OPA</label>
                        <input
                          type="text"
                          value={formData.oePertoOpa}
                          onChange={e => handleChange('oePertoOpa', e.target.value)}
                          className="w-full bg-slate-900 border border-orange-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-orange-400"
                          placeholder="---"
                        />
                      </div>
                    </div>
                  </div>

                </div>

                {/* ─── 3. MEDIDAS DA ARMAÇÃO (LABORATÓRIO) ─── */}
                <div className="bg-slate-950/70 p-4 rounded-2xl border border-sky-500/25 space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-widest text-sky-300 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    3. Medidas Técnicas da Armação (Laboratório)
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 sm:gap-3">
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Ponte + Aro</label>
                      <input
                        type="text"
                        value={formData.ponteAro || ''}
                        onChange={e => handleChange('ponteAro', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="Ex: 17-54"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Diagonal Maior</label>
                      <input
                        type="text"
                        value={formData.diagonalMaior || ''}
                        onChange={e => handleChange('diagonalMaior', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="Ex: 55"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Altura Vertical</label>
                      <input
                        type="text"
                        value={formData.alturaVertical || ''}
                        onChange={e => handleChange('alturaVertical', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="Ex: 38"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Ponte</label>
                      <input
                        type="text"
                        value={formData.ponte || ''}
                        onChange={e => handleChange('ponte', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="Ex: 17"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">Aro</label>
                      <input
                        type="text"
                        value={formData.aro || ''}
                        onChange={e => handleChange('aro', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-500"
                        placeholder="Ex: 54"
                      />
                    </div>
                  </div>
                </div>

                {/* Anexo da Receita Médica (Foto ou PDF) */}
                <div className="bg-slate-950/60 border border-amber-500/25 rounded-2xl p-4">
                  <DocumentAttachmentInput
                    label="Foto / PDF da Receita Médica"
                    helperText="Anexe foto ou PDF da receita oftalmológica desta OS (JPG, PNG ou PDF)"
                    value={formData.fotoReceita || ''}
                    onChange={(val) => handleChange('fotoReceita', val)}
                    accentColor="amber"
                    clientName={clientName}
                  />
                </div>

              </div>
            )}

            {/* ─── ABA 3: FINANCEIRO & FORMAS DE PAGAMENTO DO PDV ─── */}
            {activeTab === 'financeiro' && (
              <div className="space-y-6">
                {(osData?.isSecondaryOS || (osData?.FINANCEIRO_UNIFICADO && (cleanVal(osData?.['VALOR TOTAL']) === 0 || osData?.['VALOR TOTAL'] === '0,00'))) && (
                  <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-bold flex items-start gap-3">
                    <span className="text-base">🔗</span>
                    <div>
                      <p className="font-black text-white text-sm">Ordem de Serviço com Cobrança Unificada</p>
                      <p className="text-[11px] opacity-90 mt-0.5">
                        Esta OS pertence a um atendimento com múltiplos óculos. O faturamento, contas a receber e parcelas de boleto foram gerados exclusivamente na OS Principal para não duplicar dívidas no cliente.
                      </p>
                    </div>
                  </div>
                )}

                {/* Bloco 0: Desconto em R$ / Porcentagem (%) e Botão Cortesia (100%) — Idêntico ao PDV */}
                {!(osData?.isSecondaryOS) && (
                  <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Percent size={14} className="text-sky-400" />
                        <span className="text-xs font-black uppercase tracking-wider text-slate-300">
                          Desconto (%) / R$ &amp; Cortesia (100%)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextCortesia = !isCortesia;
                          const base = subtotalBase > 0 ? subtotalBase : cleanVal(formData.valorTotal);
                          applyEditDiscountOrCortesia(base, discountType, nextCortesia ? '' : discountInput, nextCortesia);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 border cursor-pointer ${
                          isCortesia
                            ? 'bg-pink-500 text-white border-pink-400 shadow-lg shadow-pink-500/30'
                            : 'bg-pink-500/10 hover:bg-pink-500/20 text-pink-300 border-pink-500/30'
                        }`}
                      >
                        <Gift size={14} />
                        <span>{isCortesia ? '🎁 Cortesia Ativa (100% OFF)' : '🎁 Aplicar Cortesia (100%)'}</span>
                      </button>
                    </div>

                    {isCortesia ? (
                      <div className="p-3 rounded-xl bg-pink-500/15 border border-pink-500/40 text-pink-200 text-xs font-bold flex items-center justify-between gap-2">
                        <span>🎁 Modo Cortesia ativado — Valor Final da OS zerado para <strong>R$ 0,00</strong> (100% de desconto sobre {fmtMoeda(discountCalc.subtotal)}).</span>
                        <button
                          type="button"
                          onClick={() => applyEditDiscountOrCortesia(subtotalBase, discountType, '', false)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 text-pink-200 border border-pink-400/30 text-[11px] font-black shrink-0 cursor-pointer"
                        >
                          Remover Cortesia
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-4">
                          <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                            Valor Bruto / Subtotal (R$)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={subtotalInput}
                            onChange={e => {
                              const raw = e.target.value;
                              setSubtotalInput(raw);
                              const nextSub = cleanVal(raw);
                              applyEditDiscountOrCortesia(nextSub, discountType, discountInput, false);
                            }}
                            onBlur={e => {
                              const v = cleanVal(e.target.value);
                              if (v > 0) setSubtotalInput(formatMoney(v));
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 font-bold font-mono focus:outline-none focus:border-sky-500"
                            placeholder="0,00"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                            Tipo de Desconto
                          </label>
                          <div className="grid grid-cols-2 gap-1 bg-slate-900 p-1 rounded-xl border border-slate-700">
                            <button
                              type="button"
                              onClick={() => applyEditDiscountOrCortesia(subtotalBase > 0 ? subtotalBase : cleanVal(formData.valorTotal), 'VALOR', discountInput, false)}
                              className={`py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                                discountType === 'VALOR' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              R$
                            </button>
                            <button
                              type="button"
                              onClick={() => applyEditDiscountOrCortesia(subtotalBase > 0 ? subtotalBase : cleanVal(formData.valorTotal), 'PORCENTAGEM', discountInput, false)}
                              className={`py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                                discountType === 'PORCENTAGEM' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              %
                            </button>
                          </div>
                        </div>

                        <div className="sm:col-span-5">
                          <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                            {discountType === 'PORCENTAGEM' ? 'Desconto em Porcentagem (%)' : 'Desconto em Reais (R$)'}
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sky-400 text-xs font-black">
                              {discountType === 'PORCENTAGEM' ? '%' : 'R$'}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={discountInput}
                              onChange={e => {
                                const valStr = e.target.value;
                                const base = subtotalBase > 0 ? subtotalBase : cleanVal(formData.valorTotal);
                                applyEditDiscountOrCortesia(base, discountType, valStr, false);
                              }}
                              placeholder={discountType === 'PORCENTAGEM' ? 'Ex: 10, 15, 20...' : 'Ex: 50,00'}
                              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white font-bold font-mono focus:outline-none focus:border-sky-500"
                            />
                          </div>
                        </div>

                        {discountCalc.discountAmount > 0 && (
                          <div className="sm:col-span-12 flex items-center justify-between text-xs bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2 text-emerald-300 font-bold">
                            <span>
                              🏷️ Desconto aplicado ({discountCalc.discountPercent}%): <strong>- {fmtMoeda(discountCalc.discountAmount)}</strong>
                            </span>
                            <span className="font-mono font-black text-emerald-200">
                              Total Líquido: {fmtMoeda(discountCalc.totalFinal)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Bloco 1: Valor Total e Resumo de Entrada / Restante */}
                {(() => {
                  const entradaMethodLabel = [...new Set(payments.filter(p => p.metodo !== 'carne' && p.metodo !== 'boleto' && p.stage !== 'restante').map(p => formatEditMethodLabel(p.metodo, p.installments || (p.parcelas?.length || 1))).filter(Boolean))].join(' + ') || formData.formaPagamentoEntrada || '';
                  const restanteMethodLabel = [...new Set(payments.filter(p => p.metodo === 'carne' || p.metodo === 'boleto' || p.stage === 'restante').map(p => formatEditMethodLabel(p.metodo, p.installments || (p.parcelas?.length || 1))).filter(Boolean))].join(' + ') || formData.formaPagamentoRestante || '';

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                      <div>
                        <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                          <DollarSign size={13} className="text-emerald-400" /> Valor Total da OS (R$)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={isCortesia ? '0,00' : formData.valorTotal}
                          disabled={isCortesia}
                          onChange={e => {
                            handleChange('valorTotal', e.target.value);
                            const typedVal = cleanVal(e.target.value);
                            if (discountInput) {
                              setDiscountInput('');
                            }
                            setSubtotalBase(typedVal);
                            setSubtotalInput(e.target.value);
                          }}
                          onBlur={e => {
                            const v = cleanVal(e.target.value);
                            if (v > 0) {
                              handleChange('valorTotal', formatMoney(v));
                              setSubtotalBase(v);
                              setSubtotalInput(formatMoney(v));
                            }
                          }}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-emerald-400 font-black focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                          placeholder="0,00"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <DollarSign size={13} className="text-teal-400" /> Entrada / Imediato
                          </label>
                          {totalPagoImediato > 0 && entradaMethodLabel && (
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-300 border border-teal-500/30">
                              {entradaMethodLabel}
                            </span>
                          )}
                        </div>
                        <div className="w-full bg-slate-900/60 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-teal-300 font-bold">
                          {fmtMoeda(totalPagoImediato)}
                        </div>
                        <span className="text-[9px] text-slate-500 mt-0.5 block">
                          {entradaMethodLabel ? `Forma da Entrada: ${entradaMethodLabel}` : 'Dinheiro, PIX, Débito e Crédito'}
                        </span>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <DollarSign size={13} className="text-amber-400" /> Restante / A Prazo / Boleto
                          </label>
                          {totalBoletoCarne > 0 && restanteMethodLabel && (
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              {restanteMethodLabel}
                            </span>
                          )}
                        </div>
                        <div className="w-full bg-slate-900/60 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-amber-300 font-bold">
                          {fmtMoeda(totalBoletoCarne)}
                        </div>
                        <span className="text-[9px] text-slate-500 mt-0.5 block">
                          {restanteMethodLabel ? `Forma do Restante: ${restanteMethodLabel}` : 'Gera duplicatas no Financeiro'}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Banner de Validação da Soma das Formas de Pagamento */}
                <div className={`p-3.5 rounded-2xl border flex items-center justify-between text-xs font-bold transition-all ${
                  isCortesia
                    ? 'bg-pink-500/15 border-pink-500/40 text-pink-200'
                    : isFullyCovered
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : covered > totalFinal + 0.01
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                }`}>
                  <div className="flex items-center gap-2">
                    {isCortesia ? (
                      <Gift size={18} className="text-pink-400 shrink-0" />
                    ) : isFullyCovered ? (
                      <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle size={18} className={covered > totalFinal + 0.01 ? 'text-rose-400 shrink-0' : 'text-amber-400 shrink-0'} />
                    )}
                    <div>
                      <p className="font-black text-sm">
                        {isCortesia
                          ? '🎁 OS em Cortesia (100% Desconto) — Pronta para Salvar!'
                          : isFullyCovered 
                          ? '✅ Valor Total da OS 100% Coberto!' 
                          : covered > totalFinal + 0.01
                          ? `⚠️ Valor Lançado Excede o Total da OS!`
                          : `⚠️ Falta Cobrir: ${fmtMoeda(remaining)}`}
                      </p>
                      <p className="text-[11px] opacity-80 mt-0.5">
                        {isCortesia
                          ? 'Sem cobrança nem geração de parcelas/boletos.'
                          : <>Lançado: <strong>{fmtMoeda(covered)}</strong> de <strong>{fmtMoeda(totalFinal)}</strong>{covered > totalFinal + 0.01 && ` (Excesso de ${fmtMoeda(covered - totalFinal)})`}</>}
                      </p>
                    </div>
                  </div>

                  <span className="text-xs font-mono font-black px-3 py-1 rounded-xl bg-black/30 border border-white/10">
                    {isCortesia || isFullyCovered ? 'R$ 0,00' : fmtMoeda(remaining)}
                  </span>
                </div>

                {/* Seletor de Método de Pagamento (oculto em modo Cortesia) */}
                {!isCortesia && (
                <div className="space-y-3 bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-black uppercase tracking-wider text-slate-400 block">
                        Adicionar Forma de Pagamento
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium">
                        Construtor Dinâmico PDV (Entrada e Restante)
                      </span>
                    </div>

                    {currentMethod !== 'carne' && (
                      <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                        <button
                          type="button"
                          onClick={() => setCurrentStage('entrada')}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                            currentStage === 'entrada'
                              ? 'bg-teal-500 text-slate-950 shadow-sm'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          🟢 Entrada (Sinal)
                        </button>
                        <button
                          type="button"
                          onClick={() => setCurrentStage('restante')}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                            currentStage === 'restante'
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          🟡 Restante (Falta)
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                    {[
                      { id: 'dinheiro', label: '💵 Dinheiro' },
                      { id: 'pix', label: '⚡ PIX' },
                      { id: 'debito', label: '💳 Débito' },
                      { id: 'credito', label: '💳 Crédito' },
                      { id: 'carne', label: '📄 Boleto' },
                      { id: 'combinar', label: '🤝 A Combinar' }
                    ].map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setCurrentMethod(p.id);
                          if (p.id === 'combinar') setCurrentStage('restante');
                        }}
                        className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border text-center ${
                          currentMethod === p.id
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black shadow-lg shadow-emerald-500/20'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {/* Campos do Método Selecionado */}
                  <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-400 font-bold">Valor deste Lançamento:</span>
                      <div className="relative flex-1 max-w-[160px]">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">R$</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={paymentInputVal}
                          onChange={e => setPaymentInputVal(e.target.value)}
                          onBlur={e => {
                            const v = cleanVal(e.target.value);
                            if (v > 0) setPaymentInputVal(formatMoney(v));
                          }}
                          placeholder={formatMoney(remaining > 0 ? remaining : totalFinal)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl py-1.5 pl-8 pr-2.5 text-right text-xs text-white font-bold focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    {/* Dinheiro: Troco */}
                    {currentMethod === 'dinheiro' && (
                      <div className="space-y-2 pt-2 border-t border-slate-800">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs text-slate-400 font-bold">Valor Entregue pelo Cliente:</span>
                          <div className="relative flex-1 max-w-[160px]">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">R$</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={cashTendered}
                              onChange={e => setCashTendered(e.target.value)}
                              onBlur={e => {
                                const v = cleanVal(e.target.value);
                                if (v > 0) setCashTendered(formatMoney(v));
                              }}
                              placeholder={formatMoney(cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal))}
                              className="w-full bg-slate-950 border border-slate-700 rounded-xl py-1.5 pl-8 pr-2.5 text-right text-xs text-white font-bold focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                        </div>

                        {cleanVal(cashTendered) > (cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) && (
                          <div className="flex justify-between items-center text-xs font-black text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/20">
                            <span>Troco a Devolver:</span>
                            <span>{fmtMoeda(cleanVal(cashTendered) - (cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)))}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Crédito ou Boleto */}
                    {['carne', 'credito'].includes(currentMethod) && (
                      <div className="space-y-3 pt-2 border-t border-slate-800">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400 font-bold">Parcelas:</span>
                          <select
                            value={payInstallments}
                            onChange={e => {
                              setPayInstallments(Number(e.target.value));
                              setCustomDueDates({});
                            }}
                            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white font-bold cursor-pointer"
                          >
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => {
                              const calcVal = (cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) / n;
                              return (
                                <option key={n} value={n}>{n}x de {fmtMoeda(calcVal)}</option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Vencimentos exclusivamente para Boleto */}
                        {currentMethod === 'carne' && (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-slate-400 font-bold">1º Vencimento:</span>
                              <input
                                type="date"
                                value={payFirstDueDate}
                                onChange={e => {
                                  setPayFirstDueDate(e.target.value);
                                  setCustomDueDates({});
                                }}
                                className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1 text-xs text-white font-bold"
                              />
                            </div>

                            {payInstallments > 1 && (
                              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                                <div className="flex items-center justify-between text-[11px] text-emerald-400 font-bold border-b border-slate-800 pb-1.5">
                                  <span className="flex items-center gap-1.5 uppercase tracking-wider font-black">
                                    <Calendar size={13} /> Todas as Datas ({payInstallments}x)
                                  </span>
                                  <span className="text-slate-400 font-mono">
                                    {fmtMoeda((cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) / payInstallments)} / parc
                                  </span>
                                </div>
                                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                                  {Array.from({ length: payInstallments }, (_, i) => {
                                    const num = i + 1;
                                    const calculatedDate = getInstallmentDate(payFirstDueDate, i);
                                    const currentDateVal = customDueDates[num] || calculatedDate;
                                    const valPerParc = (cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) / payInstallments;
                                    return (
                                      <div key={num} className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800 flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-black text-slate-300">
                                          {num}ª Parcela ({fmtMoeda(valPerParc)}):
                                        </span>
                                        <input
                                          type="date"
                                          value={currentDateVal}
                                          onChange={e => setCustomDueDates(prev => ({ ...prev, [num]: e.target.value }))}
                                          className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Botão de Adicionar / Dividir Pagamento */}
                    <button
                      type="button"
                      onClick={handleAddPayment}
                      disabled={payments.length > 0 && isFullyCovered}
                      className={`w-full py-2.5 rounded-xl border font-bold text-xs transition-all flex items-center justify-center gap-1.5 ${
                        payments.length > 0 && isFullyCovered
                          ? 'bg-slate-950/60 text-slate-500 border-slate-800 cursor-not-allowed'
                          : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border-indigo-500/30'
                      }`}
                    >
                      {payments.length > 0 && isFullyCovered ? (
                        <span>✅ Total da OS já Coberto ({fmtMoeda(totalFinal)})</span>
                      ) : (
                        <>
                          <Plus size={14} />
                          <span>
                            + Dividir / Adicionar Pagamento {currentMethod === 'carne' ? '(Restante no Boleto)' : (currentStage === 'restante' ? '(Restante)' : '(Entrada)')} {
                              (cleanVal(paymentInputVal) || (currentMethod === 'dinheiro' ? cleanVal(cashTendered) : 0)) > 0
                                ? `de ${fmtMoeda(cleanVal(paymentInputVal) || cleanVal(cashTendered))}`
                                : (remaining > 0 ? `de ${fmtMoeda(remaining)}` : '')
                            }
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
                )}

                {/* Lista de Pagamentos Lançados */}
                {!isCortesia && payments.length > 0 && (
                  <div className="space-y-2 bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Pagamentos Lançados nesta OS ({payments.length}):
                      </span>
                      <button
                        type="button"
                        onClick={handleClearPayments}
                        className="text-[10px] font-bold text-rose-400 hover:text-rose-300 hover:underline transition-colors"
                      >
                        Limpar Todos
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {payments.map(p => {
                        const isRestantePay = p.metodo === 'carne' || p.metodo === 'boleto' || p.stage === 'restante';
                        const isBoletoFixed = p.metodo === 'carne' || p.metodo === 'boleto';
                        return (
                          <div key={p.id} className="p-3 bg-slate-900 rounded-xl border border-slate-800 flex justify-between items-center gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0 pr-2 flex-wrap">
                              <button
                                type="button"
                                disabled={isBoletoFixed}
                                onClick={() => togglePaymentStage(p.id)}
                                title={isBoletoFixed ? 'Boleto é sempre contabilizado no Restante / A Prazo' : 'Clique para alternar entre Entrada e Restante'}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border transition-all ${
                                  isRestantePay
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                                    : 'bg-teal-500/15 text-teal-300 border-teal-500/35 hover:bg-teal-500/25'
                                } ${isBoletoFixed ? 'cursor-default' : 'cursor-pointer'}`}
                              >
                                {isRestantePay ? 'Restante' : 'Entrada'}
                              </button>
                              <p className="font-bold text-white leading-relaxed">{p.texto}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-black text-emerald-400 font-mono text-sm">{fmtMoeda(p.valor)}</span>
                              <button
                                type="button"
                                onClick={() => removePayment(p.id)}
                                className="text-slate-500 hover:text-rose-400 transition-colors p-1.5 rounded-lg hover:bg-rose-500/10"
                                title="Remover este pagamento"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* SELETOR DE TITULAR DO BOLETO / CARNÊ NA EDIÇÃO */}
                    {(payments.some(p => p.metodo === 'carne' || p.metodo === 'boleto') || currentMethod === 'carne') && (
                      (() => {
                        const currentTitular = formData.boletoTitularType || formData.boletoTitularTipo || 'cliente';
                        return (
                          <div className="p-3 bg-slate-950 rounded-xl border border-indigo-500/30 space-y-2 mt-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black uppercase text-indigo-300 flex items-center gap-1.5">
                                <Users size={12} className="text-amber-400" />
                                Titular / Pagador das Parcelas do Boleto:
                              </span>
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                {currentTitular === 'responsavel' ? '🛡️ Responsável Legal' : '👤 Cliente Titular'}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleChange('boletoTitularType', 'cliente')}
                                className={`p-2 rounded-xl border text-left transition-all ${
                                  currentTitular === 'cliente'
                                    ? 'bg-emerald-500/20 border-emerald-500/50 text-white shadow-sm'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-black uppercase">👤 Cliente Titular</span>
                                  {currentTitular === 'cliente' && <CheckCircle2 size={12} className="text-emerald-400" />}
                                </div>
                                <p className="text-[10px] font-bold text-slate-200 truncate mt-0.5">
                                  {osData?.['CLIENTE'] || 'Cliente'}
                                </p>
                                {osData?.['CPF'] && (
                                  <p className="text-[9px] text-slate-400 font-mono">
                                    CPF: {osData?.['CPF']}
                                  </p>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleChange('boletoTitularType', 'responsavel')}
                                className={`p-2 rounded-xl border text-left transition-all ${
                                  currentTitular === 'responsavel'
                                    ? 'bg-amber-500/20 border-amber-500/50 text-white shadow-sm'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-black uppercase">🛡️ Responsável</span>
                                  {currentTitular === 'responsavel' && <CheckCircle2 size={12} className="text-amber-400" />}
                                </div>
                                <p className="text-[10px] font-bold text-amber-200 truncate mt-0.5">
                                  {formData.customRespName || formData.boletoPagadorNome || osData?.['Responsável Nome'] || 'Informar Responsável'}
                                </p>
                                {(formData.customRespCpf || formData.boletoPagadorCpf || osData?.['Responsável CPF']) ? (
                                  <p className="text-[9px] text-amber-300/70 font-mono">
                                    CPF: {formData.customRespCpf || formData.boletoPagadorCpf || osData?.['Responsável CPF']}
                                  </p>
                                ) : (
                                  <p className="text-[9px] text-slate-500">(Clique para preencher)</p>
                                )}
                              </button>
                            </div>

                            {currentTitular === 'responsavel' && (
                              <div className="bg-slate-900 p-2.5 rounded-lg border border-amber-500/30 space-y-2 mt-1">
                                <span className="text-[10px] font-bold text-amber-300 block">
                                  Dados do Responsável Legal / Financeiro:
                                </span>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                  <div>
                                    <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">Nome do Responsável</label>
                                    <input
                                      type="text"
                                      value={formData.customRespName || ''}
                                      onChange={e => handleChange('customRespName', e.target.value)}
                                      placeholder="Nome completo do responsável"
                                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-500"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">CPF do Responsável</label>
                                    <input
                                      type="text"
                                      value={formData.customRespCpf || ''}
                                      onChange={e => handleChange('customRespCpf', e.target.value)}
                                      placeholder="000.000.000-00"
                                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                )}

                {/* Alerta Informativo de Reconfirmação do Financeiro */}
                <div className="p-4 rounded-2xl bg-sky-950/40 border border-sky-500/30 text-sky-200 text-xs flex items-start gap-3">
                  <ShieldCheck size={20} className="text-sky-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-black uppercase tracking-wide text-sky-300">
                      Reconfirmação Financeira Obrigatória (Semáforo Azul)
                    </p>
                    <p className="text-slate-300 leading-relaxed text-[11px]">
                      Ao salvar as alterações, a OS voltará para <strong>"Aguardando Confirmação"</strong>. O financeiro revalidará os lançamentos e gerará as duplicatas limpas e atualizadas no sistema, evitando qualquer cobrança duplicada no boleto do cliente.
                    </p>
                  </div>
                </div>

              </div>
            )}

            {/* Rodapé de Ações */}
            <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <div className="flex items-center justify-between sm:justify-start gap-2 text-xs font-mono font-bold text-slate-400">
                <span>Total: <strong className="text-emerald-400">{fmtMoeda(totalFinal)}</strong></span>
                <span>•</span>
                <span>Lançado: <strong className={isFullyCovered ? "text-emerald-400" : "text-amber-400"}>{fmtMoeda(covered)}</strong></span>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all text-center"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 text-white text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-pink-500/25 flex items-center justify-center gap-2 active:scale-95"
                >
                  <Save size={16} />
                  <span>Salvar Alterações da OS</span>
                </button>
              </div>
            </div>

          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default EditOSModal;
