import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ShoppingCart, User, Search, Plus, Trash2, CheckCircle2,
  Printer, DollarSign, CreditCard, QrCode, FileText,
  Package, AlertTriangle, ArrowRight, Eye, ChevronDown,
  Sparkles, RefreshCw, X, ShieldCheck, Calendar, Phone,
  UserPlus, ClipboardList, Glasses, Layers, Tag, Check,
  Lock, Unlock, ArrowDownRight, ArrowUpRight, Building, Wallet, History, Receipt,
  Ticket, Percent, AlertOctagon, Star, Gift, Loader2, Info, Clock, Users
} from 'lucide-react';
import PrintableOS from './PrintableOS';
import PrintableReceipt from './PrintableReceipt';
import OSGeneratorModal from './OSGeneratorModal';
import CashManagementModal, { PrintableCashVoucher } from './CashManagementModal';
import { parseItemDate, isCashMovementMatchingOS, buildSyncedCashMovementFromSale } from '../cashShiftUtils';
import CashHistoryModal from './CashHistoryModal';
import PrintableCashClosingReport from './PrintableCashClosingReport';
import PrintableCashMovementSheet from './PrintableCashMovementSheet';
import { PrintableLabelModal } from './PrintableLabel';
import { decrementStockAtomically, isSameClient } from '../firebaseSync';
import { 
  resolveOSUnit, 
  resolveOSFinancials, 
  calculateNextBaseOS,
  normalizeStoreCity,
  enforceCityOSPrefix,
  resolveDistinctResponsible,
  normalizeInstallmentDateIso,
  ensureFutureInstallmentDueDate
} from '../reparcelamentoUtils';
import { InstagramIcon, WhatsAppIcon } from './SocialMediaButtons';
import {
  findMatchingVoucher,
  getAvailableVouchersForStore,
  sanitizeVoucherForFirestore,
  formatVoucherValidityBr,
  isVoucherExpired
} from '../voucherUtils';
import {
  buildSanitizedClientUpdate,
  checkClientDuplicate,
  formatCpfCnpjInput,
  isValidCpfCnpj,
  normalizePersonName,
  normalizeClientCityName
} from '../clientEditUtils';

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

const parseCurrency = cleanVal;

export const isLenteFisica = (item) => {
  if (!item) return false;
  const rawTipo = String(item['TIPO_LENTE'] || item['tipo_lente'] || item['FORMATO'] || item['formato'] || '').trim().toLowerCase();
  // Todas as lentes do sistema são DIGITAIS por padrão, a não ser que explicitamente cadastradas/alteradas para 'Física'
  return rawTipo.includes('físic') || rawTipo.includes('fisic');
};

const withTimeout = (promise, ms = 2500) => {
  if (!promise || typeof promise.then !== 'function') return Promise.resolve(promise);
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout de sincronização do banco')), ms))
  ]);
};

const POSRegister = ({
  data = {},
  setData,
  clientsData = [],
  salesData = [],
  armacoesData = [],
  lentesData = [],
  receberData = [],
  currentUser,
  onAddSale,
  onAddClient,
  onUpdateRow,
  onDeleteRow,
  onAddRow,
  onAddBatch,
  onNavigateToNewClient,
  onNavigateToERP,
  onBack
}) => {
  // ─── ESTADOS PRINCIPAIS ──────────────────────────────────────────
  const [selectedClient, setSelectedClient] = useState(null);
  const [clientSearch, setClientSearch] = useState('');

  // Modal de Cadastro Rápido de Cliente (sem sair do PDV e sem perder o carrinho)
  const [isQuickClientModalOpen, setIsQuickClientModalOpen] = useState(false);
  const [quickClientForm, setQuickClientForm] = useState({
    nome: '',
    cpf: '',
    whatsapp: '',
    cidade: '',
    odEsf: '',
    oeEsf: '',
    medico: ''
  });
  const [quickClientError, setQuickClientError] = useState('');
  const [quickClientMatchedExisting, setQuickClientMatchedExisting] = useState(null);
  const [isSavingQuickClient, setIsSavingQuickClient] = useState(false);

  // Carrinho de Compras
  const [cart, setCart] = useState([]);
  const [mobileTab, setMobileTab] = useState('produtos'); // 'produtos' | 'carrinho'
  const [productCategory, setProductCategory] = useState('armacoes'); // 'mais_vendidos', 'armacoes', 'lentes', 'todos', 'avulso'
  const [productSearch, setProductSearch] = useState('');
  const [selectedCityStock, setSelectedCityStock] = useState('TODAS');
  const [visibleProductLimit, setVisibleProductLimit] = useState(300);

  // Item Avulso
  const [customItem, setCustomItem] = useState({ nome: '', preco: '', qtd: 1, categoria: 'Outros', detalhes: '' });

  // Desconto Global, Cortesia (100%) & Vouchers
  const [discountInput, setDiscountInput] = useState('');
  const [discountType, setDiscountType] = useState('VALOR'); // 'VALOR' (R$) | 'PORCENTAGEM' (%)
  const [isCortesia, setIsCortesia] = useState(false);
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [appliedVouchers, setAppliedVouchers] = useState([]);
  const [voucherError, setVoucherError] = useState('');

  const handleToggleCortesia = () => {
    if (!isCortesia) {
      setIsCortesia(true);
      setDiscountType('PORCENTAGEM');
      setDiscountInput('100');
      setPayments([]);
      setPaymentInputVal('');
      setCashTendered('');
      setCurrentStage('entrada');
    } else {
      setIsCortesia(false);
      setDiscountInput('');
      setDiscountType('VALOR');
    }
  };

  const vouchersData = useMemo(() => {
    const list = data?.['VOUCHERS'] || data?.['Cupons'] || data?.['CUPONS'] || [];
    if (Array.isArray(list) && list.length > 0) {
      try {
        localStorage.setItem('YASMIN_VOUCHERS', JSON.stringify(list));
      } catch {}
      return list;
    }
    try {
      const cached = JSON.parse(localStorage.getItem('YASMIN_VOUCHERS') || '[]');
      if (Array.isArray(cached) && cached.length > 0) return cached;
    } catch {}
    return [];
  }, [data]);

  // ─── SISTEMA DE PAGAMENTO ────────────────────────────────────────
  const [payments, setPayments] = useState([]);
  const [currentMethod, setCurrentMethod] = useState('dinheiro'); // 'dinheiro', 'pix', 'debito', 'credito', 'carne'
  const [currentStage, setCurrentStage] = useState('entrada'); // 'entrada' | 'restante'
  const [paymentInputVal, setPaymentInputVal] = useState('');
  const [payInstallments, setPayInstallments] = useState(1);
  const [payFirstDueDate, setPayFirstDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [dueDateAutoFixNote, setDueDateAutoFixNote] = useState('');
  const [customDueDates, setCustomDueDates] = useState({});
  const [cashTendered, setCashTendered] = useState('');
  const getLocalTodayIso = (d = new Date()) => {
    const dt = d instanceof Date && !isNaN(d.getTime()) ? d : new Date();
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };
  const lastCartSnapshotRef = useRef([]);
  const lastSavedOSPrintDataRef = useRef(null);
  const [posSaleDate, setPosSaleDate] = useState(() => getLocalTodayIso());
  const [posSaleTime, setPosSaleTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  // Titular das Parcelas do Boleto / Carnê (Cliente Titular vs Responsável Legal)
  const [boletoTitularType, setBoletoTitularType] = useState('cliente'); // 'cliente' | 'responsavel'
  const [customRespName, setCustomRespName] = useState('');
  const [customRespCpf, setCustomRespCpf] = useState('');

  // Sincronizar dados do responsável apenas quando o ID/CPF do cliente selecionado mudar (evita apagar digitação em re-renders)
  const lastSelectedClientKeyRef = useRef(null);
  useEffect(() => {
    if (selectedClient) {
      const clientKey = String(
        selectedClient.id || selectedClient._id || selectedClient['CPF / CNPJ'] || selectedClient['CPF'] || selectedClient['Nome Completo'] || selectedClient['NOME'] || ''
      );
      if (lastSelectedClientKeyRef.current === clientKey) return;
      lastSelectedClientKeyRef.current = clientKey;
      const respN = String(
        selectedClient['Responsável Nome'] || 
        selectedClient['Responsável'] || 
        selectedClient['RESPONSAVEL'] || 
        selectedClient['responsavelNome'] || 
        ''
      ).trim();
      const respC = String(
        selectedClient['Responsável CPF'] || 
        selectedClient['RESPONSAVEL_CPF'] || 
        selectedClient['responsavelCpf'] || 
        ''
      ).trim();
      setCustomRespName(respN);
      setCustomRespCpf(respC);
    } else {
      lastSelectedClientKeyRef.current = null;
      setCustomRespName('');
      setCustomRespCpf('');
      setBoletoTitularType('cliente');
    }
  }, [selectedClient]);

  const getInstallmentDate = (firstDateStr, offset) => {
    if (!firstDateStr) {
      const d = new Date();
      d.setDate(d.getDate() + 30 * (offset + 1));
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    const parts = firstDateStr.split('-');
    if (parts.length === 3) {
      const baseYear = parseInt(parts[0], 10);
      const baseMonthIdx = parseInt(parts[1], 10) - 1;
      const baseDay = parseInt(parts[2], 10);
      const totalMonths = baseMonthIdx + offset;
      const targetYear = baseYear + Math.floor(totalMonths / 12);
      const targetMonthIdx = ((totalMonths % 12) + 12) % 12;
      const maxDayInMonth = new Date(targetYear, targetMonthIdx + 1, 0).getDate();
      const safeDay = Math.min(baseDay, maxDayInMonth);
      return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    }
    return firstDateStr;
  };

  // Estado de Sucesso / Pós-Venda
  const [completedSale, setCompletedSale] = useState(null);
  const [savedClientForOS, setSavedClientForOS] = useState(null);
  const [isFinalizingSale, setIsFinalizingSale] = useState(false);
  const [postSaleForm, setPostSaleForm] = useState({
    os: '',
    cliente: '',
    telefone: '',
    instagram: '',
    facebook: '',
    tiktok: '',
    tipoPosVenda: 'Acompanhamento de Adaptação (15 dias)',
    voucher: '',
    obsPosVenda: '',
    syncStatus: 'idle',
    syncMessage: ''
  });

  useEffect(() => {
    if (completedSale) {
      const activeClient = savedClientForOS || selectedClient || {};
      const resolvedOS = completedSale['OS DA VENDA'] || completedSale.numeroOS || completedSale.OS || completedSale.VENDA_OS || (completedSale.id ? String(completedSale.id).replace(/\D/g, '').slice(-6) : '');
      const rawInsta = activeClient['Instagram'] || activeClient['instagram'] || activeClient['INSTAGRAM'] || '';
      const cleanInsta = rawInsta ? (rawInsta.startsWith('@') ? rawInsta : `@${rawInsta}`) : '';

      setPostSaleForm(prev => ({
        ...prev,
        os: resolvedOS || prev.os || '',
        cliente: completedSale.CLIENTE || activeClient['Nome Completo'] || activeClient['NOME'] || prev.cliente || '',
        telefone: activeClient['WhatsApp'] || activeClient['TELEFONE'] || completedSale.TELEFONE || prev.telefone || '',
        instagram: prev.instagram || cleanInsta,
        facebook: prev.facebook || activeClient['Facebook'] || activeClient['facebook'] || '',
        tiktok: prev.tiktok || activeClient['TikTok'] || activeClient['tiktok'] || '',
        tipoPosVenda: prev.tipoPosVenda || 'Acompanhamento de Adaptação (15 dias)',
        voucher: prev.voucher || completedSale.voucher || activeClient['VOUCHER'] || '',
        obsPosVenda: prev.obsPosVenda || ''
      }));
    }
  }, [completedSale, savedClientForOS, selectedClient]);

  // Modal de Geração de OS
  const [isOSModalOpen, setIsOSModalOpen] = useState(false);
  const [osPrintData, setOsPrintData] = useState(null);
  const [receiptPrintData, setReceiptPrintData] = useState(null);

  // 🛡️ Referência estável de clientData para o OSGeneratorModal (evita criar novo objeto inline a cada re-render do PDV)
  const osModalClientData = useMemo(() => {
    if (!savedClientForOS) return null;
    const cs = completedSale || {};
    const pickTx = (csVal, clVal) => (csVal !== undefined && csVal !== null && csVal !== '') ? csVal : clVal;
    const effectiveItens = (Array.isArray(cs.itens) && cs.itens.length > 0)
      ? cs.itens
      : (Array.isArray(savedClientForOS.itens) && savedClientForOS.itens.length > 0 ? savedClientForOS.itens : (cart || []));
    const effectiveParcelas = (Array.isArray(cs.parcelas) && cs.parcelas.length > 0)
      ? cs.parcelas
      : (savedClientForOS.parcelas || []);
    return {
      ...savedClientForOS,
      valorTotal: pickTx(cs.valorTotal ?? cs['VALOR TOTAL'], savedClientForOS.valorTotal),
      'VALOR TOTAL': pickTx(cs['VALOR TOTAL'] ?? cs.valorTotal, savedClientForOS['VALOR TOTAL']),
      valorEntrada: pickTx(cs['VALOR ENTRADA'] ?? cs.valorEntrada, savedClientForOS.valorEntrada),
      'VALOR ENTRADA': pickTx(cs['VALOR ENTRADA'] ?? cs.valorEntrada, savedClientForOS['VALOR ENTRADA']),
      restante: pickTx(cs.RESTANTE ?? cs.restante, savedClientForOS.restante),
      RESTANTE: pickTx(cs.RESTANTE ?? cs.restante, savedClientForOS.RESTANTE),
      formasPagamento: pickTx(cs.FORMAS_PAGAMENTO ?? cs.FORMA_PAGTO ?? cs.formaPagamento, savedClientForOS.formasPagamento),
      FORMAS_PAGAMENTO: pickTx(cs.FORMAS_PAGAMENTO ?? cs.FORMA_PAGTO ?? cs.formaPagamento, savedClientForOS.FORMAS_PAGAMENTO),
      FORMA_ENTRADA: pickTx(cs.FORMA_ENTRADA ?? cs.formaPagamentoEntrada, savedClientForOS.FORMA_ENTRADA),
      formaPagamentoEntrada: pickTx(cs.formaPagamentoEntrada ?? cs.FORMA_ENTRADA, savedClientForOS.formaPagamentoEntrada),
      FORMA_RESTANTE: pickTx(cs.FORMA_RESTANTE ?? cs.formaPagamentoRestante, savedClientForOS.FORMA_RESTANTE),
      formaPagamentoRestante: pickTx(cs.formaPagamentoRestante ?? cs.FORMA_RESTANTE, savedClientForOS.formaPagamentoRestante),
      parcelas: effectiveParcelas,
      PARCELAS_JSON: JSON.stringify(effectiveParcelas),
      voucher: cs.voucherRemoved ? '' : pickTx(cs.voucher ?? cs.VOUCHER, savedClientForOS.voucher),
      VOUCHER: cs.voucherRemoved ? '' : pickTx(cs.VOUCHER ?? cs.voucher, savedClientForOS.VOUCHER),
      desconto: pickTx(cs.desconto ?? cs.DESCONTO, savedClientForOS.desconto),
      DESCONTO: pickTx(cs.DESCONTO ?? cs.desconto, savedClientForOS.DESCONTO),
      descontoVoucher: cs.voucherRemoved ? 0 : pickTx(cs.descontoVoucher ?? cs.DESCONTO_VOUCHER, savedClientForOS.descontoVoucher),
      DESCONTO_VOUCHER: cs.voucherRemoved ? 0 : pickTx(cs.DESCONTO_VOUCHER ?? cs.descontoVoucher, savedClientForOS.DESCONTO_VOUCHER),
      descontoTipo: pickTx(cs.descontoTipo ?? cs.TIPO_DESCONTO, savedClientForOS.descontoTipo),
      TIPO_DESCONTO: pickTx(cs.TIPO_DESCONTO ?? cs.descontoTipo, savedClientForOS.TIPO_DESCONTO),
      descontoPercentual: pickTx(cs.descontoPercentual ?? cs.DESCONTO_PERCENTUAL, savedClientForOS.descontoPercentual),
      DESCONTO_PERCENTUAL: pickTx(cs.DESCONTO_PERCENTUAL ?? cs.descontoPercentual, savedClientForOS.DESCONTO_PERCENTUAL),
      subtotal: pickTx(cs.subtotal ?? cs.SUBTOTAL, savedClientForOS.subtotal),
      SUBTOTAL: pickTx(cs.SUBTOTAL ?? cs.subtotal, savedClientForOS.SUBTOTAL),
      isCortesia: cs.isCortesia !== undefined ? Boolean(cs.isCortesia) : Boolean(savedClientForOS.isCortesia),
      CORTESIA: cs.CORTESIA !== undefined ? Boolean(cs.CORTESIA) : Boolean(savedClientForOS.CORTESIA),
      observacoes: pickTx(cs.OBSERVACOES ?? cs.observacoes, savedClientForOS.observacoes),
      OBSERVACOES: pickTx(cs.OBSERVACOES ?? cs.observacoes, savedClientForOS.OBSERVACOES),
      itens: effectiveItens,
      cart: effectiveItens,
      saleId: cs.id
    };
  }, [savedClientForOS, completedSale, cart]);

  // ─── GESTÃO DE FLUXO DE CAIXA, TURNOS & SANGRIA ──────────────────
  const isVendor = currentUser?.role === 'vendedor';
  const isExternalVendor = isVendor && (
    String(currentUser?.city || currentUser?.assignedStore || '').trim().toLowerCase().includes('extern') ||
    String(currentUser?.role || '').trim().toLowerCase().includes('extern')
  );

  const isProductFromVendaExterna = (item) => {
    if (!item) return false;
    const u = String(item.UNIDADE || item.CIDADE || item.LOJA || item.Unidade || item.unidade || '').trim().toLowerCase();
    return u.includes('extern');
  };
  // Se for vendedor de loja fixa, fica travado na unidade. Se for Vendedor Externo (ou admin), pode selecionar a loja livremente no PDV!
  const rawUserFixedCity = (isVendor && !isExternalVendor) ? (currentUser?.city || currentUser?.assignedStore || null) : null;
  const userFixedCity = rawUserFixedCity ? normalizeStoreCity(rawUserFixedCity, 'Cajati') : null;

  const [selectedPOSCity, setSelectedPOSCity] = useState(() => {
    if (userFixedCity) return userFixedCity;
    if (isExternalVendor) return 'Venda Externa';
    try {
      const savedPosCity = sessionStorage.getItem('YASMIN_POS_SELECTED_CITY');
      if (savedPosCity) return normalizeStoreCity(savedPosCity, 'Cajati');
    } catch {}
    return normalizeStoreCity(currentUser?.city || currentUser?.assignedStore, 'Cajati');
  });

  useEffect(() => {
    if (userFixedCity) {
      setSelectedPOSCity(userFixedCity);
    } else if (isExternalVendor) {
      setSelectedPOSCity('Venda Externa');
    } else if (selectedPOSCity) {
      try {
        sessionStorage.setItem('YASMIN_POS_SELECTED_CITY', selectedPOSCity);
      } catch {}
    }
  }, [userFixedCity, isExternalVendor, selectedPOSCity]);

  // 🛡️ Auto-sincroniza Loja do PDV para Venda Externa quando operador sem loja fixa seleciona cliente de Venda Externa
  useEffect(() => {
    if (!selectedClient || userFixedCity || isExternalVendor) return;
    const clientUnitHint = String(
      selectedClient['selectedCity'] ||
      selectedClient['UNIDADE'] ||
      selectedClient['LOJA'] ||
      selectedClient['unidadeOS'] ||
      selectedClient['Cidade'] ||
      selectedClient['CIDADE'] ||
      ''
    ).trim();
    if (/extern/i.test(clientUnitHint)) {
      setSelectedPOSCity('Venda Externa');
    }
  }, [selectedClient, userFixedCity, isExternalVendor]);

  const [cashModalState, setCashModalState] = useState({ isOpen: false, type: 'ABERTURA' });
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [cashVoucherPrintData, setCashVoucherPrintData] = useState(null);
  const [cashClosingPdfData, setCashClosingPdfData] = useState(null);
  const [cashContabilSheetData, setCashContabilSheetData] = useState(null);

  const handleTriggerCashPrint = (voucher) => {
    setOsPrintData(null);
    setReceiptPrintData(null);
    if (voucher && voucher.type === 'CONTABIL_SHEET') {
      setCashVoucherPrintData(null);
      setCashClosingPdfData(null);
      setCashContabilSheetData(voucher);
    } else if (voucher && voucher.type === 'PDF_REPORT') {
      setCashVoucherPrintData(null);
      setCashContabilSheetData(null);
      setCashClosingPdfData(voucher);
    } else {
      setCashClosingPdfData(null);
      setCashContabilSheetData(null);
      setCashVoucherPrintData(voucher);
    }
    setTimeout(() => {
      window.print();
    }, 250);
  };

  const openContabilCashMovementSheet = (customData = {}) => {
    handleTriggerCashPrint({
      type: 'CONTABIL_SHEET',
      closingData: customData.closingData || {},
      movements: customData.movements || [],
      storeName: customData.storeName || selectedPOSCity,
      shiftNumber: customData.shiftNumber || '',
      dateStr: customData.dateStr || new Date().toLocaleDateString('pt-BR')
    });
  };

  const cashMovements = useMemo(() => {
    return data?.['FLUXO_CAIXA'] || [];
  }, [data]);

  const activeSession = useMemo(() => {
    const cityMovements = [...cashMovements]
      .filter(m => m.unidade === selectedPOSCity)
      .sort((a, b) => {
        const da = parseItemDate(a)?.getTime() || 0;
        const db = parseItemDate(b)?.getTime() || 0;
        return da - db;
      });

    let currentOpen = null;
    cityMovements.forEach(m => {
      if (m.tipo === 'ABERTURA') {
        currentOpen = {
          unidade: m.unidade,
          operador: m.operador,
          fundoInicial: cleanVal(m.valor),
          dataHoraAbertura: m.dataHora || m.timestamp,
          timestamp: m.dataHora || m.timestamp
        };
      } else if (m.tipo === 'FECHAMENTO') {
        currentOpen = null;
      }
    });

    return currentOpen;
  }, [cashMovements, selectedPOSCity]);

  const liveDrawerCash = useMemo(() => {
    if (!activeSession) return 0;
    const sessionStart = parseItemDate({ dataHora: activeSession.dataHoraAbertura || activeSession.timestamp }) || new Date(0);
    const movements = cashMovements.filter(m => {
      if (m.unidade !== selectedPOSCity) return false;
      const mDate = parseItemDate(m);
      if (!mDate) return false;
      return mDate >= sessionStart;
    });

    let saldo = activeSession.fundoInicial || 0;
    movements.forEach(m => {
      const v = cleanVal(m.valor);
      const fp = String(m.formaPagamento || '').toUpperCase();
      const tipo = String(m.tipo || '').toUpperCase();
      if (tipo === 'SUPRIMENTO') saldo += v;
      else if (tipo === 'SANGRIA') saldo -= v;
      else if (tipo === 'SAÍDA' || tipo === 'SAIDA' || tipo === 'PAGAMENTO') saldo -= v;
      else if (tipo === 'RECEBIMENTO' && (fp.includes('DINHEIRO') || !fp)) {
        saldo += v;
      } else if (tipo === 'VENDA') {
        if (Array.isArray(m.paymentSplits) && m.paymentSplits.length > 0) {
          m.paymentSplits.forEach(sp => {
            const spFp = String(sp.forma || sp.formaRaw || '').toUpperCase();
            if (spFp.includes('DINHEIRO')) saldo += cleanVal(sp.valor);
          });
        } else if (fp.includes('DINHEIRO')) {
          saldo += v;
        }
      }
    });
    return saldo; // Permite saldo negativo se sangrias excederem o caixa
  }, [activeSession, cashMovements, selectedPOSCity]);

  const handleOpenCash = async (openData) => {
    if (onAddRow) {
      const dtIso = openData.dataHoraAbertura || openData.dataHora || new Date().toISOString();
      const dtObj = new Date(dtIso);
      const dtFormatted = openData.data || dtObj.toLocaleDateString('pt-BR');
      const dtTime = openData.hora || openData.HORA || dtObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dtDateTime = openData.DATA_HORA || dtObj.toLocaleString('pt-BR');
      await onAddRow('FLUXO_CAIXA', {
        id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        tipo: 'ABERTURA',
        dataHora: dtIso,
        dataHoraAbertura: dtIso,
        timestamp: dtObj.getTime(),
        DATA_HORA: dtDateTime,
        data: dtFormatted,
        DATA: dtFormatted,
        hora: dtTime,
        HORA: dtTime,
        unidade: openData.unidade,
        operador: openData.operador,
        valor: openData.fundoInicial,
        formaPagamento: 'DINHEIRO',
        motivo: 'Abertura de Caixa (Fundo de Troco)',
        detalhes: openData.observacoes || ''
      });
    }
  };

  const handleAddSangria = async (sangriaData) => {
    if (onAddRow) {
      const dtIso = sangriaData.dataHora || new Date().toISOString();
      const dtObj = new Date(dtIso);
      const dtFormatted = sangriaData.data || dtObj.toLocaleDateString('pt-BR');
      const dtTime = sangriaData.hora || sangriaData.HORA || dtObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dtDateTime = sangriaData.DATA_HORA || dtObj.toLocaleString('pt-BR');
      await onAddRow('FLUXO_CAIXA', {
        id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        tipo: 'SANGRIA',
        dataHora: dtIso,
        timestamp: dtObj.getTime(),
        DATA_HORA: dtDateTime,
        data: dtFormatted,
        DATA: dtFormatted,
        hora: dtTime,
        HORA: dtTime,
        unidade: sangriaData.unidade,
        operador: sangriaData.operador,
        valor: sangriaData.valor,
        formaPagamento: 'DINHEIRO',
        motivo: sangriaData.motivo,
        detalhes: sangriaData.detalhes || ''
      });

      // Se for despesa da loja, cria lançamento no CONTAS_PAGAR
      if (sangriaData.motivo === 'Pagamento de Despesa Local' || sangriaData.despesaCategoria) {
        await onAddRow('CONTAS_PAGAR', {
          'DESPESA': sangriaData.detalhes || sangriaData.motivo,
          'CATEGORIA': sangriaData.despesaCategoria || 'Despesa de Caixa',
          'VALOR': sangriaData.valor,
          'DATA': dtFormatted,
          'dataHora': dtIso,
          'timestamp': dtObj.getTime(),
          'DATA_HORA': dtDateTime,
          'hora': dtTime,
          'HORA': dtTime,
          'STATUS': 'Pago',
          'CIDADE': sangriaData.unidade,
          'OBSERVAÇÕES': `Sangria de Caixa realizada por ${sangriaData.operador}`
        });
      }
    }
  };

  const handleAddSuprimento = async (suprimentoData) => {
    if (onAddRow) {
      const dtIso = suprimentoData.dataHora || new Date().toISOString();
      const dtObj = new Date(dtIso);
      const dtFormatted = suprimentoData.data || dtObj.toLocaleDateString('pt-BR');
      const dtTime = suprimentoData.hora || suprimentoData.HORA || dtObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dtDateTime = suprimentoData.DATA_HORA || dtObj.toLocaleString('pt-BR');
      await onAddRow('FLUXO_CAIXA', {
        id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        tipo: 'SUPRIMENTO',
        dataHora: dtIso,
        timestamp: dtObj.getTime(),
        DATA_HORA: dtDateTime,
        data: dtFormatted,
        DATA: dtFormatted,
        hora: dtTime,
        HORA: dtTime,
        unidade: suprimentoData.unidade,
        operador: suprimentoData.operador,
        valor: suprimentoData.valor,
        formaPagamento: 'DINHEIRO',
        motivo: suprimentoData.motivo
      });
    }
  };

  const handleCloseCash = async (closeData) => {
    if (onAddRow) {
      const dtIso = closeData.dataHoraFechamento || closeData.dataHora || new Date().toISOString();
      const dtObj = new Date(dtIso);
      const dtFormatted = closeData.data || dtObj.toLocaleDateString('pt-BR');
      const dtTime = closeData.hora || closeData.HORA || dtObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dtDateTime = closeData.dataFechamento || closeData.DATA_HORA || dtObj.toLocaleString('pt-BR');
      const rowId = closeData.id || `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
      const rowSeqNo = closeData.numeroFechamento || rowId.replace(/\D/g, '').slice(-4);
      await onAddRow('FLUXO_CAIXA', {
        id: rowId,
        numeroFechamento: rowSeqNo,
        tipo: 'FECHAMENTO',
        dataHora: dtIso,
        dataHoraFechamento: dtIso,
        timestamp: dtObj.getTime(),
        DATA_HORA: dtDateTime,
        dataFechamento: dtDateTime,
        data: dtFormatted,
        DATA: dtFormatted,
        hora: dtTime,
        HORA: dtTime,
        unidade: closeData.unidade,
        operador: closeData.operador,
        valor: closeData.dinheiroContado,
        fundoInicial: closeData.fundoInicial,
        vendasDinheiro: closeData.vendasDinheiro,
        vendasPix: closeData.vendasPix,
        vendasDebito: closeData.vendasDebito,
        vendasCredito: closeData.vendasCredito,
        vendasBoleto: closeData.vendasBoleto,
        vendasBoletoTotal: closeData.vendasBoletoTotal,
        vendasBoletoQtd: closeData.vendasBoletoQtd,
        totalRecebidosCaixa: closeData.totalRecebidosCaixa,
        totalRecebimentosDinheiro: closeData.totalRecebimentosDinheiro,
        totalEntradasEspecie: closeData.totalEntradasEspecie,
        totalVendas: closeData.totalVendas,
        totalSangrias: closeData.totalSangrias,
        totalSuprimentos: closeData.totalSuprimentos,
        totalSaidas: closeData.totalSaidas,
        dinheiroEsperado: closeData.dinheiroEsperado,
        dinheiroContado: closeData.dinheiroContado,
        diferenca: closeData.diferenca,
        status: closeData.status,
        formaPagamento: 'TODAS',
        motivo: `Fechamento de Caixa - ${closeData.status}`,
        detalhes: closeData.observacoes || '',
        dataAbertura: closeData.dataAbertura || ''
      });
    }
  };

  // ─── FONTES DE DADOS DO ESTOQUE ERP (Visível para todas as lojas) ─────────
  const erpArmacoes = useMemo(() => {
    return data?.['CAD_ARMACOES'] || armacoesData || [];
  }, [data, armacoesData]);

  const erpLentes = useMemo(() => {
    return data?.['CAD_LENTES'] || lentesData || [];
  }, [data, lentesData]);

  const erpLentesFisicas = useMemo(() => {
    return erpLentes.filter(item => isLenteFisica(item));
  }, [erpLentes]);

  const erpGeral = useMemo(() => {
    return data?.['ESTOQUE'] || data?.['ESTOQUE ENTRADA SAÍDAS'] || [];
  }, [data]);

  const erpBrindes = useMemo(() => {
    return data?.['CAD_BRINDES'] || [];
  }, [data]);

  const erpAcessorios = useMemo(() => {
    return data?.['CAD_ACESSORIOS'] || [];
  }, [data]);

  // ─── FILTROS DE CLIENTES ─────────────────────────────────────────
  const filteredClients = useMemo(() => {
    if (!clientSearch) return [];
    const q = clientSearch.toLowerCase();
    return clientsData.filter(c => {
      return (
        (c['Nome Completo'] && c['Nome Completo'].toLowerCase().includes(q)) ||
        (c['NOME'] && c['NOME'].toLowerCase().includes(q)) ||
        (c['CPF / CNPJ'] && c['CPF / CNPJ'].includes(q)) ||
        (c['WhatsApp'] && c['WhatsApp'].includes(q))
      );
    });
  }, [clientSearch, clientsData]);

  // ─── ANÁLISE FINANCEIRA E ALERTA DE INADIMPLÊNCIA DO CLIENTE NO PDV ────
  const selectedClientFinancials = useMemo(() => {
    if (!selectedClient) return null;
    const clientInvoices = (receberData || []).filter(inv => isSameClient(selectedClient, inv));
    let totalAberto = 0;
    let totalVencido = 0;
    let hasOverdue = false;
    const todayStr = new Date().toISOString().split('T')[0];

    clientInvoices.forEach(inv => {
      const val = cleanVal(inv.VALOR || inv.valor || 0);
      const st = String(inv.STATUS || inv.status || 'Pendente').trim().toLowerCase();
      const isPaid = st === 'recebido' || st === 'pago';
      const dtVenc = String(inv.DATA_VENCIMENTO || inv['DATA VENCIMENTO'] || inv.VENCIMENTO || '');
      const isoVenc = normalizeInstallmentDateIso(dtVenc);

      if (!isPaid) {
        totalAberto += val;
        if (isoVenc && isoVenc < todayStr) {
          hasOverdue = true;
          totalVencido += val;
        }
      }
    });

    if (clientInvoices.length === 0) {
      const dev = cleanVal(selectedClient['Valor Devido'] || selectedClient['VALOR DEVIDO'] || 0);
      totalAberto = dev;
      if (dev > 0 && String(selectedClient['Status de Pagamento'] || '').toLowerCase() === 'inadimplente') {
        hasOverdue = true;
        totalVencido = totalAberto;
      }
    }

    const isInadimplente = hasOverdue && totalVencido > 0;

    // Auditoria de Inadimplência do Responsável Legal (se houver)
    let respFinancials = null;
    const respName = String(selectedClient['Responsável Nome'] || selectedClient['Responsável'] || '').trim();
    const respCpf = String(selectedClient['Responsável CPF'] || '').replace(/\D/g, '');

    if (respName || respCpf) {
      const clean = (str) => String(str || '').toLowerCase().trim();
      const cleanDigits = (str) => String(str || '').replace(/\D/g, '');

      const respInvoices = (receberData || []).filter(inv => {
        const invCpf = cleanDigits(inv.CPF || inv.cpf || inv['CPF / CNPJ']);
        if (respCpf && invCpf && invCpf === respCpf) return true;
        const invClient = clean(inv.CLIENTE || inv.cliente || inv['Nome Completo']);
        if (respName && invClient && invClient === clean(respName)) return true;
        return false;
      });

      let respAberto = 0;
      let respVencido = 0;
      let respHasOverdue = false;

      respInvoices.forEach(inv => {
        const val = cleanVal(inv.VALOR || inv.valor || 0);
        const st = String(inv.STATUS || inv.status || 'Pendente').trim().toLowerCase();
        const isPaid = st === 'recebido' || st === 'pago';
        const dtVenc = String(inv.DATA_VENCIMENTO || inv['DATA VENCIMENTO'] || inv.VENCIMENTO || '');
        const isoVenc = normalizeInstallmentDateIso(dtVenc);

        if (!isPaid) {
          respAberto += val;
          if (isoVenc && isoVenc < todayStr) {
            respHasOverdue = true;
            respVencido += val;
          }
        }
      });

      if (respInvoices.length === 0 && Array.isArray(clientsData) && clientsData.length > 0) {
        const respClient = clientsData.find(c => {
          const cCpf = cleanDigits(c['CPF'] || c['cpf']);
          if (respCpf && cCpf && cCpf === respCpf) return true;
          const cName = clean(c['Nome Completo'] || c['NOME']);
          if (respName && cName && cName === clean(respName)) return true;
          return false;
        });
        if (respClient) {
          const dev = cleanVal(respClient['Valor Devido'] || respClient['VALOR DEVIDO'] || 0);
          if (dev > 0 && String(respClient['Status de Pagamento'] || '').toLowerCase().includes('inadimplente')) {
            respAberto = dev;
            respVencido = dev;
            respHasOverdue = true;
          }
        }
      }

      const respIsInadimplente = respHasOverdue && respVencido > 0;

      if (respAberto > 0 || respIsInadimplente) {
        respFinancials = {
          respName: respName || 'Responsável Legal',
          respCpf: respCpf ? respCpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '',
          totalAberto: respAberto,
          totalVencido: respVencido,
          isInadimplente: respIsInadimplente,
          hasOverdue: respHasOverdue,
          countInvoices: respInvoices.length
        };
      }
    }

    return {
      totalAberto,
      totalVencido: totalVencido,
      isInadimplente,
      countInvoices: clientInvoices.length,
      respFinancials
    };
  }, [selectedClient, receberData, clientsData]);

  // ─── MAPA DE MAIS VENDIDOS (CROSS-REFERENCE COM VENDAS DO ERP) ────────
  const salesCountMap = useMemo(() => {
    const map = {};
    (salesData || []).forEach(sale => {
      const p = String(sale['PRODUTO'] || sale['ARMAÇÃO'] || sale['MODELO'] || '').toLowerCase();
      if (p) {
        map[p] = (map[p] || 0) + 1;
      }
    });
    return map;
  }, [salesData]);

  // ─── FILTROS DO CATÁLOGO DE PRODUTOS ──────────────────────────────
  const filteredProducts = useMemo(() => {
    let source = [];
    if (productCategory === 'armacoes') {
      source = erpArmacoes.map(i => ({ ...i, _type: 'armacoes' }));
    } else if (productCategory === 'lentes_fisicas') {
      source = erpLentesFisicas.map(i => ({ ...i, _type: 'lentes', _subType: 'lentes_fisicas' }));
    } else if (productCategory === 'lentes') {
      source = erpLentes.map(i => ({ ...i, _type: 'lentes' }));
    } else if (productCategory === 'brindes') {
      source = erpBrindes.map(i => ({ ...i, _type: 'brindes' }));
    } else if (productCategory === 'acessorios') {
      source = erpAcessorios.map(i => ({ ...i, _type: 'acessorios' }));
    } else if (productCategory === 'geral') {
      source = erpGeral.map(i => ({ ...i, _type: 'geral' }));
    } else if (productCategory === 'mais_vendidos') {
      const all = [
        ...erpArmacoes.map(i => ({ ...i, _type: 'armacoes' })),
        ...erpLentes.map(i => ({ ...i, _type: 'lentes' })),
        ...erpAcessorios.map(i => ({ ...i, _type: 'acessorios' }))
      ];
      source = all.sort((a, b) => {
        const textA = String(a['MODELO'] || a['MARCA'] || a['PRODUTO'] || '').toLowerCase();
        const textB = String(b['MODELO'] || b['MARCA'] || b['PRODUTO'] || '').toLowerCase();
        const countA = salesCountMap[textA] || 0;
        const countB = salesCountMap[textB] || 0;
        return countB - countA;
      });
    } else if (productCategory === 'todos') {
      source = [
        ...erpArmacoes.map(i => ({ ...i, _type: 'armacoes' })),
        ...erpLentes.map(i => ({ ...i, _type: 'lentes' })),
        ...erpAcessorios.map(i => ({ ...i, _type: 'acessorios' })),
        ...erpBrindes.map(i => ({ ...i, _type: 'brindes' })),
        ...erpGeral.map(i => ({ ...i, _type: 'geral' }))
      ];
    }

    const q = productSearch.toLowerCase().trim();
    const effectiveCityFilter = selectedCityStock !== 'TODAS' ? selectedCityStock : null;

    const filtered = source.filter(item => {
      if (effectiveCityFilter) {
        const itemUnit = String(item['UNIDADE'] || item['CIDADE'] || item['LOJA'] || item['Unidade'] || '').trim().toUpperCase();
        if (itemUnit && !itemUnit.includes(effectiveCityFilter.toUpperCase())) {
          return false;
        }
      }
      if (!q) return true;
      const text = Object.values(item).join(' ').toLowerCase();
      return text.includes(q);
    });

    // 🛡️ Deduplicação de itens idênticos no catálogo do PDV (mantém o registro com maior estoque)
    const normProdKey = (v) => String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const dedupMap = new Map();
    const deduped = [];
    for (const item of filtered) {
      const t = item._type || productCategory || 'item';
      const unit = normProdKey(item['UNIDADE'] || item['CIDADE'] || item['LOJA'] || item['Unidade'] || '');
      const preco = normProdKey(item['PRECO_VENDA'] || item['PRECO'] || item['VALOR'] || '');
      let key = '';
      if (t === 'armacoes') {
        key = ['arm', item['REFERENCIA_SKU'] || item['CODIGO'], item['MODELO'], item['MARCA'], item['COR'], item['TAMANHO'], unit, preco].map(normProdKey).join('|');
      } else if (t === 'lentes') {
        key = ['len', item['MODELO'] || item['LENTE'] || item['NOME'], item['MARCA'], item['MATERIAL'], item['TRATAMENTO'], item['INDICE_REFRACAO'], item['ESFERICO'] || item['ESFERICO_MIN'], item['CILINDRICO'] || item['CILINDRICO_MIN'], preco, unit].map(normProdKey).join('|');
      } else {
        key = [t, item['REFERENCIA_SKU'] || item['CODIGO'] || item['SKU'], item['NOME'] || item['MODELO'] || item['PRODUTO'], item['MARCA'], item['COR'], unit, preco].map(normProdKey).join('|');
      }
      if (!key || key.replace(/\|/g, '') === t) {
        deduped.push(item);
        continue;
      }
      const existingIdx = dedupMap.get(key);
      if (existingIdx === undefined) {
        dedupMap.set(key, deduped.length);
        deduped.push(item);
      } else {
        const curStock = parseInt(deduped[existingIdx]['ESTOQUE'] ?? deduped[existingIdx]['EM ESTOQUE'] ?? 0, 10) || 0;
        const newStock = parseInt(item['ESTOQUE'] ?? item['EM ESTOQUE'] ?? 0, 10) || 0;
        if (newStock > curStock) {
          deduped[existingIdx] = item;
        }
      }
    }
    return deduped;
  }, [productCategory, erpArmacoes, erpLentes, erpLentesFisicas, erpAcessorios, erpBrindes, erpGeral, salesCountMap, productSearch, selectedCityStock]);

  // ─── OPERAÇÕES DO CARRINHO ───────────────────────────────────────
  const addToCart = (product, type) => {
    const rawStock = product['ESTOQUE'] !== undefined ? product['ESTOQUE'] : (product['EM ESTOQUE'] !== undefined ? product['EM ESTOQUE'] : (product['estoque'] !== undefined ? product['estoque'] : product['QTD']));
    const stockAvailable = parseInt(rawStock !== undefined && rawStock !== '' ? rawStock : 999, 10);

    const isLente = type === 'lentes' || product._type === 'lentes' || productCategory === 'lentes' || productCategory === 'lentes_fisicas' || Boolean(product['LENTE']) || Boolean(product['ESFERICO_MIN']) || Boolean(product['INDICE_REFRACAO']);
    const isArmacao = type === 'armacoes' || product._type === 'armacoes' || productCategory === 'armacoes' || Boolean(product['COR']) || Boolean(product['TAMANHO']) || Boolean(product['REFERENCIA_SKU']) || (product['MARCA'] && !product['CATEGORIA']);
    const canSellWithoutStock = isLente || isArmacao;

    // 🛡️ Regra: Vendedores (internos e externos) não podem selecionar produtos com estoque zerado ou esgotado (<= 0)
    // ♾️ Exceção: Lentes (estoque infinito) e Armações (permitido lançar mesmo sem estoque, independente de admin ou vendedor)
    if (!canSellWithoutStock && isVendor && stockAvailable <= 0) {
      const prodName = `${product['MARCA'] || ''} ${product['MODELO'] || product['PRODUTO'] || product['NOME'] || 'Produto'}`.trim();
      alert(`⚠️ Item com Estoque Zerado!\n\nO produto "${prodName}" está esgotado (Estoque: 0 un).\n\nVendedores não têm permissão para adicionar produtos com estoque zerado no carrinho.`);
      return;
    }

    if (isExternalVendor && !isProductFromVendaExterna(product)) {
      const prodUnit = product['UNIDADE'] || product['CIDADE'] || product['LOJA'] || product['Unidade'] || 'Outra Loja';
      alert(`Inclusão não permitida para Vendedor Externo:\n\nEste produto pertence ao estoque da unidade "${prodUnit}".\n\nVendedores externos podem consultar produtos de todas as lojas, porém só têm permissão para adicionar produtos que pertençam ao estoque de "Venda Externa".\n\nCaso o cliente deseje este item, solicite a transferência do produto para Venda Externa no ERP.`);
      return;
    }

    // 🛡️ Se operador administrativo/sem loja fixa incluir produto do estoque de Venda Externa, garante Loja = Venda Externa (EXT)
    if (!userFixedCity && isProductFromVendaExterna(product) && selectedPOSCity !== 'Venda Externa') {
      setSelectedPOSCity('Venda Externa');
    }

    const effectiveType = type || product._type || (product['CATEGORIA'] && !product['MARCA'] ? 'brindes' : product['LENTE'] ? 'lentes' : (product['COR'] || product['MODELO'] ? 'armacoes' : 'geral'));
    const id = product.id || `${effectiveType}_${product['MARCA'] || ''}_${product['MODELO'] || ''}_${product['REFERENCIA_SKU'] || ''}_${product['NOME'] || ''}_${product['LENTE'] || ''}`;
    
    let name = 'Produto';
    let details = '';

    if (effectiveType === 'armacoes') {
      name = `${product['MARCA'] || ''} ${product['MODELO'] || product['PRODUTO'] || 'Armação'}`.trim();
      const extra = [];
      if (product['REFERENCIA_SKU'] || product['CODIGO'] || product['sku']) extra.push(`Ref: ${product['REFERENCIA_SKU'] || product['CODIGO'] || product['sku']}`);
      if (product['COR'] || product['Cor'] || product['cor']) extra.push(`Cor: ${product['COR'] || product['Cor'] || product['cor']}`);
      if (product['MATERIAL'] || product['Material']) extra.push(`Material: ${product['MATERIAL'] || product['Material']}`);
      if (product['TAMANHO'] || product['Tamanho']) extra.push(`Tam: ${product['TAMANHO'] || product['Tamanho']}`);
      if (product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || product['ESPECIFICACOES']) {
        const d = product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || product['ESPECIFICACOES'];
        if (!extra.some(x => String(x).toLowerCase().includes(String(d).toLowerCase()))) extra.push(d);
      }
      if (product['UNIDADE']) extra.push(`Loja: ${product['UNIDADE']}`);
      details = extra.join(' | ');
    } else if (effectiveType === 'lentes') {
      name = `${product['MARCA'] || ''} ${product['MODELO'] || product['LENTE'] || product['PRODUTO'] || 'Lente'}`.trim();
      const extra = [];
      if (product['MATERIAL'] || product['Material']) extra.push(`Material: ${product['MATERIAL'] || product['Material']}`);
      if (product['INDICE_REFRACAO'] || product['Indice']) extra.push(`Índice: ${product['INDICE_REFRACAO'] || product['Indice']}`);
      if (product['TRATAMENTO'] || product['Tratamento']) extra.push(`Tratamento: ${product['TRATAMENTO'] || product['Tratamento']}`);
      if (product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || product['ESPECIFICACOES']) {
        const d = product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || product['ESPECIFICACOES'];
        if (!extra.some(x => String(x).toLowerCase().includes(String(d).toLowerCase()))) extra.push(d);
      }
      extra.push(isLenteFisica(product) ? 'Lente Física' : 'Lente Digital');
      if (product['REFERENCIA_SKU'] || product['CODIGO']) extra.push(`Ref: ${product['REFERENCIA_SKU'] || product['CODIGO']}`);
      details = extra.join(' | ');
    } else if (effectiveType === 'acessorios') {
      name = `${product['MARCA'] ? product['MARCA'] + ' ' : ''}${product['NOME'] || product['MODELO'] || product['PRODUTO'] || 'Acessório'}`.trim();
      const extra = [];
      if (product['CATEGORIA']) extra.push(`Cat: ${product['CATEGORIA']}`);
      if (product['REFERENCIA_SKU'] || product['CODIGO']) extra.push(`Ref: ${product['REFERENCIA_SKU'] || product['CODIGO']}`);
      if (product['COR'] || product['Cor']) extra.push(`Cor: ${product['COR'] || product['Cor']}`);
      if (product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes']) {
        const d = product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'];
        if (!extra.some(x => String(x).toLowerCase().includes(String(d).toLowerCase()))) extra.push(d);
      }
      if (product['UNIDADE']) extra.push(`Loja: ${product['UNIDADE']}`);
      details = extra.join(' | ');
    } else if (effectiveType === 'brindes') {
      name = product['NOME'] || product['MODELO'] || product['PRODUTO'] || 'Brinde / Cortesia';
      const extra = [];
      if (product['CATEGORIA']) extra.push(`Cat: ${product['CATEGORIA']}`);
      if (product['COR'] || product['Cor']) extra.push(`Cor: ${product['COR'] || product['Cor']}`);
      if (product['REFERENCIA_SKU'] || product['CODIGO']) extra.push(`Ref: ${product['REFERENCIA_SKU'] || product['CODIGO']}`);
      if (product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes']) {
        const d = product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'];
        if (!extra.some(x => String(x).toLowerCase().includes(String(d).toLowerCase()))) extra.push(d);
      }
      if (product['UNIDADE']) extra.push(`Loja: ${product['UNIDADE']}`);
      details = extra.join(' | ');
    } else {
      name = product['PRODUTO'] || product['DESCRICAO'] || product['NOME'] || 'Produto do Estoque';
      const extra = [];
      if (product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || product['ESPECIFICACOES']) {
        extra.push(product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || product['ESPECIFICACOES']);
      }
      if (product['REFERENCIA_SKU'] || product['CODIGO'] || product['sku']) extra.push(`Ref: ${product['REFERENCIA_SKU'] || product['CODIGO'] || product['sku']}`);
      if (product['COR'] || product['Cor']) extra.push(`Cor: ${product['COR'] || product['Cor']}`);
      if (product['UNIDADE']) extra.push(`Loja: ${product['UNIDADE']}`);
      details = extra.join(' | ');
    }

    const price = cleanVal(product['PRECO_VENDA'] || product['VALOR'] || product['PRECO'] || product['VALOR UNITARIO'] || 0);

    setCart(prev => {
      const existing = prev.find(item => item.id === id);
      if (existing) {
        return prev.map(item => item.id === id ? { ...item, qtd: item.qtd + 1 } : item);
      }
      return [...prev, {
        id,
        rawProduct: product,
        type: effectiveType,
        nome: name,
        detalhes: details,
        descricao: product['DESCRICAO'] || product['descricao'] || product['DETALHES'] || product['detalhes'] || details,
        cor: product['COR'] || product['Cor'] || product['cor'] || '',
        material: product['MATERIAL'] || product['Material'] || product['material'] || '',
        tratamento: product['TRATAMENTO'] || product['Tratamento'] || product['tratamento'] || '',
        referenciaSku: product['REFERENCIA_SKU'] || product['referenciaSku'] || product['CODIGO'] || product['sku'] || '',
        marca: product['MARCA'] || product['Marca'] || '',
        modelo: product['MODELO'] || product['Modelo'] || '',
        imagem: product['IMAGEM'] || null,
        preco: price,
        qtd: 1,
        estoqueMax: stockAvailable
      }];
    });
  };

  const addCustomItemToCart = (e) => {
    e.preventDefault();
    if (!customItem.nome || !customItem.preco) return;
    const price = cleanVal(customItem.preco);
    const itemDetails = customItem.detalhes ? `${customItem.categoria || 'Serviço Avulso'} - ${customItem.detalhes}` : (customItem.categoria || 'Serviço Avulso');
    setCart(prev => [
      ...prev,
      {
        id: `custom_${Date.now()}`,
        type: 'avulso',
        nome: customItem.nome,
        detalhes: itemDetails,
        descricao: itemDetails,
        preco: price,
        qtd: Number(customItem.qtd) || 1,
        categoria: customItem.categoria
      }
    ]);
    setCustomItem({ nome: '', preco: '', qtd: 1, categoria: 'Outros', detalhes: '' });
  };

  const updateCartQty = (id, delta) => {
    setCart(prev => prev.map(item => {
      if (item.id === id) {
        const newQty = item.qtd + delta;
        return newQty > 0 ? { ...item, qtd: newQty } : null;
      }
      return item;
    }).filter(Boolean));
  };

  const removeFromCart = (id) => {
    setCart(prev => prev.filter(item => item.id !== id));
  };

  // ─── LEITOR DE CÓDIGO DE BARRAS USB AUTOMÁTICO ────────────────────
  const [barcodeToast, setBarcodeToast] = useState(null);
  const [labelModalData, setLabelModalData] = useState(null);

  const playScannerBeep = (isSuccess = true) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      if (isSuccess) {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      } else {
        osc.frequency.setValueAtTime(320, ctx.currentTime);
        osc.frequency.setValueAtTime(220, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.22);
      }
    } catch (e) {
      // Audio context might be restricted prior to interaction
    }
  };

  useEffect(() => {
    if (barcodeToast) {
      const timer = setTimeout(() => setBarcodeToast(null), 3500);
      return () => clearTimeout(timer);
    }
  }, [barcodeToast]);

  const handleBarcodeScanned = (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!code || code.length < 2) return;

    const q = code.toUpperCase();

    const findMatch = (item) => {
      const sku = String(item['REFERENCIA_SKU'] || item['referencia_sku'] || item['REFERENCIA'] || item['referencia'] || item['Referência'] || item['CODIGO'] || item['codigo'] || item['SKU'] || item['sku'] || item['EAN'] || item['CODIGO_BARRAS'] || item.id || '').trim().toUpperCase();
      const modelo = String(item['NOME'] || item['nome'] || item['MODELO'] || item['modelo'] || item['PRODUTO'] || item['produto'] || item['DESCRICAO'] || item['descricao'] || '').trim().toUpperCase();
      const marca = String(item['MARCA'] || item['marca'] || '').trim().toUpperCase();
      const full = `${marca} ${modelo}`.trim().toUpperCase();

      if (sku && (sku === q || sku.replace(/\D/g, '') === q.replace(/\D/g, ''))) return true;
      if (sku && (sku.includes(q) || q.includes(sku)) && (sku.length >= 4 || q.length >= 4)) return true;
      if (modelo && modelo === q) return true;
      if (full && full === q) return true;
      return false;
    };

    let matchedItem = erpArmacoes.find(findMatch);
    let matchedType = 'armacoes';

    if (!matchedItem) {
      matchedItem = erpLentes.find(findMatch);
      if (matchedItem) {
        matchedType = 'lentes';
      } else {
        matchedItem = erpAcessorios.find(findMatch);
        if (matchedItem) {
          matchedType = 'acessorios';
        } else {
          matchedItem = erpBrindes.find(findMatch);
          if (matchedItem) {
            matchedType = 'brindes';
          } else {
            matchedItem = erpGeral.find(findMatch);
            if (matchedItem) {
              matchedType = 'geral';
            }
          }
        }
      }
    }

    if (matchedItem) {
      const rawStock = matchedItem['ESTOQUE'] !== undefined ? matchedItem['ESTOQUE'] : (matchedItem['EM ESTOQUE'] !== undefined ? matchedItem['EM ESTOQUE'] : (matchedItem['estoque'] !== undefined ? matchedItem['estoque'] : matchedItem['QTD']));
      const stockAvailable = parseInt(rawStock !== undefined && rawStock !== '' ? rawStock : 999, 10);
      const name = `${matchedItem['MARCA'] || ''} ${matchedItem['MODELO'] || matchedItem['PRODUTO'] || matchedItem['NOME'] || 'Produto'}`.trim();
      const isLenteMatched = matchedItem.type === 'lentes' || matchedItem._type === 'lentes' || Boolean(matchedItem['LENTE']) || Boolean(matchedItem['INDICE_REFRACAO']);
      const isArmacaoMatched = matchedItem.type === 'armacoes' || matchedItem._type === 'armacoes' || Boolean(matchedItem['COR']) || Boolean(matchedItem['TAMANHO']) || Boolean(matchedItem['REFERENCIA_SKU']) || (matchedItem['MARCA'] && !matchedItem['CATEGORIA']);
      const canSellWithoutStock = isLenteMatched || isArmacaoMatched;

      if (!canSellWithoutStock && isVendor && stockAvailable <= 0) {
        playScannerBeep(false);
        setBarcodeToast({
          id: Date.now(),
          type: 'warning',
          title: 'Produto com Estoque Zerado',
          message: `O item "${name}" está esgotado (0 un). Vendedores não podem adicionar itens sem estoque.`,
          price: cleanVal(matchedItem['PRECO_VENDA'] || matchedItem['VALOR'] || 0)
        });
        return;
      }

      if (isExternalVendor && !isProductFromVendaExterna(matchedItem)) {
        playScannerBeep(false);
        const prodUnit = matchedItem['UNIDADE'] || matchedItem['CIDADE'] || matchedItem['LOJA'] || matchedItem['Unidade'] || 'Outra Filial';
        const name = `${matchedItem['MARCA'] || ''} ${matchedItem['MODELO'] || matchedItem['PRODUTO'] || matchedItem['NOME'] || 'Produto'}`.trim();
        setBarcodeToast({
          id: Date.now(),
          type: 'warning',
          title: 'Bloqueado para Vendedor Externo',
          message: `O item "${name}" pertence à unidade ${prodUnit}. Vendedores externos só podem adicionar itens de Venda Externa.`,
          price: cleanVal(matchedItem['PRECO_VENDA'] || matchedItem['VALOR'] || 0)
        });
        return;
      }

      addToCart(matchedItem, matchedType);
      playScannerBeep(true);
      setBarcodeToast({
        id: Date.now(),
        type: 'success',
        title: 'Produto adicionado via Leitor de Código de Barras!',
        message: `${name} (${matchedItem['REFERENCIA_SKU'] || matchedItem['CODIGO'] || matchedItem['SKU'] || code})`,
        price: cleanVal(matchedItem['PRECO_VENDA'] || matchedItem['VALOR'] || 0)
      });
    } else {
      playScannerBeep(false);
      setBarcodeToast({
        id: Date.now(),
        type: 'warning',
        title: 'Código Não Encontrado',
        message: `Código "${code}" lido, mas não localizado no estoque atual.`
      });
    }
  };

  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;
    let keyTimestamps = [];

    const handleKeyDown = (e) => {
      const now = performance.now();
      const activeEl = document.activeElement;
      const isInputFocused = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);

      // Se for Enter (fim da transmissão do leitor USB)
      if (e.key === 'Enter' || e.keyCode === 13) {
        if (buffer.length >= 2) {
          const totalDuration = now - (keyTimestamps[0] || now);
          const avgInterval = totalDuration / Math.max(1, buffer.length - 1);

          // Leitor USB dispara caracteres rapidamente (< 60ms)
          if (!isInputFocused || avgInterval < 60) {
            e.preventDefault();
            e.stopPropagation();
            const scanned = buffer;
            buffer = '';
            keyTimestamps = [];

            if (isInputFocused && activeEl) {
              try {
                activeEl.blur();
                setProductSearch('');
                setClientSearch('');
              } catch (_) {}
            }

            handleBarcodeScanned(scanned);
            return;
          }
        }
        buffer = '';
        keyTimestamps = [];
        return;
      }

      // Captura apenas caracteres imprimíveis únicos
      if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (now - lastKeyTime > 80) {
          buffer = '';
          keyTimestamps = [];
        }

        buffer += e.key;
        keyTimestamps.push(now);
        lastKeyTime = now;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [erpArmacoes, erpLentes, erpGeral]);

  // ─── CÁLCULOS FINANCEIROS E RESTANTE ─────────────────────────────
  const subtotal = useMemo(() => {
    return cart.reduce((acc, item) => acc + (item.preco * item.qtd), 0);
  }, [cart]);

  // 🏷️ Desconto Extra em Valor Fixo (R$), Percentual (%) ou Cortesia (100%)
  const discount = useMemo(() => {
    if (isCortesia) return subtotal;
    const raw = cleanVal(discountInput);
    if (!raw || raw <= 0) return 0;
    if (discountType === 'PORCENTAGEM') {
      const pct = Math.min(100, Math.max(0, raw));
      return Math.min(subtotal, Math.round((subtotal * (pct / 100)) * 100) / 100);
    }
    return Math.min(subtotal, raw);
  }, [isCortesia, discountInput, discountType, subtotal]);

  const voucherDiscount = useMemo(() => {
    if (isCortesia) return 0;
    if (!appliedVouchers || appliedVouchers.length === 0) return 0;
    let totalDesc = 0;
    for (const v of appliedVouchers) {
      const tipo = String(v.TIPO_DESCONTO || v.tipo_desconto || 'VALOR').toUpperCase();
      const val = cleanVal(v.VALOR_DESCONTO || v.valor_desconto);
      if (tipo === 'PORCENTAGEM') {
        totalDesc += Math.round((subtotal * (val / 100)) * 100) / 100;
      } else {
        totalDesc += val;
      }
    }
    return Math.min(subtotal, Math.round(totalDesc * 100) / 100);
  }, [isCortesia, appliedVouchers, subtotal]);

  const totalFinal = useMemo(() => {
    if (isCortesia) return 0;
    return Math.max(0, subtotal - (Number(discount) || 0) - voucherDiscount);
  }, [isCortesia, subtotal, discount, voucherDiscount]);

  const isVoucherFullCover = useMemo(() => {
    return !isCortesia && appliedVouchers.length > 0 && subtotal > 0 && totalFinal <= 0.005;
  }, [isCortesia, appliedVouchers, subtotal, totalFinal]);

  const availableVouchersQuickList = useMemo(() => {
    const activeCity = selectedPOSCity || userFixedCity || currentUser?.city || '';
    return getAvailableVouchersForStore(vouchersData, activeCity);
  }, [vouchersData, selectedPOSCity, userFixedCity, currentUser?.city]);

  const totalPaid = useMemo(() => {
    return payments.reduce((acc, p) => acc + p.valor, 0);
  }, [payments]);

  const remaining = useMemo(() => {
    if (isCortesia || isVoucherFullCover) return 0;
    return Math.max(0, totalFinal - totalPaid);
  }, [isCortesia, isVoucherFullCover, totalFinal, totalPaid]);

  const isFullyCovered = useMemo(() => {
    return isCortesia || isVoucherFullCover || (totalFinal > 0 && remaining <= 0.01);
  }, [isCortesia, isVoucherFullCover, totalFinal, remaining]);

  // ─── HANDLERS DE VOUCHER / CUPOM (MÚLTIPLOS VOUCHERS, FAIXAS E PRIORIDADE POR LOJA) ───
  const handleApplyVoucher = (codeParam) => {
    const rawCode = codeParam || voucherCodeInput;
    const code = String(rawCode || '').trim().toUpperCase();
    setVoucherError('');
    if (!code) {
      setVoucherError('Digite o código do voucher.');
      return;
    }

    const activeStoreCity = selectedPOSCity || userFixedCity || currentUser?.city || '';
    const found = findMatchingVoucher(code, vouchersData, activeStoreCity);

    if (!found) {
      setVoucherError(`Voucher "${code}" não encontrado.`);
      return;
    }

    const status = String(found.STATUS || found.status || 'Ativo').trim().toLowerCase();
    if (status !== 'ativo') {
      setVoucherError(`Voucher "${code}" está ${status}.`);
      return;
    }

    const baseCode = String(found.CODIGO || found.codigo || code).trim().toUpperCase();
    // 🎟️ Suporte a múltiplos usos do mesmo voucher na mesma venda:
    const alreadyAddedCount = appliedVouchers.filter(v => {
      const c = String(v.CODIGO || v.codigo || '').trim().toUpperCase();
      return c === baseCode;
    }).length;

    const totalQtd = parseInt(found.QUANTIDADE_TOTAL || found.quantidade_total || 0, 10);
    const usedQtd = parseInt(found.QUANTIDADE_USADA || found.quantidade_usada || 0, 10);
    const effectiveUsed = usedQtd + alreadyAddedCount;

    if (totalQtd > 0 && effectiveUsed >= totalQtd) {
      if (alreadyAddedCount > 0) {
        setVoucherError(`Limite do voucher "${code}" atingido nesta venda (${effectiveUsed}/${totalQtd} usados).`);
      } else {
        setVoucherError(`Voucher "${code}" esgotado (${usedQtd}/${totalQtd} usados).`);
      }
      return;
    }

    const validity = found.VALIDADE || found.validade;
    if (validity && isVoucherExpired(found)) {
      setVoucherError(`Voucher expirou em ${formatVoucherValidityBr(validity)}.`);
      return;
    }

    // 🎟️ Todos os vouchers e cupons ativos da rede Yasmin Ótica são válidos e aceitos em qualquer loja/unidade (Cajati, Registro, Jacupiranga, Venda Externa),
    // garantindo que cupons de ações externas, campanhas ou de outras filiais sejam sempre aceitos no balcão sem travar o cliente.
    const store = String(found.UNIDADE || found.unidade || found.LOJA || found.loja || found.CIDADE || found.cidade || 'Todas').trim();

    // 🎟️ Geração do Contador Sequencial do Cupom na OS (ex: CUPOM10%-01, CUPOM10%-02) e Indicador para o Lojista (ex: 01 de 100)
    const nextNum = effectiveUsed + 1;
    const padSize = 2;
    const seqCode = `${baseCode}-${String(nextNum).padStart(padSize, '0')}`;
    const progressLabel = totalQtd > 0 
      ? `${String(nextNum).padStart(2, '0')} de ${totalQtd}`
      : `${String(nextNum).padStart(2, '0')} usado(s)`;

    const voucherWithSeq = {
      ...found,
      instanceId: `${found.id || baseCode}_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      sequentialCode: seqCode,
      sequenceNumber: nextNum,
      progressLabel: progressLabel,
      totalQtd: totalQtd,
      usedQtd: usedQtd
    };

    setAppliedVouchers(prev => [...prev, voucherWithSeq]);
    setVoucherError('');
    setVoucherCodeInput('');
  };

  const handleRemoveVoucher = (indexToRemove) => {
    if (typeof indexToRemove === 'number') {
      setAppliedVouchers(prev => {
        const filtered = prev.filter((_, idx) => idx !== indexToRemove);
        const codeCounters = {};
        return filtered.map(v => {
          const baseCode = String(v.CODIGO || v.codigo || '').trim().toUpperCase();
          const baseUsed = parseInt(v.usedQtd !== undefined ? v.usedQtd : (v.QUANTIDADE_USADA || 0), 10);
          const totalQtd = parseInt(v.totalQtd !== undefined ? v.totalQtd : (v.QUANTIDADE_TOTAL || 0), 10);
          const inCartIndex = (codeCounters[baseCode] || 0) + 1;
          codeCounters[baseCode] = inCartIndex;
          const nextNum = baseUsed + inCartIndex;
          const padSize = 2;
          const seqCode = `${baseCode}-${String(nextNum).padStart(padSize, '0')}`;
          const progressLabel = totalQtd > 0 
            ? `${String(nextNum).padStart(2, '0')} de ${totalQtd}`
            : `${String(nextNum).padStart(2, '0')} usado(s)`;
          return {
            ...v,
            sequentialCode: seqCode,
            sequenceNumber: nextNum,
            progressLabel
          };
        });
      });
    } else {
      setAppliedVouchers([]);
    }
    setVoucherError('');
  };

  // ─── HELPER: CONSTRUIR OBJETO DE PAGAMENTO ───────────────────────
  const formatSafeDate = (dStr) => {
    if (!dStr) return new Date().toLocaleDateString('pt-BR');
    if (dStr.includes('/')) return dStr;
    const parts = dStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dStr;
  };

  const buildPaymentObject = (method, val, cashReceivedVal, installmentsCount, dueDate, customDates = {}, stageOverride = null) => {
    let texto = '';
    let parcelasDetalhe = [];
    let trocoLocal = 0;
    const n = parseInt(installmentsCount, 10) || 1;
    const valorNumerico = Math.max(0, cleanVal(val));
    const isBoletoMethod = method === 'carne' || method === 'boleto';
    const isCombinarMethod = method === 'combinar';
    const effectiveStage = (isBoletoMethod || isCombinarMethod) ? 'restante' : (stageOverride || currentStage || 'entrada');
    const stagePrefix = (!isBoletoMethod && !isCombinarMethod && effectiveStage === 'restante') ? '[Restante] ' : '';

    if (method === 'dinheiro') {
      const recebido = cleanVal(cashReceivedVal) || valorNumerico;
      trocoLocal = Math.max(0, recebido - valorNumerico);
      texto = `${stagePrefix}💵 Dinheiro: ${fmtMoeda(valorNumerico)}${trocoLocal > 0 ? ` (Recebido: ${fmtMoeda(recebido)} | Troco: ${fmtMoeda(trocoLocal)})` : ''}`;
    } else if (method === 'pix') {
      texto = `${stagePrefix}⚡ PIX: ${fmtMoeda(valorNumerico)}`;
    } else if (method === 'debito') {
      texto = `${stagePrefix}💳 Cartão Débito: ${fmtMoeda(valorNumerico)}`;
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
        texto = `${stagePrefix}💳 Cartão Crédito (${n}x de ${fmtMoeda(vParc)}): ${fmtMoeda(valorNumerico)}`;
      } else {
        texto = `${stagePrefix}💳 Cartão Crédito (1x à vista): ${fmtMoeda(valorNumerico)}`;
      }
    } else if (method === 'carne' || method === 'boleto') {
      const vParc = n > 0 ? valorNumerico / n : valorNumerico;
      const isResp = boletoTitularType === 'responsavel' && Boolean(customRespName || selectedClient?.['Responsável Nome'] || selectedClient?.['Responsável'] || selectedClient?.['responsavelNome']);
      const pagadorNome = isResp 
        ? (customRespName || selectedClient?.['Responsável Nome'] || selectedClient?.['Responsável'] || selectedClient?.['responsavelNome'] || 'Responsável') 
        : (selectedClient?.['Nome Completo'] || selectedClient?.['NOME'] || 'Cliente');
      const pagadorCpf = isResp 
        ? (customRespCpf || selectedClient?.['Responsável CPF'] || selectedClient?.['RESPONSAVEL_CPF'] || selectedClient?.['responsavelCpf'] || '') 
        : (selectedClient?.['CPF / CNPJ'] || selectedClient?.['CPF'] || '');

      const safeBaseDue = ensureFutureInstallmentDueDate(dueDate, posSaleDate).dateIso || dueDate;
      for (let i = 1; i <= n; i++) {
        const rawCandidate = customDates[i] || getInstallmentDate(safeBaseDue, i - 1);
        const rawDue = ensureFutureInstallmentDueDate(rawCandidate, posSaleDate).dateIso || rawCandidate;
        const formattedDue = formatSafeDate(rawDue);
        parcelasDetalhe.push({
          numero: i,
          totalParcelas: n,
          vencimento: formattedDue,
          valor: vParc.toFixed(2).replace('.', ','),
          titularTipo: isResp ? 'responsavel' : 'cliente',
          titularNome: pagadorNome,
          titularCpf: pagadorCpf,
          pagador: pagadorNome,
          pagadorTipo: isResp ? 'Responsável' : 'Cliente'
        });
      }
      const vencsTexto = parcelasDetalhe.map(p => `${p.numero}ª ${p.vencimento}`).join(', ');
      texto = `📄 Boleto (${n}x de ${fmtMoeda(vParc)} | Venc: ${vencsTexto}): ${fmtMoeda(valorNumerico)}`;
    } else if (method === 'combinar') {
      texto = `🤝 A Combinar na Retirada (Restante): ${fmtMoeda(valorNumerico)}`;
    }

    const isBoletoPay = method === 'carne' || method === 'boleto';
    const isRespFinal = isBoletoPay && boletoTitularType === 'responsavel' && Boolean(customRespName || selectedClient?.['Responsável Nome'] || selectedClient?.['Responsável'] || selectedClient?.['responsavelNome']);
    const pagadorNomeFinal = isRespFinal 
      ? (customRespName || selectedClient?.['Responsável Nome'] || selectedClient?.['Responsável'] || selectedClient?.['responsavelNome'] || 'Responsável') 
      : (selectedClient?.['Nome Completo'] || selectedClient?.['NOME'] || 'Cliente');
    const pagadorCpfFinal = isRespFinal 
      ? (customRespCpf || selectedClient?.['Responsável CPF'] || selectedClient?.['RESPONSAVEL_CPF'] || selectedClient?.['responsavelCpf'] || '') 
      : (selectedClient?.['CPF / CNPJ'] || selectedClient?.['CPF'] || '');

    return {
      id: `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      metodo: method,
      stage: effectiveStage,
      valor: valorNumerico,
      texto,
      parcelas: parcelasDetalhe,
      troco: trocoLocal,
      valorRecebido: cleanVal(cashReceivedVal),
      boletoTitularTipo: isBoletoPay ? (isRespFinal ? 'responsavel' : 'cliente') : undefined,
      boletoPagadorNome: isBoletoPay ? pagadorNomeFinal : undefined,
      boletoPagadorCpf: isBoletoPay ? pagadorCpfFinal : undefined
    };
  };

  // ─── ADICIONAR FORMA DE PAGAMENTO À LISTA FRACIONADA ──────────────
  const handleAddPayment = () => {
    if (payments.length > 0 && isFullyCovered) {
      alert(`O valor total da compra (${fmtMoeda(totalFinal)}) já está 100% coberto. Se deseja alterar as formas de pagamento, remova o pagamento lançado clicando na lixeira 🗑️ abaixo.`);
      return;
    }

    if (currentMethod === 'carne' && selectedClientFinancials?.isInadimplente && (selectedClientFinancials?.totalVencido || 0) > 0) {
      const clientName = selectedClient?.['Nome Completo'] || selectedClient?.['NOME'] || 'o cliente';
      const vencido = fmtMoeda(selectedClientFinancials.totalVencido);
      const allow = window.confirm(
        `⚠️ ALERTA DE RISCO DE CRÉDITO:\n\n${clientName} possui parcelas vencidas em aberto no valor de ${vencido}.\n\nDeseja realmente autorizar a emissão de NOVO BOLETO para este cliente?`
      );
      if (!allow) return;
    }

    if (currentMethod === 'carne' && selectedClientFinancials?.respFinancials?.isInadimplente && (selectedClientFinancials?.respFinancials?.totalVencido || 0) > 0) {
      const respName = selectedClientFinancials.respFinancials.respName;
      const vencido = fmtMoeda(selectedClientFinancials.respFinancials.totalVencido);
      const allow = window.confirm(
        `⚠️ ALERTA DE RISCO DE CRÉDITO DO RESPONSÁVEL LEGAL:\n\nO Responsável Legal deste cliente (${respName}) possui parcelas vencidas em aberto no valor de ${vencido}.\n\nDeseja realmente autorizar a emissão de NOVO BOLETO para este cliente?`
      );
      if (!allow) return;
    }

    const rawVal = cleanVal(paymentInputVal) || (currentMethod === 'dinheiro' ? cleanVal(cashTendered) : 0) || remaining;
    const val = remaining > 0 ? Math.min(rawVal, remaining) : (rawVal || totalFinal);

    if (val <= 0) {
      alert('Informe o valor a ser pago nesta forma de pagamento.');
      return;
    }

    const newPay = buildPaymentObject(currentMethod, val, cashTendered, payInstallments, payFirstDueDate, customDueDates, currentStage);
    setPayments(prev => [...prev, newPay]);
    setPaymentInputVal('');
    setCashTendered('');
    setPayInstallments(1);
    setCustomDueDates({});
  };

  const togglePaymentStage = (id) => {
    setPayments(prev => prev.map(p => {
      if (p.id !== id) return p;
      const mLower = String(p.metodo || '').toLowerCase();
      if (mLower === 'carne' || mLower === 'boleto' || mLower === 'combinar') return p;
      const nextStage = p.stage === 'restante' ? 'entrada' : 'restante';
      const cleanTexto = String(p.texto || '').replace(/^\[Restante\]\s*/i, '');
      return {
        ...p,
        stage: nextStage,
        texto: nextStage === 'restante' ? `[Restante] ${cleanTexto}` : cleanTexto
      };
    }));
  };

  const removePayment = (id) => {
    setPayments(prev => prev.filter(p => p.id !== id));
  };

  // ─── FINALIZAÇÃO DA VENDA NO CAIXA ──────────────────────────────
  const handleFinalizeSale = async () => {
    if (isFinalizingSale) return;
    if (!selectedClient) {
      alert('Por favor, selecione um cliente cadastrado no topo antes de finalizar a venda.');
      document.getElementById('pos-client-search-input')?.focus();
      return;
    }
    if (cart.length === 0) {
      alert('Adicione pelo menos um produto do estoque ao carrinho.');
      return;
    }

    let effectivePayments = [...payments];

    // 🎁 Modo Cortesia (100% de desconto) OU 🎟️ Coberto 100% por Voucher (ex: Black Solar / Black em Dobro): tudo zerado, sem exigir entrada/parcelas
    const effectiveIsCortesia = Boolean(isCortesia || (totalFinal <= 0.005 && (discount >= subtotal && subtotal > 0)));
    const effectiveIsVoucher100 = Boolean(!effectiveIsCortesia && appliedVouchers.length > 0 && subtotal > 0 && totalFinal <= 0.005);
    if (effectiveIsCortesia) {
      effectivePayments = [{
        id: `pay_cortesia_${Date.now()}`,
        metodo: 'cortesia',
        stage: 'entrada',
        valor: 0,
        troco: 0,
        texto: '🎁 Cortesia (100% Desconto): R$ 0,00',
        parcelas: []
      }];
    } else if (effectiveIsVoucher100) {
      const voucherCodesLabel = appliedVouchers.map(v => v.sequentialCode || v.CODIGO || v.codigo).join(', ');
      effectivePayments = [{
        id: `pay_voucher100_${Date.now()}`,
        metodo: 'voucher',
        stage: 'entrada',
        valor: 0,
        troco: 0,
        texto: `🎟️ Voucher 100% (${voucherCodesLabel}): R$ 0,00`,
        parcelas: []
      }];
    } else {
      // Se houver pagamentos fracionados lançados, mas ainda falta cobrir ou excedeu o total
      if (effectivePayments.length > 0 && remaining > 0.01) {
        alert(`Ainda resta um saldo de ${fmtMoeda(remaining)} para cobrir o total de ${fmtMoeda(totalFinal)}. Adicione a forma de pagamento do restante antes de finalizar.`);
        return;
      }
      if (effectivePayments.length > 0 && totalPaid > totalFinal + 0.01) {
        alert(`O valor total dos pagamentos adicionados (${fmtMoeda(totalPaid)}) excede o total da compra (${fmtMoeda(totalFinal)}) em ${fmtMoeda(totalPaid - totalFinal)}. Remova ou ajuste os pagamentos antes de finalizar.`);
        return;
      }

      // Se nenhum pagamento foi adicionado à lista fracionada:
      if (effectivePayments.length === 0) {
        const valDigitado = cleanVal(paymentInputVal);
        // Se o usuário digitou um valor menor que o total sem clicar em adicionar fracionado:
        if (valDigitado > 0 && valDigitado < totalFinal - 0.01) {
          alert(`O valor digitado (${fmtMoeda(valDigitado)}) é menor que o total da compra (${fmtMoeda(totalFinal)}). Clique em "+ Dividir / Adicionar Este Pagamento Fracionado" para lançar os ${fmtMoeda(valDigitado)} e em seguida adicione a forma de pagamento do restante (${fmtMoeda(totalFinal - valDigitado)}).`);
          return;
        }

        const autoPay = buildPaymentObject(currentMethod, totalFinal, cashTendered, payInstallments, payFirstDueDate, customDueDates, currentStage);
        effectivePayments = [autoPay];
      }
    }

    // Alerta de risco financeiro caso haja boleto para cliente inadimplente com débito já vencido
    const hasCarne = effectivePayments.some(p => p.metodo === 'carne' || p.metodo === 'boleto');
    if (hasCarne && selectedClientFinancials?.isInadimplente && (selectedClientFinancials?.totalVencido || 0) > 0) {
      const clientName = selectedClient['Nome Completo'] || selectedClient['NOME'] || 'o cliente';
      const vencido = fmtMoeda(selectedClientFinancials.totalVencido);
      const allow = window.confirm(
        `⚠️ ALERTA DE RISCO DE CRÉDITO:\n\n${clientName} possui parcelas vencidas no valor de ${vencido}.\n\nDeseja realmente autorizar e FINALIZAR a venda com emissão de novo boleto?`
      );
      if (!allow) return;
    }

    if (hasCarne && selectedClientFinancials?.respFinancials?.isInadimplente && (selectedClientFinancials?.respFinancials?.totalVencido || 0) > 0) {
      const respName = selectedClientFinancials.respFinancials.respName;
      const vencido = fmtMoeda(selectedClientFinancials.respFinancials.totalVencido);
      const allow = window.confirm(
        `⚠️ ALERTA DE RISCO DE CRÉDITO DO RESPONSÁVEL LEGAL:\n\nO Responsável Legal deste cliente (${respName}) possui parcelas vencidas em aberto no valor de ${vencido}.\n\nDeseja realmente autorizar e FINALIZAR a venda com emissão de novo boleto?`
      );
      if (!allow) return;
    }

    setIsFinalizingSale(true);

    const clientId = selectedClient.id || selectedClient._id || selectedClient.CLIENTE_ID || `client_${Date.now()}`;
    const clientCpf = String(selectedClient['CPF / CNPJ'] || selectedClient['CPF'] || '').trim();
    const clientName = selectedClient['Nome Completo'] || selectedClient['NOME'] || 'Cliente';
    const hasVendaExternaItem = cart.some(i => isProductFromVendaExterna(i?.rawProduct || i));
    const city = normalizeStoreCity(
      (isExternalVendor || hasVendaExternaItem || selectedPOSCity === 'Venda Externa')
        ? 'Venda Externa'
        : (selectedPOSCity || userFixedCity || currentUser?.city),
      'Cajati'
    );

    // 🛡️ Cálculo preciso da data e horário da venda informados pelo operador (respeita data e horário retroativos ou customizados, inclusive 00:xx)
    const getSaleDateInfo = () => {
      const now = new Date();
      const defaultTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const effectiveTime = posSaleTime || defaultTime;
      const [hStr, mStr] = effectiveTime.split(':');
      const parsedH = parseInt(hStr, 10);
      const parsedM = parseInt(mStr, 10);
      const hours = Number.isFinite(parsedH) ? parsedH : now.getHours();
      const minutes = Number.isFinite(parsedM) ? parsedM : now.getMinutes();

      let targetYear = now.getFullYear();
      let targetMonth = now.getMonth();
      let targetDay = now.getDate();

      if (posSaleDate) {
        const parts = posSaleDate.split('-');
        if (parts.length === 3) {
          targetYear = parseInt(parts[0], 10);
          targetMonth = parseInt(parts[1], 10) - 1;
          targetDay = parseInt(parts[2], 10);
        }
      }

      const customDate = new Date(targetYear, targetMonth, targetDay, hours, minutes, 0);
      const timeFormatted = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

      return {
        dateObj: customDate,
        formatted: customDate.toLocaleDateString('pt-BR'),
        iso: customDate.toISOString(),
        timestamp: customDate.getTime(),
        timeStr: timeFormatted
      };
    };

    const saleDateInfo = getSaleDateInfo();
    const effectiveSaleDateFormatted = saleDateInfo.formatted;
    const effectiveSaleDateIso = saleDateInfo.iso;
    const effectiveSaleTimestamp = saleDateInfo.timestamp;
    const effectiveSaleTimeStr = saleDateInfo.timeStr;
    const effectiveSaleDateTimeFmt = saleDateInfo.dateObj.toLocaleString('pt-BR');
    const nowIso = effectiveSaleDateIso;
    const todayStr = effectiveSaleDateFormatted;

    // Montar texto de pagamento consolidado
    const formaPagamentoTexto = effectiveIsCortesia
      ? '🎁 Cortesia (100% Desconto)'
      : effectivePayments.map(p => p.texto).join(' + ');
    const trocoTotal = effectiveIsCortesia ? 0 : effectivePayments.reduce((acc, p) => acc + (p.troco || 0), 0);
    const descricaoItens = cart.map(i => `${i.qtd}x ${i.nome}`).join(' + ');

    const effectiveTotalFinal = effectiveIsCortesia ? 0 : totalFinal;
    const valorTotalFmt = effectiveTotalFinal.toFixed(2).replace('.', ',');
    const totalPagoImediato = (effectiveIsCortesia || effectiveIsVoucher100)
      ? 0
      : effectivePayments.reduce((acc, p) => {
          const metodoLower = String(p.metodo || '').toLowerCase();
          if (metodoLower === 'boleto' || metodoLower === 'carne' || metodoLower === 'combinar' || metodoLower === 'cortesia' || metodoLower === 'voucher' || p.stage === 'restante') {
            return acc;
          }
          return acc + (cleanVal(p.valor) || 0);
        }, 0);
    const valorEntradaFmt = totalPagoImediato.toFixed(2).replace('.', ',');
    const restanteFmt = Math.max(0, effectiveTotalFinal - totalPagoImediato).toFixed(2).replace('.', ',');
    const todasParcelas = effectiveIsCortesia
      ? []
      : effectivePayments
          .filter(p => p.metodo === 'carne' || p.metodo === 'boleto')
          .flatMap(p => p.parcelas || []);

    const effectiveDiscountPct = effectiveIsCortesia
      ? 100
      : (discountType === 'PORCENTAGEM'
          ? cleanVal(discountInput)
          : (subtotal > 0 && discount > 0 ? Math.round((discount / subtotal) * 10000) / 100 : 0));

    const formatPOSMethodName = (m, parcelas) => {
      const ml = String(m || '').toLowerCase();
      if (ml === 'cortesia') return 'Cortesia (100% Desconto)';
      if (ml === 'voucher') return 'Voucher 100%';
      if (ml === 'dinheiro') return 'Dinheiro';
      if (ml === 'pix') return 'PIX';
      if (ml === 'debito') return 'Cartão de Débito';
      if (ml === 'credito') return parcelas && parcelas.length > 1 ? `Cartão de Crédito (${parcelas.length}x)` : 'Cartão de Crédito';
      if (ml === 'carne' || ml === 'boleto') return parcelas && parcelas.length > 0 ? `Boleto (${parcelas.length}x)` : 'Boleto';
      if (ml === 'combinar') return 'A Combinar na Retirada';
      return m;
    };
    const entradaMethodsList = (effectiveIsCortesia || effectiveIsVoucher100)
      ? []
      : [...new Set(
          effectivePayments
            .filter(p => p.metodo !== 'carne' && p.metodo !== 'boleto' && p.metodo !== 'combinar' && p.metodo !== 'cortesia' && p.metodo !== 'voucher' && p.stage !== 'restante')
            .map(p => formatPOSMethodName(p.metodo, p.parcelas))
        )];
    const restanteMethodsList = (effectiveIsCortesia || effectiveIsVoucher100)
      ? []
      : [...new Set(
          effectivePayments
            .filter(p => p.metodo === 'carne' || p.metodo === 'boleto' || p.metodo === 'combinar' || p.stage === 'restante')
            .map(p => formatPOSMethodName(p.metodo, p.parcelas))
        )];
    const derivedFormaEntrada = (effectiveIsCortesia || effectiveIsVoucher100) ? '' : entradaMethodsList.join(' + ');
    const derivedFormaRestante = (effectiveIsCortesia || effectiveIsVoucher100) ? '' : restanteMethodsList.join(' + ');

    const saleId = `venda_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

    // Identificar pagador titular do boleto (Cliente Titular vs Responsável Legal) sem nunca gravar o próprio cliente como responsável
    const resolvedPosResp = resolveDistinctResponsible(
      { customRespName, customRespCpf },
      selectedClient || {}
    );
    const effectiveRespName = resolvedPosResp.respName;
    const effectiveRespCpf = resolvedPosResp.respCpf;

    const hasBoletoInPayments = effectivePayments.some(p => p.metodo === 'carne' || p.metodo === 'boleto');
    const isRespTitular = hasBoletoInPayments && boletoTitularType === 'responsavel' && Boolean(effectiveRespName);
    const titularPagadorName = isRespTitular ? effectiveRespName : clientName;
    const titularPagadorCpf = isRespTitular ? (effectiveRespCpf || clientCpf) : clientCpf;

    // Identificar itens de armação e lente vendidos para pré-carregar na OS (sem jamais confundir acessório/brinde/lente com armação)
    const nonOpticalTypesSet = new Set(['acessorios', 'brindes', 'avulso', 'geral', 'servicos']);
    const isNonOpticalCartItem = (i) => {
      if (!i) return true;
      const t = String(i.type || i.tipo || i.rawProduct?._type || '').trim().toLowerCase();
      if (nonOpticalTypesSet.has(t)) return true;
      const nm = String(i.nome || '').toLowerCase();
      if (/spray|limpa\s*lente|estojo|flanela|cord[aã]o|len[cç]o|brinde|saquinho|caixa|microfibra/i.test(nm)) return true;
      return false;
    };
    const isLensCartItem = (i) => Boolean(
      i && !isNonOpticalCartItem(i) && (
        i.type === 'lentes' ||
        i.rawProduct?._type === 'lentes' ||
        i.rawProduct?.sheetName === 'CAD_LENTES' ||
        (/lente/i.test(i.nome || '') && !/arma[cç][aã]o/i.test(i.nome || ''))
      )
    );
    const isFrameCartItem = (i) => Boolean(
      i && !isNonOpticalCartItem(i) && !isLensCartItem(i) && (
        i.type === 'armacoes' ||
        i.rawProduct?._type === 'armacoes' ||
        i.rawProduct?.sheetName === 'CAD_ARMACOES' ||
        /arma[cç][aã]o/i.test(i.nome || '')
      )
    );
    const armacaoItem = cart.find(isFrameCartItem);
    const lenteItem = cart.find(isLensCartItem);
    const todosItensNomes = cart.map(i => `${i.qtd > 1 ? `${i.qtd}x ` : ''}${i.nome}`).join(' + ');
    const todosItensDetalhes = cart.map(i => i.detalhes).filter(Boolean).join(' | ');

    const armacaoDetalhes = armacaoItem?.detalhes || armacaoItem?.descricao || '';
    const armacaoCor = armacaoItem?.cor || armacaoItem?.rawProduct?.['COR'] || armacaoItem?.rawProduct?.['Cor'] || '';
    const armacaoRef = armacaoItem?.referenciaSku || armacaoItem?.rawProduct?.['REFERENCIA_SKU'] || armacaoItem?.rawProduct?.['CODIGO'] || '';
    const lenteDetalhes = lenteItem?.detalhes || lenteItem?.descricao || '';
    const lenteTratamento = lenteItem?.tratamento || lenteItem?.rawProduct?.['TRATAMENTO'] || lenteItem?.rawProduct?.['Tratamento'] || '';
    const lenteMaterial = lenteItem?.material || lenteItem?.rawProduct?.['MATERIAL'] || lenteItem?.rawProduct?.['Material'] || '';

    // 🛡️ Geração automática e soberana do próximo número sequencial de OS de acordo com a cidade (CAJ, REG, JAC, EXT)
    // Apenas vendas com itens ópticos (armação ou lente) reservam número de OS automaticamente,
    // evitando queimar/pular números da sequência em vendas avulsas de acessórios/brindes.
    const hasOpticalCartItem = Boolean(armacaoItem || lenteItem);
    const preGeneratedOS = hasOpticalCartItem ? calculateNextBaseOS(city, salesData) : '';

    const newSale = {
      id: saleId,
      dataHora: nowIso,
      timestamp: effectiveSaleTimestamp,
      DATA_HORA: effectiveSaleDateTimeFmt,
      HORA: effectiveSaleTimeStr,
      hora: effectiveSaleTimeStr,
      'OS DA VENDA': preGeneratedOS || '',
      'OS': preGeneratedOS || '',
      'VENDA_OS': preGeneratedOS || '',
      'OS da COMPRA': preGeneratedOS || '',
      'OS da VENDA': preGeneratedOS || '',
      'Nº DA OS': preGeneratedOS || '',
      'Num OS': preGeneratedOS || '',
      'numeroOS': preGeneratedOS || '',
      'osNumber': preGeneratedOS || '',
      'osNumero': preGeneratedOS || '',
      'CLIENTE_ID': clientId,
      'CLIENTE_CPF': clientCpf,
      'CPF': clientCpf,
      'CLIENTE': clientName,
      'NOME': clientName,
      'NOME CLIENTE': clientName,
      'CIDADE': city,
      'LOJA': city,
      'UNIDADE': city,
      'unidade': city,
      'selectedCity': city,
      'DATA': todayStr,
      'DATA  DA VENDA': todayStr,
      'DATA DA VENDA': todayStr,
      'DATA_VENDA': todayStr,
      'Data da Venda': todayStr,
      'data_venda': todayStr,
      'PRODUTO': descricaoItens,
      'itens': [...cart],
      'ITENS_JSON': JSON.stringify(cart),
      'DETALHES': todosItensDetalhes,
      'detalhes': todosItensDetalhes,
      'COR': armacaoCor,
      'TRATAMENTO': lenteTratamento,
      'MATERIAL': lenteMaterial,
      'REFERENCIA_SKU': armacaoRef,
      'trocoTotal': trocoTotal,
      'TROCO': trocoTotal,
      ...(hasBoletoInPayments ? {
        'BOLETO_TITULAR_TIPO': boletoTitularType,
        'boletoTitularTipo': boletoTitularType,
        'BOLETO_PAGADOR_NOME': titularPagadorName,
        'boletoPagadorNome': titularPagadorName,
        'BOLETO_PAGADOR_CPF': titularPagadorCpf,
        'boletoPagadorCpf': titularPagadorCpf,
        'TITULAR_BOLETO': isRespTitular ? 'Responsável' : 'Cliente',
        'titularBoleto': isRespTitular ? 'Responsável' : 'Cliente',
      } : {
        'BOLETO_TITULAR_TIPO': '',
        'boletoTitularTipo': '',
        'BOLETO_PAGADOR_NOME': '',
        'boletoPagadorNome': '',
        'BOLETO_PAGADOR_CPF': '',
        'boletoPagadorCpf': '',
        'TITULAR_BOLETO': '',
        'titularBoleto': '',
      }),
      ...(effectiveRespName ? {
        'RESPONSAVEL_LEGAL': effectiveRespName,
        'RESPONSAVEL_NOME': effectiveRespName,
        'responsavelNome': effectiveRespName,
        'Responsável Nome': effectiveRespName,
        'Responsável Legal': effectiveRespName,
        'RESPONSAVEL_CPF': effectiveRespCpf,
        'responsavelCpf': effectiveRespCpf,
        'Responsável CPF': effectiveRespCpf,
        'RESPONSAVEL': effectiveRespName
      } : {}),
      'SUBTOTAL': subtotal,
      'subtotal': subtotal,
      'VALOR TOTAL': valorTotalFmt,
      'VALOR DA VENDA': valorTotalFmt,
      'VALOR': valorTotalFmt,
      'VALOR ENTRADA': valorEntradaFmt,
      'SINAL': valorEntradaFmt,
      'RESTANTE': restanteFmt,
      'FORMA_PAGTO': formaPagamentoTexto,
      'FORMAS_PAGAMENTO': formaPagamentoTexto,
      'MEIO_PAGAMENTO': formaPagamentoTexto,
      'formaPagamento': formaPagamentoTexto,
      'FORMA_ENTRADA': derivedFormaEntrada,
      'formaPagamentoEntrada': derivedFormaEntrada,
      'FORMA_RESTANTE': derivedFormaRestante,
      'formaPagamentoRestante': derivedFormaRestante,
      'pagamentosLista': effectivePayments,
      'parcelas': todasParcelas,
      'PARCELAS_JSON': JSON.stringify(todasParcelas),
      'VENDEDOR': currentUser?.username || 'Caixa',
      'VOUCHER': appliedVouchers.map(v => v.sequentialCode || v.CODIGO || v.codigo).join(', '),
      'voucher': appliedVouchers.map(v => v.sequentialCode || v.CODIGO || v.codigo).join(', '),
      'DESCONTO_VOUCHER': voucherDiscount,
      'descontoVoucher': voucherDiscount,
      'DESCONTO': discount,
      'desconto': discount,
      'TIPO_DESCONTO': effectiveIsCortesia ? 'CORTESIA' : discountType,
      'tipo_desconto': effectiveIsCortesia ? 'CORTESIA' : discountType,
      'DESCONTO_PERCENTUAL': effectiveDiscountPct,
      'descontoPercentual': effectiveDiscountPct,
      'isCortesia': effectiveIsCortesia,
      'CORTESIA': effectiveIsCortesia
    };

    const clientForOS = {
      ...selectedClient,
      'numeroOS': preGeneratedOS || '',
      'osNumber': preGeneratedOS || '',
      'osNumero': preGeneratedOS || '',
      'OS DA VENDA': preGeneratedOS || '',
      'OS': preGeneratedOS || '',
      'VENDA_OS': preGeneratedOS || '',
      'OS da COMPRA': preGeneratedOS || '',
      'OS da VENDA': preGeneratedOS || '',
      'Nº DA OS': preGeneratedOS || '',
      'Num OS': preGeneratedOS || '',
      'SUBTOTAL': subtotal,
      'subtotal': subtotal,
      'VOUCHER': appliedVouchers.map(v => v.sequentialCode || v.CODIGO || v.codigo).join(', '),
      'voucher': appliedVouchers.map(v => v.sequentialCode || v.CODIGO || v.codigo).join(', '),
      'DESCONTO_VOUCHER': voucherDiscount,
      'descontoVoucher': voucherDiscount,
      'DESCONTO': discount,
      'desconto': discount,
      'TIPO_DESCONTO': effectiveIsCortesia ? 'CORTESIA' : discountType,
      'tipo_desconto': effectiveIsCortesia ? 'CORTESIA' : discountType,
      'DESCONTO_PERCENTUAL': effectiveDiscountPct,
      'descontoPercentual': effectiveDiscountPct,
      'isCortesia': effectiveIsCortesia,
      'CORTESIA': effectiveIsCortesia,
      'Modelo de Armação': armacaoItem ? armacaoItem.nome : (cart.length > 0 ? '' : (selectedClient['Modelo de Armação'] || '')),
      'Marca de Lente': lenteItem ? lenteItem.nome : (cart.length > 0 ? '' : (selectedClient['Marca de Lente'] || '')),
      'Armação': armacaoItem ? armacaoItem.nome : (cart.length > 0 ? '' : (selectedClient['Modelo de Armação'] || '')),
      'Lente': lenteItem ? lenteItem.nome : (cart.length > 0 ? '' : (selectedClient['Marca de Lente'] || '')),
      'itens': [...cart],
      'ITENS_JSON': JSON.stringify(cart),
      'DETALHES': todosItensDetalhes,
      'detalhes': todosItensDetalhes,
      'COR': armacaoCor,
      'TRATAMENTO': lenteTratamento,
      'MATERIAL': lenteMaterial,
      'REFERENCIA_SKU': armacaoRef,
      'detalhesArmacao': armacaoDetalhes,
      'detalhesLente': lenteDetalhes,
      'corArmacao': armacaoCor,
      'tratamentoLente': lenteTratamento,
      'materialLente': lenteMaterial,
      ...(hasBoletoInPayments ? {
        'BOLETO_TITULAR_TIPO': boletoTitularType,
        'boletoTitularTipo': boletoTitularType,
        'BOLETO_PAGADOR_NOME': titularPagadorName,
        'boletoPagadorNome': titularPagadorName,
        'BOLETO_PAGADOR_CPF': titularPagadorCpf,
        'boletoPagadorCpf': titularPagadorCpf,
        'TITULAR_BOLETO': isRespTitular ? 'Responsável' : 'Cliente',
        'titularBoleto': isRespTitular ? 'Responsável' : 'Cliente',
      } : {
        'BOLETO_TITULAR_TIPO': '',
        'boletoTitularTipo': '',
        'BOLETO_PAGADOR_NOME': '',
        'boletoPagadorNome': '',
        'BOLETO_PAGADOR_CPF': '',
        'boletoPagadorCpf': '',
        'TITULAR_BOLETO': '',
        'titularBoleto': '',
      }),
      ...(effectiveRespName ? {
        'Responsável Nome': effectiveRespName,
        'Responsável CPF': effectiveRespCpf,
        'Responsável Legal': effectiveRespName,
        'RESPONSAVEL_LEGAL': effectiveRespName,
        'RESPONSAVEL_NOME': effectiveRespName,
        'responsavelNome': effectiveRespName,
        'RESPONSAVEL_CPF': effectiveRespCpf,
        'responsavelCpf': effectiveRespCpf,
        'RESPONSAVEL': effectiveRespName
      } : {}),
      'PRODUTO': todosItensNomes || 'Óculos Completo',
      'Valor Devido': valorTotalFmt,
      'valorTotal': valorTotalFmt,
      'valorEntrada': valorEntradaFmt,
      'restante': restanteFmt,
      'formasPagamento': formaPagamentoTexto,
      'FORMA_ENTRADA': derivedFormaEntrada,
      'formaPagamentoEntrada': derivedFormaEntrada,
      'FORMA_RESTANTE': derivedFormaRestante,
      'formaPagamentoRestante': derivedFormaRestante,
      'parcelas': todasParcelas,
      'PARCELAS_JSON': JSON.stringify(todasParcelas),
      'Cidade': selectedClient['Cidade'] || selectedClient['CIDADE'] || (city !== 'Venda Externa' ? city : ''),
      'CIDADE': selectedClient['CIDADE'] || selectedClient['Cidade'] || (city !== 'Venda Externa' ? city : ''),
      'LOJA': city,
      'UNIDADE': city,
      'unidade': city,
      'selectedCity': city,
      'dataVenda': effectiveSaleDateFormatted,
      'dataHora': nowIso,
      'timestamp': effectiveSaleTimestamp,
      'DATA_HORA': effectiveSaleDateTimeFmt,
      'HORA': effectiveSaleTimeStr,
      'hora': effectiveSaleTimeStr,
      'DATA  DA VENDA': effectiveSaleDateFormatted,
      'DATA DA VENDA': effectiveSaleDateFormatted,
      'DATA_VENDA': effectiveSaleDateFormatted,
      'Data da Venda': effectiveSaleDateFormatted,
      'DATA': effectiveSaleDateFormatted,
      'observacoes': `Venda Caixa PDV: ${todosItensNomes}`
    };

    const finalSaleData = {
      ...newSale,
      itens: [...cart],
      'OS DA VENDA': preGeneratedOS || '',
      'OS': preGeneratedOS || '',
      'VENDA_OS': preGeneratedOS || '',
      'OS da COMPRA': preGeneratedOS || '',
      'OS da VENDA': preGeneratedOS || '',
      'Nº DA OS': preGeneratedOS || '',
      'Num OS': preGeneratedOS || '',
      numeroOS: preGeneratedOS || '',
      osNumber: preGeneratedOS || '',
      osNumero: preGeneratedOS || '',
      ...(hasBoletoInPayments ? {
        BOLETO_TITULAR_TIPO: boletoTitularType,
        boletoTitularTipo: boletoTitularType,
        BOLETO_PAGADOR_NOME: titularPagadorName,
        boletoPagadorNome: titularPagadorName,
        BOLETO_PAGADOR_CPF: titularPagadorCpf,
        boletoPagadorCpf: titularPagadorCpf,
        TITULAR_BOLETO: isRespTitular ? 'Responsável' : 'Cliente',
        titularBoleto: isRespTitular ? 'Responsável' : 'Cliente',
      } : {
        BOLETO_TITULAR_TIPO: '',
        boletoTitularTipo: '',
        BOLETO_PAGADOR_NOME: '',
        boletoPagadorNome: '',
        BOLETO_PAGADOR_CPF: '',
        boletoPagadorCpf: '',
        TITULAR_BOLETO: '',
        titularBoleto: '',
      }),
      subtotal,
      SUBTOTAL: subtotal,
      desconto: discount,
      DESCONTO: discount,
      descontoTipo: effectiveIsCortesia ? 'CORTESIA' : discountType,
      TIPO_DESCONTO: effectiveIsCortesia ? 'CORTESIA' : discountType,
      descontoPercentual: effectiveDiscountPct,
      DESCONTO_PERCENTUAL: effectiveDiscountPct,
      descontoVoucher: voucherDiscount,
      DESCONTO_VOUCHER: voucherDiscount,
      isCortesia: effectiveIsCortesia,
      CORTESIA: effectiveIsCortesia,
      voucher: appliedVouchers.map(v => v.sequentialCode || v.CODIGO || v.codigo).join(', '),
      vouchers: appliedVouchers,
      valorTotal: effectiveTotalFinal,
      formaPagamento: formaPagamentoTexto,
      formaPagamentoEntrada: derivedFormaEntrada,
      formaPagamentoRestante: derivedFormaRestante,
      pagamentosLista: effectivePayments,
      trocoTotal,
      parcelas: todasParcelas,
      cidade: city,
      unidade: city,
      UNIDADE: city,
      selectedCity: city,
      dataHora: nowIso,
      timestamp: effectiveSaleTimestamp,
      DATA_HORA: effectiveSaleDateTimeFmt,
      HORA: effectiveSaleTimeStr,
      hora: effectiveSaleTimeStr,
      dataVenda: effectiveSaleDateFormatted,
      vendedor: currentUser?.username || 'Caixa'
    };

    // 🛡️ 1. ABERTURA INSTANTÂNEA E GARANTIDA DO MODAL DE COMPROVANTE & ORDEM DE SERVIÇO
    lastCartSnapshotRef.current = [...cart];
    setSavedClientForOS(clientForOS);
    setCompletedSale(finalSaleData);

    // 2. Limpar formulário de venda e carrinho do operador
    setCart([]);
    setPayments([]);
    setCurrentStage('entrada');
    setDiscountInput('');
    setDiscountType('VALOR');
    setIsCortesia(false);
    setCashTendered('');
    setPaymentInputVal('');
    setAppliedVouchers([]);
    setVoucherCodeInput('');
    setVoucherError('');
    setPosSaleDate(getLocalTodayIso());
    const resetNowTime = new Date();
    setPosSaleTime(`${String(resetNowTime.getHours()).padStart(2, '0')}:${String(resetNowTime.getMinutes()).padStart(2, '0')}`);
    setIsFinalizingSale(false);

    // 3. Sincronização em background protegida com withTimeout para não prender a interface
    (async () => {
      try {
        // 1. Salvar Venda no Firebase (protegido contra falhas de rede)
        if (onAddSale) {
          try {
            await withTimeout(onAddSale(newSale), 3000);
          } catch (saleErr) {
            console.warn('Aviso ao registrar venda no banco de dados:', saleErr);
          }
        }

        // 1.1 Atualizar uso dos Cupons/Vouchers se aplicados e salvar histórico de uso detalhado (suporte a múltiplos usos do mesmo cupom)
        if (appliedVouchers.length > 0 && onUpdateRow) {
          const voucherGroups = new Map();
          for (const v of appliedVouchers) {
            const vKey = v.id || String(v.CODIGO || v.codigo || '').trim().toUpperCase();
            if (!voucherGroups.has(vKey)) {
              voucherGroups.set(vKey, { voucher: v, usages: [] });
            }
            voucherGroups.get(vKey).usages.push(v);
          }

          for (const [, group] of voucherGroups.entries()) {
            try {
              const baseV = group.voucher;
              const liveVList = data?.['VOUCHERS'] || data?.VOUCHERS || [];
              const freshBaseV = liveVList.find(voucher =>
                (baseV.id && voucher.id === baseV.id) ||
                (baseV.CODIGO && String(voucher.CODIGO || voucher.codigo || '').trim().toUpperCase() === String(baseV.CODIGO || baseV.codigo || '').trim().toUpperCase())
              ) || baseV;
              const cleanBaseV = sanitizeVoucherForFirestore(freshBaseV);
              const timesUsed = group.usages.length;
              const currentUsed = parseInt(cleanBaseV.QUANTIDADE_USADA || cleanBaseV.quantidade_usada || 0, 10);
              const totalQtd = parseInt(cleanBaseV.QUANTIDADE_TOTAL || cleanBaseV.quantidade_total || 0, 10);
              const nextUsed = currentUsed + timesUsed;
              const isEsgotado = totalQtd > 0 && nextUsed >= totalQtd;

              let existingHistory = [];
              try {
                const rawH = cleanBaseV.HISTORICO_USO || cleanBaseV.usos_json || cleanBaseV.historico_uso;
                if (typeof rawH === 'string') existingHistory = JSON.parse(rawH);
                else if (Array.isArray(rawH)) existingHistory = rawH;
              } catch (e) {
                existingHistory = [];
              }
              if (!Array.isArray(existingHistory)) existingHistory = [];

              const newEntries = group.usages.map((uItem, uIdx) => {
                const tipoDesc = String(uItem.TIPO_DESCONTO || uItem.tipo_desconto || 'VALOR').toUpperCase();
                const valDescRaw = cleanVal(uItem.VALOR_DESCONTO || uItem.valor_desconto);
                const descThisVoucher = tipoDesc === 'PORCENTAGEM'
                  ? Math.round((subtotal * (valDescRaw / 100)) * 100) / 100
                  : valDescRaw;
                const generatedSeqCode = uItem.sequentialCode || `${String(cleanBaseV.CODIGO || cleanBaseV.codigo).trim().toUpperCase()}-${String(currentUsed + uIdx + 1).padStart(2, '0')}`;
                return {
                  cliente: clientName,
                  cpf: clientCpf,
                  loja: city,
                  dataHora: effectiveSaleDateTimeFmt,
                  os: newSale?.['OS DA VENDA'] || newSale?.['OS'] || 'PDV',
                  codigoGerado: generatedSeqCode,
                  codigoUtilizado: generatedSeqCode,
                  numeroSequencial: uItem.sequenceNumber || (currentUsed + uIdx + 1),
                  valorDesconto: descThisVoucher
                };
              });

              const updatedHistory = [...existingHistory, ...newEntries];

              const updatedVoucher = {
                ...cleanBaseV,
                QUANTIDADE_USADA: nextUsed,
                quantidade_usada: nextUsed,
                STATUS: isEsgotado ? 'Esgotado' : (cleanBaseV.STATUS || cleanBaseV.status || 'Ativo'),
                status: isEsgotado ? 'Esgotado' : (cleanBaseV.STATUS || cleanBaseV.status || 'Ativo'),
                HISTORICO_USO: JSON.stringify(updatedHistory),
                historico_uso: JSON.stringify(updatedHistory),
                usos_json: JSON.stringify(updatedHistory)
              };
              await withTimeout(onUpdateRow('VOUCHERS', freshBaseV, updatedVoucher), 3000);
            } catch (vErr) {
              console.warn('Aviso ao atualizar cupom/voucher:', vErr);
            }
          }
        }

        // 2. Baixar Estoque dos Itens Vendidos no ERP (Transações Atômicas no Firestore)
        // ♾️ Nota: Lentes oftálmicas (CAD_LENTES) suportam estoque infinito ou baixa de quantidade física finita
        for (const item of cart) {
          if (item.rawProduct) {
            let sheetName = null;
            if (item.type === 'armacoes') sheetName = 'CAD_ARMACOES';
            else if (item.type === 'acessorios') sheetName = 'CAD_ACESSORIOS';
            else if (item.type === 'brindes') sheetName = 'CAD_BRINDES';
            else if (item.type === 'geral') sheetName = (data && data['ESTOQUE ENTRADA SAÍDAS']) ? 'ESTOQUE ENTRADA SAÍDAS' : 'ESTOQUE';
            else if (item.type === 'lentes') {
              const rawLenteStock = item.rawProduct['ESTOQUE'] !== undefined ? item.rawProduct['ESTOQUE'] : (item.rawProduct['EM ESTOQUE'] !== undefined ? item.rawProduct['EM ESTOQUE'] : item.rawProduct['estoque']);
              const isInfiniteVal = rawLenteStock === 'infinito' || rawLenteStock === 'Infinito' || rawLenteStock === 999999 || rawLenteStock === '999999' || rawLenteStock === '♾️' || String(rawLenteStock || '').toLowerCase().includes('infinito');
              // Lente só baixa estoque no ERP se for explicitamente física E não configurada como estoque infinito
              if (isLenteFisica(item.rawProduct) && !isInfiniteVal) {
                sheetName = 'CAD_LENTES';
              }
            }

            if (!sheetName) continue;

            const currentStock = parseInt(item.rawProduct['ESTOQUE'] || item.rawProduct['EM ESTOQUE'] || 0, 10);
            const updatedStock = Math.max(0, currentStock - item.qtd);
            const updatedProduct = {
              ...item.rawProduct,
              'ESTOQUE': updatedStock,
              ...(item.rawProduct['EM ESTOQUE'] !== undefined ? { 'EM ESTOQUE': updatedStock } : {}),
              ...(item.rawProduct['estoque'] !== undefined ? { 'estoque': updatedStock } : {})
            };
            item.rawProduct['ESTOQUE'] = updatedStock;
            if (item.rawProduct['EM ESTOQUE'] !== undefined) item.rawProduct['EM ESTOQUE'] = updatedStock;
            if (item.rawProduct['estoque'] !== undefined) item.rawProduct['estoque'] = updatedStock;

            // Baixa atômica no banco de dados em nuvem
            const targetDocId = item.rawProduct.id || item.rawProduct._id;
            if (targetDocId) {
              try {
                await withTimeout(decrementStockAtomically(sheetName, targetDocId, item.qtd, item.rawProduct), 3000);
              } catch (stockErr) {
                console.warn('Aviso no decremento atômico de estoque:', stockErr);
              }
            } else if (onUpdateRow) {
              try {
                await withTimeout(onUpdateRow(sheetName, item.rawProduct, updatedProduct), 3000);
              } catch (stockErr) {
                console.warn('Aviso ao persistir estoque legado sem id:', stockErr);
              }
            }

            // Atualização apenas do estado em memória local (evita gravação dupla no Firestore)
            if (typeof setData === 'function') {
              setData(prev => {
                if (!prev || !prev[sheetName]) return prev;
                return {
                  ...prev,
                  [sheetName]: prev[sheetName].map(r => {
                    const isMatch = r === item.rawProduct ||
                      (targetDocId && (r?.id === targetDocId || r?.['_id'] === targetDocId));
                    return isMatch ? updatedProduct : r;
                  })
                };
              });
            }
          }
        }

        // 3. Se houver parcelas de Boleto em venda, registrar imediatamente em CONTAS_RECEBER com as datas geradas
        const parcelasItems = [];
        for (const pay of effectivePayments) {
          if ((pay.metodo === 'carne' || pay.metodo === 'boleto') && pay.parcelas && pay.parcelas.length > 0) {
            const isRespTitularItem = (pay.boletoTitularTipo || boletoTitularType) === 'responsavel' && Boolean(effectiveRespName);
            const targetTitularName = isRespTitularItem ? effectiveRespName : clientName;
            const targetTitularCpf = isRespTitularItem ? (effectiveRespCpf || clientCpf) : clientCpf;
            
            let targetClientId = clientId;
            if (isRespTitularItem) {
              const respClientInDB = Array.isArray(clientsData) ? clientsData.find(c => {
                const cCpf = String(c['CPF / CNPJ'] || c['CPF'] || '').replace(/\D/g, '');
                const rCpf = String(targetTitularCpf || '').replace(/\D/g, '');
                if (rCpf.length >= 7 && cCpf === rCpf) return true;
                const cName = String(c['Nome Completo'] || c['NOME'] || '').trim().toLowerCase();
                const rName = String(targetTitularName || '').trim().toLowerCase();
                return cName && rName && cName === rName;
              }) : null;
              targetClientId = respClientInDB ? (respClientInDB.id || respClientInDB._id || '') : '';
            }

            for (const p of pay.parcelas) {
              parcelasItems.push({
                'CLIENTE_ID': targetClientId,
                'CLIENTE_CPF': targetTitularCpf,
                'CPF': targetTitularCpf,
                'CLIENTE': targetTitularName,
                'NOME CLIENTE': targetTitularName,
                'NOME': targetTitularName,
                'PAGADOR': targetTitularName,
                'PAGADOR_NOME': targetTitularName,
                'PAGADOR_CPF': targetTitularCpf,
                'PAGADOR_TIPO': isRespTitularItem ? 'Responsável' : 'Cliente',
                'TITULAR_PARCELA': targetTitularName,
                'TITULAR_TIPO': isRespTitularItem ? 'responsavel' : 'cliente',
                'RESPONSAVEL_NOME': effectiveRespName || '',
                'RESPONSAVEL_CPF': effectiveRespCpf || '',
                'Responsável CPF': effectiveRespCpf || '',
                'responsavelCpf': effectiveRespCpf || '',
                'Responsável Legal': effectiveRespName || '',
                'Responsável Nome': effectiveRespName || '',
                'PACIENTE': clientName,
                'NOME_BENEFICIARIO': clientName,
                'DOCUMENTO': `BOLETO ${p.numero}/${p.totalParcelas} - OS ${newSale['OS DA VENDA'] || newSale.OS || 'PDV'}`,
                'VALOR': typeof p.valor === 'number' ? p.valor.toFixed(2).replace('.', ',') : String(p.valor || '0,00'),
                'DATA_VENCIMENTO': p.vencimento,
                'DATA VENCIMENTO': p.vencimento,
                'VENCIMENTO': p.vencimento,
                'STATUS': 'Pendente',
                'CIDADE': city,
                'LOJA': city,
                'UNIDADE': city,
                'MEIO_PAGAMENTO': 'Boleto',
                'VENDA_OS': newSale['OS DA VENDA'] || newSale.OS || '',
                'OS': newSale['OS DA VENDA'] || newSale.OS || '',
                'DESCRICAO': `OS #${newSale['OS DA VENDA'] || newSale.OS || 'PDV'} - Parcela ${p.numero}/${p.totalParcelas} (${descricaoItens})${isRespTitularItem ? ` [Resp: ${effectiveRespName} / Titular: ${clientName}]` : ''}`
              });
            }
          }
        }
        if (parcelasItems.length > 0) {
          try {
            if (onAddBatch) {
              await withTimeout(onAddBatch('CONTAS_RECEBER', parcelasItems), 4000);
            } else if (onAddRow) {
              for (const item of parcelasItems) {
                await withTimeout(onAddRow('CONTAS_RECEBER', item), 3000);
              }
            }
          } catch (crErr) {
            console.warn('Aviso ao registrar parcelas em lote em CONTAS_RECEBER:', crErr);
          }
        }

        // 4. Registrar Movimentações no FLUXO_CAIXA em tempo real com rastreabilidade de cliente (em Lote)
        // Filtra para que APENAS meios de pagamento imediatos (DINHEIRO, PIX, DEBITO, CREDITO) pagos na Entrada (não marcados como Restante) gerem entrada imediata no caixa
        const immediatePayments = effectivePayments.filter(pay => {
          if (pay.stage === 'restante') return false;
          const m = String(pay.metodo || '').toUpperCase();
          return m === 'DINHEIRO' || m === 'PIX' || m === 'DEBITO' || m === 'CREDITO' ||
                 m.includes('DINHEIRO') || m.includes('PIX') || m.includes('DEBITO') || m.includes('DÉBITO') || m.includes('CREDITO') || m.includes('CRÉDITO');
        });

        if (immediatePayments.length > 0) {
          // 🛡️ Consolida múltiplas formas imediatas da mesma venda em 1 único lançamento no FLUXO_CAIXA
          // com `paymentSplits` preservando o valor exato de cada forma (evita duplicação no histórico e na impressão)
          const paymentSplits = immediatePayments
            .map(pay => ({
              forma: String(pay.metodo || 'DINHEIRO').toUpperCase(),
              valor: cleanVal(pay.valor)
            }))
            .filter(sp => sp.valor > 0);
          const totalImediatoMov = Number(
            immediatePayments.reduce((acc, pay) => acc + cleanVal(pay.valor), 0).toFixed(2)
          );
          const consolidatedFormaMov = paymentSplits.length > 1
            ? paymentSplits
                .map(sp => `${sp.forma} (R$ ${sp.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`)
                .join(' + ')
            : String(immediatePayments[0]?.metodo || 'DINHEIRO').toUpperCase();

          const cashMovements = [{
            id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
            saleId: newSale.id,
            osNumero: newSale['OS DA VENDA'] || '',
            tipo: 'VENDA',
            dataHora: effectiveSaleDateIso,
            timestamp: effectiveSaleTimestamp,
            DATA_HORA: effectiveSaleDateTimeFmt,
            data: effectiveSaleDateFormatted,
            DATA: effectiveSaleDateFormatted,
            hora: effectiveSaleTimeStr,
            HORA: effectiveSaleTimeStr,
            unidade: city,
            operador: currentUser?.username || 'Caixa',
            valor: totalImediatoMov,
            valorTotalOS: cleanVal(newSale['VALOR TOTAL'] || newSale['VALOR DA VENDA'] || totalFinal),
            valorEntradaOS: cleanVal(newSale['VALOR ENTRADA'] || newSale['ENTRADA'] || totalPagoImediato || totalImediatoMov),
            valorRestanteBoleto: hasCarne ? cleanVal(newSale['RESTANTE'] || Math.max(0, totalFinal - totalPagoImediato) || 0) : 0,
            RESTANTE: cleanVal(newSale['RESTANTE'] || Math.max(0, totalFinal - totalPagoImediato) || 0),
            'VALOR TOTAL': cleanVal(newSale['VALOR TOTAL'] || newSale['VALOR DA VENDA'] || totalFinal),
            formaPagamento: consolidatedFormaMov,
            paymentSplits,
            motivo: `Venda PDV - ${clientName}`,
            cliente: clientName,
            detalhes: descricaoItens,
            CLIENTE_ID: clientId,
            CLIENTE_CPF: clientCpf,
            CPF: clientCpf,
            responsavelNome: effectiveRespName || '',
            responsavelCpf: effectiveRespCpf || '',
            RESPONSAVEL_NOME: effectiveRespName || '',
            RESPONSAVEL_CPF: effectiveRespCpf || '',
            'Responsável Nome': effectiveRespName || '',
            'Responsável CPF': effectiveRespCpf || ''
          }];

          try {
            if (onAddBatch) {
              await withTimeout(onAddBatch('FLUXO_CAIXA', cashMovements), 4000);
            } else if (onAddRow) {
              for (const mov of cashMovements) {
                await withTimeout(onAddRow('FLUXO_CAIXA', mov), 3000);
              }
            }
          } catch (fcErr) {
            console.warn('Aviso ao registrar movimentação em lote no FLUXO_CAIXA:', fcErr);
          }
        }
      } catch (unexpectedErr) {
        console.warn('Aviso na rotina de sincronização da venda:', unexpectedErr);
      }
    })();
  };

  // ─── SALVAMENTO DA OS GERADA PELO MODAL PADRÃO (SUPORTE A 1 OU MÚLTIPLAS OS COM COBRANÇA UNIFICADA) ──
  const handleSaveOSFromModal = async (osGeneratedData) => {
    try {
      if (!savedClientForOS) return;
      const clientName = savedClientForOS['Nome Completo'] || savedClientForOS['NOME'] || savedClientForOS['CLIENTE'] || 'Cliente';
      const todayStr = new Date().toLocaleDateString('pt-BR');

      const clientId = savedClientForOS.id || savedClientForOS._id || savedClientForOS.CLIENTE_ID || '';
      const clientCpf = String(savedClientForOS['CPF / CNPJ'] || savedClientForOS['CPF'] || '').trim();
      const salesSheetName = (data && data['Registro_Vendas']) ? 'Registro_Vendas' : 'BD MARKETING';

      // Fallbacks seguros derivados do carrinho ou da venda em andamento (nunca confundir acessório/brinde/lente com armação)
      const effectiveCartFallback = (Array.isArray(completedSale?.itens) && completedSale.itens.length > 0)
        ? completedSale.itens
        : (Array.isArray(cart) && cart.length > 0 ? cart : (lastCartSnapshotRef.current || []));
      const fallbackCartDetails = Array.isArray(effectiveCartFallback) ? effectiveCartFallback.map(i => i?.detalhes || i?.descricao).filter(Boolean).join(' | ') : '';
      const nonOpticalTypesFb = new Set(['acessorios', 'brindes', 'avulso', 'geral', 'servicos']);
      const isNonOpticalFb = (i) => {
        if (!i) return true;
        const t = String(i.type || i.tipo || i.rawProduct?._type || '').trim().toLowerCase();
        if (nonOpticalTypesFb.has(t)) return true;
        return /spray|limpa\s*lente|estojo|flanela|cord[aã]o|len[cç]o|brinde|saquinho|caixa|microfibra/i.test(String(i.nome || '').toLowerCase());
      };
      const isLensItemFb = (i) => Boolean(i && !isNonOpticalFb(i) && (i.type === 'lentes' || i.tipo === 'lentes' || i.rawProduct?._type === 'lentes' || (/lente/i.test(i.nome || '') && !/arma[cç][aã]o/i.test(i.nome || ''))));
      const isFrameItemFb = (i) => Boolean(i && !isNonOpticalFb(i) && !isLensItemFb(i) && (i.type === 'armacoes' || i.tipo === 'armacoes' || i.rawProduct?._type === 'armacoes' || /arma[cç][aã]o/i.test(i.nome || '')));
      const fallbackArmacao = Array.isArray(effectiveCartFallback) ? effectiveCartFallback.find(isFrameItemFb) : null;
      const fallbackLente = Array.isArray(effectiveCartFallback) ? effectiveCartFallback.find(isLensItemFb) : null;
      const fallbackAccessories = Array.isArray(effectiveCartFallback) ? effectiveCartFallback.filter(i => i && !isFrameItemFb(i) && !isLensItemFb(i)) : [];
      const fallbackFramesList = Array.isArray(effectiveCartFallback) ? effectiveCartFallback.filter(isFrameItemFb) : [];
      const fallbackLensesList = Array.isArray(effectiveCartFallback) ? effectiveCartFallback.filter(isLensItemFb) : [];
      const buildOrderItems = (orderObj, orderIdx = 0, includeAccessories = true) => {
        const result = [];
        const srcFrame = fallbackFramesList[orderIdx] || null;
        const srcLens = fallbackLensesList[orderIdx] || null;
        const frameName = String(orderObj.armacao || '').trim();
        const lensName = String(orderObj.lente || '').trim();
        if (frameName) {
          const sameFrame = srcFrame && String(srcFrame.nome || '').trim().toLowerCase() === frameName.toLowerCase();
          result.push({
            ...(sameFrame ? srcFrame : {}),
            tipo: 'armacoes',
            type: 'armacoes',
            nome: frameName,
            cor: orderObj.cor !== undefined ? String(orderObj.cor || '') : (sameFrame ? (srcFrame.cor || '') : ''),
            material: orderObj.material !== undefined ? String(orderObj.material || '') : (sameFrame ? (srcFrame.material || '') : ''),
            referenciaSku: orderObj.referenciaSku !== undefined ? String(orderObj.referenciaSku || '') : (sameFrame ? (srcFrame.referenciaSku || '') : ''),
            detalhes: orderObj.detalhes !== undefined ? String(orderObj.detalhes || '') : (sameFrame ? (srcFrame.detalhes || '') : ''),
            qtd: (sameFrame && srcFrame.qtd) ? srcFrame.qtd : 1,
            preco: orderObj.valorArmacao !== undefined && orderObj.valorArmacao !== '' ? cleanVal(orderObj.valorArmacao) : (sameFrame ? (srcFrame.preco ?? srcFrame.valor ?? 0) : 0)
          });
        }
        if (lensName) {
          const sameLens = srcLens && String(srcLens.nome || '').trim().toLowerCase() === lensName.toLowerCase();
          result.push({
            ...(sameLens ? srcLens : {}),
            tipo: 'lentes',
            type: 'lentes',
            nome: lensName,
            tratamento: orderObj.tratamento !== undefined ? String(orderObj.tratamento || '') : (sameLens ? (srcLens.tratamento || '') : ''),
            material: orderObj.material !== undefined ? String(orderObj.material || '') : (sameLens ? (srcLens.material || '') : ''),
            detalhes: orderObj.detalhes !== undefined ? String(orderObj.detalhes || '') : (sameLens ? (srcLens.detalhes || '') : ''),
            qtd: (sameLens && srcLens.qtd) ? srcLens.qtd : 1,
            preco: orderObj.valorLente !== undefined && orderObj.valorLente !== '' ? cleanVal(orderObj.valorLente) : (sameLens ? (srcLens.preco ?? srcLens.valor ?? 0) : 0)
          });
        }
        if (includeAccessories && fallbackAccessories.length > 0) {
          for (const acc of fallbackAccessories) {
            result.push({ ...acc });
          }
        }
        return result;
      };
      const toIsoDueStrShared = (v) => {
        const s = String(v || '').trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
          const [dd, mm, yy] = s.split('/');
          return `${yy}-${mm}-${dd}`;
        }
        return s;
      };
      const hasParcelRatio = (docText, numP, totP) => {
        if (!docText) return false;
        const re = new RegExp(`(?:^|\\D)${numP}\\s*/\\s*${totP}(?:\\D|$)`);
        return re.test(String(docText));
      };
      const fallbackArmacaoCor = fallbackArmacao?.cor || fallbackArmacao?.rawProduct?.['COR'] || fallbackArmacao?.rawProduct?.['Cor'] || '';
      const fallbackArmacaoRef = fallbackArmacao?.referenciaSku || fallbackArmacao?.rawProduct?.['REFERENCIA_SKU'] || fallbackArmacao?.rawProduct?.['CODIGO'] || '';
      const fallbackLenteTratamento = fallbackLente?.tratamento || fallbackLente?.rawProduct?.['TRATAMENTO'] || fallbackLente?.rawProduct?.['Tratamento'] || '';
      const fallbackLenteMaterial = fallbackLente?.material || fallbackLente?.rawProduct?.['MATERIAL'] || fallbackLente?.rawProduct?.['Material'] || '';

      const resolvedModalResp = resolveDistinctResponsible(
        osGeneratedData || completedSale || {},
        savedClientForOS || {}
      );
      const effectiveRespName = resolvedModalResp.respName;
      const effectiveRespCpf = resolvedModalResp.respCpf;

      const fallbackTitularPagadorName = (boletoTitularType === 'responsavel' && effectiveRespName)
        ? effectiveRespName
        : clientName;
      const fallbackTitularPagadorCpf = (boletoTitularType === 'responsavel' && effectiveRespCpf)
        ? effectiveRespCpf
        : clientCpf;

      const isMulti = Boolean(
        Array.isArray(osGeneratedData) || 
        (osGeneratedData?.isMultiOS && Array.isArray(osGeneratedData?.orders)) ||
        (Array.isArray(osGeneratedData?.orders) && osGeneratedData.orders.length > 1)
      );

      const osList = Array.isArray(osGeneratedData)
        ? osGeneratedData
        : (osGeneratedData?.orders && osGeneratedData.orders.length > 0)
          ? osGeneratedData.orders
          : [osGeneratedData];

      if (!isMulti || osList.length <= 1) {
        // ─── FLUXO CONVENCIONAL DE 1 OS ────────────────────────────────
        const rawSingleData = osList[0] || osGeneratedData;
        const resolvedSingleUnit = normalizeStoreCity(
          rawSingleData.selectedCity ||
          rawSingleData.unidade ||
          completedSale?.selectedCity ||
          completedSale?.UNIDADE ||
          completedSale?.LOJA ||
          selectedPOSCity ||
          userFixedCity,
          'Cajati'
        );
        const safeSingleOS = enforceCityOSPrefix(rawSingleData.numeroOS, resolvedSingleUnit, salesData);
        const singleData = {
          ...rawSingleData,
          numeroOS: safeSingleOS,
          selectedCity: resolvedSingleUnit,
          unidade: resolvedSingleUnit
        };
        const resolvedFin = resolveOSFinancials(singleData, completedSale);
        const isFreeOrder = resolvedFin.isFreeOrder;
        const osRestante = resolvedFin.restante;

        const singleSaleDate = singleData.dataVenda || completedSale?.['DATA  DA VENDA'] || completedSale?.['DATA'] || todayStr;
        const singleSaleIso = singleData.dataHora || completedSale?.dataHora || new Date().toISOString();
        const singleSaleTimestamp = singleData.timestamp || completedSale?.timestamp || new Date(singleSaleIso).getTime();
        const singleSaleDataHoraFmt = singleData.DATA_HORA || completedSale?.DATA_HORA || new Date(singleSaleIso).toLocaleString('pt-BR');
        const singleSaleHoraFmt = singleData.HORA || singleData.hora || completedSale?.HORA || completedSale?.hora || new Date(singleSaleIso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const resolvedFormaEntrada = singleData.formaPagamentoEntrada || singleData.FORMA_ENTRADA || completedSale?.['FORMA_ENTRADA'] || completedSale?.formaPagamentoEntrada || '';
        const resolvedFormaRestante = isFreeOrder ? '' : (singleData.formaPagamentoRestante || singleData.FORMA_RESTANTE || completedSale?.['FORMA_RESTANTE'] || completedSale?.formaPagamentoRestante || '');

        const resolvedSingleParcelas = Array.isArray(singleData.parcelas)
          ? singleData.parcelas
          : (savedClientForOS?.parcelas || completedSale?.parcelas || []);
        const resolvedSingleVoucherRemoved = Boolean(singleData.voucherRemoved);
        const resolvedSingleVoucher = (resolvedSingleVoucherRemoved || resolvedFin.isCortesia)
          ? ''
          : (singleData.voucher !== undefined ? String(singleData.voucher || '') : (singleData.VOUCHER || completedSale?.VOUCHER || completedSale?.voucher || ''));
        const resolvedSinglePayments = Array.isArray(singleData.pagamentosLista) && singleData.pagamentosLista.length > 0
          ? singleData.pagamentosLista
          : (Array.isArray(singleData.payments) && singleData.payments.length > 0 ? singleData.payments : (completedSale?.pagamentosLista || []));
        const hasAnyBoletoSingle = resolvedSingleParcelas.length > 0 || resolvedSinglePayments.some(p => {
          const m = String(p?.metodo || p?.method || '').toLowerCase();
          return m === 'boleto' || m === 'carne';
        }) || /boleto|carn[eê]/i.test(String(singleData.formasPagamento || ''));
        const resolvedBoletoTitular = hasAnyBoletoSingle
          ? (singleData.boletoTitularTipo || completedSale?.BOLETO_TITULAR_TIPO || boletoTitularType || 'cliente')
          : '';
        const isRespTitular = hasAnyBoletoSingle && resolvedBoletoTitular === 'responsavel' && Boolean(effectiveRespName);
        const resolvedPagadorNome = hasAnyBoletoSingle
          ? (singleData.boletoPagadorNome || (isRespTitular ? effectiveRespName : clientName))
          : '';
        const resolvedPagadorCpf = hasAnyBoletoSingle
          ? (singleData.boletoPagadorCpf || (isRespTitular ? effectiveRespCpf : clientCpf))
          : '';
        const singleMergedItens = buildOrderItems(singleData, 0, true);
        const singleFormasTexto = resolvedFin.isCortesia
          ? '🎁 Cortesia (100% Desconto)'
          : (singleData.formasPagamento || completedSale?.['FORMAS_PAGAMENTO'] || completedSale?.['FORMA_PAGTO'] || '');
        const singleDescontoTipo = resolvedFin.isCortesia
          ? 'CORTESIA'
          : (singleData.descontoTipo || singleData.tipo_desconto || singleData.TIPO_DESCONTO || completedSale?.TIPO_DESCONTO || completedSale?.descontoTipo || '');
        const singleTroco = resolvedFin.isCortesia
          ? 0
          : (singleData.trocoTotal !== undefined ? cleanVal(singleData.trocoTotal) : resolvedSinglePayments.reduce((acc, p) => acc + (cleanVal(p?.troco) || 0), 0));
        const singleCor = singleData.cor !== undefined ? String(singleData.cor || '') : (completedSale?.COR || completedSale?.cor || fallbackArmacaoCor || '');
        const singleTrat = singleData.tratamento !== undefined ? String(singleData.tratamento || '') : (completedSale?.TRATAMENTO || completedSale?.tratamento || fallbackLenteTratamento || '');
        const singleMat = singleData.material !== undefined ? String(singleData.material || '') : (completedSale?.MATERIAL || completedSale?.material || fallbackLenteMaterial || '');
        const singleRef = singleData.referenciaSku !== undefined ? String(singleData.referenciaSku || '') : (completedSale?.REFERENCIA_SKU || completedSale?.referenciaSku || fallbackArmacaoRef || '');
        const singleDetalhes = singleData.detalhes !== undefined ? String(singleData.detalhes || '') : (completedSale?.DETALHES || completedSale?.detalhes || fallbackCartDetails || '');
        const singleObs = singleData.observacoes !== undefined ? String(singleData.observacoes || '') : (completedSale?.OBSERVACOES || completedSale?.observacoes || '');
        const singleEditedSpecs = Boolean(
          String(singleData.armacao || '').trim().toLowerCase() !== String(fallbackArmacao?.nome || '').trim().toLowerCase() ||
          String(singleData.lente || '').trim().toLowerCase() !== String(fallbackLente?.nome || '').trim().toLowerCase() ||
          singleCor !== fallbackArmacaoCor ||
          singleTrat !== fallbackLenteTratamento ||
          singleMat !== fallbackLenteMaterial ||
          singleRef !== fallbackArmacaoRef ||
          singleDetalhes !== fallbackCartDetails
        );
        const nowEditStamp = singleEditedSpecs ? new Date().toISOString() : (completedSale?.DATA_EDICAO || '');

        const mergedSaleData = {
          ...(completedSale || {}),
          'CLIENTE_ID': clientId,
          'CLIENTE_CPF': clientCpf,
          'CPF': clientCpf,
          'VOUCHER': resolvedSingleVoucher,
          'voucher': resolvedSingleVoucher,
          'voucherRemoved': resolvedSingleVoucherRemoved,
          'payments': resolvedSinglePayments,
          'pagamentosLista': resolvedSinglePayments,
          'pagamentos_json': JSON.stringify(resolvedSinglePayments),
          'trocoTotal': singleTroco,
          'TROCO': singleTroco,
          'itens': singleMergedItens.length > 0 ? singleMergedItens : effectiveCartFallback,
          'ITENS_JSON': JSON.stringify(singleMergedItens.length > 0 ? singleMergedItens : effectiveCartFallback),
          ...(nowEditStamp ? { 'DATA_EDICAO': nowEditStamp, 'FOI_AJUSTADA': singleEditedSpecs || Boolean(completedSale?.FOI_AJUSTADA) } : {}),
          'DETALHES': singleDetalhes,
          'detalhes': singleDetalhes,
          'COR': singleCor,
          'TRATAMENTO': singleTrat,
          'MATERIAL': singleMat,
          'REFERENCIA_SKU': singleRef,
          'BOLETO_TITULAR_TIPO': resolvedBoletoTitular,
          'boletoTitularTipo': resolvedBoletoTitular,
          'BOLETO_PAGADOR_NOME': resolvedPagadorNome,
          'boletoPagadorNome': resolvedPagadorNome,
          'BOLETO_PAGADOR_CPF': resolvedPagadorCpf,
          'boletoPagadorCpf': resolvedPagadorCpf,
          'TITULAR_BOLETO': hasAnyBoletoSingle ? (isRespTitular ? 'Responsável' : 'Cliente') : '',
          'titularBoleto': hasAnyBoletoSingle ? (isRespTitular ? 'Responsável' : 'Cliente') : '',
        'DATA': singleSaleDate,
        'DATA  DA VENDA': singleSaleDate,
        'DATA DA VENDA': singleSaleDate,
        'DATA_VENDA': singleSaleDate,
        'Data da Venda': singleSaleDate,
        'data_venda': singleSaleDate,
        'dataVenda': singleSaleDate,
        'dataHora': singleSaleIso,
        'timestamp': singleSaleTimestamp,
        'DATA_HORA': singleSaleDataHoraFmt,
        'HORA': singleSaleHoraFmt,
        'hora': singleSaleHoraFmt,
        'PRODUTO': [singleData.armacao, singleData.lente].filter(Boolean).join(' + ') || (singleMergedItens.map(i => i.nome).filter(Boolean).join(' + ')) || completedSale?.PRODUTO || 'Óculos com Grau',
        'LENTE': singleData.lente || '',
        'ARMAÇÃO': singleData.armacao || '',
        'LABORATORIO': singleData.laboratorio || '',
        'SUBTOTAL': resolvedFin.subtotal ?? completedSale?.SUBTOTAL ?? completedSale?.subtotal ?? 0,
        'subtotal': resolvedFin.subtotal ?? completedSale?.subtotal ?? completedSale?.SUBTOTAL ?? 0,
        'DESCONTO': resolvedFin.desconto ?? singleData.desconto ?? completedSale?.DESCONTO ?? completedSale?.desconto ?? 0,
        'desconto': resolvedFin.desconto ?? singleData.desconto ?? completedSale?.desconto ?? completedSale?.DESCONTO ?? 0,
        'DESCONTO_VOUCHER': (resolvedSingleVoucherRemoved || resolvedFin.isCortesia) ? 0 : (resolvedFin.descontoVoucher ?? singleData.descontoVoucher ?? completedSale?.DESCONTO_VOUCHER ?? completedSale?.descontoVoucher ?? 0),
        'descontoVoucher': (resolvedSingleVoucherRemoved || resolvedFin.isCortesia) ? 0 : (resolvedFin.descontoVoucher ?? singleData.descontoVoucher ?? completedSale?.descontoVoucher ?? completedSale?.DESCONTO_VOUCHER ?? 0),
        'DESCONTO_PERCENTUAL': resolvedFin.descontoPercentual ?? singleData.descontoPercentual ?? completedSale?.DESCONTO_PERCENTUAL ?? completedSale?.descontoPercentual ?? 0,
        'descontoPercentual': resolvedFin.descontoPercentual ?? singleData.descontoPercentual ?? completedSale?.descontoPercentual ?? completedSale?.DESCONTO_PERCENTUAL ?? 0,
        'TIPO_DESCONTO': singleDescontoTipo,
        'tipo_desconto': singleDescontoTipo,
        'descontoTipo': singleDescontoTipo,
        'isCortesia': Boolean(resolvedFin.isCortesia || singleData.isCortesia || singleData.CORTESIA),
        'CORTESIA': Boolean(resolvedFin.isCortesia || singleData.isCortesia || singleData.CORTESIA),
        'VALOR TOTAL': resolvedFin.totalFmt,
        'VALOR DA VENDA': resolvedFin.totalFmt,
        'VALOR': resolvedFin.totalFmt,
        'VALOR ENTRADA': resolvedFin.entradaFmt,
        'SINAL': resolvedFin.entradaFmt,
        'RESTANTE': resolvedFin.restanteFmt,
        'FORMAS_PAGAMENTO': singleFormasTexto,
        'FORMA_PAGTO': singleFormasTexto,
        'MEIO_PAGAMENTO': singleFormasTexto,
        'formaPagamento': singleFormasTexto,
        'FORMA_ENTRADA': resolvedFormaEntrada,
        'formaPagamentoEntrada': resolvedFormaEntrada,
        'FORMA_RESTANTE': resolvedFormaRestante,
        'formaPagamentoRestante': resolvedFormaRestante,
        'SITUAÇÃO': 'Aguardando Confirmação',
        'OS DA VENDA': singleData.numeroOS,
        'OS': singleData.numeroOS,
        'VENDA_OS': singleData.numeroOS,
        'numeroOS': singleData.numeroOS,
        'osNumero': singleData.numeroOS,
        'osNumber': singleData.numeroOS,
        'Nº DA OS': singleData.numeroOS,
        'Num OS': singleData.numeroOS,
        'OS da COMPRA': singleData.numeroOS,
        'OS da VENDA': singleData.numeroOS,
        'STATUS_OS': 'Aguardando Confirmação',
        'PAGAMENTO_CONFERIDO': 'Não',
        'DUPLICATAS_GERADAS': false,
        'parcelas': resolvedSingleParcelas,
        'PARCELAS_JSON': JSON.stringify(resolvedSingleParcelas),
        'PREVISAO_ENTREGA': singleData.dataEntrega || todayStr,
        'NOME CLIENTE': clientName,
        'CLIENTE': clientName,
        'NOME': clientName,
        'PACIENTE': singleData.nomePessoa || singleData.PACIENTE || singleData.NOME_BENEFICIARIO || clientName,
        'NOME_BENEFICIARIO': singleData.nomePessoa || singleData.NOME_BENEFICIARIO || singleData.PACIENTE || clientName,
        'CLIENTE_BENEFICIARIO': singleData.nomePessoa || singleData.CLIENTE_BENEFICIARIO || clientName,
        'nomePessoa': singleData.nomePessoa || clientName,
        'RESPONSAVEL_LEGAL_INADIMPLENTE': !!singleData.RESPONSAVEL_LEGAL_INADIMPLENTE,
        'RESPONSAVEL_LEGAL_DEBITO': singleData.RESPONSAVEL_LEGAL_DEBITO || 0,
        'RESPONSAVEL_LEGAL': effectiveRespName,
        'RESPONSAVEL_NOME': effectiveRespName,
        'RESPONSAVEL': effectiveRespName,
        'Responsável Nome': effectiveRespName,
        'Responsável Legal': effectiveRespName,
        'Responsável': effectiveRespName,
        'responsavelNome': effectiveRespName,
        'responsavel': effectiveRespName,
        'RESPONSAVEL_CPF': effectiveRespCpf,
        'Responsável CPF': effectiveRespCpf,
        'responsavelCpf': effectiveRespCpf,
        'PONTE_ARO': singleData.ponteAro || singleData.PONTE_ARO || completedSale?.PONTE_ARO || '',
        'DIAGONAL_MAIOR': singleData.diagonalMaior || singleData.DIAGONAL_MAIOR || completedSale?.DIAGONAL_MAIOR || '',
        'ALTURA_VERTICAL': singleData.alturaVertical || singleData.ALTURA_VERTICAL || completedSale?.ALTURA_VERTICAL || '',
        'PONTE': singleData.ponte || singleData.PONTE || completedSale?.PONTE || '',
        'ARO': singleData.aro || singleData.ARO || completedSale?.ARO || '',
        'ponteAro': singleData.ponteAro || singleData.PONTE_ARO || completedSale?.ponteAro || '',
        'diagonalMaior': singleData.diagonalMaior || singleData.DIAGONAL_MAIOR || completedSale?.diagonalMaior || '',
        'alturaVertical': singleData.alturaVertical || singleData.ALTURA_VERTICAL || completedSale?.alturaVertical || '',
        'ponte': singleData.ponte || singleData.PONTE || completedSale?.ponte || '',
        'aro': singleData.aro || singleData.ARO || completedSale?.aro || '',
        'valorTotal': resolvedFin.totalFmt,
        'valorEntrada': resolvedFin.entradaFmt,
        'restante': resolvedFin.restanteFmt,
        'TELEFONE': savedClientForOS['WhatsApp'] || savedClientForOS['TELEFONE'] || completedSale?.TELEFONE || '',
        'CIDADE': resolvedSingleUnit,
        'LOJA': resolvedSingleUnit,
        'UNIDADE': resolvedSingleUnit,
        'cidade': resolvedSingleUnit,
        'loja': resolvedSingleUnit,
        'unidade': resolvedSingleUnit,
        'selectedCity': resolvedSingleUnit,
        'DIOPTRIA': `OD: ${singleData.odEsf || ''}/${singleData.odCil || ''} OE: ${singleData.oeEsf || ''}/${singleData.oeCil || ''} AD: ${singleData.adicao || ''}`,
        'OD_ESF': singleData.odEsf || '',
        'OD_CIL': singleData.odCil || '',
        'OD_EIXO': singleData.odEixo || '',
        'OD_DNP': singleData.odDnp || '',
        'OD_ALT': singleData.odAlt || '',
        'OD_DP': singleData.odDp || '',
        'OD_OPA': singleData.odOpa || '',
        'OE_ESF': singleData.oeEsf || '',
        'OE_CIL': singleData.oeCil || '',
        'OE_EIXO': singleData.oeEixo || '',
        'OE_DNP': singleData.oeDnp || '',
        'OE_ALT': singleData.oeAlt || '',
        'OE_DP': singleData.oeDp || '',
        'OE_OPA': singleData.oeOpa || '',
        'OD_PERTO_ESF': singleData.odPertoEsf || '',
        'OD_PERTO_CIL': singleData.odPertoCil || '',
        'OD_PERTO_EIXO': singleData.odPertoEixo || '',
        'OD_PERTO_DNP': singleData.odPertoDnp || '',
        'OD_PERTO_ALT': singleData.odPertoAlt || '',
        'OD_PERTO_DP': singleData.odPertoDp || '',
        'OD_PERTO_OPA': singleData.odPertoOpa || '',
        'OE_PERTO_ESF': singleData.oePertoEsf || '',
        'OE_PERTO_CIL': singleData.oePertoCil || '',
        'OE_PERTO_EIXO': singleData.oePertoEixo || '',
        'OE_PERTO_DNP': singleData.oePertoDnp || '',
        'OE_PERTO_ALT': singleData.oePertoAlt || '',
        'OE_PERTO_DP': singleData.oePertoDp || '',
        'OE_PERTO_OPA': singleData.oePertoOpa || '',
        'ADICAO': singleData.adicao || '',
        'MEDICO': singleData.medico || '',
        'RECEITA_FOTO': singleData.RECEITA_FOTO || singleData.fotoReceita || completedSale?.RECEITA_FOTO || savedClientForOS?.['Foto da Receita'] || savedClientForOS?.['RECEITA_FOTO'] || '',
        'FOTO_RECEITA': '',
        'Foto da Receita': '',
        'fotoReceita': '',
        'OBSERVACOES': singleObs
      };

      // 🛡️ Busca se a venda já existe em salesData para atualizar em vez de duplicar
      const normOSCheck = String(singleData.numeroOS || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const existingSaleInList = Array.isArray(salesData) ? salesData.find(s => {
        if (!s) return false;
        if (completedSale?.id && s.id === completedSale.id) return true;
        const sOS = String(s['OS DA VENDA'] || s['OS'] || s['Nº DA OS'] || s.numeroOS || s.osNumber || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        return sOS && normOSCheck && sOS === normOSCheck;
      }) : null;

      const targetSaleToUpdate = completedSale || existingSaleInList;

      if (targetSaleToUpdate && onUpdateRow) {
        // 🛡️ Não duplica a venda: atualiza a venda que já existe ou acabou de ser criada no checkout!
        await onUpdateRow(salesSheetName, targetSaleToUpdate, mergedSaleData);
        setCompletedSale(mergedSaleData);
      } else if (onAddSale) {
        await onAddSale(mergedSaleData);
        setCompletedSale(mergedSaleData);
      }
      setSavedClientForOS(prev => prev ? {
        ...prev,
        numeroOS: singleData.numeroOS,
        osNumber: singleData.numeroOS,
        osNumero: singleData.numeroOS,
        'OS DA VENDA': singleData.numeroOS,
        'OS': singleData.numeroOS,
        'VENDA_OS': singleData.numeroOS,
        'OS da COMPRA': singleData.numeroOS,
        'OS da VENDA': singleData.numeroOS,
        'Nº DA OS': singleData.numeroOS,
        'Num OS': singleData.numeroOS,
        'Modelo de Armação': singleData.armacao || '',
        'Marca de Lente': singleData.lente || '',
        valorTotal: resolvedFin.totalFmt,
        'VALOR TOTAL': resolvedFin.totalFmt,
        valorEntrada: resolvedFin.entradaFmt,
        'VALOR ENTRADA': resolvedFin.entradaFmt,
        restante: resolvedFin.restanteFmt,
        RESTANTE: resolvedFin.restanteFmt,
        formasPagamento: singleFormasTexto,
        FORMAS_PAGAMENTO: singleFormasTexto,
        FORMA_ENTRADA: resolvedFormaEntrada,
        formaPagamentoEntrada: resolvedFormaEntrada,
        FORMA_RESTANTE: resolvedFormaRestante,
        formaPagamentoRestante: resolvedFormaRestante,
        parcelas: resolvedSingleParcelas,
        PARCELAS_JSON: JSON.stringify(resolvedSingleParcelas),
        voucher: resolvedSingleVoucher,
        VOUCHER: resolvedSingleVoucher,
        desconto: mergedSaleData.DESCONTO,
        DESCONTO: mergedSaleData.DESCONTO,
        descontoVoucher: mergedSaleData.DESCONTO_VOUCHER,
        DESCONTO_VOUCHER: mergedSaleData.DESCONTO_VOUCHER,
        descontoTipo: singleDescontoTipo,
        TIPO_DESCONTO: singleDescontoTipo,
        isCortesia: mergedSaleData.isCortesia,
        CORTESIA: mergedSaleData.CORTESIA,
        observacoes: singleObs,
        OBSERVACOES: singleObs,
        itens: mergedSaleData.itens,
        ITENS_JSON: mergedSaleData.ITENS_JSON
      } : prev);

      // 🛡️ Sincronizar o número da OS, armação e lente diretamente no cadastro do cliente (CLIENTES_CADASTRADOS)
      if (onUpdateRow && savedClientForOS && Array.isArray(clientsData) && clientsData.length > 0) {
        const targetClient = clientsData.find(c => isSameClient(c, savedClientForOS));
        if (targetClient) {
          const updatedClient = {
            ...targetClient,
            numeroOS: singleData.numeroOS,
            'OS DA VENDA': singleData.numeroOS,
            'OS': singleData.numeroOS,
            'VENDA_OS': singleData.numeroOS,
            'Marca de Lente': singleData.lente || targetClient['Marca de Lente'] || '',
            'Modelo de Armação': singleData.armacao || targetClient['Modelo de Armação'] || '',
            'valorTotal': singleData.valorTotal || targetClient['valorTotal'] || '',
            'valorEntrada': singleData.valorEntrada || targetClient['valorEntrada'] || '',
            'restante': singleData.restante || targetClient['restante'] || '',
            'formasPagamento': mergedSaleData.FORMAS_PAGAMENTO || targetClient['formasPagamento'] || '',
            ...(mergedSaleData.RECEITA_FOTO && (JSON.stringify(targetClient).length + String(mergedSaleData.RECEITA_FOTO).length) < 920 * 1024 ? {
              'Foto da Receita': mergedSaleData.RECEITA_FOTO,
              'RECEITA_FOTO': '',
              'FOTO_RECEITA': ''
            } : {})
          };
          onUpdateRow('CLIENTES_CADASTRADOS', targetClient, updatedClient).catch(() => {});
        }
      }

      // 🛡️ Sincronizar todos os dados da OS (data, nº OS, valor, formaPagamento, paymentSplits, cortesia, loja e detalhes) no FLUXO_CAIXA
      if (completedSale?.id && onUpdateRow && Array.isArray(cashMovements)) {
        try {
          const oldSaleOSNum = completedSale?.['OS DA VENDA'] || completedSale?.['OS'] || completedSale?.numeroOS || '';
          const matchingMovements = cashMovements.filter(m =>
            isCashMovementMatchingOS(m, {
              saleId: completedSale.id,
              oldOSNum: oldSaleOSNum,
              newOSNum: singleData.numeroOS
            })
          );
          if (matchingMovements.length > 0) {
            if ((resolvedFin.isFreeOrder || resolvedFin.entrada <= 0) && onDeleteRow) {
              for (const movToDel of matchingMovements) {
                await withTimeout(onDeleteRow('FLUXO_CAIXA', movToDel), 1500).catch(() => {});
              }
            } else {
              const syncedMov = buildSyncedCashMovementFromSale(
                {
                  ...mergedSaleData,
                  id: mergedSaleData.id || completedSale.id,
                  DATA: singleSaleDate,
                  'DATA  DA VENDA': singleSaleDate,
                  dataHora: singleSaleIso,
                  timestamp: singleSaleTimestamp,
                  DATA_HORA: singleSaleDataHoraFmt,
                  hora: singleSaleHoraFmt,
                  HORA: singleSaleHoraFmt,
                  UNIDADE: resolvedSingleUnit,
                  CIDADE: resolvedSingleUnit,
                  LOJA: resolvedSingleUnit,
                  CLIENTE: clientName
                },
                matchingMovements[0]
              );
              await withTimeout(onUpdateRow('FLUXO_CAIXA', matchingMovements[0], syncedMov), 2000);
              if (matchingMovements.length > 1 && onDeleteRow) {
                for (const extraMov of matchingMovements.slice(1)) {
                  await withTimeout(onDeleteRow('FLUXO_CAIXA', extraMov), 1500).catch(() => {});
                }
              }
            }
          } else if (matchingMovements.length === 0 && onAddRow && !resolvedFin.isFreeOrder && resolvedFin.entrada > 0) {
            const newCashMov = buildSyncedCashMovementFromSale({
              ...mergedSaleData,
              id: mergedSaleData.id || completedSale.id,
              DATA: singleSaleDate,
              'DATA  DA VENDA': singleSaleDate,
              dataHora: singleSaleIso,
              timestamp: singleSaleTimestamp,
              DATA_HORA: singleSaleDataHoraFmt,
              hora: singleSaleHoraFmt,
              HORA: singleSaleHoraFmt,
              UNIDADE: resolvedSingleUnit,
              CIDADE: resolvedSingleUnit,
              LOJA: resolvedSingleUnit,
              CLIENTE: clientName
            }, null);
            if (newCashMov && newCashMov.valor > 0) {
              await withTimeout(onAddRow('FLUXO_CAIXA', newCashMov), 2000);
            }
          }
        } catch (syncFcErr) {
          console.warn('Aviso ao sincronizar FLUXO_CAIXA com a OS:', syncFcErr);
        }
      }

      // Atualiza o número de OS real no histórico do voucher (mesmo se a OS foi alterada em relação ao número pré-gerado no PDV)
      // e contabiliza vouchers que foram aplicados diretamente dentro do OSGeneratorModal
      if (onUpdateRow) {
        const preGenOSNum = String(completedSale?.['OS DA VENDA'] || completedSale?.['OS'] || completedSale?.numeroOS || '').trim();
        const checkoutVouchers = Array.isArray(completedSale?.vouchers) ? completedSale.vouchers : [];

        if (checkoutVouchers.length > 0) {
          for (const v of checkoutVouchers) {
            try {
              const currentV = (data?.['VOUCHERS'] || data?.VOUCHERS || []).find(voucher =>
                (v.id && voucher.id === v.id) ||
                (v.CODIGO && String(voucher.CODIGO).toUpperCase() === String(v.CODIGO).toUpperCase())
              ) || v;
              const cleanV = sanitizeVoucherForFirestore(currentV);
              const rawH = cleanV.HISTORICO_USO || cleanV.usos_json || cleanV.historico_uso || v.HISTORICO_USO || v.usos_json;
              let hist = typeof rawH === 'string' ? JSON.parse(rawH) : (Array.isArray(rawH) ? rawH : []);
              if (Array.isArray(hist) && hist.length > 0) {
                const isReplaceableOS = (entryOs) => !entryOs || entryOs === 'PDV' || (preGenOSNum && String(entryOs).trim().toUpperCase() === preGenOSNum.toUpperCase());
                const targetEntry = [...hist].reverse().find(entry =>
                  entry &&
                  (!v.sequentialCode || entry.codigoGerado === v.sequentialCode) &&
                  (!clientName || String(entry.cliente || '').trim().toLowerCase() === String(clientName).trim().toLowerCase())
                ) || [...hist].reverse().find(entry =>
                  entry && isReplaceableOS(entry.os) &&
                  (!clientName || String(entry.cliente || '').trim().toLowerCase() === String(clientName).trim().toLowerCase())
                );
                if (targetEntry && String(targetEntry.os || '').trim() !== String(singleData.numeroOS || '').trim()) {
                  targetEntry.os = singleData.numeroOS;
                  if (!targetEntry.codigoGerado && v.sequentialCode) {
                    targetEntry.codigoGerado = v.sequentialCode;
                    targetEntry.codigoUtilizado = v.sequentialCode;
                  }
                  await withTimeout(onUpdateRow('VOUCHERS', currentV, {
                    ...cleanV,
                    HISTORICO_USO: JSON.stringify(hist),
                    historico_uso: JSON.stringify(hist),
                    usos_json: JSON.stringify(hist)
                  }), 2000);
                }
              }
            } catch (e) {}
          }
        } else if (singleData.voucher || singleData.VOUCHER) {
          // Voucher aplicado diretamente no modal da OS (não estava no carrinho do PDV)
          try {
            const modalVoucherCode = String(singleData.voucher || singleData.VOUCHER).trim();
            const liveVList = data?.['VOUCHERS'] || data?.VOUCHERS || [];
            const matchedV = findMatchingVoucher(modalVoucherCode, liveVList, resolvedSingleUnit);
            if (matchedV) {
              const cleanV = sanitizeVoucherForFirestore(matchedV);
              const rawH = cleanV.HISTORICO_USO || cleanV.usos_json || cleanV.historico_uso;
              let hist = [];
              try { hist = typeof rawH === 'string' ? JSON.parse(rawH) : (Array.isArray(rawH) ? rawH : []); } catch {}
              if (!Array.isArray(hist)) hist = [];
              const alreadyLogged = hist.some(entry =>
                entry && (
                  (entry.os && String(entry.os).trim().toUpperCase() === String(singleData.numeroOS || '').trim().toUpperCase()) ||
                  (entry.codigoGerado && String(entry.codigoGerado).trim().toUpperCase() === modalVoucherCode.toUpperCase())
                )
              );
              if (!alreadyLogged) {
                const currentUsed = parseInt(cleanV.QUANTIDADE_USADA || cleanV.quantidade_usada || 0, 10);
                const totalQtd = parseInt(cleanV.QUANTIDADE_TOTAL || cleanV.quantidade_total || 0, 10);
                const nextUsed = currentUsed + 1;
                const isEsgotado = totalQtd > 0 && nextUsed >= totalQtd;
                const updatedHist = [...hist, {
                  cliente: clientName,
                  cpf: clientCpf,
                  loja: resolvedSingleUnit,
                  dataHora: singleSaleDataHoraFmt,
                  os: singleData.numeroOS,
                  codigoGerado: modalVoucherCode,
                  codigoUtilizado: modalVoucherCode,
                  numeroSequencial: nextUsed,
                  valorDesconto: cleanVal(singleData.descontoVoucher || singleData.DESCONTO_VOUCHER || 0)
                }];
                await withTimeout(onUpdateRow('VOUCHERS', matchedV, {
                  ...cleanV,
                  QUANTIDADE_USADA: nextUsed,
                  quantidade_usada: nextUsed,
                  STATUS: isEsgotado ? 'Esgotado' : (cleanV.STATUS || cleanV.status || 'Ativo'),
                  status: isEsgotado ? 'Esgotado' : (cleanV.STATUS || cleanV.status || 'Ativo'),
                  HISTORICO_USO: JSON.stringify(updatedHist),
                  historico_uso: JSON.stringify(updatedHist),
                  usos_json: JSON.stringify(updatedHist)
                }), 2000);
              }
            }
          } catch (e) {}
        }
      }

      // 🛡️ Registrar, atualizar ou purgar parcelas geradas de Boleto da OS em CONTAS_RECEBER evitando duplicações
      {
        const existingReceber = data?.['CONTAS_RECEBER'] || [];
        const normOS = String(singleData.numeroOS || '').replace(/^#/, '').trim();
        const oldSaleOS = String(completedSale?.['OS DA VENDA'] || completedSale?.['OS'] || completedSale?.numeroOS || '').replace(/^#/, '').trim();
        const toIsoDueStr = (v) => {
          const s = String(v || '').trim();
          if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
          if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
            const [dd, mm, yy] = s.split('/');
            return `${yy}-${mm}-${dd}`;
          }
          return s;
        };
        const linkedPendingReceber = existingReceber.filter(r => {
          const st = String(r?.STATUS || '').trim().toLowerCase();
          if (st === 'recebido' || st === 'pago') return false;
          const rOS = String(r.VENDA_OS || r.OS || '').replace(/^#/, '').trim();
          return (normOS && rOS === normOS) || (oldSaleOS && rOS === oldSaleOS);
        });

        if ((!singleData.parcelas || singleData.parcelas.length === 0 || resolvedFin.isFreeOrder) && linkedPendingReceber.length > 0 && onDeleteRow) {
          for (const staleInv of linkedPendingReceber) {
            await withTimeout(onDeleteRow('CONTAS_RECEBER', staleInv), 2000).catch(() => {});
          }
        } else if (singleData.parcelas && singleData.parcelas.length > 0 && (onAddBatch || onAddRow || onUpdateRow)) {
          const singleBoletoItems = [];
          const matchedIds = new Set();
          for (const p of singleData.parcelas) {
            const numP = p.numero || 1;
            const totP = p.totalParcelas || singleData.parcelas.length;
            const dueIso = toIsoDueStr(p.vencimento);
            const valStr = typeof p.valor === 'number' ? p.valor.toFixed(2).replace('.', ',') : String(p.valor || '0,00');

            // Localiza se já existe parcela desta mesma venda/cliente com mesmo número/vencimento
            const matchingExisting = existingReceber.find(r => {
              if (matchedIds.has(r.id || r)) return false;
              const rOS = String(r.VENDA_OS || r.OS || '').replace(/^#/, '').trim();
              const rDoc = String(r.DOCUMENTO || '').toLowerCase();
              const rCli = String(r.CLIENTE || r.PAGADOR || r['NOME CLIENTE'] || '').trim().toLowerCase();
              const sameCli = rCli === String(clientName).trim().toLowerCase() || rCli === String(resolvedPagadorNome || '').trim().toLowerCase();
              const rDueIso = toIsoDueStr(r.DATA_VENCIMENTO || r.VENCIMENTO);
              const sameParcel = hasParcelRatio(rDoc, numP, totP) || (dueIso && rDueIso === dueIso);
              return sameCli && sameParcel && (!rOS || rOS === 'PDV' || rOS === normOS || (oldSaleOS && rOS === oldSaleOS) || (r.CLIENTE_ID && r.CLIENTE_ID === clientId));
            });

            if (matchingExisting) {
              matchedIds.add(matchingExisting.id || matchingExisting);
              if (onUpdateRow) {
                const updatedExisting = {
                  ...matchingExisting,
                  'CLIENTE': resolvedPagadorNome || clientName,
                  'NOME CLIENTE': resolvedPagadorNome || clientName,
                  'NOME': resolvedPagadorNome || clientName,
                  'PAGADOR': resolvedPagadorNome || clientName,
                  'PAGADOR_NOME': resolvedPagadorNome || clientName,
                  'PAGADOR_CPF': resolvedPagadorCpf || clientCpf,
                  'CLIENTE_CPF': resolvedPagadorCpf || clientCpf,
                  'CPF': resolvedPagadorCpf || clientCpf,
                  'PAGADOR_TIPO': isRespTitular ? 'Responsável' : 'Cliente',
                  'TITULAR_PARCELA': resolvedPagadorNome || clientName,
                  'TITULAR_TIPO': isRespTitular ? 'responsavel' : 'cliente',
                  'VALOR': valStr,
                  'DATA_VENCIMENTO': dueIso,
                  'DATA VENCIMENTO': dueIso,
                  'VENCIMENTO': dueIso,
                  'CIDADE': resolvedSingleUnit,
                  'LOJA': resolvedSingleUnit,
                  'UNIDADE': resolvedSingleUnit,
                  'VENDA_OS': normOS,
                  'OS': normOS,
                  'DOCUMENTO': `BOLETO ${numP}/${totP} - OS ${normOS || 'PDV'}`,
                  'DESCRICAO': `OS #${normOS || 'PDV'} - Parcela ${numP}/${totP} (${mergedSaleData.PRODUTO || fallbackCartDetails || 'Óculos'})`
                };
                await withTimeout(onUpdateRow('CONTAS_RECEBER', matchingExisting, updatedExisting), 2000).catch(() => {});
              }
            } else {
              singleBoletoItems.push({
                'CLIENTE_ID': clientId,
                'CLIENTE_CPF': resolvedPagadorCpf || clientCpf,
                'CPF': resolvedPagadorCpf || clientCpf,
                'CLIENTE': resolvedPagadorNome || clientName,
                'NOME CLIENTE': resolvedPagadorNome || clientName,
                'NOME': resolvedPagadorNome || clientName,
                'PAGADOR': resolvedPagadorNome || clientName,
                'PAGADOR_NOME': resolvedPagadorNome || clientName,
                'PAGADOR_CPF': resolvedPagadorCpf || clientCpf,
                'PAGADOR_TIPO': isRespTitular ? 'Responsável' : 'Cliente',
                'TITULAR_PARCELA': resolvedPagadorNome || clientName,
                'TITULAR_TIPO': isRespTitular ? 'responsavel' : 'cliente',
                'RESPONSAVEL_NOME': effectiveRespName || '',
                'RESPONSAVEL_CPF': effectiveRespCpf || '',
                'Responsável CPF': effectiveRespCpf || '',
                'responsavelCpf': effectiveRespCpf || '',
                'Responsável Legal': effectiveRespName || '',
                'Responsável Nome': effectiveRespName || '',
                'PACIENTE': singleData.nomePessoa || singleData.PACIENTE || clientName,
                'NOME_BENEFICIARIO': singleData.nomePessoa || singleData.NOME_BENEFICIARIO || clientName,
                'DOCUMENTO': `BOLETO ${numP}/${totP} - OS ${normOS || 'PDV'}`,
                'VALOR': valStr,
                'DATA_VENCIMENTO': dueIso,
                'DATA VENCIMENTO': dueIso,
                'VENCIMENTO': dueIso,
                'STATUS': 'Pendente',
                'CIDADE': resolvedSingleUnit,
                'LOJA': resolvedSingleUnit,
                'UNIDADE': resolvedSingleUnit,
                'MEIO_PAGAMENTO': 'Boleto',
                'VENDA_OS': normOS,
                'OS': normOS,
                'DESCRICAO': `OS #${normOS || 'PDV'} - Parcela ${numP}/${totP} (${mergedSaleData.PRODUTO || fallbackCartDetails || 'Óculos'})`,
                'DATA_CADASTRO': singleSaleDate || todayStr
              });
            }
          }
          // Remove parcelas pendentes excedentes caso o número de parcelas tenha diminuído no modal
          if (onDeleteRow) {
            for (const staleInv of linkedPendingReceber) {
              if (!matchedIds.has(staleInv.id || staleInv)) {
                await withTimeout(onDeleteRow('CONTAS_RECEBER', staleInv), 2000).catch(() => {});
              }
            }
          }
          if (singleBoletoItems.length > 0) {
            try {
              if (onAddBatch) await withTimeout(onAddBatch('CONTAS_RECEBER', singleBoletoItems), 3000);
              else if (onAddRow) {
                for (const it of singleBoletoItems) await withTimeout(onAddRow('CONTAS_RECEBER', it), 2000);
              }
            } catch (e) {
              console.warn('Aviso ao registrar parcelas de OS em CONTAS_RECEBER:', e);
            }
          }
        }
      }

      setCashVoucherPrintData(null);
      setCashClosingPdfData(null);
      setCashContabilSheetData(null);
      setReceiptPrintData(null);
      const nextSinglePrintData = {
        ...singleData,
        valorTotal: resolvedFin.totalFmt,
        valorEntrada: resolvedFin.entradaFmt,
        restante: resolvedFin.restanteFmt,
        'VALOR TOTAL': resolvedFin.totalFmt,
        'VALOR ENTRADA': resolvedFin.entradaFmt,
        'RESTANTE': resolvedFin.restanteFmt,
        FORMA_ENTRADA: resolvedFormaEntrada,
        formaPagamentoEntrada: resolvedFormaEntrada,
        FORMA_RESTANTE: resolvedFormaRestante,
        formaPagamentoRestante: resolvedFormaRestante,
        FORMAS_PAGAMENTO: singleFormasTexto,
        formasPagamento: singleFormasTexto,
        parcelas: resolvedSingleParcelas,
        voucher: resolvedSingleVoucher,
        VOUCHER: resolvedSingleVoucher,
        voucherRemoved: resolvedSingleVoucherRemoved,
        DESCONTO_VOUCHER: mergedSaleData.DESCONTO_VOUCHER,
        descontoVoucher: mergedSaleData.descontoVoucher,
        DESCONTO: mergedSaleData.DESCONTO,
        desconto: mergedSaleData.desconto,
        TIPO_DESCONTO: singleDescontoTipo,
        descontoTipo: singleDescontoTipo,
        isCortesia: mergedSaleData.isCortesia,
        CORTESIA: mergedSaleData.CORTESIA,
        trocoTotal: singleTroco,
        TROCO: singleTroco,
        itens: mergedSaleData.itens,
        DATA_EDICAO: mergedSaleData.DATA_EDICAO || '',
        raw: mergedSaleData
      };
      lastSavedOSPrintDataRef.current = nextSinglePrintData;
      setOsPrintData(nextSinglePrintData);
      setIsOSModalOpen(false);

      setTimeout(() => {
        window.print();
      }, 400);
      return;
    }

    // ─── FLUXO MULTI-OS COM FATURAMENTO / COBRANÇA UNIFICADA NO CLIENTE ───
    const rawPrimaryOS = osList[0];
    const saleId = completedSale?.id || `venda_${Date.now()}`;
    const city = normalizeStoreCity(
      rawPrimaryOS.selectedCity ||
      rawPrimaryOS.unidade ||
      osGeneratedData?.selectedCity ||
      osGeneratedData?.unidade ||
      completedSale?.selectedCity ||
      completedSale?.UNIDADE ||
      completedSale?.LOJA ||
      selectedPOSCity ||
      userFixedCity,
      'Cajati'
    );
    const enforcedMultiList = osList.map((o, idx) => {
      const unitItem = normalizeStoreCity(o.selectedCity || o.unidade || city, city);
      const safeNum = enforceCityOSPrefix(o.numeroOS, unitItem, salesData, { osIndex: idx + 1, totalOS: osList.length });
      return { ...o, numeroOS: safeNum, selectedCity: unitItem, unidade: unitItem };
    });
    const allLinkedOSNumbers = enforcedMultiList.map(o => o.numeroOS);
    const primaryOS = enforcedMultiList[0];

    const primarySaleDate = primaryOS.dataVenda || completedSale?.['DATA  DA VENDA'] || completedSale?.['DATA'] || todayStr;
    const multiSaleIso = primaryOS.dataHora || osGeneratedData?.dataHora || completedSale?.dataHora || new Date().toISOString();
    const multiSaleTimestamp = primaryOS.timestamp || osGeneratedData?.timestamp || completedSale?.timestamp || new Date(multiSaleIso).getTime();
    const multiSaleDataHoraFmt = primaryOS.DATA_HORA || osGeneratedData?.DATA_HORA || completedSale?.DATA_HORA || new Date(multiSaleIso).toLocaleString('pt-BR');
    const multiSaleHoraFmt = primaryOS.HORA || primaryOS.hora || osGeneratedData?.HORA || completedSale?.HORA || completedSale?.hora || new Date(multiSaleIso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const multiFormaEntrada = osGeneratedData.formaPagamentoEntrada || osGeneratedData.FORMA_ENTRADA || primaryOS.formaPagamentoEntrada || primaryOS.FORMA_ENTRADA || completedSale?.['FORMA_ENTRADA'] || '';
    const multiFormaRestante = osGeneratedData.formaPagamentoRestante || osGeneratedData.FORMA_RESTANTE || primaryOS.formaPagamentoRestante || primaryOS.FORMA_RESTANTE || completedSale?.['FORMA_RESTANTE'] || '';
    const resolvedMultiFin = resolveOSFinancials(osGeneratedData || primaryOS, completedSale);
    const resolvedMultiParcelas = (primaryOS.parcelas && primaryOS.parcelas.length > 0)
      ? primaryOS.parcelas
      : (Array.isArray(osGeneratedData?.parcelas) ? osGeneratedData.parcelas : (savedClientForOS?.parcelas || completedSale?.parcelas || []));
    const resolvedMultiVoucherRemoved = Boolean(osGeneratedData?.voucherRemoved || primaryOS.voucherRemoved);
    const resolvedMultiVoucher = (resolvedMultiVoucherRemoved || resolvedMultiFin.isCortesia)
      ? ''
      : (osGeneratedData?.voucher !== undefined ? String(osGeneratedData.voucher || '') : (osGeneratedData?.VOUCHER || primaryOS.voucher || primaryOS.VOUCHER || completedSale?.VOUCHER || completedSale?.voucher || ''));
    const resolvedMultiPayments = Array.isArray(osGeneratedData?.pagamentosLista) && osGeneratedData.pagamentosLista.length > 0
      ? osGeneratedData.pagamentosLista
      : (Array.isArray(osGeneratedData?.payments) && osGeneratedData.payments.length > 0 ? osGeneratedData.payments : (completedSale?.pagamentosLista || []));
    const multiFormasTexto = resolvedMultiFin.isCortesia
      ? '🎁 Cortesia (100% Desconto)'
      : (osGeneratedData.formasPagamento || primaryOS.formasPagamento || completedSale?.['FORMAS_PAGAMENTO'] || completedSale?.['FORMA_PAGTO'] || '');
    const multiDescontoTipo = resolvedMultiFin.isCortesia
      ? 'CORTESIA'
      : (osGeneratedData?.descontoTipo || osGeneratedData?.tipo_desconto || osGeneratedData?.TIPO_DESCONTO || completedSale?.TIPO_DESCONTO || completedSale?.descontoTipo || '');
    const multiTroco = resolvedMultiFin.isCortesia
      ? 0
      : (osGeneratedData?.trocoTotal !== undefined ? cleanVal(osGeneratedData.trocoTotal) : resolvedMultiPayments.reduce((acc, p) => acc + (cleanVal(p?.troco) || 0), 0));
    const hasAnyBoletoMulti = resolvedMultiParcelas.length > 0 || resolvedMultiPayments.some(p => {
      const m = String(p?.metodo || p?.method || '').toLowerCase();
      return m === 'boleto' || m === 'carne';
    }) || /boleto|carn[eê]/i.test(String(multiFormasTexto || ''));
    const resolvedMultiBoletoTitular = hasAnyBoletoMulti
      ? (primaryOS.boletoTitularTipo || osGeneratedData?.boletoTitularTipo || completedSale?.BOLETO_TITULAR_TIPO || boletoTitularType || 'cliente')
      : '';
    const isMultiRespTitular = hasAnyBoletoMulti && resolvedMultiBoletoTitular === 'responsavel' && Boolean(effectiveRespName);
    const resolvedMultiPagadorNome = hasAnyBoletoMulti
      ? (primaryOS.boletoPagadorNome || osGeneratedData?.boletoPagadorNome || (isMultiRespTitular ? effectiveRespName : clientName))
      : '';
    const resolvedMultiPagadorCpf = hasAnyBoletoMulti
      ? (primaryOS.boletoPagadorCpf || osGeneratedData?.boletoPagadorCpf || (isMultiRespTitular ? effectiveRespCpf : clientCpf))
      : '';
    const primaryOrderItens = buildOrderItems(primaryOS, 0, true);
    const primaryCor = primaryOS.cor !== undefined ? String(primaryOS.cor || '') : (completedSale?.COR || completedSale?.cor || fallbackArmacaoCor || '');
    const primaryTrat = primaryOS.tratamento !== undefined ? String(primaryOS.tratamento || '') : (completedSale?.TRATAMENTO || completedSale?.tratamento || fallbackLenteTratamento || '');
    const primaryMat = primaryOS.material !== undefined ? String(primaryOS.material || '') : (completedSale?.MATERIAL || completedSale?.material || fallbackLenteMaterial || '');
    const primaryRef = primaryOS.referenciaSku !== undefined ? String(primaryOS.referenciaSku || '') : (completedSale?.REFERENCIA_SKU || completedSale?.referenciaSku || fallbackArmacaoRef || '');
    const primaryDetalhes = primaryOS.detalhes !== undefined ? String(primaryOS.detalhes || '') : (completedSale?.DETALHES || completedSale?.detalhes || fallbackCartDetails || '');
    const primaryObs = primaryOS.observacoes !== undefined ? String(primaryOS.observacoes || '') : (completedSale?.OBSERVACOES || completedSale?.observacoes || '');
    const primaryEditedSpecs = Boolean(
      String(primaryOS.armacao || '').trim().toLowerCase() !== String(fallbackArmacao?.nome || '').trim().toLowerCase() ||
      String(primaryOS.lente || '').trim().toLowerCase() !== String(fallbackLente?.nome || '').trim().toLowerCase() ||
      primaryCor !== fallbackArmacaoCor ||
      primaryTrat !== fallbackLenteTratamento ||
      primaryMat !== fallbackLenteMaterial ||
      primaryRef !== fallbackArmacaoRef ||
      primaryDetalhes !== fallbackCartDetails
    );
    const multiEditStamp = primaryEditedSpecs ? new Date().toISOString() : (completedSale?.DATA_EDICAO || '');

    // 1. Atualizar a Venda Principal / OS #1
    const mergedPrimarySaleData = {
      ...(completedSale || {}),
      id: saleId,
      saleId: saleId,
      'CLIENTE_ID': clientId,
      'CLIENTE_CPF': clientCpf,
      'CPF': clientCpf,
      'VOUCHER': resolvedMultiVoucher,
      'voucher': resolvedMultiVoucher,
      'voucherRemoved': resolvedMultiVoucherRemoved,
      'SUBTOTAL': resolvedMultiFin.subtotal ?? osGeneratedData?.SUBTOTAL ?? osGeneratedData?.subtotal ?? completedSale?.SUBTOTAL ?? 0,
      'subtotal': resolvedMultiFin.subtotal ?? osGeneratedData?.subtotal ?? osGeneratedData?.SUBTOTAL ?? completedSale?.subtotal ?? 0,
      'DESCONTO': resolvedMultiFin.desconto ?? osGeneratedData?.DESCONTO ?? osGeneratedData?.desconto ?? completedSale?.DESCONTO ?? 0,
      'desconto': resolvedMultiFin.desconto ?? osGeneratedData?.desconto ?? osGeneratedData?.DESCONTO ?? completedSale?.desconto ?? 0,
      'DESCONTO_VOUCHER': (resolvedMultiVoucherRemoved || resolvedMultiFin.isCortesia) ? 0 : (resolvedMultiFin.descontoVoucher ?? osGeneratedData?.DESCONTO_VOUCHER ?? osGeneratedData?.descontoVoucher ?? completedSale?.DESCONTO_VOUCHER ?? 0),
      'descontoVoucher': (resolvedMultiVoucherRemoved || resolvedMultiFin.isCortesia) ? 0 : (resolvedMultiFin.descontoVoucher ?? osGeneratedData?.descontoVoucher ?? osGeneratedData?.DESCONTO_VOUCHER ?? completedSale?.descontoVoucher ?? 0),
      'DESCONTO_PERCENTUAL': resolvedMultiFin.descontoPercentual ?? osGeneratedData?.DESCONTO_PERCENTUAL ?? osGeneratedData?.descontoPercentual ?? completedSale?.DESCONTO_PERCENTUAL ?? 0,
      'descontoPercentual': resolvedMultiFin.descontoPercentual ?? osGeneratedData?.descontoPercentual ?? osGeneratedData?.DESCONTO_PERCENTUAL ?? completedSale?.descontoPercentual ?? 0,
      'TIPO_DESCONTO': multiDescontoTipo,
      'tipo_desconto': multiDescontoTipo,
      'descontoTipo': multiDescontoTipo,
      'isCortesia': Boolean(resolvedMultiFin.isCortesia || osGeneratedData?.isCortesia || osGeneratedData?.CORTESIA),
      'CORTESIA': Boolean(resolvedMultiFin.isCortesia || osGeneratedData?.isCortesia || osGeneratedData?.CORTESIA),
      'payments': resolvedMultiPayments,
      'pagamentosLista': resolvedMultiPayments,
      'pagamentos_json': JSON.stringify(resolvedMultiPayments),
      'trocoTotal': multiTroco,
      'TROCO': multiTroco,
      'DATA': primarySaleDate,
      'DATA  DA VENDA': primarySaleDate,
      'DATA DA VENDA': primarySaleDate,
      'DATA_VENDA': primarySaleDate,
      'Data da Venda': primarySaleDate,
      'data_venda': primarySaleDate,
      'dataVenda': primarySaleDate,
      'dataHora': multiSaleIso,
      'timestamp': multiSaleTimestamp,
      'DATA_HORA': multiSaleDataHoraFmt,
      'HORA': multiSaleHoraFmt,
      'hora': multiSaleHoraFmt,
      'OS DA VENDA': primaryOS.numeroOS,
      'OS': primaryOS.numeroOS,
      'VENDA_OS': primaryOS.numeroOS,
      'OS da COMPRA': primaryOS.numeroOS,
      'OS da VENDA': primaryOS.numeroOS,
      'Nº DA OS': primaryOS.numeroOS,
      'Num OS': primaryOS.numeroOS,
      'numeroOS': primaryOS.numeroOS,
      'osNumber': primaryOS.numeroOS,
      'osNumero': primaryOS.numeroOS,
      isMultiOS: true,
      multiOSCount: osList.length,
      totalOS: osList.length,
      osIndex: 1,
      osLabel: primaryOS.label || 'Óculos 1',
      allLinkedOS: allLinkedOSNumbers,
      PRODUTO: [primaryOS.armacao, primaryOS.lente].filter(Boolean).join(' + ') || (primaryOrderItens.map(i => i.nome).filter(Boolean).join(' + ')) || completedSale?.PRODUTO || 'Óculos 1',
      LENTE: primaryOS.lente || '',
      ARMAÇÃO: primaryOS.armacao || '',
      LABORATORIO: primaryOS.laboratorio || '',
      'VALOR TOTAL': resolvedMultiFin.totalFmt,
      'VALOR DA VENDA': resolvedMultiFin.totalFmt,
      'VALOR': resolvedMultiFin.totalFmt,
      'VALOR ENTRADA': resolvedMultiFin.entradaFmt,
      'SINAL': resolvedMultiFin.entradaFmt,
      'RESTANTE': resolvedMultiFin.restanteFmt,
      'valorTotal': resolvedMultiFin.totalFmt,
      'valorEntrada': resolvedMultiFin.entradaFmt,
      'restante': resolvedMultiFin.restanteFmt,
      'FORMAS_PAGAMENTO': multiFormasTexto,
      'FORMA_PAGTO': multiFormasTexto,
      'MEIO_PAGAMENTO': multiFormasTexto,
      'formaPagamento': multiFormasTexto,
      'FORMA_ENTRADA': multiFormaEntrada,
      'formaPagamentoEntrada': multiFormaEntrada,
      'FORMA_RESTANTE': multiFormaRestante,
      'formaPagamentoRestante': multiFormaRestante,
      'SITUAÇÃO': 'Aguardando Confirmação',
      'STATUS_OS': 'Aguardando Confirmação',
      'PAGAMENTO_CONFERIDO': 'Não',
      'DUPLICATAS_GERADAS': false,
      'FINANCEIRO_UNIFICADO': true,
      'COBRANCA_UNICA': true,
      'parcelas': resolvedMultiParcelas,
      'PARCELAS_JSON': JSON.stringify(resolvedMultiParcelas),
      'itens': primaryOrderItens.length > 0 ? primaryOrderItens : (completedSale?.itens || cart || []),
      'ITENS_JSON': JSON.stringify(primaryOrderItens.length > 0 ? primaryOrderItens : (completedSale?.itens || cart || [])),
      ...(multiEditStamp ? { 'DATA_EDICAO': multiEditStamp, 'FOI_AJUSTADA': primaryEditedSpecs || Boolean(completedSale?.FOI_AJUSTADA) } : {}),
      'DETALHES': primaryDetalhes,
      'detalhes': primaryDetalhes,
      'COR': primaryCor,
      'TRATAMENTO': primaryTrat,
      'MATERIAL': primaryMat,
      'REFERENCIA_SKU': primaryRef,
      'BOLETO_TITULAR_TIPO': resolvedMultiBoletoTitular,
      'boletoTitularTipo': resolvedMultiBoletoTitular,
      'BOLETO_PAGADOR_NOME': resolvedMultiPagadorNome,
      'boletoPagadorNome': resolvedMultiPagadorNome,
      'BOLETO_PAGADOR_CPF': resolvedMultiPagadorCpf,
      'boletoPagadorCpf': resolvedMultiPagadorCpf,
      'TITULAR_BOLETO': hasAnyBoletoMulti ? (isMultiRespTitular ? 'Responsável' : 'Cliente') : '',
      'titularBoleto': hasAnyBoletoMulti ? (isMultiRespTitular ? 'Responsável' : 'Cliente') : '',
      'PREVISAO_ENTREGA': primaryOS.dataEntrega || todayStr,
      'NOME CLIENTE': clientName,
      'CLIENTE': clientName,
      'NOME': clientName,
      'PACIENTE': primaryOS.nomePessoa || primaryOS.PACIENTE || primaryOS.NOME_BENEFICIARIO || clientName,
      'NOME_BENEFICIARIO': primaryOS.nomePessoa || primaryOS.NOME_BENEFICIARIO || primaryOS.PACIENTE || clientName,
      'CLIENTE_BENEFICIARIO': primaryOS.nomePessoa || primaryOS.CLIENTE_BENEFICIARIO || clientName,
      'nomePessoa': primaryOS.nomePessoa || clientName,
      'RESPONSAVEL_LEGAL_INADIMPLENTE': !!osGeneratedData.RESPONSAVEL_LEGAL_INADIMPLENTE,
      'RESPONSAVEL_LEGAL_DEBITO': osGeneratedData.RESPONSAVEL_LEGAL_DEBITO || 0,
      'RESPONSAVEL_LEGAL': effectiveRespName,
      'RESPONSAVEL_NOME': effectiveRespName,
      'RESPONSAVEL': effectiveRespName,
      'Responsável Nome': effectiveRespName,
      'Responsável Legal': effectiveRespName,
      'Responsável': effectiveRespName,
      'responsavelNome': effectiveRespName,
      'responsavel': effectiveRespName,
      'RESPONSAVEL_CPF': effectiveRespCpf,
      'Responsável CPF': effectiveRespCpf,
      'responsavelCpf': effectiveRespCpf,
      'PONTE_ARO': primaryOS.ponteAro || primaryOS.PONTE_ARO || completedSale?.PONTE_ARO || '',
      'DIAGONAL_MAIOR': primaryOS.diagonalMaior || primaryOS.DIAGONAL_MAIOR || completedSale?.DIAGONAL_MAIOR || '',
      'ALTURA_VERTICAL': primaryOS.alturaVertical || primaryOS.ALTURA_VERTICAL || completedSale?.ALTURA_VERTICAL || '',
      'PONTE': primaryOS.ponte || primaryOS.PONTE || completedSale?.PONTE || '',
      'ARO': primaryOS.aro || primaryOS.ARO || completedSale?.ARO || '',
      'ponteAro': primaryOS.ponteAro || primaryOS.PONTE_ARO || completedSale?.ponteAro || '',
      'diagonalMaior': primaryOS.diagonalMaior || primaryOS.DIAGONAL_MAIOR || completedSale?.diagonalMaior || '',
      'alturaVertical': primaryOS.alturaVertical || primaryOS.ALTURA_VERTICAL || completedSale?.alturaVertical || '',
      'ponte': primaryOS.ponte || primaryOS.PONTE || completedSale?.ponte || '',
      'aro': primaryOS.aro || primaryOS.ARO || completedSale?.aro || '',
      'TELEFONE': savedClientForOS['WhatsApp'] || savedClientForOS['TELEFONE'] || completedSale?.TELEFONE || '',
      'CIDADE': city,
      'LOJA': city,
      'UNIDADE': city,
      'cidade': city,
      'loja': city,
      'unidade': city,
      'selectedCity': city,
      'DIOPTRIA': `OD: ${primaryOS.odEsf || ''}/${primaryOS.odCil || ''} OE: ${primaryOS.oeEsf || ''}/${primaryOS.oeCil || ''} AD: ${primaryOS.adicao || ''}`,
      'OD_ESF': primaryOS.odEsf || '',
      'OD_CIL': primaryOS.odCil || '',
      'OD_EIXO': primaryOS.odEixo || '',
      'OD_DNP': primaryOS.odDnp || '',
      'OD_ALT': primaryOS.odAlt || '',
      'OD_DP': primaryOS.odDp || '',
      'OD_OPA': primaryOS.odOpa || '',
      'OE_ESF': primaryOS.oeEsf || '',
      'OE_CIL': primaryOS.oeCil || '',
      'OE_EIXO': primaryOS.oeEixo || '',
      'OE_DNP': primaryOS.oeDnp || '',
      'OE_ALT': primaryOS.oeAlt || '',
      'OD_PERTO_ESF': primaryOS.odPertoEsf || '',
      'OD_PERTO_CIL': primaryOS.odPertoCil || '',
      'OD_PERTO_EIXO': primaryOS.odPertoEixo || '',
      'OD_PERTO_DNP': primaryOS.odPertoDnp || '',
      'OD_PERTO_ALT': primaryOS.odPertoAlt || '',
      'OD_PERTO_DP': primaryOS.odPertoDp || '',
      'OD_PERTO_OPA': primaryOS.odPertoOpa || '',
      'OE_PERTO_ESF': primaryOS.oePertoEsf || '',
      'OE_PERTO_CIL': primaryOS.oePertoCil || '',
      'OE_PERTO_EIXO': primaryOS.oePertoEixo || '',
      'OE_PERTO_DNP': primaryOS.oePertoDnp || '',
      'OE_PERTO_ALT': primaryOS.oePertoAlt || '',
      'OE_PERTO_DP': primaryOS.oePertoDp || '',
      'OE_PERTO_OPA': primaryOS.oePertoOpa || '',
      'OE_DP': primaryOS.oeDp || '',
      'OE_OPA': primaryOS.oeOpa || '',
      'ADICAO': primaryOS.adicao || '',
      'MEDICO': primaryOS.medico || '',
      'RECEITA_FOTO': primaryOS.RECEITA_FOTO || primaryOS.fotoReceita || completedSale?.RECEITA_FOTO || savedClientForOS?.['Foto da Receita'] || savedClientForOS?.['RECEITA_FOTO'] || '',
      'FOTO_RECEITA': '',
      'Foto da Receita': '',
      'fotoReceita': '',
      'OBSERVACOES': primaryObs
    };

    // 2. Preparar as OSs complementares (Óculos 2, Óculos 3, etc.)
    const companionRows = enforcedMultiList.slice(1).map((secOS, idx) => {
      const secItens = buildOrderItems(secOS, idx + 1, false);
      const secUnit = normalizeStoreCity(secOS.selectedCity || secOS.unidade || city, city);
      return ({
      id: `${saleId}_os_${idx + 2}`,
      saleId: saleId,
      parentSaleId: saleId,
      isMultiOS: true,
      isSecondaryOS: true,
      multiOSCount: osList.length,
      totalOS: osList.length,
      osIndex: idx + 2,
      osLabel: secOS.label || `Óculos ${idx + 2}`,
      allLinkedOS: allLinkedOSNumbers,
      CLIENTE_ID: clientId,
      CLIENTE_CPF: clientCpf,
      CPF: clientCpf,
      'NOME CLIENTE': (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : clientName,
      CLIENTE: (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : clientName,
      NOME: (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : clientName,
      'TITULAR_NOME': clientName,
      'TITULAR_COMPRA': clientName,
      'COMPRADOR_NOME': clientName,
      PACIENTE: (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : ((secOS.PACIENTE && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.PACIENTE).trim())) ? secOS.PACIENTE : clientName),
      NOME_BENEFICIARIO: (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : ((secOS.NOME_BENEFICIARIO && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.NOME_BENEFICIARIO).trim())) ? secOS.NOME_BENEFICIARIO : clientName),
      CLIENTE_BENEFICIARIO: (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : clientName,
      nomePessoa: (secOS.nomePessoa && !/^benefici[aá]rio\s+[oó]culos/i.test(String(secOS.nomePessoa).trim())) ? secOS.nomePessoa : clientName,
      RESPONSAVEL_LEGAL_INADIMPLENTE: !!osGeneratedData.RESPONSAVEL_LEGAL_INADIMPLENTE,
      RESPONSAVEL_LEGAL_DEBITO: osGeneratedData.RESPONSAVEL_LEGAL_DEBITO || 0,
      TELEFONE: savedClientForOS['WhatsApp'] || savedClientForOS['TELEFONE'] || completedSale?.TELEFONE || '',
      CIDADE: secUnit,
      LOJA: secUnit,
      UNIDADE: secUnit,
      cidade: secUnit,
      loja: secUnit,
      unidade: secUnit,
      selectedCity: secUnit,
      VENDEDOR: completedSale?.VENDEDOR || currentUser?.username || 'Caixa',
      DATA: secOS.dataVenda || primarySaleDate || todayStr,
      'DATA  DA VENDA': secOS.dataVenda || primarySaleDate || todayStr,
      'DATA DA VENDA': secOS.dataVenda || primarySaleDate || todayStr,
      'DATA_VENDA': secOS.dataVenda || primarySaleDate || todayStr,
      'Data da Venda': secOS.dataVenda || primarySaleDate || todayStr,
      'data_venda': secOS.dataVenda || primarySaleDate || todayStr,
      'dataVenda': secOS.dataVenda || primarySaleDate || todayStr,
      dataHora: multiSaleIso,
      timestamp: multiSaleTimestamp,
      DATA_HORA: multiSaleDataHoraFmt,
      hora: multiSaleHoraFmt,
      HORA: multiSaleHoraFmt,
      'OS DA VENDA': secOS.numeroOS,
      'OS': secOS.numeroOS,
      'VENDA_OS': secOS.numeroOS,
      'OS da COMPRA': secOS.numeroOS,
      'OS da VENDA': secOS.numeroOS,
      'Nº DA OS': secOS.numeroOS,
      'Num OS': secOS.numeroOS,
      numeroOS: secOS.numeroOS,
      osNumber: secOS.numeroOS,
      osNumero: secOS.numeroOS,
      'itens': secItens,
      'ITENS_JSON': JSON.stringify(secItens),
      'DETALHES': secOS.detalhes !== undefined ? String(secOS.detalhes || '') : '',
      'detalhes': secOS.detalhes !== undefined ? String(secOS.detalhes || '') : '',
      'COR': secOS.cor || '',
      'TRATAMENTO': secOS.tratamento || '',
      'MATERIAL': secOS.material || '',
      'REFERENCIA_SKU': secOS.referenciaSku || '',
      'BOLETO_TITULAR_TIPO': '',
      'boletoTitularTipo': '',
      'BOLETO_PAGADOR_NOME': '',
      'boletoPagadorNome': '',
      'BOLETO_PAGADOR_CPF': '',
      'boletoPagadorCpf': '',
      'TITULAR_BOLETO': '',
      'titularBoleto': '',
      'RESPONSAVEL_LEGAL': effectiveRespName,
      'RESPONSAVEL_NOME': effectiveRespName,
      'RESPONSAVEL': effectiveRespName,
      'Responsável Nome': effectiveRespName,
      'Responsável Legal': effectiveRespName,
      'Responsável': effectiveRespName,
      'responsavelNome': effectiveRespName,
      'responsavel': effectiveRespName,
      'RESPONSAVEL_CPF': effectiveRespCpf,
      'Responsável CPF': effectiveRespCpf,
      'responsavelCpf': effectiveRespCpf,
      'PONTE_ARO': secOS.ponteAro || secOS.PONTE_ARO || '',
      'DIAGONAL_MAIOR': secOS.diagonalMaior || secOS.DIAGONAL_MAIOR || '',
      'ALTURA_VERTICAL': secOS.alturaVertical || secOS.ALTURA_VERTICAL || '',
      'PONTE': secOS.ponte || secOS.PONTE || '',
      'ARO': secOS.aro || secOS.ARO || '',
      'ponteAro': secOS.ponteAro || secOS.PONTE_ARO || '',
      'diagonalMaior': secOS.diagonalMaior || secOS.DIAGONAL_MAIOR || '',
      'alturaVertical': secOS.alturaVertical || secOS.ALTURA_VERTICAL || '',
      'ponte': secOS.ponte || secOS.PONTE || '',
      'aro': secOS.aro || secOS.ARO || '',
      STATUS_OS: 'Aguardando Confirmação',
      'SITUAÇÃO': 'Aguardando Confirmação',
      PRODUTO: [secOS.armacao, secOS.lente].filter(Boolean).join(' + ') || secOS.label || `Óculos ${idx + 2}`,
      LENTE: secOS.lente || '',
      ARMAÇÃO: secOS.armacao || '',
      LABORATORIO: secOS.laboratorio || '',
      OD_ESF: secOS.odEsf || '',
      OD_CIL: secOS.odCil || '',
      OD_EIXO: secOS.odEixo || '',
      OD_DNP: secOS.odDnp || '',
      OD_ALT: secOS.odAlt || '',
      OD_DP: secOS.odDp || '',
      OD_OPA: secOS.odOpa || '',
      OE_ESF: secOS.oeEsf || '',
      OE_CIL: secOS.oeCil || '',
      OE_EIXO: secOS.oeEixo || '',
      OE_DNP: secOS.oeDnp || '',
      OE_ALT: secOS.oeAlt || '',
      OD_PERTO_ESF: secOS.odPertoEsf || '',
      OD_PERTO_CIL: secOS.odPertoCil || '',
      OD_PERTO_EIXO: secOS.odPertoEixo || '',
      OD_PERTO_DNP: secOS.odPertoDnp || '',
      OD_PERTO_ALT: secOS.odPertoAlt || '',
      OD_PERTO_DP: secOS.odPertoDp || '',
      OD_PERTO_OPA: secOS.odPertoOpa || '',
      OE_PERTO_ESF: secOS.oePertoEsf || '',
      OE_PERTO_CIL: secOS.oePertoCil || '',
      OE_PERTO_EIXO: secOS.oePertoEixo || '',
      OE_PERTO_DNP: secOS.oePertoDnp || '',
      OE_PERTO_ALT: secOS.oePertoAlt || '',
      OE_PERTO_DP: secOS.oePertoDp || '',
      OE_PERTO_OPA: secOS.oePertoOpa || '',
      OE_DP: secOS.oeDp || '',
      OE_OPA: secOS.oeOpa || '',
      ADICAO: secOS.adicao || '',
      DIOPTRIA: `OD: ${secOS.odEsf || ''}/${secOS.odCil || ''} OE: ${secOS.oeEsf || ''}/${secOS.oeCil || ''} AD: ${secOS.adicao || ''}`,
      MEDICO: secOS.medico || '',
      RECEITA_FOTO: secOS.RECEITA_FOTO || secOS.fotoReceita || '',
      FOTO_RECEITA: '',
      'Foto da Receita': '',
      fotoReceita: '',
      OBSERVACOES: secOS.observacoes || '',
      PREVISAO_ENTREGA: secOS.dataEntrega || todayStr,
      // Faturamento e Cobrança Unificada (não duplica faturamento no Dashboard nem boleto)
      'VALOR TOTAL': '0,00',
      'VALOR DA VENDA': '0,00',
      'VALOR ENTRADA': '0,00',
      'SINAL': '0,00',
      'RESTANTE': '0,00',
      'VALOR_ITEM': secOS.valorTotal || '0,00',
      'FORMAS_PAGAMENTO': `Cobrança Unificada (Venda #${saleId})`,
      'FORMA_PAGTO': `Cobrança Unificada (Venda #${saleId})`,
      'MEIO_PAGAMENTO': `Cobrança Unificada (Venda #${saleId})`,
      'formaPagamento': `Cobrança Unificada (Venda #${saleId})`,
      'FORMA_ENTRADA': '',
      'FORMA_RESTANTE': '',
      'PAGAMENTO_CONFERIDO': 'Sim',
      'DUPLICATAS_GERADAS': true,
      'FINANCEIRO_UNIFICADO': true,
      'COBRANCA_UNICA': true
    });
    });

    const normPrimaryOS = String(primaryOS.numeroOS || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const existingPrimaryInList = Array.isArray(salesData) ? salesData.find(s => {
      if (!s) return false;
      if (completedSale?.id && s.id === completedSale.id) return true;
      const sOS = String(s['OS DA VENDA'] || s['OS'] || s['Nº DA OS'] || s.numeroOS || s.osNumber || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return sOS && normPrimaryOS && sOS === normPrimaryOS;
    }) : null;

    const targetPrimaryToUpdate = completedSale || existingPrimaryInList;

    if (targetPrimaryToUpdate && onUpdateRow) {
      await onUpdateRow(salesSheetName, targetPrimaryToUpdate, mergedPrimarySaleData);
    } else if (onAddSale) {
      await onAddSale(mergedPrimarySaleData);
    }

    // 🛡️ Sincronizar o número da OS, armação e lente diretamente no cadastro do cliente (CLIENTES_CADASTRADOS)
    if (onUpdateRow && savedClientForOS && Array.isArray(clientsData) && clientsData.length > 0) {
      const targetClient = clientsData.find(c => isSameClient(c, savedClientForOS));
      if (targetClient) {
        const updatedClient = {
          ...targetClient,
          numeroOS: primaryOS.numeroOS,
          'OS DA VENDA': primaryOS.numeroOS,
          'OS': primaryOS.numeroOS,
          'VENDA_OS': primaryOS.numeroOS,
          'Marca de Lente': primaryOS.lente || targetClient['Marca de Lente'] || '',
          'Modelo de Armação': primaryOS.armacao || targetClient['Modelo de Armação'] || '',
          'valorTotal': resolvedMultiFin.totalFmt || targetClient['valorTotal'] || '',
          'valorEntrada': resolvedMultiFin.entradaFmt || targetClient['valorEntrada'] || '',
          'restante': resolvedMultiFin.restanteFmt || targetClient['restante'] || '',
          'formasPagamento': multiFormasTexto || targetClient['formasPagamento'] || '',
          ...(mergedPrimarySaleData.RECEITA_FOTO && (JSON.stringify(targetClient).length + String(mergedPrimarySaleData.RECEITA_FOTO).length) < 920 * 1024 ? {
            'Foto da Receita': mergedPrimarySaleData.RECEITA_FOTO,
            'RECEITA_FOTO': '',
            'FOTO_RECEITA': ''
          } : {})
        };
        onUpdateRow('CLIENTES_CADASTRADOS', targetClient, updatedClient).catch(() => {});
      }
    }

    // 🛡️ Sincronizar todos os dados da OS principal (valor, formaPagamento, paymentSplits, cortesia, data, loja e nº OS) no FLUXO_CAIXA para o fluxo Multi-OS
    if (completedSale?.id && onUpdateRow && Array.isArray(cashMovements)) {
      try {
        const oldMultiOSNum = completedSale?.['OS DA VENDA'] || completedSale?.['OS'] || completedSale?.numeroOS || '';
        const matchingMovements = cashMovements.filter(m =>
          isCashMovementMatchingOS(m, {
            saleId: completedSale.id,
            oldOSNum: oldMultiOSNum,
            newOSNum: primaryOS.numeroOS
          }) || allLinkedOSNumbers.includes(m.osNumero)
        );
        if (matchingMovements.length > 0) {
          if ((resolvedMultiFin.isFreeOrder || resolvedMultiFin.entrada <= 0) && onDeleteRow) {
            for (const movToDel of matchingMovements) {
              await withTimeout(onDeleteRow('FLUXO_CAIXA', movToDel), 1500).catch(() => {});
            }
          } else {
            const syncedMultiMov = buildSyncedCashMovementFromSale(
              {
                ...mergedPrimarySaleData,
                id: mergedPrimarySaleData.id || completedSale.id,
                DATA: primarySaleDate,
                'DATA  DA VENDA': primarySaleDate,
                dataHora: multiSaleIso,
                timestamp: multiSaleTimestamp,
                DATA_HORA: multiSaleDataHoraFmt,
                hora: multiSaleHoraFmt,
                HORA: multiSaleHoraFmt
              },
              matchingMovements[0]
            );
            await withTimeout(onUpdateRow('FLUXO_CAIXA', matchingMovements[0], syncedMultiMov), 2000);
            if (matchingMovements.length > 1 && onDeleteRow) {
              for (const extraMov of matchingMovements.slice(1)) {
                await withTimeout(onDeleteRow('FLUXO_CAIXA', extraMov), 1500).catch(() => {});
              }
            }
          }
        } else if (matchingMovements.length === 0 && onAddRow && !resolvedMultiFin.isFreeOrder && resolvedMultiFin.entrada > 0) {
          const newMultiCashMov = buildSyncedCashMovementFromSale({
            ...mergedPrimarySaleData,
            id: mergedPrimarySaleData.id || completedSale.id,
            DATA: primarySaleDate,
            'DATA  DA VENDA': primarySaleDate,
            dataHora: multiSaleIso,
            timestamp: multiSaleTimestamp,
            DATA_HORA: multiSaleDataHoraFmt,
            hora: multiSaleHoraFmt,
            HORA: multiSaleHoraFmt
          }, null);
          if (newMultiCashMov && newMultiCashMov.valor > 0) {
            await withTimeout(onAddRow('FLUXO_CAIXA', newMultiCashMov), 2000);
          }
        }
      } catch (syncFcErr) {
        console.warn('Aviso ao sincronizar FLUXO_CAIXA no Multi-OS:', syncFcErr);
      }
    }

    if (companionRows.length > 0) {
      if (onAddBatch) {
        await onAddBatch(salesSheetName, companionRows);
      } else if (onAddRow) {
        for (const row of companionRows) {
          await onAddRow(salesSheetName, row);
        }
      }
    }

    // Atualiza o número de OS no histórico do voucher (ou contabiliza voucher aplicado no modal Multi-OS)
    if (onUpdateRow) {
      const osStr = allLinkedOSNumbers.join(', ');
      const preGenMultiOS = String(completedSale?.['OS DA VENDA'] || completedSale?.['OS'] || completedSale?.numeroOS || '').trim();
      const checkoutMultiVouchers = Array.isArray(completedSale?.vouchers) ? completedSale.vouchers : [];

      if (checkoutMultiVouchers.length > 0) {
        for (const v of checkoutMultiVouchers) {
          try {
            const currentV = (data?.['VOUCHERS'] || data?.VOUCHERS || []).find(voucher =>
              (v.id && voucher.id === v.id) ||
              (v.CODIGO && String(voucher.CODIGO).toUpperCase() === String(v.CODIGO).toUpperCase())
            ) || v;
            const cleanV = sanitizeVoucherForFirestore(currentV);
            const rawH = cleanV.HISTORICO_USO || cleanV.usos_json || cleanV.historico_uso || v.HISTORICO_USO || v.usos_json;
            let hist = typeof rawH === 'string' ? JSON.parse(rawH) : (Array.isArray(rawH) ? rawH : []);
            if (Array.isArray(hist) && hist.length > 0) {
              const isReplaceableOS = (entryOs) => !entryOs || entryOs === 'PDV' || (preGenMultiOS && String(entryOs).trim().toUpperCase() === preGenMultiOS.toUpperCase());
              const targetEntry = [...hist].reverse().find(entry =>
                entry &&
                (!v.sequentialCode || entry.codigoGerado === v.sequentialCode) &&
                (!clientName || String(entry.cliente || '').trim().toLowerCase() === String(clientName).trim().toLowerCase())
              ) || [...hist].reverse().find(entry =>
                entry && isReplaceableOS(entry.os) &&
                (!clientName || String(entry.cliente || '').trim().toLowerCase() === String(clientName).trim().toLowerCase())
              );
              if (targetEntry && String(targetEntry.os || '').trim() !== osStr) {
                targetEntry.os = osStr;
                if (!targetEntry.codigoGerado && v.sequentialCode) {
                  targetEntry.codigoGerado = v.sequentialCode;
                  targetEntry.codigoUtilizado = v.sequentialCode;
                }
                await withTimeout(onUpdateRow('VOUCHERS', currentV, {
                  ...cleanV,
                  HISTORICO_USO: JSON.stringify(hist),
                  historico_uso: JSON.stringify(hist),
                  usos_json: JSON.stringify(hist)
                }), 2000);
              }
            }
          } catch (e) {}
        }
      } else if (osGeneratedData?.voucher || osGeneratedData?.VOUCHER) {
        try {
          const modalVoucherCode = String(osGeneratedData.voucher || osGeneratedData.VOUCHER).trim();
          const liveVList = data?.['VOUCHERS'] || data?.VOUCHERS || [];
          const matchedV = findMatchingVoucher(modalVoucherCode, liveVList, city);
          if (matchedV) {
            const cleanV = sanitizeVoucherForFirestore(matchedV);
            const rawH = cleanV.HISTORICO_USO || cleanV.usos_json || cleanV.historico_uso;
            let hist = [];
            try { hist = typeof rawH === 'string' ? JSON.parse(rawH) : (Array.isArray(rawH) ? rawH : []); } catch {}
            if (!Array.isArray(hist)) hist = [];
            const alreadyLogged = hist.some(entry =>
              entry && (
                (entry.os && String(entry.os).trim().toUpperCase() === osStr.toUpperCase()) ||
                (entry.codigoGerado && String(entry.codigoGerado).trim().toUpperCase() === modalVoucherCode.toUpperCase())
              )
            );
            if (!alreadyLogged) {
              const currentUsed = parseInt(cleanV.QUANTIDADE_USADA || cleanV.quantidade_usada || 0, 10);
              const totalQtd = parseInt(cleanV.QUANTIDADE_TOTAL || cleanV.quantidade_total || 0, 10);
              const nextUsed = currentUsed + 1;
              const isEsgotado = totalQtd > 0 && nextUsed >= totalQtd;
              const updatedHist = [...hist, {
                cliente: clientName,
                cpf: clientCpf,
                loja: city,
                dataHora: multiSaleDataHoraFmt,
                os: osStr,
                codigoGerado: modalVoucherCode,
                codigoUtilizado: modalVoucherCode,
                numeroSequencial: nextUsed,
                valorDesconto: cleanVal(osGeneratedData.descontoVoucher || osGeneratedData.DESCONTO_VOUCHER || 0)
              }];
              await withTimeout(onUpdateRow('VOUCHERS', matchedV, {
                ...cleanV,
                QUANTIDADE_USADA: nextUsed,
                quantidade_usada: nextUsed,
                STATUS: isEsgotado ? 'Esgotado' : (cleanV.STATUS || cleanV.status || 'Ativo'),
                status: isEsgotado ? 'Esgotado' : (cleanV.STATUS || cleanV.status || 'Ativo'),
                HISTORICO_USO: JSON.stringify(updatedHist),
                historico_uso: JSON.stringify(updatedHist),
                usos_json: JSON.stringify(updatedHist)
              }), 2000);
            }
          }
        } catch (e) {}
      }
    }

    // 🛡️ Registrar, atualizar ou purgar parcelas geradas de Boleto do Multi-OS em CONTAS_RECEBER evitando duplicações
    {
      const existingReceber = data?.['CONTAS_RECEBER'] || [];
      const primaryOSNum = String(primaryOS.numeroOS || '').replace(/^#/, '').trim();
      const oldMultiOS = String(completedSale?.['OS DA VENDA'] || completedSale?.['OS'] || completedSale?.numeroOS || '').replace(/^#/, '').trim();
      const linkedPendingMultiReceber = existingReceber.filter(r => {
        const st = String(r?.STATUS || '').trim().toLowerCase();
        if (st === 'recebido' || st === 'pago') return false;
        const rOS = String(r.VENDA_OS || r.OS || '').replace(/^#/, '').trim();
        return (primaryOSNum && rOS === primaryOSNum) || (oldMultiOS && rOS === oldMultiOS) || allLinkedOSNumbers.some(n => String(n || '').replace(/^#/, '').trim() === rOS);
      });

      if ((resolvedMultiParcelas.length === 0 || resolvedMultiFin.isFreeOrder) && linkedPendingMultiReceber.length > 0 && onDeleteRow) {
        for (const staleInv of linkedPendingMultiReceber) {
          await withTimeout(onDeleteRow('CONTAS_RECEBER', staleInv), 2000).catch(() => {});
        }
      } else if (resolvedMultiParcelas.length > 0 && (onAddBatch || onAddRow || onUpdateRow)) {
        const multiBoletoItems = [];
        const matchedMultiIds = new Set();
        for (const p of resolvedMultiParcelas) {
          const numP = p.numero || 1;
          const totP = p.totalParcelas || resolvedMultiParcelas.length;
          const dueIso = toIsoDueStrShared(p.vencimento);
          const valStr = typeof p.valor === 'number' ? p.valor.toFixed(2).replace('.', ',') : String(p.valor || '0,00');

          // Localiza se já existe parcela desta mesma venda/cliente com mesmo número/vencimento
          const matchingExisting = existingReceber.find(r => {
            if (matchedMultiIds.has(r.id || r)) return false;
            const rOS = String(r.VENDA_OS || r.OS || '').replace(/^#/, '').trim();
            const rDoc = String(r.DOCUMENTO || '').toLowerCase();
            const rCli = String(r.CLIENTE || r.PAGADOR || r['NOME CLIENTE'] || '').trim().toLowerCase();
            const sameCli = rCli === String(clientName).trim().toLowerCase() || rCli === String(resolvedMultiPagadorNome || fallbackTitularPagadorName || '').trim().toLowerCase();
            const rDueIso = toIsoDueStrShared(r.DATA_VENCIMENTO || r.VENCIMENTO);
            const sameParcel = hasParcelRatio(rDoc, numP, totP) || (dueIso && rDueIso === dueIso);
            return sameCli && sameParcel && (!rOS || rOS === 'PDV' || rOS === primaryOSNum || (oldMultiOS && rOS === oldMultiOS) || (r.CLIENTE_ID && r.CLIENTE_ID === clientId));
          });

          if (matchingExisting) {
            matchedMultiIds.add(matchingExisting.id || matchingExisting);
            if (onUpdateRow) {
              const updatedExisting = {
                ...matchingExisting,
                'CLIENTE': resolvedMultiPagadorNome || clientName,
                'NOME CLIENTE': resolvedMultiPagadorNome || clientName,
                'NOME': resolvedMultiPagadorNome || clientName,
                'PAGADOR': resolvedMultiPagadorNome || clientName,
                'PAGADOR_NOME': resolvedMultiPagadorNome || clientName,
                'PAGADOR_CPF': resolvedMultiPagadorCpf || clientCpf,
                'CLIENTE_CPF': resolvedMultiPagadorCpf || clientCpf,
                'CPF': resolvedMultiPagadorCpf || clientCpf,
                'PAGADOR_TIPO': isMultiRespTitular ? 'Responsável' : 'Cliente',
                'TITULAR_PARCELA': resolvedMultiPagadorNome || clientName,
                'TITULAR_TIPO': isMultiRespTitular ? 'responsavel' : 'cliente',
                'VALOR': valStr,
                'DATA_VENCIMENTO': dueIso,
                'DATA VENCIMENTO': dueIso,
                'VENCIMENTO': dueIso,
                'CIDADE': city,
                'LOJA': city,
                'UNIDADE': city,
                'VENDA_OS': primaryOSNum,
                'OS': primaryOSNum,
                'DOCUMENTO': `BOLETO ${numP}/${totP} - OS ${primaryOSNum || 'PDV'}`,
                'DESCRICAO': `OS #${primaryOSNum || 'PDV'} - Parcela ${numP}/${totP} (${mergedPrimarySaleData.PRODUTO || 'Óculos 1'})`
              };
              await withTimeout(onUpdateRow('CONTAS_RECEBER', matchingExisting, updatedExisting), 2000).catch(() => {});
            }
          } else {
            multiBoletoItems.push({
              'CLIENTE_ID': clientId,
              'CLIENTE_CPF': resolvedMultiPagadorCpf || clientCpf,
              'CPF': resolvedMultiPagadorCpf || clientCpf,
              'CLIENTE': resolvedMultiPagadorNome || clientName,
              'NOME CLIENTE': resolvedMultiPagadorNome || clientName,
              'NOME': resolvedMultiPagadorNome || clientName,
              'PAGADOR': resolvedMultiPagadorNome || clientName,
              'PAGADOR_NOME': resolvedMultiPagadorNome || clientName,
              'PAGADOR_CPF': resolvedMultiPagadorCpf || clientCpf,
              'PAGADOR_TIPO': isMultiRespTitular ? 'Responsável' : 'Cliente',
              'TITULAR_PARCELA': resolvedMultiPagadorNome || clientName,
              'TITULAR_TIPO': isMultiRespTitular ? 'responsavel' : 'cliente',
              'RESPONSAVEL_NOME': effectiveRespName || '',
              'RESPONSAVEL_CPF': effectiveRespCpf || '',
              'Responsável CPF': effectiveRespCpf || '',
              'responsavelCpf': effectiveRespCpf || '',
              'Responsável Legal': effectiveRespName || '',
              'Responsável Nome': effectiveRespName || '',
              'PACIENTE': primaryOS.nomePessoa || primaryOS.PACIENTE || clientName,
              'NOME_BENEFICIARIO': primaryOS.nomePessoa || primaryOS.NOME_BENEFICIARIO || clientName,
              'DOCUMENTO': `BOLETO ${numP}/${totP} - OS ${primaryOSNum || 'PDV'}`,
              'VALOR': valStr,
              'DATA_VENCIMENTO': dueIso,
              'DATA VENCIMENTO': dueIso,
              'VENCIMENTO': dueIso,
              'STATUS': 'Pendente',
              'CIDADE': city,
              'LOJA': city,
              'UNIDADE': city,
              'MEIO_PAGAMENTO': 'Boleto',
              'VENDA_OS': primaryOSNum,
              'OS': primaryOSNum,
              'DESCRICAO': `OS #${primaryOSNum || 'PDV'} - Parcela ${numP}/${totP} (${mergedPrimarySaleData.PRODUTO || 'Óculos 1'})`,
              'DATA_CADASTRO': primarySaleDate || todayStr
            });
          }
        }
        if (onDeleteRow) {
          for (const staleInv of linkedPendingMultiReceber) {
            if (!matchedMultiIds.has(staleInv.id || staleInv)) {
              await withTimeout(onDeleteRow('CONTAS_RECEBER', staleInv), 2000).catch(() => {});
            }
          }
        }
        if (multiBoletoItems.length > 0) {
          try {
            if (onAddBatch) await withTimeout(onAddBatch('CONTAS_RECEBER', multiBoletoItems), 3000);
            else if (onAddRow) {
              for (const it of multiBoletoItems) await withTimeout(onAddRow('CONTAS_RECEBER', it), 2000);
            }
          } catch (e) {
            console.warn('Aviso ao registrar parcelas de Multi-OS em CONTAS_RECEBER:', e);
          }
        }
      }
    }

    setCompletedSale(mergedPrimarySaleData);
    setSavedClientForOS(prev => prev ? {
      ...prev,
      numeroOS: primaryOS.numeroOS,
      osNumber: primaryOS.numeroOS,
      osNumero: primaryOS.numeroOS,
      'OS DA VENDA': primaryOS.numeroOS,
      'OS': primaryOS.numeroOS,
      'VENDA_OS': primaryOS.numeroOS,
      'OS da COMPRA': primaryOS.numeroOS,
      'OS da VENDA': primaryOS.numeroOS,
      'Nº DA OS': primaryOS.numeroOS,
      'Num OS': primaryOS.numeroOS,
      'Modelo de Armação': primaryOS.armacao || '',
      'Marca de Lente': primaryOS.lente || '',
      valorTotal: resolvedMultiFin.totalFmt,
      'VALOR TOTAL': resolvedMultiFin.totalFmt,
      valorEntrada: resolvedMultiFin.entradaFmt,
      'VALOR ENTRADA': resolvedMultiFin.entradaFmt,
      restante: resolvedMultiFin.restanteFmt,
      RESTANTE: resolvedMultiFin.restanteFmt,
      formasPagamento: multiFormasTexto,
      FORMAS_PAGAMENTO: multiFormasTexto,
      FORMA_ENTRADA: multiFormaEntrada,
      formaPagamentoEntrada: multiFormaEntrada,
      FORMA_RESTANTE: multiFormaRestante,
      formaPagamentoRestante: multiFormaRestante,
      parcelas: resolvedMultiParcelas,
      PARCELAS_JSON: JSON.stringify(resolvedMultiParcelas),
      voucher: resolvedMultiVoucher,
      VOUCHER: resolvedMultiVoucher,
      desconto: mergedPrimarySaleData.DESCONTO,
      DESCONTO: mergedPrimarySaleData.DESCONTO,
      descontoVoucher: mergedPrimarySaleData.DESCONTO_VOUCHER,
      DESCONTO_VOUCHER: mergedPrimarySaleData.DESCONTO_VOUCHER,
      descontoTipo: multiDescontoTipo,
      TIPO_DESCONTO: multiDescontoTipo,
      isCortesia: mergedPrimarySaleData.isCortesia,
      CORTESIA: mergedPrimarySaleData.CORTESIA,
      observacoes: primaryObs,
      OBSERVACOES: primaryObs,
      itens: mergedPrimarySaleData.itens,
      ITENS_JSON: mergedPrimarySaleData.ITENS_JSON
    } : prev);
    setCashVoucherPrintData(null);
    setCashClosingPdfData(null);
    setCashContabilSheetData(null);
    setReceiptPrintData(null);

    const nextMultiPrintData = {
      ...primaryOS,
      isMultiOS: true,
      selectedCity: city,
      unidade: city,
      parcelas: resolvedMultiParcelas,
      voucher: resolvedMultiVoucher,
      VOUCHER: resolvedMultiVoucher,
      voucherRemoved: resolvedMultiVoucherRemoved,
      DESCONTO_VOUCHER: mergedPrimarySaleData.DESCONTO_VOUCHER,
      descontoVoucher: mergedPrimarySaleData.descontoVoucher,
      DESCONTO: mergedPrimarySaleData.DESCONTO,
      desconto: mergedPrimarySaleData.desconto,
      TIPO_DESCONTO: multiDescontoTipo,
      descontoTipo: multiDescontoTipo,
      isCortesia: mergedPrimarySaleData.isCortesia,
      CORTESIA: mergedPrimarySaleData.CORTESIA,
      trocoTotal: multiTroco,
      TROCO: multiTroco,
      FORMA_ENTRADA: multiFormaEntrada,
      formaPagamentoEntrada: multiFormaEntrada,
      FORMA_RESTANTE: multiFormaRestante,
      formaPagamentoRestante: multiFormaRestante,
      FORMAS_PAGAMENTO: multiFormasTexto,
      formasPagamento: multiFormasTexto,
      itens: mergedPrimarySaleData.itens,
      DATA_EDICAO: mergedPrimarySaleData.DATA_EDICAO || '',
      raw: mergedPrimarySaleData,
      multiOrders: enforcedMultiList.map((o, idx) => {
        const orderItens = buildOrderItems(o, idx, idx === 0);
        return {
          ...o,
          osIndex: idx + 1,
          totalOS: enforcedMultiList.length,
          numeroOS: o.numeroOS,
          selectedCity: o.selectedCity || o.unidade || city,
          unidade: o.unidade || o.selectedCity || city,
          clientData: savedClientForOS,
          isSecondaryOS: idx > 0,
          financeiroUnificado: true,
          valorTotal: idx === 0 ? resolvedMultiFin.totalFmt : '0,00',
          valorEntrada: idx === 0 ? resolvedMultiFin.entradaFmt : '0,00',
          restante: idx === 0 ? resolvedMultiFin.restanteFmt : '0,00',
          'VALOR TOTAL': idx === 0 ? resolvedMultiFin.totalFmt : '0,00',
          'VALOR ENTRADA': idx === 0 ? resolvedMultiFin.entradaFmt : '0,00',
          'RESTANTE': idx === 0 ? resolvedMultiFin.restanteFmt : '0,00',
          formasPagamento: idx === 0 ? multiFormasTexto : `Cobrança Unificada (Venda #${saleId})`,
          FORMA_ENTRADA: idx === 0 ? multiFormaEntrada : '',
          formaPagamentoEntrada: idx === 0 ? multiFormaEntrada : '',
          FORMA_RESTANTE: idx === 0 ? multiFormaRestante : '',
          formaPagamentoRestante: idx === 0 ? multiFormaRestante : '',
          parcelas: idx === 0 ? resolvedMultiParcelas : [],
          voucher: idx === 0 ? resolvedMultiVoucher : '',
          VOUCHER: idx === 0 ? resolvedMultiVoucher : '',
          DESCONTO_VOUCHER: idx === 0 ? mergedPrimarySaleData.DESCONTO_VOUCHER : 0,
          descontoVoucher: idx === 0 ? mergedPrimarySaleData.descontoVoucher : 0,
          DESCONTO: idx === 0 ? mergedPrimarySaleData.DESCONTO : 0,
          desconto: idx === 0 ? mergedPrimarySaleData.desconto : 0,
          isCortesia: idx === 0 ? mergedPrimarySaleData.isCortesia : false,
          CORTESIA: idx === 0 ? mergedPrimarySaleData.CORTESIA : false,
          DATA_EDICAO: idx === 0 ? (mergedPrimarySaleData.DATA_EDICAO || '') : '',
          raw: idx === 0 ? mergedPrimarySaleData : companionRows[idx - 1],
          itens: orderItens
        };
      })
    };
    lastSavedOSPrintDataRef.current = nextMultiPrintData;
    setOsPrintData(nextMultiPrintData);
    setIsOSModalOpen(false);

    setTimeout(() => {
      window.print();
    }, 400);
  } catch (osErr) {
    console.error('⚠️ [handleSaveOSFromModal] Erro ao salvar/emitir OS no PDV:', osErr);
    setIsOSModalOpen(false);
    alert('A Ordem de Serviço foi processada. Em caso de inconsistência na impressão, verifique os dados no histórico de vendas.');
  }
};

  const handlePrintReceipt = (sale) => {
    setOsPrintData(null);
    setCashVoucherPrintData(null);
    setCashClosingPdfData(null);
    setCashContabilSheetData(null);
    setReceiptPrintData(sale);
    setTimeout(() => {
      window.print();
    }, 350);
  };

  const handleSavePostSaleToMySQL = async () => {
    if (!completedSale) return;
    setPostSaleForm(prev => ({ ...prev, syncStatus: 'saving', syncMessage: 'Sincronizando com MySQL Hostinger...' }));

    const resolvedOS = postSaleForm.os || completedSale['OS DA VENDA'] || completedSale.numeroOS || completedSale.OS || completedSale.VENDA_OS || String(Date.now()).slice(-6);
    const activeClient = savedClientForOS || selectedClient || {};

    const payload = {
      os: resolvedOS,
      cliente: postSaleForm.cliente || completedSale.CLIENTE || activeClient['Nome Completo'] || 'Cliente',
      telefone: postSaleForm.telefone || activeClient['WhatsApp'] || activeClient['TELEFONE'] || completedSale.TELEFONE || '',
      responsavel: activeClient['Responsável'] || activeClient['RESPONSAVEL'] || 'S/RESPONSAVEL',
      telefone_responsavel: activeClient['Telefone Responsável'] || activeClient['TELEFONE_RESPONSAVEL'] || postSaleForm.telefone || '',
      loja: completedSale.CIDADE || completedSale.cidade || activeClient['Cidade'] || selectedPOSCity || 'CAJATI',
      vendedora: completedSale.vendedor || currentUser?.username || 'CAIXA',
      data_venda: completedSale.dataVenda || completedSale['DATA  DA VENDA'] || new Date().toLocaleDateString('pt-BR'),
      lente: completedSale.LENTE || activeClient['Marca de Lente'] || '',
      armacao: completedSale.ARMAÇÃO || activeClient['Modelo de Armação'] || '',
      dioptria: completedSale.DIOPTRIA || '',
      medico: completedSale.MEDICO || activeClient['Médico'] || '',
      valor_armacao: '',
      valor_lente: '',
      valor_produto: String(completedSale.valorTotal || completedSale['VALOR TOTAL'] || '0,00'),
      valor_entrada: String(completedSale.valorEntrada || completedSale['VALOR ENTRADA'] || '0,00'),
      n_parcelas: String(completedSale.parcelas?.length || '1'),
      rg: activeClient['RG'] || '',
      cpf: activeClient['CPF'] || activeClient['CPF / CNPJ'] || '',
      data_nascimento: activeClient['Data de Nascimento'] || '',
      idade: activeClient['Idade'] || '',
      instagram: postSaleForm.instagram,
      facebook: postSaleForm.facebook,
      tiktok: postSaleForm.tiktok,
      codigo_voucher: postSaleForm.voucher,
      tipo_pos_venda: postSaleForm.tipoPosVenda,
      obs_pos_venda: postSaleForm.obsPosVenda
    };

    // 🛡️ As redes sociais do cliente no ERP principal (Firestore) são atualizadas IMEDIATAMENTE
    if (onUpdateRow && activeClient && activeClient.id) {
      const updatedClient = {
        ...activeClient,
        'WhatsApp': postSaleForm.telefone || activeClient['WhatsApp'],
        'TELEFONE': postSaleForm.telefone || activeClient['TELEFONE'],
        'Instagram': postSaleForm.instagram || activeClient['Instagram'],
        'Facebook': postSaleForm.facebook || activeClient['Facebook'],
        'TikTok': postSaleForm.tiktok || activeClient['TikTok']
      };
      onUpdateRow('CLIENTES_CADASTRADOS', activeClient, updatedClient).catch(() => {});
    }

    try {
      const resp = await fetch('/api/salvar_pos_venda.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const res = await resp.json();
      if (res && res.success) {
        setPostSaleForm(prev => ({
          ...prev,
          syncStatus: 'saved',
          syncMessage: 'Gravado com sucesso no MySQL (Vendas, Marketing e Vouchers)!'
        }));
      } else {
        const rawErr = res?.error || '';
        const isAuthErr = rawErr.includes('Access denied') || rawErr.includes('SQLSTATE') || rawErr.includes('1045');
        const friendlyMsg = isAuthErr
          ? 'ℹ️ Venda concluída e salva no sistema principal! Falha na conexão MySQL da Hostinger (verifique a senha do usuário u854247320_carla no hPanel).'
          : (rawErr || 'Erro ao sincronizar com o banco MySQL.');
        setPostSaleForm(prev => ({
          ...prev,
          syncStatus: 'error',
          syncMessage: friendlyMsg
        }));
      }
    } catch (err) {
      setPostSaleForm(prev => ({
        ...prev,
        syncStatus: 'error',
        syncMessage: 'ℹ️ Venda salva no sistema principal! Falha na requisição ao servidor Hostinger: ' + (err.message || 'Sem conexão')
      }));
    }
  };

  const handleOpenWhatsAppPostSale = () => {
    const rawPhone = String(postSaleForm.telefone || '').replace(/\D/g, '');
    if (!rawPhone) return;
    const phoneWithCountry = rawPhone.length <= 11 ? `55${rawPhone}` : rawPhone;
    const clientName = (postSaleForm.cliente || 'Cliente').split(' ')[0];
    const osNum = postSaleForm.os || completedSale?.['OS DA VENDA'] || completedSale?.numeroOS || '';
    const osMsg = osNum ? ` (OS: #${osNum})` : '';
    const msg = encodeURIComponent(`Olá, ${clientName}! Agradecemos pela sua preferência na Ótica Yasmin${osMsg}. Seus óculos estão sendo preparados com todo cuidado e carinho. Qualquer dúvida, conte conosco! 👓✨`);
    window.open(`https://wa.me/${phoneWithCountry}?text=${msg}`, '_blank');
  };

  const handleOpenInstagramProfile = () => {
    let handle = String(postSaleForm.instagram || '').trim().replace(/^@+/, '');
    if (!handle) return;
    window.open(`https://instagram.com/${encodeURIComponent(handle)}`, '_blank');
  };

  const handleResetForNewSale = () => {
    setCompletedSale(null);
    setSavedClientForOS(null);
    lastSavedOSPrintDataRef.current = null;
    setOsPrintData(null);
    setReceiptPrintData(null);
    setCashVoucherPrintData(null);
    setCashClosingPdfData(null);
    setCashContabilSheetData(null);
    setSelectedClient(null);
    setPayments([]);
    setCart([]);
    setClientSearch('');
    setCashTendered('');
    setDiscountInput('');
    setDiscountType('VALOR');
    setPaymentInputVal('');
    setPostSaleForm({
      os: '',
      cliente: '',
      telefone: '',
      instagram: '',
      facebook: '',
      tiktok: '',
      tipoPosVenda: 'Acompanhamento de Adaptação (15 dias)',
      voucher: '',
      obsPosVenda: '',
      syncStatus: 'idle',
      syncMessage: ''
    });
  };

  return (
    <div className="space-y-6">
      
      {/* Toast Visual de Leitor de Código de Barras */}
      {barcodeToast && (
        <div className="fixed top-5 right-5 z-[99999] max-w-sm w-full bg-slate-900/95 backdrop-blur-xl border border-amber-500/40 shadow-2xl rounded-2xl p-4 animate-in slide-in-from-top-4 duration-200">
          <div className="flex items-start gap-3">
            <div className={`p-2.5 rounded-xl shrink-0 ${barcodeToast.type === 'success' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'}`}>
              {barcodeToast.type === 'success' ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black uppercase text-white tracking-wide">{barcodeToast.title}</p>
              <p className="text-xs text-slate-300 font-medium truncate mt-0.5">{barcodeToast.message}</p>
              {barcodeToast.price !== undefined && (
                <p className="text-xs font-black text-amber-400 mt-1">{fmtMoeda(barcodeToast.price)}</p>
              )}
            </div>
            <button onClick={() => setBarcodeToast(null)} className="text-slate-400 hover:text-white p-1">
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ─── CABEÇALHO DO CAIXA ───────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 bg-slate-900/90 border border-slate-800 p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xl backdrop-blur-md">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 flex items-center justify-center text-white shadow-lg shadow-emerald-500/20 shrink-0">
            <ShoppingCart size={20} className="sm:w-6 sm:h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black text-white uppercase tracking-tight flex items-center gap-2">
                Frente de Caixa <span className="text-emerald-400">PDV</span>
              </h1>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-bold">Vendas ágeis com emissão de recibo e baixa no estoque ERP</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Operador / Atendente</span>
            <span className="text-sm font-bold text-white uppercase">{currentUser?.username || 'Operador'}</span>
          </div>
        </div>
      </div>

      {/* ─── BARRA DE CONTROLE DE CAIXA, TURNO & SANGRIA (MULTI-LOJA) ─── */}
      <div className="bg-slate-900/95 border border-slate-800/90 p-3 sm:p-4 rounded-2xl sm:rounded-3xl shadow-2xl backdrop-blur-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          
          {/* LADO ESQUERDO: SELETOR DE LOJA & STATUS DO TURNO */}
          <div className="flex flex-wrap items-center gap-2.5">
            
            {/* Seletor de Loja / Unidade */}
            <div className="h-10 flex items-center gap-2 bg-slate-950/90 border border-slate-700/60 px-3.5 rounded-xl shadow-inner">
              <Building size={15} className="text-emerald-400 shrink-0" />
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Loja:</span>
              {isVendor && !isExternalVendor ? (
                <div className="flex items-center gap-1.5 text-xs text-white font-black uppercase">
                  <span>{selectedPOSCity}</span>
                  <span className="text-[9px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold">Unidade Fixa</span>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <select
                    value={selectedPOSCity}
                    onChange={e => setSelectedPOSCity(normalizeStoreCity(e.target.value, 'Cajati'))}
                    className="bg-transparent text-xs text-white font-black uppercase outline-none cursor-pointer pr-1"
                  >
                    {['Cajati', 'Registro', 'Jacupiranga', 'Venda Externa'].map(c => (
                      <option key={c} value={c} className="bg-slate-900 text-white font-bold">{c}</option>
                    ))}
                  </select>
                  {isExternalVendor && (
                    <span className="text-[9px] bg-amber-500/15 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                      Vendedor Externo
                    </span>
                  )}
                </div>
              )}
              <span className="text-[10px] font-mono font-black text-fuchsia-300 bg-fuchsia-500/15 border border-fuchsia-500/30 px-2 py-0.5 rounded-full">
                OS: {calculateNextBaseOS(selectedPOSCity, salesData)}
              </span>
            </div>

            {/* Status do Turno (Aberto / Fechado) */}
            {activeSession ? (
              <div className="h-10 flex items-center gap-2.5 bg-emerald-500/10 border border-emerald-500/30 px-3.5 rounded-xl text-xs font-bold text-emerald-400 shadow-sm whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0 shadow-lg shadow-emerald-400/50" />
                <span>
                  <strong>Caixa Aberto · {selectedPOSCity}</strong>
                  <span className="text-slate-400 font-normal ml-1.5 text-[11px]">
                    (Início: {activeSession.dataHoraAbertura ? new Date(activeSession.dataHoraAbertura).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '---'})
                  </span>
                </span>
              </div>
            ) : (
              <div className="h-10 flex items-center gap-2 bg-rose-500/10 border border-rose-500/30 px-3.5 rounded-xl text-xs font-bold text-rose-400 shadow-sm whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 shrink-0" />
                <span><strong>Caixa Fechado</strong> · {selectedPOSCity}</span>
              </div>
            )}
          </div>

          {/* LADO DIREITO: GAVETA & BOTÕES DE AÇÕES DE CAIXA */}
          <div className="flex overflow-x-auto pb-1 sm:flex-wrap items-center gap-2 erp-scroll max-w-full">
            
            {/* Gaveta Dinheiro em Espécie */}
            <div 
              onClick={() => setCashModalState({ isOpen: true, type: 'EXTRATO' })}
              className={`h-10 bg-slate-950/90 hover:bg-black border ${liveDrawerCash < 0 ? 'border-rose-500/60 hover:border-rose-400 bg-rose-950/20' : 'border-emerald-500/40 hover:border-emerald-400'} px-3.5 rounded-xl flex items-center gap-2.5 cursor-pointer transition-all group shadow-sm active:scale-95 whitespace-nowrap shrink-0`}
              title="Clique para ver o extrato detalhado do turno"
            >
              <Wallet size={15} className={`${liveDrawerCash < 0 ? 'text-rose-400' : 'text-emerald-400'} shrink-0`} />
              <div className="text-left flex items-baseline gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Gaveta:</span>
                <span className={`text-xs font-black font-mono ${liveDrawerCash < 0 ? 'text-rose-400 group-hover:text-rose-300' : 'text-emerald-400 group-hover:text-emerald-300'}`}>
                  {liveDrawerCash < 0 ? `-R$ ${Math.abs(liveDrawerCash).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : fmtMoeda(liveDrawerCash)}
                </span>
              </div>
            </div>

            {/* Botão de Histórico */}
            <button
              type="button"
              onClick={() => setIsHistoryModalOpen(true)}
              className="h-10 flex items-center gap-1.5 px-3 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 hover:border-indigo-400/50 rounded-xl text-xs font-black transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
              title="Consultar histórico detalhado de movimentações e reimprimir comprovantes"
            >
              <History size={14} className="text-indigo-400 shrink-0" />
              <span>📜 Histórico</span>
            </button>

            {/* Suprimento */}
            <button
              type="button"
              onClick={() => setCashModalState({ isOpen: true, type: 'SUPRIMENTO' })}
              className="h-10 flex items-center gap-1.5 px-3 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 hover:border-sky-400/50 rounded-xl text-xs font-black transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
              title="Inserir reforço de moedas ou cédulas de troco na gaveta"
            >
              <ArrowUpRight size={14} className="text-sky-400 shrink-0" />
              <span>📥 Suprimento</span>
            </button>

            {/* Sangria */}
            <button
              type="button"
              onClick={() => setCashModalState({ isOpen: true, type: 'SANGRIA' })}
              className="h-10 flex items-center gap-1.5 px-3 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 hover:border-rose-400/50 rounded-xl text-xs font-black transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
              title="Realizar retirada de dinheiro da gaveta para cofre ou despesa"
            >
              <ArrowDownRight size={14} className="text-rose-400 shrink-0" />
              <span>💸 Sangria</span>
            </button>

            {/* Extrato */}
            <button
              type="button"
              onClick={() => setCashModalState({ isOpen: true, type: 'EXTRATO' })}
              className="h-10 flex items-center gap-1.5 px-3 bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border border-purple-500/30 hover:border-purple-400/50 rounded-xl text-xs font-black transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
              title="Exibir resumo financeiro e faturamento por forma de pagamento"
            >
              <FileText size={14} className="text-purple-400 shrink-0" />
              <span>📊 Extrato</span>
            </button>

            {/* Botão Abrir / Fechar Caixa */}
            {activeSession ? (
              <button
                type="button"
                onClick={() => setCashModalState({ isOpen: true, type: 'FECHAMENTO' })}
                className="h-10 flex items-center gap-1.5 px-3.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 hover:border-amber-400/50 rounded-xl text-xs font-black transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
                title="Fechar turno com conferência cega e relatório Z"
              >
                <Lock size={14} className="text-amber-400 shrink-0" />
                <span>🔒 Fechar Caixa</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCashModalState({ isOpen: true, type: 'ABERTURA' })}
                className="h-10 flex items-center gap-2 px-5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-emerald-500/20 transition-all active:scale-95 whitespace-nowrap shrink-0"
                title="Abrir turno e lançar fundo inicial de troco"
              >
                <Unlock size={15} />
                <span>🔓 Abrir Caixa</span>
              </button>
            )}
          </div>
        </div>

        {/* Alerta Preventivo de Gaveta com Alto Valor em Espécie */}
        {activeSession && liveDrawerCash >= 800 && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-2.5 flex items-center justify-between gap-3 text-xs text-rose-300 animate-pulse">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle size={16} className="text-rose-400 shrink-0" />
              <span>
                <strong>Atenção de Segurança:</strong> Gaveta física com <strong>{fmtMoeda(liveDrawerCash)}</strong> em dinheiro. Recomendado realizar sangria para o cofre!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCashModalState({ isOpen: true, type: 'SANGRIA' })}
              className="px-3 py-1 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-[11px] font-black shrink-0"
            >
              Fazer Sangria Agora
            </button>
          </div>
        )}
      </div>

      {/* ─── ALTERNADOR DE VISUALIZAÇÃO EM DISPOSITIVOS MÓVEIS (< 1024px) ─── */}
      <div className="lg:hidden flex items-center bg-slate-900 border border-slate-800 p-1.5 rounded-2xl shadow-xl">
        <button
          type="button"
          onClick={() => setMobileTab('produtos')}
          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
            mobileTab === 'produtos'
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Package size={15} />
          <span>1. Catálogo &amp; Cliente</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('carrinho')}
          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
            mobileTab === 'carrinho'
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <ShoppingCart size={15} />
          <span>2. Carrinho &amp; Caixa ({cart.reduce((a, b) => a + b.qtd, 0)})</span>
        </button>
      </div>

      {/* ─── GRID PRINCIPAL DO CAIXA ──────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* ─── COLUNA DA ESQUERDA: CLIENTE & ESTOQUE ERP (7 cols) ──── */}
        <div className={`lg:col-span-7 space-y-6 ${mobileTab === 'carrinho' ? 'hidden lg:block' : 'block'}`}>

          {/* 1. SELEÇÃO DE CLIENTE */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <User size={16} className="text-sky-400" />
                1. Selecionar Cliente Cadastrado
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickClientForm({
                      nome: '',
                      cpf: '',
                      whatsapp: '',
                      cidade: selectedPOSCity || currentUser?.city || 'Cajati',
                      odEsf: '',
                      oeEsf: '',
                      medico: ''
                    });
                    setQuickClientError('');
                    setQuickClientMatchedExisting(null);
                    setIsQuickClientModalOpen(true);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 rounded-xl text-xs font-bold transition-all shadow-sm"
                  title="Cadastrar cliente sem sair do PDV e sem perder o carrinho"
                >
                  <UserPlus size={14} /> + Cadastrar Novo Cliente
                </button>
              </div>
            </div>

            {selectedClient ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between p-4 bg-sky-500/10 border border-sky-500/30 rounded-2xl">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center font-black">
                      {(selectedClient['Nome Completo'] || selectedClient['NOME'] || 'C')[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-white text-sm">{selectedClient['Nome Completo'] || selectedClient['NOME']}</h3>
                        {selectedClientFinancials?.isInadimplente ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                            INADIMPLENTE
                          </span>
                        ) : selectedClientFinancials?.totalAberto > 0 ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            COM DÉBITO
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            EM DIA
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        WhatsApp: {selectedClient['WhatsApp'] || '—'} | CPF: {selectedClient['CPF / CNPJ'] || '—'} | Loja: {selectedClient['Cidade'] || selectedClient['CIDADE'] || 'Cajati'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedClient(null)}
                    className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-all"
                    title="Trocar Cliente"
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* ALERTA VISUAL DE INADIMPLÊNCIA / DÉBITO NO PDV */}
                {selectedClientFinancials?.isInadimplente && (
                  <div className="p-3.5 rounded-2xl bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs flex items-center justify-between gap-3 shadow-lg shadow-rose-950/30">
                    <div className="flex items-center gap-2.5">
                      <AlertOctagon size={18} className="text-rose-400 shrink-0 animate-pulse" />
                      <div>
                        <p className="font-black text-rose-300 uppercase tracking-wide text-[11px]">
                          Atenção: Cliente Inadimplente com Débito Vencido
                        </p>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Valor vencido: <strong className="text-rose-300 font-mono font-bold">{fmtMoeda(selectedClientFinancials.totalVencido)}</strong> (de {fmtMoeda(selectedClientFinancials.totalAberto)} em aberto no ERP)
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[10px] font-black border border-rose-500/30 shrink-0 uppercase tracking-wider">
                      Alerta Financeiro
                    </span>
                  </div>
                )}
                {!selectedClientFinancials?.isInadimplente && selectedClientFinancials?.totalAberto > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2">
                    <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                    <span>Cliente possui <strong>{fmtMoeda(selectedClientFinancials.totalAberto)}</strong> em parcelas futuras a vencer (situação em dia).</span>
                  </div>
                )}

                {/* ALERTA DE DÉBITO DO RESPONSÁVEL LEGAL NO PDV */}
                {selectedClientFinancials?.respFinancials?.isInadimplente && (
                  <div className="p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500 text-rose-200 text-xs flex items-center justify-between gap-3 shadow-lg shadow-rose-950/40">
                    <div className="flex items-center gap-2.5">
                      <AlertOctagon size={18} className="text-rose-400 shrink-0 animate-pulse" />
                      <div>
                        <p className="font-black text-rose-300 uppercase tracking-wide text-[11px]">
                          Atenção: Responsável Legal ({selectedClientFinancials.respFinancials.respName}) com Débito
                        </p>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Possui duplicatas em aberto / vencidas no valor de <strong className="text-rose-300 font-mono font-bold">{fmtMoeda(selectedClientFinancials.respFinancials.totalVencido || selectedClientFinancials.respFinancials.totalAberto)}</strong> no financeiro da loja.
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[10px] font-black border border-rose-500/30 shrink-0 uppercase tracking-wider">
                      Alerta Responsável
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="relative">
                <div className="relative">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="pos-client-search-input"
                    type="text"
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Buscar por Nome, WhatsApp ou CPF do cliente..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3 pl-11 pr-4 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500/50"
                  />
                </div>

                {filteredClients.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-2 bg-slate-950 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-30 max-h-56 overflow-y-auto">
                    {filteredClients.map((c, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setSelectedClient(c);
                          setClientSearch('');
                        }}
                        className="w-full text-left p-3 hover:bg-sky-500/10 border-b border-slate-900 flex justify-between items-center transition-all"
                      >
                        <div>
                          <p className="text-sm font-bold text-white">{c['Nome Completo'] || c['NOME']}</p>
                          <p className="text-xs text-slate-400">CPF: {c['CPF / CNPJ'] || '—'} | Zap: {c['WhatsApp'] || '—'}</p>
                        </div>
                        <span className="text-xs font-black text-sky-400 bg-sky-500/10 px-2.5 py-1 rounded-lg">Selecionar</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. CATÁLOGO DE ESTOQUE ERP */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-lg space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Package size={16} className="text-amber-400" />
                2. Produtos do Estoque ERP
              </h2>

              <div className="flex overflow-x-auto pb-1.5 sm:flex-wrap items-center gap-1.5 erp-scroll">
                <button
                  type="button"
                  onClick={() => setProductCategory('mais_vendidos')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 ${productCategory === 'mais_vendidos' ? 'bg-amber-400 text-slate-950 font-black shadow-md shadow-amber-400/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  <Star size={13} className={productCategory === 'mais_vendidos' ? 'text-slate-950 fill-slate-950' : 'text-amber-400'} />
                  ⭐ Destaques / Populares
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('armacoes')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'armacoes' ? 'bg-amber-500 text-slate-950 font-black shadow-lg shadow-amber-500/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  👓 Armações ({erpArmacoes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('lentes_fisicas')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'lentes_fisicas' ? 'bg-teal-500 text-slate-950 font-black shadow-lg shadow-teal-500/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  👓 Lentes Físicas ({erpLentesFisicas.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('lentes')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'lentes' ? 'bg-indigo-500 text-white font-black shadow-lg shadow-indigo-500/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  🔬 Lentes ({erpLentes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('acessorios')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'acessorios' ? 'bg-amber-600 text-white font-black shadow-lg shadow-amber-600/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  🎒 Acessórios ({erpAcessorios.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('brindes')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'brindes' ? 'bg-pink-600 text-white font-black shadow-lg shadow-pink-600/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  🎁 Brindes ({erpBrindes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('todos')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'todos' ? 'bg-sky-600 text-white font-black shadow-md shadow-sky-600/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  📦 Todos ({erpArmacoes.length + erpLentes.length + erpAcessorios.length + erpBrindes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategory('avulso')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${productCategory === 'avulso' ? 'bg-emerald-500 text-slate-950 font-black shadow-lg shadow-emerald-500/20' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                >
                  ➕ Item Avulso
                </button>
              </div>
            </div>

            {productCategory !== 'avulso' ? (
              <>
                {isExternalVendor && (
                  <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs shadow-sm">
                    <Info size={16} className="text-amber-400 shrink-0" />
                    <span>
                      <strong>Consulta de Lojas:</strong> Você pode visualizar os produtos e saldos de todas as filiais. Para incluir no carrinho, o item deve pertencer ao estoque de <strong>Venda Externa</strong>.
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Buscar no ERP por marca, modelo, SKU, cor, material..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                      />
                    </div>

                    <select
                      value={selectedCityStock}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedCityStock(val);
                        if (val !== 'TODAS' && !userFixedCity && !isExternalVendor) {
                          setSelectedPOSCity(normalizeStoreCity(val, 'Cajati'));
                        }
                      }}
                      className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none shrink-0"
                    >
                      <option value="TODAS">Todas as Lojas / Central</option>
                      <option value="Cajati">Cajati</option>
                      <option value="Registro">Registro</option>
                      <option value="Jacupiranga">Jacupiranga</option>
                      <option value="Venda Externa">Venda Externa</option>
                    </select>
                  </div>

                  {/* Atalhos Rápidos de Marcas / Categorias Populares */}
                  <div className="flex overflow-x-auto pb-1 sm:flex-wrap items-center gap-1.5 pt-0.5 erp-scroll">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider shrink-0">Filtro Rápido:</span>
                    {(productCategory === 'brindes'
                      ? ['Estojo', 'Flanela', 'Limpa-Lentes', 'Cordão', 'Kit', 'Spray']
                      : ['Ray-Ban', 'Oakley', 'Vogue', 'Armani', 'Crizal', 'Transitions', 'Varilux', 'Solar']
                    ).map(tag => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setProductSearch(productSearch.toLowerCase() === tag.toLowerCase() ? '' : tag)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all border ${
                          productSearch.toLowerCase() === tag.toLowerCase()
                            ? 'bg-amber-500 text-slate-950 border-amber-400 font-black'
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-white'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                    {productSearch && (
                      <button
                        type="button"
                        onClick={() => setProductSearch('')}
                        className="text-[10px] text-rose-400 hover:text-rose-300 font-bold ml-1 underline"
                      >
                        Limpar filtro
                      </button>
                    )}
                  </div>
                </div>

                <div 
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-y-auto pr-2 erp-scroll ${cart.length > 0 ? 'pb-24 lg:pb-2' : ''}`}
                  style={{ maxHeight: '520px' }}
                >
                  {filteredProducts.slice(0, productSearch ? filteredProducts.length : visibleProductLimit).map((prod, idx) => {
                    const isArmacao = productCategory === 'armacoes' || prod._type === 'armacoes' || Boolean(prod['COR']) || Boolean(prod['TAMANHO']) || Boolean(prod['REFERENCIA_SKU']);
                    const isBrinde = productCategory === 'brindes' || prod._type === 'brindes';
                    const isAcessorio = productCategory === 'acessorios' || prod._type === 'acessorios';
                    const isLente = productCategory === 'lentes' || productCategory === 'lentes_fisicas' || prod._type === 'lentes' || Boolean(prod['LENTE']) || Boolean(prod['INDICE_REFRACAO']);
                    const canSellWithoutStock = isLente || isArmacao;
                    const brand = prod['MARCA'] || prod['marca'] || '';
                    const model = prod['NOME'] || prod['MODELO'] || prod['modelo'] || prod['PRODUTO'] || prod['DESCRICAO'] || '';
                    const sku = prod['REFERENCIA_SKU'] || prod['CODIGO'] || prod['SKU'] || '';
                    const cor = prod['COR'] || prod['Cor'] || prod['cor'] || '';
                    const material = prod['MATERIAL'] || prod['Material'] || prod['material'] || '';
                    const tratamento = prod['TRATAMENTO'] || prod['Tratamento'] || prod['tratamento'] || '';
                    const descricaoProd = prod['DESCRICAO'] || prod['descricao'] || prod['DETALHES'] || prod['detalhes'] || prod['ESPECIFICACOES'] || '';
                    const categoria = prod['CATEGORIA'] || '';
                    const unit = prod['UNIDADE'] || prod['CIDADE'] || prod['LOJA'] || 'Central';
                    const imagem = prod['IMAGEM'] || null;

                    const title = (isBrinde || isAcessorio) ? (prod['NOME'] || prod['MODELO'] || prod['PRODUTO'] || (isAcessorio ? 'Acessório' : 'Brinde')) : `${brand} ${model}`.trim() || 'Item ERP';
                    const price = cleanVal(prod['PRECO_VENDA'] || prod['preco_venda'] || prod['VALOR'] || prod['PRECO'] || 0);
                    const stock = parseInt(prod['ESTOQUE'] || prod['estoque'] || prod['EM ESTOQUE'] || 0, 10);

                    return (
                      <div
                        key={idx}
                        className={`bg-slate-950/90 border ${isBrinde ? 'border-pink-500/20 hover:border-pink-500/50' : isAcessorio ? 'border-amber-500/20 hover:border-amber-500/50' : 'border-slate-800 hover:border-amber-500/40'} p-3.5 rounded-2xl flex flex-col justify-between transition-all group shadow-sm`}
                      >
                        <div className="flex items-start gap-3 mb-2">
                          {imagem ? (
                            <img src={imagem} alt={title} className="w-12 h-12 object-cover rounded-xl border border-white/10 shrink-0 bg-slate-900" />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                              {isArmacao ? <Glasses size={18} className="text-amber-400" /> : isBrinde ? <Gift size={18} className="text-pink-400" /> : isAcessorio ? <Package size={18} className="text-amber-400" /> : <Eye size={18} className="text-indigo-400" />}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="font-extrabold text-white text-xs truncate group-hover:text-amber-400 transition-colors">
                              {title}
                            </p>
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {isLente && (
                                <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${
                                  isLenteFisica(prod)
                                    ? 'text-teal-300 bg-teal-500/15 border-teal-500/30'
                                    : 'text-indigo-300 bg-indigo-500/15 border-indigo-500/30'
                                }`}>
                                  {isLenteFisica(prod) ? '👓 Lente Física' : '🔬 Lente Digital'}
                                </span>
                              )}
                              {categoria && (
                                <span className="text-[9px] font-bold text-pink-400 bg-pink-500/10 px-1.5 py-0.5 rounded">
                                  {categoria}
                                </span>
                              )}
                              {sku && (
                                <span className="text-[9px] font-bold text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded">
                                  Ref: {sku}
                                </span>
                              )}
                              {cor && (
                                <span className="text-[9px] font-bold text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded">
                                  Cor: {cor}
                                </span>
                              )}
                              {material && (
                                <span className="text-[9px] font-bold text-amber-300/80 bg-amber-500/10 px-1.5 py-0.5 rounded">
                                  Mat: {material}
                                </span>
                              )}
                              {tratamento && (
                                <span className="text-[9px] font-bold text-cyan-300/80 bg-cyan-500/10 px-1.5 py-0.5 rounded">
                                  Trat: {tratamento}
                                </span>
                              )}
                              {unit && (
                                <span className="text-[9px] font-extrabold text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded">
                                  {unit}
                                </span>
                              )}
                              {isExternalVendor && !isProductFromVendaExterna(prod) && (
                                <span className="text-[9px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded flex items-center gap-1" title="Disponível apenas para consulta visual por vendedor externo">
                                  <Eye size={10} /> Consulta
                                </span>
                              )}
                            </div>
                            {descricaoProd && descricaoProd !== title && (
                              <p className="text-[9.5px] text-slate-400 italic mt-1 line-clamp-2 leading-tight" title={descricaoProd}>
                                {descricaoProd}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-900 mt-auto">
                          <div>
                            {isBrinde && price === 0 ? (
                              <span className="text-pink-400 font-black text-xs uppercase bg-pink-500/10 px-2 py-0.5 rounded border border-pink-500/20">Cortesia (R$ 0,00)</span>
                            ) : (
                              <span className="text-amber-400 font-black text-sm">{fmtMoeda(price)}</span>
                            )}
                            <div className="mt-0.5">
                              {isLente ? (
                                (() => {
                                  const rawStock = prod['ESTOQUE'] !== undefined ? prod['ESTOQUE'] : (prod['EM ESTOQUE'] !== undefined ? prod['EM ESTOQUE'] : prod['estoque']);
                                  const isLenteInfinito = !isLenteFisica(prod) || (rawStock === 'infinito' || rawStock === 'Infinito' || rawStock === 999999 || rawStock === '999999' || rawStock === '♾️' || String(rawStock || '').toLowerCase().includes('infinito') || rawStock === undefined || rawStock === '');
                                  if (isLenteInfinito) {
                                    return (
                                      <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center gap-1 w-fit">
                                        <span>♾️</span> Estoque Infinito
                                      </span>
                                    );
                                  }
                                  return (
                                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                                      stock > 2 ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' :
                                      stock > 0 ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm' :
                                      'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                    }`}>
                                      {stock > 2 ? `Estoque: ${stock} un` : stock > 0 ? `⚠️ Ponto de Pedido: ${stock} un` : '⚠️ 0 un (Venda Permitida)'}
                                    </span>
                                  );
                                })()
                              ) : (
                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                                  stock > 2 ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' :
                                  stock > 0 ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm' :
                                  isArmacao ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' :
                                  'bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse'
                                }`}>
                                  {stock > 2 ? `Estoque: ${stock} un` : stock > 0 ? `⚠️ Ponto de Pedido: ${stock} un` : isArmacao ? '⚠️ 0 un (Venda Permitida)' : '🔴 Esgotado (0 un)'}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {!canSellWithoutStock && isVendor && stock <= 0 ? (
                              <button
                                type="button"
                                disabled
                                className="px-3.5 py-2 bg-slate-900 border border-rose-500/30 text-rose-400/80 rounded-xl text-xs font-bold transition-all cursor-not-allowed opacity-70 flex items-center gap-1"
                                title="Vendedores não podem selecionar produtos com estoque zerado"
                              >
                                <Lock size={12} className="text-rose-400" />
                                <span>Esgotado</span>
                              </button>
                            ) : isExternalVendor && !isProductFromVendaExterna(prod) ? (
                              <button
                                type="button"
                                onClick={() => {
                                  alert(`Inclusão bloqueada para Vendedor Externo:\n\nEste produto pertence ao estoque da unidade "${unit || 'Outra Filial'}".\n\nVendedores externos podem consultar produtos de todas as lojas, mas só têm permissão para adicionar produtos que pertençam ao estoque de "Venda Externa".\n\nCaso o cliente deseje este item, solicite a transferência do produto para Venda Externa no ERP.`);
                                }}
                                className="px-3 py-2 bg-slate-900/90 hover:bg-slate-800 text-slate-400 hover:text-amber-300 border border-slate-800 hover:border-amber-500/40 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 shadow-sm"
                                title={`Produto alocado em ${unit || 'outra filial'}. Apenas consulta disponível para vendedor externo.`}
                              >
                                <Lock size={12} className="text-amber-400" />
                                <span>Outra Loja</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => addToCart(prod, prod._type || (productCategory === 'lentes_fisicas' ? 'lentes' : productCategory))}
                                className="px-3.5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 rounded-xl text-xs font-black transition-all shadow-md shadow-amber-500/10 active:scale-95"
                              >
                                + Adicionar
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {filteredProducts.length === 0 && (
                    <div className="col-span-2 text-center py-8 text-xs text-slate-500">
                      Nenhum produto do ERP encontrado com estes filtros.
                    </div>
                  )}

                  {!productSearch && filteredProducts.length > visibleProductLimit && (
                    <div className="col-span-1 sm:col-span-2 pt-3 pb-2 flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-slate-900 bg-slate-950/60 p-3 rounded-2xl">
                      <span className="text-[11px] font-bold text-slate-400">
                        Exibindo <strong className="text-amber-400">{visibleProductLimit}</strong> de <strong className="text-white">{filteredProducts.length}</strong> produtos
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setVisibleProductLimit(prev => prev + 300)}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-400 border border-amber-500/30 text-xs font-bold transition-all shadow-sm cursor-pointer"
                        >
                          + Carregar mais (+300)
                        </button>
                        <button
                          type="button"
                          onClick={() => setVisibleProductLimit(filteredProducts.length)}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all shadow-sm cursor-pointer"
                        >
                          Exibir Todos ({filteredProducts.length})
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <form onSubmit={addCustomItemToCart} className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Descrição do Item / Serviço</label>
                    <input
                      type="text"
                      placeholder="Ex: Consulta Optométrica, Manutenção de Armação, Lente Especial..."
                      value={customItem.nome}
                      onChange={e => setCustomItem({ ...customItem, nome: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Valor (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0,00"
                      value={customItem.preco}
                      onChange={e => setCustomItem({ ...customItem, preco: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Detalhes / Especificações Adicionais (Opcional)</label>
                  <input
                    type="text"
                    placeholder="Ex: Cor preta fosca, material acetato, tratamento antirreflexo..."
                    value={customItem.detalhes || ''}
                    onChange={e => setCustomItem({ ...customItem, detalhes: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl transition-all"
                >
                  + Adicionar ao Carrinho
                </button>
              </form>
            )}
          </div>

        </div>


        {/* ─── COLUNA DA DIREITA: CARRINHO & PAGAMENTO (5 cols) ────── */}
        <div id="pos-cart-section" className={`lg:col-span-5 space-y-6 ${mobileTab === 'produtos' ? 'hidden lg:block' : 'block'}`}>

          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-6">
            {/* Botão de Retorno no Modo Mobile */}
            <div className="lg:hidden pb-1">
              <button
                type="button"
                onClick={() => setMobileTab('produtos')}
                className="w-full py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-95"
              >
                &larr; Continuar Escolhendo Produtos
              </button>
            </div>

            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <ShoppingCart size={16} className="text-emerald-400" />
                Resumo do Pedido ({cart.reduce((a, b) => a + b.qtd, 0)})
              </h2>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setPayments([]);
                  }}
                  className="text-[10px] text-rose-400 font-bold hover:underline"
                >
                  Limpar Tudo
                </button>
              )}
            </div>

            {/* LISTA DE ITENS DO CARRINHO */}
            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
              {cart.map((item) => (
                <div key={item.id} className="p-3 bg-slate-950 rounded-2xl border border-slate-800/80 flex justify-between items-center">
                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                    {item.imagem ? (
                      <img src={item.imagem} alt={item.nome} className="w-8 h-8 object-cover rounded-lg border border-white/10 shrink-0" />
                    ) : (
                      <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                        <Package size={13} className="text-emerald-400" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-extrabold text-white text-xs truncate">{item.nome}</p>
                      {(() => {
                        const specs = [
                          item.detalhes,
                          (item.descricao && item.descricao !== item.nome && item.descricao !== item.detalhes) ? item.descricao : '',
                          (item.referenciaSku && !String(item.detalhes || '').includes(String(item.referenciaSku))) ? `Ref: ${item.referenciaSku}` : '',
                          (item.cor && !String(item.detalhes || '').toLowerCase().includes(String(item.cor).toLowerCase())) ? `Cor: ${item.cor}` : '',
                          (item.material && !String(item.detalhes || '').toLowerCase().includes(String(item.material).toLowerCase())) ? `Material: ${item.material}` : '',
                          (item.tratamento && !String(item.detalhes || '').toLowerCase().includes(String(item.tratamento).toLowerCase())) ? `Tratamento: ${item.tratamento}` : ''
                        ].filter(Boolean).filter((val, i, arr) => arr.indexOf(val) === i).join(' | ');
                        return specs ? (
                          <p className="text-[10px] text-slate-400 font-medium truncate mt-0.5" title={specs}>
                            {specs}
                          </p>
                        ) : null;
                      })()}
                      <p className="text-[10px] text-amber-400 font-bold mt-0.5">{fmtMoeda(item.preco)} un</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.id, -1)}
                        className="px-2 py-0.5 text-slate-400 hover:text-white font-bold text-xs"
                      >
                        -
                      </button>
                      <span className="px-2 text-xs font-black text-white">{item.qtd}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.id, 1)}
                        className="px-2 py-0.5 text-slate-400 hover:text-white font-bold text-xs"
                      >
                        +
                      </button>
                    </div>
                    <span className="text-xs font-black text-emerald-400 w-16 text-right">
                      {fmtMoeda(item.preco * item.qtd)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item.id)}
                      className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
              {cart.length === 0 && (
                <div className="text-center py-6 text-slate-500 text-xs">
                  Carrinho vazio. Selecione itens do catálogo ao lado.
                </div>
              )}
            </div>

            {/* SUBTOTAL, CUPOM E DESCONTO */}
            <div className="space-y-2.5 border-t border-slate-800 pt-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-400 font-bold">Subtotal:</span>
                <span className="text-white font-black">{fmtMoeda(subtotal)}</span>
              </div>

              {/* CAMPO DE CUPOM / VOUCHER (SUPORTE A MÚLTIPLOS VOUCHERS) */}
              <div className="pt-1 pb-1">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-slate-400 font-bold flex items-center gap-1.5">
                    <Ticket size={13} className="text-emerald-400" />
                    Cupons / Vouchers:
                    {appliedVouchers.length > 0 && (
                      <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 px-1.5 py-0.2 rounded-full text-[10px] font-black">
                        {appliedVouchers.length}
                      </span>
                    )}
                  </span>
                  {appliedVouchers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveVoucher()}
                      className="text-[11px] text-rose-400 hover:text-rose-300 font-bold flex items-center gap-1 hover:underline transition-colors"
                      title="Remover todos os cupons aplicados"
                    >
                      <X size={12} /> Limpar todos
                    </button>
                  )}
                </div>

                {/* Lista de Vouchers Aplicados */}
                {appliedVouchers.length > 0 && (
                  <div className="space-y-1.5 mb-2 max-h-36 overflow-y-auto pr-0.5">
                    {appliedVouchers.map((v, idx) => {
                      const tipo = String(v.TIPO_DESCONTO || v.tipo_desconto || 'VALOR').toUpperCase();
                      const val = cleanVal(v.VALOR_DESCONTO || v.valor_desconto);
                      const descItem = tipo === 'PORCENTAGEM' ? `${val}% OFF` : fmtMoeda(val);
                      return (
                        <div key={idx} className="p-2 bg-emerald-950/40 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-2 shadow-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                              <Ticket size={12} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-emerald-300 font-mono tracking-wider truncate flex items-center gap-1.5 flex-wrap">
                                <span>{v.sequentialCode || v.CODIGO || v.codigo}</span>
                                {v.progressLabel && (
                                  <span className="text-[9px] font-black text-amber-300 bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.2 rounded-md tracking-normal font-sans shadow-2xs">
                                    {v.progressLabel}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-emerald-400/80 truncate">
                                {v.NOME || v.nome || (tipo === 'PORCENTAGEM' ? `${val}% de desconto` : 'Voucher promocional')}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs font-black text-emerald-400">
                              -{descItem}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveVoucher(idx)}
                              className="p-1 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded transition-colors"
                              title="Remover este voucher"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    <div className="flex justify-between items-center px-1 text-[11px] font-bold text-emerald-400">
                      <span>Total Descontos em Vouchers:</span>
                      <span className="font-black">-{fmtMoeda(voucherDiscount)}</span>
                    </div>
                  </div>
                )}

                {/* Campo de Entrada para Adicionar Cupom / Voucher */}
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={voucherCodeInput}
                      onChange={(e) => {
                        setVoucherCodeInput(e.target.value.toUpperCase());
                        setVoucherError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleApplyVoucher();
                        }
                      }}
                      placeholder={appliedVouchers.length > 0 ? "+ Adicionar outro voucher..." : "Ex: PROMO50, VERAO10"}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold uppercase text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/50"
                    />
                    <button
                      type="button"
                      onClick={() => handleApplyVoucher()}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all active:scale-95 shadow-md shadow-emerald-950/40 shrink-0 flex items-center gap-1"
                    >
                      <Ticket size={12} />
                      {appliedVouchers.length > 0 ? '+ Adicionar' : 'Aplicar'}
                    </button>
                  </div>
                  {voucherError && (
                    <div className="text-[11px] text-rose-400 font-medium flex items-center gap-1">
                      <AlertTriangle size={11} className="shrink-0" />
                      <span>{voucherError}</span>
                    </div>
                  )}
                  {availableVouchersQuickList.length > 0 && (
                    <div className="pt-1">
                      <span className="text-[9.5px] uppercase font-bold text-slate-500 block mb-1">
                        Vouchers ativos (clique para aplicar — prioridade {selectedPOSCity || userFixedCity || 'Loja'}):
                      </span>
                      <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pr-0.5">
                        {availableVouchersQuickList.slice(0, 8).map((v) => {
                          const vCode = String(v.CODIGO || v.codigo || '').trim().toUpperCase();
                          const vTipo = String(v.TIPO_DESCONTO || v.tipo_desconto || 'VALOR').toUpperCase();
                          const vVal = cleanVal(v.VALOR_DESCONTO || v.valor_desconto);
                          const vTag = vTipo === 'PORCENTAGEM' ? `${vVal}%` : `R$ ${vVal.toFixed(0)}`;
                          const vUsed = parseInt(v.QUANTIDADE_USADA || v.quantidade_usada || 0, 10);
                          const vTot = parseInt(v.QUANTIDADE_TOTAL || v.quantidade_total || 0, 10);
                          return (
                            <button
                              key={v.id || vCode}
                              type="button"
                              onClick={() => handleApplyVoucher(vCode)}
                              className="px-2 py-0.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-bold text-emerald-300 transition-all flex items-center gap-1 cursor-pointer"
                              title={`${v.NOME || vCode} (${v.UNIDADE || 'Todas'}) • ${vUsed}/${vTot || '∞'} usados`}
                            >
                              <span className="font-mono font-black">{vCode}</span>
                              <span className="text-emerald-400/90">({vTag})</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* DESCONTO EXTRA (R$, % OU CORTESIA 100%) */}
              <div className="pt-1 pb-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-slate-400 font-bold text-xs">Desconto Extra:</span>
                    {/* Seletor Tipo: R$ ou % */}
                    <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setIsCortesia(false);
                          setDiscountType('VALOR');
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all flex items-center gap-0.5 ${
                          !isCortesia && discountType === 'VALOR'
                            ? 'bg-emerald-500 text-slate-950 shadow-xs'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title="Desconto em Reais (R$)"
                      >
                        <DollarSign size={10} /> R$
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCortesia(false);
                          setDiscountType('PORCENTAGEM');
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all flex items-center gap-0.5 ${
                          !isCortesia && discountType === 'PORCENTAGEM'
                            ? 'bg-fuchsia-500 text-white shadow-xs'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title="Desconto em Porcentagem (%)"
                      >
                        <Percent size={10} /> %
                      </button>
                    </div>
                    {/* Botão Cortesia (100% de Desconto) */}
                    <button
                      type="button"
                      onClick={handleToggleCortesia}
                      disabled={cart.length === 0}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all flex items-center gap-1 border disabled:opacity-40 disabled:cursor-not-allowed ${
                        isCortesia
                          ? 'bg-pink-500 text-white border-pink-400 shadow-md shadow-pink-500/30'
                          : 'bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 border-pink-500/40'
                      }`}
                      title="Aplicar 100% de desconto como Cortesia (zera todos os valores na OS)"
                    >
                      <Gift size={11} />
                      <span>{isCortesia ? 'Cortesia (100%) ✓' : 'Cortesia'}</span>
                    </button>
                  </div>

                  <div className="relative flex items-center">
                    <span className="absolute left-2.5 text-[11px] font-bold text-slate-500 pointer-events-none">
                      {discountType === 'PORCENTAGEM' ? '%' : 'R$'}
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={discountInput}
                      disabled={isCortesia}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (isCortesia) setIsCortesia(false);
                        if (val.includes('%')) {
                          setDiscountType('PORCENTAGEM');
                          setDiscountInput(val.replace('%', '').trim());
                        } else {
                          setDiscountInput(val);
                        }
                      }}
                      onBlur={(e) => {
                        const v = cleanVal(e.target.value);
                        if (v > 0) {
                          if (discountType === 'PORCENTAGEM') {
                            setDiscountInput(String(Math.min(100, v)));
                          } else {
                            setDiscountInput(v.toFixed(2).replace('.', ','));
                          }
                        } else {
                          setDiscountInput('');
                        }
                      }}
                      placeholder={discountType === 'PORCENTAGEM' ? '0' : '0,00'}
                      className="w-28 bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-2.5 py-1 text-right text-xs font-bold text-white focus:outline-none focus:border-emerald-500/50 disabled:opacity-60"
                    />
                  </div>
                </div>

                {/* Banner de Confirmação do Modo Cortesia (100% de Desconto) */}
                {isCortesia && subtotal > 0 && (
                  <div className="flex justify-between items-center text-[11px] font-bold text-pink-300 px-2.5 py-1.5 bg-pink-950/40 rounded-xl border border-pink-500/40">
                    <span className="flex items-center gap-1.5">
                      <Gift size={12} className="text-pink-400 shrink-0" />
                      Cortesia (100% de desconto — OS zerada):
                    </span>
                    <span className="font-black text-pink-200">-{fmtMoeda(discount)}</span>
                  </div>
                )}

                {/* Feedback do valor calculado em R$ quando porcentagem estiver selecionada */}
                {!isCortesia && discountType === 'PORCENTAGEM' && discount > 0 && subtotal > 0 && (
                  <div className="flex justify-between items-center text-[11px] font-bold text-fuchsia-400 px-2 py-1 bg-fuchsia-950/20 rounded-lg border border-fuchsia-500/20">
                    <span className="flex items-center gap-1">
                      <Percent size={10} /> Desconto de {cleanVal(discountInput)}%:
                    </span>
                    <span className="font-black">-{fmtMoeda(discount)}</span>
                  </div>
                )}
              </div>

              <div className={`p-3 bg-slate-950 rounded-2xl border flex justify-between items-center ${isCortesia ? 'border-pink-500/50' : 'border-slate-800'}`}>
                <span className="text-xs font-black uppercase text-slate-300 flex items-center gap-2">
                  <span>TOTAL DA COMPRA:</span>
                  {isCortesia && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-pink-500/20 text-pink-300 border border-pink-500/40">
                      🎁 CORTESIA
                    </span>
                  )}
                </span>
                <span className={`text-lg font-black ${isCortesia ? 'text-pink-400' : 'text-emerald-400'}`}>{fmtMoeda(totalFinal)}</span>
              </div>
            </div>

            {/* ─── FORMA DE PAGAMENTO & FECHAMENTO ──────────────────── */}
            <div className="space-y-3 border-t border-slate-800 pt-4">
              {isCortesia ? (
                <div className="p-3.5 rounded-2xl bg-pink-950/30 border border-pink-500/40 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-pink-300 flex items-center gap-1.5">
                      <Gift size={14} className="text-pink-400" />
                      Modo Cortesia (100% de Desconto)
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleCortesia}
                      className="text-[10px] font-bold text-slate-300 hover:text-white underline"
                    >
                      Remover Cortesia
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Valor dos produtos: <strong className="text-white">{fmtMoeda(subtotal)}</strong> • Desconto Cortesia (100%): <strong className="text-pink-300">-{fmtMoeda(discount)}</strong> • Total na OS: <strong className="text-emerald-400">R$ 0,00</strong>. Não gera cobrança no caixa nem parcelas em Contas a Receber.
                  </p>
                </div>
              ) : isVoucherFullCover ? (
                <div className="p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/40 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-emerald-300 flex items-center gap-1.5">
                      <Ticket size={14} className="text-emerald-400" />
                      Coberto 100% por Voucher
                    </span>
                    <span className="text-[10px] font-black text-emerald-200 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/40">
                      Total R$ 0,00
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Subtotal: <strong className="text-white">{fmtMoeda(subtotal)}</strong> • Desconto Voucher: <strong className="text-emerald-300">-{fmtMoeda(voucherDiscount)}</strong> • Saldo a cobrar: <strong className="text-emerald-400">R$ 0,00</strong>. Pode finalizar direto sem lançar pagamento no caixa.
                  </p>
                </div>
              ) : (
                <>
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1.5">
                  <CreditCard size={13} className="text-emerald-400" />
                  Forma de Pagamento
                </label>
                {payments.length > 0 && (
                  <span className="text-[10px] font-bold text-emerald-400">
                    {payments.length} fracionamento(s)
                  </span>
                )}
              </div>

              {/* STATUS DE COBERTURA / RESTANTE SE HOUVER FRACIONAMENTO */}
              {payments.length > 0 && (
                <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs font-bold transition-all ${
                  isFullyCovered
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                }`}>
                  <div className="flex items-center gap-1.5">
                    {isFullyCovered ? <CheckCircle2 size={15} className="text-emerald-400" /> : <AlertTriangle size={15} className="text-amber-400" />}
                    <span>{isFullyCovered ? 'Total Coberto!' : 'Falta Cobrir:'}</span>
                  </div>
                  <span className="font-black text-sm">
                    {isFullyCovered ? 'R$ 0,00' : fmtMoeda(remaining)}
                  </span>
                </div>
              )}

              {/* SELEÇÃO DO MÉTODO DESTE LANÇAMENTO */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 sm:gap-2">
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
                      if (p.id === 'carne' || p.id === 'combinar') {
                        setCurrentStage('restante');
                      } else if (payments.length === 0) {
                        setCurrentStage('entrada');
                      }
                    }}
                    className={`min-h-[42px] py-2 px-1 rounded-xl text-[11px] font-bold transition-all border flex items-center justify-center text-center leading-tight ${
                      currentMethod === p.id
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black shadow-lg shadow-emerald-500/20'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* SELETOR DE DESTINO DO PAGAMENTO (ENTRADA vs RESTANTE) - BOLETO E A COMBINAR SEMPRE RESTANTE */}
              {currentMethod !== 'carne' && currentMethod !== 'combinar' && (
                <div className="flex items-center justify-between gap-2 bg-slate-950/90 border border-slate-800 rounded-xl p-1.5">
                  <span className="text-[10px] font-black uppercase text-slate-400 pl-1.5 shrink-0">Referente a:</span>
                  <div className="flex items-center gap-1 flex-1 justify-end">
                    <button
                      type="button"
                      onClick={() => setCurrentStage('entrada')}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-all ${
                        currentStage !== 'restante'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      🟢 Entrada (Pago Hoje)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentStage('restante')}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-all ${
                        currentStage === 'restante'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      🟡 Restante (Falta)
                    </button>
                  </div>
                </div>
              )}

              {/* CAMPOS ESPECÍFICOS DO MÉTODO SELECIONADO */}
              <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                  <span className="text-xs text-slate-400 font-bold shrink-0">Valor deste Pagamento:</span>
                  <div className="relative w-full sm:w-auto sm:flex-1 sm:max-w-[140px]">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">R$</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={paymentInputVal}
                      onChange={e => setPaymentInputVal(e.target.value)}
                      onBlur={e => {
                        const v = cleanVal(e.target.value);
                        if (v > 0) setPaymentInputVal(v.toFixed(2).replace('.', ','));
                      }}
                      placeholder={(remaining > 0 ? remaining : totalFinal).toFixed(2).replace('.', ',')}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 sm:py-1.5 pl-8 pr-2.5 text-right text-xs text-white font-bold focus:outline-none focus:border-emerald-500/50"
                    />
                  </div>
                </div>

                {/* Se for Dinheiro */}
                {currentMethod === 'dinheiro' && (
                  <div className="space-y-2 pt-2 border-t border-slate-900">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                      <span className="text-xs text-slate-400 font-bold shrink-0">Valor Entregue pelo Cliente:</span>
                      <div className="relative w-full sm:w-auto sm:flex-1 sm:max-w-[140px]">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">R$</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={cashTendered}
                          onChange={e => setCashTendered(e.target.value)}
                          onBlur={e => {
                            const v = cleanVal(e.target.value);
                            if (v > 0) setCashTendered(v.toFixed(2).replace('.', ','));
                          }}
                          placeholder={(cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)).toFixed(2).replace('.', ',')}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 sm:py-1.5 pl-8 pr-2.5 text-right text-xs text-white font-bold focus:outline-none focus:border-emerald-500/50"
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

                {/* Se for Crédito ou Boleto */}
                {['carne', 'credito'].includes(currentMethod) && (
                  <div className="space-y-3 pt-2 border-t border-slate-900">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-bold">Parcelas:</span>
                      <select
                        value={payInstallments}
                        onChange={e => {
                          setPayInstallments(Number(e.target.value));
                          setCustomDueDates({});
                        }}
                        className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white font-bold"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map(n => (
                          <option key={n} value={n}>{n}x de {fmtMoeda((cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) / n)}</option>
                        ))}
                      </select>
                    </div>

                    {/* Datas de vencimento das parcelas exibidas EXCLUSIVAMENTE para Boleto */}
                    {currentMethod === 'carne' && (
                      <>
                        {selectedClientFinancials?.isInadimplente && (
                          <div className="p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs space-y-1.5 shadow-md shadow-rose-950/40">
                            <div className="flex items-center gap-2 font-black text-rose-300 uppercase tracking-wide text-[11px]">
                              <AlertOctagon size={16} className="text-rose-400 shrink-0 animate-pulse" />
                              Risco de Inadimplência no Boleto
                            </div>
                            <p className="text-slate-300 text-[11px] leading-relaxed">
                              O cliente possui parcelas vencidas no valor de <strong className="text-rose-400 font-bold">{fmtMoeda(selectedClientFinancials.totalVencido || selectedClientFinancials.totalAberto)}</strong>. Recomenda-se receber as pendências anteriores antes de emitir um novo boleto.
                            </p>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400 font-bold">1º Vencimento:</span>
                          <input
                            type="date"
                            value={payFirstDueDate}
                            onChange={e => {
                              const rawVal = e.target.value;
                              const check = ensureFutureInstallmentDueDate(rawVal, posSaleDate);
                              if (check.adjusted) {
                                setPayFirstDueDate(check.dateIso);
                                const [y, m, d] = check.dateIso.split('-');
                                setDueDateAutoFixNote(`Ano ajustado automaticamente para ${y} (${d}/${m}/${y}) — vencimento não pode ser anterior à data da venda.`);
                              } else {
                                setPayFirstDueDate(rawVal);
                                setDueDateAutoFixNote('');
                              }
                              setCustomDueDates({});
                            }}
                            className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1 text-xs text-white font-bold"
                          />
                        </div>
                        {dueDateAutoFixNote && (
                          <div className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 font-semibold">
                            <Calendar size={12} className="shrink-0 text-amber-400" />
                            <span>{dueDateAutoFixNote}</span>
                          </div>
                        )}

                        {/* TODAS AS DATAS DE VENCIMENTO DAS PARCELAS (BOLETO) */}
                        {payInstallments > 1 && (
                          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 space-y-2">
                            <div className="flex items-center justify-between text-[11px] text-emerald-400 font-bold border-b border-slate-800 pb-1.5">
                              <span className="flex items-center gap-1.5 uppercase tracking-wider font-black">
                                <Calendar size={13} /> Todas as Datas ({payInstallments}x)
                              </span>
                              <span className="text-slate-400">
                                {fmtMoeda((cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) / payInstallments)} / parc
                              </span>
                            </div>
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {Array.from({ length: payInstallments }, (_, i) => {
                                const num = i + 1;
                                const calculatedDate = getInstallmentDate(payFirstDueDate, i);
                                const currentDateVal = customDueDates[num] || calculatedDate;
                                const valPerParc = (cleanVal(paymentInputVal) || (remaining > 0 ? remaining : totalFinal)) / payInstallments;
                                return (
                                  <div key={num} className="bg-slate-950 px-2.5 py-1.5 rounded-lg border border-slate-800 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-black text-slate-300">
                                      {num}ª Parcela ({fmtMoeda(valPerParc)}):
                                    </span>
                                    <input
                                      type="date"
                                      value={currentDateVal}
                                      onChange={e => setCustomDueDates(prev => ({ ...prev, [num]: e.target.value }))}
                                      className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* SELETOR DE TITULAR DAS PARCELAS DO BOLETO (CLIENTE TITULAR vs RESPONSÁVEL LEGAL) */}
                        <div className="p-3 bg-slate-900/95 rounded-xl border border-indigo-500/40 space-y-2 mt-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase text-indigo-300 flex items-center gap-1.5">
                              <Users size={12} className="text-amber-400" />
                              Titular / Pagador das Parcelas:
                            </span>
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              {boletoTitularType === 'responsavel' ? '🛡️ Responsável Legal' : '👤 Cliente Titular'}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setBoletoTitularType('cliente')}
                              className={`p-2 rounded-xl border text-left transition-all ${
                                boletoTitularType === 'cliente'
                                  ? 'bg-emerald-500/20 border-emerald-500/50 text-white shadow-sm'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase">👤 Cliente Titular</span>
                                {boletoTitularType === 'cliente' && <CheckCircle2 size={12} className="text-emerald-400" />}
                              </div>
                              <p className="text-[10px] font-bold text-slate-200 truncate mt-0.5">
                                {selectedClient?.['Nome Completo'] || selectedClient?.['NOME'] || 'Cliente'}
                              </p>
                              {(selectedClient?.['CPF / CNPJ'] || selectedClient?.['CPF']) && (
                                <p className="text-[9px] text-slate-400 font-mono">
                                  CPF: {selectedClient?.['CPF / CNPJ'] || selectedClient?.['CPF']}
                                </p>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => setBoletoTitularType('responsavel')}
                              className={`p-2 rounded-xl border text-left transition-all ${
                                boletoTitularType === 'responsavel'
                                  ? 'bg-amber-500/20 border-amber-500/50 text-white shadow-sm'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase">🛡️ Responsável</span>
                                {boletoTitularType === 'responsavel' && <CheckCircle2 size={12} className="text-amber-400" />}
                              </div>
                              <p className="text-[10px] font-bold text-amber-200 truncate mt-0.5">
                                {customRespName || selectedClient?.['Responsável Nome'] || selectedClient?.['Responsável'] || selectedClient?.['responsavelNome'] || 'Informar Responsável'}
                              </p>
                              {(customRespCpf || selectedClient?.['Responsável CPF']) ? (
                                <p className="text-[9px] text-amber-300/70 font-mono">
                                  CPF: {customRespCpf || selectedClient?.['Responsável CPF']}
                                </p>
                              ) : (
                                <p className="text-[9px] text-slate-500">(Clique para preencher)</p>
                              )}
                            </button>
                          </div>

                          {boletoTitularType === 'responsavel' && (
                            <div className="bg-slate-950 p-2.5 rounded-lg border border-amber-500/30 space-y-2 mt-1">
                              <span className="text-[10px] font-bold text-amber-300 block">
                                Dados do Responsável Legal / Financeiro:
                              </span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                <div>
                                  <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">Nome do Responsável</label>
                                  <input
                                    type="text"
                                    value={customRespName}
                                    onChange={e => setCustomRespName(e.target.value)}
                                    placeholder="Nome completo do responsável"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-500"
                                  />
                                </div>
                                <div>
                                  <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">CPF do Responsável</label>
                                  <input
                                    type="text"
                                    value={customRespCpf}
                                    onChange={e => setCustomRespCpf(e.target.value)}
                                    placeholder="000.000.000-00"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* BOTÃO PARA DIVIDIR / FRACIONAR O PAGAMENTO */}
                <button
                  type="button"
                  onClick={handleAddPayment}
                  disabled={payments.length > 0 && isFullyCovered}
                  className={`w-full py-2.5 rounded-xl border font-bold text-xs transition-all flex items-center justify-center gap-1.5 ${
                    payments.length > 0 && isFullyCovered
                      ? 'bg-slate-900/50 text-slate-500 border-slate-800 cursor-not-allowed'
                      : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border-indigo-500/30'
                  }`}
                >
                  {payments.length > 0 && isFullyCovered ? (
                    <span>✅ Total da Venda já Coberto ({fmtMoeda(totalFinal)})</span>
                  ) : (
                    <>
                      <Plus size={14} />
                      <span>
                        + Dividir / Adicionar Pagamento {
                          (cleanVal(paymentInputVal) || (currentMethod === 'dinheiro' ? cleanVal(cashTendered) : 0)) > 0
                            ? `de ${fmtMoeda(cleanVal(paymentInputVal) || cleanVal(cashTendered))}`
                            : (remaining > 0 ? `de ${fmtMoeda(remaining)}` : '')
                        }
                      </span>
                    </>
                  )}
                </button>
              </div>

              {/* LISTA DE PAGAMENTOS FRACIONADOS JÁ ADICIONADOS */}
              {payments.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-black uppercase text-slate-400">Pagamentos Lançados nesta Venda:</span>
                    <button
                      type="button"
                      onClick={() => setPayments([])}
                      className="text-[10px] font-bold text-rose-400 hover:underline"
                    >
                      Limpar Pagamentos
                    </button>
                  </div>
                  {payments.map(p => {
                    const isBoletoItem = p.metodo === 'carne' || p.metodo === 'boleto';
                    const isCombinarItem = p.metodo === 'combinar';
                    const isRestanteItem = isBoletoItem || isCombinarItem || p.stage === 'restante';
                    return (
                      <div key={p.id} className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex justify-between items-center text-xs">
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5">
                            {!isBoletoItem && !isCombinarItem ? (
                              <button
                                type="button"
                                onClick={() => togglePaymentStage(p.id)}
                                title="Clique para alternar entre Entrada (Pago Hoje) e Restante (Falta)"
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-black uppercase border transition-all ${
                                  isRestanteItem
                                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                }`}
                              >
                                {isRestanteItem ? 'Restante' : 'Entrada'}
                              </button>
                            ) : (
                              <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                Restante
                              </span>
                            )}
                            <p className="font-bold text-white truncate">{p.texto}</p>
                          </div>
                          {isBoletoItem && (
                            <p className={`text-[9.5px] font-semibold mt-0.5 pl-1 flex items-center gap-1 ${
                              (p.boletoTitularTipo || boletoTitularType) === 'responsavel' ? 'text-amber-300' : 'text-emerald-300'
                            }`}>
                              <Users size={11} className="shrink-0 text-amber-400" />
                              Titular do Boleto: {(p.boletoTitularTipo || boletoTitularType) === 'responsavel' ? '🛡️ Responsável' : '👤 Cliente'} ({p.boletoPagadorNome || (boletoTitularType === 'responsavel' ? (customRespName || selectedClient?.['Responsável Nome'] || 'Responsável') : (selectedClient?.['Nome Completo'] || selectedClient?.['NOME'] || 'Cliente'))})
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`font-black ${isRestanteItem ? 'text-amber-400' : 'text-emerald-400'}`}>{fmtMoeda(p.valor)}</span>
                          <button
                            type="button"
                            onClick={() => removePayment(p.id)}
                            className="text-slate-500 hover:text-rose-400 transition-colors p-1"
                            title="Remover Pagamento"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {payments.some(p => p.metodo === 'carne' || p.metodo === 'boleto') && currentMethod !== 'carne' && (
                    <div className="p-2.5 bg-indigo-950/40 rounded-xl border border-indigo-500/30 space-y-2 mt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase text-indigo-300 flex items-center gap-1.5">
                          <Users size={12} className="text-amber-400" />
                          Titular do Carnê / Boleto:
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setBoletoTitularType('cliente');
                              setPayments(prev => prev.map(pay => (pay.metodo === 'carne' || pay.metodo === 'boleto') ? {
                                ...pay,
                                boletoTitularTipo: 'cliente',
                                boletoPagadorNome: selectedClient?.['Nome Completo'] || selectedClient?.['NOME'] || 'Cliente',
                                boletoPagadorCpf: selectedClient?.['CPF / CNPJ'] || selectedClient?.['CPF'] || ''
                              } : pay));
                            }}
                            className={`px-2 py-0.5 rounded text-[9px] font-bold border transition-all ${
                              boletoTitularType === 'cliente'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-black'
                                : 'bg-slate-900 text-slate-400 border-slate-800'
                            }`}
                          >
                            👤 Cliente
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBoletoTitularType('responsavel');
                              setPayments(prev => prev.map(pay => (pay.metodo === 'carne' || pay.metodo === 'boleto') ? {
                                ...pay,
                                boletoTitularTipo: 'responsavel',
                                boletoPagadorNome: customRespName || selectedClient?.['Responsável Nome'] || 'Responsável',
                                boletoPagadorCpf: customRespCpf || selectedClient?.['Responsável CPF'] || ''
                              } : pay));
                            }}
                            className={`px-2 py-0.5 rounded text-[9px] font-bold border transition-all ${
                              boletoTitularType === 'responsavel'
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-black'
                                : 'bg-slate-900 text-slate-400 border-slate-800'
                            }`}
                          >
                            🛡️ Responsável
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
                </>
              )}

              {/* CAMPO DE DATA E HORÁRIO DA VENDA (OPÇÃO RETROATIVA/CUSTOMIZADA) */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Calendar size={14} className="text-sky-400 shrink-0" />
                    <div>
                      <span className="font-bold text-slate-200 block text-[11px]">Data & Horário da Venda</span>
                      <span className="text-[9px] text-slate-400">Registrado em tudo: Venda, OS, Comprovante e Caixa</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setPosSaleDate(getLocalTodayIso(now));
                      setPosSaleTime(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 rounded-lg transition-all active:scale-95 cursor-pointer shadow-sm"
                    title="Definir data e horário para agora"
                  >
                    <Clock size={11} className="text-sky-400" />
                    Agora
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[9px] font-semibold text-slate-400 block uppercase tracking-wider">Data</label>
                    <input
                      type="date"
                      value={posSaleDate}
                      onChange={(e) => setPosSaleDate(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2 py-1.5 text-xs text-white font-bold outline-none cursor-pointer"
                      title="Data do registro"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-semibold text-slate-400 block uppercase tracking-wider">Horário</label>
                    <div className="relative">
                      <input
                        type="time"
                        value={posSaleTime}
                        onChange={(e) => setPosSaleTime(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2 py-1.5 text-xs text-white font-bold outline-none cursor-pointer"
                        title="Horário do registro"
                      />
                    </div>
                  </div>
                </div>

                {posSaleDate !== getLocalTodayIso() && (
                  <div className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-medium">
                    <Info size={12} className="shrink-0 text-amber-400" />
                    <span>Data modificada: esta venda e suas movimentações financeiras serão registradas em <strong>{posSaleDate.split('-').reverse().join('/')} às {posSaleTime}</strong>.</span>
                  </div>
                )}
              </div>

              {/* BOTÃO PRINCIPAL: FINALIZAR VENDA NO CAIXA */}
              <button
                type="button"
                onClick={handleFinalizeSale}
                disabled={isFinalizingSale || cart.length === 0 || (payments.length > 0 && !isFullyCovered)}
                className={`w-full py-4 rounded-2xl font-black text-sm uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-xl ${
                  isFinalizingSale
                    ? 'bg-emerald-600/60 text-white cursor-wait opacity-80'
                    : cart.length > 0 && (payments.length === 0 || isFullyCovered)
                      ? selectedClient
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-500/30 active:scale-[0.98] cursor-pointer'
                        : 'bg-sky-500/20 text-sky-300 border border-sky-500/40 hover:bg-sky-500/30 cursor-pointer shadow-lg shadow-sky-500/10'
                      : payments.length > 0 && !isFullyCovered
                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30 cursor-not-allowed'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
                }`}
              >
                {isFinalizingSale ? (
                  <>
                    <Loader2 size={18} className="animate-spin text-white" />
                    <span>Finalizando Venda e Gerando Comprovante...</span>
                  </>
                ) : (
                  <>
                    {payments.length > 0 && !isFullyCovered ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
                    {cart.length === 0 
                      ? 'Adicione Produtos ao Carrinho' 
                      : !selectedClient 
                        ? 'Clique para Selecionar o Cliente' 
                        : payments.length > 0 && !isFullyCovered
                          ? `Falta Cobrir ${fmtMoeda(remaining)} (Adicione o Restante)`
                          : isCortesia
                            ? '🎁 Finalizar Cortesia (R$ 0,00)'
                            : `Finalizar Venda no Caixa (${fmtMoeda(totalFinal)})`
                    }
                  </>
                )}
              </button>

            </div>
          </div>

        </div>

      </div>

      {/* ─── BARRA FLUTUANTE INFERIOR DO CARRINHO EM DISPOSITIVOS MÓVEIS ─── */}
      {mobileTab === 'produtos' && cart.length > 0 && (
        <div className="lg:hidden fixed bottom-3 left-3 right-3 z-30 animate-in slide-in-from-bottom-3 duration-200">
          <button
            type="button"
            onClick={() => {
              setMobileTab('carrinho');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 text-slate-950 font-black py-3 px-4 rounded-2xl shadow-2xl flex items-center justify-between border border-emerald-400/50 active:scale-95 transition-transform"
          >
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-xl bg-slate-950/20 text-slate-950">
                <ShoppingCart size={16} />
              </span>
              <span className="text-xs uppercase tracking-wide font-black">
                {cart.reduce((a, b) => a + b.qtd, 0)} {cart.reduce((a, b) => a + b.qtd, 0) === 1 ? 'item' : 'itens'} no carrinho
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono">
              <span className="text-sm font-black">{fmtMoeda(totalFinal)}</span>
              <span className="text-[10px] font-black uppercase bg-slate-950 text-emerald-400 px-2 py-1 rounded-lg shadow-sm">
                Finalizar &rarr;
              </span>
            </div>
          </button>
        </div>
      )}

      {/* ─── MODAL DE SUCESSO & IMPRESSÃO ─────────────────────────── */}
      {completedSale && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-6 md:p-8 max-w-xl w-full max-h-[92vh] overflow-y-auto erp-scroll shadow-2xl text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20 animate-bounce">
              <CheckCircle2 size={32} />
            </div>

            <div>
              <h3 className="text-xl font-black text-white uppercase tracking-tight">Venda Concluída com Sucesso!</h3>
              <p className="text-xs text-slate-400 font-bold mt-1">
                Cliente: <span className="text-white">{completedSale.CLIENTE}</span>
              </p>
              <p className="text-2xl font-black text-emerald-400 mt-2">{fmtMoeda(completedSale.valorTotal)}</p>
              {/* Itens da Venda com Descrições e Detalhes */}
              {completedSale.itens && completedSale.itens.length > 0 && (
                <div className="mt-2 space-y-1 text-left bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs">
                  <span className="text-[10px] font-black uppercase text-indigo-400 block mb-1">
                    Itens da Venda ({completedSale.itens.length}):
                  </span>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto erp-scroll pr-1">
                    {completedSale.itens.map((it, idx) => (
                      <div key={idx} className="border-b border-slate-900 last:border-0 pb-1 last:pb-0">
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-bold text-white">
                            {it.qtd || it.quantidade || 1}x {it.nome || it.produto || it.PRODUTO}
                          </span>
                          <span className="font-semibold text-emerald-400">
                            {fmtMoeda((cleanVal(it.preco || it.valor) || 0) * (it.qtd || it.quantidade || 1))}
                          </span>
                        </div>
                        {(it.detalhes || it.descricao || it.cor || it.material || it.tratamento || it.referenciaSku) && (
                          <p className="text-[10px] text-slate-400 italic">
                            {[
                              it.detalhes,
                              (it.descricao && it.descricao !== it.nome && it.descricao !== it.detalhes) ? it.descricao : '',
                              it.referenciaSku ? `Ref: ${it.referenciaSku}` : '',
                              it.cor ? `Cor: ${it.cor}` : '',
                              it.material ? `Material: ${it.material}` : '',
                              it.tratamento ? `Tratamento: ${it.tratamento}` : ''
                            ].filter(Boolean).filter((val, i, arr) => arr.indexOf(val) === i).join(' | ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Titular Selecionado do Boleto / Carnê */}
              {(completedSale.boletoTitularTipo || completedSale.BOLETO_TITULAR_TIPO) && (
                <div className="mt-2 p-2.5 rounded-xl bg-indigo-950/40 border border-indigo-500/30 text-left text-xs flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-indigo-300 flex items-center gap-1.5">
                    <Users size={13} className="text-amber-400" />
                    Titular das Parcelas / Carnê:
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    (completedSale.boletoTitularTipo || completedSale.BOLETO_TITULAR_TIPO) === 'responsavel'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  }`}>
                    {(completedSale.boletoTitularTipo || completedSale.BOLETO_TITULAR_TIPO) === 'responsavel'
                      ? `🛡️ Responsável (${completedSale.boletoPagadorNome || completedSale.BOLETO_PAGADOR_NOME || 'Responsável Legal'})`
                      : `👤 Cliente Titular (${completedSale.boletoPagadorNome || completedSale.BOLETO_PAGADOR_NOME || completedSale.CLIENTE})`
                    }
                  </span>
                </div>
              )}

              <div className="mt-2 space-y-1 text-left bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs">
                <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Pagamentos Efetuados:</span>
                {completedSale.pagamentosLista && completedSale.pagamentosLista.map((p, idx) => (
                  <p key={idx} className="text-slate-300">• {p.texto}</p>
                ))}
              </div>
            </div>

            {/* ─── BLOCO DE PÓS-VENDA, MARKETING & REDES SOCIAIS (HOSTINGER MYSQL) ─── */}
            <div className="bg-slate-950/90 border border-indigo-500/30 rounded-2xl p-4 text-left space-y-3 shadow-inner">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <Sparkles size={16} className="text-amber-400" />
                  <span className="text-xs font-black uppercase text-indigo-300 tracking-wide">
                    📱 Pós-Venda, Marketing & Redes Sociais (Hostinger MySQL)
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  OS: <strong className="text-white">{postSaleForm.os || completedSale?.['OS DA VENDA'] || completedSale?.numeroOS || 'A Definir'}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Nome do Cliente</label>
                  <input
                    type="text"
                    value={postSaleForm.cliente}
                    onChange={(e) => setPostSaleForm(prev => ({ ...prev, cliente: e.target.value }))}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                    placeholder="Nome do cliente"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">WhatsApp / Telefone</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={postSaleForm.telefone}
                      onChange={(e) => setPostSaleForm(prev => ({ ...prev, telefone: e.target.value }))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
                      placeholder="(00) 00000-0000"
                    />
                    {postSaleForm.telefone && (
                      <button
                        type="button"
                        onClick={handleOpenWhatsAppPostSale}
                        title="Chamar cliente no WhatsApp"
                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg flex items-center justify-center transition-colors shadow shrink-0"
                      >
                        <WhatsAppIcon size={14} className="text-white" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Instagram (@)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={postSaleForm.instagram}
                      onChange={(e) => setPostSaleForm(prev => ({ ...prev, instagram: e.target.value }))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-pink-500 font-mono"
                      placeholder="@perfil.cliente"
                    />
                    {postSaleForm.instagram && (
                      <button
                        type="button"
                        onClick={handleOpenInstagramProfile}
                        title="Abrir perfil no Instagram"
                        className="px-2.5 py-1.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white rounded-lg flex items-center justify-center transition-colors shadow shrink-0"
                      >
                        <InstagramIcon size={14} className="text-white" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Código Voucher</label>
                  <input
                    type="text"
                    value={postSaleForm.voucher}
                    onChange={(e) => setPostSaleForm(prev => ({ ...prev, voucher: e.target.value.toUpperCase() }))}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 font-mono uppercase focus:outline-none focus:border-amber-500"
                    placeholder="Ex: PROMO10, VOUCHER50"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Ação de Pós-Venda</label>
                  <select
                    value={postSaleForm.tipoPosVenda}
                    onChange={(e) => setPostSaleForm(prev => ({ ...prev, tipoPosVenda: e.target.value }))}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="Acompanhamento de Adaptação (15 dias)">Acompanhamento de Adaptação (15 dias)</option>
                    <option value="Renovação de Receita Anual (1 ano)">Renovação de Receita Anual (1 ano)</option>
                    <option value="Pesquisa de Satisfação & Feedback">Pesquisa de Satisfação & Feedback</option>
                    <option value="Entrega de Óculos Concluída">Entrega de Óculos Concluída</option>
                    <option value="Fidelização / Indicação Amigos">Fidelização / Indicação Amigos</option>
                    <option value="Outros">Outros</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Outras Redes (Facebook / TikTok)</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={postSaleForm.facebook}
                      onChange={(e) => setPostSaleForm(prev => ({ ...prev, facebook: e.target.value }))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-blue-500"
                      placeholder="Facebook"
                    />
                    <input
                      type="text"
                      value={postSaleForm.tiktok}
                      onChange={(e) => setPostSaleForm(prev => ({ ...prev, tiktok: e.target.value }))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-teal-500"
                      placeholder="TikTok"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Observações de Pós-Venda</label>
                <input
                  type="text"
                  value={postSaleForm.obsPosVenda}
                  onChange={(e) => setPostSaleForm(prev => ({ ...prev, obsPosVenda: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                  placeholder="Ex: Cliente prefere contato após as 14h; lente multifocal nova"
                />
              </div>

              {/* Status da Sincronização */}
              {postSaleForm.syncStatus === 'saved' && (
                <div className="bg-emerald-500/15 border border-emerald-500/40 rounded-xl p-2.5 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  <span>{postSaleForm.syncMessage}</span>
                </div>
              )}
              {postSaleForm.syncStatus === 'error' && (
                <div className="bg-rose-500/15 border border-rose-500/40 rounded-xl p-2.5 text-xs text-rose-300 flex items-center gap-2">
                  <AlertTriangle size={16} className="text-rose-400 shrink-0" />
                  <span>{postSaleForm.syncMessage}</span>
                </div>
              )}

              {/* Botões do Bloco Pós-Venda */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={postSaleForm.syncStatus === 'saving'}
                  onClick={handleSavePostSaleToMySQL}
                  className="flex-1 min-w-[200px] py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20 active:scale-95"
                >
                  {postSaleForm.syncStatus === 'saving' ? (
                    <>
                      <Loader2 size={14} className="animate-spin text-white" />
                      <span>Gravando no MySQL...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} className="text-amber-300" />
                      <span>Salvar no MySQL (Vendas, Marketing & Voucher)</span>
                    </>
                  )}
                </button>

                {postSaleForm.telefone && (
                  <button
                    type="button"
                    onClick={handleOpenWhatsAppPostSale}
                    className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 shadow active:scale-95"
                    title="Enviar mensagem de agradecimento no WhatsApp"
                  >
                    <WhatsAppIcon size={14} className="text-white" />
                    <span>Agradecer no WhatsApp</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={() => handlePrintReceipt(completedSale)}
                className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-sm rounded-2xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-95"
              >
                <Receipt size={18} /> 🧾 Imprimir Comprovante de Venda
              </button>

              <button
                type="button"
                onClick={() => {
                  const cachedOSPrint = osPrintData || lastSavedOSPrintDataRef.current;
                  if (completedSale?.['OS DA VENDA'] && cachedOSPrint) {
                    setReceiptPrintData(null);
                    setCashVoucherPrintData(null);
                    setCashClosingPdfData(null);
                    setCashContabilSheetData(null);
                    setOsPrintData(cachedOSPrint);
                    setTimeout(() => {
                      window.print();
                    }, 350);
                  } else {
                    setIsOSModalOpen(true);
                  }
                }}
                className="w-full py-3.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white font-black text-sm rounded-2xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-sky-600/25 active:scale-95"
              >
                <ClipboardList size={18} /> {completedSale?.isMultiOS && completedSale?.allLinkedOS ? `📋 Imprimir Ordens de Serviço (${completedSale.allLinkedOS.join(', ')})` : (completedSale?.['OS DA VENDA'] ? `📋 Imprimir Ordem de Serviço (${completedSale['OS DA VENDA']})` : '📋 Gerar e Imprimir Ordem de Serviço (OS)')}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (completedSale?.isMultiOS && Array.isArray(completedSale?.allLinkedOS)) {
                    const multiList = (osPrintData?.multiOrders && osPrintData.multiOrders.length > 0)
                      ? osPrintData.multiOrders.map(o => ({
                          ...completedSale,
                          ...o,
                          numeroOS: o.numeroOS,
                          osNumber: o.numeroOS,
                          OS: o.numeroOS,
                          'OS DA VENDA': o.numeroOS,
                          armacao: o.armacao || '',
                          lente: o.lente || '',
                          odEsf: o.odEsf || '',
                          odCil: o.odCil || '',
                          odEixo: o.odEixo || '',
                          odDnp: o.odDnp || '',
                          odAlt: o.odAlt || '',
                          oeEsf: o.oeEsf || '',
                          oeCil: o.oeCil || '',
                          oeEixo: o.oeEixo || '',
                          oeDnp: o.oeDnp || '',
                          oeAlt: o.oeAlt || '',
                          adicao: o.adicao || ''
                        }))
                      : completedSale.allLinkedOS.map(num => ({
                          ...completedSale,
                          numeroOS: num,
                          osNumber: num,
                          OS: num,
                          'OS DA VENDA': num
                        }));

                    setLabelModalData({
                      ...completedSale,
                      multiItems: multiList
                    });
                  } else {
                    setLabelModalData(completedSale);
                  }
                }}
                className="w-full py-3 bg-gradient-to-r from-amber-500/20 to-amber-600/20 hover:from-amber-500/30 hover:to-amber-600/30 border border-amber-500/40 text-amber-300 font-black text-xs rounded-2xl transition-all flex items-center justify-center gap-2 active:scale-95"
              >
                <Tag size={16} /> 🏷️ Imprimir Etiqueta Térmica (50x30mm)
              </button>

              <button
                type="button"
                onClick={handleResetForNewSale}
                className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl transition-all"
              >
                ✨ Iniciar Nova Venda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL OFICIAL DE GERAÇÃO DE OS (COM CÓDIGO POR CIDADE: CAJ, REG, JAC, EXT) */}
      {isOSModalOpen && osModalClientData && (
        <OSGeneratorModal
          isOpen={isOSModalOpen}
          onClose={() => setIsOSModalOpen(false)}
          clientData={osModalClientData}
          saleData={completedSale}
          selectedCity={normalizeStoreCity(
            completedSale?.selectedCity ||
            completedSale?.UNIDADE ||
            completedSale?.LOJA ||
            selectedPOSCity ||
            userFixedCity,
            'Cajati'
          )}
          initialCity={normalizeStoreCity(
            completedSale?.selectedCity ||
            completedSale?.UNIDADE ||
            completedSale?.LOJA ||
            selectedPOSCity ||
            userFixedCity,
            'Cajati'
          )}
          onSaveAndPrint={handleSaveOSFromModal}
          lentesData={erpLentes}
          armacoesData={erpArmacoes}
          salesData={salesData}
          currentUser={currentUser}
          receberData={receberData}
          clientsData={clientsData}
          vouchersData={vouchersData}
        />
      )}

      {/* COMPONENTE DE IMPRESSÃO DO COMPROVANTE DE VENDA */}
      {receiptPrintData && (
        <PrintableReceipt
          saleData={receiptPrintData}
          clientData={savedClientForOS || { 'Nome Completo': receiptPrintData?.CLIENTE }}
        />
      )}

      {/* COMPONENTE DE IMPRESSÃO DA ORDEM DE SERVIÇO OFICIAL */}
      {osPrintData && (
        <PrintableOS
          osData={{ ...osPrintData, itens: osPrintData.itens || completedSale?.itens || cart }}
          clientData={savedClientForOS || { 'Nome Completo': completedSale?.CLIENTE, itens: completedSale?.itens || cart }}
        />
      )}

      {/* COMPONENTE DE IMPRESSÃO DE SANGRIA / SUPRIMENTO / FECHAMENTO (80mm) */}
      {cashVoucherPrintData && (
        <PrintableCashVoucher
          type={cashVoucherPrintData.type}
          data={cashVoucherPrintData.data}
          unit={cashVoucherPrintData.unit || cashVoucherPrintData.data?.unidade || selectedPOSCity}
          operator={cashVoucherPrintData.operator || cashVoucherPrintData.data?.operador || currentUser?.username || 'Caixa'}
        />
      )}

      {/* RELATÓRIO OFICIAL DE FECHAMENTO DE CAIXA EM PDF (A4) - FORMATO CONTÁBIL DA FOTO */}
      {cashClosingPdfData && (
        <PrintableCashMovementSheet
          closingData={cashClosingPdfData.closingData}
          movements={cashClosingPdfData.movements}
          storeName={cashClosingPdfData.storeName || cashClosingPdfData.closingData?.unidade || selectedPOSCity}
          shiftNumber={cashClosingPdfData.shiftNumber || cashClosingPdfData.closingData?.id || ''}
          dateStr={cashClosingPdfData.periodLabel || cashClosingPdfData.closingData?.dataFechamento || ''}
        />
      )}

      {/* FICHA CONTÁBIL DE MOVIMENTO DE CAIXA EM A4 (MODELO DA FOTO) */}
      {cashContabilSheetData && (
        <PrintableCashMovementSheet
          closingData={cashContabilSheetData.closingData}
          movements={cashContabilSheetData.movements}
          storeName={cashContabilSheetData.storeName || cashContabilSheetData.closingData?.unidade || selectedPOSCity}
          shiftNumber={cashContabilSheetData.shiftNumber}
          dateStr={cashContabilSheetData.dateStr}
        />
      )}

      {/* MODAL DE CONTROLE DE CAIXA, TURNOS, SANGRIA & FECHAMENTO */}
      <CashManagementModal
        isOpen={cashModalState.isOpen}
        modalType={cashModalState.type}
        onClose={() => setCashModalState({ isOpen: false, type: 'ABERTURA' })}
        activeSession={activeSession}
        selectedCity={selectedPOSCity}
        currentUser={currentUser}
        cashMovements={cashMovements}
        salesData={salesData}
        onOpenCash={handleOpenCash}
        onAddSangria={handleAddSangria}
        onAddSuprimento={handleAddSuprimento}
        onCloseCash={handleCloseCash}
        onTriggerPrint={handleTriggerCashPrint}
      />

      {/* MODAL DE HISTÓRICO & AUDITORIA DE CAIXA */}
      <CashHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
        cashMovements={cashMovements}
        salesData={salesData}
        receberData={receberData || data?.['CONTAS_RECEBER'] || []}
        selectedCity={selectedPOSCity}
        currentUser={currentUser}
        onTriggerPrint={handleTriggerCashPrint}
        onUpdateRow={onUpdateRow}
        onDeleteRow={onDeleteRow}
      />

      {/* MODAL DE IMPRESSÃO DE ETIQUETAS TÉRMICAS (50x30mm) */}
      <PrintableLabelModal
        isOpen={Boolean(labelModalData)}
        onClose={() => setLabelModalData(null)}
        data={labelModalData}
        defaultType={(labelModalData?.numeroOS || labelModalData?.OS || labelModalData?.['OS DA VENDA']) ? 'envelope_lab' : 'armacao'}
      />

      {/* ─── MODAL DE CADASTRO RÁPIDO DE CLIENTE (SEM PERDER O CARRINHO) ─── */}
      {isQuickClientModalOpen && (
        <div className="fixed inset-0 z-[9990] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden p-4 sm:p-6 space-y-4 sm:space-y-5 animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            {/* Cabeçalho */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center font-bold">
                  <UserPlus size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Cadastro Rápido de Cliente</h3>
                  <p className="text-xs text-slate-400">Cadastre e vincule ao PDV sem perder os produtos do carrinho.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickClientModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800/60 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-all"
              >
                <X size={16} />
              </button>
            </div>

            {quickClientError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold space-y-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>{quickClientError}</span>
                </div>
                {quickClientMatchedExisting && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedClient(quickClientMatchedExisting);
                      setQuickClientMatchedExisting(null);
                      setQuickClientError('');
                      setIsQuickClientModalOpen(false);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-black transition-all cursor-pointer"
                  >
                    ✓ Selecionar cliente já cadastrado: {quickClientMatchedExisting['Nome Completo'] || quickClientMatchedExisting['NOME'] || 'Cliente'}
                  </button>
                )}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isSavingQuickClient) return;
                setQuickClientError('');
                setQuickClientMatchedExisting(null);

                const cleanNome = normalizePersonName(quickClientForm.nome);
                if (!cleanNome || cleanNome.length < 2) {
                  setQuickClientError('Por favor, informe o nome completo do cliente.');
                  return;
                }

                const cleanCpf = String(quickClientForm.cpf || '').trim();
                if (cleanCpf && !isValidCpfCnpj(cleanCpf)) {
                  setQuickClientError('O CPF/CNPJ informado é inválido. Corrija os dígitos ou deixe em branco.');
                  return;
                }

                // 🛡️ Impede criar cadastro duplicado no PDV (normaliza espaços/acentos e checa CPF)
                const dupCheck = checkClientDuplicate(
                  { 'Nome Completo': cleanNome, 'CPF / CNPJ': cleanCpf },
                  null,
                  clientsData || []
                );
                if (dupCheck.isDuplicate) {
                  setQuickClientError(dupCheck.errorCpf || dupCheck.errorName);
                  setQuickClientMatchedExisting(dupCheck.matchedClient || null);
                  return;
                }

                setIsSavingQuickClient(true);
                try {
                  const effectiveCity = normalizeClientCityName(
                    quickClientForm.cidade || selectedPOSCity || currentUser?.city || 'Cajati'
                  ) || 'Cajati';
                  const newClient = buildSanitizedClientUpdate({}, {
                    id: `cli_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
                    'Nome Completo': cleanNome,
                    'CPF / CNPJ': cleanCpf,
                    'WhatsApp': String(quickClientForm.whatsapp || '').trim(),
                    'Cidade': effectiveCity,
                    'OD_ESF': String(quickClientForm.odEsf || '').trim(),
                    'OE_ESF': String(quickClientForm.oeEsf || '').trim(),
                    'MEDICO': String(quickClientForm.medico || '').trim(),
                    'Status de Pagamento': 'Em dia',
                    'Valor Devido': '0,00',
                    'Data de Cadastro': new Date().toLocaleDateString('pt-BR')
                  });

                  let addResult = { ok: true, synced: true, queued: false };
                  if (onAddClient) {
                    const res = await onAddClient(newClient);
                    if (res && typeof res === 'object') addResult = res;
                  }

                  if (addResult.ok === false) {
                    setQuickClientError(addResult.error || 'Erro ao salvar o cliente no banco de dados.');
                    return;
                  }

                  setSelectedClient(newClient);
                  setQuickClientMatchedExisting(null);
                  setIsQuickClientModalOpen(false);
                } catch (err) {
                  console.error('Erro ao salvar cliente rápido:', err);
                  setQuickClientError('Erro ao cadastrar cliente: ' + (err.message || err));
                } finally {
                  setIsSavingQuickClient(false);
                }
              }}
              className="space-y-4"
            >
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  Nome Completo <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: João da Silva"
                  value={quickClientForm.nome}
                  onChange={e => {
                    setQuickClientForm(prev => ({ ...prev, nome: e.target.value }));
                    if (quickClientError) { setQuickClientError(''); setQuickClientMatchedExisting(null); }
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">CPF / CNPJ</label>
                  <input
                    type="text"
                    placeholder="000.000.000-00"
                    value={quickClientForm.cpf}
                    onChange={e => {
                      setQuickClientForm(prev => ({ ...prev, cpf: formatCpfCnpjInput(e.target.value) }));
                      if (quickClientError) { setQuickClientError(''); setQuickClientMatchedExisting(null); }
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">WhatsApp / Celular</label>
                  <input
                    type="text"
                    placeholder="(00) 00000-0000"
                    value={quickClientForm.whatsapp}
                    onChange={e => {
                      let v = e.target.value.replace(/\D/g, '');
                      if (v.length > 2) v = `(${v.slice(0, 2)}) ${v.slice(2)}`;
                      if (v.length > 10) v = `${v.slice(0, 10)}-${v.slice(10, 14)}`;
                      setQuickClientForm(prev => ({ ...prev, whatsapp: v.slice(0, 15) }));
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">Loja / Cidade</label>
                <select
                  value={quickClientForm.cidade || selectedPOSCity || 'Cajati'}
                  onChange={e => setQuickClientForm(prev => ({ ...prev, cidade: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                >
                  <option value="Cajati">Cajati</option>
                  <option value="Registro">Registro</option>
                  <option value="Jacupiranga">Jacupiranga</option>
                  <option value="Venda Externa">Venda Externa</option>
                </select>
              </div>

              {/* Prescrição Rápida Opcional */}
              <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-2xl space-y-2.5">
                <p className="text-[11px] font-bold text-sky-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Glasses size={13} /> Grau / Receita Médica (Opcional)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="OD Esf (Ex: -1.50)"
                    value={quickClientForm.odEsf}
                    onChange={e => setQuickClientForm(prev => ({ ...prev, odEsf: e.target.value }))}
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                  />
                  <input
                    type="text"
                    placeholder="OE Esf (Ex: -1.75)"
                    value={quickClientForm.oeEsf}
                    onChange={e => setQuickClientForm(prev => ({ ...prev, oeEsf: e.target.value }))}
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                  />
                  <input
                    type="text"
                    placeholder="Médico Oftalmo"
                    value={quickClientForm.medico}
                    onChange={e => setQuickClientForm(prev => ({ ...prev, medico: e.target.value }))}
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                {onNavigateToNewClient && (
                  <button
                    type="button"
                    onClick={() => {
                      if (cart.length > 0) {
                        if (!window.confirm('Atenção: A tela de cadastro completo abrirá outra aba. Para não perder os itens do carrinho atual, recomendamos salvar pelo cadastro rápido. Deseja sair do PDV mesmo assim?')) {
                          return;
                        }
                      }
                      setIsQuickClientModalOpen(false);
                      onNavigateToNewClient();
                    }}
                    className="text-xs text-slate-400 hover:text-sky-400 underline font-medium"
                  >
                    Abrir cadastro completo (com anexos)
                  </button>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsQuickClientModalOpen(false)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-xl transition-all"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingQuickClient}
                    className="px-5 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-sky-600/20 flex items-center gap-1.5"
                  >
                    {isSavingQuickClient ? <RefreshCw size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                    <span>Salvar e Selecionar no PDV</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default POSRegister;
